import { bcs } from "@mysten/sui/bcs";
import type { ClientWithCoreApi, SuiClientTypes } from "@mysten/sui/client";
import { Transaction } from "@mysten/sui/transactions";
import { normalizeStructTag, parseStructTag } from "@mysten/sui/utils";
import type { Actions } from "./actions.ts";
import type { Board } from "./board.ts";
import type { Market } from "./deployment.ts";
import { reasons, type Reason, type Rules } from "./rules.ts";

// Layouts, field for field as in Move

const RulesBcs = bcs.struct("Rules", {
  rebuy_window_ms: bcs.u64(), calm_buys: bcs.u64(), oversize_pct: bcs.u64(),
  freeze_ms: bcs.u64(), ai_max_ms: bcs.u64(), exit_delay_ms: bcs.u64(),
});
const ClockBcs = bcs.struct("Clock", { id: bcs.Address, timestamp_ms: bcs.u64() });
const Bag = bcs.struct("Bag", { id: bcs.Address, size: bcs.u64() });
const IdToU64 = bcs.vector(bcs.struct("Entry", { key: bcs.Address, value: bcs.u64() }));
const Agents = bcs.vector(bcs.struct("Entry", {
  key: bcs.Address,
  value: bcs.struct("Agent", {
    budget: bcs.u64(), coins: bcs.vector(bcs.struct("Entry", { key: bcs.string(), value: bcs.u64() })),
  }),
}));
const IglooBcs = bcs.struct("Igloo", {
  id: bcs.Address,
  owner: bcs.Address,
  backup: bcs.option(bcs.Address),
  rules: RulesBcs,
  pending_rules: bcs.option(bcs.struct("PendingRules", { value: RulesBcs, ready_at: bcs.u64() })),
  pending_backup: bcs.option(bcs.struct("PendingBackup", { value: bcs.Address, ready_at: bcs.u64() })),
  own_pools: IdToU64,
  funds: Bag,
  positions: Bag,
  buys: bcs.vector(bcs.struct("BuyMark", { at: bcs.u64(), size: bcs.u64() })),
  ice: Bag,
  exits: Bag,
  agents: Agents,
  trading: bcs.bool(),
  tally: bcs.struct("Tally", {
    calm_buys: bcs.u64(), frozen: bcs.u64(), cancelled: bcs.u64(), confirmed: bcs.u64(), sells: bcs.u64(),
  }),
});
const IceBcs = bcs.struct("IceBlock", {
  id: bcs.Address, coin: bcs.string(), pool: bcs.Address, funds: bcs.u64(), agent: bcs.option(bcs.Address), flags: bcs.u8(),
  frozen_at: bcs.u64(), thaw_at: bcs.u64(), lofi_added_ms: bcs.u64(), chilled: bcs.bool(),
});
const ExitBcs = bcs.struct("Exit", { id: bcs.Address, by: bcs.Address, funds: bcs.u64(), ready_at: bcs.u64(), tracked: bcs.u64(), cost: bcs.u64() });
const PositionBcs = bcs.struct("Position", { tracked: bcs.u64(), cost: bcs.u64(), last_loss_at: bcs.option(bcs.u64()) });
const SessionBcs = bcs.struct("Session", {
  id: bcs.Address, player: bcs.Address, boards: bcs.vector(bcs.u64()), block: bcs.option(bcs.Address), started_at: bcs.u64(),
});
const LevelBookBcs = bcs.struct("LevelBook", {
  id: bcs.Address,
  levels: bcs.vector(bcs.struct("Level", { walls: bcs.u64(), start: bcs.u8(), exit: bcs.u8(), par: bcs.u8() })),
});

export interface IceBlock {
  id: string; coinType: string; pool: string; amount: bigint; reasons: Reason[];
  frozenAt: number; thawAt: number;
  /** After this moment the buy can only be cancelled. */
  confirmBy: number;
  lofiAddedMs: number; chilled: boolean;
  /** The trading permission it was frozen with, if a bot did it. */
  agent: string | null;
}
export interface PendingExit { id: string; coinType: string; amount: bigint; by: string; readyAt: number }
export interface Position { tracked: bigint; cost: bigint; lastLossAt: number | null }
export interface IglooState {
  id: string; owner: string; backup: string | null; rules: Rules;
  pendingRules: { rules: Rules; readyAt: number } | null;
  pendingBackup: { address: string; readyAt: number } | null;
  /** Tradable balance by coin type. */
  funds: Record<string, bigint>;
  positions: Record<string, Position>;
  buys: { at: number; size: bigint }[];
  ice: IceBlock[]; exits: PendingExit[];
  /** Bots: what each may still spend, and how much of the coins it bought it may still sell. */
  agents: { cap: string; budgetLeft: bigint; coins: Record<string, bigint> }[];
  tally: { calmBuys: number; frozen: number; cancelled: number; confirmed: number; sells: number };
}
export interface Session { id: string; player: string; boards: number[]; block: string | null; startedAt: number }

