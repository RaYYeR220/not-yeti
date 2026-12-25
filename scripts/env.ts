import { readFileSync } from "node:fs";
import { SuiGrpcClient } from "@mysten/sui/grpc";
import type { Signer } from "@mysten/sui/cryptography";
import { Ed25519Keypair } from "@mysten/sui/keypairs/ed25519";
import type { Transaction } from "@mysten/sui/transactions";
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
