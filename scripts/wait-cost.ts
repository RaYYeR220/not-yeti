/**
 * What would waiting an hour have cost? For every LOFI buy, compares the price
 * at that moment with the price an hour later. Both are the median of all trades
 * within ten minutes, so one odd trade doesn't decide.
 *
 *   node scripts/wait-cost.ts out.json trades.json [more.json …]
 */
import { readFileSync, writeFileSync } from "node:fs";

const LOFI = "0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503::LOFI::LOFI";
const SUI = `0x${"0".repeat(63)}2::sui::SUI`;
const HOUR = 3_600_000, NEARBY = 600_000, BOT = 40;

type Row = [string, string, string, Record<string, number>];
const median = (list: number[]) => {
  const s = [...list].sort((a, b) => a - b), half = s.length >> 1;
  return s.length % 2 ? s[half]! : (s[half - 1]! + s[half]!) / 2;
};
const percent = (n: number) => Math.round(n * 1000) / 10;

function cost(file: string) {
  const rows = new Map((JSON.parse(readFileSync(file, "utf8")) as Row[]).map((r) => [r[2], r]));
  const trades = [...rows.values()].flatMap(([time, wallet, , net]) => {
    if (Object.keys(net).some((k) => k !== LOFI && k !== SUI)) return [];
    const lofi = net[LOFI] ?? 0, sui = net[SUI] ?? 0;
    if (!lofi || !sui || lofi > 0 === sui > 0 || Math.abs(sui) < 300_000_000) return [];
    return [{ at: Date.parse(time), wallet, buy: lofi > 0, price: Math.abs(sui / lofi) }];
  }).sort((a, b) => a.at - b.at);
  const perWallet = Map.groupBy(trades, (t) => t.wallet);
  const priceAt = (at: number) => {
    const near = trades.filter((t) => Math.abs(t.at - at) <= NEARBY).map((t) => t.price);
    return near.length >= 3 ? median(near) : null;
  };
  const rises = trades.flatMap((t) => {
    if (!t.buy || perWallet.get(t.wallet)!.length > BOT || t.at + HOUR > trades.at(-1)!.at) return [];
    const now = priceAt(t.at), later = priceAt(t.at + HOUR);
    return now && later ? [later / now - 1] : [];
  });
  return {
    from: new Date(trades[0]!.at).toISOString(), to: new Date(trades.at(-1)!.at).toISOString(), buys: rises.length,
    meanCostPercent: percent(rises.reduce((a, b) => a + b, 0) / rises.length), medianCostPercent: percent(median(rises)),
    cheaperAnHourLaterPercent: percent(rises.filter((r) => r < 0).length / rises.length),
  };
}

const [outFile, ...files] = process.argv.slice(2);
if (!outFile || !files.length) throw new Error("Usage: wait-cost.ts out.json trades.json [more.json …]");
const result = files.map(cost);
writeFileSync(outFile, JSON.stringify(result, null, 2) + "\n");
console.table(result);
