/** Draws Lofi, hair by hair. The same seed always gives the same coat. */

export type Palette = { hi: string; light: string; mid: string; shade: string; skin: string; eye: string };
export interface Pose {
  palette?: Palette;
  /** 1 is asleep, 0 is wide awake. */
  lids?: number;
  gaze?: number;
  lean?: number;
  /** Fur blown sideways while he slides. */
  sweep?: number;
  arms?: "knees" | "lap" | "back";
  turn?: number;
  seed?: number;
  density?: number;
  /** 1 is his usual width. */
  wide?: number;
  /** False leaves the face without eyes, for a picture that `drawEyes` finishes. */
  eyes?: boolean;
}

export const SNOW: Palette = { hi: "#ffffff", light: "#f1eee8", mid: "#d9d4cb", shade: "#b3aca1", skin: "#3a3330", eye: "#efe9df" };

/** Small seeded random generator (mulberry32). */
export function rng(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Point = readonly [number, number];

/** Half his width at each height, crown at 0, ground at 1. */
const PROFILE: readonly Point[] = [
  [0, 0], [0.02, 0.075], [0.06, 0.128], [0.12, 0.166], [0.2, 0.19], [0.29, 0.212], [0.38, 0.25], [0.48, 0.295],
  [0.6, 0.335], [0.74, 0.365], [0.87, 0.378], [0.94, 0.368], [0.98, 0.335], [1, 0.27],
];
export function halfWidth(y: number): number {
  if (y <= 0) return 0;
  for (let i = 1; i < PROFILE.length; i++) {
    const [y0, w0] = PROFILE[i - 1]!, [y1, w1] = PROFILE[i]!;
    if (y > y1) continue;
    const t = Math.max(0, (y - y0) / (y1 - y0));
    return w0 + (w1 - w0) * (i === 1 ? Math.sqrt(t) : t * t * (3 - 2 * t));
  }
  return 0;
}

/** Shoulder, elbow, hand. */
const ARMS: Record<NonNullable<Pose["arms"]>, readonly [Point, Point, Point]> = {
  knees: [[0.175, 0.375], [0.375, 0.62], [0.215, 0.8]],
  lap: [[0.175, 0.375], [0.375, 0.66], [0.055, 0.775]],
  back: [[0.175, 0.375], [0.345, 0.58], [0.4, 0.84]],
};

/** Stands him at (`cx`, `ground`), `height` pixels tall. Slow when large: draw once, keep the picture. */
export function drawYeti(c: CanvasRenderingContext2D, cx: number, ground: number, height: number, pose: Pose = {}) {
  const { palette: p = SNOW, lids = 1, gaze = 0, lean = 0, sweep = 0, arms = "knees", turn = 0, seed = 7, density = 1, wide = 1, eyes = true } = pose;
  const random = rng(seed), big = height > 300;
  const hairs = (height < 110 ? 0.35 : big ? 2.3 : 1) * density, thickness = big ? 0.62 : 1;
  const half = (y: number) => halfWidth(y) * wide;
  const X = (x: number, y: number) => cx + (x + lean * (1 - y) * (1 - y)) * height;
  const Y = (y: number) => ground - (1 - y) * height;
  const jitter = (size: number) => (random() - 0.5) * size;
  const tone = (light: number) => (light > 0.78 ? p.hi : light > 0.52 ? p.light : light > 0.27 ? p.mid : p.shade);
  const blob = (x: number, y: number, rx: number, ry: number, tilt = 0) => {
    c.beginPath();
    c.ellipse(X(x, y), Y(y), rx * height, ry * height, tilt, 0, 7);
    c.fill();
  };

  /** One tapered lock of fur, growing from (x, y) towards (dx, dy). */
  const lock = (x: number, y: number, dx: number, dy: number, length: number, width: number, color: string) => {
    const L = length * height, w = width * thickness * height, root = width * height * 2;
    const x0 = X(x, y), y0 = Y(y), px = -dy * w, py = dx * w;
    const x1 = x0 + dx * L + sweep * L * 0.9, y1 = y0 + dy * L * (1 - Math.abs(sweep) * 0.35);
    const mx = (x0 + x1) / 2 + sweep * L * 0.1, my = (y0 + y1) / 2;
    c.beginPath();
    c.moveTo(x0 - px * 0.2 - dx * root, y0 - py * 0.2 - dy * root);
    c.quadraticCurveTo(mx - px * 1.6, my - py * 1.6, x1, y1);
    c.quadraticCurveTo(mx + px * 1.6, my + py * 1.6, x0 + px * 0.2 - dx * root, y0 + py * 0.2 - dy * root);
    c.fillStyle = color;
    c.fill();
  };

  c.save();
  c.lineCap = c.lineJoin = "round";

  // Body
  c.beginPath();
  for (let i = 0; i <= 60; i++) c.lineTo(X(-half(i / 62), i / 62), Y(i / 62));
  for (let i = 60; i >= 0; i--) c.lineTo(X(half(i / 62), i / 62), Y(i / 62));
  c.closePath();
  const fill = c.createLinearGradient(X(-0.35, 0.5), Y(0.1), X(0.35, 0.5), Y(1));
  fill.addColorStop(0, p.light);
  fill.addColorStop(0.55, p.mid);
  fill.addColorStop(1, p.shade);
  c.fillStyle = fill;
  c.fill();

  // Feet
  c.fillStyle = p.skin;
  for (const side of [-1, 1]) blob(side * 0.175, 0.957, 0.078, 0.047, side * 0.08);

  // Coat, from the ground up so upper locks lie on top
  const spots = Array.from({ length: 1500 * hairs }, () => {
    const y = 0.955 * random(), u = random() * 2 - 1;
    return [u * Math.abs(u) ** -0.12 * half(y), y] as const;
  }).sort((a, b) => b[1] - a[1]);
  for (const [x, y] of spots) {
    if (y > 0.905 && Math.abs(Math.abs(x) - 0.175) < 0.07) continue; // leave the feet bare
    const u = x / (half(y) || 1), length = 0.075 * (0.7 + 0.6 * random());
    const light = 0.86 - 0.34 * y - 0.3 * (u * 0.8 + 0.1) - 0.22 * Math.abs(u) ** 3 + jitter(0.36), dx = u * 0.42 + jitter(0.22);
    lock(x, y, dx, Math.sqrt(1 - Math.min(0.8, dx * dx)), length * (y > 0.93 ? 0.5 : 1), 0.0052 * (0.7 + 0.6 * random()), tone(light));
  }
  for (let i = 0; i < 260 * hairs; i++) {
    const u = random() * 2 - 1, y = 0.925 + 0.03 * random();
    if (Math.abs(Math.abs(u * 0.37) - 0.175) < 0.075) continue;
    lock(u * 0.36, y, u * 0.35 + jitter(0.2), 1, 0.05 * (0.6 + 0.6 * random()) * (1 - Math.abs(u) * 0.3), 0.005, tone(0.42 - 0.2 * u + jitter(0.35)));
  }

  // Arms
  const [shoulder, elbow, hand] = ARMS[arms];
  const along = (t: number, i: 0 | 1) => (1 - t) ** 2 * shoulder[i] + 2 * t * (1 - t) * elbow[i] + t * t * hand[i];
  const slope = (t: number, i: 0 | 1) => 2 * (1 - t) * (elbow[i] - shoulder[i]) + 2 * t * (hand[i] - elbow[i]);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 130 * hairs; i++) {
      const t = 0.3 + 0.7 * random();
      lock(side * (along(t, 0) - 0.045 - 0.02 * random()), along(t, 1) + 0.045 + 0.02 * random(), -side * 0.1 + jitter(0.2), 1, 0.05, 0.005, p.shade);
    }
    c.fillStyle = p.skin;
    c.beginPath();
    c.ellipse(X(side * (hand[0] - 0.012), hand[1]), Y(hand[1] + 0.028), 0.043 * height, 0.034 * height, side * -0.35, 0, 7);
    c.fill();
    const strands = Array.from({ length: 520 * hairs }, () => [random(), random() * 2 - 1] as const).sort((a, b) => b[0] - a[0]);
    for (const [t, u] of strands) {
      const tx = slope(t, 0), ty = slope(t, 1), norm = Math.hypot(tx, ty) || 1;
      const w = 0.03 + 0.034 * Math.min(1, t * 2.6) - 0.018 * t;
      lock(
        side * (along(t, 0) - (ty / norm) * u * w), along(t, 1) + (tx / norm) * u * w,
        side * ((tx / norm) * 0.75 + jitter(0.25)), (ty / norm) * 0.75 + 0.35,
        (t > 0.9 ? 0.035 : 0.055) * (0.7 + 0.6 * random()), 0.005 * (0.7 + 0.6 * random()),
        tone(0.8 - 0.25 * t - (side > 0 ? 0.16 : 0) - u * 0.12 + jitter(0.3)),
      );
    }
  }

  // Face: small, high, dark, with fur over its rim
  const fx = turn * 0.05, fy = 0.222;
  c.fillStyle = p.skin;
  blob(fx, fy, 0.112, 0.075);
  for (let i = 0; i < 210 * hairs; i++) {
    const a = Math.PI * (1.04 + 0.92 * random()), r = 1.02 + 0.12 * random();
    lock(fx + Math.cos(a) * 0.112 * r, fy - 0.006 + Math.sin(a) * 0.078 * r, Math.cos(a) * -0.12 + jitter(0.25), 1, 0.034 * (0.6 + 0.7 * random()), 0.0046, tone(0.86 - 0.25 * Math.cos(a) + jitter(0.3)));
  }
  for (let i = 0; i < 230 * hairs; i++) {
    const a = Math.PI * (0.02 + 0.96 * random()), r = 0.94 + 0.2 * random();
    lock(fx + Math.cos(a) * 0.112 * r, fy + Math.sin(a) * 0.075 * r, Math.cos(a) * 0.5 + jitter(0.2), 0.9, 0.05 * (0.6 + 0.7 * random()), 0.005, tone(0.7 - 0.2 * Math.cos(a) + jitter(0.3)));
  }
  c.fillStyle = "#1f1a18";
  blob(fx + turn * 0.008, fy + 0.036, 0.0125, 0.0075);
  c.restore();
  if (eyes) drawEyes(c, cx + lean * (1 - fy) ** 2 * height, ground, height, { palette: p, open: 1 - lids, gaze: [gaze, 0.2], turn });
}

