import { test } from "node:test";
import assert from "node:assert/strict";
import { formatAmount, parseAmount } from "../src/amount.ts";

test("reads plain amounts exactly", () => {
  assert.equal(parseAmount("12.5", 9), 12_500_000_000n);
  assert.equal(parseAmount("0.000000001", 9), 1n);
  assert.equal(parseAmount(" 7 ", 0), 7n);
});

test("refuses anything else", () => {
  for (const bad of ["", "0", "0.0", "-1", "1e9", "1,000", "0x10", "1.", ".5", "NaN", "0.0000000001"]) {
    assert.throws(() => parseAmount(bad, 9), Error, bad);
  }
  assert.throws(() => parseAmount("99999999999999", 9), /too large/);
});

test("writes them back without noise", () => {
  assert.equal(formatAmount(12_500_000_000n, 9), "12.5");
  assert.equal(formatAmount(1_000_000_000n, 9), "1");
  assert.equal(formatAmount(1n, 9), "0");
  assert.equal(formatAmount(1n, 9, 9), "0.000000001");
});
