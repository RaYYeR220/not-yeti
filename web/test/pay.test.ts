import { test } from "node:test";
import assert from "node:assert/strict";
import { Ed25519Keypair } from "@mysten/sui/keypairs/ed25519";
import { Transaction } from "@mysten/sui/transactions";
import { isValidTransactionSignature } from "@mysten/sui/verify";
import { Unsure, type Deployment } from "notyeti";
import { MAX_DEPOSIT, pay } from "../server/pay.ts";
import { NotSponsored } from "../server/sponsor.ts";

const id = (n: number) => `0x${n.toString(16).padStart(64, "0")}`;
const CHAIN = "69WiPg3DAQiwdxfncX6wYQ2siKwAe6L9BZthQea3JNMD";
const deployment = { core: id(0xa2), adapter: id(0xa3) } as Deployment;
const trader = new Ed25519Keypair(), sponsor = new Ed25519Keypair();

const tx = new Transaction();
tx.setSender(trader.toSuiAddress());
tx.setGasOwner(sponsor.toSuiAddress());
tx.setGasPayment([]);
tx.setGasPrice(1000);
tx.setGasBudget(30_000_000);
tx.setExpiration({ ValidDuring: { minEpoch: 100, maxEpoch: 101, minTimestamp: null, maxTimestamp: null, chain: CHAIN, nonce: 1 } });
tx.moveCall({ target: `${id(0xa2)}::igloo::check` });
const bytes = await tx.build() as Uint8Array<ArrayBuffer>;
const { signature } = await trader.signTransaction(bytes);

/** A network that says how much this transaction would store, and remembers what was sent. */
function network(storageCost: bigint, storageRebate = 0n, o: { fails?: boolean; done?: boolean; cut?: "landed" | "lost" } = {}) {
  const sent: string[][] = [];
  const client = { core: {
    getChainIdentifier: async () => ({ chainIdentifier: CHAIN }),
    getCurrentSystemState: async () => ({ systemState: { epoch: "100", referenceGasPrice: "1000" } }),
    verifySignature: async (o: { transaction: Uint8Array; signature: string; address: string }) =>
      ({ valid: await isValidTransactionSignature(o.transaction, o.signature, { offline: true, address: o.address }) }),
    getTransaction: async () => { if (!o.done) throw new Error("not found"); return {}; },
    simulateTransaction: async () => o.fails ? { $kind: "FailedTransaction", FailedTransaction: {} } : ({ $kind: "Transaction", Transaction: { effects: { gasUsed: { storageCost: `${storageCost}`, storageRebate: `${storageRebate}` } } } }),
    executeTransaction: async (tx: { signatures: string[] }) => { sent.push(tx.signatures); if (o.cut) throw new Error("connection reset"); },
    waitForTransaction: async () => { if (o.cut === "lost") throw new Error("timeout"); },
  } } as never;
  return { sent, client };
}
const refuse = (why: RegExp) => (e: unknown) => e instanceof NotSponsored && why.test(e.message);

test("signs and sends an ordinary transaction", async () => {
  const n = network(MAX_DEPOSIT + 5n, 5n);
  assert.match((await pay({ client: n.client, deployment, sponsor, bytes, signature })).digest, /^\w{40,}$/);
  assert.equal(n.sent[0]!.length, 2);
});

test("won't fill up storage that the trader could cash in", async () => {
  const n = network(MAX_DEPOSIT + 1n);
  await assert.rejects(pay({ client: n.client, deployment, sponsor, bytes, signature }), refuse(/stores too much/));
  assert.equal(n.sent.length, 0);
});

test("lets a refusal land only on a small budget", async () => {
  const n = network(0n, 0n, { fails: true });
  await assert.rejects(pay({ client: n.client, deployment, sponsor, bytes, signature }), refuse(/would fail/));
  const small = Transaction.from(bytes);
  small.setGasBudget(10_000_000);
  const b = await small.build() as Uint8Array<ArrayBuffer>;
  await pay({ client: n.client, deployment, sponsor, bytes: b, signature: (await trader.signTransaction(b)).signature });
  assert.equal(n.sent.length, 1);
});

test("a repeated transaction isn't sent or paid for again", async () => {
  const n = network(1n, 0n, { done: true });
  const { digest } = await pay({ client: n.client, deployment, sponsor, bytes, signature });
  assert.match(digest, /^\w{40,}$/);
  assert.equal(n.sent.length, 0);
});

test("won't pay on a stranger's signature", async () => {
  const n = network(1n);
  const { signature: wrong } = await new Ed25519Keypair().signTransaction(bytes);
  await assert.rejects(pay({ client: n.client, deployment, sponsor, bytes, signature: wrong }), refuse(/doesn't match/));
  assert.equal(n.sent.length, 0);
});

test("a lost answer is looked up before anyone says it wasn't sent", async () => {
  const landed = network(1n, 0n, { cut: "landed" });
  const { digest } = await pay({ client: landed.client, deployment, sponsor, bytes, signature });
  await assert.rejects(
    pay({ client: network(1n, 0n, { cut: "lost" }).client, deployment, sponsor, bytes, signature }),
    (e) => e instanceof Unsure && e.digest === digest);
});
