"use client";
import type { Board as Puzzle, Dir } from "notyeti/board";
import { useEffect, useMemo, useState } from "react";
import levels from "../../data/levels.json" with { type: "json" };
import { deal } from "../lib/run.ts";
import { countdown } from "../lib/words.ts";
import { Run } from "./Run.tsx";
import { Button } from "./ui.tsx";

/** The same game as on Sui, for free: no wallet, nothing sent, nothing stored. */
export function Arcade({ shy }: { shy?: boolean }) {
  const [round, setRound] = useState<{ boards: Puzzle[]; startedAt: number } | null>(null);
  const [solved, setSolved] = useState<Dir[][]>([]), [now, setNow] = useState(0), [took, setTook] = useState(0);
  const start = () => {
    setSolved([]);
    setNow(Date.now());
    setRound({ startedAt: Date.now(), boards: deal(levels.length).map((i) => ({ walls: BigInt(levels[i]!.walls), start: levels[i]!.start, exit: levels[i]!.exit })) });
  };
  // Dealt after the page has loaded: a server and a browser would draw different boards.
  useEffect(start, []);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);
  const moves = useMemo(() => solved.reduce((n, m) => n + m.length, 0), [solved]);
  if (!round) return <div className="run"><div className="rink" /></div>;
  return (
    <Run key={round.startedAt} boards={round.boards} solved={solved} startedAt={round.startedAt} now={now} shy={shy}
      onSolved={(all) => { setSolved(all); if (all.length === round.boards.length) setTook(Date.now() - round.startedAt); }}>
      <p className="run-won">{moves} moves in {countdown(Math.max(took, 0))}. In the app that halves the wait on a frozen buy.</p>
      <div className="row"><Button primary onClick={start}>Three more</Button></div>
    </Run>
  );
}
