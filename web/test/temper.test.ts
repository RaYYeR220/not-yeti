import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_RULES, flagsFor, reasons, type IglooState, type Market } from "notyeti";
import { temper } from "../lib/temper.ts";

const MIN = 60_000, HOUR = 60 * MIN, T = 1_800_000_000_000, UNIT = 1_000_000_000n;
const market = { base: { type: "snow", symbol: "SNOW", decimals: 9 }, quote: { type: "play", symbol: "PLAY", decimals: 9 } } as Market;
const igloo = (buys: [number, bigint][], lossAgo: number | null = null) => ({
  rules: DEFAULT_RULES, buys: buys.map(([ago, size]) => ({ at: T - ago, size: size * UNIT })),
  positions: { snow: { tracked: 0n, cost: 0n, lastLossAt: lossAgo === null ? null : T - lossAgo } },
}) as unknown as IglooState;
const read = (i: IglooState) => Object.fromEntries(temper(i, [market], T, (c) => c.type).map((r) => [r.rule, r]));

test("a new igloo is calm", () => {
  const r = read(igloo([]));
  assert.deepEqual([r.churn!.state, r.churn!.hot], ["0 of 2", null]);
  assert.equal(r.oversize!.state, "Known after 3 more buys");
  assert.deepEqual([r.rebuy!.state, r.rebuy!.hot], ["Nothing in the last 1 hour", null]);
});

test("says when the next buy is calm again", () => {
  // Three buys in the hour, two allowed: the second newest has to age out.
  const r = read(igloo([[50 * MIN, 10n], [20 * MIN, 10n], [5 * MIN, 10n]]));
  assert.equal(r.churn!.state, "3 of 2");
  assert.equal(r.churn!.hot, "The next one freezes for 40:00 more");
  assert.equal(r.oversize!.state, "30 PLAY");
});

test("agrees with the rule the contract runs", () => {
  const buys: [number, bigint][] = [[50 * MIN, 10n], [20 * MIN, 10n], [5 * MIN, 10n]];
  const at = (now: number) => reasons(flagsFor(DEFAULT_RULES, {
    lossAgeMs: null, buysLastHour: buys.filter(([ago]) => now + ago < HOUR).length, recentSizes: buys.map(([, s]) => s), amount: 1n,
  }));
  assert.deepEqual(at(40 * MIN - 1), ["churn"]);
  assert.deepEqual(at(40 * MIN), []);
});

test("names the coin that was sold at a loss, until the window is over", () => {
  assert.equal(read(igloo([], 12 * MIN)).rebuy!.hot, "Buying SNOW back freezes for 48:00 more");
  assert.equal(read(igloo([], HOUR)).rebuy!.hot, null);
});
