/** The ice puzzle, move for move the same as `chill.move`. */

export const SIDE = 8;
export const CELLS = SIDE * SIDE;
export const UP = 0, RIGHT = 1, DOWN = 2, LEFT = 3;
export type Dir = 0 | 1 | 2 | 3;
export const DIRS: readonly Dir[] = [UP, RIGHT, DOWN, LEFT];

export interface Board {
  /** Bit `i` is cell `i`, counted row by row from the top left. */
  walls: bigint;
  start: number;
  exit: number;
}

export const isWall = (walls: bigint, cell: number): boolean => ((walls >> BigInt(cell)) & 1n) === 1n;

/** Where Lofi stops when pushed from `pos`. */
export function slide(walls: bigint, pos: number, dir: Dir): number {
  let at = pos;
  for (;;) {
    const row = Math.floor(at / SIDE), col = at % SIDE;
    if ((dir === UP && row === 0) || (dir === RIGHT && col === SIDE - 1) ||
        (dir === DOWN && row === SIDE - 1) || (dir === LEFT && col === 0)) return at;
    const next = dir === UP ? at - SIDE : dir === RIGHT ? at + 1 : dir === DOWN ? at + SIDE : at - 1;
    if (isWall(walls, next)) return at;
    at = next;
  }
}

export const replay = (b: Board, moves: readonly Dir[]): number =>
  moves.reduce((pos, dir) => slide(b.walls, pos, dir), b.start);

export interface Solution {
  moves: Dir[];
  /** How many different shortest solutions there are. */
  ways: number;
  /** Cells Lofi can stop on. */
  stops: number;
  /** Stops from which the exit can no longer be reached. */
  traps: number;
}

/** Shortest way out, or null if there is none. */
export function solve(b: Board): Solution | null {
  const dist = new Map<number, number>([[b.start, 0]]);
  const ways = new Map<number, number>([[b.start, 1]]);
  const from = new Map<number, [number, Dir]>();
  const back = new Map<number, number[]>();
  const queue = [b.start];
  for (let i = 0; i < queue.length; i++) {
    const pos = queue[i]!, d = dist.get(pos)!;
    for (const dir of DIRS) {
      const to = slide(b.walls, pos, dir);
      if (to === pos) continue;
      back.set(to, [...(back.get(to) ?? []), pos]);
      if (!dist.has(to)) {
        dist.set(to, d + 1); ways.set(to, ways.get(pos)!); from.set(to, [pos, dir]); queue.push(to);
      } else if (dist.get(to) === d + 1) ways.set(to, ways.get(to)! + ways.get(pos)!);
    }
  }
  if (!dist.has(b.exit)) return null;
  const moves: Dir[] = [];
  for (let at = b.exit; at !== b.start;) { const [prev, dir] = from.get(at)!; moves.unshift(dir); at = prev; }
  const good = new Set([b.exit]);
  const stack = [b.exit];
  while (stack.length) for (const p of back.get(stack.pop()!) ?? []) if (!good.has(p)) { good.add(p); stack.push(p); }
  return { moves, ways: ways.get(b.exit)!, stops: queue.length, traps: queue.filter((c) => !good.has(c)).length };
}
