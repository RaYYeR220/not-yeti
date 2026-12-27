import assert from "node:assert/strict";
import { test } from "node:test";
import replay from "../../results/replay.json" with { type: "json" };
import { crowd, hotShare, type Replay } from "../lib/crowd.ts";

const people = crowd(replay as Replay);

test("the front page's numbers are the replay's numbers", () => {
  assert.equal(people.length, 800);
  assert.equal(people.filter((p) => p.hot.length).length, 39);
  assert.equal(Math.round(hotShare(replay as Replay) * 100), 30);
  assert.equal(people.reduce((n, p) => n + p.buys.length, 0), replay.summary.buys);
  assert.equal(people.reduce((n, p) => n + p.hot.length, 0), replay.summary.hot);
});

const small = (events: Partial<Replay["events"][number]>[]): Replay => ({
  summary: replay.summary as Replay["summary"], seeds: [9, 4],
  events: events.map((e) => ({ t: 0, w: 0, side: "buy", sui: 1, why: [], ...e })),
});

test("a wallet that only sold isn't in the crowd", () => {
  assert.deepEqual(crowd(small([{ side: "sell" }, { w: 1, t: 5 }])), [{ seed: 4, buys: [5], hot: [], most: 1, label: "1 buy" }]);
});

test("labels say what each wallet did", () => {
  const label = (events: Partial<Replay["events"][number]>[]) => crowd(small(events))[0]!.label;
  assert.equal(label([{ t: 0 }, { t: 7_200 }]), "2 buys");
  assert.equal(label([{ t: 0 }, { t: 60 }, { t: 3_600, why: ["churn"] }, { t: 9_000 }]), "3 buys in an hour");
  assert.equal(label([{ why: ["rebuy"], gap: 704 }]), "Sold at a loss, back in 11 min");
  assert.equal(label([{ why: ["rebuy"], gap: 5 }]), "Sold at a loss, back in 1 min");
  assert.equal(label([{ why: ["oversize"] }]), "Over 3 times the usual size");
});
