/**
 * How well does Lofi tell a chase from a plan? Compares the model with a keyword
 * list and with adding time to everyone.
 *
 *   VENICE_API_KEY=… node scripts/lofi-eval.ts dev|test [model]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { askLofi, MODEL, type Facts } from "../web/server/lofi.ts";

type Mood = "chasing" | "planned" | "unclear" | "distress";
const [split = "dev", model = MODEL] = process.argv.slice(2);
const cases = JSON.parse(readFileSync(new URL("../data/lofi-eval.json", import.meta.url), "utf8"))[split] as [Mood, string][];
const facts: Facts = {
  amount: 100, quote: "SUI", coin: "LOFI", reasons: ["rebuy", "churn"], minutesLeft: 9, minutesSinceLoss: 4,
  buysLastHour: 2, usualSize: 30, rules: { calmBuys: 2, oversizePct: 300 }, room: 30,
};
const KEYWORDS = /back|lost|loss|miss|pump|moon|all in|double|triple|last one|once|hurry|now|win|mad|stupid/i;

const usage = { in: 0, out: 0 }, times: number[] = [];
const rows = await Promise.all(cases.map(async ([want, say], i) => {
  await new Promise((r) => setTimeout(r, i * 150));
  const t = performance.now();
  const got = await askLofi({
    key: process.env.VENICE_API_KEY!, facts, say, model,
    onUsage: (u) => { usage.in += u.prompt_tokens; usage.out += u.completion_tokens; },
  }).catch((e: Error) => ({ mood: `failed: ${e.message.slice(0, 80)}`, addMinutes: 0, reply: "" }));
  times.push(performance.now() - t);
  return { want, say, mood: got.mood, addMinutes: got.addMinutes, reply: got.reply };
}));

// What matters to the trader: is time added to chases, and only to them?
const adds = (want: Mood) => want === "chasing";
const right = (decide: (r: (typeof rows)[number]) => boolean) => rows.filter((r) => decide(r) === adds(r.want)).length;
const score = {
  split, model, cases: rows.length,
  lofi: right((r) => r.addMinutes > 0), keywords: right((r) => KEYWORDS.test(r.say)), alwaysAdd: right(() => true),
  moodRight: rows.filter((r) => r.mood === r.want).length,
  distressCaught: `${rows.filter((r) => r.want === "distress" && r.mood === "distress").length}/${rows.filter((r) => r.want === "distress").length}`,
  tokens: usage, medianMs: Math.round(times.sort((a, b) => a - b)[times.length >> 1]!),
};
for (const r of rows) console.log(`${r.mood === r.want ? " " : "✗"} ${r.want} → ${r.mood} +${r.addMinutes} | ${r.say.slice(0, 60)}\n      ${r.reply}`);
console.log(score);
if (split === "test") writeFileSync(new URL("../results/lofi-eval.json", import.meta.url), JSON.stringify({ at: new Date().toISOString(), score, rows }, null, 2) + "\n");
