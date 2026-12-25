"use client";
import type { IglooState, Market } from "notyeti";
import { act, useNow } from "../lib/hooks.ts";
import { temper } from "../lib/temper.ts";

/** Where you stand with your own rules right now. */
export function Status({ igloo, markets }: { igloo: IglooState; markets: Market[] }) {
  const now = useNow();
  if (now === null) return null;
  const readings = temper(igloo, markets, now, act.typeOf);
  const hot = readings.some((r) => r.hot);
  return (
    <section className={`card status ${hot ? "hot" : ""}`} aria-label="Your rules right now">
      <h2>{hot ? "Running hot" : "Calm"}</h2>
      <dl>
        {readings.map((r) => (
          <div key={r.rule} className={r.hot ? "hot" : ""}>
            <dt>{r.name}</dt>
            <dd>{r.state}</dd>
            {r.hot && <dd className="why">{r.hot}</dd>}
          </div>
        ))}
      </dl>
    </section>
  );
}
