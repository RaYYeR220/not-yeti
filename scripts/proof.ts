/** Writes PROOF.md from results/ and deployments/, so nobody types a link by hand. Usage: node scripts/proof.ts */
import { readFileSync, writeFileSync } from "node:fs";

const json = (path: string) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));
const diary = json("results/diary-testnet.json"), bot = json("results/mcp-testnet.json");
const linkOn = (network: string) => (kind: "tx" | "object", id: string, text = id.slice(0, 10)) => `[${text}](https://suiscan.xyz/${network}/${kind}/${id})`;
const link = linkOn("testnet"), day = (iso: string) => iso.slice(0, 10);

function chapter(network: "mainnet" | "testnet") {
  const d = json(`deployments/${network}.json`), story = json(`results/e2e-${network}.json`), link = linkOn(network);
  const objects: [string, string][] = [
    ["Core `notyeti`", d.core], ["Adapter `notyeti_cetus`", d.adapter], ...(d.diary ? [["Diary `notyeti_diary`", d.diary.package] as [string, string]] : []),
    ["Registry of igloos", d.registry], ["The 60 boards", d.levelBook], ["LofiCap", d.lofiCap], [`Cetus pool ${d.markets[0].base.symbol}/${d.markets[0].quote.symbol}`, d.markets[0].pool],
  ];
  const steps = story.steps.map((s: { step: string; ok: string; digest: string }) =>
    `| ${s.step} | ${s.ok.replace("refused with ", "**refused:** ")} | ${link("tx", s.digest)} |`);
  return `| | |
|---|---|
${objects.map(([name, id]) => `| ${name} | ${link("object", id, `\`${id}\``)} |`).join("\n")}

The whole story, ${day(story.at)}:

| Step | What Sui said | Transaction |
|---|---|---|
${steps.join("\n")}`;
}
const real = json("deployments/mainnet.json") !== null;
const calls = bot.log.map((c: { tool: string; input: Record<string, string>; refused: boolean; answer: string }) => {
  const digest = c.answer.match(/Transaction (\w+)/)?.[1], first = c.answer.split("\n")[0]!.replace(/ Transaction \w+$/, "").replaceAll("|", "\\|");
  return `| ${c.tool} ${Object.values(c.input).join(" ")} | ${c.refused ? "**refused:** " : ""}${first} | ${digest ? link("tx", digest) : ""} |`;
});

writeFileSync(new URL("../PROOF.md", import.meta.url), `# Proof

Everything here happened on Sui. \`npm run verify\` asks public Sui nodes about every step of the ${real ? "two stories" : "story"} below. It needs no keys.

Written by \`scripts/proof.ts\` from the files in [\`results\`](results).

${real ? "Each story" : "The story"} has two traders and a bot. The sponsor paid the gas for every step. A refusal is a transaction the contract aborted, with its reason on the chain.

${real ? `## Sui mainnet: real SUI, real LOFI

${chapter("mainnet")}

` : ""}## Sui testnet: practice money

${chapter("testnet")}

## An AI agent over MCP, on testnet, ${day(bot.at)}

| Call | Answer | Transaction |
|---|---|---|
${calls.join("\n")}

## The diary, on testnet, ${day(diary.at)}

- Encrypted with Seal, stored on Walrus as \`${diary.blobId}\`, noted on Sui in ${link("tx", diary.digest)}.
- The writer read it back.
- A stranger asked the key servers for the writer's key and got: \`${diary.strangerRefusedWith}\`
`);
console.log("PROOF.md written");
