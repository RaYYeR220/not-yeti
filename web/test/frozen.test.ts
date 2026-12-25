import { test } from "node:test";
import assert from "node:assert/strict";
import { Actions, DEFAULT_RULES, type Deployment, type IglooState } from "notyeti";
import { factsFrom } from "../server/frozen.ts";

const id = (n: number) => `0x${n.toString(16).padStart(64, "0")}`;
const play = `${id(1)}::play::PLAY`, snow = `${id(1)}::snow::SNOW`;
const act = new Actions({
  markets: [{ pool: id(9), baseIsA: true, base: { type: snow, symbol: "SNOW", decimals: 9 }, quote: { type: play, symbol: "PLAY", decimals: 9 } }],
} as unknown as Deployment);
const T = 1_800_000_000_000, MIN = 60_000, UNIT = 1_000_000_000n;
const igloo = {
  rules: DEFAULT_RULES,
  positions: { [snow]: { tracked: 0n, cost: 0n, lastLossAt: T - 4 * MIN } },
  buys: [{ at: T - 90 * MIN, size: 20n * UNIT }, { at: T - 10 * MIN, size: 40n * UNIT }],
  ice: [{ id: id(5), coinType: snow, amount: 100n * UNIT, reasons: ["rebuy"], frozenAt: T, thawAt: T + 10 * MIN, lofiAddedMs: 25 * MIN }],
} as unknown as IglooState;

test("reads the situation from the igloo", () => {
  assert.deepEqual(factsFrom(igloo, id(5), act, T + MIN), {
    amount: 100, quote: "PLAY", coin: "SNOW", reasons: ["rebuy"], minutesLeft: 9, minutesSinceLoss: 5,
    buysLastHour: 1, usualSize: 30, rules: DEFAULT_RULES, room: 5,
  });
});

test("has nothing to say about a block that melted or never was", () => {
  assert.equal(factsFrom(igloo, id(5), act, T + 10 * MIN), null);
  assert.equal(factsFrom(igloo, id(6), act, T), null);
});
