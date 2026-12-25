import { test } from "node:test";
import assert from "node:assert/strict";
import { ask, ipKey } from "../server/limit.ts";

const from = (ip: string) => new Request("https://x.test", { headers: { "x-real-ip": ip } });
const quiet = <T>(run: () => Promise<T>) => { const { error } = console; console.error = () => {}; return run().finally(() => { console.error = error; }); };

test("asks for every key and lets a calm trader through", async () => {
  const seen: string[] = [];
  assert.equal(await ask(async (_, o) => (seen.push(o.rateLimitKey), { rateLimited: false }), from("1.1.1.1"), ["a", "b"]), true);
  assert.deepEqual(seen, ["a", "b"]);
});

test("one full bucket is enough to stop", async () => {
  assert.equal(await ask(async (_, o) => ({ rateLimited: o.rateLimitKey === "b" }), from("1.1.1.1"), ["a", "b"]), false);
});

test("says no when the rule is missing or the counter is down", async () => {
  assert.equal(await ask(async () => ({ rateLimited: false, error: "not-found" }), from("1.1.1.1"), ["a"]), false);
  assert.equal(await quiet(() => ask(async () => { throw new Error("timeout"); }, from("1.1.1.1"), ["a"])), false);
});

test("counts an IPv6 home once", () => {
  assert.equal(ipKey(from("203.0.113.9")), "203.0.113.9");
  assert.equal(ipKey(from("2001:db8:1:2:aaaa:bbbb:cccc:dddd")), "2001:db8:1:2");
  assert.equal(ipKey(from("2001:0db8:1:2::1")), "2001:db8:1:2");
  assert.equal(ipKey(from("2001:db8::1")), "2001:db8:0:0");
  assert.notEqual(ipKey(from("2001:db8:1:3::1")), ipKey(from("2001:db8:1:2::1")));
});
