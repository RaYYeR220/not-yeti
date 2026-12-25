import type { SuiGrpcClient } from "@mysten/sui/grpc";
import type { Signer } from "@mysten/sui/cryptography";
import { Transaction } from "@mysten/sui/transactions";
import { type Actions, type IglooState, prepare } from "notyeti";
import type { Facts } from "./lofi.ts";

const MINUTE = 60_000;

/** What Lofi may know about a frozen buy, straight from the igloo. Null if it isn't frozen any more. */
export function factsFrom(igloo: IglooState, blockId: string, act: Actions, now: number): Facts | null {
  const block = igloo.ice.find((b) => b.id === blockId);
  if (!block || block.thawAt <= now) return null;
  const market = act.market(block.coinType);
  const coins = (v: bigint) => Number(((Number(v) / 10 ** market.quote.decimals)).toPrecision(4));
  const lossAt = igloo.positions[block.coinType]?.lastLossAt ?? null;
  const recent = igloo.buys;
  return {
    amount: coins(block.amount), quote: market.quote.symbol, coin: market.base.symbol, reasons: block.reasons,
    minutesLeft: Math.max(1, Math.round((block.thawAt - now) / MINUTE)),
    minutesSinceLoss: lossAt === null ? null : Math.max(1, Math.round((now - lossAt) / MINUTE)),
    buysLastHour: recent.filter((b) => block.frozenAt - b.at < 60 * MINUTE).length,
    usualSize: recent.length ? coins(recent.reduce((s, b) => s + b.size, 0n) / BigInt(recent.length)) : null,
    rules: igloo.rules,
    room: Math.max(0, igloo.rules.aiMaxMs - block.lofiAddedMs) / MINUTE,
  };
}

/** Adds waiting time on-chain, with Lofi's own key. */
export async function addMinutes(o: {
  client: SuiGrpcClient; act: Actions; lofi: Signer; sponsor: Signer; igloo: string; quoteType: string; block: string; minutes: number;
}): Promise<string> {
  const tx = new Transaction();
  o.act.addTime(tx, { igloo: o.igloo, quoteType: o.quoteType, block: o.block, ms: o.minutes * MINUTE });
  const bytes = await prepare(o.client, tx, { sender: o.lofi.toSuiAddress(), sponsor: o.sponsor.toSuiAddress() });
  const signatures = await Promise.all([o.lofi, o.sponsor].map(async (k) => (await k.signTransaction(bytes)).signature));
  const result = await o.client.core.executeTransaction({ transaction: bytes, signatures });
  if (result.$kind === "FailedTransaction") throw new Error(result.FailedTransaction.status.error?.message ?? "Refused");
  return result.Transaction.digest;
}
