import type { Dir } from "notyeti/board";

/** One game: three boards, solved in order. */
export interface Run {
  /** The winning moves of every board solved so far. */
  solved: Dir[][];
  startedAt: number;
}

/** The contract wants a game to take at least a minute. The rest is for its clock, which runs a moment behind. */
export const MIN_RUN_MS = 61_500;
export const BOARDS = 3;

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const key = (session: string) => `not-yeti:run:${session}`;

/** Keeps a half-finished game through a reload. The boards are on the chain, the moves aren't yet. */
export const saveRun = (store: Store, session: string, solved: Dir[][]) => store.setItem(key(session), JSON.stringify(solved));
export const dropRun = (store: Store, session: string) => store.removeItem(key(session));
export function loadRun(store: Store, session: string): Dir[][] {
  try {
    const solved = JSON.parse(store.getItem(key(session)) ?? "[]");
    const good = Array.isArray(solved) && solved.length <= BOARDS &&
      solved.every((moves) => Array.isArray(moves) && moves.length <= 64 && moves.every((m) => m === 0 || m === 1 || m === 2 || m === 3));
    return good ? solved : [];
  } catch { return []; }
}

/** `n` different numbers below `size`. */
export function deal(size: number, n = BOARDS, random = Math.random): number[] {
  const left = Array.from({ length: size }, (_, i) => i);
  return Array.from({ length: Math.min(n, size) }, () => left.splice(Math.floor(random() * left.length), 1)[0]!);
}
