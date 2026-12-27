import { FROST, ROSE } from "./ice.ts";
import { rng } from "./yeti.ts";

/** Where the fractures run through a slab, top to bottom. */
const CUTS = [[0.235, 0.19], [0.46, 0.53], [0.79, 0.735]] as const;
const BEND = [2.5, -2.5, 3, -2];

export interface SlabTheme { ink: string; font: string }

/** A trade sealed in ice. The ice is the clock: `left` is the share of the wait that remains. */
export class Slab {
  readonly #canvas: HTMLCanvasElement;
  readonly #density: number;
  #width = 0;
  #height = 0;
  #ice!: HTMLCanvasElement;
  #label!: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.#canvas = canvas;
    this.#density = Math.max(1.5, Math.min(2, devicePixelRatio || 1));
  }

  layout(width: number, height: number, label: string, t: SlabTheme) {
    [this.#width, this.#height] = [width, height];
    this.#canvas.width = width * this.#density;
    this.#canvas.height = height * this.#density;
    this.#ice = this.#layer((c) => ice(c, width, height));
    this.#label = this.#layer((c) => {
      let size = Math.min(height * 0.42, 30);
      c.font = `500 ${size}px ${t.font}`;
      size *= Math.min(1, (width - height * 0.5) / c.measureText(label).width);
      c.font = `500 ${size}px ${t.font}`;
      c.fillStyle = `rgb(${t.ink})`;
      c.textBaseline = "middle";
      c.fillText(label, height * 0.26, height * 0.52);
    });
  }

  draw(left: number, ink: string) {
    const [w, h, d] = [this.#width, this.#height, this.#density], c = this.#canvas.getContext("2d")!;
    if (!w) return;
    c.setTransform(d, 0, 0, d, 0, 0);
    c.clearRect(0, 0, w, h);
    const edge = Math.max(0, Math.min(1, left)) * (w - 1);

    // The floor it melts along
    c.strokeStyle = `rgba(${ink},.2)`;
    c.lineWidth = 1;
    c.strokeRect(0.5, 0.5, w - 1, h - 1);

    this.#clip([[edge, 0], [w, 0], [w, h], [edge, h]], () => c.drawImage(this.#label, 0, 0, w, h));
    if (edge < 1.5) return;
    this.#clip([[0, 0], [edge, 0], [edge, h], [0, h]], () => {
      // Behind each fracture the label sits a little off
      for (let i = 0; i <= CUTS.length; i++) {
        const [a0, a1] = CUTS[i - 1] ?? [-0.1, -0.1], [b0, b1] = CUTS[i] ?? [1.1, 1.1];
        this.#clip([[w * a0, 0], [w * b0, 0], [w * b1, h], [w * a1, h]], () => c.drawImage(this.#label, BEND[i]! * 0.5, BEND[i]! * 0.5, w, h));
      }
      c.drawImage(this.#ice, 0, 0, w, h);
    });
    c.strokeStyle = `rgb(${ROSE})`;
    c.lineWidth = 1.25;
    c.strokeRect(0.6, 0.6, edge - 0.6, h - 1.2);
    c.strokeStyle = `rgba(${FROST},.95)`;
    c.beginPath();
    c.moveTo(0, 0.6);
    c.lineTo(edge, 0.6);
    c.stroke();
  }

  #layer(paint: (c: CanvasRenderingContext2D) => void) {
    const canvas = document.createElement("canvas");
    canvas.width = this.#canvas.width;
    canvas.height = this.#canvas.height;
    const c = canvas.getContext("2d")!;
    c.scale(this.#density, this.#density);
    paint(c);
    return canvas;
  }

  #clip(points: [number, number][], paint: () => void) {
    const c = this.#canvas.getContext("2d")!;
    c.save();
    c.beginPath();
    for (const [x, y] of points) c.lineTo(x, y);
    c.clip();
    paint();
    c.restore();
  }
}

function ice(c: CanvasRenderingContext2D, w: number, h: number) {
  const random = rng(23), white = (a: number) => `rgba(${FROST},${a})`;
  const sheen = c.createLinearGradient(0, 0, 0, h);
  sheen.addColorStop(0, `rgba(${ROSE},.42)`);
  sheen.addColorStop(0.45, `rgba(${ROSE},.16)`);
  sheen.addColorStop(1, `rgba(${ROSE},.34)`);
  c.fillStyle = sheen;
  c.fillRect(0, 0, w, h);
  c.lineCap = "round";
  const line = (color: string, width: number, ...points: [number, number][]) => {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.beginPath();
    for (const [x, y] of points) c.lineTo(x, y);
    c.stroke();
  };
  for (const [top, bottom] of CUTS) {
    line("rgba(25,21,18,.5)", 1, [w * top + 1.2, 0], [w * bottom + 1.2, h]);
    line(white(0.75), 0.9, [w * top, 0], [w * bottom, h]);
  }
  for (let i = 0; i < 9; i++) {
    const down = random() > 0.5, y = down ? 0 : h, way = down ? 1 : -1, x = w * random();
    const x1 = x + (random() - 0.5) * 46, y1 = y + way * h * (0.2 + 0.25 * random());
    line(white(0.3), 0.8, [x, y], [x1, y1], [x1 + (random() - 0.5) * 60, y1 + way * h * (0.1 + 0.3 * random())]);
  }
  for (let i = 0; i < 46; i++) {
    const size = 0.7 + random() * random() * 2.4;
    c.beginPath();
    c.ellipse(w * random(), h * (0.55 + 0.42 * Math.sqrt(random())), size * 1.5, size * 0.75, 0, 0, 7);
    c.strokeStyle = white(0.4);
    c.lineWidth = 0.7;
    c.stroke();
    c.fillStyle = white(0.14);
    c.fill();
  }
}
