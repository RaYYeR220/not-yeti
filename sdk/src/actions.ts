import { bcs } from "@mysten/sui/bcs";
import { Transaction, type TransactionArgument, type TransactionObjectArgument } from "@mysten/sui/transactions";
import { deriveObjectID, normalizeStructTag } from "@mysten/sui/utils";
import type { Dir } from "./board.ts";
import type { Deployment, Market } from "./deployment.ts";
import type { Rules } from "./rules.ts";

type Obj = string | TransactionObjectArgument;
type IdArg = string | TransactionArgument;

/**
 * Adds Not Yeti calls to a transaction. Nothing here signs or sends: you get a
 * `Transaction` with one more step in it.
 */
export class Actions {
  readonly d: Deployment;
  constructor(deployment: Deployment) { this.d = deployment; }

  /** The address of `owner`'s igloo, known before it's even open. */
  iglooId(owner: string, quoteType: string): string {
    return deriveObjectID(
      this.d.registry,
      `${this.d.core}::igloo::IglooKey<${normalizeStructTag(quoteType)}>`,
      bcs.Address.serialize(owner).toBytes(),
    );
  }

  market(baseType: string, quoteType?: string): Market {
    const same = (a: string, b: string) => normalizeStructTag(a) === normalizeStructTag(b);
    const m = this.d.markets.find((x) => same(x.base.type, baseType) && (!quoteType || same(x.quote.type, quoteType)));
    if (!m) throw new Error(`No market for ${baseType}`);
    return m;
  }

  /** The full type name, in the form `Reads` uses for keys. */
  typeOf(coin: { type: string }): string { return normalizeStructTag(coin.type); }

  // Opening and money in

  /** Opens an igloo, puts `coin` in it and shares it. */
  open(tx: Transaction, o: { quoteType: string; rules: Rules; backup?: string; coin?: TransactionObjectArgument }) {
    const igloo = tx.moveCall({
      target: `${this.d.core}::igloo::open`,
      typeArguments: [o.quoteType],
      arguments: [tx.object(this.d.registry), this.rules(tx, o.rules), tx.pure.option("address", o.backup ?? null)],
    });
    if (o.coin) this.deposit(tx, { igloo, quoteType: o.quoteType, coinType: o.quoteType, coin: o.coin });
    tx.moveCall({ target: `${this.d.core}::igloo::share`, typeArguments: [o.quoteType], arguments: [igloo] });
  }

  deposit(tx: Transaction, o: { igloo: Obj; quoteType: string; coinType: string; coin: TransactionObjectArgument }) {
    tx.moveCall({
      target: `${this.d.core}::igloo::deposit`,
      typeArguments: [o.quoteType, o.coinType],
      arguments: [tx.object(o.igloo), tx.object(this.d.registry), o.coin],
    });
  }

  /** Testnet only: takes practice money from the tap. */
  drip(tx: Transaction): TransactionObjectArgument {
    if (!this.d.tap) throw new Error("There is no tap on this network");
    return tx.moveCall({ target: `${this.d.tap.package}::play::drip`, arguments: [tx.object(this.d.tap.object)] });
  }

  // Trading. `cap` trades as an agent; without it the sender must be the owner.

  buy(tx: Transaction, o: { igloo: string; market: Market; amount: bigint; minOut: bigint; cap?: string }) {
    this.swap(tx, "buy", o);
  }

  sell(tx: Transaction, o: { igloo: string; market: Market; amount: bigint; minOut: bigint; cap?: string }) {
    this.swap(tx, "sell", o);
  }

  /** Freezes a hot buy and returns the id of its ice block. */
  freeze(tx: Transaction, o: { igloo: string; market: Market; amount: bigint; cap?: string }): TransactionArgument {
    return tx.moveCall({
      target: `${this.d.core}::igloo::freeze_buy`,
      typeArguments: [o.market.quote.type, o.market.base.type],
      arguments: [
        tx.object(o.igloo), tx.object(this.d.registry), this.access(tx, o.igloo, o.market.quote.type, o.cap),
        tx.pure.id(o.market.pool), tx.pure.u64(o.amount), tx.object.clock(),
      ],
    });
  }

  cancel(tx: Transaction, o: { igloo: string; quoteType: string; block: string }) {
    this.igloo(tx, "cancel_buy", [o.quoteType], o.igloo, [tx.pure.id(o.block)]);
  }

  /** Confirms a thawed buy at a fresh price. */
  thaw(tx: Transaction, o: { igloo: string; market: Market; block: string; minOut: bigint }) {
    const { market: m } = o;
    tx.moveCall({
      target: `${this.d.adapter}::cetus_adapter::thaw_${m.baseIsA ? "a" : "b"}`,
      typeArguments: pair(m),
      arguments: [
        tx.object(o.igloo), tx.object(this.d.registry), tx.pure.id(o.block),
        tx.object(this.d.cetusConfig), tx.object(m.pool), tx.pure.u64(o.minOut), tx.object.clock(),
      ],
    });
  }

  // Proof of Chill

  /** Deals three boards. Must be the last call in its transaction. */
  startGame(tx: Transaction, block?: IdArg) {
    const idType = "0x2::object::ID";
    const option = block === undefined || typeof block === "string"
      ? tx.pure.option("address", block ?? null)
      : tx.moveCall({ target: "0x1::option::some", typeArguments: [idType], arguments: [block] });
    tx.moveCall({
      target: `${this.d.core}::chill::start`,
      arguments: [tx.object(this.d.levelBook), option, tx.object.random(), tx.object.clock()],
    });
  }

