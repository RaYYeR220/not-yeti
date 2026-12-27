/**
 * Plays two stories against a live deployment and checks every step, including
 * the refusals. Writes digests to results/e2e-<network>.json.
 *
 *   ADMIN_KEY=… SPONSOR_KEY=… LOFI_KEY=… node scripts/e2e.ts
 *
 * The traders never hold any SUI: the same code that runs behind /api/sponsor
 * pays for them.
 *
 * Takes about three minutes, because the ice is real. Against a local `sui-fork`
 * set SUI_FORK=1 and it moves the fork's clock instead of waiting.
 *
 * With NETWORK=mainnet it trades real SUI for real LOFI, a thousandth of the
 * testnet amounts. The admin lends the traders two SUI and gets back what's left.
 * E2E_KEYS=file keeps the traders' keys, in case it stops halfway.
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { Ed25519Keypair } from "@mysten/sui/keypairs/ed25519";
import { Transaction } from "@mysten/sui/transactions";
import { Actions, confirmFrom, formatAmount, prepare, Reads, refusal, solve, type Rules } from "../sdk/src/index.ts";
import { pay } from "../web/server/pay.ts";
import { adminKey, client, loadDeployment, network, Refused, send } from "./env.ts";

const d = loadDeployment();
const act = new Actions(d), read = new Reads(client, act);
const market = d.markets[0]!;
const [quoteType, coinType] = [act.typeOf(market.quote), act.typeOf(market.base)];
/** A thousand of these is what each trader starts with: 1,000 PLAY of practice money, or 1 SUI of real money. */
const UNIT = d.tap ? 1_000_000_000n : 1_000_000n;
const amount = 100n * UNIT;
const money = (units: bigint) => `${Number(formatAmount(units * UNIT, market.quote.decimals)).toLocaleString("en-US")} ${market.quote.symbol}`;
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
  /** What the trader puts in the igloo when it opens. */
  purse(tx: Transaction) { return d.tap ? act.drip(tx) : tx.coin({ type: quoteType, balance: 1_000n * UNIT, useGasCoin: false }); }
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
  await t.run(`open an igloo with ${money(1_000n)}`, (tx) => act.open(tx, { quoteType, rules: RULES, coin: t.purse(tx) }));
  let s = await t.state();
  assert.equal(s.funds[quoteType], 1_000n * UNIT);
  assert.deepEqual(s.rules, RULES);

  let quote = await t.buyQuote();
  assert.deepEqual(quote.reasons, []);
  await t.refused("a buy below the signed minimum", "ETooLittleOut", (tx) =>
    act.buy(tx, { igloo, market, amount, minOut: quote.amountOut * 2n }));
  await t.run(`a calm buy of ${money(100n)}`, (tx) => act.buy(tx, { igloo, market, amount, minOut: least(quote.amountOut) }));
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
  await t.run("freeze a second one, just in case", (tx) => void act.freeze(tx, { igloo, market, amount }));
  const spare = (await t.state()).ice.find((b) => b.id !== block.id)!;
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
  const mine = async () => (await t.state()).ice.find((b) => b.id === block.id)!;
  const sooner = await mine();
  assert(sooner.chilled && sooner.thawAt < block.thawAt);

  const add = (ms: number) => (tx: Transaction) => act.addTime(tx, { igloo, quoteType, block: block.id, ms });
  await t.run("Lofi adds 10 seconds", add(10_000), lofi);
  await t.refused("Lofi asks for more than the owner allowed", "ELofiLimit", add(50_001), lofi);
  block = await mine();
  assert.equal(block.thawAt, sooner.thawAt + 10_000);

  await until(block.thawAt);
  quote = await t.buyQuote();
  await t.run("confirm the thawed buy at a fresh price", (tx) =>
    act.thaw(tx, { igloo, market, block: block.id, minOut: least(quote.amountOut) }));
  s = await t.state();
  assert.deepEqual(s.ice.map((b) => b.id), [spare.id]);
  assert(s.funds[coinType]! >= least(quote.amountOut));
  assert.equal(confirmFrom(s, spare), spare.thawAt);

  quote = await read.quote({ market, side: "sell", amount: s.funds[coinType]! });
  await t.run("sell at a loss again", (tx) => act.sell(tx, { igloo, market, amount: s.funds[coinType]!, minOut: least(quote.amountOut) }));
  await until(spare.thawAt);
  assert.notEqual(confirmFrom(await t.state(), spare), spare.thawAt);
  await t.refused("jump back in with the second frozen buy", "ELossSince", (tx) =>
    act.thaw(tx, { igloo, market, block: spare.id, minOut: 1n }));
  await t.run("cancel it, the money comes back", (tx) => act.cancel(tx, { igloo, quoteType, block: spare.id }));
  s = await t.state();
  assert.equal(s.ice.length, 0);
  assert.deepEqual(s.tally, { calmBuys: 1, frozen: 2, cancelled: 1, confirmed: 1, sells: 2 });
}

