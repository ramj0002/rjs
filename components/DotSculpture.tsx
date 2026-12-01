"use client";
import { useEffect, useRef, useState } from "react";
import { projects, type Category } from "@/content/projects";
import portrait from "@/content/portrait-dots.json";

/* One cloud of halftone dots that turns slowly in 3D and reshapes itself as you scroll:
   first Ram's own profile, then a phone (Product / UX), a network (AI / Data), the Breathing Bag (Creative Tech),
   the Bloom & Rise clock (Spatial / 3D) and a pencil stroke (Visual / Artwork).
   Same dots, five forms. Click the shape (or a step) to see those projects. */

// ✏️ The portrait is a halftone of Ram's profile: [x, y, depth, dot size]
const FACE = portrait as [number, number, number, number][];
const N = FACE.length;
type V = [number, number, number];

// ✏️ Words shown beside each shape.
const STEPS: { cat: Category | null; title?: string; colour: string; line: string }[] = [
  { cat: null, title: "hi, i’m ram.", colour: "#2e37fe", line: "part engineer, part designer. one person, five ways of working. keep scrolling." },
  { cat: "Product / UX", colour: "#fb4bb6", line: "research, flows and screens people can actually use" },
  { cat: "AI / Data", colour: "#9f49be", line: "models, agents and the checks that keep them honest" },
  { cat: "Creative Tech", colour: "#5dc1cf", line: "sensors, motors and code inside real objects" },
  { cat: "Spatial / 3D", colour: "#f1bd04", line: "products modelled, rendered and taken apart" },
  { cat: "Visual / Artwork", colour: "#ff3333", line: "drawing, print, collage and editorial layout" },
];

// tiny seeded random so every visit builds the same shapes
function rng(seed: number) {
  return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
}
const r = rng(7);
const rand = (a: number, b: number) => a + (b - a) * r();

function phone(): V[] {
  const pts: V[] = [];
  const W = 0.55, H = 1.05, D = 0.07;
  while (pts.length < N) {
    const k = r();
    if (k < 0.42) { // rounded outline, front and back
      const t = r() * 2 * (W + H) * 2;
      let x, y;
      const per = 2 * (2 * W + 2 * H);
      const u = (t % per) / per * 4 * (W + H);
      if (u < 2 * W) { x = -W + u; y = H; } else if (u < 2 * W + 2 * H) { x = W; y = H - (u - 2 * W); }
      else if (u < 4 * W + 2 * H) { x = W - (u - 2 * W - 2 * H); y = -H; } else { x = -W; y = -H + (u - 4 * W - 2 * H); }
      pts.push([x, y, (r() < 0.5 ? -D : D)]);
    } else if (k < 0.92) { // screen: header bar, cards and a button
      const rows = [[0.78, 0.12, 0.8], [0.45, 0.22, 0.85], [0.1, 0.22, 0.85], [-0.25, 0.22, 0.85], [-0.75, 0.1, 0.6]];
      const [cy, h, w] = rows[Math.floor(r() * rows.length)];
      const x = rand(-W * w, W * w), y = cy + rand(-h / 2, h / 2) * 0.6;
      const edge = Math.abs(Math.abs(y - cy) - h * 0.3) < 0.03 || Math.abs(Math.abs(x) - W * w) < 0.03;
      if (edge || r() < 0.35) pts.push([x, y, D + 0.01]);
    } else pts.push([rand(-W, W), rand(-H, H), rand(-D, D)]);
  }
  return pts;
}

function network(): V[] {
  const nodes: V[] = [];
  for (let i = 0; i < 34; i++) {
    const th = rand(0, Math.PI * 2), ph = Math.acos(rand(-1, 1)), rr = Math.cbrt(r()) * 1.0;
    nodes.push([rr * Math.sin(ph) * Math.cos(th), rr * Math.cos(ph) * 0.9, rr * Math.sin(ph) * Math.sin(th)]);
  }
  const edges: [number, number][] = [];
  nodes.forEach((a, i) => {
    const near = nodes.map((b, j) => [j, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])] as const).filter(([j]) => j !== i).sort((p, q) => p[1] - q[1]).slice(0, 3);
    near.forEach(([j]) => { if (i < j) edges.push([i, j]); });
  });
  const pts: V[] = [];
  while (pts.length < N) {
    if (r() < 0.35) { // node clusters
      const n = nodes[Math.floor(r() * nodes.length)];
      pts.push([n[0] + rand(-0.04, 0.04), n[1] + rand(-0.04, 0.04), n[2] + rand(-0.04, 0.04)]);
    } else {
      const [i, j] = edges[Math.floor(r() * edges.length)], t = r(), a = nodes[i], b = nodes[j];
      pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
    }
  }
  return pts;
}

