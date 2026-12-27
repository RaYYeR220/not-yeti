/** Rose ice, the same everywhere: around a yeti, a trade or nothing at all. */
export const ROSE = "255,143,163", FROST = "255,240,238";

/** A block standing on `ground`, `height` tall at full size. `left` is how much of it hasn't melted. */
export function drawBlock(c: CanvasRenderingContext2D, cx: number, ground: number, width: number, height: number, left = 1) {
  if (left <= 0.01) return;
  const depth = width * 0.163, x = cx - width / 2 - depth * 0.3, right = x + width, top = ground - height * left, rise = depth * 0.55;
  const small = width < 37, rose = (a: number) => `rgba(${ROSE},${a})`, white = (a: number) => `rgba(${FROST},${a})`;
  const face = (color: string, ...points: [number, number][]) => {
    c.fillStyle = color;
    c.beginPath();
    for (const p of points) c.lineTo(...p);
    c.fill();
  };
  face(rose(0.3), [right, top], [right + depth, top - rise], [right + depth, ground - rise], [right, ground]);
  face(rose(0.5), [x, top], [x + depth, top - rise], [right + depth, top - rise], [right, top]);
  c.fillStyle = rose(small ? 0.14 : 0.1);
  c.fillRect(x, top, width, ground - top);

  if (!small) {
    const edges = c.createLinearGradient(x, 0, right, 0);
    edges.addColorStop(0, rose(0.42));
    edges.addColorStop(0.12, rose(0));
    edges.addColorStop(0.88, rose(0));
    edges.addColorStop(1, rose(0.34));
    c.fillStyle = edges;
    c.fillRect(x, top, width, ground - top);
    c.save();
    c.beginPath();
    c.rect(x, top, width, ground - top);
    c.clip();
    const full = ground - height;
    face(white(0.13), [x + width * 0.13, full], [x + width * 0.27, full], [x + width * 0.05, ground], [x - width * 0.09, ground]);
    c.strokeStyle = white(0.5);
    c.lineWidth = 0.8;
    for (const at of [0.36, 0.66]) {
      c.beginPath();
      c.moveTo(x, full + height * at + width * 0.06);
      c.lineTo(right, full + height * at - width * 0.06);
      c.stroke();
    }
    c.restore();
  }

  const line = width > 83 ? 1.1 : small ? 0.8 : 0.9;
  c.strokeStyle = `rgb(${ROSE})`;
  c.lineWidth = line;
  c.beginPath();
  c.rect(x, top, width, ground - top);
  c.moveTo(x, top);
  c.lineTo(x + depth, top - rise);
  c.lineTo(right + depth, top - rise);
  c.lineTo(right, top);
  c.moveTo(right + depth, top - rise);
  c.lineTo(right + depth, ground - rise);
  c.lineTo(right, ground);
  c.stroke();
  c.strokeStyle = white(0.95);
  c.lineWidth = line * 1.15;
  c.beginPath();
  c.moveTo(x, top);
  c.lineTo(right, top);
  c.stroke();
}
