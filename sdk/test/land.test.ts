import { test } from "node:test";
import assert from "node:assert/strict";
import type { ClientWithCoreApi } from "@mysten/sui/client";
import { land, NotSent, Unsure } from "../src/land.ts";

const bytes = new Uint8Array([1, 2, 3]), patience = { sent: 60, lost: 15 };

/** A chain where the transaction shows up after `lands` handovers (0: never), and the answers that come back. */
function world(lands: number, answers: (Error | "ok")[], failed?: object) {
  let handed = 0;
  const waits: number[] = [];
  const client = { core: { waitForTransaction: async (o: { timeout: number }) => {
    waits.push(o.timeout);
    if (!lands || handed < lands) throw new Error("timeout");
    return failed ? { $kind: "FailedTransaction", FailedTransaction: { status: { error: failed } } } : { $kind: "Transaction" };
  } } } as unknown as ClientWithCoreApi;
  const hand = async () => { const answer = answers[handed++]; if (answer !== "ok") throw answer; };
  return { go: () => land(client, bytes, hand, patience), waits, handed: () => handed };
}

test("an ordinary transaction is handed over once", async () => {
  const w = world(1, ["ok"]);
  const { digest, refused } = await w.go();
  assert.match(digest, /^\w{40,}$/);
  assert.deepEqual([refused, w.handed(), w.waits], [null, 1, [60]]);
});

test("a lost answer isn't a lost transaction", async () => {
  const w = world(1, [new Error("connection reset"), new Error("connection reset")]);
  assert.equal((await w.go()).refused, null);
  assert.deepEqual(w.waits, [15]);
});

test("hands the same bytes over again if the first try got lost", async () => {
  const w = world(2, [new Error("connection reset"), "ok"]);
  assert.equal((await w.go()).refused, null);
  assert.deepEqual([w.handed(), w.waits], [2, [60]]);
});

test("says so when nobody knows, and gives the digest", async () => {
  await assert.rejects(world(0, [new Error("timeout"), new Error("timeout")]).go(), (e) => e instanceof Unsure && e.digest.length > 40);
  await assert.rejects(world(0, ["ok"]).go(), Unsure);
});

test("something that was never sent is reported as that, but only if every try was", async () => {
  const w = world(0, [new NotSent("Not today")]);
  await assert.rejects(w.go(), /Not today/);
  assert.equal(w.handed(), 1);
  await assert.rejects(world(0, [new Error("timeout"), new NotSent("Not today")]).go(), Unsure);
});

test("passes the contract's refusal on", async () => {
  const stop = { $kind: "MoveAbort", message: "abort", MoveAbort: { cleverError: { value: "Not yeti", constantName: "EHotTrade" } } };
  const { refused } = await world(1, ["ok"], stop).go();
  assert.deepEqual([refused!.message, refused!.code], ["Not yeti", "EHotTrade"]);
});
