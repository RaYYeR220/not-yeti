import type { Metadata } from "next";
import Link from "next/link";
import story from "../../results/e2e-mainnet.json" with { type: "json" };
import evals from "../../results/lofi-eval-blind.json" with { type: "json" };
import replay from "../../results/replay.json" with { type: "json" };
import { Arcade } from "../components/Arcade.tsx";
import { Crowd } from "../components/Crowd.tsx";
import { Mark } from "../components/Mark.tsx";
import { Sleeper } from "../components/Sleeper.tsx";
import { Thaw } from "../components/Thaw.tsx";
import { crowd, hotShare, type Replay } from "../lib/crowd.ts";
import { deployments, explorer, HOME } from "../lib/deployment.ts";
import { REPO } from "../lib/links.ts";
import "./home.css";

const trades = replay as Replay, { summary } = trades, people = crowd(trades), { score } = evals;

export const metadata: Metadata = { title: `Not Yeti. ${summary.hotWallets} of these ${summary.wallets} ran hot.` };

const RULES = [
  { count: summary.reasons.churn, title: "Your third buy in an hour", text: "Two calm buys an hour is the usual limit. Pick any number from one to ten." },
  { count: summary.reasons.rebuy, title: "Straight back into a loss", text: "You sold a coin for less than you paid, and you're buying it again within the hour." },
  { count: summary.reasons.oversize, title: "Three times your usual size", text: "Measured against your own last ten buys, never against anybody else's." },
];

const heard = (start: string) => evals.rows.find((r) => r.say.startsWith(start))!;
/** A real buy with real SUI, straight back into a loss, that the contract turned down. */
const REFUSED = story.steps.find((s) => s.step === "buy straight back")!.digest;
const MAIN = deployments.mainnet ?? deployments.testnet;
const TALKS = [heard("its up 30%"), heard("second tranche")];

