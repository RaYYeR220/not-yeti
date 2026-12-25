/** Builds data/levels.json. Same seed, same boards. */
import { writeFileSync } from "node:fs";
import { CELLS, SIDE, solve, slide, DIRS, type Board, type Dir } from "../sdk/src/board.ts";

const WANT: Record<number, number> = { 5: 14, 6: 18, 7: 16, 8: 8, 9: 4 };
let seed = 20261225;
const rnd = () => { // mulberry32
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = (n: number) => Math.floor(rnd() * n);

interface Level extends Board { solution: Dir[]; stops: number }
const byPar = new Map<number, Level[]>(Object.keys(WANT).map((p) => [Number(p), []]));
const seen = new Set<string>();
const left = () => Object.entries(WANT).some(([p, n]) => byPar.get(Number(p))!.length < n);

let tried = 0;
for (; left() && tried < 3_000_000; tried++) {
  let walls = 0n;
  const count = 9 + pick(8);
  for (let i = 0; i < count; i++) walls |= 1n << BigInt(pick(CELLS));
  const start = pick(CELLS), exit = pick(CELLS);
  if (start === exit || (walls >> BigInt(start)) & 1n || (walls >> BigInt(exit)) & 1n) continue;
  const board = { walls, start, exit };
  const s = solve(board);
  if (!s) continue;
  const bucket = byPar.get(s.moves.length);
  if (!bucket || bucket.length >= WANT[s.moves.length]!) continue;
  // Calm, not cruel: one clear shortest way, room to wander, never a dead end.
  if (s.ways !== 1 || s.traps !== 0 || s.stops < 12) continue;
  // The first push should be a choice.
  if (DIRS.filter((d) => slide(walls, start, d) !== start).length < 2) continue;
  // Start and exit shouldn't be neighbours.
  if (Math.abs(start % SIDE - exit % SIDE) + Math.abs(Math.floor(start / SIDE) - Math.floor(exit / SIDE)) < 3) continue;
  const key = `${walls}`;
  if (seen.has(key)) continue;
  seen.add(key);
  bucket.push({ ...board, solution: s.moves, stops: s.stops });
}
if (left()) throw new Error(`ran out of tries: ${[...byPar].map(([p, l]) => `${p}:${l.length}`)}`);

const levels = [...byPar.values()].flat();
writeFileSync(new URL("../data/levels.json", import.meta.url),
  JSON.stringify(levels.map((l) => ({ ...l, walls: l.walls.toString() })), null, 1) + "\n");
console.log(`${levels.length} boards after ${tried} tries, par ${[...byPar].map(([p, l]) => `${p}:${l.length}`).join(" ")}`);
