/**
 * Plays two stories against a live deployment and checks every step, including
 * the refusals. Writes digests to results/e2e-<network>.json.
 *
 *   ADMIN_KEY=… SPONSOR_KEY=… LOFI_KEY=… node scripts/e2e.ts
 *
 * The traders never hold any SUI: the same code that runs behind /api/sponsor
 * pays for them.
 *
 * Takes about three minutes on testnet, because the ice is real. Against a local
 * `sui-fork` set SUI_FORK=1 and it moves the fork's clock instead of waiting.
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { Ed25519Keypair } from "@mysten/sui/keypairs/ed25519";
import { Transaction } from "@mysten/sui/transactions";
import { Actions, prepare, Reads, refusal, solve, type Rules } from "../sdk/src/index.ts";
import { pay } from "../web/server/pay.ts";
import { adminKey, client, loadDeployment, network, Refused, send } from "./env.ts";

const d = loadDeployment();
const act = new Actions(d), read = new Reads(client, act);
const market = d.markets[0]!;
const [quoteType, coinType] = [market.quote.type, market.base.type];
const UNIT = 1_000_000_000n;
const amount = 100n * UNIT;
const admin = adminKey();
const [sponsor, lofi] = ["SPONSOR_KEY", "LOFI_KEY"].map((k) => Ed25519Keypair.fromSecretKey(process.env[k]!)) as [Ed25519Keypair, Ed25519Keypair];
const RULES: Rules = {
  rebuyWindowMs: 3_600_000, calmBuys: 2, oversizePct: 300, freezeMs: 150_000, aiMaxMs: 60_000, exitDelayMs: 60_000,
};

interface Step { story: string; step: string; ok: string; digest: string; gas: number }
const log: Step[] = [];
let highestDeposit = 0n;

/** Signs as the trader, lets the sponsor pay, and returns the digest and the gas in SUI. */
async function sendSponsored(signer: Ed25519Keypair, tx: Transaction, anyway = false) {
  const bytes = await prepare(client, tx, { sender: signer.toSuiAddress(), sponsor: sponsor.toSuiAddress(), anyway });
  const { signature } = await signer.signTransaction(bytes);
  const { digest } = await pay({ client, deployment: d, sponsor, bytes, signature });
  const result = await client.waitForTransaction({ digest, include: { effects: true } });
  const t = result.Transaction ?? result.FailedTransaction;
  const g = t.effects.gasUsed;
  const deposit = BigInt(g.storageCost) - BigInt(g.storageRebate);
  const gas = Number(BigInt(g.computationCost) + deposit) / 1e9;
  if (deposit > highestDeposit) highestDeposit = deposit;
  if (!t.status.success) {
    const r = refusal(t.status.error);
    throw Object.assign(new Refused(r.message, r.code, digest), { gas });
  }
  return { digest, gas };
}

/** One person with their own igloo. */
class Story {
  readonly name: string;
  readonly user = new Ed25519Keypair();
  readonly me = this.user.toSuiAddress();
  readonly igloo = act.iglooId(this.me, quoteType);
  constructor(name: string) { this.name = name; }

  private done(step: string, ok: string, r: { digest: string; gas: number }) {
    log.push({ story: this.name, step, ok, digest: r.digest, gas: r.gas });
    console.log(`✓ [${this.name}] ${step}: ${ok} (${r.gas.toFixed(4)} SUI)`);
  }
  async run(step: string, build: (tx: Transaction) => void, signer = this.user) {
    const tx = new Transaction();
    build(tx);
    this.done(step, "went through", await sendSponsored(signer, tx));
  }
  async refused(step: string, code: string, build: (tx: Transaction) => void, signer = this.user) {
    const tx = new Transaction();
    build(tx);
    const error = await sendSponsored(signer, tx, true).then(() => null, (e) => e);
    assert(error instanceof Refused, `${step}: expected a refusal, got ${error}`);
    assert.equal(error.code, code, `${step}: ${error.message}`);
    this.done(step, `refused with "${error.message}"`, error as Refused & { gas: number });
  }
  async state() { return (await read.igloo(this.me, quoteType))!; }
  buyQuote() { return read.quote({ market, side: "buy", amount, igloo: this.igloo }); }
}

const until = async (time: number) => {
  const ms = time - (await read.now()) + 1_500;
  if (ms <= 0) return;
  if (process.env.SUI_FORK) execFileSync("sui-fork", ["advance-clock", "--rpc-addr", new URL(process.env.SUI_RPC!).host, "--duration-ms", String(ms)]);
  else await new Promise((r) => setTimeout(r, ms));
};
const least = (out: bigint) => (out * 98n) / 100n;

/** Both stories check that things are still locked before either lets time pass. */
const gate = (n: number) => {
  const { promise, resolve } = Promise.withResolvers<void>();
  return () => { if (--n === 0) resolve(); return promise; };
};
const beforeTimePasses = gate(2);

