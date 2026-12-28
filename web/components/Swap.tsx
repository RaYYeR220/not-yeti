"use client";
import { type IglooState, parseAmount, formatAmount, type Market } from "notyeti";
import { useState } from "react";
import { act, useNow, useQuote, useSend } from "../lib/hooks.ts";
import { Refusal } from "../lib/send.ts";
import { amount as show, why } from "../lib/words.ts";
import { Problem, Proof } from "./Problem.tsx";
import { Button } from "./ui.tsx";

const SLIPPAGE = [50, 100, 300];

export const withSlippage = (out: bigint, bps: number) => (out * BigInt(10_000 - bps)) / 10_000n;

export function Swap({ igloo, markets }: { igloo: IglooState; markets: Market[] }) {
  const [pool, setPool] = useState(markets[0]!.pool);
  const market = markets.find((m) => m.pool === pool)!;
  const [side, setSide] = useState<"buy" | "sell">("buy"), [text, setText] = useState(""), [bps, setBps] = useState(100);
  const [from, to] = side === "buy" ? [market.quote, market.base] : [market.base, market.quote];
  const held = igloo.funds[act.typeOf(from)] ?? 0n;

  let size = 0n, typo: string | null = null;
  if (text.trim()) try { size = parseAmount(text, from.decimals); } catch (e) { typo = (e as Error).message; }

  const trade = useSend(), force = useSend(), busy = trade.isPending || force.isPending;
  const quote = useQuote({ market, side, amount: size, igloo: igloo.id, hold: busy });
  const { exact, fresh } = quote;
  const reasons = (side === "buy" && exact?.reasons) || [];
  const hot = reasons.length > 0, tooMuch = size > held;
  const now = useNow(15_000) ?? Date.now();

  const minOut = exact ? withSlippage(exact.amountOut, bps) : 0n;
  const [iced, setIced] = useState(false);
  const settle = { onSuccess: () => { setText(""); force.reset(); setIced(hot); } };
  const change = (next: () => void) => { next(); trade.reset(); force.reset(); };
  const refused = force.error instanceof Refusal && force.error.digest ? force.error : null;

  return (
    <section className={`card swap ${hot ? "hot" : ""}`} aria-label="Trade">
      <div className="tabs" role="group" aria-label="Side">
        {(["buy", "sell"] as const).map((s) =>
          <button key={s} type="button" aria-pressed={side === s} onClick={() => change(() => { setSide(s); setText(""); })}>{s === "buy" ? "Buy" : "Sell"}</button>)}
        {markets.length > 1 && (
          <select aria-label="Coin" value={pool} onChange={(e) => change(() => { setPool(e.target.value); setText(""); })}>
            {markets.map((m) => <option key={m.pool} value={m.pool}>{m.base.symbol}</option>)}
          </select>
        )}
      </div>

      <label className="field">
        <span>You pay</span>
        <input
          inputMode="decimal" autoComplete="off" placeholder="0" value={text} aria-invalid={!!typo}
          onChange={(e) => change(() => setText(e.target.value.replace(",", ".")))}
        />
        <b>{from.symbol}</b>
        <button type="button" className="quiet" onClick={() => change(() => setText(formatAmount(held, from.decimals, from.decimals)))}>
          {show(held, from.decimals)} in the igloo
        </button>
      </label>
      <div className="field out">
        <span>You get about</span>
        <output>{size && quote.shown ? show(quote.shown.amountOut, to.decimals) : "0"}</output>
        <b>{to.symbol}</b>
      </div>

      <div className="fine">
        <span>At least {show(minOut, to.decimals)} {to.symbol}</span>
        <span role="group" aria-label="Price tolerance">
          {SLIPPAGE.map((s) => <button key={s} type="button" aria-pressed={bps === s} onClick={() => setBps(s)}>{s / 100}%</button>)}
        </span>
      </div>

      {hot && (
        <ul className="reasons" aria-live="polite">
          {reasons.map((r) => <li key={r}>{why(r, { igloo, market, coinType: act.typeOf(market.base), size, frozenAt: null, now })}</li>)}
        </ul>
      )}

      {hot ? (
        <>
          <Button primary busy={busy} disabled={tooMuch || igloo.ice.length >= 8}
            onClick={() => trade.mutate({ build: (tx) => { act.freeze(tx, { igloo: igloo.id, market, amount: size }); } }, settle)}>
            {trade.isPending ? "Freezing" : "Freeze this buy"}
          </Button>
          <Button className="quiet" busy={busy} disabled={!fresh || tooMuch}
            onClick={() => force.mutate({ anyway: true, build: (tx) => act.buy(tx, { igloo: igloo.id, market, amount: size, minOut }) }, settle)}>
            {force.isPending ? "Asking the contract" : "Try to force it through"}
          </Button>
        </>
      ) : (
        <Button primary busy={busy} disabled={!fresh || tooMuch || fresh.tooBig}
          onClick={() => trade.mutate({ build: (tx) => act[side](tx, { igloo: igloo.id, market, amount: size, minOut }) }, settle)}>
          {trade.isPending ? "Sending" : tooMuch ? `Not enough ${from.symbol}` : `${side === "buy" ? "Buy" : "Sell"} ${market.base.symbol}`}
        </Button>
      )}

      {igloo.ice.length >= 8 && hot && <p className="problem">Eight ice blocks is the most an igloo holds. Cancel one first.</p>}
      {typo && <p className="problem">{typo}.</p>}
      {exact?.tooBig && <p className="problem">The pool can't fill a trade this big.</p>}
      {refused
        ? <p className="refused" role="status">The contract said: “{refused.message}.” Nothing was bought. <Proof digest={refused.digest!}>See it on Sui</Proof></p>
        : <Problem error={force.error ?? trade.error ?? (size ? quote.error : null)} />}
      {trade.data && !busy && !text && <p className="ok" role="status">{iced ? "On ice. Nothing was bought." : "Done."} <Proof digest={trade.data.digest}>See it on Sui</Proof></p>}
      {side === "sell" && <p className="fine">Sells are never frozen.</p>}
    </section>
  );
}
