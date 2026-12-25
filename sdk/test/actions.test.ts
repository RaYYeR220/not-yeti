import { test } from "node:test";
import assert from "node:assert/strict";
import { Transaction } from "@mysten/sui/transactions";
import { Actions } from "../src/actions.ts";
import type { Deployment, Market } from "../src/deployment.ts";
import { DEFAULT_RULES } from "../src/rules.ts";

const id = (n: number) => `0x${n.toString(16).padStart(64, "0")}`;
const play = `${id(1)}::play::PLAY`, snow = `${id(1)}::snow::SNOW`;
const market: Market = {
  pool: id(20), baseIsA: true,
  base: { type: snow, symbol: "SNOW", decimals: 9 }, quote: { type: play, symbol: "PLAY", decimals: 9 },
} as Market;
const act = new Actions({
  core: id(2), adapter: id(3), cetus: id(4), cetusConfig: id(5), registry: id(6), levelBook: id(7), lofiCap: id(9),
  tap: { package: id(1), object: id(8) }, markets: [market],
} as Deployment);
const calls = (tx: Transaction) => tx.getData().commands.flatMap((c) =>
  c.MoveCall ? [`${c.MoveCall.module}::${c.MoveCall.function}`] : [c.$kind]);

test("an igloo's address follows from its owner and coin", () => {
  // Checked against igloo::address_of on a live registry.
  const live = new Actions({
    ...act.d,
    core: "0x7f4cc2de6648e7e7a15665861b7122d1239bd056ff66d45060adfc50921f228f",
    registry: "0xa16a7727f1a7b6633b8a57ba003560f11a812f6007d202550a20d77368523678",
  });
  const quote = "0x9ca068577c6ec76e9a384b87dd88facb1e9c4a377dc56ff4111e052194b6cb15::play::PLAY";
  assert.equal(live.iglooId(id(0xa11ce), quote), "0x5a80c5e3711c5a4ffbf56f18be0fcdd613ae12ecc9065d5e87df1c2870e7b4ea");
  assert.notEqual(live.iglooId(id(0xa11cf), quote), live.iglooId(id(0xa11ce), quote));
});

test("opening puts the money in before sharing", () => {
  const tx = new Transaction();
  act.open(tx, { quoteType: play, rules: DEFAULT_RULES, coin: act.drip(tx) });
  assert.deepEqual(calls(tx), ["play::drip", "rules::new", "igloo::open", "igloo::deposit", "igloo::share"]);
});

test("picks the pool side from the market", () => {
  const trade = { igloo: id(30), amount: 5n, minOut: 1n };
  const side = (m: Market) => {
    const tx = new Transaction();
    act.buy(tx, { ...trade, market: m });
    act.sell(tx, { ...trade, market: m });
    const swaps = tx.getData().commands.filter((c) => c.MoveCall?.module === "cetus_adapter").map((c) => c.MoveCall!);
    return swaps.map((c) => [c.function, c.typeArguments]);
  };
  const [a, b] = [side(market), side({ ...market, baseIsA: false })];
  assert.deepEqual(a.map(([f]) => f), ["buy_a", "sell_a"]);
  assert.deepEqual(b.map(([f]) => f), ["buy_b", "sell_b"]);
  assert.deepEqual(a[0]![1], [...(b[0]![1] as string[])].reverse());
});

test("the core writes the order, the adapter only carries it", () => {
  const trade = { igloo: id(30), market, amount: 5n, minOut: 1n };
  const steps = (build: (tx: Transaction) => void) => { const tx = new Transaction(); build(tx); return calls(tx); };
  assert.deepEqual(steps((tx) => act.buy(tx, trade)), ["igloo::as_owner", "igloo::buy_order", "cetus_adapter::buy_a"]);
  assert.deepEqual(steps((tx) => act.sell(tx, { ...trade, cap: id(31) })), ["igloo::as_agent", "igloo::sell_order", "cetus_adapter::sell_a"]);
  assert.deepEqual(steps((tx) => act.thaw(tx, { ...trade, block: id(41) })), ["igloo::thaw_order", "cetus_adapter::buy_a"]);
  // The adapter sees the order and the pool, never an amount or a price.
  const tx = new Transaction();
  act.buy(tx, trade);
  const { commands, inputs } = tx.getData();
  const plain = commands.at(-1)!.MoveCall!.arguments.filter((a) => a.$kind === "Input" && inputs[a.Input]!.$kind === "Pure");
  assert.deepEqual(plain, []);
});

test("brings in coins sent to the igloo's address", () => {
  const tx = new Transaction();
  act.collect(tx, { igloo: id(30), quoteType: play, coinType: snow, coins: [id(50), id(51)], balance: 7n });
  assert.deepEqual(calls(tx), ["igloo::receive_coin", "igloo::receive_coin", "igloo::receive_funds"]);
});

test("dealing a game is the last call, as Random requires", () => {
  const tx = new Transaction();
  act.startGame(tx, act.freeze(tx, { igloo: id(30), market, amount: 5n }));
  assert.deepEqual(calls(tx), ["igloo::as_owner", "igloo::freeze_buy", "option::some", "chill::start"]);
});

test("a finished game speeds up its block in the same transaction", () => {
  const tx = new Transaction();
  act.finishGame(tx, { session: id(40), moves: [[0], [1], [2]], hurry: { igloo: id(30), quoteType: play, block: id(41) } });
  assert.deepEqual(calls(tx), ["chill::finish", "igloo::apply_chill"]);
});

test("knows its markets", () => {
  assert.equal(act.market(snow), market);
  assert.equal(act.market(`0x1::snow::SNOW`), market);
  assert.throws(() => act.market("0x2::sui::SUI"), /No market/);
});
