"use client";
import { useEffect, useRef, useState } from "react";
import type { Category } from "@/content/projects";
import portrait from "@/content/portrait-dots.json";

/* One cloud of halftone dots: my face, then it re-forms into each kind of work I do
   (product / ux, ai / data, ...), then back to my face, on a loop. No scrolling needed. */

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

type Shape = { x: Float32Array; y: Float32Array; z: Float32Array; s: Float32Array };
const N = FACE.length;
const HOLD_FACE = 1100, HOLD_WORD = 900, MORPH = 1250;

function faceShape(): Shape {
  const idx = FACE.map((_, i) => i).sort((a, b) => FACE[a][0] + FACE[a][1] * 0.3 - (FACE[b][0] + FACE[b][1] * 0.3));
  const sh = { x: new Float32Array(N), y: new Float32Array(N), z: new Float32Array(N), s: new Float32Array(N) };
  idx.forEach((j, i) => { const [x, y, z, s] = FACE[j]; sh.x[i] = x; sh.y[i] = y; sh.z[i] = z * 1.25; sh.s[i] = s; });
  return sh;
}

// the word as N dots on a grid, in the same units as the face (half-width `hw`)
function wordShape(cat: string, hw: number): Shape {
  const lines = cat.toLowerCase().split(/ \/ | /);
  const W = 1000, H = 640, c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.textAlign = "center"; g.textBaseline = "middle";
  let fs = 300; g.font = `${fs}px Anton, Impact, sans-serif`;
  const widest = Math.max(...lines.map((l) => g.measureText(l).width));
  fs = Math.min(fs * (W * 0.98) / widest, (H * 0.9) / lines.length);
  g.font = `${fs}px Anton, Impact, sans-serif`;
  lines.forEach((l, i) => g.fillText(l, W / 2, H / 2 + (i - (lines.length - 1) / 2) * fs * 1.0));
  const d = g.getImageData(0, 0, W, H).data;
  let area = 0; for (let i = 3; i < d.length; i += 16) if (d[i] > 128) area += 4;
  const step = Math.max(2, Math.sqrt(area / N));
  const pts: [number, number][] = [];
  for (let y = 0; y < H; y += step) for (let x = (Math.round(y / step) % 2) * step / 2; x < W; x += step)
    if (d[(Math.floor(y) * W + Math.floor(x)) * 4 + 3] > 128) pts.push([x, y]);
  while (pts.length > N) pts.splice(Math.floor(Math.random() * pts.length), 1);
  while (pts.length < N) { const p = pts[Math.floor(Math.random() * pts.length)]; pts.push([p[0] + (Math.random() - 0.5) * step * 0.5, p[1] + (Math.random() - 0.5) * step * 0.5]); }
  pts.sort((a, b) => a[0] - b[0] + (a[1] - b[1]) * 0.3 * (W / H));
  const k = (2 * hw) / W, sh = { x: new Float32Array(N), y: new Float32Array(N), z: new Float32Array(N), s: new Float32Array(N) };
  pts.forEach(([x, y], i) => { sh.x[i] = (x - W / 2) * k; sh.y[i] = -(y - H / 2) * k; sh.z[i] = Math.random() * 0.12; sh.s[i] = 0.8 + Math.random() * 0.15; });
  return sh;
}
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export default function FaceHero() {
  const wrap = useRef<HTMLElement>(null);
  const face = useRef<HTMLCanvasElement>(null);
  const [n, setN] = useState(-1); // -1 = face, 0..4 = a word

  // one cloud of dots: my face, then each word, then my face again, on a loop
  useEffect(() => {
    const canvas = face.current!, el = wrap.current!, ctx = canvas.getContext("2d")!;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0, h = 0, dpr = 1, raf = 0, last = performance.now(), alive = true;
    let mx = 0, my = 0, tx = 0, ty = 0, colour = hex(BLUE);
    const shapes: Shape[] = [faceShape()];
    const seq = [0, 1, 2, 3, 4, 5]; // 0 = face
    let at = 0, from = shapes[0], to = shapes[0], phaseStart = performance.now(), morphing = false, held = 0;
    const delay = new Float32Array(N).map(() => Math.random() * 0.12);
    const ph = new Float32Array(N).map(() => Math.random() * 6.283), fr = new Float32Array(N).map(() => 0.6 + Math.random() * 0.8);
    // where each dot sits on the double helix the shapes pass through
    const hu = new Float32Array(N).map((_, i) => (i * 0.6180339) % 1);
    const rung = new Uint8Array(N).map((_, i) => (i % 5 === 0 ? 1 : 0));
    const buildWords = () => { const hw = Math.min(1.25, (w / 2) / (Math.min(w, h) * 0.46) * 0.92); for (let k = 0; k < 5; k++) shapes[k + 1] = wordShape(WORDS[k].cat, hw); };
    const size = () => { const b = canvas.getBoundingClientRect(); dpr = Math.min(devicePixelRatio || 1, 2); w = b.width; h = b.height; canvas.width = w * dpr; canvas.height = h * dpr; if (shapes.length > 1) buildWords(); };
    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      mx += (tx - mx) * Math.min(1, dt * 4); my += (ty - my) * Math.min(1, dt * 4);
      // advance the loop
      if (shapes.length > 1 && !reduced) {
        if (!morphing) {
          held += dt * 1000;
          if (held > (seq[at] === 0 ? HOLD_FACE : HOLD_WORD)) {
            at = (at + 1) % seq.length; from = to; to = shapes[seq[at]]; morphing = true; phaseStart = now; held = 0;
            setN(seq[at] - 1);
          }
        } else if (now - phaseStart > MORPH * 1.2) { morphing = false; from = to; }
      }
      const target = hex(seq[at] === 0 ? BLUE : WORDS[seq[at] - 1].colour);
      colour = colour.map((v, k) => v + (target[k] - v) * Math.min(1, dt * 3));
      const idle = reduced ? 0 : Math.sin(now / 2400) * (seq[at] === 0 ? 0.42 : 0.16);
      const ry = mx * 0.5 + idle, rx = -my * 0.28;
      const cs = Math.cos(ry), sn = Math.sin(ry), cx2 = Math.cos(rx), sx = Math.sin(rx);
      const sc = Math.min(w, h) * 0.46, cx = w / 2, cy = h / 2;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = `rgb(${colour.map(Math.round).join(",")})`;
      const T = morphing ? (now - phaseStart) / MORPH : 2;
      const spin = now / 260, tw = now / 1000;
      for (let i = 0; i < N; i++) {
        // helix point for this dot: two strands plus rungs between them, spinning
        const u = hu[i], ang = u * Math.PI * 5 + spin + (i % 2) * Math.PI;
        const k = rung[i] ? ((i * 0.37) % 1) * 2 - 1 : 1;
        const hx = Math.cos(ang) * 0.42 * k, hz = Math.sin(ang) * 0.42 * k, hy = (u - 0.5) * 2.1;
        let x: number, y: number, z: number, s: number;
        if (morphing) {
          // from → helix (the top of the helix forms first), then helix → to
          const d = u * 0.12 + delay[i];
          const e1 = ease(Math.min(1, Math.max(0, (T - d) / 0.42)));
          const e2 = ease(Math.min(1, Math.max(0, (T - 0.52 - d) / 0.42)));
          if (e2 <= 0) {
            x = from.x[i] + (hx - from.x[i]) * e1; y = from.y[i] + (hy - from.y[i]) * e1; z = from.z[i] + (hz - from.z[i]) * e1;
            s = from.s[i] + (0.55 - from.s[i]) * e1;
          } else {
            x = hx + (to.x[i] - hx) * e2; y = hy + (to.y[i] - hy) * e2; z = hz + (to.z[i] - hz) * e2;
            s = 0.55 + (to.s[i] - 0.55) * e2;
          }
        } else { x = to.x[i]; y = to.y[i]; z = to.z[i]; s = to.s[i]; }
        if (!reduced) { // always a little alive: each dot drifts, and a slow wave runs through the shape
          x += Math.sin(tw * 1.3 * fr[i] + ph[i]) * 0.009; y += Math.cos(tw * 1.1 * fr[i] + ph[i]) * 0.009;
          z += Math.sin(tw * 2 * fr[i] + ph[i]) * 0.03 + Math.sin(y * 5 - tw * 3) * 0.05;
          s *= 1 + 0.18 * Math.sin(tw * 2.4 * fr[i] + ph[i]);
        }
        const X = x * cs + z * sn, Z = -x * sn + z * cs;
        const Y = y * cx2 - Z * sx, Z2 = y * sx + Z * cx2;
        const p = 2.8 / (2.8 + Z2);
        const r = Math.max(0.35, (0.2 + Math.pow(s, 1.2) * 2.3) * p * (sc / 300));
        ctx.globalAlpha = Math.max(0.55, Math.min(1, 0.95 - Z2 * 0.3));
        ctx.beginPath(); ctx.arc(cx + X * sc * p, cy - Y * sc * p, r, 0, 6.283); ctx.fill();
      }
      ctx.globalAlpha = 1;
      if (alive) raf = requestAnimationFrame(frame);
    };
    const move = (e: PointerEvent) => { const b = el.getBoundingClientRect(); tx = ((e.clientX - b.left) / b.width - 0.5) * 2; ty = ((e.clientY - b.top) / b.height - 0.5) * 2; };
    const leave = () => { tx = ty = 0; };
    size(); raf = requestAnimationFrame(frame);
    document.fonts.ready.then(() => { if (alive) buildWords(); });
    addEventListener("resize", size); el.addEventListener("pointermove", move); el.addEventListener("pointerleave", leave);
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } }
      else { cancelAnimationFrame(raf); raf = 0; }
    });
    io.observe(el);
    return () => { alive = false; cancelAnimationFrame(raf); removeEventListener("resize", size); io.disconnect(); };
  }, []);

  const wd = n >= 0 ? WORDS[n] : null;
  const seeWork = () => {
    window.dispatchEvent(new CustomEvent("work-filter", { detail: wd ? wd.cat : "All" }));
    document.getElementById("work")?.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <section ref={wrap} className="facehero" aria-label="What I work on">
      <canvas ref={face} className="fh-face" role="img" aria-label={wd ? `${wd.cat}: see the projects` : "Ram Jeet Singh, in dots"} onClick={seeWork} />
    </section>
  );
}
