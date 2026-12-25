import { test } from "node:test";
import assert from "node:assert/strict";
import { deal, dropRun, loadRun, saveRun } from "../lib/run.ts";

const store = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};

test("a half-finished game survives a reload, and only its own", () => {
  const s = store();
  saveRun(s, "0x1", [[0, 1, 2], [3]]);
  assert.deepEqual(loadRun(s, "0x1"), [[0, 1, 2], [3]]);
  assert.deepEqual(loadRun(s, "0x2"), []);
  dropRun(s, "0x1");
  assert.deepEqual(loadRun(s, "0x1"), []);
});

test("ignores anything that isn't a game", () => {
  const s = store();
  for (const junk of ["{", "null", "[[4]]", "[1]", "[[0],[0],[0],[0]]", '["0"]']) {
    s.setItem("not-yeti:run:0x1", junk);
    assert.deepEqual(loadRun(s, "0x1"), [], junk);
  }
});

test("deals different boards", () => {
  for (let i = 0; i < 200; i++) assert.equal(new Set(deal(4)).size, 3);
  assert.deepEqual(deal(60, 3, () => 0), [0, 1, 2]);
  assert.equal(Math.max(...deal(60, 3, () => 0.999999)), 59);
});