  /** Replays the moves on-chain. With `igloo` the proof also speeds up its block. */
  finishGame(tx: Transaction, o: { session: string; moves: Dir[][]; hurry?: { igloo: string; quoteType: string; block: string } }) {
    const proof = tx.moveCall({
      target: `${this.d.core}::chill::finish`,
      arguments: [
        tx.object(o.session), tx.object(this.d.levelBook),
        tx.pure(bcs.vector(bcs.vector(bcs.u8())).serialize(o.moves)), tx.object.clock(),
      ],
    });
    if (o.hurry) {
      this.igloo(tx, "apply_chill", [o.hurry.quoteType], o.hurry.igloo, [
        tx.pure.id(o.hurry.block), proof, tx.object.clock(),
      ]);
    }
  }

  abandonGame(tx: Transaction, session: string) {
    tx.moveCall({ target: `${this.d.core}::chill::abandon`, arguments: [tx.object(session)] });
  }

  // Leaving

  requestExit(tx: Transaction, o: { igloo: string; quoteType: string; coinType: string; amount: bigint }) {
    this.igloo(tx, "request_exit", [o.quoteType, o.coinType], o.igloo, [tx.pure.u64(o.amount), tx.object.clock()]);
  }

  /** Returns the coin. Transfer it or use it in the same transaction. */
  claimExit(tx: Transaction, o: { igloo: string; quoteType: string; coinType: string; exit: string }): TransactionObjectArgument {
    return this.igloo(tx, "claim_exit", [o.quoteType, o.coinType], o.igloo, [tx.pure.id(o.exit), tx.object.clock()]);
  }

  cancelExit(tx: Transaction, o: { igloo: string; quoteType: string; coinType: string; exit: string }) {
    this.igloo(tx, "cancel_exit", [o.quoteType, o.coinType], o.igloo, [tx.pure.id(o.exit)]);
  }

  // Settings

  setRules(tx: Transaction, o: { igloo: string; quoteType: string; rules: Rules }) {
    this.igloo(tx, "set_rules", [o.quoteType], o.igloo, [this.rules(tx, o.rules), tx.object.clock()]);
  }

  applyRules(tx: Transaction, o: { igloo: string; quoteType: string }) {
    this.igloo(tx, "apply_rules", [o.quoteType], o.igloo, [tx.object.clock()]);
  }

  setBackup(tx: Transaction, o: { igloo: string; quoteType: string; backup: string }) {
    this.igloo(tx, "set_backup", [o.quoteType], o.igloo, [tx.pure.address(o.backup), tx.object.clock()]);
  }

  applyBackup(tx: Transaction, o: { igloo: string; quoteType: string }) {
    this.igloo(tx, "apply_backup", [o.quoteType], o.igloo, [tx.object.clock()]);
  }

  removeBackup(tx: Transaction, o: { igloo: string; quoteType: string }) {
    this.igloo(tx, "remove_backup", [o.quoteType], o.igloo, []);
  }

  /** Gives `to` the right to trade up to `budget`, under the same rules. */
  issueCap(tx: Transaction, o: { igloo: string; quoteType: string; budget: bigint; to: string }) {
    const cap = this.igloo(tx, "issue_trade_cap", [o.quoteType], o.igloo, [tx.pure.u64(o.budget)]);
    tx.transferObjects([cap], o.to);
  }

  revokeCap(tx: Transaction, o: { igloo: string; quoteType: string; cap: string }) {
    this.igloo(tx, "revoke_trade_cap", [o.quoteType], o.igloo, [tx.pure.id(o.cap)]);
  }

  /** What Lofi's service calls. Only the holder of the `LofiCap` can. */
  addTime(tx: Transaction, o: { igloo: string; quoteType: string; block: string; ms: number }) {
    this.igloo(tx, "lofi_add_time", [o.quoteType], o.igloo, [
      tx.object(this.d.registry), tx.object(this.d.lofiCap), tx.pure.id(o.block), tx.pure.u64(o.ms), tx.object.clock(),
    ]);
  }

  // Internals

  private igloo(tx: Transaction, fn: string, types: string[], igloo: string, args: TransactionArgument[]) {
    return tx.moveCall({
      target: `${this.d.core}::igloo::${fn}`, typeArguments: types, arguments: [tx.object(igloo), ...args],
    });
  }

  private rules(tx: Transaction, r: Rules): TransactionArgument {
    return tx.moveCall({
      target: `${this.d.core}::rules::new`,
      arguments: [r.rebuyWindowMs, r.calmBuys, r.oversizePct, r.freezeMs, r.aiMaxMs, r.exitDelayMs]
        .map((v) => tx.pure.u64(v)),
    });
  }

  private access(tx: Transaction, igloo: string, quoteType: string, cap?: string): TransactionArgument {
    return cap
      ? this.igloo(tx, "as_agent", [quoteType], igloo, [tx.object(cap)])
      : this.igloo(tx, "as_owner", [quoteType], igloo, []);
  }

  private swap(
    tx: Transaction, side: "buy" | "sell",
    o: { igloo: string; market: Market; amount: bigint; minOut: bigint; cap?: string },
  ) {
    const { market: m } = o;
    tx.moveCall({
      target: `${this.d.adapter}::cetus_adapter::${side}_${m.baseIsA ? "a" : "b"}`,
      typeArguments: pair(m),
      arguments: [
        tx.object(o.igloo), tx.object(this.d.registry), this.access(tx, o.igloo, m.quote.type, o.cap),
        tx.object(this.d.cetusConfig), tx.object(m.pool),
        tx.pure.u64(o.amount), tx.pure.u64(o.minOut), tx.object.clock(),
      ],
    });
  }
}

const pair = (m: Market): [string, string] =>
  m.baseIsA ? [m.base.type, m.quote.type] : [m.quote.type, m.base.type];
