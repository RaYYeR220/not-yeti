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
import { toBase64 } from "@mysten/sui/utils";
import { prepare, type Deployment } from "notyeti";
import { confirmed, createServer } from "./server.ts";

const need = (name: string) => {
  const value = process.env[name];
  if (!value) { console.error(`Set ${name}`); process.exit(1); }
  return value;
};
const network = (process.env.NOTYETI_NETWORK ?? "testnet") as Deployment["network"];
const deployment: Deployment = JSON.parse(readFileSync(
  process.env.DEPLOYMENT ?? new URL(`../../deployments/${network}.json`, import.meta.url), "utf8"));
const client = new SuiGrpcClient({ network, baseUrl: process.env.SUI_RPC ?? `https://fullnode.${network}.sui.io:443` });
const signer = Ed25519Keypair.fromSecretKey(need("NOTYETI_KEY"));
const sender = signer.toSuiAddress();
const site = process.env.NOTYETI_SITE;

const server = createServer({
  client, deployment, signer, owner: need("NOTYETI_OWNER"),
  async send(tx) {
    if (!site) {
      const bytes = await prepare(client, tx, { sender });
      const { signature } = await signer.signTransaction(bytes);
      const r = await client.core.executeTransaction({ transaction: bytes, signatures: [signature] });
      return confirmed(client, (r.Transaction ?? r.FailedTransaction).digest);
    }
    const url = new URL("/api/sponsor", site);
    const { sponsor } = await (await fetch(url)).json() as { sponsor: string };
    const bytes = await prepare(client, tx, { sender, sponsor });
    const { signature } = await signer.signTransaction(bytes);
    const response = await fetch(url, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ transaction: toBase64(bytes), signature }),
    });
    const body = await response.json().catch(() => null) as { digest?: string; error?: string } | null;
    if (!body?.digest) throw new Error(body?.error ?? (response.status === 429 ? "Too many transactions, try again in ten minutes" : "The sponsor didn't answer"));
    return confirmed(client, body.digest);
  },
});
await server.connect(new StdioServerTransport());
