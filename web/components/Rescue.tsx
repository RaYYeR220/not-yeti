"use client";
import type { IglooState, Market } from "notyeti";
import { useState } from "react";
import { act, useIgloo, useOwner, useSend } from "../lib/hooks.ts";
import { network } from "../lib/here.ts";
import { quoteType } from "../lib/kit.ts";
import { amount, duration, parseAddress } from "../lib/words.ts";
import { coinsOf, Exits } from "./Money.tsx";
import { Problem } from "./Problem.tsx";
import { Button } from "./ui.tsx";

/** Somebody lost their key and named this address as their backup. It can take the money out, and that's all. */
export function Rescue({ markets }: { markets: Market[] }) {
  const [text, setText] = useState(() => location.hash.slice(1)), of = parseAddress(text);
  const { data: igloo, error } = useIgloo(of), me = useOwner();
  return (
    <section className="card rescue">
      <h1>Somebody made you their backup</h1>
      <p>If they can&apos;t open their igloo any more, you can take the money out for them. It goes to your address.</p>
      <label className="stack">
        <span>Their address, the one that owns the igloo</span>
        <textarea className="to" rows={2} value={text} spellCheck={false} autoComplete="off" placeholder="0x…" aria-invalid={!!text && !of} onChange={(e) => setText(e.target.value)} />
      </label>
      {!of ? null
        : error && !igloo ? <Problem error={error} />
          : igloo === undefined ? <p className="fine">Looking for their igloo on Sui.</p>
            : igloo === null ? <p className="problem">There&apos;s no igloo for this address on Sui {network}.</p>
              : igloo.backup !== me ? <p className="problem">You&apos;re not the backup of this igloo. Are you signed in with the right address?</p>
                : <Inside igloo={igloo} markets={markets} />}
    </section>
  );
}

function Inside({ igloo, markets }: { igloo: IglooState; markets: Market[] }) {
  const coins = coinsOf(markets), leave = useSend(), target = { igloo: igloo.id, quoteType }, delay = igloo.rules.exitDelayMs;
  const iced = igloo.ice.reduce((sum, b) => sum + b.amount, 0n);
  const inside = coins.map((coin, i) => ({ coin, held: (igloo.funds[act.typeOf(coin)] ?? 0n) + (i ? 0n : iced) })).filter((x) => x.held > 0n);
  return (
    <>
      {inside.length > 0 ? (
        <>
          <p>In this igloo: <b>{inside.map(({ coin, held }) => `${amount(held, coin.decimals)} ${coin.symbol}`).join(" and ")}</b>{iced > 0n && `, some of it frozen. Those buys get cancelled`}.</p>
          <Button primary busy={leave.isPending} onClick={() => leave.mutate({
            build: (tx) => {
              for (const b of igloo.ice) act.cancel(tx, { ...target, block: b.id });
              for (const { coin, held } of inside) act.requestExit(tx, { ...target, coinType: coin.type, amount: held });
            },
          })}>{leave.isPending ? "Asking Sui" : "Take everything out"}</Button>
          <p className="fine">{delay ? `The owner chose a wait of ${duration(delay)}. Then you collect it here. Until then the owner can call it off.` : "The owner set no wait, so you can collect it right away."}</p>
        </>
      ) : !igloo.exits.length && <p>This igloo is empty.</p>}
      <Problem error={leave.error} />
      <Exits igloo={igloo} coins={coins} />
    </>
  );
}
