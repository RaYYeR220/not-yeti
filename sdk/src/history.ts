import { bcs } from "@mysten/sui/bcs";
import type { SuiGraphQLClient } from "@mysten/sui/graphql";
import { fromBase64, normalizeStructTag, normalizeSuiAddress, parseStructTag } from "@mysten/sui/utils";
import type { Deployment, Market } from "./deployment.ts";
import { reasons } from "./rules.ts";

const id = bcs.Address, coin = bcs.string(), u64 = bcs.u64(), bool = bcs.bool();
const Rules = bcs.struct("Rules", { rebuy_window_ms: u64, calm_buys: u64, oversize_pct: u64, freeze_ms: u64, ai_max_ms: u64, exit_delay_ms: u64 });

/** Events of `igloo`, field for field as in Move. */
const EVENTS = {
  Opened: bcs.struct("Opened", { igloo: id, owner: id, quote: coin }),
  Deposited: bcs.struct("Deposited", { igloo: id, coin, amount: u64 }),
  Bought: bcs.struct("Bought", { igloo: id, coin, spent: u64, received: u64, block: bcs.option(id), agent: bcs.option(id) }),
  Sold: bcs.struct("Sold", { igloo: id, coin, sold: u64, received: u64, at_a_loss: bool, agent: bcs.option(id) }),
  Frozen: bcs.struct("Frozen", { igloo: id, block: id, coin, pool: id, amount: u64, flags: bcs.u8(), thaw_at: u64, agent: bcs.option(id) }),
  Hurried: bcs.struct("Hurried", { igloo: id, block: id, thaw_at: u64 }),
  LofiAdded: bcs.struct("LofiAdded", { igloo: id, block: id, added_ms: u64, thaw_at: u64 }),
  Cancelled: bcs.struct("Cancelled", { igloo: id, block: id, coin, amount: u64 }),
  ExitRequested: bcs.struct("ExitRequested", { igloo: id, exit: id, coin, amount: u64, by: id, ready_at: u64 }),
  ExitClaimed: bcs.struct("ExitClaimed", { igloo: id, exit: id, by: id }),
  ExitCancelled: bcs.struct("ExitCancelled", { igloo: id, exit: id }),
  RulesChanged: bcs.struct("RulesChanged", { igloo: id, rules: Rules }),
  RulesQueued: bcs.struct("RulesQueued", { igloo: id, rules: Rules, ready_at: u64 }),
  BackupChanged: bcs.struct("BackupChanged", { igloo: id, backup: bcs.option(id) }),
  BackupQueued: bcs.struct("BackupQueued", { igloo: id, backup: id, ready_at: u64 }),
  PoolAdded: bcs.struct("PoolAdded", { igloo: id, pool: id, opens_at: u64 }),
  PoolRemoved: bcs.struct("PoolRemoved", { igloo: id, pool: id }),
  AgentHired: bcs.struct("AgentHired", { igloo: id, agent: id, budget: u64 }),
  AgentRevoked: bcs.struct("AgentRevoked", { igloo: id, agent: id }),
};
type Events = typeof EVENTS;
export type IglooEvent = { [K in keyof Events]: { kind: K } & Events[K]["$inferType"] }[keyof Events];

/** Reads one event, or gives null if it isn't from an igloo of this deployment. */
export function parseEvent(d: Pick<Deployment, "core">, type: string, bytes: Uint8Array): IglooEvent | null {
  const { address, module, name } = parseStructTag(type);
  if (address !== normalizeSuiAddress(d.core) || module !== "igloo" || !(name in EVENTS)) return null;
  const fields = EVENTS[name as keyof Events].parse(bytes);
  return { kind: name, ...fields } as IglooEvent;
}

export type Entry = IglooEvent & { at: number; digest: string; sender: string; checkpoint: number };

export interface Past { entries: Entry[]; complete: boolean }

/** What waiting did to one frozen buy. */
export interface Verdict {
  block: string; coinType: string; amount: bigint; reasons: ReturnType<typeof reasons>;
  frozenAt: number; digest: string;
  outcome: "confirmed" | "cancelled" | "waiting";
  /** Price change in percent since the freeze: until the confirmation, or until now if it was cancelled. */
  change: number | null;
  /** Lofi was wrong when the price went up while the buy sat in the ice. */
  lofiWas: "right" | "wrong" | "neither" | null;
}

/** Changes smaller than this are noise, not a verdict. */
const FLAT = 0.25;

/** Reads the past from Sui's GraphQL service. */
export class History {
  readonly client: SuiGraphQLClient;
  readonly d: Deployment;
  constructor(client: SuiGraphQLClient, deployment: Deployment) { this.client = client; this.d = deployment; }

