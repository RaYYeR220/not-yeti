/**
 * Downloads the LOFI trades that `replay.ts` runs on: everything that touched
 * the Cetus LOFI/SUI pool on mainnet between two checkpoints, from Sui's
 * public GraphQL. Takes about half a minute.
 *
 *   node scripts/trades.ts trades.json
 */
import { writeFileSync } from "node:fs";

const POOL = "0xd6918afa64d432b84b48088d165b0dda0b7459463a7d66365f7ff890cae22d2d";
const FROM = 95_000_000, TO = 95_500_000; // 27 Dec 2024 12:38 to 28 Dec 2024 22:06 UTC
const PARTS = 48, AT_ONCE = 6;
const QUERY = `query($pool: SuiAddress!, $after: UInt53, $before: UInt53, $cursor: String) {
  transactions(first: 50, after: $cursor, filter: { affectedObject: $pool, afterCheckpoint: $after, beforeCheckpoint: $before }) {
    pageInfo { hasNextPage endCursor }
    nodes { digest sender { address } effects { timestamp status balanceChanges { nodes { owner { address } amount coinType { repr } } } } }
  }
}`;

interface Node {
  digest: string; sender: { address: string } | null;
  effects: { timestamp: string; status: string; balanceChanges: { nodes: { owner: { address: string } | null; amount: string; coinType: { repr: string } }[] } };
}
interface Page { pageInfo: { hasNextPage: boolean; endCursor: string }; nodes: Node[] }
type Row = [time: string, sender: string, digest: string, net: Record<string, number>];

async function page(variables: object): Promise<Page> {
  let problem: unknown;
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const answer = await fetch("https://graphql.mainnet.sui.io/graphql", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ query: QUERY, variables }), signal: AbortSignal.timeout(30_000),
      });
      const { data, errors } = await answer.json() as { data?: { transactions: Page }; errors?: unknown };
      if (data) return data.transactions;
      problem = errors;
    } catch (e) { problem = e; }
    await new Promise((done) => setTimeout(done, 1_500 * attempt));
  }
  throw new Error("The node didn't answer", { cause: problem });
}

const [outFile] = process.argv.slice(2);
if (!outFile) throw new Error("Usage: trades.ts trades.json");
const rows = new Map<string, Row>(), step = Math.floor((TO - FROM) / PARTS);
const parts = Array.from({ length: PARTS }, (_, i) => FROM + i * step);
await Promise.all(Array.from({ length: AT_ONCE }, async () => {
  for (let after = parts.shift(); after !== undefined; after = parts.shift()) {
    let cursor: string | null = null, more = true;
    while (more) {
      const { nodes, pageInfo }: Page = await page({ pool: POOL, after, before: after + step + 1, cursor });
      for (const { digest, sender, effects } of nodes) {
        if (effects.status !== "SUCCESS" || !sender) continue;
        const net: Record<string, number> = {};
        for (const { owner, amount, coinType } of effects.balanceChanges.nodes) {
          if (owner?.address === sender.address) net[coinType.repr] = (net[coinType.repr] ?? 0) + Number(amount);
        }
        rows.set(digest, [effects.timestamp, sender.address, digest, net]);
      }
      ({ hasNextPage: more, endCursor: cursor } = pageInfo);
    }
  }
}));
const sorted = [...rows.values()].sort((a, b) => (a[0] + a[1] + a[2] < b[0] + b[1] + b[2] ? -1 : 1));
writeFileSync(outFile, JSON.stringify(sorted));
console.log(`${sorted.length} transactions, ${sorted[0]![0]} to ${sorted.at(-1)![0]}`);
