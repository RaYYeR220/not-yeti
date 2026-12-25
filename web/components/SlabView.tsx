"use client";
import { useEffect, useRef } from "react";
import { Slab } from "../art/slab.ts";

/** The held trade, drawn in its ice. `left` is the share of the wait that remains. */
export function SlabView({ label, left }: { label: string; left: number }) {
  const box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), slab = useRef<Slab | null>(null);
  const now = useRef(left);
  now.current = left;
  const ink = () => getComputedStyle(box.current!).getPropertyValue("--ink-rgb").trim() || "15,26,22";

  useEffect(() => {
    const s = slab.current = new Slab(canvas.current!);
    const layout = () => {
      if (!box.current) return; // the fonts can arrive after the card is gone
      const { width, height } = box.current.getBoundingClientRect();
      if (!width) return;
      s.layout(width, height, label, { ink: ink(), font: getComputedStyle(box.current).fontFamily });
      s.draw(now.current, ink());
    };
    const resize = new ResizeObserver(layout);
    resize.observe(box.current!);
    document.fonts.ready.then(layout);
    return () => resize.disconnect();
  }, [label]);
  useEffect(() => slab.current?.draw(left, ink()), [left]);

  return <div ref={box} className="slab"><canvas ref={canvas} role="img" aria-label={label} /></div>;
}
