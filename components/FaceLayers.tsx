"use client";
import { useEffect, useRef, useState } from "react";
import { projects, type Category } from "@/content/projects";
import portrait from "@/content/portrait-dots.json";

/* Ram's halftone profile, printed five times, once per discipline colour, stacked like a
   slightly misregistered print. Scroll or move the cursor and the prints fan out in 3D
   like a hand of cards: five versions of the same person. Point at a layer to bring it forward; click to see those projects. */

const FACE = portrait as [number, number, number, number][];
const LAYERS: { cat: Category; colour: string }[] = [
  { cat: "Product / UX", colour: "#fb4bb6" },
  { cat: "AI / Data", colour: "#9f49be" },
  { cat: "Creative Tech", colour: "#5dc1cf" },
  { cat: "Spatial / 3D", colour: "#f1bd04" },
  { cat: "Visual / Artwork", colour: "#ff3333" },
];

// One halftone face drawn once per colour, then moved as flat prints in 3D space.
function sprite(colour: string, px: number) {
  const c = document.createElement("canvas"); c.width = c.height = px;
  const g = c.getContext("2d")!; g.fillStyle = colour;
  const sc = px * 0.48;
  for (const [x, y, , s] of FACE) {
    const r = (0.2 + Math.pow(s, 1.15) * 2.5) * (px / 620);
    g.beginPath(); g.arc(px / 2 + x * sc, px / 2 - y * sc, r, 0, 6.283); g.fill();
  }
  return c;
}

export default function FaceLayers() {
  const wrap = useRef<HTMLElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const [hot, setHot] = useState<number | null>(null);
  const hotRef = useRef<number | null>(null);
  const pickRef = useRef<(i: number | null) => void>(() => {});
  const [split, setSplit] = useState(false);

  useEffect(() => {
    const canvas = cv.current!, el = wrap.current!, ctx = canvas.getContext("2d")!;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0, h = 0, dpr = 1, raf = 0, last = performance.now(), sprites: HTMLCanvasElement[] = [];
    let mx = 0, my = 0, tx = 0, ty = 0, open = 0, inside = false;
    const focus = LAYERS.map(() => 0);
    const size = () => {
      const b = canvas.getBoundingClientRect(); dpr = Math.min(devicePixelRatio || 1, 2); w = b.width; h = b.height;
      canvas.width = w * dpr; canvas.height = h * dpr;
      const px = Math.round(Math.min(w, h) * dpr);
      sprites = LAYERS.map((l) => sprite(l.colour, px));
    };
    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      const b = el.getBoundingClientRect();
      // as the section reaches the middle of the screen the prints fan out; the cursor opens them fully
      const mid = 1 - Math.min(1, Math.abs(b.top + b.height / 2 - innerHeight / 2) / (innerHeight * 0.8));
      const target = Math.max(inside ? 1 : 0, Math.min(1, Math.max(0, mid) * 1.4));
      open += (target - open) * Math.min(1, dt * 3.5);
      mx += (tx - mx) * Math.min(1, dt * 5); my += (ty - my) * Math.min(1, dt * 5);
      const hotI = hotRef.current;
      LAYERS.forEach((_, i) => { focus[i] += ((hotI === i ? 1 : 0) - focus[i]) * Math.min(1, dt * 8); });
      const idle = reduced ? 0 : Math.sin(now / 2200);
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height);
      const col = canvas.width / LAYERS.length;
      const S = Math.min(canvas.height * 0.92, col * ((w < 760 ? 1.9 : 1.1) + (1 - open) * 1.6)), cx = canvas.width / 2, cy = canvas.height / 2;
      ctx.globalCompositeOperation = "multiply";
      // back to front; a print fans to its own side and tilts away like a card in 3D
      const order = LAYERS.map((_, i) => i).sort((a, b2) => focus[a] - focus[b2]);
      for (const i of order) {
        const k = i - 2;                       // -2 … 2
        // fanned, each print sits above its own label column
        const x = cx + k * col * open + mx * 0.02 * S + (reduced ? 0 : idle * 2 * k);
        const y = cy + (my * 0.03 * k + Math.abs(k) * open * 0.015) * S - focus[i] * 0.02 * S;
        const turn = k * open * 0.28 + mx * 0.3 * (1 - open * 0.4);          // radians around the vertical axis
        const sx = Math.cos(turn) * (1 - Math.abs(k) * 0.05 * open) * (1 + focus[i] * 0.06);
        const skew = Math.sin(turn) * 0.12;
        // misregistered when closed, like a five-colour print slightly off
        const mis = (1 - open) * 0.006 * S;
        const dim = hotI === null ? 0.92 : 0.18 + focus[i] * 0.82;
        ctx.globalAlpha = dim;
        ctx.setTransform(sx, skew, 0, 1 + focus[i] * 0.06, x + Math.cos(i * 1.3) * mis, y + Math.sin(i * 1.3) * mis);
        ctx.drawImage(sprites[i], -S / 2, -S / 2, S, S);
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = 1;
      const s2 = open > 0.35;
      setSplit((v) => (v === s2 ? v : s2));
      raf = requestAnimationFrame(frame);
    };
    const move = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect(); tx = ((e.clientX - r.left) / r.width - 0.5) * 2; ty = ((e.clientY - r.top) / r.height - 0.5) * 2; inside = true;
      // pointing at a print highlights it
      if (open > 0.6) { const i = Math.max(0, Math.min(LAYERS.length - 1, Math.floor(((e.clientX - r.left) / r.width) * LAYERS.length))); if (hotRef.current !== i) pickRef.current(i); }
    };
    const leave = () => { inside = false; tx = ty = 0; pickRef.current(null); };
    size(); raf = requestAnimationFrame(frame);
    addEventListener("resize", size);
    canvas.addEventListener("pointermove", move); canvas.addEventListener("pointerleave", leave);
    const io = new IntersectionObserver(([en]) => {
      if (en.isIntersecting) { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } }
      else { cancelAnimationFrame(raf); raf = 0; }
    });
    io.observe(el);
    return () => { cancelAnimationFrame(raf); removeEventListener("resize", size); io.disconnect(); };
  }, []);

  const pick = (i: number | null) => { hotRef.current = i; setHot(i); };
  pickRef.current = pick;
  const seeWork = (cat: Category) => {
    window.dispatchEvent(new CustomEvent("work-filter", { detail: cat }));
    document.getElementById("work")?.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <section ref={wrap} className={`facelayers${split ? " split" : ""}`} aria-label="Five kinds of work">
      <canvas ref={cv} className="fl-canvas" aria-hidden onClick={() => hot !== null && seeWork(LAYERS[hot].cat)} style={{ cursor: hot !== null ? "pointer" : "default" }} />
      <ul className="fl-keys">
        {LAYERS.map((l, i) => {
          const n = projects.filter((p) => p.category === l.cat).length;
          return (
            <li key={l.cat} style={{ ["--lc" as string]: l.colour }}>
              <button onMouseEnter={() => pick(i)} onMouseLeave={() => pick(null)} onFocus={() => pick(i)} onBlur={() => pick(null)} onClick={() => seeWork(l.cat)} className={hot === i ? "on" : ""}>
                <span className="fl-dot" aria-hidden />
                <span className="display">{l.cat.toLowerCase()}</span>
                <span className="fl-n">{n}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
