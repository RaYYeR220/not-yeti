"use client";
import type { Board as Puzzle, Dir } from "notyeti/board";
import { DOWN, LEFT, RIGHT, UP } from "notyeti/board";
import { useEffect, useRef, useState } from "react";
import { BOARDS, MIN_RUN_MS } from "../lib/run.ts";
import { countdown } from "../lib/words.ts";
import { Board, type BoardHandle } from "./Board.tsx";
import { Button } from "./ui.tsx";

const PADS: [Dir, string, string][] = [[LEFT, "←", "Left"], [UP, "↑", "Up"], [DOWN, "↓", "Down"], [RIGHT, "→", "Right"]];

/**
 * Three boards in a row. `now` and `startedAt` share one clock: the network's
 * for a game on Sui, the computer's for a free one.
 */
export function Run({ boards, solved, startedAt, now, shy, onSolved, children }: {
  boards: Puzzle[]; solved: Dir[][]; startedAt: number; now: number; shy?: boolean;
  onSolved(moves: Dir[][]): void;
  /** Shown once all three are solved and the minute is over. */
  children?: React.ReactNode;
}) {
  const handle = useRef<BoardHandle>(null);
  const [moves, setMoves] = useState(0), [hint, setHint] = useState<string | null>(null);
  const at = Math.min(solved.length, BOARDS - 1), done = solved.length >= BOARDS;
  // The board that was just solved stays for a moment, so the player sees him stop.
  const [shown, show] = useState(at);
  useEffect(() => {
    if (shown === at) return;
    const timer = setTimeout(() => { show(at); setMoves(0); setHint(null); }, 700);
    return () => clearTimeout(timer);
  }, [at, shown]);

  const wait = startedAt + MIN_RUN_MS - now;
  return (
    <div className="run">
      <Board
        ref={handle} key={shown} board={boards[shown]!} locked={done || shown !== at} shy={shy}
        onMove={(m) => { setMoves(m.length); if (m.length === 64) setHint("That's 64 moves. Start this board over."); }}
        onPassed={() => setHint("He slid right over it. He has to stop there.")}
        onSolved={(m) => onSolved([...solved, m])}
      />
      <div className="run-bar">
        <p>
          <b>{done ? "All three clear" : `Board ${at + 1} of ${BOARDS}`}</b>
          <span>{done ? "" : hint ?? (moves ? `${moves} ${moves === 1 ? "move" : "moves"}` : "Stop Lofi on the pink square.")}</span>
        </p>
        <Button className="quiet" disabled={done || !moves} onClick={() => { handle.current?.restart(); setHint(null); }}>Start over</Button>
      </div>
      {!done && (
        <div className="pads" aria-hidden="true">
          {PADS.map(([dir, arrow, name]) => <button key={dir} type="button" tabIndex={-1} title={name} onClick={() => handle.current?.push(dir)}>{arrow}</button>)}
        </div>
      )}
      {done && (wait > 0
        ? <p className="run-wait">A game lasts a minute at least. Breathe: <b>{countdown(wait)}</b></p>
        : children)}
    </div>
  );
}
