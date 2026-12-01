"use client";
import { useEffect, useRef, useState } from "react";
import { projects, type Category } from "@/content/projects";
import portrait from "@/content/portrait-dots.json";

/* Ram's halftone profile in the centre, in 3D dots, turning with the cursor. Below it the
   word changes by itself through the five kinds of work, and the face takes each colour.
   Behind it, "multidisciplinary" is cross-stitched into the page, stitch by stitch. */

const FACE = portrait as [number, number, number, number][];
const WORDS: { cat: Category; colour: string }[] = [
  { cat: "Product / UX", colour: "#fb4bb6" },
  { cat: "AI / Data", colour: "#9f49be" },
  { cat: "Creative Tech", colour: "#5dc1cf" },
  { cat: "Spatial / 3D", colour: "#e0aa00" },
  { cat: "Visual / Artwork", colour: "#ff3333" },
];
const BLUE = "#2e37fe";
const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

function stitchText(canvas: HTMLCanvasElement, word: string, reduced: boolean) {
  const b = canvas.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = b.width * dpr; canvas.height = b.height * dpr;
  const g = canvas.getContext("2d")!;
  // rasterise the word on a coarse grid; each filled cell becomes one cross stitch
  const cols = b.width < 700 ? 60 : 104;
  const cell = canvas.width / cols, rows = Math.floor(canvas.height / cell);
  const t = document.createElement("canvas"); t.width = cols; t.height = rows;
  const tg = t.getContext("2d", { willReadFrequently: true })!;
  tg.fillStyle = "#000"; tg.textAlign = "center"; tg.textBaseline = "middle";
  const lines = [word.slice(0, 5), word.slice(5)];
  let fs = rows;
  tg.font = `${fs}px Anton, Impact, sans-serif`;
  const widest = Math.max(...lines.map((l) => tg.measureText(l).width));
  fs = Math.min(rows / lines.length * 0.95, fs * (cols * 0.96) / widest);
  tg.font = `${fs}px Anton, Impact, sans-serif`;
  lines.forEach((l, i) => tg.fillText(l, cols / 2, rows / 2 + (i - (lines.length - 1) / 2) * fs * 1.02));
  const d = tg.getImageData(0, 0, cols, rows).data;
  const cells: [number, number][] = [];
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (d[(y * cols + x) * 4 + 3] > 110) cells.push([x, y]);
  // stitch order: row by row like real cross stitch, left to right
  let i = 0, raf = 0;
  const thread = "rgba(46, 55, 254, 0.16)", shade = "rgba(46, 55, 254, 0.26)";
  const one = ([x, y]: [number, number]) => {
    const px = x * cell, py = y * cell, m = cell * 0.18;
    g.lineCap = "round"; g.lineWidth = cell * 0.2;
    g.strokeStyle = thread; g.beginPath(); g.moveTo(px + m, py + cell - m); g.lineTo(px + cell - m, py + m); g.stroke();
    g.strokeStyle = shade; g.beginPath(); g.moveTo(px + m, py + m); g.lineTo(px + cell - m, py + cell - m); g.stroke();
  };
  if (reduced) { cells.forEach(one); return () => {}; }
  const t0 = performance.now(); // stitched in over about 2.5 seconds, whatever the frame rate
  const step = (now: number) => { const upto = Math.min(cells.length, Math.ceil(((now - t0) / 2500) * cells.length)); while (i < upto) one(cells[i++]); if (i < cells.length) raf = requestAnimationFrame(step); };
  raf = requestAnimationFrame(step);
  return () => cancelAnimationFrame(raf);
}