  /**
   * What happened to an igloo, newest first. `complete` is false if something is
   * missing: there were more than `pages` pages, or an event couldn't be read.
   * Anyone may pay into an igloo, so a stranger can make its history long.
   */
  async entries(igloo: string, { pages = 20 } = {}): Promise<Past> {
    const out: Entry[] = [];
    let complete = true;
    let before: string | null = null;
    for (let i = 0; ; i++) {
      if (i === pages) { complete = false; break; }
      const page: TransactionPage = (await this.ask<{ transactions: TransactionPage }>(TRANSACTIONS, { igloo, before })).transactions;
      for (const t of page.nodes.toReversed()) {
        const { timestamp, checkpoint, events } = t.effects;
        if (events.pageInfo.hasNextPage) complete = false;
        for (const e of events.nodes.toReversed()) {
          let event: IglooEvent | null = null;
          try {
            event = parseEvent(this.d, e.contents.type.repr, fromBase64(e.contents.bcs));
          } catch {
            complete = false;
          }
          if (event?.igloo !== normalizeSuiAddress(igloo)) continue;
          out.push({ ...event, at: Date.parse(timestamp), digest: t.digest, sender: t.sender.address, checkpoint: checkpoint.sequenceNumber });
        }
      }
      if (!page.pageInfo.hasPreviousPage) break;
      before = page.pageInfo.startCursor;
    }
    return { entries: out, complete };
  }

  /** Pool prices as they were at past checkpoints. Null for the latest. */
  async prices(points: { market: Market; checkpoint: number | null }[]): Promise<number[]> {
    if (!points.length) return [];
    const keys = points.map((p) => ({ address: p.market.pool, atCheckpoint: p.checkpoint }));
    const chunks = Array.from({ length: Math.ceil(keys.length / 40) }, (_, i) => keys.slice(i * 40, i * 40 + 40));
    const pools = (await Promise.all(chunks.map((c) => this.ask<{ multiGetObjects: PoolNode[] }>(POOLS, { keys: c })))).flatMap((r) => r.multiGetObjects);
    return pools.map((pool, i) => {
      if (!pool) throw new Error("This pool didn't exist then");
      return priceOf(points[i]!.market, BigInt(pool.asMoveObject.contents.json.current_sqrt_price));
    });
  }

  /** Was the ice worth it? One verdict per frozen buy, newest first. */
  async verdicts(entries: Entry[]): Promise<Verdict[]> {
    const buys = judge(this.d, entries);
    const prices = await this.prices(buys.flatMap(({ market, from, to }) =>
      to === undefined ? [] : [{ market, checkpoint: from }, { market, checkpoint: to }]));
    let i = 0;
    return buys.map(({ verdict, to }) => {
      if (to === undefined) return verdict;
      const [before, after] = [prices[i++]!, prices[i++]!];
      const change = (after / before - 1) * 100;
      return { ...verdict, change, lofiWas: Math.abs(change) < FLAT ? "neither" : change > 0 ? "wrong" : "right" };
    });
  }

  private async ask<T>(query: string, variables: Record<string, unknown>): Promise<T> {
    const { data, errors } = await this.client.query({ query, variables });
    if (errors?.length || !data) throw new Error(errors?.[0]?.message ?? "The history service didn't answer");
    return data as T;
  }
}

/** Pairs every freeze with how it ended, and says between which checkpoints to compare prices. */
export function judge(d: Pick<Deployment, "markets">, entries: Entry[]) {
  const ends = new Map<string, Entry>();
  for (const e of entries) {
    if (e.kind === "Cancelled") ends.set(e.block, e);
    if (e.kind === "Bought" && e.block) ends.set(e.block, e);
  }
  return entries.flatMap((e) => {
    if (e.kind !== "Frozen") return [];
    const market = d.markets.find((m) => normalizeSuiAddress(m.pool) === e.pool);
    if (!market) return [];
    const end = ends.get(e.block);
    const verdict: Verdict = {
      block: e.block, coinType: normalizeStructTag(e.coin), amount: BigInt(e.amount), reasons: reasons(e.flags),
      frozenAt: e.at, digest: e.digest,
      outcome: !end ? "waiting" : end.kind === "Cancelled" ? "cancelled" : "confirmed", change: null, lofiWas: null,
    };
    // Still in the ice: nothing to judge. Cancelled: compare with the price now.
    return [{ market, verdict, from: e.checkpoint, to: !end ? undefined : end.kind === "Cancelled" ? null : end.checkpoint }];
  });
}

/** Quote coins per one base coin, from the pool's Q64.64 square root. */
export function priceOf(m: Market, sqrtPrice: bigint): number {
  const bPerA = (Number(sqrtPrice) / 2 ** 64) ** 2;
  const quotePerBase = m.baseIsA ? bPerA : 1 / bPerA;
  return quotePerBase * 10 ** (m.base.decimals - m.quote.decimals);
}

interface TransactionPage {
  pageInfo: { hasPreviousPage: boolean; startCursor: string };
  nodes: {
    digest: string; sender: { address: string };
    effects: { timestamp: string; checkpoint: { sequenceNumber: number }; events: { pageInfo: { hasNextPage: boolean }; nodes: { contents: { type: { repr: string }; bcs: string } }[] } };
  }[];
}
type PoolNode = { asMoveObject: { contents: { json: { current_sqrt_price: string } } } } | null;

const TRANSACTIONS = `query ($igloo: SuiAddress!, $before: String) {
  transactions(last: 50, before: $before, filter: { affectedObject: $igloo }) {
    pageInfo { hasPreviousPage startCursor }
    nodes {
      digest sender { address }
      effects { timestamp checkpoint { sequenceNumber } events(first: 50) { pageInfo { hasNextPage } nodes { contents { type { repr } bcs } } } }
    }
  }
}`;
const POOLS = `query ($keys: [ObjectKey!]!) {
  multiGetObjects(keys: $keys) { asMoveObject { contents { json } } }
}`;
