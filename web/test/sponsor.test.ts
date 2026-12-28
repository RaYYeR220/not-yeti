import { test } from "node:test";
import assert from "node:assert/strict";
import { Transaction } from "@mysten/sui/transactions";
import { Actions, DEFAULT_RULES, type Deployment } from "notyeti";
import { NotSponsored, vet, type Policy } from "../server/sponsor.ts";

const id = (n: number) => `0x${n.toString(16).padStart(64, "0")}`;
const SPONSOR = id(0x5b0), TRADER = id(0x7de);
const CHAIN = "69WiPg3DAQiwdxfncX6wYQ2siKwAe6L9BZthQea3JNMD";
const play = `${id(0xa1)}::play::PLAY`;
const deployment = {
  core: id(0xa2), adapter: id(0xa3), cetus: id(4), cetusConfig: id(5), registry: id(6), levelBook: id(7), lofiCap: id(9),
  tap: { package: id(0xa1), object: id(8) }, markets: [], network: "testnet",
} satisfies Deployment;
const act = new Actions(deployment);
const policy: Policy = { deployment, sponsor: SPONSOR, maxBudget: 50_000_000n, chain: CHAIN, epoch: 100, gasPrice: 1000n };

const shared = (tx: Transaction, n: number) =>
  tx.sharedObjectRef({ objectId: id(n), initialSharedVersion: 1, mutable: true });

/** A transaction the sponsor pays for. `change` breaks one thing about it. */
async function bytes(change: (tx: Transaction) => void = () => {}, base = true) {
  const tx = new Transaction();
  tx.setSender(TRADER);
  tx.setGasOwner(SPONSOR);
  tx.setGasPayment([]);
  tx.setGasPrice(1000);
  tx.setGasBudget(30_000_000);
  tx.setExpiration({ ValidDuring: { minEpoch: 100, maxEpoch: 101, minTimestamp: null, maxTimestamp: null, chain: CHAIN, nonce: 1 } });
  if (base) act.cancel(tx, { igloo: shared(tx, 30) as never, quoteType: play, block: id(41) });
  change(tx);
  return tx.build();
}
const refused = async (why: RegExp, change: (tx: Transaction) => void, base = true) => {
  const b = await bytes(change, base);
  assert.throws(() => vet(b, policy), (e) => e instanceof NotSponsored && why.test(e.message));
};

test("pays for our own calls", async () => {
  assert.equal(vet(await bytes(), policy).sender, TRADER);
});

test("pays for opening an igloo with practice money", async () => {
  const b = await bytes((tx) => {
    const coin = tx.moveCall({ target: `${id(0xa1)}::play::drip`, arguments: [shared(tx, 8)] });
    const rules = tx.moveCall({ target: `${id(0xa2)}::rules::new`, arguments: Object.values(DEFAULT_RULES).map((v) => tx.pure.u64(v)) });
    const igloo = tx.moveCall({ target: `${id(0xa2)}::igloo::open`, typeArguments: [play], arguments: [shared(tx, 6), rules, tx.pure.option("address", null)] });
    tx.moveCall({ target: `${id(0xa2)}::igloo::deposit`, typeArguments: [play, play], arguments: [igloo, shared(tx, 6), coin] });
    tx.moveCall({ target: `${id(0xa2)}::igloo::share`, typeArguments: [play], arguments: [igloo] });
  }, false);
  assert.equal(vet(b, policy).sender, TRADER);
});

test("lets traders use their own money", async () => {
  const b = await bytes((tx) => {
    const coin = tx.moveCall({ target: "0x2::coin::redeem_funds", typeArguments: [play], arguments: [tx.withdrawal({ amount: 5, type: play })] });
    tx.transferObjects([coin], TRADER);
  });
  assert.equal(vet(b, policy).sender, TRADER);
});

test("lets traders put in all they have", async () => {
  // What the SDK writes when a deposit takes a coin's last cent.
  const b = await bytes((tx) => {
    const purse = tx.objectRef({ objectId: id(50), version: 1, digest: CHAIN });
    const [coin] = tx.splitCoins(purse, [5]);
    tx.moveCall({ target: `${id(0xa2)}::igloo::deposit`, typeArguments: [play, play], arguments: [shared(tx, 30), shared(tx, 6), coin!] });
    tx.moveCall({ target: "0x2::coin::destroy_zero", typeArguments: [play], arguments: [purse] });
  });
  assert.equal(vet(b, policy).sender, TRADER);
});

