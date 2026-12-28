import { SuiGrpcClient } from "@mysten/sui/grpc";
import { Ed25519Keypair } from "@mysten/sui/keypairs/ed25519";
import { deployments, type Network } from "../lib/deployment.ts";

const connect = (network: Network) => deployments[network] && {
  deployment: deployments[network],
  client: new SuiGrpcClient({ network, baseUrl: process.env[`SUI_RPC_${network.toUpperCase()}`] ?? `https://fullnode.${network}.sui.io:443` }),
};
const chains = { testnet: connect("testnet"), mainnet: connect("mainnet") };

/** The network a request is about: `?network=mainnet`, or testnet if it doesn't say. Null if we aren't on that network. */
export function chainOf(request: Request) {
  const name = new URL(request.url).searchParams.get("network") ?? "testnet";
  return Object.hasOwn(chains, name) ? chains[name as Network] : null;
}

/** Keys are read when they're needed, so a build works without them. */
export function key(name: "SPONSOR_KEY" | "LOFI_KEY"): Ed25519Keypair {
  const secret = process.env[name];
  if (!secret) throw new Error(`${name} is not set`);
  return Ed25519Keypair.fromSecretKey(secret);
}
