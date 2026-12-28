"use client";
import { normalizeStructTag, SUI_TYPE_ARG } from "@mysten/sui/utils";
import { type CoinInfo, formatAmount, parseAmount } from "notyeti";
import { useState } from "react";
import { amount } from "../lib/words.ts";

const SUI = normalizeStructTag(SUI_TYPE_ARG);
/** Stays outside the igloo to pay for gas, in case our purse is empty when somebody wants to leave. */
const FOR_GAS = 100_000_000n;
/** Enough for one last plain transfer, when somebody moves out for good. */
export const FOR_TRANSFER = 10_000_000n;

/** What a trader can use out of `held` coins at their own address, if some SUI has to stay. */
export const spare = (coin: CoinInfo, held: bigint, stays = FOR_GAS): bigint =>
  normalizeStructTag(coin.type) !== SUI ? held : held > stays ? held - stays : 0n;

/** A number of coins, as it's being typed. */
export function useAmount(coin: CoinInfo) {
  const [text, setText] = useState("");
  let size = 0n, typo: string | null = null;
  if (text.trim()) try { size = parseAmount(text, coin.decimals); } catch (e) { typo = (e as Error).message; }
  return { text, setText, size, typo };
}

export function AmountField({ label, coin, most, value, onEdit, autoFocus }: {
  label: string; coin: CoinInfo; most: bigint; value: ReturnType<typeof useAmount>; onEdit(): void; autoFocus?: boolean;
}) {
  const change = (text: string) => { value.setText(text); onEdit(); };
  return (
    <>
      <label className="field">
        <span>{label}</span>
        <input inputMode="decimal" autoComplete="off" autoFocus={autoFocus} placeholder="0" value={value.text} aria-invalid={!!value.typo} onChange={(e) => change(e.target.value.replace(",", "."))} />
        <b>{coin.symbol}</b>
        <button type="button" className="quiet" onClick={() => change(formatAmount(most, coin.decimals, coin.decimals))}>All {amount(most, coin.decimals)}</button>
      </label>
      {value.typo && <p className="problem">{value.typo}.</p>}
    </>
  );
}