const CONFIRM_WINDOW_MS = 3_600_000;

/**
 * When a frozen buy can be confirmed. Later than its thaw if the coin was sold
 * at a loss since, and null if that leaves no time to confirm it at all.
 */
export function confirmFrom(state: Pick<IglooState, "positions" | "rules">, block: IceBlock): number | null {
  const lossAt = state.positions[block.coinType]?.lastLossAt ?? null;
  const at = lossAt !== null && lossAt > block.frozenAt ? Math.max(block.thawAt, lossAt + state.rules.rebuyWindowMs) : block.thawAt;
  return at < block.confirmBy ? at : null;
}

/** Reads igloos, games and prices. Uses any Sui client: gRPC or GraphQL. */
export class Reads {
  readonly client: ClientWithCoreApi;
  readonly act: Actions;
  constructor(client: ClientWithCoreApi, actions: Actions) { this.client = client; this.act = actions; }

  /** The network's own time in milliseconds. Use it for countdowns: a computer's clock can be off. */
  async now(): Promise<number> {
    const { object } = await this.client.core.getObject({ objectId: "0x6", include: { content: true } });
    return Number(ClockBcs.parse(object.content).timestamp_ms);
  }

  /** The owner's igloo, or null if it isn't open yet. */
  async igloo(owner: string, quoteType: string): Promise<IglooState | null> {
    const id = this.act.iglooId(owner, quoteType);
    const { objects: [object] } = await this.client.core.getObjects({ objectIds: [id], include: { content: true } });
    if (!object || object instanceof Error) {
      if (object instanceof Error && !/not.?found|deleted|not exist/i.test(object.message)) throw object;
      return null;
    }
    const raw = IglooBcs.parse(object.content);
    const [funds, positions, ice, exits] = await Promise.all([
      this.fields(raw.funds), this.fields(raw.positions), this.fields(raw.ice), this.fields(raw.exits),
    ]);
    return {
      id, owner: raw.owner, backup: raw.backup, rules: toRules(raw.rules),
      pendingRules: raw.pending_rules && { rules: toRules(raw.pending_rules.value), readyAt: Number(raw.pending_rules.ready_at) },
      pendingBackup: raw.pending_backup && { address: raw.pending_backup.value, readyAt: Number(raw.pending_backup.ready_at) },
      funds: Object.fromEntries(funds.map((f) => [innerType(f.name.type), BigInt(bcs.u64().parse(f.value.bcs))])),
      positions: Object.fromEntries(positions.map((f) => {
        const p = PositionBcs.parse(f.value.bcs);
        return [normalizeStructTag(bcs.string().parse(f.name.bcs)), {
          tracked: BigInt(p.tracked), cost: BigInt(p.cost), lastLossAt: p.last_loss_at === null ? null : Number(p.last_loss_at),
        }];
      })),
      buys: raw.buys.map((b) => ({ at: Number(b.at), size: BigInt(b.size) })),
      ice: ice.map((f) => toIce(IceBcs.parse(f.value.bcs))).sort((a, b) => a.frozenAt - b.frozenAt),
      exits: exits.map((f) => {
        const e = ExitBcs.parse(f.value.bcs);
        return { id: e.id, coinType: innerType(f.valueType), amount: BigInt(e.funds), by: e.by, readyAt: Number(e.ready_at) };
      }).sort((a, b) => a.readyAt - b.readyAt),
      agents: raw.agents.map((a) => ({
        cap: a.key, budgetLeft: BigInt(a.value.budget),
        coins: Object.fromEntries(a.value.coins.map((c) => [normalizeStructTag(c.key), BigInt(c.value)])),
      })),
      tally: {
        calmBuys: Number(raw.tally.calm_buys), frozen: Number(raw.tally.frozen), cancelled: Number(raw.tally.cancelled),
        confirmed: Number(raw.tally.confirmed), sells: Number(raw.tally.sells),
      },
    };
  }

  /** Money of one coin that was sent to the igloo's address and isn't in the igloo yet. */
  async sent(igloo: string, coinType: string): Promise<{ total: bigint; coins: string[]; balance: bigint }> {
    const [{ balance }, { objects }] = await Promise.all([
      this.client.core.getBalance({ owner: igloo, coinType }),
      this.client.core.listCoins({ owner: igloo, coinType }),
    ]);
    const inBalance = BigInt(balance.addressBalance);
    return {
      total: objects.reduce((sum, c) => sum + BigInt(c.balance), inBalance), coins: objects.map((c) => c.objectId), balance: inBalance,
    };
  }

  /** Games `player` has started and not finished, newest first. */
  async sessions(player: string): Promise<Session[]> {
    const { objects } = await this.client.core.listOwnedObjects({
      owner: player, type: `${this.act.d.core}::chill::Session`, include: { content: true },
    });
    return objects.map((o) => {
      const s = SessionBcs.parse(o.content);
      return { id: s.id, player: s.player, boards: s.boards.map(Number), block: s.block, startedAt: Number(s.started_at) };
    }).sort((a, b) => b.startedAt - a.startedAt);
  }

