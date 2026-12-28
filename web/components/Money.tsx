"use client";
import { useCurrentWallet } from "@mysten/dapp-kit-react";
import { coinWithBalance } from "@mysten/sui/transactions";
import { useQuery } from "@tanstack/react-query";
import type { CoinInfo, IglooState, Market } from "notyeti";
import { useState } from "react";
import { act, useNow, useOutside, useOwner, useSend } from "../lib/hooks.ts";
import { passkeys, quoteType, reads } from "../lib/kit.ts";
import { amount, countdown, duration, parseAddress, short } from "../lib/words.ts";
import { AmountField, FOR_TRANSFER, spare, useAmount } from "./Amount.tsx";
import { Problem } from "./Problem.tsx";
import { Button } from "./ui.tsx";

export const coinsOf = (markets: Market[]) => [markets[0]!.quote, ...markets.map((m) => m.base)];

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
  const owner = useOwner()!, wallet = useCurrentWallet(), held = igloo.funds[act.typeOf(coin)] ?? 0n;
  const [open, setOpen] = useState<Way | null>(null);
  const { data: outside = 0n } = useOutside(owner, coin.type), extra = spare(coin, outside), movable = spare(coin, outside, FOR_TRANSFER);
  const { data: sent } = useQuery({ queryKey: ["igloo", owner, "sent", coin.type], queryFn: () => reads.sent(igloo.id, coin.type) });
  const collect = useSend(), toggle = (way: Way) => ({ "aria-expanded": open === way, onClick: () => setOpen(open === way ? null : way) });
  // Other wallets can send coins themselves. A passkey only has us.
  const sendable = !act.d.tap && wallet?.name === passkeys.name && movable > 0n;
  return (
    <li>
      <p><b>{amount(held, coin.decimals)}</b> {coin.symbol}{outside > 0n && <small>{amount(outside, coin.decimals)} at your address</small>}</p>
      <div className="row">
        {extra > 0n && <Button {...toggle("in")}>Put in</Button>}
        {held > 0n && <Button {...toggle("out")}>Take out</Button>}
        {sendable && <Button {...toggle("send")}>Send</Button>}
      </div>
      {open && <Move key={open} way={open} igloo={igloo} coin={coin} most={{ in: extra, out: held, send: movable }[open]} onDone={() => setOpen(null)} />}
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

const WAYS = {
  in: { label: "From your address", button: "Put it in" },
  out: { label: "Out of the igloo", button: "Start the exit" },
  send: { label: "From your address", button: "Send it" },
} as const;
type Way = keyof typeof WAYS;

function Move({ way, igloo, coin, most, onDone }: { way: Way; igloo: IglooState; coin: CoinInfo; most: bigint; onDone(): void }) {
  const value = useAmount(coin), { size } = value, [text, setText] = useState(""), to = parseAddress(text);
  const move = useSend(), delay = igloo.rules.exitDelayMs, target = { igloo: igloo.id, quoteType, coinType: coin.type };
  return (
    <form className="move" onSubmit={(e) => {
      e.preventDefault();
      move.mutate({
        alone: way === "send",
        build: (tx, alone) => {
          if (way === "out") return act.requestExit(tx, { ...target, amount: size });
          const taken = tx.add(coinWithBalance({ type: coin.type, balance: size, useGasCoin: alone }));
          if (way === "in") act.deposit(tx, { ...target, coin: taken });
          else tx.transferObjects([taken], to!);
        },
      }, { onSuccess: onDone });
    }}>
      <AmountField label={WAYS[way].label} coin={coin} most={most} value={value} onEdit={() => move.reset()} autoFocus />
      {way === "send" && <AddressInput text={text} onChange={(t) => { setText(t); move.reset(); }} />}
      {way === "out" && <p className="fine">{delay ? `You asked for a wait of ${duration(delay)}. Then you collect it. You can call it off until then.` : "You set no wait, so you can collect it right away."}</p>}
      <Button primary type="submit" busy={move.isPending} disabled={!size || size > most || (way === "send" && !to)}>
        {move.isPending ? "Sending" : size > most ? `Not that much ${coin.symbol} here` : WAYS[way].button}
      </Button>
      {way === "send" && <p className="fine">Check the address. Nobody can bring it back, and this one costs you a little gas.</p>}
      <Problem error={move.error} />
    </form>
  );
}

/** Tall enough to read the whole address back. */
const AddressInput = ({ text, onChange }: { text: string; onChange(text: string): void }) =>
  <textarea className="to" rows={2} value={text} spellCheck={false} autoComplete="off" aria-label="Send it to" placeholder="To 0x…" aria-invalid={!!text && !parseAddress(text)} onChange={(e) => onChange(e.target.value)} />;

export function Exits({ igloo, coins }: { igloo: IglooState; coins: CoinInfo[] }) {
  const now = useNow();
  if (!igloo.exits.length || now === null) return null;
  return (
    <div className="exits">
      <h3>On the way out</h3>
      {igloo.exits.map((x) => <Leaving key={x.id} exit={x} igloo={igloo} coin={coins.find((c) => act.typeOf(c) === x.coinType)} left={x.readyAt - now} />)}
    </div>
  );
}

function Leaving({ exit: x, igloo, coin, left }: { exit: IglooState["exits"][number]; igloo: IglooState; coin?: CoinInfo; left: number }) {
  const owner = useOwner(), claim = useSend(), stop = useSend(), mine = x.by === owner;
  const [text, setText] = useState<string | null>(null), to = text === null ? owner : parseAddress(text);
  const target = { igloo: igloo.id, quoteType, coinType: x.coinType, exit: x.id };
  return (
    <div className={`exit ${mine ? "" : "stranger"}`}>
      <p>
        <b>{coin ? `${amount(x.amount, coin.decimals)} ${coin.symbol}` : short(x.coinType)}</b>{" "}
        {left > 0 ? <>ready in <time>{countdown(left)}</time></> : "ready"}
        {!mine && (owner === igloo.owner
          ? <> · asked for by the backup address {short(x.by)}. If that wasn&apos;t you, call it off now.</>
          : <> · asked for by the owner.</>)}
      </p>
      {mine && left <= 0 && text !== null && <AddressInput text={text} onChange={setText} />}
      <div className="row">
        {mine && <Button primary busy={claim.isPending} disabled={left > 0 || !to} onClick={() => claim.mutate({ build: (tx) => tx.transferObjects([act.claimExit(tx, target)], to!) })}>{text === null ? "Collect" : "Send it there"}</Button>}
        <Button busy={stop.isPending} onClick={() => stop.mutate({ build: (tx) => act.cancelExit(tx, target) })}>Call it off</Button>
        {mine && left <= 0 && !act.d.tap && <button type="button" className="quiet" onClick={() => setText(text === null ? "" : null)}>{text === null ? "To another address" : "To my own address"}</button>}
      </div>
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
