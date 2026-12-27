"use client";
import { useEffect, useRef } from "react";
import { drawBlock } from "../art/ice.ts";
import { drawYeti } from "../art/yeti.ts";

/** Lofi himself, frozen for a very long time. */
export function Sleeper() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const view = canvas.current!;
    const paint = () => {
      const density = Math.min(2, devicePixelRatio || 1), { clientWidth: w, clientHeight: h } = view, c = view.getContext("2d")!;
      if (!w) return;
      view.width = w * density;
      view.height = h * density;
      c.scale(density, density);
      const tall = h * 0.78, ground = h - 6;
      drawYeti(c, w / 2, ground - tall * 0.03, tall, { arms: "lap", seed: 11, density: tall * density > 300 ? 1 : 1.5 });
      drawBlock(c, w / 2, ground, tall * 0.96, tall * 1.16);
    };
    const resize = new ResizeObserver(paint);
    resize.observe(view);
    return () => resize.disconnect();
  }, []);
  return <canvas ref={canvas} className="sleeper" role="img" aria-label="Lofi asleep in a block of rose ice" />;
}
