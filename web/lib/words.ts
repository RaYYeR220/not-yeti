import { formatAmount, type IglooState, type Market, type Reason } from "notyeti";

const SECOND = 1_000, MINUTE = 60 * SECOND, HOUR = 60 * MINUTE, DAY = 24 * HOUR;

/** 9:05, or 1:02:09 past an hour. Rounds up, so 0:00 means it's really over. */
export function countdown(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / SECOND)), two = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(s / 3_600), m = Math.floor(s / 60) % 60;
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}

/** "10 minutes", "1 hour 30 minutes". The two largest units, nothing smaller. */
export function duration(ms: number): string {
  if (ms < SECOND) return "0 minutes";
  const parts: string[] = [];
  for (const [size, name] of [[DAY, "day"], [HOUR, "hour"], [MINUTE, "minute"], [SECOND, "second"]] as const) {
    const n = Math.floor(ms / size);
    if (n) parts.push(`${n} ${name}${n === 1 ? "" : "s"}`);
    ms -= n * size;
  }
  return parts.slice(0, 2).join(" ");
}

/** The largest unit only: "4 minutes", "2 hours". */
export const roughly = (ms: number): string => duration(ms).split(" ").slice(0, 2).join(" ");

/** 1234.5 becomes "1,234.5". Small numbers keep four digits that mean something. */
export function amount(value: bigint, decimals: number): string {
  const n = Number(formatAmount(value, decimals, decimals));
  if (value > 0n && n < 0.000001) return "less than 0.000001";
  return n.toLocaleString("en-US", n >= 1_000 ? { maximumFractionDigits: 1 } : n >= 1 ? { maximumFractionDigits: 3 } : { maximumSignificantDigits: 4 });
}

const ORDINAL = ["", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth", "eleventh"];

/**
 * Why a buy of `size` is hot, in the trader's own numbers. A frozen buy keeps
 * the reasons it was frozen for. For one that isn't sent yet (`frozenAt` null)
 * everything on record counts, because the page's clock can run behind Sui's.
 */
export function why(reason: Reason, o: { igloo: IglooState; market: Market; coinType: string; size: bigint; frozenAt: number | null; now: number }): string {
  const { igloo, market, frozenAt } = o, at = frozenAt ?? o.now, coin = market.base.symbol;
  const before = frozenAt === null ? igloo.buys : igloo.buys.filter((b) => b.at <= frozenAt);
  if (reason === "rebuy") {
    const loss = igloo.positions[o.coinType]?.lastLossAt;
    return loss != null && (frozenAt === null || loss <= at)
      ? `You sold ${coin} at a loss ${roughly(Math.max(MINUTE, at - loss))} earlier.`
      : `You had just sold ${coin} at a loss.`;
  }
  if (reason === "churn") {
    const n = before.filter((b) => at - b.at < HOUR).length + 1, limit = igloo.rules.calmBuys;
    return `Your ${ORDINAL[n] ?? `${n}th`} buy within an hour. You allow ${limit}.`;
  }
  const limit = igloo.rules.oversizePct / 100;
  if (!before.length) return `More than ${limit} times your usual buy.`;
  const usual = before.reduce((sum, b) => sum + b.size, 0n) / BigInt(before.length);
  const times = Number((o.size * 10n) / (usual || 1n)) / 10;
  return `${times} times your usual ${amount(usual, market.quote.decimals)} ${market.quote.symbol}. You allow ${limit}.`;
}

/** A pasted Sui address, or null if it isn't one. In full: a shorter one is likely from another chain, and coins sent there are gone. */
export function parseAddress(text: string): string | null {
  const value = text.trim().toLowerCase();
  return /^0x[0-9a-f]{64}$/.test(value) ? value : null;
}

export const short = (address: string): string => `${address.slice(0, 6)}…${address.slice(-4)}`;
