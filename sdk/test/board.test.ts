import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { DIRS, isWall, replay, slide, solve, type Board, type Dir } from "../src/board.ts";

const levels = (JSON.parse(readFileSync(new URL("../../data/levels.json", import.meta.url), "utf8")) as
  { walls: string; start: number; exit: number; solution: Dir[]; stops: number }[])
  .map((l) => ({ ...l, walls: BigInt(l.walls) }));

test("slides like chill.move does", () => {
  // Same cases as chill_tests.move
  assert.deepEqual(DIRS.map((d) => slide(0n, 27, d)), [3, 31, 59, 24]);
  assert.equal(slide(1n << 3n, 0, 1), 2);
  assert.equal(slide(1n << 1n, 0, 1), 0);
  assert.equal(slide(1n << 63n, 7, 2), 55);
});

test("passing over the exit is not a win", () => {
  const board: Board = { walls: 0n, start: 0, exit: 3 };
  assert.equal(replay(board, [1]), 7);
  assert.equal(solve(board), null);
});

test("finds the shortest way out", () => {
  const board: Board = { walls: 1n << 4n, start: 0, exit: 3 };
  assert.deepEqual(solve(board)?.moves, [1]);
});

test("all 60 boards are fair", () => {
  assert.equal(levels.length, 60);
  assert.equal(new Set(levels.map((l) => l.walls)).size, 60);
  for (const [i, l] of levels.entries()) {
    assert(!isWall(l.walls, l.start) && !isWall(l.walls, l.exit) && l.start !== l.exit, `board ${i}`);
    assert.equal(replay(l, l.solution), l.exit, `board ${i}`);
    const best = solve(l)!;
    assert.equal(best.moves.length, l.solution.length, `board ${i}`);
    assert(best.moves.length >= 5, `board ${i}`);
    assert.equal(best.traps, 0, `board ${i} has a dead end`);
  }
});