function bag(): V[] {
  const pts: V[] = [];
  while (pts.length < N) {
    const k = r();
    if (k < 0.45) { // body: a soft trapezoid box
      const y = rand(-0.55, 0.35), w = 0.62 + (0.35 - y) * 0.12, z = rand(-0.22, 0.22);
      const face = r() < 0.5;
      pts.push(face ? [rand(-w, w), y, (r() < 0.5 ? -0.22 : 0.22)] : [(r() < 0.5 ? -w : w), y, z]);
    } else if (k < 0.62) { // one semicircle handle
      const a = rand(0, Math.PI);
      pts.push([Math.cos(a) * 0.42, 0.35 + Math.sin(a) * 0.5, rand(-0.02, 0.02)]);
    } else { // three rows of fringes hanging down
      const row = Math.floor(r() * 3), i = Math.floor(r() * 10);
      const x = -0.56 + i * 0.124, len = 0.34 + row * 0.1, t = r();
      pts.push([x + Math.sin(t * 3 + i) * 0.03, -0.55 - row * 0.06 - t * len, 0.24 - row * 0.03]);
    }
  }
  return pts;
}

function clock(): V[] {
  const pts: V[] = [];
  while (pts.length < N) {
    const k = r();
    if (k < 0.55) { // eight petals (outline), tipped forward a little
      const p = Math.floor(r() * 8), t = rand(-1, 1), a0 = (p / 8) * Math.PI * 2;
      const len = 1.0, half = 0.2 * Math.sqrt(1 - t * t);
      const along = 0.32 + (t + 1) / 2 * (len - 0.32), side = (r() < 0.5 ? -1 : 1) * half;
      const x = Math.cos(a0) * along - Math.sin(a0) * side, y = Math.sin(a0) * along + Math.cos(a0) * side;
      pts.push([x, y, Math.sin(along * 2) * 0.12]);
    } else if (k < 0.8) { // clock face ring
      const a = rand(0, Math.PI * 2), rr = 0.3 + rand(-0.015, 0.015);
      pts.push([Math.cos(a) * rr, Math.sin(a) * rr, 0.05]);
    } else { // hands at ten past ten
      const which = r() < 0.5, t = r();
      const a = which ? Math.PI * 0.75 : Math.PI * 0.1, len = which ? 0.17 : 0.24;
      pts.push([Math.cos(a) * len * t, Math.sin(a) * len * t, 0.06]);
    }
  }
  return pts;
}

function pencil(): V[] {
  const pts: V[] = [];
  while (pts.length < N) {
    if (r() < 0.55) { // a looping stroke drawn in space
      const t = r() * Math.PI * 2;
      pts.push([Math.sin(t) * 0.95, Math.sin(2 * t) * 0.35 - 0.35, Math.cos(t) * 0.35 + rand(-0.015, 0.015)]);
    } else { // the pencil, leaning in
      const t = r(), a = rand(0, Math.PI * 2);
      const len = 1.3, x0 = 0.2, y0 = -0.1;
      const along = t * len, rad = t < 0.16 ? (t / 0.16) * 0.09 : 0.09;
      const dir: V = [0.45, 0.89, 0];
      const c: V = [x0 + dir[0] * along, y0 + dir[1] * along, 0];
      pts.push([c[0] + Math.cos(a) * rad * dir[1], c[1] - Math.cos(a) * rad * dir[0], c[2] + Math.sin(a) * rad]);
    }
  }
  return pts;
}

