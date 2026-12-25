/**
 * Runs Not Yeti's rules over real LOFI trades and counts what would have been
 * frozen. Integer arithmetic, same order of steps as `igloo.move`.
 *
 *   node scripts/replay.ts trades.json out.json
 *
 * trades.json: [[time, sender, digest, { coinType: netChange }], …]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { DEFAULT_RULES, flagsFor, reasons, REBUY, type Reason } from "../sdk/src/rules.ts";

const LOFI = "0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503::LOFI::LOFI";
const SUI = `0x${"0".repeat(63)}2::sui::SUI`;
const MIN_SUI = 300_000_000n; // 0.3 SUI: below it, gas noise and dust
const BOT = 40; // wallets with more trades than this are left out as likely bots

type Row = [string, string, string, Record<string, number>];
interface Trade { at: number; wallet: string; buy: boolean; lofi: bigint; sui: bigint; digest: string }

const [inFile, outFile] = process.argv.slice(2);
if (!inFile || !outFile) throw new Error("Usage: replay.ts trades.json out.json");
const rows = new Map((JSON.parse(readFileSync(inFile, "utf8")) as Row[]).map((r) => [r[2], r]));
const trades: Trade[] = [];
for (const [time, wallet, digest, net] of rows.values()) {
  if (Object.keys(net).some((k) => k !== LOFI && k !== SUI)) continue;
  const lofi = BigInt(net[LOFI] ?? 0), sui = BigInt(net[SUI] ?? 0);
  const size = sui < 0n ? -sui : sui;
  if (lofi === 0n || sui === 0n || lofi > 0n === sui > 0n || size < MIN_SUI) continue;
  trades.push({ at: Date.parse(time), wallet, digest, buy: lofi > 0n, lofi: lofi < 0n ? -lofi : lofi, sui: size });
}
trades.sort((a, b) => a.at - b.at || (a.digest < b.digest ? -1 : 1));
const perWallet = new Map<string, number>();
for (const t of trades) perWallet.set(t.wallet, (perWallet.get(t.wallet) ?? 0) + 1);

interface Igloo { tracked: bigint; cost: bigint; lossAt: number | null; buys: { at: number; size: bigint }[]; index: number }
const igloos = new Map<string, Igloo>();
const events: { t: number; w: number; side: "buy" | "sell"; sui: number; why: Reason[]; gap?: number }[] = [];
const seeds: number[] = [];
const start = trades[0]!.at;
for (const t of trades) {
  if (perWallet.get(t.wallet)! > BOT) continue;
  let me = igloos.get(t.wallet);
  if (!me) {
    me = { tracked: 0n, cost: 0n, lossAt: null, buys: [], index: igloos.size };
    igloos.set(t.wallet, me);
    // A picture seed that can't be turned back into the address.
    seeds.push(createHash("sha256").update(`not-yeti:${t.wallet}`).digest().readUInt32BE(0) % 65_536);
  }
  let flags = 0;
  if (t.buy) {
    flags = flagsFor(DEFAULT_RULES, {
      lossAgeMs: me.lossAt === null ? null : t.at - me.lossAt,
      buysLastHour: me.buys.filter((b) => t.at - b.at < 3_600_000).length,
      recentSizes: me.buys.map((b) => b.size), amount: t.sui,
    });
    if (me.buys.length === 10) me.buys.shift();
    me.buys.push({ at: t.at, size: t.sui });
    me.tracked += t.lofi;
    me.cost += t.sui;
  }
  events.push({
    t: Math.round((t.at - start) / 1000), w: me.index, side: t.buy ? "buy" : "sell",
    sui: Number(t.sui / 1_000_000n) / 1000, why: reasons(flags),
    ...(flags & REBUY && { gap: Math.round((t.at - me.lossAt!) / 1000) }),
  });
  if (!t.buy) {
    const tracked = t.lofi < me.tracked ? t.lofi : me.tracked;
    if (tracked > 0n) {
      const cost = (me.cost * tracked) / me.tracked;
      if ((t.sui * tracked) / t.lofi < cost) me.lossAt = t.at;
      me.tracked -= tracked;
      me.cost -= cost;
    }
  }
}

const buys = events.filter((e) => e.side === "buy"), hot = buys.filter((e) => e.why.length);
const count = (r: Reason) => hot.filter((e) => e.why.includes(r)).length;
const summary = {
  from: new Date(start).toISOString(), to: new Date(trades.at(-1)!.at).toISOString(),
  buys: buys.length, wallets: new Set(buys.map((e) => e.w)).size,
  hot: hot.length, hotWallets: new Set(hot.map((e) => e.w)).size,
  reasons: { rebuy: count("rebuy"), churn: count("churn"), oversize: count("oversize") },
  hotSui: Math.round(hot.reduce((s, e) => s + e.sui, 0)), buySui: Math.round(buys.reduce((s, e) => s + e.sui, 0)),
  leftOut: `wallets with more than ${BOT} trades, trades under 0.3 SUI, swaps through a third coin`,
};
writeFileSync(outFile, JSON.stringify({ summary, seeds, events }) + "\n");
console.log(summary);
