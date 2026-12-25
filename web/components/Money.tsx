"use client";
import { coinWithBalance } from "@mysten/sui/transactions";
import { useQuery } from "@tanstack/react-query";
import { type CoinInfo, formatAmount, type IglooState, type Market, parseAmount } from "notyeti";
import { useState } from "react";
import { act, useNow, useOwner, useSend } from "../lib/hooks.ts";
import { client, quoteType, reads } from "../lib/kit.ts";
import { amount, countdown, duration, short } from "../lib/words.ts";
import { Button, Problem } from "./ui.tsx";

const coinsOf = (markets: Market[]) => [markets[0]!.quote, ...markets.map((m) => m.base)];

/** What the igloo holds, how to put more in and how to get it out. */
export function Money({ igloo, markets }: { igloo: IglooState; markets: Market[] }) {
  const coins = coinsOf(markets);
  return (
    <section className="card money" aria-label="Money">
      <h2>Money</h2>
      <ul className="holdings">
        {coins.map((c) => <Holding key={c.type} igloo={igloo} coin={c} />)}
      </ul>
      <Exits igloo={igloo} coins={coins} />
      {act.d.tap && <Tap igloo={igloo} />}
    </section>
  );
}

function Holding({ igloo, coin }: { igloo: IglooState; coin: CoinInfo }) {
  const owner = useOwner()!, held = igloo.funds[act.typeOf(coin)] ?? 0n;
  const [open, setOpen] = useState<"in" | "out" | null>(null);
  const { data: outside } = useQuery({
    queryKey: ["igloo", owner, "outside", coin.type],
    queryFn: async () => {
      const [wallet, sent] = await Promise.all([client.core.getBalance({ owner, coinType: coin.type }), reads.sent(igloo.id, coin.type)]);
      return { wallet: BigInt(wallet.balance.balance), sent };
    },
  });
  const collect = useSend(), sent = outside?.sent;
  return (
    <li>
      <p><b>{amount(held, coin.decimals)}</b> {coin.symbol}</p>
      <div className="row">
        {!!outside?.wallet && <Button aria-expanded={open === "in"} onClick={() => setOpen(open === "in" ? null : "in")}>Put in</Button>}
        {held > 0n && <Button aria-expanded={open === "out"} onClick={() => setOpen(open === "out" ? null : "out")}>Take out</Button>}
      </div>
      {open && outside && <Move key={open} way={open} igloo={igloo} coin={coin} most={open === "in" ? outside.wallet : held} onDone={() => setOpen(null)} />}
      {!!sent?.total && (
        <div className="note">
          <p>{amount(sent.total, coin.decimals)} {coin.symbol} was sent straight to the igloo&apos;s address.</p>
          {/* A transaction has room for sixteen steps; the rest can follow in a second one. */}
          <Button busy={collect.isPending} onClick={() => collect.mutate({
            build: (tx) => act.collect(tx, { igloo: igloo.id, quoteType, coinType: coin.type, coins: sent.coins.slice(0, 12), balance: sent.balance }),
          })}>Bring it in</Button>
          <Problem error={collect.error} />
        </div>
      )}
    </li>
  );
}

function Move({ way, igloo, coin, most, onDone }: { way: "in" | "out"; igloo: IglooState; coin: CoinInfo; most: bigint; onDone(): void }) {
  const [text, setText] = useState(""), move = useSend(), delay = igloo.rules.exitDelayMs;
  let size = 0n, typo: string | null = null;
  if (text.trim()) try { size = parseAmount(text, coin.decimals); } catch (e) { typo = (e as Error).message; }
  const target = { igloo: igloo.id, quoteType, coinType: coin.type };
  return (
    <form className="move" onSubmit={(e) => {
      e.preventDefault();
      move.mutate({
        build: (tx) => way === "in"
          ? act.deposit(tx, { ...target, coin: tx.add(coinWithBalance({ type: coin.type, balance: size, useGasCoin: false })) })
          : act.requestExit(tx, { ...target, amount: size }),
      }, { onSuccess: onDone });
    }}>
      <label className="field">
        <span>{way === "in" ? "From your wallet" : "Out of the igloo"}</span>
        <input inputMode="decimal" autoComplete="off" autoFocus placeholder="0" value={text} aria-invalid={!!typo} onChange={(e) => { setText(e.target.value.replace(",", ".")); move.reset(); }} />
        <b>{coin.symbol}</b>
        <button type="button" className="quiet" onClick={() => setText(formatAmount(most, coin.decimals, coin.decimals))}>All {amount(most, coin.decimals)}</button>
      </label>
      {way === "out" && <p className="fine">{delay ? `You asked for a wait of ${duration(delay)}. Then you collect it. You can call it off until then.` : "You set no wait, so you can collect it right away."}</p>}
      <Button primary type="submit" busy={move.isPending} disabled={!size || size > most}>
        {move.isPending ? "Sending" : size > most ? `Not that much ${coin.symbol} here` : way === "in" ? "Put it in" : "Start the exit"}
      </Button>
      {typo && <p className="problem">{typo}.</p>}
      <Problem error={move.error} />
    </form>
  );
}

function Exits({ igloo, coins }: { igloo: IglooState; coins: CoinInfo[] }) {
  const now = useNow(), owner = useOwner()!, claim = useSend(), stop = useSend();
  if (!igloo.exits.length || now === null) return null;
  return (
    <div className="exits">
      <h3>On the way out</h3>
      {igloo.exits.map((x) => {
        const coin = coins.find((c) => act.typeOf(c) === x.coinType), target = { igloo: igloo.id, quoteType, coinType: x.coinType, exit: x.id };
        const left = x.readyAt - now, mine = x.by === owner;
        return (
          <div key={x.id} className={`exit ${mine ? "" : "stranger"}`}>
            <p>
              <b>{coin ? `${amount(x.amount, coin.decimals)} ${coin.symbol}` : short(x.coinType)}</b>{" "}
              {left > 0 ? <>ready in <time>{countdown(left)}</time></> : "ready"}
              {!mine && <> · asked for by the backup address {short(x.by)}. If that wasn&apos;t you, call it off now.</>}
            </p>
            <div className="row">
              {mine && <Button primary busy={claim.isPending} disabled={left > 0} onClick={() => claim.mutate({ build: (tx) => tx.transferObjects([act.claimExit(tx, target)], owner) })}>Collect</Button>}
              <Button busy={stop.isPending} onClick={() => stop.mutate({ build: (tx) => act.cancelExit(tx, target) })}>Call it off</Button>
            </div>
          </div>
        );
      })}
      <Problem error={claim.error ?? stop.error} />
    </div>
  );
}

function Tap({ igloo }: { igloo: IglooState }) {
  const drip = useSend();
  return (
    <div className="note">
      <p>This is Sui testnet. PLAY is practice money, and there&apos;s more of it.</p>
      <Button busy={drip.isPending} onClick={() => drip.mutate({ build: (tx) => act.deposit(tx, { igloo: igloo.id, quoteType, coinType: quoteType, coin: act.drip(tx) }) })}>1,000 PLAY more</Button>
      <Problem error={drip.error} />
    </div>
  );
}
