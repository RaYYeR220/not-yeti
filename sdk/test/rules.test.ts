import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { confirmFrom, type IceBlock } from "../src/reads.ts";
import { CHURN, DEFAULT_RULES, flagsFor, isLoosening, OVERSIZE, reasons, REBUY, RULE_BOUNDS, type Rules } from "../src/rules.ts";

const calm = { lossAgeMs: null, buysLastHour: 0, recentSizes: [], amount: 1n };

test("the defaults are inside the limits", () => {
  for (const [key, [min, max]] of Object.entries(RULE_BOUNDS)) {
    const value = DEFAULT_RULES[key as keyof Rules];
    assert(value >= min && value <= max, key);
  }
});

test("only a softer rule has to wait", () => {
  const softer: Record<keyof Rules, number> = {
    rebuyWindowMs: -1, calmBuys: 1, oversizePct: 1, freezeMs: -1, aiMaxMs: -1, exitDelayMs: -1,
  };
  for (const [key, step] of Object.entries(softer) as [keyof Rules, number][]) {
    assert(isLoosening(DEFAULT_RULES, { ...DEFAULT_RULES, [key]: DEFAULT_RULES[key] + step }), key);
    assert(!isLoosening(DEFAULT_RULES, { ...DEFAULT_RULES, [key]: DEFAULT_RULES[key] - step }), key);
  }
  assert(!isLoosening(DEFAULT_RULES, DEFAULT_RULES));
  // One softer rule is enough, however strict the others get.
  assert(isLoosening(DEFAULT_RULES, { ...DEFAULT_RULES, freezeMs: 3_600_000, calmBuys: 3 }));
});

test("flags a rebuy inside the window, not at its end", () => {
  const w = DEFAULT_RULES.rebuyWindowMs;
  assert.equal(flagsFor(DEFAULT_RULES, { ...calm, lossAgeMs: w - 1 }), REBUY);
  assert.equal(flagsFor(DEFAULT_RULES, { ...calm, lossAgeMs: w }), 0);
});

test("the third buy in an hour is hot", () => {
  assert.equal(flagsFor(DEFAULT_RULES, { ...calm, buysLastHour: 1 }), 0);
  assert.equal(flagsFor(DEFAULT_RULES, { ...calm, buysLastHour: 2 }), CHURN);
});

test("size counts only with three earlier buys, and only above the limit", () => {
  assert.equal(flagsFor(DEFAULT_RULES, { ...calm, recentSizes: [1n, 1n], amount: 100n }), 0);
  assert.equal(flagsFor(DEFAULT_RULES, { ...calm, recentSizes: [10n, 20n, 30n], amount: 60n }), 0);
  assert.equal(flagsFor(DEFAULT_RULES, { ...calm, recentSizes: [10n, 20n, 30n], amount: 61n }), OVERSIZE);
});

test("names every broken rule", () => {
  assert.deepEqual(reasons(0), []);
  assert.deepEqual(reasons(REBUY | CHURN | OVERSIZE), ["rebuy", "churn", "oversize"]);
});

test("limits and flags match rules.move", () => {
  const move = readFileSync(new URL("../../move/notyeti/sources/rules.move", import.meta.url), "utf8");
  const value = (name: string) => Number(move.match(new RegExp(`const ${name}: u\\d+ = ([\\d_]+)`))![1]!.replaceAll("_", ""));
  assert.deepEqual([value("REBUY"), value("CHURN"), value("OVERSIZE")], [REBUY, CHURN, OVERSIZE]);
  assert.equal(value("MIN_FREEZE_MS"), RULE_BOUNDS.freezeMs[0]);
  assert.equal(value("HOUR_MS"), RULE_BOUNDS.freezeMs[1]);
  assert.equal(value("MAX_AI_MS"), RULE_BOUNDS.aiMaxMs[1]);
  assert.equal(value("DAY_MS"), RULE_BOUNDS.exitDelayMs[1]);
});

test("a loss after the freeze holds a frozen buy back, one before it doesn't", () => {
  const MIN = 60_000;
  const block = { coinType: "meme", frozenAt: 100 * MIN, thawAt: 110 * MIN, confirmBy: 170 * MIN } as IceBlock;
  const from = (lastLossAt: number | null, rebuyWindowMs = 60 * MIN) =>
    confirmFrom({ positions: { meme: { tracked: 0n, cost: 0n, lastLossAt } }, rules: { ...DEFAULT_RULES, rebuyWindowMs } }, block);
  assert.equal(confirmFrom({ positions: {}, rules: DEFAULT_RULES }, block), block.thawAt);
  assert.equal(from(null), block.thawAt);
  assert.equal(from(100 * MIN), block.thawAt);
  assert.equal(from(100 * MIN + 1), 160 * MIN + 1);
  assert.equal(from(110 * MIN), null);
  assert.equal(from(110 * MIN - 1), 170 * MIN - 1);
  assert.equal(from(105 * MIN, 2 * MIN), block.thawAt);
  assert.equal(from(105 * MIN, 0), block.thawAt);
});
