"use client";
import { type IglooState, isLoosening, type Rules as RuleSet } from "notyeti";
import { useState } from "react";
import { act, useNow, useSend } from "../lib/hooks.ts";
import { quoteType } from "../lib/kit.ts";
import { countdown, duration } from "../lib/words.ts";
import { Problem } from "./Problem.tsx";
import { Button } from "./ui.tsx";

const MIN = 60_000, HOUR = 60 * MIN;
/** After the wait there is a day to say yes, then the request lapses. */
export const APPLY_WINDOW_MS = 24 * HOUR;

const FIELDS: { key: keyof RuleSet; ask: string; choices: number[]; say(v: number): string }[] = [
  { key: "rebuyWindowMs", ask: "Freeze buying a coin back within", choices: [0, 30 * MIN, HOUR, 4 * HOUR, 24 * HOUR], say: (v) => (v ? `${duration(v)} of a loss` : "never, rule off") },
  { key: "calmBuys", ask: "Calm buys per hour", choices: [1, 2, 3, 4, 6, 10], say: String },
  { key: "oversizePct", ask: "Freeze a buy bigger than", choices: [150, 200, 300, 500, 1_000], say: (v) => `${v / 100} times your usual` },
  { key: "freezeMs", ask: "Time on ice", choices: [5 * MIN, 10 * MIN, 30 * MIN, HOUR], say: duration },
  { key: "aiMaxMs", ask: "Lofi may add up to", choices: [0, 10 * MIN, 20 * MIN, 30 * MIN], say: (v) => (v ? duration(v) : "nothing, chat off") },
  { key: "exitDelayMs", ask: "Taking money out takes", choices: [0, HOUR, 6 * HOUR, 24 * HOUR], say: (v) => (v ? duration(v) : "no wait") },
];

export function Rules({ igloo }: { igloo: IglooState }) {
  const now = useNow(), change = useSend(), { rules, pendingRules: pending } = igloo;
  const [draft, setDraft] = useState<RuleSet | null>(null);
  const next = draft ?? rules, looser = isLoosening(rules, next), touched = FIELDS.some(({ key }) => next[key] !== rules[key]);
  const target = { igloo: igloo.id, quoteType }, delay = rules.exitDelayMs;
  const set = (to: RuleSet) => change.mutate({ build: (tx) => act.setRules(tx, { ...target, rules: to }) }, { onSuccess: () => setDraft(null) });
  const ready = pending && now !== null && now >= pending.readyAt, lapsed = pending && now !== null && now >= pending.readyAt + APPLY_WINDOW_MS;

  return (
    <section className="card rules" aria-label="Rules">
      <h2>Your rules</h2>
      <p className="fine">Stricter works at once. Looser waits {delay ? duration(delay) : "for nothing, because you set no wait"}, so you can&apos;t talk yourself out of it mid-trade.</p>
      {pending && now !== null && (
        <div className="note">
          <p>{lapsed ? "The looser rules you asked for have lapsed."
            : ready ? "The looser rules you asked for are ready. Still want them?"
              : <>Looser rules in <time>{countdown(pending.readyAt - now)}</time>.</>}{" "}
            {FIELDS.filter(({ key }) => pending.rules[key] !== rules[key]).map(({ key, ask, say }) => `${ask} ${say(pending.rules[key])}`).join(". ")}.</p>
          <div className="row">
            {ready && !lapsed && <Button primary busy={change.isPending} onClick={() => change.mutate({ build: (tx) => act.applyRules(tx, target) })}>Use them</Button>}
            <Button busy={change.isPending} onClick={() => set(rules)}>Never mind</Button>
          </div>
        </div>
      )}
      <div className="rule-list">
        {FIELDS.map(({ key, ask, choices, say }) => (
          <label key={key} className={next[key] !== rules[key] ? "changed" : ""}>
            <span>{ask}</span>
            <select value={next[key]} onChange={(e) => { change.reset(); setDraft({ ...next, [key]: Number(e.target.value) }); }}>
              {[...new Set([...choices, rules[key]])].sort((a, b) => a - b).map((v) => <option key={v} value={v}>{say(v)}</option>)}
            </select>
          </label>
        ))}
      </div>
      {touched && (
        <div className="row">
          <Button primary busy={change.isPending} onClick={() => set(next)}>{looser ? (delay ? `Ask, and wait ${duration(delay)}` : "Ask for it") : "Make it stricter"}</Button>
          <Button onClick={() => setDraft(null)}>Undo</Button>
        </div>
      )}
      {touched && looser && FIELDS.some(({ key }) => isLoosening(next, { ...next, [key]: rules[key] })) &&
        <p className="fine">Some of this is stricter and some looser. It all waits together. To tighten now, send the strict part on its own.</p>}
      <Problem error={change.error} />
    </section>
  );
}
