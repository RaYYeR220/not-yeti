import assert from "node:assert/strict";
import { test } from "node:test";
import { SimulationError, type ClientWithCoreApi } from "@mysten/sui/client";
import { Ed25519Keypair } from "@mysten/sui/keypairs/ed25519";
import type { Transaction } from "@mysten/sui/transactions";
import { normalizeSuiAddress } from "@mysten/sui/utils";
import { Unsure } from "notyeti";
import { Refusal, send } from "../lib/send.ts";

const trader = new Ed25519Keypair();
const SPONSOR = normalizeSuiAddress("0x5b"), DIGEST = /^\w{40,}$/;
const stop = { $kind: "MoveAbort", message: "abort", MoveAbort: { abortCode: "1", cleverError: { value: "Not yeti", constantName: "EHotTrade" } } };

/**
 * A chain that agrees with everything, or refuses while trying (`trial`) or for real (`final`),
 * or can't build the transaction (`stuck`), or has never heard of it afterwards (`gone`).
 * The sponsor can be out of money (`broke`) or not there at all (`down`); `purse` is the trader's own SUI.
 */
function setup(o: {
  trial?: boolean; final?: boolean; stuck?: boolean; gone?: boolean;
  server?: { status: number; body: unknown }; broke?: boolean; down?: boolean; purse?: bigint;
} = {}) {
  const posted: { transaction: string; signature: string }[] = [], alone: string[] = [], asked: string[] = [];
  const client = {
    core: {
      resolveTransactionPlugin: () => async (data: { gasData: { budget: string; price: string; payment: object[] | null } }, _: unknown, next: () => Promise<void>) => {
        if (o.stuck) throw new Error("No gas coins");
        if (o.trial) throw new SimulationError("trial failed", { executionError: stop as never });
        data.gasData.budget = "1000000";
        data.gasData.price = "1000";
        data.gasData.payment ??= [{ objectId: SPONSOR, version: "1", digest: "11111111111111111111111111111111" }];
        await next();
      },
      executeTransaction: async () => { alone.push("sent"); return { $kind: "Transaction", Transaction: { digest: "own" } }; },
      getBalance: async () => ({ balance: { balance: `${o.purse ?? 0n}` } }),
      waitForTransaction: async () => {
        if (o.gone) throw new Error("timeout");
        return o.final
          ? { $kind: "FailedTransaction", FailedTransaction: { status: { error: stop } } }
          : { $kind: "Transaction", Transaction: {} };
      },
    },
  } as unknown as ClientWithCoreApi;
  return {
    posted, alone, asked,
    sender: {
      client, network: "mainnet" as const, address: trader.toSuiAddress(),
      sign: async (tx: Transaction) => trader.signTransaction(await tx.build()),
      fetch: (async (url: string, init?: RequestInit) => {
        asked.push(url);
        if (o.down) return new Response("Internal Server Error", { status: 500 });
        if (!init) return Response.json({ sponsor: o.broke ? null : SPONSOR });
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
  assert.match((await send(sender, nothing)).digest, DIGEST);
  assert.equal(posted.length, 1);
});

test("both questions name the network", async () => {
  const { sender, asked } = setup();
  await send(sender, nothing);
  assert.deepEqual(asked, ["/api/sponsor?network=mainnet", "/api/sponsor?network=mainnet"]);
});

test("when the sponsor's purse is empty the trader pays, and the builder knows", async () => {
  const { sender, posted, alone } = setup({ broke: true });
  let told: boolean | null = null;
  await send(sender, (_, own) => { told = own; });
  assert.deepEqual([told, posted.length, alone.length], [true, 0, 1]);
});

test("a trader can choose to pay, and then nobody else is asked", async () => {
  const { sender, asked, alone } = setup();
  await send(sender, nothing, { alone: true });
  assert.deepEqual([asked.length, alone.length], [0, 1]);
});

test("a refusal found while trying costs nothing and isn't sent", async () => {
  const { sender, posted } = setup({ trial: true });
  await assert.rejects(send(sender, nothing), (e) => e instanceof Refusal && e.message === "Not yeti" && e.code === "EHotTrade" && e.digest === null);
  assert.equal(posted.length, 0);
});

test("a refusal on the chain comes with its digest", async () => {
  await assert.rejects(send(setup({ final: true }).sender, nothing), (e) => e instanceof Refusal && DIGEST.test(e.digest!));
});

test("passes on what the server says", async () => {
  const { sender, posted } = setup({ server: { status: 403, body: { error: "This transaction would fail" } } });
  await assert.rejects(send(sender, nothing), /This transaction would fail/);
  assert.equal(posted.length, 1);
});

test("explains a stop by the firewall, which doesn't speak JSON", async () => {
  const { sender } = setup({ server: { status: 429, body: "Too Many Requests" } });
  await assert.rejects(send(sender, nothing), /That's a lot at once. Try again in ten minutes/);
});

for (const [what, o] of Object.entries({
  "doesn't answer": { down: true },
  "has had enough of this visitor": { server: { status: 429, body: "Too Many Requests" } },
  "can't pay after all": { server: { status: 502, body: { error: "We can't pay for this right now", sent: false } } },
})) {
  test(`a trader with some SUI pays when the sponsor ${what}`, async () => {
    const { sender, alone } = setup({ ...o, purse: 20_000_000n });
    assert.match((await send(sender, nothing)).digest, DIGEST);
    assert.equal(alone.length, 1);
  });
}

test("says what's missing when nobody can pay", async () => {
  await assert.rejects(send(setup({ broke: true, stuck: true }).sender, nothing), /needs a little SUI for gas/);
});

test("a lost answer isn't a lost trade, and never a reason to pay for a second one", async () => {
  const { sender, posted, alone } = setup({ server: { status: 504, body: "Gateway Timeout" }, purse: 10n ** 9n });
  assert.match((await send(sender, nothing)).digest, DIGEST);
  assert.deepEqual([posted.length, alone.length], [2, 0]);
  assert.equal(posted[0]!.transaction, posted[1]!.transaction);
});

test("when nobody knows what became of it, says so and gives the digest", async () => {
  const { sender, alone } = setup({ server: { status: 504, body: "Gateway Timeout" }, purse: 10n ** 9n, gone: true });
  await assert.rejects(send(sender, nothing), (e) => e instanceof Unsure && DIGEST.test(e.digest) && /may have gone through/.test(e.message));
  assert.equal(alone.length, 0);
});
