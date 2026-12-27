import assert from "node:assert/strict";
import { test } from "node:test";
import { SimulationError, type ClientWithCoreApi } from "@mysten/sui/client";
import { Ed25519Keypair } from "@mysten/sui/keypairs/ed25519";
import type { Transaction } from "@mysten/sui/transactions";
import { normalizeSuiAddress } from "@mysten/sui/utils";
import { Refusal, send } from "../lib/send.ts";

const trader = new Ed25519Keypair();
const SPONSOR = normalizeSuiAddress("0x5b");
const stop = { $kind: "MoveAbort", message: "abort", MoveAbort: { abortCode: "1", cleverError: { value: "Not yeti", constantName: "EHotTrade" } } };

/** A chain that agrees with everything, or refuses while trying (`trial`) or for real (`final`). */
function setup(o: { trial?: boolean; final?: boolean; server?: { status: number; body: unknown } } = {}) {
  const posted: { transaction: string; signature: string }[] = [];
  const client = {
    core: {
      resolveTransactionPlugin: () => async (data: { gasData: { budget: string; price: string } }, _: unknown, next: () => Promise<void>) => {
        if (o.trial) throw new SimulationError("trial failed", { executionError: stop as never });
        data.gasData.budget = "1000000";
        data.gasData.price = "1000";
        await next();
      },
      waitForTransaction: async () => o.final
        ? { $kind: "FailedTransaction", FailedTransaction: { status: { error: stop } } }
        : { $kind: "Transaction", Transaction: {} },
    },
  } as unknown as ClientWithCoreApi;
  return {
    posted,
    sender: {
      client, address: trader.toSuiAddress(),
      sign: async (tx: Transaction) => trader.signTransaction(await tx.build()),
      fetch: (async (_url: string, init?: RequestInit) => {
        if (!init) return Response.json({ sponsor: SPONSOR });
        posted.push(JSON.parse(init.body as string));
        if (typeof o.server?.body === "string") return new Response(o.server.body, { status: o.server.status });
        return Response.json(o.server?.body ?? { digest: "abc" }, { status: o.server?.status ?? 200 });
      }) as typeof fetch,
    },
  };
}
const nothing = () => {};

test("the trader signs, the sponsor pays", async () => {
  const { sender, posted } = setup();
  assert.deepEqual(await send(sender, nothing), { digest: "abc" });
  assert.equal(posted.length, 1);
});

test("a refusal found while trying costs nothing and isn't sent", async () => {
  const { sender, posted } = setup({ trial: true });
  await assert.rejects(send(sender, nothing), (e) => e instanceof Refusal && e.message === "Not yeti" && e.code === "EHotTrade" && e.digest === null);
  assert.equal(posted.length, 0);
});

test("a refusal on the chain comes with its digest", async () => {
  await assert.rejects(send(setup({ final: true }).sender, nothing), (e) => e instanceof Refusal && e.digest === "abc");
});

test("passes on what the server says", async () => {
  const { sender } = setup({ server: { status: 429, body: { error: "Take a break" } } });
  await assert.rejects(send(sender, nothing), /Take a break/);
});

test("explains a stop by the firewall, which doesn't speak JSON", async () => {
  const { sender } = setup({ server: { status: 429, body: "Too Many Requests" } });
  await assert.rejects(send(sender, () => {}), /That's a lot at once. Try again in ten minutes/);
});