const trader = new Story("trader"), keeper = new Story("keeper");
const bot = new Ed25519Keypair(), thief = new Ed25519Keypair();
// Both stories together burn about 0.07 SUI. The rest is headroom for gas budgets.
const float = 300_000_000n, { balance: { balance: left } } = await client.getBalance({ owner: sponsor.toSuiAddress() });
if (BigInt(left) < float) {
  const tx = new Transaction();
  tx.moveCall({
    target: "0x2::coin::send_funds", typeArguments: ["0x2::sui::SUI"],
    arguments: [tx.coin({ balance: float - BigInt(left) }), tx.pure.address(sponsor.toSuiAddress())],
  });
  await send(admin, tx);
}

/** Sells at a loss, wants back in, gets frozen, plays, confirms. */
async function coolDown() {
  const t = trader, { igloo } = t;
  assert.equal(await read.igloo(t.me, quoteType), null);
  await t.run("open an igloo with 1,000 PLAY", (tx) => act.open(tx, { quoteType, rules: RULES, coin: act.drip(tx) }));
  let s = await t.state();
  assert.equal(s.funds[quoteType], 1_000n * UNIT);
  assert.deepEqual(s.rules, RULES);

  let quote = await t.buyQuote();
  assert.deepEqual(quote.reasons, []);
  await t.refused("a buy below the signed minimum", "ETooLittleOut", (tx) =>
    act.buy(tx, { igloo, market, amount, minOut: quote.amountOut * 2n }));
  await t.run("a calm buy of 100 PLAY", (tx) => act.buy(tx, { igloo, market, amount, minOut: least(quote.amountOut) }));
  s = await t.state();
  assert(s.funds[coinType]! >= least(quote.amountOut));
  assert.equal(s.positions[coinType]!.cost, amount);

  quote = await read.quote({ market, side: "sell", amount: s.funds[coinType]! });
  await t.run("sell everything at a small loss", (tx) =>
    act.sell(tx, { igloo, market, amount: s.funds[coinType]!, minOut: least(quote.amountOut) }));
  assert.deepEqual((await t.buyQuote()).reasons, ["rebuy"]);
  await t.refused("buy straight back", "EHotTrade", (tx) => act.buy(tx, { igloo, market, amount, minOut: 1n }));

  await t.run("freeze the buy and start a game", (tx) => act.startGame(tx, act.freeze(tx, { igloo, market, amount })));
  let block = (await t.state()).ice[0]!;
  assert.deepEqual(block.reasons, ["rebuy"]);
  assert.equal(block.thawAt - block.frozenAt, RULES.freezeMs);
  const session = (await read.sessions(t.me))[0]!;
  assert.equal(session.block, block.id);
  const boards = await read.boards();
  const moves = session.boards.map((i) => solve(boards[i]!)!.moves);
  const hurry = { igloo, quoteType, block: block.id };
  await t.refused("confirm while frozen", "EStillFrozen", (tx) => act.thaw(tx, { igloo, market, block: block.id, minOut: 1n }));
  await t.refused("rush the game", "ETooFast", (tx) => act.finishGame(tx, { session: session.id, moves, hurry }));

  await beforeTimePasses();
  await until(session.startedAt + 60_000);
  await t.refused("send a wrong solution", "ENotSolved", (tx) =>
    act.finishGame(tx, { session: session.id, moves: [[0], [0], [0]], hurry }));
  await t.run("solve three boards, the ice melts faster", (tx) => act.finishGame(tx, { session: session.id, moves, hurry }));
  const sooner = (await t.state()).ice[0]!;
  assert(sooner.chilled && sooner.thawAt < block.thawAt);

  const add = (ms: number) => (tx: Transaction) => act.addTime(tx, { igloo, quoteType, block: block.id, ms });
  await t.run("Lofi adds 10 seconds", add(10_000), lofi);
  await t.refused("Lofi asks for more than the owner allowed", "ELofiLimit", add(50_001), lofi);
  block = (await t.state()).ice[0]!;
  assert.equal(block.thawAt, sooner.thawAt + 10_000);

  await until(block.thawAt);
  quote = await t.buyQuote();
  await t.run("confirm the thawed buy at a fresh price", (tx) =>
    act.thaw(tx, { igloo, market, block: block.id, minOut: least(quote.amountOut) }));
  s = await t.state();
  assert.equal(s.ice.length, 0);
  assert(s.funds[coinType]! >= least(quote.amountOut));
  assert.deepEqual(s.tally, { calmBuys: 1, frozen: 1, cancelled: 0, confirmed: 1, sells: 1 });
}

