import type { Buyer } from "../lib/crowd.ts";
import { drawBlock } from "./ice.ts";
import { drawEyes, drawYeti, halfWidth, rng } from "./yeti.ts";

/** One loop in seconds: everyone who ran hot stands in ice, it melts, the two days play again, and they freeze one by one. */
const HOLD = 3.2, PLAY = 5.2, OVER = 16.8, FINALE = 17.1, LOOP = 19.2;
/** Ten minutes would last a twentieth of a second at this speed, so the ice stays for two. */
const ICE = 2.1;
/** Turn of the head for each of the eight coats. */
const TURNS = [0, 0.9, -0.8, 0, 0.5, -1, 0.2, -0.4];
const MARGIN = 0.16, TILE = 40;

export interface HerdFrame {
  /** Seconds since the first trade. */
  at: number;
  /** Wallets that have run hot by then. */
  hot: number;
  /** Who the label talks about, and where to put it. */
  label: { who: Buyer; x: number; top: number; mark: number } | null;
}

interface Seat {
  x: number; y: number; h: number; row: number; coat: number; mirrored: boolean; phase: number; who: Buyer;
  awake: number[]; ice: [number, number][];
  /** How much ice stands around him, how awake he is, how far he has breathed in. */
  left: number; lit: number; breath: number;
  look: number; tiles: [number, number, number, number];
}

const clamp = (v: number, low = 0, high = 1) => Math.max(low, Math.min(high, v));
const between = (t: number, from: number, to: number) => clamp((t - from) / (to - from));
const settle = (t: number) => 1 - (1 - clamp(t)) ** 4;
const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/** A valley full of yetis, one for each wallet that bought. */
export class Herd {
  readonly #canvas: HTMLCanvasElement;
  readonly #c: CanvasRenderingContext2D;
  readonly #people: Buyer[];
  readonly #hot: Buyer[];
  readonly #span: number;
  readonly #freezes: number[];
  #density = 1;
  #width = 0;
  #height = 0;
  #rows: number[] = [];
  #seats: Seat[] = [];
  #lead!: Seat;
  #told: Seat | null = null;
  #hovered: Seat | null = null;
  #pointer: [number, number] | null = null;
  #coats: { bright: HTMLCanvasElement; dim: HTMLCanvasElement }[][] = [];
  #coatsFor = "";
  #across = 0;
  #down = 0;
  #dirty = new Uint8Array();
  #all = true;

  constructor(canvas: HTMLCanvasElement, people: Buyer[], span: number) {
    this.#canvas = canvas;
    this.#c = canvas.getContext("2d")!;
    this.#people = people;
    this.#span = span;
    this.#hot = people.filter((p) => p.hot.length).sort((a, b) => b.most - a.most);
    this.#freezes = this.#hot.map((p) => this.#moment(p.hot[0]!));
  }

  /** Where in the loop a trade happens. */
  #moment = (seconds: number) => PLAY + (seconds / this.#span) * (OVER - PLAY);

