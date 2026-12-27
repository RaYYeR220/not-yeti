/**
 * An AI agent's day, over the real MCP protocol: it looks, trades, gets stopped,
 * freezes the buy, and loses its permission. SITE is a running web app, which
 * pays the gas.
 *
 *   SITE=http://localhost:3000 node scripts/mcp-check.ts
 */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { Ed25519Keypair } from "@mysten/sui/keypairs/ed25519";
import { Transaction } from "@mysten/sui/transactions";
import { toBase64 } from "@mysten/sui/utils";
import { Actions, DEFAULT_RULES, prepare, Reads } from "../sdk/src/index.ts";
import { client, loadDeployment, network } from "./env.ts";

const site = process.env.SITE!;
const d = loadDeployment(), act = new Actions(d);
const quoteType = d.markets[0]!.quote.type, UNIT = 1_000_000_000n;
const owner = new Ed25519Keypair(), agent = new Ed25519Keypair();
const igloo = act.iglooId(owner.toSuiAddress(), quoteType);
const { sponsor } = await (await fetch(`${site}/api/sponsor`)).json() as { sponsor: string };

async function asOwner(build: (tx: Transaction) => void) {
  const tx = new Transaction();
  build(tx);
  const bytes = await prepare(client, tx, { sender: owner.toSuiAddress(), sponsor });
  const { signature } = await owner.signTransaction(bytes);
  const r = await (await fetch(`${site}/api/sponsor`, {
    method: "POST", body: JSON.stringify({ transaction: toBase64(bytes), signature }),
  })).json() as { digest?: string; error?: string };
  assert(r.digest, r.error);
  const done = await client.waitForTransaction({ digest: r.digest });
  assert.equal(done.$kind, "Transaction");
}
await asOwner((tx) => act.open(tx, { quoteType, rules: { ...DEFAULT_RULES, calmBuys: 1 }, coin: act.drip(tx) }));
await asOwner((tx) => act.issueCap(tx, { igloo, quoteType, budget: 250n * UNIT, to: agent.toSuiAddress() }));

const mcp = new Client({ name: "check", version: "1" });
await mcp.connect(new StdioClientTransport({
  command: process.execPath, args: [fileURLToPath(new URL("../mcp/src/main.ts", import.meta.url))], stderr: "inherit",
  env: { ...process.env as Record<string, string>, NOTYETI_KEY: agent.getSecretKey(), NOTYETI_OWNER: owner.toSuiAddress(), NOTYETI_SITE: site },
}));
const log: { tool: string; input: object; refused: boolean; answer: string }[] = [];
async function call(tool: string, input: Record<string, unknown>, want: RegExp, refused = false) {
  const r = await mcp.callTool({ name: tool, arguments: input }) as { isError?: boolean; content: { text: string }[] };
  const answer = r.content[0]!.text;
  console.log(`${r.isError ? "✋" : "✓"} ${tool} ${JSON.stringify(input)}\n${answer.replace(/^/gm, "    ")}`);
  assert.match(answer, want);
  assert.equal(!!r.isError, refused);
  log.push({ tool, input, refused, answer });
}
assert.deepEqual((await mcp.listTools()).tools.map((t) => t.name), ["look", "quote", "trade", "freeze"]);
await call("look", {}, /1000 PLAY.*may still spend 250 PLAY.*nothing yet/s);
await call("trade", { side: "buy", coin: "SNOW", amount: "100" }, /^Done/);
await call("quote", { side: "buy", coin: "SNOW", amount: "50" }, /would stop this buy/);
await call("trade", { side: "buy", coin: "SNOW", amount: "50" }, /^Not yeti/, true);
await call("freeze", { coin: "SNOW", amount: "50" }, /^Frozen for 10 min/);
await call("freeze", { coin: "SNOW", amount: "101" }, /above the agent's budget/, true);
await call("trade", { side: "sell", coin: "SNOW", amount: "1000" }, /^Done/);
await call("trade", { side: "sell", coin: "SNOW", amount: "150000" }, /only sell what it bought/, true);
// Selling at a loss after freezing makes the frozen buy wait until that loss is an hour old.
await call("look", {}, /may still spend 100 PLAY.*50 PLAY into SNOW, 60 min left/s);
// The owner changes their mind about the agent.
const { cap } = (await new Reads(client, act).igloo(owner.toSuiAddress(), quoteType))!.agents[0]!;
await asOwner((tx) => act.revokeCap(tx, { igloo, quoteType, cap }));
await call("trade", { side: "buy", coin: "SNOW", amount: "1" }, /took it back/, true);
await mcp.close();
if (!process.env.SUI_FORK) writeFileSync(new URL(`../results/mcp-${network}.json`, import.meta.url), JSON.stringify({ at: new Date().toISOString(), igloo, log }, null, 2) + "\n");
console.log(`\n${log.length} calls behaved as expected`);