/** Lets a bot trade, changes their mind, softens the rules, leaves. */
async function standFirm() {
  const k = keeper, { igloo } = k;
  const rules = { ...RULES, calmBuys: 1 };
  await k.run("open an igloo with 1,000 PLAY", (tx) => act.open(tx, { quoteType, rules, coin: act.drip(tx) }));
  await k.run("let a bot spend up to 250 PLAY", (tx) =>
    act.issueCap(tx, { igloo, quoteType, budget: 250n * UNIT, to: bot.toSuiAddress() }));
  const cap = (await k.state()).agents[0]!.cap;
  await k.run("the bot makes a calm buy", (tx) => act.buy(tx, { igloo, market, amount, minOut: 1n, cap }), bot);
  assert.deepEqual((await k.buyQuote()).reasons, ["churn"]);
  let state = await k.state();
  assert.equal(state.agents[0]!.budgetLeft, 150n * UNIT);
  assert.equal(state.agents[0]!.coins[coinType], state.funds[coinType]);
  await k.refused("the bot sells more than it bought", "ENotItsCoins", (tx) =>
    act.sell(tx, { igloo, market, amount: state.funds[coinType]! + 1n, minOut: 1n, cap }), bot);
  await k.refused("the bot buys again right away", "EHotTrade", (tx) => act.buy(tx, { igloo, market, amount, minOut: 1n, cap }), bot);
  await k.refused("the bot goes over its budget", "EOverBudget", (tx) =>
    void act.freeze(tx, { igloo, market, amount: 200n * UNIT, cap }), bot);
  await k.run("the bot's hot buy is frozen", (tx) => void act.freeze(tx, { igloo, market, amount, cap }), bot);
  state = await k.state();
  const block = state.ice[0]!;
  assert.equal(block.agent, cap);
  assert.equal(state.agents[0]!.budgetLeft, 50n * UNIT);
  await k.refused("the bot tries to withdraw", "ENotAllowed", (tx) =>
    act.requestExit(tx, { igloo, quoteType, coinType: quoteType, amount }), bot);
  await k.run("take the bot's permission back", (tx) => act.revokeCap(tx, { igloo, quoteType, cap }));
  await k.refused("the bot tries again", "ERevoked", (tx) => act.buy(tx, { igloo, market, amount, minOut: 1n, cap }), bot);
  await k.run("cancel its frozen buy, every coin comes back", (tx) => act.cancel(tx, { igloo, quoteType, block: block.id }));
  assert.equal((await k.state()).funds[quoteType], 900n * UNIT);

  await k.run("ask for softer rules", (tx) => act.setRules(tx, { igloo, quoteType, rules: { ...rules, calmBuys: 9 } }));
  assert.equal((await k.state()).rules.calmBuys, 1);
  await k.refused("use them at once", "ETooEarly", (tx) => act.applyRules(tx, { igloo, quoteType }));
  await k.refused("a stranger tries to withdraw", "ENotAllowed", (tx) =>
    act.requestExit(tx, { igloo, quoteType, coinType: quoteType, amount }), thief);
  await k.run("ask to leave with 500 PLAY", (tx) =>
    act.requestExit(tx, { igloo, quoteType, coinType: quoteType, amount: 500n * UNIT }));
  const exit = (await k.state()).exits[0]!;
  const leave = (tx: Transaction) =>
    tx.transferObjects([act.claimExit(tx, { igloo, quoteType, coinType: quoteType, exit: exit.id })], k.me);
  await k.refused("leave early", "ETooEarly", leave);

  await beforeTimePasses();
  await until(exit.readyAt);
  await k.run("leave with 500 PLAY after the delay", leave);
  const { balance } = await client.getBalance({ owner: k.me, coinType: quoteType });
  assert.equal(balance.balance, String(500n * UNIT));
  await k.run("the softer rules are ready now", (tx) => act.applyRules(tx, { igloo, quoteType }));
  const s = await k.state();
  assert.equal(s.rules.calmBuys, 9);
  assert.deepEqual(s.tally, { calmBuys: 1, frozen: 1, cancelled: 1, confirmed: 0, sells: 0 });
}

await Promise.all([coolDown(), standFirm()]);

if (!process.env.SUI_FORK) {
  const file = new URL(`../results/e2e-${network}.json`, import.meta.url);
  writeFileSync(file, JSON.stringify({
    network, core: d.core, at: new Date().toISOString(), igloos: { trader: trader.igloo, keeper: keeper.igloo }, steps: log,
  }, null, 2) + "\n");
}
const no = log.filter((s) => s.ok.startsWith("refused")).length;
console.log(`\n${log.length} steps passed: ${log.length - no} went through, ${no} were refused as they should be`);
console.log(`Gas: ${log.reduce((s, x) => s + x.gas, 0).toFixed(3)} SUI, all paid by the sponsor`);
console.log(`Most one step left in storage: ${Number(highestDeposit) / 1e9} SUI`);
