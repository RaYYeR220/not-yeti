#!/usr/bin/env node
/**
 * NOTYETI_KEY     the agent's own key (suiprivkey…), with a trading permission
 * NOTYETI_OWNER   address of the igloo's owner
 * NOTYETI_NETWORK testnet (default) or mainnet
 * NOTYETI_SITE    pays the gas through this site's sponsor; leave out to pay it yourself
 */
import { readFileSync } from "node:fs";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { SuiGrpcClient } from "@mysten/sui/grpc";
import { Ed25519Keypair } from "@mysten/sui/keypairs/ed25519";
import { fromBase64 } from "@mysten/sui/utils";
import { land, prepare, relay, type Deployment } from "notyeti";
import { createServer } from "./server.ts";

const need = (name: string) => {
  const value = process.env[name];
  if (!value) { console.error(`Set ${name}`); process.exit(1); }
  return value;
};
const network = (process.env.NOTYETI_NETWORK ?? "testnet") as Deployment["network"];
const deployment: Deployment | null = JSON.parse(readFileSync(
  process.env.DEPLOYMENT ?? new URL(`../../deployments/${network}.json`, import.meta.url), "utf8"));
if (!deployment) { console.error(`Not Yeti isn't on ${network} yet`); process.exit(1); }
const client = new SuiGrpcClient({ network, baseUrl: process.env.SUI_RPC ?? `https://fullnode.${network}.sui.io:443` });
const signer = Ed25519Keypair.fromSecretKey(need("NOTYETI_KEY"));
const sender = signer.toSuiAddress();
const site = process.env.NOTYETI_SITE;

async function whoPays(url: URL): Promise<string> {
  const { sponsor } = await fetch(url).then((r) => r.json()).catch(() => ({})) as { sponsor?: string | null };
  if (!sponsor) throw new Error("The sponsor can't pay right now. Leave out NOTYETI_SITE to pay the gas yourself");
  return sponsor;
}

const server = createServer({
  client, deployment, signer, owner: need("NOTYETI_OWNER"),
  async send(tx) {
    const url = site && new URL(`/api/sponsor?network=${network}`, site);
    const sponsor = url ? await whoPays(url) : undefined;
    const signed = await signer.signTransaction(await prepare(client, tx, { sender, sponsor }));
    const bytes = fromBase64(signed.bytes);
    const { digest, refused } = await land(client, bytes, url
      ? () => relay(url, signed)
      : () => client.core.executeTransaction({ transaction: bytes, signatures: [signed.signature] }));
    if (refused) throw new Error(refused.message);
    return digest;
  },
});
await server.connect(new StdioServerTransport());
