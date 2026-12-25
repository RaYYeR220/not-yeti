import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ClientWithCoreApi } from "@mysten/sui/client";
import type { Signer } from "@mysten/sui/cryptography";
import { Transaction } from "@mysten/sui/transactions";
import { Actions, formatAmount, parseAmount, Reads, refusal, refusalFrom, type Deployment, type Market, type Reason } from "notyeti";
import { z } from "zod";

export interface AgentConfig {
  client: ClientWithCoreApi;
  deployment: Deployment;
  /** The agent's own key. It holds a trading permission, never the owner's money. */
  signer: Signer;
  /** Whose igloo the agent trades from. */
  owner: string;
  /** Signs and sends. Returns the digest. */
  send: (tx: Transaction) => Promise<string>;
}

const BROKEN: Record<Reason, string> = {
  rebuy: "this coin was just sold at a loss",
  churn: "there were already too many buys in the last hour",
  oversize: "the size is far above the usual one",
};

export function createServer(c: AgentConfig): McpServer {
  const act = new Actions(c.deployment);
  const reads = new Reads(c.client, act);
  const quoteCoin = c.deployment.markets[0]!.quote;
  const igloo = act.iglooId(c.owner, quoteCoin.type);
  const symbols = c.deployment.markets.map((m) => m.base.symbol) as [string, ...string[]];
  const marketOf = (symbol: string): Market => c.deployment.markets.find((m) => m.base.symbol === symbol)!;
  const why = (reasons: Reason[]) => reasons.map((r) => BROKEN[r]).join(", and ");

  /** The permission this agent holds for this igloo, with what's left of its budget. */
  async function permission() {
    const state = await reads.igloo(c.owner, quoteCoin.type);
    if (!state) throw new Error("This owner has no igloo yet");
    const { objects } = await c.client.core.listOwnedObjects({
      owner: c.signer.toSuiAddress(), type: `${c.deployment.core}::igloo::TradeCap`,
    });
    const mine = new Set(objects.map((o) => o.objectId));
    const agent = state.agents.find((a) => mine.has(a.cap));
    if (!agent) throw new Error("The owner hasn't given this agent a trading permission, or took it back");
    return { state, cap: agent.cap, left: agent.budgetLeft, bought: agent.coins };
  }

  const server = new McpServer({ name: "not-yeti", version: "0.1.0" });
  const tool = <S extends z.ZodRawShape>(
    name: string, description: string, shape: S, readOnly: boolean, run: (input: z.infer<z.ZodObject<S>>) => Promise<string>,
  ) => server.registerTool(name, {
    description, inputSchema: shape,
    annotations: { readOnlyHint: readOnly, destructiveHint: false, idempotentHint: readOnly, openWorldHint: true },
  }, (async (input: z.infer<z.ZodObject<S>>) => {
    try {
      return { content: [{ type: "text" as const, text: await run(input) }] };
    } catch (error) {
      const text = refusalFrom(error)?.message ?? (error instanceof Error ? error.message : String(error));
      return { isError: true, content: [{ type: "text" as const, text }] };
    }
  }) as never);

  const coin = z.enum(symbols).describe("Which coin to trade");
  const amount = z.string().describe("A plain number, like 12.5");

  tool("look", "See the igloo: balances, the owner's rules, frozen buys and how much this agent may still spend.", {}, true, async () => {
    const [{ state, left, bought }, now] = await Promise.all([permission(), reads.now()]);
    const balance = [quoteCoin, ...c.deployment.markets.map((m) => m.base)]
      .map((x) => `${formatAmount(state.funds[act.typeOf(x)] ?? 0n, x.decimals)} ${x.symbol}`).join(", ");
    const mine = c.deployment.markets.filter((m) => bought[act.typeOf(m.base)])
      .map((m) => `${formatAmount(bought[act.typeOf(m.base)]!, m.base.decimals)} ${m.base.symbol}`).join(", ");
    const r = state.rules;
    const ice = state.ice.map((b) => {
      const m = act.market(b.coinType);
      const wait = Math.max(0, Math.ceil((b.thawAt - now) / 60_000));
      return `- ${formatAmount(b.amount, m.quote.decimals)} ${m.quote.symbol} into ${m.base.symbol}, ${wait ? `${wait} min left` : "waiting for the owner"}`;
    });
    return [
      `Balances: ${balance}`,
      `This agent may still spend ${formatAmount(left, quoteCoin.decimals)} ${quoteCoin.symbol}, and sell only what it bought: ${mine || "nothing yet"}.`,
      `A buy is frozen for ${r.freezeMs / 60_000} min if the coin was sold at a loss in the last ${r.rebuyWindowMs / 60_000} min, ` +
        `if it would be buy number ${r.calmBuys + 1} or later within an hour, or if it's over ${r.oversizePct / 100}x the usual size.`,
      ice.length ? `Frozen buys:\n${ice.join("\n")}` : "Nothing is frozen.",
    ].join("\n");
  });

  tool("quote", "Price a trade and learn whether the owner's rules would stop it. Sends nothing.",
    { side: z.enum(["buy", "sell"]), coin, amount: amount.describe(`Buying: how much ${quoteCoin.symbol} to spend. Selling: how much of the coin to sell.`) }, true,
    async (input) => {
      const m = marketOf(input.coin);
      const [from, to] = input.side === "buy" ? [m.quote, m.base] : [m.base, m.quote];
      const q = await reads.quote({ market: m, side: input.side, amount: parseAmount(input.amount, from.decimals), igloo });
      if (q.tooBig) return "The pool is too small for this size.";
      return `${input.amount} ${from.symbol} gives about ${formatAmount(q.amountOut, to.decimals)} ${to.symbol}. ` +
        (q.reasons.length ? `The rules would stop this buy: ${why(q.reasons)}. It can only be frozen.` : "The rules allow it.");
    });

  tool("trade", "Buy from the igloo right now, or sell what this agent bought. If the owner's rules are broken the contract refuses, and a buy can be frozen instead.",
    {
      side: z.enum(["buy", "sell"]), coin, amount,
      maxSlippagePct: z.number().min(0.1).max(10).default(1).describe("Refuse if the price gets worse than this"),
    }, false,
    async (input) => {
      const m = marketOf(input.coin);
      const [from, to] = input.side === "buy" ? [m.quote, m.base] : [m.base, m.quote];
      const size = parseAmount(input.amount, from.decimals);
      const [{ cap }, q] = await Promise.all([permission(), reads.quote({ market: m, side: input.side, amount: size, igloo })]);
      if (q.reasons.length) throw new Error(`Not yeti: ${why(q.reasons)}. Use "freeze" to put this buy on ice; only the owner can confirm it later.`);
      if (q.tooBig) throw new Error("The pool is too small for this size.");
      const minOut = (q.amountOut * BigInt(Math.round((100 - input.maxSlippagePct) * 100))) / 10_000n;
      const tx = new Transaction();
      act[input.side](tx, { igloo, market: m, amount: size, minOut, cap });
      const digest = await c.send(tx);
      return `Done: ${input.amount} ${from.symbol} for about ${formatAmount(q.amountOut, to.decimals)} ${to.symbol}. Transaction ${digest}`;
    });

  tool("freeze", "Put a buy that breaks the rules on ice. Nothing is bought. When it thaws, only the owner can confirm or cancel it.",
    { coin, amount: amount.describe(`How much ${quoteCoin.symbol} the buy would spend`) }, false,
    async (input) => {
      const m = marketOf(input.coin);
      const { state, cap } = await permission();
      const tx = new Transaction();
      act.freeze(tx, { igloo, market: m, amount: parseAmount(input.amount, m.quote.decimals), cap });
      const digest = await c.send(tx);
      return `Frozen for ${state.rules.freezeMs / 60_000} min. The owner decides after that. Transaction ${digest}`;
    });

  return server;
}

/** Turns a failed transaction into the contract's own sentence. */
export async function confirmed(client: ClientWithCoreApi, digest: string): Promise<string> {
  const result = await client.core.waitForTransaction({ digest });
  if (result.$kind === "FailedTransaction") throw new Error(refusal(result.FailedTransaction.status.error!).message);
  return digest;
}
