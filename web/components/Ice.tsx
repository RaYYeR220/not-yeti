"use client";
import { confirmFrom, type IceBlock, type IglooState, type Session } from "notyeti";
import { useEffect, useMemo, useRef, useState } from "react";
import { act, useBoards, useGames, useNow, useOwner, useQuote, useSend, useTalk } from "../lib/hooks.ts";
import { dropRun, loadRun, saveRun } from "../lib/run.ts";
import { amount, countdown, why } from "../lib/words.ts";
import { Problem, Proof } from "./Problem.tsx";
import { Run } from "./Run.tsx";
import { SlabView } from "./SlabView.tsx";
import { withSlippage } from "./Swap.tsx";
import { Button, Sheet } from "./ui.tsx";

export function Ice({ igloo }: { igloo: IglooState }) {
  const now = useNow();
  if (!igloo.ice.length) return null;
  return (
    <section className="ice" aria-label="On ice">
      <h2 className="sr-only">On ice</h2>
      {now !== null && igloo.ice.map((block) => <Block key={block.id} igloo={igloo} block={block} now={now} />)}
    </section>
  );
}

function Block({ igloo, block, now }: { igloo: IglooState; block: IceBlock; now: number }) {
  const market = act.market(block.coinType), { quote, base } = market;
  const { data: games } = useGames(igloo.owner);
  const game = games?.find((g) => g.block === block.id);
  const [open, setOpen] = useState<"game" | "talk" | null>(null);
  const cancel = useSend(), start = useSend();
  const from = confirmFrom(igloo, block), late = now >= block.confirmBy, spoiled = !late && from === null;
  // Selling the coin at a loss can hold a block back past its thaw. The game and Lofi only reach as far as the thaw.
  const frozen = !late && from !== null && now < from, thawing = frozen && now < block.thawAt;
  const target = { igloo: igloo.id, quoteType: quote.type, block: block.id };

  return (
    <article className={`card block ${frozen ? "frozen" : late || spoiled ? "late" : "thawed"}`}>
      <SlabView
        label={`${amount(block.amount, quote.decimals)} ${quote.symbol} into ${base.symbol}`}
        left={frozen ? (from - now) / (from - block.frozenAt) : 0}
      />
      <div className="block-head">
        <p className="clock">
          {frozen ? <>Frozen <time>{countdown(from - now)}</time></> : late ? "Too late to confirm" : spoiled ? "Can't be confirmed" : <>Thawed. You have <time>{countdown(block.confirmBy - now)}</time></>}
        </p>
        <ul className="reasons">
          {block.reasons.map((r) => <li key={r}>{why(r, { igloo, market, coinType: block.coinType, size: block.amount, frozenAt: block.frozenAt, now })}</li>)}
          {block.lofiAddedMs > 0 && <li>Lofi added {Math.round(block.lofiAddedMs / 60_000)} minutes.</li>}
          {block.chilled && <li>You won the game. The wait was halved.</li>}
          {(spoiled || (frozen && !thawing)) && <li>You sold {base.symbol} at a loss after freezing this.</li>}
        </ul>
      </div>

      {!frozen && !late && !spoiled && <Confirm igloo={igloo} block={block} />}
      {spoiled && <p className="fine">A buy frozen before a loss doesn&apos;t count after it. Cancel it, the money is free again, and freeze a new one if you still want it.</p>}
      {late && <p className="fine">Nothing was bought. Cancel it and the money is free again.</p>}
      <div className="row">
        {thawing && !block.chilled && (
          <Button primary busy={start.isPending} disabled={!games}
            onClick={() => { setOpen("game"); if (!game) start.mutate({ build: (tx) => act.startGame(tx, block.id) }); }}>
            {game ? "Back to the game" : "Play to halve the wait"}
          </Button>
        )}
        {thawing && igloo.rules.aiMaxMs > 0 && <Button onClick={() => setOpen("talk")}>Talk to Lofi</Button>}
        <Button busy={cancel.isPending} onClick={() => cancel.mutate({ build: (tx) => act.cancel(tx, target) })}>
          {cancel.isPending ? "Cancelling" : "Cancel for free"}
        </Button>
      </div>
      <Problem error={cancel.error} />

      {open === "game" && (
        <Sheet title="Proof of Chill" onClose={() => { setOpen(null); start.reset(); }}>
          {game ? <Game game={game} now={now} hurry={thawing ? target : undefined} onDone={() => setOpen(null)} />
            : start.error ? <Problem error={start.error} /> : <p className="fine">Lofi is picking three boards.</p>}
        </Sheet>
      )}
      {open === "talk" && <Sheet title="Lofi" onClose={() => setOpen(null)}><Talk block={block.id} /></Sheet>}
    </article>
  );
}

