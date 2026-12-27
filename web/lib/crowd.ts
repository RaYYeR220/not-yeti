/** The trades `scripts/replay.ts` went through, sorted by who made them. */
export interface Replay {
  summary: {
    from: string; to: string; buys: number; wallets: number; hot: number; hotWallets: number;
    reasons: Record<"rebuy" | "churn" | "oversize", number>;
  };
  seeds: number[];
  events: { t: number; w: number; side: string; sui: number; why: string[]; gap?: number }[];
}

/** One wallet that bought. Times are seconds since the first trade. */
export interface Buyer {
  /** Gives him his coat and his place. Says nothing about the wallet. */
  seed: number;
  buys: number[];
  /** The buys that Not Yeti's rules would have frozen. */
  hot: number[];
  /** Most buys within one hour. */
  most: number;
  label: string;
}

const HOUR = 3_600;

export function crowd({ seeds, events }: Replay): Buyer[] {
  const wallets = new Map<number, Replay["events"]>();
  for (const e of events) if (e.side === "buy") wallets.set(e.w, [...(wallets.get(e.w) ?? []), e]);
  return [...wallets].map(([w, bought]) => {
    const buys = bought.map((e) => e.t), hot = bought.filter((e) => e.why.length);
    const most = Math.max(...buys.map((from) => buys.filter((t) => t >= from && t - from <= HOUR).length));
    const back = hot.find((e) => e.gap !== undefined);
    const label =
      !hot.length ? `${buys.length} ${buys.length === 1 ? "buy" : "buys"}`
      : hot.some((e) => e.why.includes("churn")) ? `${most} buys in an hour`
      : back ? `Sold at a loss, back in ${Math.max(1, Math.floor(back.gap! / 60))} min`
      : "Over 3 times the usual size";
    return { seed: seeds[w]!, buys, hot: hot.map((e) => e.t), most, label };
  }).sort((a, b) => a.seed - b.seed);
}

/** What share of all the buy money came from the wallets that ran hot. */
export function hotShare({ events }: Replay): number {
  const buys = events.filter((e) => e.side === "buy"), hot = new Set(buys.filter((e) => e.why.length).map((e) => e.w));
  const sum = (list: typeof buys) => list.reduce((n, e) => n + e.sui, 0);
  return sum(buys.filter((e) => hot.has(e.w))) / sum(buys);
}