  /** `copyBottom` is where the headline block ends: the valley opens around it. */
  layout(width: number, height: number, copyBottom: number) {
    this.#density = Math.min(2, devicePixelRatio || 1);
    [this.#width, this.#height] = [width, height];
    this.#canvas.width = width * this.#density;
    this.#canvas.height = height * this.#density;
    const phone = width <= 760, middle = width / 2;

    // Rows get taller towards the viewer. The far edge climbs on both sides of the headline.
    const smallest = phone ? 11 : (width / 1440) * 15.5, tallest = phone ? 128 : Math.min(height * 0.3, (width / 1440) * 236);
    this.#rows = [];
    for (let h = smallest; h < tallest * 1.001; h *= phone ? 1.112 : 1.135) this.#rows.push(h);
    const rows = this.#rows, front = rows.at(-1)!, floor = height + front * 0.13;
    const ground = (x: number, h: number) => {
      const out = Math.min(1.04, Math.abs(x - middle) / middle);
      const far = copyBottom + (phone ? 26 - 24 * out ** 2 : 30 - (copyBottom - 118) * out ** 2.5);
      return far + ((floor - far) * (h - smallest)) / front;
    };

    // Everyone fits: find the spacing that gives exactly as many places as people.
    const places = (gap: number) => rows.map((h) => Math.max(3, Math.round((width + h * 0.1) / (h * gap))));
    const total = (list: number[]) => list.reduce((a, b) => a + b, 0);
    let tight = 0.3, loose = 1.6;
    for (let i = 0; i < 40; i++) {
      const gap = (tight + loose) / 2;
      if (total(places(gap)) >= this.#people.length) tight = gap;
      else loose = gap;
    }
    const counts = places(tight);
    for (let i = 0, extra = total(counts) - this.#people.length; extra > 0; i = (i + 1) % 6, extra--) counts[i]!--;

    const random = rng(20_241_227);
    const seats: Omit<Seat, "who" | "awake" | "ice">[] = [];
    rows.forEach((h, row) => {
      const pitch = (width + h * 0.1) / counts[row]!;
      for (let i = 0; i < counts[row]!; i++) {
        const size = 0.88 + 0.24 * random(), shift = (row % 2 ? 0.24 : -0.24) + (random() - 0.5) * 0.42;
        const x = clamp(-h * 0.05 + (i + 0.5 + shift) * pitch, h * 0.16, width - h * 0.16);
        seats.push({
          x, y: ground(x, h) + (random() - 0.5) * h * 0.06, h: h * size, row, coat: Math.floor(random() * 8), mirrored: random() < 0.5,
          phase: random() * 6.3, left: 0, lit: 0, breath: 1, look: NaN, tiles: [0, 0, 0, 0],
        });
      }
    });
    type Place = (typeof seats)[number];

    // The hot ones stand where they can be seen. The place says nothing about the wallet.
    const picked: Place[] = [], free = new Set(seats), passed = new Set<Place>();
    const plan = phone ? [[0.93, 1], [0.55, 2], [0.3, 6], [0.14, 12], [0, 18]] : [[0.93, 1], [0.55, 4], [0.3, 8], [0.14, 13], [0, 13]];
    const spot = width * (phone ? 0.66 : 0.765);
    for (const [size, count] of plan) {
      const candidates = seats.filter((s) =>
        rows[s.row]! >= front * size! && free.has(s) && !passed.has(s) && s.x > s.h * 0.55 && s.x < width - s.h * 0.55 &&
        (phone || s.row === rows.length - 1 || Math.abs(s.x - middle) > width * 0.215));
      for (let i = 0; i < count!; i++) {
        let best: Place | undefined, distance = -1;
        if (!picked.length) best = candidates.reduce((a, b) => (Math.abs(b.x - spot) < Math.abs(a.x - spot) ? b : a));
        else for (let tries = 0; tries < 70; tries++) {
          const s = candidates[Math.floor(random() * candidates.length)];
          if (!s || !free.has(s)) continue;
          const d = Math.min(...picked.map((o) =>
            Math.hypot((s.x - o.x) / (s.h + o.h), ((s.y - s.h / 2 - o.y + o.h / 2) / (s.h + o.h)) * 1.5) * Math.sqrt(s.h + o.h)));
          if (d > distance) [best, distance] = [s, d];
        }
        if (best) { picked.push(best); free.delete(best); }
      }
      for (const s of candidates) passed.add(s);
    }
    // Nobody stands right in front of them
    const chosen = new Set(picked);
    for (let pass = 0; pass < 2; pass++) for (const s of picked) for (const o of seats) {
      if (chosen.has(o) || o.row < s.row || o.row > s.row + 5) continue;
      const need = 0.5 * s.h + (o.row === s.row ? 0.3 : 0.37) * o.h, dx = o.x - s.x;
      if (Math.abs(dx) < need && o.y - o.h < s.y - s.h * 0.02) o.x = clamp(s.x + (dx < 0 ? -1 : 1) * need * (0.97 + 0.06 * random()), 0, width);
    }
    // and no head reaches into the headline.
    for (const s of seats) {
      const top = phone ? copyBottom + 14 : Math.abs(s.x - middle) < 360 ? copyBottom + 16 : 0, tall = chosen.has(s) && !phone ? 1.26 : 1.03;
      if (s.y - s.h * tall < top) s.h = Math.max(rows[s.row]! * 0.7, (s.y - top) / tall);
    }

    picked.sort((a, b) => b.h - a.h);
    const calm = this.#people.filter((p) => !p.hot.length);
    this.#seats = seats.map((s) => {
      const place = picked.indexOf(s), who = place < 0 ? calm.pop()! : this.#hot[place]!;
      const ice: [number, number][] = [];
      for (const from of who.hot.map(this.#moment)) {
        const last = ice.at(-1);
        if (last && from < last[1]) last[1] = from + ICE;
        else ice.push([from, from + ICE]);
      }
      const edge = (v: number, most: number) => clamp(Math.floor(v / TILE), 0, most - 1);
      const across = Math.ceil(width / TILE), down = Math.ceil(height / TILE);
      return Object.assign(s, {
        who, ice, awake: who.buys.map(this.#moment),
        tiles: [edge(s.x - s.h * 0.62, across), edge(s.y - s.h * 1.34, down), edge(s.x + s.h * 0.72, across), edge(s.y + s.h * 0.1, down)] as Seat["tiles"],
      });
    });
    this.#lead = this.#seats[seats.indexOf(picked[0]!)]!;
    this.#told = this.#hovered = null;
    this.#across = Math.ceil(width / TILE);
    this.#down = Math.ceil(height / TILE);
    this.#dirty = new Uint8Array(this.#across * this.#down);
    this.#all = true;
    this.#makeCoats();
  }

  /** Eight yetis at every row's size, one lit and one in the shade. */
  #makeCoats() {
    const rows = this.#rows, key = `${this.#density} ${rows.length} ${rows[0]}`;
    if (key === this.#coatsFor) return;
    this.#coatsFor = key;
    const most = rows.at(-1)! * 1.02, sizes = [most, most * 0.52, most * 0.26].filter((h) => h > 66).concat(60);
    const drawn = sizes.map((h) => TURNS.map((turn, i) => {
      const size = Math.ceil(h * (1 + MARGIN) * this.#density), [picture, c] = blank(size);
      drawYeti(c, size / 2, size - (h * MARGIN * this.#density) / 2, h * this.#density, {
        seed: 71 + i * 97, arms: i % 3 ? "knees" : "lap", wide: 0.93 + 0.03 * (i % 6), turn, eyes: false, density: h * this.#density < 110 ? 1.5 : 1,
      });
      return picture;
    }));
    this.#coats = rows.map((row, i) => {
      const h = row * 1.02, near = (i / (rows.length - 1)) ** 0.85;
      const shade = (k: number) => `rgb(${[[92, 176], [82, 164], [74, 151]].map(([a, b]) => Math.min(255, (a! + (b! - a!) * near) * k)).join()})`;
      let from = sizes.length - 1;
      while (from > 0 && sizes[from]! < h * 0.999) from--;
      return drawn[from]!.map((source) => {
        const size = Math.max(4, Math.ceil((source.width * h) / sizes[from]!));
        const [bright, b] = blank(size), [dim, d] = blank(size);
        b.imageSmoothingQuality = "high";
        b.drawImage(source, 0, 0, size, size);
        d.drawImage(bright, 0, 0);
        const tint = d.createLinearGradient(0, 0, 0, size);
        tint.addColorStop(0.05, shade(1.06));
        tint.addColorStop(0.5, shade(0.86));
        tint.addColorStop(1, shade(0.5));
        d.globalCompositeOperation = "multiply";
        d.fillStyle = tint;
        d.fillRect(0, 0, size, size);
        d.globalCompositeOperation = "destination-in";
        d.drawImage(bright, 0, 0);
        return { bright, dim };
      });
    });
  }

  /** Points at a yeti, or at nobody. */
  point(at: [number, number] | null) {
    this.#pointer = at;
    this.#hovered = at && (this.#seats.findLast((s) => {
      const y = (at[1] - (s.y - s.h)) / s.h;
      return y >= 0 && y <= 1 && Math.abs(at[0] - s.x) < halfWidth(y) * s.h * 1.02;
    }) ?? null);
  }

  #iceAround(s: Seat, t: number): number {
    if (!s.ice.length) return 0;
    const delay = (s.x / this.#width) * 0.7;
    if (t < PLAY) return 1 - ease(between(t, HOLD + delay, HOLD + delay + 0.95));
    if (t >= FINALE) return settle(between(t, FINALE + delay, FINALE + delay + 0.5));
    const block = s.ice.find(([from, to]) => t >= from && t < to);
    if (!block) return 0;
    const age = (t - block[0]) / (block[1] - block[0]);
    return age < 0.14 ? settle(age / 0.1) : 1 - (age - 0.14) / 0.86;
  }

  /** `time` is any moment, the loop repeats. */
  draw(time: number): HerdFrame {
    const t = time % LOOP, c = this.#c, playing = t >= PLAY && t < FINALE;
    let changed = this.#all, tallest: Seat | null = null;
    this.#dirty.fill(this.#all ? 1 : 0);
    for (const s of this.#seats) {
      s.left = this.#iceAround(s, t);
      let awake = 0;
      if (playing) for (const from of s.awake) if (t >= from && t < from + 0.9) awake = Math.max(awake, Math.min(1, (t - from) * 9) * (1 - between(t, from + 0.4, from + 0.9)));
      const hovered = s === this.#hovered;
      s.lit = s.left > 0 || hovered ? 1 : awake;
      s.breath = s.row >= this.#rows.length - 3 && !s.left ? 1 + Math.round(Math.sin(time * 1.05 + s.phase) * 5) * 0.0013 : 1;
      if (playing && s.left > 0.3 && s.h > (tallest?.h ?? 0) && s.y - s.h * 1.4 > 60) tallest = s;

      // With 800 of them, most stand still: only what changed is painted again.
      const look = s.left * 997 + s.lit * 31 + s.breath * 7 + (hovered && this.#pointer ? 5 + this.#pointer[0] * 0.01 + this.#pointer[1] * 0.013 : 0);
      if (look === s.look) continue;
      s.look = look;
      changed = true;
      const [left, top, right, bottom] = s.tiles;
      for (let y = top; y <= bottom; y++) this.#dirty.fill(1, y * this.#across + left, y * this.#across + right + 1);
    }
    if (changed) {
      c.setTransform(this.#density, 0, 0, this.#density, 0, 0);
      c.save();
      c.beginPath();
      for (let y = 0; y < this.#down; y++) for (let x = 0; x < this.#across; x++) {
        if (!this.#dirty[y * this.#across + x]) continue;
        const from = x;
        while (x < this.#across && this.#dirty[y * this.#across + x]) x++;
        c.rect(from * TILE, y * TILE, (x - from) * TILE, TILE);
      }
      c.clip();
      c.clearRect(0, 0, this.#width, this.#height);
      for (const s of this.#seats) if (this.#touched(s)) this.#drawSeat(s);
      c.restore();
      this.#all = false;
    }

    // One label at a time, and it stays with him until his ice is gone.
    let told = this.#hovered;
    if (!told) {
      told = t < HOLD + 0.4 || t > FINALE + 0.9 ? this.#lead
        : !playing ? null
        : this.#told && this.#told.left > 0.05 ? this.#told
        : tallest && tallest.h > this.#rows.at(-1)! * 0.3 ? tallest : null;
      this.#told = told;
    }
    const iced = told && told.ice.length > 0;
    return {
      at: t < PLAY ? this.#span : Math.min(1, (t - PLAY) / (OVER - PLAY)) * this.#span,
      hot: playing ? this.#freezes.filter((at) => at <= t).length : this.#hot.length,
      label: told && { who: told.who, x: iced ? told.x - told.h * 0.505 : told.x, mark: iced ? 0 : 0.5, top: told.y - told.h * (iced ? 1.2125 : 1) - 9 },
    };
  }

  #touched(s: Seat): boolean {
    const [left, top, right, bottom] = s.tiles;
    for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) if (this.#dirty[y * this.#across + x]) return true;
    return false;
  }

  #drawSeat(s: Seat) {
    const c = this.#c, { bright, dim } = this.#coats[s.row]![s.coat]!, size = s.h * (1 + MARGIN), foot = size - (s.h * MARGIN) / 2;
    c.save();
    c.translate(s.x, s.y);
    c.scale(s.mirrored ? -1 : 1, s.breath);
    if (s.lit < 1) c.drawImage(dim, -size / 2, -foot, size, size);
    if (s.lit > 0) {
      c.globalAlpha = s.lit;
      c.drawImage(bright, -size / 2, -foot, size, size);
    }
    if (s.h > 30) {
      const at = s === this.#hovered ? this.#pointer : null;
      c.globalAlpha = s.lit > 0 ? 1 : 0.62;
      drawEyes(c, 0, 0, s.h, {
        open: s.left > 0 ? 0 : s.lit * 0.7, turn: TURNS[s.coat],
        gaze: at ? [clamp((at[0] - s.x) / 90, -1) * (s.mirrored ? -1 : 1), clamp((at[1] - s.y + s.h * 0.78) / 90, -1)] : undefined,
      });
    }
    c.restore();
    drawBlock(c, s.x, s.y + s.h * 0.03, s.h * 0.92, s.h * 1.16, s.left);
  }
}

function blank(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  return [canvas, canvas.getContext("2d")!];
}
