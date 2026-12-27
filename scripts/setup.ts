/**
 * Prepares a freshly published deployment: approves the Cetus adapter and locks
 * its code, lists the pool, stores the ice boards, hands Lofi his permission and
 * writes deployments/<network>.json.
 *
 *   ADMIN_KEY=… LOFI=0x… node scripts/setup.ts core.json adapter.json [playground.json]
 *   NETWORK=mainnet ADMIN_KEY=… LOFI=0x… node scripts/setup.ts core.json adapter.json
 *
 * The files are what `sui client publish --json` printed. LOFI is the address of
 * the service that may add waiting time. On testnet it also opens a PLAY/SNOW
 * pool, or keeps the one of the last deployment if there's no playground.json,
 * and setup-diary.ts adds the diary. On mainnet it uses the LOFI/SUI pool.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { Transaction } from "@mysten/sui/transactions";
import type { Deployment, Market } from "../sdk/src/index.ts";
import { adminKey, deploymentFile, loadDeployment, network, published, send, type Published } from "./env.ts";

const CETUS = {
  testnet: {
    package: "0xc0f2d7c939fd55820b9107360e22e1f00f7e414482e17c52c7f67eee6f49b196",
    config: "0x9774e359588ead122af1c7e7f64e14ade261cfeecdb5d0eb4a5b3b4c8ab8bd3e",
    pools: "0x50eb61dd5928cec5ea04711a2e9b72e5237e79e9fbcd2ce3d5469dc8708e0ee2",
  },
  mainnet: {
    package: "0x276cc3060ce52f746c711627dcc72fb859d75f0f31f6a0ed4cfe0ff32c7fdacd",
    config: "0xdaa46292632c3c4d8f31f23ea0f9b36a28ff3677e9684980e4438403a67a3d8f",
    pools: "", // we open no pool there
  },
}[network];
const UNIT = 1_000_000_000n;

const files = process.argv.slice(2), testnet = network === "testnet";
if (files.length < 2 || files.length > (testnet ? 3 : 2)) throw new Error(`Usage: setup.ts core.json adapter.json${testnet ? " [playground.json]" : ""}`);
const [core, adapter, play] = files.map(published) as [Published, Published, Published?];
const lofi = process.env.LOFI;
if (!lofi) throw new Error("Set LOFI to the address of Lofi's service");
const admin = adminKey();
const registry = core.made("::registry::Registry"), book = core.made("::chill::LevelBook");
const cap = core.made("::registry::AdminCap"), lofiCap = core.made("::registry::LofiCap");

/** Practice coins are free, so the limits only keep the numbers sane. */
const PLENTY = { quote: 1_000_000n * UNIT, base: 1_000_000_000n * UNIT };

/** Testnet: practice coins, and a Cetus pool we fill ourselves. */
async function playground({ id, made }: Published): Promise<Pick<Deployment, "tap"> & { market: Market }> {
  const TICK_SPACING = 200; // the 1% fee tier
  const POOL_PLAY = 20_000n * UNIT, POOL_SNOW = 20_000_000n * UNIT; // 0.001 PLAY each
  const PLAY = `${id}::play::PLAY`, SNOW = `${id}::snow::SNOW`, tap = made("::play::Tap");
  const tx = new Transaction();
  const drip = () => tx.moveCall({ target: `${id}::play::drip`, arguments: [tx.object(tap)] });
  const purse = drip();
  for (let i = 1n; i < POOL_PLAY / (1_000n * UNIT) + 1n; i++) tx.mergeCoins(purse, [drip()]);
  const [low, high] = tx.moveCall({ target: `${CETUS.package}::pool_creator::full_range_tick_range`, arguments: [tx.pure.u32(TICK_SPACING)] });
  const sqrtPrice = BigInt(Math.floor(Math.sqrt(0.001) * 2 ** 32)) << 32n;
  // Cetus wants the coin whose type name sorts higher as coin A: SNOW > PLAY.
  const [position, restSnow, restPlay] = tx.moveCall({
    target: `${CETUS.package}::pool_creator::create_pool_v2`,
    typeArguments: [SNOW, PLAY],
    arguments: [
      tx.object(CETUS.config), tx.object(CETUS.pools), tx.pure.u32(TICK_SPACING), tx.pure.u128(sqrtPrice), tx.pure.string(""),
      low!, high!, tx.coin({ type: SNOW, balance: POOL_SNOW }), purse,
      tx.object(made("CoinMetadata<" + SNOW + ">")), tx.object(made("CoinMetadata<" + PLAY + ">")),
      tx.pure.bool(true), tx.object.clock(),
    ],
  });
  tx.transferObjects([position!, restSnow!, restPlay!], admin.toSuiAddress());
  const done = await send(admin, tx);
  return {
    tap: { package: id, object: tap },
    market: {
      pool: Object.entries(done.objectTypes!).find(([, t]) => /::pool::Pool</.test(t))![0],
      baseIsA: true,
      quote: { type: PLAY, symbol: "PLAY", decimals: 9 },
      base: { type: SNOW, symbol: "SNOW", decimals: 9 },
    },
  };
}

/** Mainnet: the LOFI/SUI pool everybody uses. Small limits, because the contracts are new and nobody has audited them. */
const LOFI_SUI: Market = {
  pool: "0xd6918afa64d432b84b48088d165b0dda0b7459463a7d66365f7ff890cae22d2d",
  baseIsA: true,
  quote: { type: "0x2::sui::SUI", symbol: "SUI", decimals: 9 },
  base: { type: "0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503::LOFI::LOFI", symbol: "LOFI", decimals: 9 },
};
/** What an igloo may hold of a coin right after a deposit. */
const most = testnet ? PLENTY : { quote: 100n * UNIT, base: 15_000n * UNIT };

const last = testnet && !play ? loadDeployment() : null;
const { market, tap } = play ? await playground(play) : last ? { market: last.markets[0]!, tap: last.tap } : { market: LOFI_SUI, tap: undefined };
console.log(`pool      ${market.pool}`);

const tx = new Transaction();
const admins = (fn: string, args: Parameters<Transaction["moveCall"]>[0]["arguments"], types: string[] = []) =>
  tx.moveCall({ target: `${core.id}::${fn}`, typeArguments: types, arguments: args! });
admins("registry::add_adapter", [tx.object(cap), tx.object(registry)], [`${adapter.id}::cetus_adapter::Cetus`]);
admins("registry::allow_quote", [tx.object(cap), tx.object(registry)], [market.quote.type]);
admins("registry::list_pool", [tx.object(cap), tx.object(registry), tx.pure.id(market.pool)]);
for (const side of ["quote", "base"] as const) {
  admins("registry::set_deposit_cap", [tx.object(cap), tx.object(registry), tx.pure.u64(most[side])], [market[side].type]);
}
const levels = JSON.parse(readFileSync(new URL("../data/levels.json", import.meta.url), "utf8"));
for (const l of levels) {
  admins("chill::add_level", [
    tx.object(cap), tx.object(book), tx.pure.u64(l.walls), tx.pure.u8(l.start), tx.pure.u8(l.exit), tx.pure.vector("u8", l.solution),
  ]);
}
// The adapter may follow Cetus to a new version, but its own code can never change.
tx.moveCall({ target: "0x2::package::only_dep_upgrades", arguments: [tx.object(adapter.made("::package::UpgradeCap"))] });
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
  markets: [market],
  ...(tap && { tap }),
};
writeFileSync(deploymentFile, JSON.stringify(out, null, 2) + "\n");
console.log(`written   ${deploymentFile}`);