/** Lets a bot trade, changes their mind, softens the rules, leaves. */
async function standFirm() {
  const k = keeper, { igloo } = k;
  const rules = { ...RULES, calmBuys: 1 };
  await k.run(`open an igloo with ${money(1_000n)}`, (tx) => act.open(tx, { quoteType, rules, coin: k.purse(tx) }));
  await k.run(`let a bot spend up to ${money(250n)}`, (tx) =>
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
  await k.run("sell what the bot bought", (tx) => act.sell(tx, { igloo, market, amount: state.funds[coinType]!, minOut: 1n }));
  state = await k.state();
  assert.equal(state.agents[0]!.coins[coinType], 0n);
  await k.refused("the bot sells coins it no longer has", "ENotItsCoins", (tx) => act.sell(tx, { igloo, market, amount: 1n, minOut: 1n, cap }), bot);
  await k.run("take the bot's permission back", (tx) => act.revokeCap(tx, { igloo, quoteType, cap }));
  await k.refused("the bot tries again", "ERevoked", (tx) => act.buy(tx, { igloo, market, amount, minOut: 1n, cap }), bot);
  await k.run("cancel its frozen buy, every coin comes back", (tx) => act.cancel(tx, { igloo, quoteType, block: block.id }));
  assert.equal((await k.state()).funds[quoteType], state.funds[quoteType]! + amount);

  await k.run("ask for softer rules", (tx) => act.setRules(tx, { igloo, quoteType, rules: { ...rules, calmBuys: 9 } }));
  assert.equal((await k.state()).rules.calmBuys, 1);
  await k.refused("use them at once", "ETooEarly", (tx) => act.applyRules(tx, { igloo, quoteType }));
  await k.refused("a stranger tries to withdraw", "ENotAllowed", (tx) =>
    act.requestExit(tx, { igloo, quoteType, coinType: quoteType, amount }), thief);
  await k.run(`ask to leave with ${money(500n)}`, (tx) =>
    act.requestExit(tx, { igloo, quoteType, coinType: quoteType, amount: 500n * UNIT }));
  const exit = (await k.state()).exits[0]!;
  const leave = (tx: Transaction) =>
    tx.transferObjects([act.claimExit(tx, { igloo, quoteType, coinType: quoteType, exit: exit.id })], k.me);
  await k.refused("leave early", "ETooEarly", leave);

  await beforeTimePasses();
  await until(exit.readyAt);
  await k.run(`leave with ${money(500n)} after the delay`, leave);
  const { balance } = await client.getBalance({ owner: k.me, coinType: quoteType });
  assert.equal(balance.balance, String(500n * UNIT));
  await k.run("the softer rules are ready now", (tx) => act.applyRules(tx, { igloo, quoteType }));
  const s = await k.state();
  assert.equal(s.rules.calmBuys, 9);
  assert.deepEqual(s.tally, { calmBuys: 1, frozen: 1, cancelled: 1, confirmed: 0, sells: 1 });
}

/** Real money goes back to where it came from: everything leaves the igloo, waits like anybody else's, and is sent home. */
async function goHome({ user, me, igloo }: Story) {
  const sent = async (build: (tx: Transaction) => void) => {
    const tx = new Transaction();
    build(tx);
    await sendSponsored(user, tx);
  };
  const { funds } = (await read.igloo(me, quoteType))!;
  await sent((tx) => {
    for (const [type, held] of Object.entries(funds)) if (held) act.requestExit(tx, { igloo, quoteType, coinType: type, amount: held });
  });
  const { exits } = (await read.igloo(me, quoteType))!;
  await until(Math.max(...exits.map((x) => x.readyAt)));
  await sent((tx) => tx.transferObjects(
    exits.map((x) => act.claimExit(tx, { igloo, quoteType, coinType: x.coinType, exit: x.id })), admin.toSuiAddress(),
  ));
  // What was outside the igloo. The sponsor doesn't pay for plain transfers, so this one costs the trader.
  const { balance: { balance } } = await client.getBalance({ owner: me });
  if (BigInt(balance)) {
    const tx = new Transaction();
    tx.transferObjects([tx.gas], admin.toSuiAddress());
    await send(user, tx);
  }
}

if (!d.tap) {
  // The traders' keys, in case this stops halfway with the money still inside.
  if (!process.env.E2E_KEYS) throw new Error("Set E2E_KEYS to a file for the traders' keys");
  writeFileSync(process.env.E2E_KEYS, [trader, keeper].map((s) => s.user.getSecretKey()).join("\n") + "\n", { mode: 0o600 });
  const tx = new Transaction();
  for (const { me } of [trader, keeper]) tx.transferObjects([tx.coin({ type: quoteType, balance: 1_000n * UNIT })], me);
  await send(admin, tx);
}
await Promise.all([coolDown(), standFirm()]);
if (!d.tap) await Promise.all([trader, keeper].map(goHome));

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
