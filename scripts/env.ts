import { readFileSync } from "node:fs";
import { SuiGrpcClient } from "@mysten/sui/grpc";
import type { Signer } from "@mysten/sui/cryptography";
import { Ed25519Keypair } from "@mysten/sui/keypairs/ed25519";
import { Inputs, Transaction } from "@mysten/sui/transactions";
import { normalizeSuiAddress } from "@mysten/sui/utils";
import { refusal, type Deployment } from "../sdk/src/index.ts";

/** NETWORK=testnet|mainnet, SUI_RPC overrides the node, ADMIN_KEY is a suiprivkey… string. */
export const network = (process.env.NETWORK ?? "testnet") as Deployment["network"];
export const client = new SuiGrpcClient({
  network, baseUrl: process.env.SUI_RPC ?? `https://fullnode.${network}.sui.io:443`,
});

export function adminKey(): Ed25519Keypair {
  const key = process.env.ADMIN_KEY;
  if (!key) throw new Error("Set ADMIN_KEY");
  return Ed25519Keypair.fromSecretKey(key);
}

export const deploymentFile = process.env.DEPLOYMENT ?? new URL(`../deployments/${network}.json`, import.meta.url);
export const loadDeployment = (): Deployment => JSON.parse(readFileSync(deploymentFile, "utf8"));

export class Refused extends Error {
  readonly code: string | null;
  readonly digest: string;
  constructor(message: string, code: string | null, digest: string) { super(message); this.code = code; this.digest = digest; }
}

/** Signs, sends, waits. Throws the contract's own sentence if it refuses. */
export async function send(signer: Signer, tx: Transaction) {
  tx.setSenderIfNotSet(signer.toSuiAddress());
  const result = await client.signAndExecuteTransaction({
    transaction: tx, signer, include: { effects: true, events: true, objectTypes: true },
  });
  const t = result.Transaction ?? result.FailedTransaction;
  await client.waitForTransaction({ result });
  if (!t.status.success) {
    const r = refusal(t.status.error);
    throw new Refused(r.message, r.code, t.digest);
  }
  return t;
}

const READ_ONLY = new Set(["0x6", "0x8"].map((id) => normalizeSuiAddress(id)));

/**
 * Fills in objects and gas by hand. Normally the client dry-runs a transaction
 * first and stops there if it would fail; this way the refusal reaches the chain
 * and leaves a digest anyone can look up.
 */
export async function withoutDryRun(signer: Signer, tx: Transaction): Promise<Transaction> {
  const data = tx.getData();
  const open = data.inputs.flatMap((i) => (i.$kind === "UnresolvedObject" ? [i.UnresolvedObject.objectId] : []));
  const { objects } = await client.getObjects({ objectIds: open });
  const refs = new Map(objects.map((o) => {
    if (o instanceof Error) throw o;
    return [o.objectId, o] as const;
  }));
  data.inputs = data.inputs.map((input) => {
    if (input.$kind !== "UnresolvedObject") return input;
    const o = refs.get(normalizeSuiAddress(input.UnresolvedObject.objectId))!;
    return o.owner.$kind === "Shared"
      ? Inputs.SharedObjectRef({
          objectId: o.objectId, initialSharedVersion: o.owner.Shared.initialSharedVersion, mutable: !READ_ONLY.has(o.objectId),
        })
      : Inputs.ObjectRef({ objectId: o.objectId, version: o.version, digest: o.digest });
  });
  const ready = Transaction.from(JSON.stringify(data));
  const sender = signer.toSuiAddress();
  const [{ referenceGasPrice }, coins] = await Promise.all([client.getReferenceGasPrice(), client.listCoins({ owner: sender })]);
  ready.setSender(sender);
  ready.setGasPrice(BigInt(referenceGasPrice));
  ready.setGasBudget(50_000_000);
  ready.setGasPayment(coins.objects.map((c) => ({ objectId: c.objectId, version: c.version, digest: c.digest })));
  return ready;
}
