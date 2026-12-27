"use client";
import { useEffect, useRef, useState } from "react";
import { countdown } from "../lib/words.ts";
import { SlabView } from "./SlabView.tsx";

const WAIT = 600_000, SHOWN = 24_000, PAUSE = 3_000;

/** A block from the app, melting faster than it would. */
export function Thaw({ label, reason }: { label: string; reason: string }) {
  const box = useRef<HTMLElement>(null), [left, setLeft] = useState(0.86);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let visible = true, age = 0.14 * SHOWN, last = performance.now();
    const seen = new IntersectionObserver(([e]) => { visible = e!.isIntersecting; });
    seen.observe(box.current!);
    const timer = setInterval(() => {
      const now = performance.now();
      if (visible) age = (age + now - last) % (SHOWN + PAUSE);
      last = now;
      setLeft(Math.max(0, 1 - age / SHOWN));
    }, 50);
    return () => { clearInterval(timer); seen.disconnect(); };
  }, []);
  return (
    <figure ref={box} className="card block thaw">
      <SlabView label={label} left={left} />
      <div className="block-head" aria-hidden="true">
        <p className="clock">{left > 0 ? <>Frozen <time>{countdown(left * WAIT)}</time></> : "Thawed. Still want it?"}</p>
        <p className="reasons">{reason}</p>
      </div>
      <figcaption>A real buy, 28 Dec 2024, 22:05 UTC. Not Yeti wasn't there, so it went through. The clock runs 25 times too fast.</figcaption>
    </figure>
  );
}
