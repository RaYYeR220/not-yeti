import assert from "node:assert/strict";
import { test } from "node:test";
import type { Market } from "notyeti";
import type { Entry, Verdict } from "notyeti/history";
import { judged, score, tell } from "../lib/story.ts";

const market = {
  base: { type: "0x5::snow::SNOW", symbol: "SNOW", decimals: 9 }, quote: { type: "0x5::play::PLAY", symbol: "PLAY", decimals: 9 },
} as Market;
const say = (e: object) => tell(e as Entry, { markets: [market] }, "0xme");
const coin = market.base.type.slice(2), G = "000000000";

test("trades name who made them and what was paid", () => {
  const trade = { coin, spent: `100${G}`, received: `98765${G}`, sold: `5${G}`, block: null, agent: null, at_a_loss: true };
  assert.equal(say({ kind: "Bought", ...trade }), "You bought 98,765 SNOW for 100 PLAY");
  assert.equal(say({ kind: "Bought", ...trade, agent: "0xcap" }), "Your bot bought 98,765 SNOW for 100 PLAY");
  assert.equal(say({ kind: "Bought", ...trade, block: "0xb" }), "You confirmed a thawed buy: 98,765 SNOW for 100 PLAY");
  assert.equal(say({ kind: "Sold", ...trade }), "You sold 5 SNOW for 98,765 PLAY, at a loss");
});

test("the owner sees when the backup address moves money", () => {
  const exit = { kind: "ExitRequested", coin: market.quote.type.slice(2), amount: `7${G}` };
  assert.equal(say({ ...exit, by: "0xme" }), "7 PLAY on the way out");
  assert.equal(say({ ...exit, by: "0xother" }), "7 PLAY on the way out by the backup address");
});

test("verdicts are plain in both directions", () => {
  const v = (change: number | null, lofiWas: Verdict["lofiWas"], outcome: Verdict["outcome"] = "cancelled") => ({ change, lofiWas, outcome }) as Verdict;
  assert.equal(judged(v(4.25, "wrong"), "SNOW"), "SNOW went up 4.3% since the freeze. Lofi was wrong");
  assert.equal(judged(v(-12, "right", "confirmed"), "SNOW"), "SNOW went down 12.0% while it waited. Lofi was right");
  assert.equal(judged(v(0.1, "neither"), "SNOW"), "SNOW barely moved since the freeze");
  assert.equal(judged(v(null, null, "waiting"), "SNOW"), "Still on ice");
  assert.deepEqual(score([v(4, "wrong"), v(-4, "right"), v(-5, "right"), v(null, null)]), { right: 2, wrong: 1, neither: 0, waiting: 1 });
});