const SHAPES: V[][] = [FACE.map(([x, y, z]) => [x, y, z * 0.55] as V), phone(), network(), bag(), clock(), pencil()];
const SIZES = SHAPES.map((_, i) => (i === 0 ? FACE.map((f) => 0.2 + Math.pow(f[3], 1.2) * 2.3) : null));
const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const COLS = STEPS.map((s) => hex(s.colour));
const ease = (t: number) => t * t * (3 - 2 * t);

export default function DotSculpture() {
  const wrap = useRef<HTMLElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const [step, setStep] = useState(0);

  useEffect(() => {
    const canvas = cv.current!, el = wrap.current!;
    const ctx = canvas.getContext("2d")!;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let moved = 0;
    canvas.addEventListener("click", (e) => { if (moved > 6) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
    let w = 0, h = 0, dpr = 1, raf = 0, last = performance.now();
    let spin = 0, sway = 0, drag = 0, dragging = false, lastX = 0, tilt = -0.25, prog = 0, shown = 0, mx = -9999, my = -9999, heat = 0;
    const jitter = Array.from({ length: N }, () => [r() * 6.28, 0.6 + r() * 0.8]);
    const size = () => {
      const b = canvas.getBoundingClientRect();
      dpr = Math.min(devicePixelRatio || 1, 2); w = b.width; h = b.height;
      canvas.width = w * dpr; canvas.height = h * dpr;
    };
    const progress = () => {
      const b = el.getBoundingClientRect();
      const total = b.height - innerHeight;
      return Math.max(0, Math.min(1, -b.top / Math.max(1, total)));
    };
    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      const target = progress() * (SHAPES.length - 1);
      prog += (target - prog) * Math.min(1, dt * 6);
      const i = Math.min(SHAPES.length - 2, Math.floor(prog)), f = prog - i;
      // hold each shape a while, then morph quickly
      const t = ease(Math.max(0, Math.min(1, (f - 0.25) / 0.5)));
      const now0 = Math.round(prog);
      if (now0 !== shown) { shown = now0; setStep(now0); }
      // sway side to side (flat shapes never turn edge-on); dragging turns it freely
      if (!reduced) sway += dt * 0.5;
      drag *= 0.92; spin += drag;
      if (!dragging && Math.abs(drag) < 0.0005) spin *= 0.985; // drift back to facing you
      // the portrait only sways a little, so the profile stays readable
      const amp = 0.6 - 0.42 * Math.max(0, 1 - prog);
      const ang = spin + (reduced ? 0 : Math.sin(sway) * amp);
      const A = SHAPES[i], B = SHAPES[i + 1], cA = COLS[i], cB = COLS[i + 1], sA = SIZES[i], sB = SIZES[i + 1];
      const col = cA.map((v, k) => Math.round(v + (cB[k] - v) * t));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const sc = Math.min(w, h) * 0.4, cx = w / 2, cy = h / 2;
      heat += ((mx > -999 ? 1 : 0) - heat) * Math.min(1, dt * 5);
      const R = Math.min(w, h) * 0.16;
      // face-on (no tilt) for the portrait, tilting in as the shapes take over
      const tl = tilt * Math.min(1, prog);
      const cs = Math.cos(ang), sn = Math.sin(ang), ct = Math.cos(tl), st = Math.sin(tl);
      ctx.fillStyle = `rgb(${col[0]},${col[1]},${col[2]})`;
      // mid-morph the dots swirl outward a little, so the change reads as one material moving
      const swirl = Math.sin(t * Math.PI) * 0.35;
      for (let k = 0; k < N; k++) {
        const a = A[k], b = B[k], [ph, sp] = jitter[k];
        let x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t, z = a[2] + (b[2] - a[2]) * t;
        if (swirl > 0.001) { const s2 = 1 + swirl * sp; x *= s2; z *= s2; y += Math.sin(ph + now / 600) * swirl * 0.12; }
        if (!reduced) y += Math.sin(ph + now / 1400) * 0.006;
        const X = x * cs + z * sn, Z = -x * sn + z * cs;
        const Y = y * ct - Z * st, Z2 = y * st + Z * ct;
        const p = 2.6 / (2.6 + Z2);
        let px = cx + X * sc * p, py = cy - Y * sc * p;
        // the cursor pushes dots aside, like a hand through sand
        if (heat > 0.01) {
          const dx = px - mx, dy = py - my, d = Math.hypot(dx, dy);
          if (d < R) { const k2 = (1 - d / R) ** 2 * 46 * heat; px += (dx / (d || 1)) * k2; py += (dy / (d || 1)) * k2; }
        }
        const sz = (sA ? sA[k] : 1) + ((sB ? sB[k] : 1) - (sA ? sA[k] : 1)) * t;
        const rad = Math.max(0.35, (1.6 + Z2 * -1.1) * p * (sc / 300) * sz);
        ctx.globalAlpha = Math.max(0.5, Math.min(1, 0.95 - Z2 * 0.3));
        ctx.beginPath(); ctx.arc(px, py, rad, 0, 6.283); ctx.fill();
      }
      ctx.globalAlpha = 1;
      raf = requestAnimationFrame(frame);
    };
    const down = (e: PointerEvent) => { dragging = true; moved = 0; lastX = e.clientX; canvas.setPointerCapture(e.pointerId); };
    const move = (e: PointerEvent) => { const b = canvas.getBoundingClientRect(); mx = e.clientX - b.left; my = e.clientY - b.top; if (!dragging) return; const dx = e.clientX - lastX; moved += Math.abs(dx); lastX = e.clientX; drag = dx * 0.004; tilt = Math.max(-0.7, Math.min(0.4, tilt + e.movementY * 0.003)); };
    const up = () => { dragging = false; };
    size(); raf = requestAnimationFrame(frame);
    addEventListener("resize", size);
    canvas.addEventListener("pointerdown", down); canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up);
    canvas.addEventListener("pointerleave", () => { mx = my = -9999; dragging = false; });
    const io = new IntersectionObserver(([en]) => {
      if (en.isIntersecting) { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } }
      else { cancelAnimationFrame(raf); raf = 0; }
    });
    io.observe(el);
    return () => { cancelAnimationFrame(raf); removeEventListener("resize", size); io.disconnect(); };
  }, []);

  const goTo = (i: number) => {
    const el = wrap.current!;
    const total = el.offsetHeight - innerHeight;
    scrollTo({ top: el.offsetTop + (total * i) / (SHAPES.length - 1), behavior: "smooth" });
  };
  const seeWork = (cat: Category) => {
    window.dispatchEvent(new CustomEvent("work-filter", { detail: cat }));
    document.getElementById("work")?.scrollIntoView({ behavior: "smooth" });
  };
  const s = STEPS[step];
  const count = s.cat ? projects.filter((p) => p.category === s.cat).length : projects.length;

  return (
    <section ref={wrap} className="sculpt" aria-label="What I work on">
      <div className="sculpt-stage" style={{ ["--sc" as string]: s.colour }}>
        <p className="sculpt-kicker"><em>one set of dots, me and five ways of working</em><span>drag to turn it · run your cursor through it · scroll to reshape</span></p>
        <canvas ref={cv} className="sculpt-canvas" aria-hidden onClick={() => (s.cat ? seeWork(s.cat) : goTo(1))} />
        <div className="sculpt-side" aria-live="polite">
          <p className="sculpt-num">0{step + 1} / 0{STEPS.length}</p>
          <h2 className="display sculpt-name">{s.title ?? s.cat!.toLowerCase()}</h2>
          <p className="sculpt-line">{s.line}</p>
          {s.cat ? (
            <button className="sculpt-cta" onClick={() => seeWork(s.cat!)}>
              see {count} project{count === 1 ? "" : "s"} →
            </button>
          ) : (
            <button className="sculpt-cta" onClick={() => goTo(1)}>see what i make ↓</button>
          )}
        </div>
        <nav className="sculpt-steps" aria-label="Disciplines">
          {STEPS.map((x, i) => (
            <button key={x.cat ?? "me"} aria-label={x.cat ?? "me"} aria-current={i === step} style={{ ["--dc" as string]: x.colour }} onClick={() => goTo(i)} />
          ))}
        </nav>
      </div>
    </section>
  );
}


