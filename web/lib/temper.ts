import type { IglooState, Market } from "notyeti";
import { amount, countdown, roughly } from "./words.ts";

const HOUR = 3_600_000, MIN_SAMPLES = 3;

export interface Reading {
  rule: "churn" | "oversize" | "rebuy";
  name: string;
  /** What the trader has now, against what they allow. */
  state: string;
  /** Set while any buy, or any buy of that coin, would freeze. */
  hot: string | null;
}

/** Where a trader stands with each of their own rules, before they type anything. */
export function temper(igloo: IglooState, markets: Market[], now: number, typeOf: (coin: { type: string }) => string): Reading[] {
  const { rules } = igloo, quote = markets[0]!.quote;
  const recent = igloo.buys.filter((b) => now - b.at < HOUR).sort((a, b) => b.at - a.at);
  const full = recent.length >= rules.calmBuys;

  const usual = igloo.buys.length ? igloo.buys.reduce((sum, b) => sum + b.size, 0n) / BigInt(igloo.buys.length) : 0n;
  const enough = igloo.buys.length >= MIN_SAMPLES;
  const most = (usual * BigInt(rules.oversizePct)) / 100n;

  const losses = markets.flatMap((m) => {
    const at = igloo.positions[typeOf(m.base)]?.lastLossAt;
    return at != null && now - at < rules.rebuyWindowMs ? [{ m, left: at + rules.rebuyWindowMs - now }] : [];
  });

  return [
    {
      rule: "churn", name: "Buys this hour", state: `${recent.length} of ${rules.calmBuys}`,
      // Free again once enough of them are older than an hour.
      hot: full ? `The next one freezes for ${countdown(recent[rules.calmBuys - 1]!.at + HOUR - now)} more` : null,
    },
    {
      rule: "oversize", name: "Biggest calm buy",
      state: enough ? `${amount(most, quote.decimals)} ${quote.symbol}` : `Known after ${MIN_SAMPLES - igloo.buys.length} more ${MIN_SAMPLES - igloo.buys.length === 1 ? "buy" : "buys"}`,
      hot: null,
    },
    {
      rule: "rebuy", name: "Sold at a loss",
      state: !rules.rebuyWindowMs ? "Rule is off" : losses.length ? losses.map(({ m }) => m.base.symbol).join(", ") : `Nothing in the last ${roughly(rules.rebuyWindowMs).replace(/^1 /, "")}`,
      hot: losses.length ? losses.map(({ m, left }) => `Buying ${m.base.symbol} back freezes for ${countdown(left)} more`).join(". ") : null,
    },
  ];
}
