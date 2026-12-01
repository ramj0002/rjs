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
const HOLD_FACE = 1700, HOLD_WORD = 900, MORPH = 1000;

function faceShape(): Shape {
  const idx = FACE.map((_, i) => i).sort((a, b) => FACE[a][0] + FACE[a][1] * 0.3 - (FACE[b][0] + FACE[b][1] * 0.3));
  const sh = { x: new Float32Array(N), y: new Float32Array(N), z: new Float32Array(N), s: new Float32Array(N) };
  idx.forEach((j, i) => { const [x, y, z, s] = FACE[j]; sh.x[i] = x * 1.18; sh.y[i] = y * 1.18; sh.z[i] = z * 1.4; sh.s[i] = Math.min(1, s * 1.12); });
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
  const grid = (step: number) => {
    const out: [number, number][] = [];
    for (let y = step / 2; y < H; y += step) for (let x = step / 2; x < W; x += step)
      if (d[(Math.floor(y) * W + Math.floor(x)) * 4 + 3] > 128) out.push([x, y]);
    return out;
  };
  let lo = 2, hi = 60;
  for (let k = 0; k < 18; k++) { const m = (lo + hi) / 2; if (grid(m).length > N) lo = m; else hi = m; }
  const pts = grid(hi);
  for (let k = 0; pts.length < N; k++) pts.push(pts[k % pts.length]);
  pts.sort((a, b) => a[0] - b[0] + (a[1] - b[1]) * 0.3 * (W / H));
  const k = (2 * hw) / W, sh = { x: new Float32Array(N), y: new Float32Array(N), z: new Float32Array(N), s: new Float32Array(N) };
  pts.forEach(([x, y], i) => { sh.x[i] = (x - W / 2) * k; sh.y[i] = -(y - H / 2) * k; sh.z[i] = 0; sh.s[i] = 0.78; });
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
    // a per-dot stagger so the twist ripples through the cloud
    const hu = new Float32Array(N).map((_, i) => (i * 0.6180339) % 1);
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
      const idle = reduced ? 0 : Math.sin(now / 2400) * (seq[at] === 0 ? 0.16 : 0.12);
      const ry = mx * 0.5 + idle, rx = -my * 0.28;
      const cs = Math.cos(ry), sn = Math.sin(ry), cx2 = Math.cos(rx), sx = Math.sin(rx);
      const sc = Math.min(w, h) * 0.46, cx = w / 2, cy = h / 2;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = `rgb(${colour.map(Math.round).join(",")})`; ctx.lineCap = "round";
      // stitches come in three thread weights: light areas get fine thread, dark areas thick
      const u0 = sc / 300, r1 = 1.3 * u0, r2 = 2.1 * u0, paths = [new Path2D(), new Path2D(), new Path2D()];
      const T = morphing ? (now - phaseStart) / MORPH : 2;
      const tw = now / 1000;
      for (let i = 0; i < N; i++) {
        let x: number, y: number, z: number, s: number;
        if (morphing) {
          // travel with a DNA-like twist: the cloud winds around its vertical axis, more at the
          // top and bottom than the middle, pinching in, then unwinds into the next shape
          const e = ease(Math.min(1, Math.max(0, (T - delay[i] - hu[i] * 0.08) / 0.8)));
          x = from.x[i] + (to.x[i] - from.x[i]) * e; y = from.y[i] + (to.y[i] - from.y[i]) * e;
          z = from.z[i] + (to.z[i] - from.z[i]) * e; s = from.s[i] + (to.s[i] - from.s[i]) * e;
          const b = Math.sin(Math.PI * e), th = b * (1.4 + y * 2.2) * ((i % 2) ? 1 : -1) * 0.5 + b * y * 2.4, pinch = 1 - 0.3 * b;
          const c = Math.cos(th), sn2 = Math.sin(th);
          const nx = (x * c - z * sn2) * pinch, nz = (x * sn2 + z * c) * pinch; x = nx; z = nz;
        } else { x = to.x[i]; y = to.y[i]; z = to.z[i]; s = to.s[i]; }
        const calm = seq[at] === 0 || morphing ? 1 : 0.25;
        if (!reduced) { // always a little alive: each dot drifts, and a slow wave runs through the shape
          x += Math.sin(tw * 1.3 * fr[i] + ph[i]) * 0.005 * calm; y += Math.cos(tw * 1.1 * fr[i] + ph[i]) * 0.005 * calm;
          z += (Math.sin(tw * 2 * fr[i] + ph[i]) * 0.02 + Math.sin(y * 5 - tw * 3) * 0.04) * calm;
          s *= 1 + 0.12 * calm * Math.sin(tw * 2.4 * fr[i] + ph[i]);
        }
        const X = x * cs + z * sn, Z = -x * sn + z * cs;
        const Y = y * cx2 - Z * sx, Z2 = y * sx + Z * cx2;
        const p = 2.8 / (2.8 + Z2);
        const r = Math.max(0.7, (0.3 + Math.pow(s, 1.3) * 2.6) * p * (sc / 300));
        const qx = cx + X * sc * p, qy = cy - Y * sc * p, hh = r * 1.05;
        const P = paths[r < r1 ? 0 : r < r2 ? 1 : 2];
        P.moveTo(qx - hh, qy - hh); P.lineTo(qx + hh, qy + hh); P.moveTo(qx - hh, qy + hh); P.lineTo(qx + hh, qy - hh);
      }
      [1.0, 1.7, 2.5].forEach((lw, k) => { ctx.lineWidth = Math.max(0.8, lw * u0); ctx.stroke(paths[k]); });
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
