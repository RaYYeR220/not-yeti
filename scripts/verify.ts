/**
 * Checks our claims against Sui itself. Needs no keys and trusts nothing in
 * this repo except the ids: asks a public node what became of every transaction
 * in results/, and whether anybody can still change the packages.
 *
 *   npm run verify
 */
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
interface Story { network: string; steps: { step: string; ok: string; digest: string }[] }
const upgradeCap = (name: string, network: string) =>
  read(`move/${name}/Published.toml`).split(`[published.${network}]`)[1]!.match(/upgrade-capability = "(0x[0-9a-f]+)"/)![1]!;

async function ask<T>(network: string, query: string): Promise<T> {
  const response = await fetch(`https://graphql.${network}.sui.io/graphql`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ query }),
  });
  const { data, errors } = await response.json() as { data: T; errors?: { message: string }[] };
  if (errors) throw new Error(errors[0]!.message);
  return data;
}

let wrong = 0, checked = 0;
const say = (good: boolean, text: string) => { console.log(`${good ? "✓" : "✗"} ${text}`); if (!good) wrong++; };

type Tx = { effects: { status: string; executionError: { message: string } | null } } | null;
type Last = { transactions: { nodes: { digest: string; effects: { objectChanges: { nodes: { address: string; idDeleted: boolean }[] } } }[] } };
for (const [network, final] of [["testnet", ["notyeti", "notyeti_diary"]], ["mainnet", ["notyeti"]]] as const) {
  if (!JSON.parse(read(`deployments/${network}.json`))) continue;
  const { steps }: Story = JSON.parse(read(`results/e2e-${network}.json`));
  console.log(`\nSui ${network}`);
  for (let i = 0; i < steps.length; i += 10) {
    const some = steps.slice(i, i + 10);
    const found = await ask<Record<string, Tx>>(network, `{${some.map((s, n) => `t${n}: transaction(digest: "${s.digest}") { effects { status executionError { message } } }`).join(" ")}}`);
    some.forEach((s, n) => {
      const reason = s.ok.match(/^refused with "(.*)"$/)?.[1], tx = found[`t${n}`]?.effects;
      say(reason ? tx?.status === "FAILURE" && !!tx.executionError?.message.includes(reason) : tx?.status === "SUCCESS", `${s.step}: ${s.ok}`);
    });
  }
  checked += steps.length;
  // Destroying the upgrade permission is the only way to make a package final.
  for (const name of final) {
    const cap = upgradeCap(name, network);
    const { transactions } = await ask<Last>(network, `{transactions(last: 1, filter: {affectedObject: "${cap}"}) {nodes {digest effects {objectChanges {nodes {address idDeleted}}}}}}`);
    const last = transactions.nodes[0];
    say(!!last?.effects.objectChanges.nodes.some((c) => c.address === cap && c.idDeleted), `nobody can change ${name} any more (${last?.digest})`);
  }
}
if (wrong) { console.error(`\n${wrong} claims don't hold`); process.exit(1); }
console.log(`\nAll ${checked} transactions did what we say they did`);
