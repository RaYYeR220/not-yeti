/**
 * Writes a diary page on testnet and reads it back, then lets a stranger try.
 * Uses the real Seal key servers and Walrus, so it can't run against a fork.
 *
 *   SPONSOR_KEY=… node scripts/diary-check.ts
 */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { NoAccessError, SealClient, SessionKey } from "@mysten/seal";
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

const no = (attempt: Promise<unknown>) => attempt.then(() => null, (e: Error) => e);
const wrongKey = await no(diary.read(found!, await key(stranger)));
assert.match(wrongKey?.message ?? "", /Only the writer/);
console.log("✓ a stranger's own keys don't open it");

// The real attack: a stranger asks the key servers for the writer's key.
const seal = new SealClient({ suiClient: client, serverConfigs: d.diary!.servers, verifyKeyServers: false });
const refused = await no(seal.fetchKeys({
  ids: [me], txBytes: await diary.approval(me), sessionKey: await key(stranger), threshold: d.diary!.threshold,
}));
assert(refused instanceof NoAccessError, `expected the key servers to refuse, got ${refused}`);
console.log(`✓ the key servers won't give a stranger the writer's: ${refused.message}`);

writeFileSync(new URL(`../results/diary-${network}.json`, import.meta.url), JSON.stringify({
  at: new Date().toISOString(), writer: me, digest, ...page, strangerRefusedWith: `${refused.constructor.name}: ${refused.message}`,
}, null, 2) + "\n");
