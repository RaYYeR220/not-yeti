import type { Metadata } from "next";
import Link from "next/link";
import { DEFAULT_RULES, RULE_BOUNDS, type Rules } from "notyeti";
import { Fragment } from "react";
import waiting from "../../../results/wait-cost.json" with { type: "json" };
import levels from "../../../data/levels.json" with { type: "json" };
import { Mark } from "../../components/Mark.tsx";
import { deployments, explorer, HOME, type Network } from "../../lib/deployment.ts";
import { REPO } from "../../lib/links.ts";
import { duration } from "../../lib/words.ts";
import "./docs.css";

export const metadata: Metadata = { title: "Docs · Not Yeti", description: "The rules, the ice, the game, the keys, and how to connect a bot or build on the contract." };

const [pump] = waiting;
const time = (ms: number) => (ms ? duration(ms) : "off");
const RULES: [keyof Rules, string, (v: number) => string][] = [
  ["rebuyWindowMs", "Buying a coin back after selling it at a loss is hot for", time],
  ["calmBuys", "Calm buys within an hour", String],
  ["oversizePct", "Too big, against your average buy", (v) => `over ${v / 100}x`],
  ["freezeMs", "Time on ice", time],
  ["aiMaxMs", "Lofi may add up to", time],
  ["exitDelayMs", "Taking money out takes", (v) => (v ? duration(v) : "no time")],
];

const PARTS = [
  ["start", "Try it"], ["rules", "The rules"], ["ice", "On ice"], ["game", "Proof of Chill"], ["lofi", "Lofi"],
  ["money", "Your money"], ["bots", "Bots"], ["sdk", "Build on it"], ["limits", "Honest limits"], ["addresses", "On Sui"],
] as const;

const MCP = `{
  "mcpServers": {
    "not-yeti": {
      "command": "node",
      "args": ["mcp/src/main.ts"],
      "env": {
        "NOTYETI_KEY": "suiprivkey… (the bot's own key)",
        "NOTYETI_OWNER": "0x… (your address)",
        "NOTYETI_NETWORK": "testnet",
        "NOTYETI_SITE": "https://not-yeti.vercel.app"
      }
    }
  }
}`;

const SDK = `import { Transaction } from "@mysten/sui/transactions";
import { Actions, Reads, parseAmount } from "notyeti";

const act = new Actions(deployment), reads = new Reads(client, act);
const market = deployment.markets[0];
const igloo = act.iglooId(me, market.quote.type);
const amount = parseAmount("150", market.quote.decimals);

// The price, and the rules this buy would break
const quote = await reads.quote({ market, side: "buy", amount, igloo });

const tx = new Transaction();
if (quote.reasons.length) act.freeze(tx, { igloo, market, amount });
else act.buy(tx, { igloo, market, amount, minOut: quote.amountOut * 99n / 100n });`;

