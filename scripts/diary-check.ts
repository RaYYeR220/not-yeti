/**
 * Writes a diary page on testnet and reads it back, then lets a stranger try.
 * Uses the real Seal key servers and Walrus, so it can't run against a fork.
 *
 *   SPONSOR_KEY=… node scripts/diary-check.ts
 */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { SessionKey } from "@mysten/seal";
import { Ed25519Keypair } from "@mysten/sui/keypairs/ed25519";
import { Transaction } from "@mysten/sui/transactions";
import { prepare } from "../sdk/src/index.ts";
import { Diary, type Entry } from "../sdk/src/diary.ts";
import { pay } from "../web/server/pay.ts";
import { client, loadDeployment, network } from "./env.ts";

const d = loadDeployment();
const diary = new Diary(client, d.diary!);
const sponsor = Ed25519Keypair.fromSecretKey(process.env.SPONSOR_KEY!);
const writer = new Ed25519Keypair(), stranger = new Ed25519Keypair();
const me = writer.toSuiAddress();
const key = async (who: Ed25519Keypair): Promise<SessionKey> => {
  const k = await diary.unlock(who.toSuiAddress());
  await k.setPersonalMessageSignature((await who.signPersonalMessage(k.getPersonalMessage())).signature);
  return k;
};

const entry: Entry = { trade: "100 PLAY into SNOW", reasons: ["rebuy"], ending: "cancelled", note: "Sold at a loss and wanted it back at once." };
const page = await diary.upload(me, entry);
console.log(`✓ stored on Walrus as ${page.blobId}, until epoch ${page.untilEpoch}`);

const tx = new Transaction();
diary.keep(tx, page);
const bytes = await prepare(client, tx, { sender: me, sponsor: sponsor.toSuiAddress() });
const { digest } = await pay({ client, deployment: d, sponsor, bytes, signature: (await writer.signTransaction(bytes)).signature });
await client.waitForTransaction({ digest });
const [found] = await diary.pages(me);
assert.equal(found!.blobId, page.blobId);
console.log(`✓ noted on Sui in ${digest}`);

const stored = new Uint8Array(await (await fetch(`${d.diary!.aggregator}/v1/blobs/${page.blobId}`)).arrayBuffer());
assert(!new TextDecoder().decode(stored).includes("loss"));
console.log(`✓ what Walrus holds is unreadable (${stored.length} bytes)`);

assert.deepEqual(await diary.read(found!, await key(writer)), entry);
console.log("✓ the writer reads it back");

const refused = await diary.read(found!, await key(stranger)).then(() => null, (e: Error) => e);
assert(refused, "a stranger read the diary");
console.log(`✓ a stranger is refused: ${refused.constructor.name}: ${refused.message}`);

writeFileSync(new URL(`../results/diary-${network}.json`, import.meta.url), JSON.stringify({
  at: new Date().toISOString(), writer: me, digest, ...page, strangerRefusedWith: `${refused.constructor.name}: ${refused.message}`,
}, null, 2) + "\n");