test("never touches the sponsor's balance", () => refused(/sender's own money/, (tx) => {
  const coin = tx.moveCall({ target: "0x2::coin::redeem_funds", typeArguments: ["0x2::sui::SUI"], arguments: [tx.withdrawal({ amount: 5, from: "sponsor" })] });
  tx.transferObjects([coin], TRADER);
}));

test("never hands out the gas coin", () => refused(/gas coin/, (tx) => {
  const [coin] = tx.splitCoins(tx.gas, [1_000_000]);
  tx.transferObjects([coin!], TRADER);
}));

test("never transfers the gas coin whole", () => refused(/gas coin/, (tx) => void tx.transferObjects([tx.gas], TRADER)));

test("doesn't pay for other contracts", () => refused(/doesn't pay for pool::swap/, (tx) =>
  void tx.moveCall({ target: `${id(99)}::pool::swap` })));

test("doesn't pay for publishing", () => refused(/doesn't pay for Publish/, (tx) =>
  void tx.publish({ modules: [[1, 2, 3]], dependencies: [] })));

test("doesn't pay for plain transfers", () => refused(/nothing to do with Not Yeti/, (tx) => {
  tx.transferObjects([tx.objectRef({ objectId: id(50), version: 1, digest: CHAIN })], TRADER);
}, false));

test("caps the gas budget", () => refused(/budget/, (tx) => tx.setGasBudget(50_000_001)));

test("won't outbid the network", () => refused(/gas price/, (tx) => tx.setGasPrice(1001)));

test("won't act as the sender", () => refused(/has to be a trader/, (tx) => tx.setSender(SPONSOR)));

test("won't sign for another payer", () => refused(/assigned to the sponsor/, (tx) => tx.setGasOwner(id(77))));

test("won't lock its own coins", () => refused(/not from coins/, (tx) =>
  tx.setGasPayment([{ objectId: id(60), version: 1, digest: CHAIN }])));

/** What testnet nodes fill in by themselves: the same limits, plus which validators may bring it forward. */
const byNode = (maxEpoch: number, chain = CHAIN) => ({ Validity: {
  minEpoch: 100, maxEpoch, minTimestamp: null, maxTimestamp: null, chain, nonce: 1, allowedProposers: { epoch: 100, proposers: [21, 31, 50] },
} });
test("signs with the expiry a node fills in", async () => {
  assert.equal(vet(await bytes((tx) => tx.setExpiration(byNode(101))), policy).sender, TRADER);
});
test("won't sign a node-style expiry that lasts", () => refused(/expire/, (tx) => tx.setExpiration(byNode(400))));
test("won't sign a node-style expiry for another network", () => refused(/network/, (tx) => tx.setExpiration(byNode(101, "4btiuiMPvEENsttpZC7CZ53DruC3MAgfznDbASZ7DR6S"))));
test("won't sign something that lasts", () => refused(/expire/, (tx) =>
  tx.setExpiration({ ValidDuring: { minEpoch: 100, maxEpoch: 400, minTimestamp: null, maxTimestamp: null, chain: CHAIN, nonce: 1 } })));

test("won't sign for another network", () => refused(/network/, (tx) =>
  tx.setExpiration({ ValidDuring: { minEpoch: 100, maxEpoch: 101, minTimestamp: null, maxTimestamp: null, chain: "4btiuiMPvEENsttpZC7CZ53DruC3MAgfznDbASZ7DR6S", nonce: 1 } })));

test("refuses long command lists", () => refused(/Too many steps/, (tx) => {
  for (let i = 0; i < 16; i++) act.cancel(tx, { igloo: shared(tx, 30) as never, quoteType: play, block: id(41) });
}));

test("refuses garbage", () => {
  assert.throws(() => vet(new Uint8Array([1, 2, 3]), policy), NotSponsored);
  assert.throws(() => vet(new Uint8Array(20_000), policy), /too large/);
});