/** After the thaw nothing happens by itself. The trader has to say yes at today's price. */
function Confirm({ igloo, block }: { igloo: IglooState; block: IceBlock }) {
  const market = act.market(block.coinType), { base } = market;
  const quote = useQuote({ market, side: "buy", amount: block.amount }), confirm = useSend();
  const minOut = quote.fresh ? withSlippage(quote.fresh.amountOut, 100) : 0n;
  return (
    <div className="confirm">
      <p>Right now it buys about <b>{quote.shown ? amount(quote.shown.amountOut, base.decimals) : "…"} {base.symbol}</b>. Do nothing and nothing is bought.</p>
      <Button primary busy={confirm.isPending} disabled={!quote.fresh || quote.fresh.tooBig}
        onClick={() => confirm.mutate({ build: (tx) => act.thaw(tx, { igloo: igloo.id, market, block: block.id, minOut }) })}>
        {confirm.isPending ? "Buying" : "Still want it. Buy"}
      </Button>
      <Problem error={confirm.error ?? quote.error} />
    </div>
  );
}

/** A game on Sui: the boards were dealt by the chain, and it replays every move. */
export function Game({ game, now, hurry, onDone }: {
  game: Session; now: number; hurry?: { igloo: string; quoteType: string; block: string }; onDone(): void;
}) {
  const { data: book, error } = useBoards(), finish = useSend(), again = useSend();
  const [solved, setSolved] = useState(() => loadRun(localStorage, game.id));
  const boards = useMemo(() => book && game.boards.map((i) => book[i]!), [book, game.boards]);
  useEffect(() => saveRun(localStorage, game.id, solved), [game.id, solved]);
  if (!boards) return error ? <Problem error={error} /> : <p className="fine">Fetching the boards from Sui.</p>;
  return (
    <Run boards={boards} solved={solved} startedAt={game.startedAt} now={now} onSolved={setSolved}>
      <Button primary busy={finish.isPending}
        onClick={() => finish.mutate({
          build: (tx) => act.finishGame(tx, { session: game.id, moves: solved, hurry }),
          sent: () => { dropRun(localStorage, game.id); onDone(); },
        })}>
        {finish.isPending ? "Sui is replaying your moves" : hurry ? "Halve the wait" : "Put it on Sui"}
      </Button>
      <Problem error={finish.error ?? again.error} />
    </Run>
  );
}

function Talk({ block }: { block: string }) {
  const { lines, say } = useTalk(block), owner = useOwner();
  const [text, setText] = useState(""), list = useRef<HTMLOListElement>(null);
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }); }, [lines.length, say.isPending]);
  return (
    <div className="talk">
      <ol ref={list} aria-live="polite">
        <li className="lofi">So. What makes you want this one right now?</li>
        {lines.map((l, i) => (
          <li key={i} className={l.who}>
            {l.text}
            {!!l.addedMinutes && <small>Added {l.addedMinutes} minutes. {l.digest && <Proof digest={l.digest}>On Sui</Proof>}</small>}
          </li>
        ))}
        {say.isPending && <li className="lofi" aria-label="Lofi is thinking">…</li>}
      </ol>
      <form onSubmit={(e) => { e.preventDefault(); const t = text.trim(); if (t && owner) { setText(""); say.mutate(t, { onError: () => setText(t) }); } }}>
        <input value={text} maxLength={400} autoFocus aria-label="Say something to Lofi" placeholder="Tell him" onChange={(e) => setText(e.target.value)} />
        <Button primary type="submit" busy={say.isPending} disabled={!text.trim()}>Say it</Button>
      </form>
      <Problem error={say.error} />
      <p className="fine">Lofi is an AI. He can add minutes, up to the limit you set. He can't release a trade or touch your money.</p>
    </div>
  );
}
