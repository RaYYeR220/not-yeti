"use client";
import { useEffect, useRef } from "react";
import { Herd } from "../art/herd.ts";
import type { Buyer } from "../lib/crowd.ts";

const two = (n: number) => String(n).padStart(2, "0");

/** The front page's picture: 800 real wallets, two real days, over and over. */
export function Crowd({ people, from, span, children }: { people: Buyer[]; from: string; span: number; children: React.ReactNode }) {
  const canvas = useRef<HTMLCanvasElement>(null), hero = useRef<HTMLElement>(null), copy = useRef<HTMLDivElement>(null);
  const tag = useRef<HTMLParagraphElement>(null), clock = useRef<HTMLElement>(null), count = useRef<HTMLElement>(null);
  const hotCount = people.filter((p) => p.hot.length).length;

  useEffect(() => {
    const view = canvas.current!, herd = new Herd(view, people, span), start = Date.parse(from);
    const still = matchMedia("(prefers-reduced-motion: reduce)");
    let time = 0, last = 0, request = 0, visible = true, width = 0, height = 0, copyBottom = 0;

    const layout = () => {
      if (!hero.current || !copy.current) return;
      const top = hero.current.getBoundingClientRect().top;
      const next = [view.clientWidth, view.clientHeight, copy.current.getBoundingClientRect().bottom - top] as const;
      if (next[0] === width && next[1] === height && next[2] === copyBottom) return;
      [width, height, copyBottom] = next;
      herd.layout(width, height, copyBottom);
      paint();
      view.classList.add("ready");
    };
    const paint = () => {
      const { at, hot, label } = herd.draw(time), when = new Date(start + at * 1_000), box = tag.current!;
      write(clock.current!, `${when.getUTCDate()} Dec ${two(when.getUTCHours())}:${two(when.getUTCMinutes())}`);
      write(count.current!, String(hot));
      box.classList.toggle("on", !!label);
      if (!label) return;
      const { who, x, top, mark } = label;
      write(box.firstElementChild!, who.label);
      write(box.lastElementChild!, who.hot.length ? "would have been frozen" : "stayed calm");
      box.classList.toggle("calm", !who.hot.length);
      const w = box.offsetWidth, left = Math.max(12, Math.min(width - w - 12, x - w * mark));
      const under = width <= 760 || Math.abs(left + w / 2 - width / 2) < 390 ? copyBottom + 8 : 84;
      box.style.transform = `translate(${Math.round(left)}px,${Math.round(Math.max(under, top - box.offsetHeight))}px)`;
    };
    const tick = (ms: number) => {
      request = requestAnimationFrame(tick);
      const step = Math.min(0.1, (ms - last) / 1_000);
      last = ms;
      if (!visible || still.matches || !width) return;
      time += step;
      paint();
    };
    const point = (e: PointerEvent) => {
      const box = view.getBoundingClientRect();
      herd.point([e.clientX - box.left, e.clientY - box.top]);
      if (still.matches) paint();
    };
    const leave = () => { herd.point(null); if (still.matches) paint(); };

    const resize = new ResizeObserver(layout), seen = new IntersectionObserver(([e]) => { visible = e!.isIntersecting; });
    // The headline's font decides where the valley starts, so it comes first.
    document.fonts.ready.then(() => {
      if (!copy.current) return;
      resize.observe(view);
      resize.observe(copy.current);
    });
    seen.observe(view);
    view.addEventListener("pointermove", point);
    view.addEventListener("pointerdown", point);
    view.addEventListener("pointerleave", leave);
    request = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(request);
      resize.disconnect();
      seen.disconnect();
      view.removeEventListener("pointermove", point);
      view.removeEventListener("pointerdown", point);
      view.removeEventListener("pointerleave", leave);
    };
  }, [people, from, span]);

  return (
    <section ref={hero} className="hero">
      <canvas ref={canvas} role="img" aria-label={`${people.length} small yetis in a snowy valley, one for every wallet that bought LOFI. ${hotCount} of them stand in blocks of rose ice.`} />
      <div ref={copy} className="hero-copy">{children}</div>
      <p ref={tag} className="tag" aria-hidden="true"><b /><span /></p>
      <div className="hero-foot">
        <div className="wide">
          <p>Real LOFI buys, 27–28 Dec 2024, sped up. One yeti per wallet, likely bots left out. In ice: would have been frozen. The ice is shown longer than ten minutes.</p>
          <span aria-hidden="true"><b ref={clock}>28 Dec 22:06</b> UTC</span><span aria-hidden="true"><b ref={count}>{hotCount}</b> ran hot</span>
        </div>
      </div>
    </section>
  );
}

const write = (el: Element, text: string) => { if (el.textContent !== text) el.textContent = text; };
