import { normalizeStructTag } from "@mysten/sui/utils";
import type { CoinInfo, Deployment } from "notyeti";
import type { Entry, Verdict } from "notyeti/history";
import { amount, duration, short } from "./words.ts";

/** One line of an igloo's history. Null for events that another line already tells. */
export function tell(e: Entry, d: Pick<Deployment, "markets">, owner: string): string | null {
  const coins = new Map<string, CoinInfo>(d.markets.flatMap((m) => [m.base, m.quote]).map((c) => [normalizeStructTag(c.type), c]));
  const money = (value: string, type: string) => {
    const coin = coins.get(normalizeStructTag(type));
    return coin ? `${amount(BigInt(value), coin.decimals)} ${coin.symbol}` : `${value} units of ${short(type)}`;
  };
  const quote = d.markets[0]!.quote.type;
  const bot = (agent: string | null) => (agent ? "Your bot" : "You");
  const byBackup = "by" in e && e.by !== owner ? " by the backup address" : "";
  switch (e.kind) {
    case "Opened": return "Igloo opened";
    case "Deposited": return `${money(e.amount, e.coin)} came in`;
    case "Bought": return `${e.block ? "You confirmed a thawed buy:" : `${bot(e.agent)} bought`} ${money(e.received, e.coin)} for ${money(e.spent, quote)}`;
    case "Sold": return `${bot(e.agent)} sold ${money(e.sold, e.coin)} for ${money(e.received, quote)}${e.at_a_loss ? ", at a loss" : ""}`;
    case "Frozen": return `${e.agent ? "Your bot's" : "Your"} buy went on ice: ${money(e.amount, quote)} into ${coins.get(normalizeStructTag(e.coin))?.symbol ?? "a coin"}`;
    case "Hurried": return "You won the game, the wait was halved";
    case "LofiAdded": return `Lofi added ${duration(Number(e.added_ms))}`;
    case "Cancelled": return `Cancelled on ice, ${money(e.amount, quote)} is free again`;
    case "ExitRequested": return `${money(e.amount, e.coin)} on the way out${byBackup}`;
    case "ExitClaimed": return `Money taken out${byBackup}`;
    case "ExitCancelled": return "An exit was called off, the money is back";
    case "RulesChanged": return "Rules changed";
    case "RulesQueued": return "Looser rules asked for, waiting out the delay";
    case "BackupChanged": return e.backup ? `Backup address is now ${short(e.backup)}` : "Backup address removed";
    case "BackupQueued": return `New backup address asked for: ${short(e.backup)}`;
    case "PoolAdded": return "A pool of your own was added";
    case "PoolRemoved": return "A pool of your own was removed";
    case "AgentHired": return `A bot was let in, with ${money(e.budget, quote)} to spend`;
    case "AgentRevoked": return "A bot was sent away";
  }
}

export interface Score { right: number; wrong: number; neither: number; waiting: number }

export function score(verdicts: Verdict[]): Score {
  const out = { right: 0, wrong: 0, neither: 0, waiting: 0 };
  for (const v of verdicts) out[v.lofiWas ?? "waiting"]++;
  return out;
}

/** What the ice did to one buy, said plainly in both directions. */
export function judged(v: Verdict, symbol: string): string {
  if (v.change === null) return "Still on ice";
  const size = `${Math.abs(v.change).toFixed(1)}%`, when = v.outcome === "cancelled" ? "since the freeze" : "while it waited";
  if (v.lofiWas === "neither") return `${symbol} barely moved ${when}`;
  return `${symbol} went ${v.lofiWas === "wrong" ? "up" : "down"} ${size} ${when}. Lofi was ${v.lofiWas}`;
}
