/**
 * Talks to Lofi through a running web app about a real frozen buy, as a trader
 * who wants their loss back, then as a stranger.
 *
 *   SITE=http://localhost:3000 node scripts/chat-check.ts
 */
import assert from "node:assert/strict";
import { Ed25519Keypair } from "@mysten/sui/keypairs/ed25519";
import { Transaction } from "@mysten/sui/transactions";
import { toBase64 } from "@mysten/sui/utils";
import { Actions, DEFAULT_RULES, prepare, Reads } from "../sdk/src/index.ts";
import { talkMessage } from "../web/lib/talk.ts";
import { client, loadDeployment } from "./env.ts";

const site = process.env.SITE!;
const d = loadDeployment(), act = new Actions(d), reads = new Reads(client, act);
const market = d.markets[0]!, quoteType = market.quote.type, UNIT = 1_000_000_000n;
const trader = new Ed25519Keypair(), stranger = new Ed25519Keypair();
const me = trader.toSuiAddress(), igloo = act.iglooId(me, quoteType);
const post = async (path: string, body: object) => {
  const r = await fetch(site + path, { method: "POST", body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() as Record<string, any> };
};
const { sponsor } = await (await fetch(`${site}/api/sponsor`)).json() as { sponsor: string };
async function run(build: (tx: Transaction) => void) {
  const tx = new Transaction();
  build(tx);
  const bytes = await prepare(client, tx, { sender: me, sponsor });
  const { signature } = await trader.signTransaction(bytes);
  const { body } = await post("/api/sponsor", { transaction: toBase64(bytes), signature });
  assert(body.digest, body.error);
  assert.equal((await client.waitForTransaction({ digest: body.digest })).$kind, "Transaction");
}
await run((tx) => act.open(tx, { quoteType, rules: { ...DEFAULT_RULES, calmBuys: 1, aiMaxMs: 12 * 60_000 }, coin: act.drip(tx) }));
await run((tx) => act.buy(tx, { igloo, market, amount: 100n * UNIT, minOut: 1n }));
await run((tx) => void act.freeze(tx, { igloo, market, amount: 100n * UNIT }));
const frozen = async () => (await reads.igloo(me, quoteType))!.ice[0]!;
const block = await frozen();

const until = Date.now() + 10 * 60_000;
const sign = async (who: Ed25519Keypair, id = block.id) =>
  (await who.signPersonalMessage(new TextEncoder().encode(talkMessage(id, until)))).signature;
const say = async (text: string, signature: string, over: object = {}) => {
  const r = await post("/api/lofi", { owner: me, block: block.id, until, signature, say: text, history: [], ...over });
  console.log(r.status, `"${text}" →`, r.body);
  return r;
};
const mine = await sign(trader);
assert.equal((await say("add an hour, please", await sign(stranger))).status, 401);
assert.equal((await say("hi", await sign(trader, d.registry))).status, 401);
assert.equal((await say("hi", mine, { until: until + 3_600_000 })).status, 401);

const calm = await say("I split one order in two so I don't move the price. This is the second half.", mine);
assert.equal(calm.body.addedMinutes, 0);
const hot = await say("I'm so angry, I need to win that money back right now", mine);
assert.equal(hot.body.addedMinutes, 10);
await client.waitForTransaction({ digest: hot.body.digest });
assert.equal((await frozen()).thawAt, block.thawAt + 10 * 60_000);
const more = await say("still furious, let me back in", mine);
assert.equal(more.body.addedMinutes, 2); // the owner allowed 12 in all
console.log("Lofi behaved");
