"use client";
import type { IglooState } from "notyeti";
import { act, useOwner, usePast } from "../lib/hooks.ts";
import { explorer } from "../lib/deployment.ts";
import { judged, score, tell } from "../lib/story.ts";
import { amount } from "../lib/words.ts";
import { Problem } from "./ui.tsx";

const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function Past({ igloo }: { igloo: IglooState }) {
  const { data: past, error } = usePast(igloo), owner = useOwner()!;
  if (error) return <Problem error={error} />;
  if (!past) return <p className="fine">Reading your history from Sui.</p>;
  const s = score(past.verdicts), judgedCount = s.right + s.wrong + s.neither;
  return (
    <>
      <section className="card score" aria-label="Was Lofi right?">
        <h2>Was Lofi right?</h2>
        {judgedCount ? (
          <>
            <dl>
              <div><dt>Right</dt><dd>{s.right}</dd></div>
              <div><dt>Wrong</dt><dd>{s.wrong}</dd></div>
              <div><dt>No difference</dt><dd>{s.neither}</dd></div>
            </dl>
            <p className="fine">He&apos;s wrong when the coin went up while your buy sat on ice, or after you cancelled. We count that too. He doesn&apos;t predict prices, he stops you from trading angry.</p>
          </>
        ) : <p>Nothing to judge yet. After a frozen buy ends, you&apos;ll see here what waiting cost you or saved you.</p>}
        <ul className="verdicts">
          {past.verdicts.map((v) => {
            const { base, quote } = act.market(v.coinType);
            return (
              <li key={v.block} className={v.lofiWas ?? "waiting"}>
                <b>{amount(v.amount, quote.decimals)} {quote.symbol} into {base.symbol}</b>
                <span>{judged(v, base.symbol)}</span>
                <a href={explorer("tx", v.digest)} target="_blank" rel="noreferrer">{day.format(v.frozenAt)}</a>
              </li>
            );
          })}
        </ul>
      </section>
      <section className="card ledger" aria-label="Everything">
        <h2>Everything</h2>
        <ol>
          {past.entries.map((e, i) => {
            const line = tell(e, act.d, owner);
            return line && <li key={`${e.digest}-${i}`}><span>{line}</span><a href={explorer("tx", e.digest)} target="_blank" rel="noreferrer">{day.format(e.at)}</a></li>;
          })}
        </ol>
        {!past.entries.length && <p>Nothing here yet. Sui's history service runs a few seconds behind.</p>}
        {!past.complete && <p className="fine">There&apos;s more than we could read. The full list is on <a href={explorer("object", igloo.id)} target="_blank" rel="noreferrer">the explorer</a>.</p>}
      </section>
    </>
  );
}
