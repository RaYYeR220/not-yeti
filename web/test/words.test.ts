import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_RULES, type IglooState, type Market } from "notyeti";
import { amount, countdown, duration, parseAddress, roughly, why } from "../lib/words.ts";

const MIN = 60_000, T = 1_800_000_000_000, UNIT = 1_000_000_000n;

test("countdowns never show zero early", () => {
  assert.equal(countdown(600_000), "10:00");
  assert.equal(countdown(1), "0:01");
  assert.equal(countdown(0), "0:00");
  assert.equal(countdown(-5_000), "0:00");
  assert.equal(countdown(3_729_000), "1:02:09");
});

test("durations read like speech", () => {
  assert.equal(duration(600_000), "10 minutes");
  assert.equal(duration(90 * MIN), "1 hour 30 minutes");
  assert.equal(duration(24 * 60 * MIN), "1 day");
  assert.equal(duration(0), "0 minutes");
  assert.equal(roughly(90 * MIN), "1 hour");
});

test("takes a whole Sui address and nothing shorter", () => {
  const sui = `0x${"Ab".repeat(32)}`;
  assert.equal(parseAddress(` ${sui}\n`), sui.toLowerCase());
  // An Ethereum address. Padded with zeros it would look fine, and the coins would be gone.
  assert.equal(parseAddress(`0x${"ab".repeat(20)}`), null);
  for (const text of ["", "0x2", sui.slice(2), `${sui}0`]) assert.equal(parseAddress(text), null);
});

test("amounts stay readable at any size", () => {
  assert.equal(amount(1_234_567_800_000n, 9), "1,234.6");
  assert.equal(amount(12_345_678_900n, 9), "12.346");
  assert.equal(amount(1_234_567n, 9), "0.001235");
  assert.equal(amount(1n, 9), "less than 0.000001");
  assert.equal(amount(0n, 9), "0");
});

const market = { base: { type: "snow", symbol: "SNOW", decimals: 9 }, quote: { type: "play", symbol: "PLAY", decimals: 9 } } as Market;
const igloo = {
  rules: DEFAULT_RULES,
  positions: { snow: { tracked: 0n, cost: 0n, lastLossAt: T - 4 * MIN } },
  buys: [{ at: T - 90 * MIN, size: 20n * UNIT }, { at: T - 10 * MIN, size: 40n * UNIT }, { at: T - 5 * MIN, size: 30n * UNIT }],
} as unknown as IglooState;
const o = { igloo, market, coinType: "snow", size: 150n * UNIT, frozenAt: T, now: T };

test("reasons use the trader's own numbers", () => {
  assert.equal(why("rebuy", o), "You sold SNOW at a loss 4 minutes earlier.");
  assert.equal(why("churn", o), "Your third buy within an hour. You allow 2.");
  assert.equal(why("oversize", o), "5 times your usual 30 PLAY. You allow 3.");
});

test("a buy just made counts even while the page's clock is behind", () => {
  const typing = { ...o, frozenAt: null, now: T - 11 * MIN };
  assert.equal(why("churn", typing), "Your third buy within an hour. You allow 2.");
  assert.equal(why("oversize", typing), "5 times your usual 30 PLAY. You allow 3.");
  assert.equal(why("rebuy", typing), "You sold SNOW at a loss 1 minute earlier.");
});

test("what happened after the freeze doesn't rewrite its reasons", () => {
  const later = { ...igloo, positions: { snow: { tracked: 0n, cost: 0n, lastLossAt: T + MIN } }, buys: [...igloo.buys, { at: T + MIN, size: 900n * UNIT }] } as IglooState;
  assert.equal(why("rebuy", { ...o, igloo: later }), "You had just sold SNOW at a loss.");
  assert.equal(why("churn", { ...o, igloo: later }), "Your third buy within an hour. You allow 2.");
  assert.equal(why("oversize", { ...o, igloo: later }), "5 times your usual 30 PLAY. You allow 3.");
});
