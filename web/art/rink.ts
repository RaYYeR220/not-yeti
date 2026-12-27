import { type Board, isWall, SIDE } from "notyeti/board";
import { drawYeti, rng, type Palette } from "./yeti.ts";

export interface RinkTheme {
  /** Sheet of ice, from its bright spot outwards. */
  ice: readonly [string, string, string];
  /** Lines and fractures, as "r,g,b". */
  ink: string;
  exit: string;
  /** Top of an ice block, lit side to dark side. */
  slab: readonly [string, string];
  slabSide: string;
  slabEdge: string;
  yeti?: Palette;
}

export const DUSK: RinkTheme = {
  ice: ["#43372f", "#362c26", "#2a221d"], ink: "255,240,238", exit: "#ff8fa3",
  slab: ["#a3978a", "#867a6e"], slabSide: "#5b5048", slabEdge: "#15110e",
};

export const column = (cell: number) => cell % SIDE;
export const row = (cell: number) => Math.floor(cell / SIDE);

/** The board without Lofi: ice, exit and blocks. `unit` is the size of one cell. */
export function drawRink(c: CanvasRenderingContext2D, board: Board, unit: number, t: RinkTheme) {
  const size = unit * SIDE;
  sheet(c, size, t);

  c.strokeStyle = `rgba(${t.ink},.11)`;
  c.lineWidth = 1;
  c.beginPath();
  for (let i = 1; i < SIDE; i++) {
    c.moveTo(i * unit + 0.5, 0);
    c.lineTo(i * unit + 0.5, size);
    c.moveTo(0, i * unit + 0.5);
    c.lineTo(size, i * unit + 0.5);
  }
  c.stroke();

  c.fillStyle = t.exit;
  c.beginPath();
  c.roundRect(column(board.exit) * unit + 0.5, row(board.exit) * unit + 0.5, unit, unit, 3);
  c.fill();

  blocks(c, board, unit, t);
}

function sheet(c: CanvasRenderingContext2D, size: number, t: RinkTheme) {
  const random = rng(5);
  const light = c.createRadialGradient(size * 0.42, size * 0.36, size * 0.05, size * 0.5, size * 0.5, size * 0.8);
  t.ice.forEach((color, i) => light.addColorStop([0, 0.6, 1][i]!, color));
  c.fillStyle = light;
  c.fillRect(0, 0, size, size);

  // Old skate marks
  c.lineCap = "round";
  for (let i = 0; i < 26; i++) {
    const x = size * random(), y = size * random(), a = random() * 6.3, length = size * (0.15 + 0.4 * random()), bend = (random() - 0.5) * size * 0.12;
    c.strokeStyle = `rgba(${t.ink},${0.04 + 0.08 * random()})`;
    c.lineWidth = 0.6 + 0.5 * random();
    c.beginPath();
    c.moveTo(x, y);
    c.quadraticCurveTo(
      x + (Math.cos(a) * length) / 2 - Math.sin(a) * bend, y + (Math.sin(a) * length) / 2 + Math.cos(a) * bend,
      x + Math.cos(a) * length, y + Math.sin(a) * length,
    );
    c.stroke();
  }

  // A few long natural cracks
  c.strokeStyle = `rgba(${t.ink},.085)`;
  const crack = (x: number, y: number, a: number, steps: number, width: number) => {
    const branches: [number, number, number][] = [];
    c.lineWidth = width;
    c.beginPath();
    c.moveTo(x, y);
    for (let i = 0; i < steps; i++) {
      a += (random() - 0.5) * 0.5;
      const step = size * (0.04 + 0.07 * random());
      x += Math.cos(a) * step;
      y += Math.sin(a) * step;
      c.lineTo(x, y);
      if (width > 0.7 && random() > 0.62) branches.push([x, y, a + (random() > 0.5 ? 1 : -1) * (0.5 + 0.5 * random())]);
    }
    c.stroke();
    for (const b of branches) crack(...b, 2 + Math.floor(random() * 3), 0.6);
  };
  crack(size * 0.16, 0, 1.15, 14, 0.9);
  crack(size, size * 0.52, 2.75, 13, 0.9);
  crack(size * 0.62, size, -1.9, 8, 0.9);
}

