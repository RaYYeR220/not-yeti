import { SuiGrpcClient } from "@mysten/sui/grpc";
import { Ed25519Keypair } from "@mysten/sui/keypairs/ed25519";
import { deployment } from "../lib/deployment.ts";

export const client = new SuiGrpcClient({
  network: deployment.network,
  baseUrl: process.env.SUI_RPC ?? `https://fullnode.${deployment.network}.sui.io:443`,
});

/** Keys are read when they're needed, so a build works without them. */
export function key(name: "SPONSOR_KEY" | "LOFI_KEY"): Ed25519Keypair {
  const secret = process.env[name];
  if (!secret) throw new Error(`${name} is not set`);
  return Ed25519Keypair.fromSecretKey(secret);
}
