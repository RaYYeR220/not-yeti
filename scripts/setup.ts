/**
 * Prepares a freshly published testnet deployment: approves the Cetus adapter
 * and locks its code, opens a PLAY/SNOW pool, locks the diary package for good, stores the
 * ice boards, and writes deployments/testnet.json.
 *
 *   LOFI=0x… node scripts/setup.ts core.json adapter.json playground.json diary.json
 *
 * The four files are what `sui client publish --json` printed. LOFI is the
 * address of the service that may add waiting time.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { Transaction } from "@mysten/sui/transactions";
import type { Deployment } from "../sdk/src/index.ts";
import { adminKey, client, deploymentFile, network, send } from "./env.ts";

if (network !== "testnet") throw new Error("The playground lives on testnet only");
const CETUS = {
  package: "0xc0f2d7c939fd55820b9107360e22e1f00f7e414482e17c52c7f67eee6f49b196",
  config: "0x9774e359588ead122af1c7e7f64e14ade261cfeecdb5d0eb4a5b3b4c8ab8bd3e",
  pools: "0x50eb61dd5928cec5ea04711a2e9b72e5237e79e9fbcd2ce3d5469dc8708e0ee2",
};
const TICK_SPACING = 200; // the 1% fee tier
const UNIT = 1_000_000_000n;
const POOL_PLAY = 20_000n * UNIT, POOL_SNOW = 20_000_000n * UNIT; // 0.001 PLAY each

interface Change { type: string; packageId?: string; objectType?: string; objectId?: string }
type Published = ReturnType<typeof published>;
const published = (file: string) => {
  const text = readFileSync(file, "utf8");
  const changes: Change[] = JSON.parse(text.slice(text.indexOf("{"))).objectChanges;
  const id = changes.find((c) => c.type === "published")!.packageId!;
  const made = (type: string) => {
    const hit = changes.find((c) => c.type === "created" && c.objectType?.endsWith(type));
    if (!hit) throw new Error(`${type} not found in ${file}`);
    return hit.objectId!;
  };
  return { id, made };
};

const files = process.argv.slice(2);
if (files.length !== 4) throw new Error("Usage: setup.ts core.json adapter.json playground.json diary.json");
const [core, adapter, play, diary] = files.map(published) as [Published, Published, Published, Published];
const admin = adminKey();
const me = admin.toSuiAddress();
const PLAY = `${play.id}::play::PLAY`, SNOW = `${play.id}::snow::SNOW`;
const tap = play.made("::play::Tap");
const registry = core.made("::registry::Registry"), book = core.made("::chill::LevelBook");
const cap = core.made("::registry::AdminCap"), lofiCap = core.made("::registry::LofiCap");
const lofi = process.env.LOFI;
if (!lofi) throw new Error("Set LOFI to the address of Lofi's service");

// 1. The pool. Cetus wants the coin whose type name sorts higher as coin A: SNOW > PLAY.
let tx = new Transaction();
const purse = tx.moveCall({ target: `${play.id}::play::drip`, arguments: [tx.object(tap)] });
for (let i = 1n; i < POOL_PLAY / (1_000n * UNIT) + 1n; i++) {
  tx.mergeCoins(purse, [tx.moveCall({ target: `${play.id}::play::drip`, arguments: [tx.object(tap)] })]);
}
const [low, high] = tx.moveCall({ target: `${CETUS.package}::pool_creator::full_range_tick_range`, arguments: [tx.pure.u32(TICK_SPACING)] });
const sqrtPrice = BigInt(Math.floor(Math.sqrt(0.001) * 2 ** 32)) << 32n;
const [position, restSnow, restPlay] = tx.moveCall({
  target: `${CETUS.package}::pool_creator::create_pool_v2`,
  typeArguments: [SNOW, PLAY],
  arguments: [
    tx.object(CETUS.config), tx.object(CETUS.pools), tx.pure.u32(TICK_SPACING), tx.pure.u128(sqrtPrice), tx.pure.string(""),
    low!, high!, tx.coin({ type: SNOW, balance: POOL_SNOW }), purse,
    tx.object(play.made("CoinMetadata<" + SNOW + ">")), tx.object(play.made("CoinMetadata<" + PLAY + ">")),
    tx.pure.bool(true), tx.object.clock(),
  ],
});
tx.transferObjects([position!, restSnow!, restPlay!], me);
const made = await send(admin, tx);
const pool = Object.entries(made.objectTypes!).find(([, t]) => /::pool::Pool</.test(t))![0];
console.log(`pool      ${pool}`);

// 2. Permissions and boards.
tx = new Transaction();
const admins = (fn: string, args: Parameters<Transaction["moveCall"]>[0]["arguments"], types: string[] = []) =>
  tx.moveCall({ target: `${core.id}::${fn}`, typeArguments: types, arguments: args! });
admins("registry::add_adapter", [tx.object(cap), tx.object(registry)], [`${adapter.id}::cetus_adapter::Cetus`]);
admins("registry::allow_quote", [tx.object(cap), tx.object(registry)], [PLAY]);
admins("registry::list_pool", [tx.object(cap), tx.object(registry), tx.pure.id(pool)]);
for (const [type, max] of [[PLAY, 1_000_000n * UNIT], [SNOW, 1_000_000_000n * UNIT]] as const) {
  admins("registry::set_deposit_cap", [tx.object(cap), tx.object(registry), tx.pure.u64(max)], [type]);
}
const levels = JSON.parse(readFileSync(new URL("../data/levels.json", import.meta.url), "utf8"));
for (const l of levels) {
  admins("chill::add_level", [
    tx.object(cap), tx.object(book), tx.pure.u64(l.walls), tx.pure.u8(l.start), tx.pure.u8(l.exit), tx.pure.vector("u8", l.solution),
  ]);
}
// The adapter may follow Cetus to a new version, but its own code can never change.
tx.moveCall({ target: "0x2::package::only_dep_upgrades", arguments: [tx.object(adapter.made("::package::UpgradeCap"))] });
// Whoever can upgrade the diary could let themselves read it. So nobody can.
tx.moveCall({ target: "0x2::package::make_immutable", arguments: [tx.object(diary.made("::package::UpgradeCap"))] });
// Handed over as a party object: one owner, but the network orders its uses, so
// Lofi can answer several traders at once without locking it.
tx.moveCall({
  target: "0x2::transfer::public_party_transfer", typeArguments: [`${core.id}::registry::LofiCap`],
  arguments: [tx.object(lofiCap), tx.moveCall({ target: "0x2::party::single_owner", arguments: [tx.pure.address(lofi)] })],
});
await send(admin, tx);
console.log(`boards    ${levels.length}`);

const out: Deployment = {
  network, core: core.id, adapter: adapter.id, registry, levelBook: book, lofiCap,
  cetus: CETUS.package, cetusConfig: CETUS.config,
  markets: [{
    pool, baseIsA: true,
    quote: { type: PLAY, symbol: "PLAY", decimals: 9 },
    base: { type: SNOW, symbol: "SNOW", decimals: 9 },
  }],
  tap: { package: play.id, object: tap },
  diary: {
    package: diary.id,
    // Any two of the three open a page. The first one is itself a committee, three of five.
    servers: [
      { objectId: "0xb012378c9f3799fb5b1a7083da74a4069e3c3f1c93de0b27212a5799ce1e1e98", aggregatorUrl: "https://seal-aggregator-testnet.mystenlabs.com", weight: 1 },
      { objectId: "0x6068c0acb197dddbacd4746a9de7f025b2ed5a5b6c1b1ab44dade4426d141da2", weight: 1 }, // Ruby Nodes
      { objectId: "0x5466b7df5c15b508678d51496ada8afab0d6f70a01c10613123382b1b8131007", weight: 1 }, // NodeInfra
    ],
    threshold: 2,
    publisher: "https://publisher.walrus-testnet.walrus.space",
    aggregator: "https://aggregator.walrus-testnet.walrus.space",
    epochs: 53,
  },
};
writeFileSync(deploymentFile, JSON.stringify(out, null, 2) + "\n");
console.log(`written   ${deploymentFile}`);