function blocks(c: CanvasRenderingContext2D, board: Board, unit: number, t: RinkTheme) {
  const cells = Array.from({ length: SIDE * SIDE }, (_, i) => i).filter((i) => isWall(board.walls, i));
  const has = new Set(cells);
  const inset = Math.round(unit * 0.055), height = Math.max(2, Math.round(unit * 0.045)), radius = Math.max(1.5, unit * 0.03);

  /** Neighbours melt into one shape. */
  const outline = (grow: number) => {
    const gap = inset - grow, side = unit - 2 * gap;
    c.beginPath();
    for (const cell of cells) {
      const x = column(cell) * unit, y = row(cell) * unit;
      const right = column(cell) < SIDE - 1 && has.has(cell + 1), below = has.has(cell + SIDE);
      c.roundRect(x + gap, y + gap, side, side, radius);
      if (right) c.rect(x + unit / 2, y + gap, unit, side);
      if (below) c.rect(x + gap, y + unit / 2, side, unit);
      if (right && below && has.has(cell + SIDE + 1)) c.rect(x + unit / 2, y + unit / 2, unit, unit);
    }
  };
  const layer = (lift: number, grow: number, fill: string | CanvasGradient) => {
    c.save();
    c.translate(0, -lift);
    c.fillStyle = fill;
    outline(grow);
    c.fill();
    c.restore();
  };
  for (let lift = 0; lift <= height; lift++) layer(lift, 0.6, t.slabEdge);
  for (let lift = 0; lift < height; lift++) layer(lift, -0.5, t.slabSide);

  c.save();
  c.translate(0, -height);
  const top = c.createLinearGradient(0, 0, unit * 4, unit * SIDE);
  top.addColorStop(0, t.slab[0]);
  top.addColorStop(1, t.slab[1]);
  c.fillStyle = top;
  outline(-0.45);
  c.fill();
  c.clip();

  // One set of fractures runs through every block, as it would through one sheet
  const random = rng(board.start * 7 + board.exit);
  c.lineCap = "round";
  c.lineWidth = 0.8;
  for (let i = 0; i < 26; i++) {
    let x = unit * SIDE * random(), y = unit * SIDE * random(), a = random() * 6.28;
    c.strokeStyle = `rgba(${t.ink},${0.1 + 0.12 * random()})`;
    c.beginPath();
    c.moveTo(x, y);
    for (let j = 0; j < 4; j++) {
      a += (random() - 0.5) * 0.6;
      x += Math.cos(a) * unit * (0.5 + 0.6 * random());
      y += Math.sin(a) * unit * (0.5 + 0.6 * random());
      c.lineTo(x, y);
    }
    c.stroke();
  }
  c.strokeStyle = `rgba(${t.ink},.24)`;
  c.lineWidth = 0.7;
  for (const cell of cells) {
    for (let j = Math.floor(1 + random() * 4); j > 0; j--) {
      const bubble = unit * (0.007 + 0.02 * random() ** 2);
      c.beginPath();
      c.ellipse((column(cell) + 0.14 + 0.72 * random()) * unit, (row(cell) + 0.5 + 0.4 * random()) * unit, bubble * 1.6, bubble * 0.8, 0, 0, 7);
      c.stroke();
    }
  }
  c.restore();
}

export type Sprite = { image: HTMLCanvasElement; width: number; height: number; foot: number };

/** Lofi at the size of one cell, leaning from -3 (left) to 3 (right), and once with closed eyes. */
export function lofiSprites(unit: number, density: number, palette?: Palette): Record<number | "blink", Sprite> {
  const tall = unit * 1.2, width = Math.ceil(tall * 1.35), height = Math.ceil(tall * 1.12), foot = tall * 0.03;
  const make = (lean: number, lids: number): Sprite => {
    const image = document.createElement("canvas");
    image.width = width * density;
    image.height = height * density;
    drawYeti(image.getContext("2d")!, image.width / 2, (height - foot) * density, tall * density, {
      palette, seed: 4, arms: "back", lids, density: tall * density > 300 ? 0.5 : 1, sweep: -0.55 * lean, lean: 0.09 * lean, turn: 1.2 * lean,
    });
    return { image, width, height, foot };
  };
  const sprites = { blink: make(0, 1) } as Record<number | "blink", Sprite>;
  for (let i = -3; i <= 3; i++) sprites[i] = make(i / 3, 0.5);
  return sprites;
}