export default function Home() {
  return (
    <>
      <header className="wide site">
        <Link href="/" className="brand"><Mark />Not Yeti</Link>
        <nav aria-label="Main"><a href="#how">How it works</a><a href="#rules">The rules</a><Link href="/docs">Docs</Link></nav>
        <Link className="button" href="/app">Open the app</Link>
      </header>
      <main>
        <Crowd people={people} from={summary.from} span={trades.events.at(-1)!.t}>
          <h1>{summary.hotWallets} of these {summary.wallets}<br />ran hot.</h1>
          <p className="sub">Those {summary.hotWallets} put in {Math.round(hotShare(trades) * 100)}% of the money. Not Yeti is a swap app on Sui: when you buy hot, Lofi freezes the trade <span className="nb">on-chain</span> for ten minutes. Cancel free, or play to halve the wait.</p>
          <div className="cta"><Link className="button primary" href="/app">Open the app</Link><Link className="button" href="/play">Play a board</Link></div>
          <p className="proof">{deployments.mainnet ? <>Live on Sui. Practice money or <a href={HOME.mainnet}>real LOFI</a>.</> : "Live on Sui testnet, with practice money."}</p>
        </Crowd>

        <section id="how" className="wide split">
          <div>
            <h2>Buy hot, and it goes on ice</h2>
            <p className="lead">Lofi doesn't judge the coin. He watches how you're trading. Break one of your own rules and the contract won't let the buy through, whatever app you send it from. <a href={explorer("mainnet", "tx", REFUSED)} target="_blank" rel="noreferrer">Here's one it refused.</a> Then there are three ways out.</p>
            <dl className="ways">
              <div><dt>Wait</dt><dd>When the ice is gone you're asked again, at the new price. Say nothing and nothing is bought.</dd></div>
              <div><dt>Cancel</dt><dd>Free, at any moment. The money never left your igloo.</dd></div>
              <div><dt>Play</dt><dd>Three ice puzzles in a row. Sui replays every move, and a win halves the wait.</dd></div>
            </dl>
          </div>
          <Thaw label="76 SUI into LOFI" reason="Sold LOFI at a loss 11 minutes earlier." />
        </section>

        <section id="rules" className="wide">
          <h2>Three ways to run hot</h2>
          <p className="lead">Each block is a buy from those two days that broke the rule. {summary.hot} of {summary.buys.toLocaleString("en-US")} buys broke at least one.</p>
          <svg width="0" height="0" aria-hidden="true"><symbol id="cube" viewBox="0 0 17 17"><path d="M1 4.5h12.5v12H1z" fill="rgba(255,143,163,.16)" /><path d="M1 4.5l2.5-3h12.5l-2.5 3z" fill="rgba(255,143,163,.5)" /><path d="M13.5 4.5l2.5-3v12l-2.5 3z" fill="rgba(255,143,163,.3)" /><path d="M1 4.5h12.5v12H1zM1 4.5l2.5-3h12.5l-2.5 3M16 1.5v12l-2.5 3" fill="none" stroke="#ff8fa3" strokeWidth=".9" /></symbol></svg>
          <ol className="heats">
            {RULES.map((r) => (
              <li key={r.title}>
                <div><h3>{r.title}</h3><p>{r.text}</p></div>
                <Cubes count={r.count} />
                <b>{r.count}</b>
              </li>
            ))}
          </ol>
          <p className="after">You set the numbers when you open your igloo, while you're calm. Stricter works at once. Looser has to wait. Selling is never frozen.</p>
        </section>

        <section className="wide split game">
          <div>
            <h2>Proof of Chill</h2>
            <p className="lead">Push Lofi and he slides until something stops him. Stop him on the pink square, three boards in a row. Click the ice and use your arrow keys, or swipe.</p>
            <p className="fine">Here it's free and stays on this page. In the app the chain deals the boards and checks the moves.</p>
          </div>
          <Arcade shy />
        </section>

        <section className="wide split">
          <div>
            <h2>Tell him why you need it</h2>
            <p className="lead">Lofi is an AI, and he listens. He can add minutes, up to the limit you set. The contract gives him no way to release a trade or touch your coins.</p>
            <p className="fine">These are from our test: {score.cases} messages he had never seen. He made the right call on {score.lofi === score.cases ? "all of them" : score.lofi}. A list of keywords got {score.keywords}.</p>
          </div>
          <ol className="heard">
            {TALKS.map((t) => (
              <li key={t.say}><blockquote>{t.say}</blockquote><p>{t.reply}</p><small className={t.addMinutes ? "hot" : ""}>{t.addMinutes ? `${t.addMinutes} minutes added` : "No minutes added"}</small></li>
            ))}
          </ol>
        </section>

        <section className="wide">
          <h2>Your igloo, your keys</h2>
          <dl className="keys">
            <div><dt>It's yours</dt><dd>The igloo is an object on Sui that answers to your address. None of our keys can move your coins. <a href={explorer(MAIN.network, "object", MAIN.core)} target="_blank" rel="noreferrer">Read the contract</a></dd></div>
            <div><dt>A face, not a phrase</dt><dd>Sign in with a passkey. There's no seed phrase to lose, and we pay the gas.</dd></div>
            <div><dt>Leaving takes an hour</dt><dd>Or as long as you chose. It keeps a hot head from emptying the igloo. It won't stop a thief who has your key.</dd></div>
            <div><dt>A diary nobody reads</dt><dd>Write down why you wanted it. Seal encrypts the page in your browser and Walrus stores it.{deployments.mainnet && " On testnet for now."}</dd></div>
            <div><dt>Bots cool off too</dt><dd>Give an AI agent its own key and a budget. It buys under your rules, sells only what it bought, and can't withdraw. <Link href="/docs#bots">Connect one</Link></dd></div>
          </dl>
        </section>

        <section className="wide last">
          <Sleeper />
          <h2>He was frozen for millennia.<br />Your trade can wait ten minutes.</h2>
          <Link className="button primary" href="/app">Open the app</Link>
        </section>
      </main>
      <footer className="wide foot">
        <p>Made by a fan for CLAY Hackathon III. Not run by the Lofi team. Nothing here is advice on what to buy.</p>
        <nav aria-label="More"><a href={REPO} target="_blank" rel="noreferrer">GitHub</a><Link href="/docs">Docs</Link><Link href="/play">Play</Link></nav>
      </footer>
    </>
  );
}

function Cubes({ count }: { count: number }) {
  return (
    <svg className="cubes" viewBox={`0 0 ${20 * 34} ${Math.ceil(count / 34) * 20}`} aria-hidden="true">
      {Array.from({ length: count }, (_, i) => <use key={i} href="#cube" x={(i % 34) * 20} y={Math.floor(i / 34) * 20} width="17" height="17" />)}
    </svg>
  );
}
