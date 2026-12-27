"use client";
import { useEffect, useRef } from "react";
import { drawEyes, drawYeti } from "../art/yeti.ts";

const WIDTH = 150, HEIGHT = 132, TALL = 122;

/** He sits on the card and sleeps. When you run hot he wakes up and keeps an eye on you. */
export function Lofi({ awake }: { awake: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null), wanted = useRef(awake);
  wanted.current = awake;

  useEffect(() => {
    const view = canvas.current!, c = view.getContext("2d")!, density = Math.max(1.5, Math.min(2, devicePixelRatio || 1));
    const still = matchMedia("(prefers-reduced-motion: reduce)"), body = document.createElement("canvas");
    view.width = body.width = WIDTH * density;
    view.height = body.height = HEIGHT * density;
    drawYeti(body.getContext("2d")!, body.width / 2, (HEIGHT - 2) * density, TALL * density, { seed: 11, arms: "lap", eyes: false, density: 1.2 });

    let open = wanted.current ? 0.8 : 0, request = 0, drawn = "";
    const gaze: [number, number] = [-0.8, 0.3], target: [number, number] = [-0.8, 0.3];
    const look = (e: PointerEvent) => {
      const box = view.getBoundingClientRect(), clamp = (v: number) => Math.max(-1, Math.min(1, v));
      target[0] = clamp((e.clientX - box.left - WIDTH / 2) / 260);
      target[1] = clamp((e.clientY - box.top - 30) / 260);
    };
    const paint = (ms: number) => {
      request = requestAnimationFrame(paint);
      const goal = wanted.current ? 0.8 : 0;
      open = still.matches ? goal : open + (goal - open) * 0.06;
      for (const i of [0, 1] as const) gaze[i] += (target[i] - gaze[i]) * (still.matches ? 1 : 0.12);
      const blink = wanted.current && !still.matches && ms % 4_300 < 130, breath = still.matches ? 1 : 1 + Math.sin(ms / 950) * 0.006;
      const next = [blink, open.toFixed(3), breath.toFixed(4), gaze[0].toFixed(2), gaze[1].toFixed(2)].join();
      if (next === drawn) return;
      drawn = next;
      c.setTransform(density, 0, 0, density, 0, 0);
      c.clearRect(0, 0, WIDTH, HEIGHT);
      c.translate(WIDTH / 2, HEIGHT - 2);
      c.scale(1, breath);
      c.drawImage(body, -WIDTH / 2, 2 - HEIGHT, WIDTH, HEIGHT);
      drawEyes(c, 0, 0, TALL, { open: blink ? 0 : open, gaze });
    };
    request = requestAnimationFrame(paint);
    addEventListener("pointermove", look);
    return () => { cancelAnimationFrame(request); removeEventListener("pointermove", look); };
  }, []);
  return <canvas ref={canvas} className="lofi" role="img" aria-label={awake ? "Lofi is awake and watching you" : "Lofi is asleep"} />;
}
