"use client";
import { type Board as Puzzle, type Dir, DOWN, LEFT, RIGHT, slide, UP } from "notyeti/board";
import { useCallback, useEffect, useImperativeHandle, useRef, type Ref } from "react";
import { column, drawRink, DUSK, lofiSprites, row, type RinkTheme, type Sprite } from "../art/rink.ts";

const KEYS: Record<string, Dir> = {
  ArrowUp: UP, ArrowRight: RIGHT, ArrowDown: DOWN, ArrowLeft: LEFT, w: UP, d: RIGHT, s: DOWN, a: LEFT,
};
const NAMES = ["up", "right", "down", "left"];
/** Cells per second. */
const SPEED = 13;
const FOOT = 0.86;

export interface BoardHandle { push(dir: Dir): void; restart(): void }

/** One ice puzzle. Lofi slides until something stops him; he has to stop on the exit. */
export function Board({ board, onMove, onSolved, onPassed, locked = false, shy = false, theme = DUSK, ref }: {
  board: Puzzle; locked?: boolean;
  /** Takes arrow keys only after a click on it, so the page around it still scrolls. */
  shy?: boolean; theme?: RinkTheme; ref?: Ref<BoardHandle>;
  onMove?(moves: Dir[]): void;
  onSolved?(moves: Dir[]): void;
  /** He slid across the exit without stopping. */
  onPassed?(): void;
}) {
  const frame = useRef<HTMLDivElement>(null), base = useRef<HTMLCanvasElement>(null), live = useRef<HTMLCanvasElement>(null);
  const spoken = useRef<HTMLParagraphElement>(null);
  const game = useRef(fresh(board));
  const calls = useRef({ onMove, onSolved, onPassed, locked });
  calls.current = { onMove, onSolved, onPassed, locked };

  const restart = useCallback(() => {
    game.current = fresh(board);
    calls.current.onMove?.([]);
  }, [board]);
  useEffect(() => { game.current = fresh(board); }, [board]);

  const push = useCallback((dir: Dir) => {
    const g = game.current;
    if (calls.current.locked || g.solved || g.moves.length >= 64) return;
    if (g.slide) { g.next = dir; return; }
    const to = slide(board.walls, g.cell, dir);
    if (to === g.cell) return;
    g.slide = { from: g.cell, to, dir, start: performance.now(), ms: (distance(g.cell, to) / SPEED) * 1000 + 90 };
  }, [board]);
  useImperativeHandle(ref, () => ({ push, restart }), [push, restart]);

  useEffect(() => {
    let unit = 0, sprites: ReturnType<typeof lofiSprites> | null = null, request = 0;
    const density = Math.max(1.5, Math.min(2, devicePixelRatio || 1));
    const c = live.current!.getContext("2d")!, still = matchMedia("(prefers-reduced-motion: reduce)");
    const pad = () => unit / 2;

    const layout = () => {
      unit = (frame.current?.clientWidth ?? 0) / 8;
      if (!unit) return;
      base.current!.width = base.current!.height = unit * 8 * density;
      live.current!.width = live.current!.height = (unit * 8 + 2 * pad()) * density;
      const b = base.current!.getContext("2d")!;
      b.scale(density, density);
      drawRink(b, board, unit, theme);
      sprites = lofiSprites(unit, density, theme.yeti);
    };

    const land = (to: number, dir: Dir, from: number) => {
      const g = game.current;
      g.cell = to;
      g.slide = null;
      g.moves = [...g.moves, dir];
      g.marks = [...g.marks.slice(-7), [from, to]];
      calls.current.onMove?.(g.moves);
      const crossed = to !== board.exit && passes(from, to, board.exit);
      if (spoken.current) spoken.current.textContent = to === board.exit ? "Lofi stopped on the exit." : `Lofi slid ${NAMES[dir]} to column ${column(to) + 1}, row ${row(to) + 1}.${crossed ? " He passed the exit without stopping." : ""}`;
      if (to === board.exit) {
        g.solved = true;
        calls.current.onSolved?.(g.moves);
      } else {
        if (crossed) calls.current.onPassed?.();
        const next = g.next;
        g.next = null;
        if (next !== null) push(next);
      }
    };

    const draw = (time: number) => {
      request = requestAnimationFrame(draw);
      const g = game.current;
      let x = column(g.cell), y = row(g.cell), pose: Sprite;
      let lean = 0;
      if (g.slide) {
        const { from, to, dir, start, ms } = g.slide, t = still.matches ? 1 : Math.min(1, (time - start) / ms);
        const eased = 1 - (1 - t) ** 1.7;
        x = column(from) + (column(to) - column(from)) * eased;
        y = row(from) + (row(to) - row(from)) * eased;
        if (dir === LEFT || dir === RIGHT) lean = (dir === RIGHT ? 1 : -1) * Math.round(3 * Math.min(1, (1 - t) * 2.5));
        if (t >= 1) land(to, dir, from);
      }
      if (!sprites) return;
      c.setTransform(density, 0, 0, density, 0, 0);
      c.clearRect(0, 0, unit * 9, unit * 9);
      c.translate(pad(), pad());
      g.marks.forEach(([from, to], i) => scratch(c, from, to, unit, 0.2 + (0.6 * (i + 1)) / g.marks.length));
      pose = !g.slide && Math.floor(time / 120) % 34 === 0 ? sprites.blink : sprites[lean]!;
      const ground = (y + FOOT) * unit;
      c.fillStyle = "rgba(0,0,0,.3)";
      c.beginPath();
      c.ellipse((x + 0.5) * unit, ground - unit * 0.01, unit * 0.4, unit * 0.06, 0, 0, 7);
      c.fill();
      c.drawImage(pose.image, (x + 0.5) * unit - pose.width / 2, ground - pose.height + pose.foot, pose.width, pose.height);
    };

    layout();
    const resize = new ResizeObserver(layout);
    resize.observe(frame.current!);
    request = requestAnimationFrame(draw);
    return () => {
      resize.disconnect();
      cancelAnimationFrame(request);
    };
  }, [board, theme, push]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const dir = KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key];
      if (dir === undefined || e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest?.("input, textarea, select")) return;
      if (shy && !frame.current?.contains(document.activeElement)) return;
      e.preventDefault();
      push(dir);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [push, shy]);

  // In a dialog the board takes the keyboard, once the dialog itself has opened.
  useEffect(() => {
    const board = frame.current!;
    if (!board.closest("dialog")) return;
    const request = requestAnimationFrame(() => board.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(request);
  }, []);

  const finger = useRef<{ x: number; y: number } | null>(null);
  return (
    <div
      ref={frame} className="rink" tabIndex={0} role="application"
      aria-label="Ice puzzle. Arrow keys slide Lofi until something stops him. Stop him on the exit."
      onPointerDown={(e) => { finger.current = { x: e.clientX, y: e.clientY }; e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerMove={(e) => {
        const from = finger.current;
        if (!from) return;
        const dx = e.clientX - from.x, dy = e.clientY - from.y;
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
        finger.current = null;
        push(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? RIGHT : LEFT) : dy > 0 ? DOWN : UP);
      }}
      onPointerUp={() => { finger.current = null; }}
    >
      <canvas ref={base} style={{ pointerEvents: "none" }} />
      <canvas ref={live} className="rink-live" style={{ pointerEvents: "none" }} />
      <p ref={spoken} className="sr-only" aria-live="polite" />
    </div>
  );
}

interface GameState {
  cell: number; moves: Dir[]; solved: boolean; next: Dir | null; marks: [number, number][];
  slide: { from: number; to: number; dir: Dir; start: number; ms: number } | null;
}
const fresh = (b: Puzzle): GameState => ({ cell: b.start, moves: [], solved: false, next: null, marks: [], slide: null });
const distance = (a: number, b: number) => Math.abs(column(a) - column(b)) + Math.abs(row(a) - row(b));

function passes(from: number, to: number, cell: number): boolean {
  const between = (a: number, b: number, v: number) => Math.min(a, b) <= v && v <= Math.max(a, b);
  return from !== cell && between(column(from), column(to), column(cell)) && between(row(from), row(to), row(cell));
}

/** Two blades leave two lines. */
function scratch(c: CanvasRenderingContext2D, from: number, to: number, unit: number, alpha: number) {
  const vertical = column(from) === column(to);
  c.strokeStyle = `rgba(255,240,238,${alpha * 0.7})`;
  c.lineWidth = Math.max(1, unit * 0.018);
  c.lineCap = "round";
  for (const side of [-1, 1]) {
    const dx = vertical ? side * 0.13 : 0, dy = vertical ? 0 : side * 0.035;
    c.beginPath();
    c.moveTo((column(from) + 0.5 + dx) * unit, (row(from) + FOOT + dy) * unit);
    c.lineTo((column(to) + 0.5 + dx) * unit, (row(to) + FOOT + dy) * unit);
    c.stroke();
  }
}