export interface Look {
  palette?: Palette;
  /** 0 is asleep, 1 is wide awake. */
  open?: number;
  /** Where he looks, from -1 to 1: right and down are positive. */
  gaze?: readonly [number, number];
  turn?: number;
}

export function drawEyes(c: CanvasRenderingContext2D, cx: number, ground: number, height: number, look: Look = {}) {
  const { palette: p = SNOW, open = 0, gaze = [0, 0.2], turn = 0 } = look;
  const w = 0.0195 * height, y = ground - 0.773 * height;
  const bottom = w * (0.68 + 0.62 * open), top = bottom - (w * 0.12 + bottom) * open ** 0.8;
  c.save();
  c.lineCap = "round";
  for (const side of [-1, 1]) {
    const x = cx + (turn * 0.056 + side * 0.045) * height;
    if (open > 0.04) {
      c.save();
      c.fillStyle = p.eye;
      c.beginPath();
      c.moveTo(x - w, y);
      c.quadraticCurveTo(x, y + top, x + w, y);
      c.quadraticCurveTo(x, y + bottom * 1.25, x - w, y);
      c.fill();
      c.clip();
      c.fillStyle = "#17120f";
      c.beginPath();
      c.arc(x + gaze[0] * w * 0.42, y + w * (0.24 + 0.16 * gaze[1]), w * 0.43, 0, 7);
      c.fill();
      c.restore();
    }
    if (open < 0.5) {
      c.globalAlpha = Math.min(1, (0.5 - open) * 4);
      c.strokeStyle = p.eye;
      c.lineWidth = Math.max(1, 0.0056 * height);
      c.beginPath();
      c.moveTo(x - w, y);
      c.quadraticCurveTo(x, y + bottom, x + w, y);
      c.stroke();
      c.globalAlpha = 1;
    }
  }
  c.restore();
}