  /** All boards in the level book, in on-chain order. */
  async boards(): Promise<(Board & { par: number })[]> {
    const { object } = await this.client.core.getObject({ objectId: this.act.d.levelBook, include: { content: true } });
    return LevelBookBcs.parse(object.content).levels.map((l) => ({ walls: BigInt(l.walls), start: l.start, exit: l.exit, par: l.par }));
  }

  /**
   * Price of a trade right now, plus, for a buy, the rules it would break.
   * Nothing is sent: the node runs the contract and throws the result away.
   */
  async quote(o: { market: Market; side: "buy" | "sell"; amount: bigint; igloo?: string }): Promise<Quote> {
    const { market: m } = o;
    const tx = new Transaction();
    tx.setSender("0x0");
    const types = m.baseIsA ? [m.base.type, m.quote.type] : [m.quote.type, m.base.type];
    const aToB = (o.side === "sell") === m.baseIsA;
    tx.moveCall({
      target: `${this.act.d.cetus}::pool::calculate_swap_result`,
      typeArguments: types,
      arguments: [tx.object(m.pool), tx.pure.bool(aToB), tx.pure.bool(true), tx.pure.u64(o.amount)],
    });
    if (o.igloo && o.side === "buy") {
      tx.moveCall({
        target: `${this.act.d.core}::igloo::check`,
        typeArguments: [m.quote.type, m.base.type],
        arguments: [tx.object(o.igloo), tx.pure.u64(o.amount), tx.object.clock()],
      });
    }
    const result = await this.client.core.simulateTransaction({
      transaction: tx, checksEnabled: false, include: { commandResults: true },
    });
    if (result.$kind === "FailedTransaction") throw new Error(result.FailedTransaction.status.error?.message ?? "Quote failed");
    const swap = SwapHead.parse(result.commandResults[0]!.returnValues[0]!.bcs);
    const flags = result.commandResults[1]?.returnValues[0]?.bcs;
    return {
      amountIn: BigInt(swap.amount_in) + BigInt(swap.fee_amount),
      amountOut: BigInt(swap.amount_out), fee: BigInt(swap.fee_amount), feePips: Number(swap.fee_rate),
      tooBig: swap.is_exceed, reasons: flags ? reasons(bcs.u8().parse(flags)) : [],
    };
  }

  private async fields(bag: { id: string; size: string }) {
    if (bag.size === "0") return [];
    const out: SuiClientTypes.DynamicFieldEntry<{ value: true }>[] = [];
    let cursor: string | null = null;
    do {
      const page: SuiClientTypes.ListDynamicFieldsResponse<{ value: true }> = await this.client.core.listDynamicFields({ parentId: bag.id, cursor, include: { value: true } });
      out.push(...page.dynamicFields);
      cursor = page.hasNextPage ? page.cursor : null;
    } while (cursor);
    return out;
  }
}

export interface Quote {
  amountIn: bigint; amountOut: bigint; fee: bigint; feePips: number;
  /** The pool can't fill this size. */
  tooBig: boolean;
  /** Rules a buy would break. Empty means it goes straight through. */
  reasons: Reason[];
}

/** The first fields of Cetus' result. The step list after them isn't needed. */
const SwapHead = bcs.struct("CalculatedSwapResult", {
  amount_in: bcs.u64(), amount_out: bcs.u64(), fee_amount: bcs.u64(), fee_rate: bcs.u64(),
  after_sqrt_price: bcs.u128(), is_exceed: bcs.bool(),
});

const toRules = (r: typeof RulesBcs.$inferType): Rules => ({
  rebuyWindowMs: Number(r.rebuy_window_ms), calmBuys: Number(r.calm_buys), oversizePct: Number(r.oversize_pct),
  freezeMs: Number(r.freeze_ms), aiMaxMs: Number(r.ai_max_ms), exitDelayMs: Number(r.exit_delay_ms),
});

const toIce = (b: typeof IceBcs.$inferType): IceBlock => ({
  id: b.id, coinType: normalizeStructTag(b.coin), pool: b.pool, amount: BigInt(b.funds), reasons: reasons(b.flags),
  frozenAt: Number(b.frozen_at), thawAt: Number(b.thaw_at), confirmBy: Number(b.thaw_at) + CONFIRM_WINDOW_MS,
  lofiAddedMs: Number(b.lofi_added_ms), chilled: b.chilled, agent: b.agent,
});

/** `Balance<T>`, `Exit<T>`, `FundsKey<T>` and wrappers around them: gives `T`. */
function innerType(type: string): string {
  let tag = parseStructTag(type);
  for (;;) {
    const inner = tag.typeParams[0];
    if (!inner || typeof inner === "string") return normalizeStructTag(tag);
    if (tag.module === "igloo" || tag.module === "balance" || tag.module === "dynamic_object_field") tag = inner;
    else return normalizeStructTag(tag);
  }
}
