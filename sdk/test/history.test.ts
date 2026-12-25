import assert from "node:assert/strict";
import { test } from "node:test";
import { bcs } from "@mysten/sui/bcs";
import type { SuiGraphQLClient } from "@mysten/sui/graphql";
import { normalizeSuiAddress, toBase64 } from "@mysten/sui/utils";
import type { Deployment, Market } from "../src/deployment.ts";
import { History, parseEvent, priceOf } from "../src/history.ts";

const addr = (n: number) => normalizeSuiAddress(`0x${n.toString(16)}`);
const [CORE, IGLOO, POOL, ME] = [0xc0, 0x16, 0x9001, 0x3e].map(addr) as [string, string, string, string];
const market: Market = {
  pool: POOL, baseIsA: true,
  base: { type: `${addr(5)}::snow::SNOW`, symbol: "SNOW", decimals: 9 },
  quote: { type: `${addr(5)}::play::PLAY`, symbol: "PLAY", decimals: 9 },
};
const deployment = { core: CORE, markets: [market] } as Deployment;
const coin = market.base.type.slice(2);

const Frozen = bcs.struct("Frozen", {
  igloo: bcs.Address, block: bcs.Address, coin: bcs.string(), pool: bcs.Address, amount: bcs.u64(), flags: bcs.u8(), thaw_at: bcs.u64(),
  agent: bcs.option(bcs.Address),
});
const Cancelled = bcs.struct("Cancelled", { igloo: bcs.Address, block: bcs.Address, coin: bcs.string(), amount: bcs.u64() });
const Bought = bcs.struct("Bought", {
  igloo: bcs.Address, coin: bcs.string(), spent: bcs.u64(), received: bcs.u64(), block: bcs.option(bcs.Address), agent: bcs.option(bcs.Address),
});

const freeze = (block: number, igloo = IGLOO) => ["Frozen", Frozen.serialize({ igloo, block: addr(block), coin, pool: POOL, amount: 100n, flags: 1, thaw_at: 0n, agent: null })] as const;
const cancel = (block: number) => ["Cancelled", Cancelled.serialize({ igloo: IGLOO, block: addr(block), coin, amount: 100n })] as const;
const buy = (block: number | null) => ["Bought", Bought.serialize({ igloo: IGLOO, coin, spent: 100n, received: 90n, block: block === null ? null : addr(block), agent: null })] as const;

/** One transaction per checkpoint, starting at 1. The pool's price is set per checkpoint, 0 is now. */
function chain(txs: (readonly [string, { toBytes(): Uint8Array }])[][], price: Record<number, number>, pageSize = 50) {
  const nodes = txs.map((events, i) => ({
    digest: `tx${i + 1}`, sender: { address: ME },
    effects: {
      timestamp: new Date((i + 1) * 60_000).toISOString(), checkpoint: { sequenceNumber: i + 1 },
      events: { pageInfo: { hasNextPage: false }, nodes: events.map(([name, value]) => ({ contents: { type: { repr: `${CORE}::igloo::${name}` }, bcs: toBase64(value.toBytes()) } })) },
    },
  }));
  let asked = 0;
  const client = {
    async query({ variables: v }: { variables: { before?: string | null; keys?: { atCheckpoint: number | null }[] } }) {
      asked++;
      if (v.keys) {
        return { data: { multiGetObjects: v.keys.map((k) => ({
          asMoveObject: { contents: { json: { current_sqrt_price: String(BigInt(Math.round(Math.sqrt(price[k.atCheckpoint ?? 0]!) * 2 ** 32)) << 32n) } } },
        })) } };
      }
      const end = v.before ? Number(v.before) : nodes.length, start = Math.max(0, end - pageSize);
      return { data: { transactions: { nodes: nodes.slice(start, end), pageInfo: { hasPreviousPage: start > 0, startCursor: String(start) } } } };
    },
  } as unknown as SuiGraphQLClient;
  return { history: new History(client, deployment), asked: () => asked };
}

test("reads every page, newest first, and skips other igloos", async () => {
  const { history, asked } = chain([[freeze(1)], [freeze(2, addr(0x99))], [cancel(1)], [buy(null)]], {}, 2);
  const { entries, complete } = await history.entries(IGLOO);
  assert.equal(complete, true);
  assert.deepEqual(entries.map((e) => [e.kind, e.digest, e.checkpoint]), [["Bought", "tx4", 4], ["Cancelled", "tx3", 3], ["Frozen", "tx1", 1]]);
  assert.equal(asked(), 2);
});

test("admits when something is missing", async () => {
  const long = chain([[freeze(1)], [cancel(1)], [buy(null)]], {}, 1).history;
  assert.deepEqual(await long.entries(IGLOO, { pages: 2 }).then((p) => [p.entries.length, p.complete]), [2, false]);
  assert.deepEqual(await long.entries(IGLOO, { pages: 3 }).then((p) => [p.entries.length, p.complete]), [3, true]);
  const odd = chain([[["Sold", bcs.u8().serialize(1)]], [buy(null)]], {}).history;
  assert.deepEqual(await odd.entries(IGLOO).then((p) => [p.entries.length, p.complete]), [1, false]);
});

test("ignores events from other packages", () => {
  const bytes = freeze(1)[1].toBytes();
  assert.equal(parseEvent(deployment, `${addr(0xbad)}::igloo::Frozen`, bytes), null);
  assert.equal(parseEvent(deployment, `${CORE}::chill::Frozen`, bytes), null);
  assert.equal(parseEvent(deployment, `${CORE}::igloo::Frozen`, bytes)?.kind, "Frozen");
});

test("says when Lofi was wrong", async () => {
  const { history } = chain(
    [[freeze(1), freeze(2)], [freeze(3)], [freeze(4)], [cancel(1)], [buy(2)], [cancel(3)]],
    { 0: 2, 1: 1, 2: 4, 5: 1.001 },
  );
  const verdicts = await history.verdicts((await history.entries(IGLOO)).entries);
  assert.deepEqual(verdicts.map((v) => [v.block, v.outcome, v.change && Math.round(v.change), v.lofiWas]), [
    [addr(4), "waiting", null, null],
    [addr(3), "cancelled", -50, "right"],
    [addr(2), "confirmed", 0, "neither"],
    [addr(1), "cancelled", 100, "wrong"],
  ]);
});

test("prices follow the pool's coin order and decimals", () => {
  const root = BigInt(2 ** 33) << 32n; // square root of 4
  assert.equal(priceOf(market, root), 4);
  assert.equal(priceOf({ ...market, baseIsA: false }, root), 0.25);
  assert.equal(priceOf({ ...market, quote: { ...market.quote, decimals: 6 } }, root), 4000);
});
