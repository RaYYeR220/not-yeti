/** Fails if a number in the texts no longer matches the files in results/. */
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { DEFAULT_RULES as rules } from "../sdk/src/rules.ts";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const { summary: s, events } = JSON.parse(read("results/replay.json"));
const [pump] = JSON.parse(read("results/wait-cost.json"));
const stories = ["testnet", "mainnet"].filter((network) => JSON.parse(read(`deployments/${network}.json`))).map((network) => JSON.parse(read(`results/e2e-${network}.json`)));
const refused = stories.at(-1).steps.find((e: { step: string }) => e.step === "buy straight back");
const { score } = JSON.parse(read("results/lofi-eval-blind.json"));

const hot = new Set(events.filter((e: { why: string[] }) => e.why.length).map((e: { w: number }) => e.w));
const buys = events.filter((e: { side: string }) => e.side === "buy") as { w: number; sui: number }[];
const sum = (list: { sui: number }[]) => list.reduce((n, e) => n + e.sui, 0);
const share = Math.round((sum(buys.filter((b) => hot.has(b.w))) / sum(buys)) * 100);

const expected: Record<string, string[]> = {
  "README.md": [
    `${s.wallets} wallets bought LOFI`, `${s.hotWallets} of them bought too often`, `Those ${s.hotWallets} put in ${share}% of all the money`,
    `${rules.calmBuys} calm buys an hour | ${s.reasons.churn} buys`, `within 1 hour | ${s.reasons.rebuy} buys`,
    `${rules.oversizePct / 100} times your average | ${s.reasons.oversize} buys`,
    `| Lofi | ${score.lofi} |`, `| A list of trigger words | ${score.keywords} |`, `| Adding time to everybody | ${score.alwaysAdd} |`,
    `Right out of ${score.cases}`,
    `an hour's wait would have cost LOFI buyers ${pump.meanCostPercent}% on average`,
  ],
  "CLAIMS.md": [
    `${s.hotWallets} of ${s.wallets} wallets ran hot and put in ${share}% of the money`,
    `An hour's wait would have cost buyers ${pump.meanCostPercent}% on`,
    `on ${score.lofi} of ${score.cases} messages, a keyword list on ${score.keywords}`,
  ],
  "JUDGES.md": [`${stories.reduce((n, { steps }) => n + steps.length, 0)} transactions`, `tx/${refused.digest}`],
};
assert.equal(rules.rebuyWindowMs, 3_600_000);
let checked = 0;
for (const [file, lines] of Object.entries(expected)) {
  const text = read(file);
  for (const line of lines) { assert.ok(text.includes(line), `${file} should say: ${line}`); checked++; }
}
console.log(`${checked} statements match results/`);