export default function FaceHero() {
  const wrap = useRef<HTMLElement>(null);
  const face = useRef<HTMLCanvasElement>(null);
  const bg = useRef<HTMLCanvasElement>(null);
  const [n, setN] = useState(0);
  const nRef = useRef(0); nRef.current = n;
  const pause = useRef(false);

  // the word changes on its own
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const id = setInterval(() => { if (!pause.current) setN((v) => (v + 1) % WORDS.length); }, 2400);
    return () => clearInterval(id);
  }, []);

  // cross-stitched background, stitched in when the section first comes into view
  useEffect(() => {
    const c = bg.current!, reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let stop = () => {};
    let started = false;
    const go = () => { stop(); stop = stitchText(c, "multidisciplinary", reduced || started); started = true; };
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting && !started) { document.fonts.ready.then(go); io.disconnect(); } }, { threshold: 0.3 });
    io.observe(c);
    const onResize = () => { if (started) go(); };
    addEventListener("resize", onResize);
    return () => { stop(); io.disconnect(); removeEventListener("resize", onResize); };
  }, []);

  // the 3D dotted face
  useEffect(() => {
    const canvas = face.current!, el = wrap.current!, ctx = canvas.getContext("2d")!;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0, h = 0, dpr = 1, raf = 0, last = performance.now();
    let mx = 0, my = 0, tx = 0, ty = 0, colour = hex(BLUE), pulse = 0, lastN = -1;
    const size = () => { const b = canvas.getBoundingClientRect(); dpr = Math.min(devicePixelRatio || 1, 2); w = b.width; h = b.height; canvas.width = w * dpr; canvas.height = h * dpr; };
    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      mx += (tx - mx) * Math.min(1, dt * 4); my += (ty - my) * Math.min(1, dt * 4);
      if (nRef.current !== lastN) { lastN = nRef.current; pulse = 1; }
      pulse = Math.max(0, pulse - dt * 1.6);
      const target = hex(WORDS[nRef.current].colour);
      colour = colour.map((v, k) => v + (target[k] - v) * Math.min(1, dt * 3));
      const idle = reduced ? 0 : Math.sin(now / 3000) * 0.18;
      const ry = mx * 0.55 + idle, rx = -my * 0.3;
      const cs = Math.cos(ry), sn = Math.sin(ry), cx2 = Math.cos(rx), sx = Math.sin(rx);
      const sc = Math.min(w, h) * 0.46, cx = w / 2, cy = h / 2;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = `rgb(${colour.map(Math.round).join(",")})`;
      // each change sends a ripple through the dots, front to back
      const wave = (1 - pulse) * 2.4 - 0.9;
      for (let k = 0; k < FACE.length; k++) {
        const [x, y, z0, s] = FACE[k];
        const z = z0 * 0.6;
        const near = pulse > 0 ? Math.max(0, 1 - Math.abs(x + 0.2 - wave) * 3) * pulse : 0;
        const zz = z + near * 0.22;
        const X = x * cs + zz * sn, Z = -x * sn + zz * cs;
        const Y = y * cx2 - Z * sx, Z2 = y * sx + Z * cx2;
        const p = 2.8 / (2.8 + Z2);
        const r = Math.max(0.35, (0.2 + Math.pow(s, 1.2) * 2.3) * p * (sc / 300) * (1 + near * 0.6));
        ctx.globalAlpha = Math.max(0.55, Math.min(1, 0.95 - Z2 * 0.3));
        ctx.beginPath(); ctx.arc(cx + X * sc * p, cy - Y * sc * p, r, 0, 6.283); ctx.fill();
      }
      ctx.globalAlpha = 1;
      raf = requestAnimationFrame(frame);
    };
    const move = (e: PointerEvent) => { const b = el.getBoundingClientRect(); tx = ((e.clientX - b.left) / b.width - 0.5) * 2; ty = ((e.clientY - b.top) / b.height - 0.5) * 2; };
    const leave = () => { tx = ty = 0; };
    size(); raf = requestAnimationFrame(frame);
    addEventListener("resize", size); el.addEventListener("pointermove", move); el.addEventListener("pointerleave", leave);
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } }
      else { cancelAnimationFrame(raf); raf = 0; }
    });
    io.observe(el);
    return () => { cancelAnimationFrame(raf); removeEventListener("resize", size); io.disconnect(); };
  }, []);

  const wd = WORDS[n];
  const count = projects.filter((p) => p.category === wd.cat).length;
  const seeWork = () => {
    window.dispatchEvent(new CustomEvent("work-filter", { detail: wd.cat }));
    document.getElementById("work")?.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <section ref={wrap} className="facehero" aria-label="What I work on" onMouseEnter={() => (pause.current = false)}>
      <canvas ref={bg} className="fh-bg" aria-hidden />
      <canvas ref={face} className="fh-face" aria-hidden />
      <div className="fh-word" style={{ ["--wc" as string]: wd.colour }} onMouseEnter={() => (pause.current = true)} onMouseLeave={() => (pause.current = false)}>
        <button className="fh-btn" onClick={seeWork} aria-live="polite">
          <span key={n} className="display fh-label">
            {wd.cat.toLowerCase().split("").map((ch, i) => (
              <span key={i} style={{ animationDelay: `${i * 0.025}s` }}>{ch === " " ? "\u00a0" : ch}</span>
            ))}
          </span>
          <span className="fh-count">{count} project{count === 1 ? "" : "s"} →</span>
        </button>
      </div>
    </section>
  );
}