export default function Docs() {
  const addresses = (["mainnet", "testnet"] as Network[]).flatMap((network) => {
    const d = deployments[network];
    return d ? [[network, Object.entries({
      "Core package": d.core, "Cetus adapter": d.adapter, Registry: d.registry, Boards: d.levelBook,
      "Cetus pool": d.markets[0]!.pool, "Diary package": d.diary?.package, "Practice money": d.tap?.package,
    }).filter((row): row is [string, string] => !!row[1])] as const] : [];
  });
  return (
    <>
      <header className="bar"><Link href="/" className="brand"><Mark />Not Yeti</Link><nav aria-label="Main"><Link href="/play">Play</Link><a href={REPO}>GitHub</a></nav><Link href="/app" className="button">Open the app</Link></header>
      <main className="docs">
        <nav aria-label="On this page">{PARTS.map(([id, name]) => <a key={id} href={`#${id}`}>{name}</a>)}</nav>
        <article>
          <h1>How Not Yeti works</h1>
          <p className="lead">You keep your trading money in an igloo, an object on Sui that answers to you. It knows the rules you set for yourself. A buy that breaks one can't go through. It can only be frozen.</p>

          <h2 id="start">Try it</h2>
          <p>You need a browser and a fingerprint, a face or a PIN. You start on Sui testnet, with practice money that's worth nothing, and we pay the gas.</p>
          <ol>
            <li><Link href="/app">Open the app</Link> and create a passkey.</li>
            <li>Open your igloo with 1,000 PLAY.</li>
            <li>Buy twice. Then try a third time. That's hot.</li>
            <li>Press “Try to force it through”. The transaction goes to Sui and the contract refuses it. You get the link.</li>
            <li>Freeze it, and play for half the wait.</li>
          </ol>
          {deployments.mainnet && <p>When you're done practising, <a href={HOME.mainnet}>the same app trades real LOFI</a> on Sui mainnet, through the LOFI/SUI pool on Cetus. Your passkey works there too. Send SUI to your address and put it in the igloo. The contract is new and unaudited, so start small. Once an igloo holds 100 SUI, it takes no more deposits.</p>}

          <h2 id="rules">The rules</h2>
          <p>Three things make a buy hot: buying a coin back soon after selling it at a loss, buying too often, and buying much bigger than you usually do. The contract compares you with yourself. It needs three buys before it knows your usual size, and it remembers the last ten.</p>
          <table>
            <thead><tr><th>Rule</th><th>Usual</th><th>You can pick</th></tr></thead>
            <tbody>{RULES.map(([key, name, show]) => (
              <tr key={key}><td>{name}</td><td>{show(DEFAULT_RULES[key])}</td><td>{show(RULE_BOUNDS[key][0])} to {show(RULE_BOUNDS[key][1])}</td></tr>
            ))}</tbody>
          </table>
          <p>Making a rule stricter works at once. Making it looser waits as long as taking money out does, and lapses if you don't confirm it within a day. Selling is never frozen, whatever the rules say.</p>

          <h2 id="ice">On ice</h2>
          <p>A frozen buy has not happened. Its money is set aside inside your igloo. Cancel whenever you like and it's free again.</p>
          <p>After the thaw you have an hour to confirm, at the price of that moment. If you do nothing, nothing is bought. If you sell that coin at a loss in the meantime, the block is spoiled: cancel it and freeze a new one. An igloo holds eight blocks at most.</p>

          <h2 id="game">Proof of Chill</h2>
          <p>Lofi slides until a block or the edge stops him. Passing over the pink square doesn't count, he has to stop on it. Sui draws three boards out of {levels.length} with its own randomness. Your moves go on-chain, where the contract replays each of them. A win halves the time that's left, once per block.</p>
          <p>A game takes a minute at least, so a script can't rush it. A script can still solve it: the game proves time and a solved puzzle, not a mood.</p>
          <p>The contract also refuses to store a board without a working solution, so every board can be won.</p>

          <h2 id="lofi">Lofi</h2>
          <p>He's an AI, and you can talk to him while a buy is frozen. He reads the facts from the chain and decides whether you're following a plan or chasing. If you're chasing he adds 5 or 10 minutes, never more than your own limit.</p>
          <p>His key can do that one thing. Adding time is the only function in the contract that accepts it. He can't shorten a wait, release a trade or move a coin. Your messages go to the AI provider to be answered, so leave out anything private.</p>

          <h2 id="money">Your money</h2>
          <ul>
            <li>Every igloo is a separate object. Only its owner can trade from it, and no admin function reaches the coins inside.</li>
            <li>Taking money out takes as long as you chose. You can call it off on the way.</li>
            <li>You can name a backup address. If you lose your passkey, it can take the money out after the same delay, on a page of its own. You can stop it on the way.</li>
            <li>Leaving never depends on us. The exit functions don't look at our registry, so nothing we switch off can block them.</li>
            {deployments.mainnet && <li>On mainnet, 0.1 SUI stays at your own address. If our gas purse is ever empty, you pay for yourself and leave anyway.</li>}
            <li>Diary pages are encrypted in your browser with Seal and stored on Walrus. Only the igloo's owner can open them.{deployments.mainnet && " The diary runs on testnet only."}</li>
          </ul>

          <h2 id="bots">Bots</h2>
          <p>In the app, under Igloo, give a bot's address a budget. It can buy under your rules and sell what it bought. It can't withdraw, change a rule, confirm a frozen buy or sell coins that were yours before. Its buys count towards your limits, and so do its losses. You can have eight bots, and take a permission back at any time.</p>
          <p>The MCP server gives an AI agent four tools: look, quote, trade and freeze. Clone the repository, run <code>npm install</code>, and add this to your agent:</p>
          <pre tabIndex={0}><code>{MCP}</code></pre>

          <h2 id="sdk">Build on it</h2>
          <p>The TypeScript package builds the transactions and reads the state. It works the same in a browser, on a server or in a bot. The addresses are in <code>deployments/</code>.</p>
          <pre tabIndex={0}><code>{SDK}</code></pre>
          <p>The core contract knows nothing about Cetus. A DEX plugs in through a small adapter package that receives an order, never the trader's permission: the coin, the pool, the amount and the lowest acceptable price are already fixed, and the core checks the result. <a href={`${REPO}/tree/main/move`}>Read the Move code</a>.</p>

          <h2 id="limits">Honest limits</h2>
          <ul>
            <li>Waiting isn't free. On a pump day the price can run away, and on 7–8 December 2024 an hour's wait would have cost LOFI buyers {pump!.meanCostPercent}% on average. We don't promise that waiting pays.</li>
            <li>We looked for proof that hot buys do worse and didn't find it in those two days of trades. Not Yeti holds you to your own rules. It doesn't predict prices.</li>
            <li>It only covers the money in the igloo. You can always trade from another wallet.</li>
            <li>The exit delay is for you, not for a thief. Somebody with your key could trade the money away.</li>
            <li>If Cetus itself stops, sells stop too. Your coins can still leave.</li>
            <li>The deposit limit is a beta safety net. It doesn't count money on ice or on its way out.</li>
            <li>The contracts are tested, also against deliberately broken copies of themselves. They haven't been audited.</li>
          </ul>

          <h2 id="addresses">On Sui</h2>
          {addresses.map(([network, rows]) => (
            <Fragment key={network}>
              <h3>{network === "mainnet" ? "Mainnet, real money" : "Testnet, practice money"}</h3>
              <table className="addresses"><tbody>{rows.map(([name, id]) => (
                <tr key={id}><td>{name}</td><td><a href={explorer(network, "object", id)} target="_blank" rel="noreferrer">{id}</a></td></tr>
              ))}</tbody></table>
            </Fragment>
          ))}
        </article>
      </main>
    </>
  );
}
