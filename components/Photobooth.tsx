"use client";
import { useCallback, useEffect, useRef, useState } from "react";

/* A small online photobooth. Step in, take three photos, and the booth prints a vintage strip
   (a direct-flash, late-90s point-and-shoot look, with a cross-stitched border) in a halftone-dotted frame in your ink,
   which slides out of the slot and drops. Everything happens in the visitor's browser. */

const INKS = [
  { name: "blue", ink: "#2e37fe" },
  { name: "pink", ink: "#fb4bb6" },
  { name: "purple", ink: "#9f49be" },
  { name: "teal", ink: "#3fb0c0" },
  { name: "yellow", ink: "#e0aa00" },
  { name: "red", ink: "#ff3333" },
];
const SHOTS = 3;
const FW = 480, FH = 360; // one photo on the strip
const PAPER = [255, 251, 240];
const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

/* Late-90s point-and-shoot look: harsh direct flash (bright centre, darker surroundings), crushed
   blacks, high contrast, warm skin and cool blues, muted colours elsewhere, and film grain.
   The photo keeps its own colours; the ink colour only goes on the frame and the stitches. */
const CURVE = (() => {
  const lut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) {
    let x = Math.max(0, (v / 255 - 0.07) / 0.93); // crush the blacks
    x = 0.4 * x + 0.6 * (x * x * (3 - 2 * x)); // strong S-curve
    lut[v] = Math.round(Math.pow(x, 1.08) * 255);
  }
  return lut;
})();
function flashPhoto(src: CanvasImageSource, sw: number, sh: number, out: CanvasRenderingContext2D, ow: number, oh: number, mirror = true) {
  if (!sw || !sh || !ow || !oh) return;
  const ar = ow / oh, sar = sw / sh;
  let cw = sw, ch = sh;
  if (sar > ar) cw = sh * ar; else ch = sw / ar;
  const cx = (sw - cw) / 2, cy = (sh - ch) / 2;
  out.save();
  if (mirror) { out.translate(ow, 0); out.scale(-1, 1); }
  out.drawImage(src, cx, cy, cw, ch, 0, 0, ow, oh);
  out.restore();
  const img = out.getImageData(0, 0, ow, oh), d = img.data;
  // auto exposure: bring the brightest 3% up to near white, so the flash always "fires"
  const hist = new Uint32Array(256); let n = 0;
  for (let i = 0; i < d.length; i += 4 * 5) { hist[(d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) | 0]++; n++; }
  let acc = 0, hi = 255, lo = 0;
  for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc > n * 0.03) { hi = v; break; } }
  acc = 0; for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc > n * 0.02) { lo = v; break; } }
  const gain = 240 / Math.max(60, hi - lo);
  for (let y = 0; y < oh; y++) {
    const dy = y / oh - 0.45;
    for (let x = 0; x < ow; x++) {
      const i = (y * ow + x) * 4, dx = x / ow - 0.5, r2 = dx * dx * 1.3 + dy * dy;
      const fl = 1.18 - 1.25 * r2; // flash falloff: hot centre, dark edges
      let r = (d[i] - lo) * gain * fl, g = (d[i + 1] - lo) * gain * fl, b = (d[i + 2] - lo) * gain * fl;
      const l = (r * 0.3 + g * 0.59 + b * 0.11) / 255;
      // selective saturation: keep warm (skin) and blue (sky) hues, mute the rest
      const warm = r > g && g > b, blue = b > r && b > g;
      const sat = warm ? 1.05 : blue ? 1.08 : 0.72, gray = l * 255;
      r = gray + (r - gray) * sat; g = gray + (g - gray) * sat; b = gray + (b - gray) * sat;
      // split tone: warm highlights, cool shadows
      const hw = l * l, sw2 = (1 - l) * (1 - l);
      r += 16 * hw - 6 * sw2; g += 5 * hw - 1 * sw2; b += -12 * hw + 12 * sw2;
      const gr = (Math.random() - 0.5) * 26 * (0.6 + 0.4 * (1 - l));
      d[i] = CURVE[Math.max(0, Math.min(255, r + gr)) | 0];
      d[i + 1] = CURVE[Math.max(0, Math.min(255, g + gr)) | 0];
      d[i + 2] = CURVE[Math.max(0, Math.min(255, b + gr * 1.1)) | 0];
    }
  }
  out.putImageData(img, 0, 0);
}

// a cross-stitched border inside the photo, with a little stitched heart in one corner
const HEART = ["01100110", "11111111", "11111111", "01111110", "00111100", "00011000"];
function stitchBorder(g: CanvasRenderingContext2D, w: number, h: number, ink: string, s = 1) {
  const step = 11 * s, inset = 14 * s, hh = 3.2 * s;
  const X = (x: number, y: number) => { g.moveTo(x - hh, y - hh); g.lineTo(x + hh, y + hh); g.moveTo(x - hh, y + hh); g.lineTo(x + hh, y - hh); };
  g.save(); g.strokeStyle = ink; g.lineWidth = 2 * s; g.lineCap = "round";
  // soft paper halo under the thread so it reads on dark and light photos alike
  g.shadowColor = "rgba(255,251,240,.85)"; g.shadowBlur = 2 * s;
  g.beginPath();
  const nx = Math.round((w - inset * 2) / step), ny = Math.round((h - inset * 2) / step);
  const sx = (w - inset * 2) / nx, sy = (h - inset * 2) / ny;
  for (let i = 0; i <= nx; i++) { X(inset + i * sx, inset); X(inset + i * sx, h - inset); }
  for (let j = 1; j < ny; j++) { X(inset, inset + j * sy); X(w - inset, inset + j * sy); }
  const hs = 7 * s, hx = w - inset - 8 * hs - 6 * s, hy = h - inset - 6 * hs - 6 * s;
  HEART.forEach((row, j) => [...row].forEach((c, i) => { if (c === "1") { const x = hx + i * hs, y = hy + j * hs; const k = hs * 0.36; g.moveTo(x - k, y - k); g.lineTo(x + k, y + k); g.moveTo(x - k, y + k); g.lineTo(x + k, y - k); } }));
  g.stroke(); g.restore();
}

function flowerPath(g: CanvasRenderingContext2D, cx: number, cy: number, s: number, ink: string) {
  g.save(); g.translate(cx, cy); g.strokeStyle = ink; g.lineWidth = s * 0.08; g.lineJoin = "round";
  for (let i = 0; i < 8; i++) {
    g.save(); g.rotate((i * Math.PI) / 4); g.beginPath();
    g.moveTo(0, -s * 0.08); g.bezierCurveTo(-s * 0.22, -s * 0.3, -s * 0.22, -s * 0.68, 0, -s * 0.86);
    g.bezierCurveTo(s * 0.22, -s * 0.68, s * 0.22, -s * 0.3, 0, -s * 0.08); g.stroke(); g.restore();
  }
  g.restore();
}

// The strip: a halftone-dotted frame, dots biggest at the outer edge, fading in toward the photos.
function makeStrip(frames: HTMLCanvasElement[], ink: string) {
  const pad = 44, gap = 26, foot = 130;
  const c = document.createElement("canvas");
  c.width = FW + pad * 2; c.height = pad + frames.length * FH + (frames.length - 1) * gap + foot;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fffbf0"; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = ink;
  const step = 9;
  for (let y = step / 2, row = 0; y < c.height; y += step, row++) for (let x = step / 2 + (row % 2) * step / 2; x < c.width; x += step) {
    const e = Math.min(x, y, c.width - x, c.height - y);
    const r = 3.6 * Math.pow(Math.max(0, 1 - e / 52), 1.4);
    if (r < 0.5) continue;
    g.beginPath(); g.arc(x, y, r, 0, 6.283); g.fill();
  }
  frames.forEach((s, i) => {
    const y = pad + i * (FH + gap);
    g.fillStyle = "#fffbf0"; g.fillRect(pad - 5, y - 5, FW + 10, FH + 10);
    g.drawImage(s, pad, y);
  });
  const y = c.height - foot / 2 - 4;
  flowerPath(g, pad + 26, y, 26, ink);
  g.fillStyle = ink; g.textBaseline = "middle";
  g.font = "32px Anton, Impact, sans-serif"; g.fillText("ramjeetsingh.com", pad + 64, y - 6);
  g.font = "italic 20px Baskervville, Georgia, serif";
  g.fillText(new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }).toLowerCase(), pad + 64, y + 26);
  return c.toDataURL("image/png");
}

/* The booth drawing, embroidered by hand: each outline becomes a row of cross stitches along its
   length, and nothing is quite straight. Contours wobble, corners are soft and uneven, and every
   stitch gets its own size, angle, spacing and thread intensity. Some areas wear away and
   dissolve into the page. `fill` paints paper behind a shape, so the curtain hides the stool. */
const rng = (seed: number) => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const shapeRand = rng(7);
// a soft, slightly lopsided rectangle: uneven corner radii, sides that bow a little
const RR = (x: number, y: number, w: number, h: number, r = 14) => {
  const k = () => r * (0.55 + shapeRand() * 1.0), b = () => (shapeRand() - 0.5) * 6;
  const [a, c, d, e] = [k(), k(), k(), k()];
  return `M${x + a} ${y} Q ${x + w / 2} ${y + b()}, ${x + w - c} ${y} Q ${x + w} ${y}, ${x + w} ${y + c} Q ${x + w + b()} ${y + h / 2}, ${x + w} ${y + h - d} Q ${x + w} ${y + h}, ${x + w - d} ${y + h} Q ${x + w / 2} ${y + h + b()}, ${x + e} ${y + h} Q ${x} ${y + h}, ${x} ${y + h - e} Q ${x + b()} ${y + h / 2}, ${x} ${y + a} Q ${x} ${y}, ${x + a} ${y} Z`;
};
// a hand-drawn line: bowed a touch, never ruler-straight
const L = (x1: number, y1: number, x2: number, y2: number) => {
  const mx = (x1 + x2) / 2 + (shapeRand() - 0.5) * 5, my = (y1 + y2) / 2 + (shapeRand() - 0.5) * 5;
  return `M${x1} ${y1} Q ${mx} ${my}, ${x2} ${y2}`;
};
const CURTAIN = "M368 138 C 430 132, 520 141, 594 136 C 598 260, 590 380, 596 500 C 540 506, 470 498, 410 503 C 424 452, 446 404, 474 356 C 438 300, 386 230, 368 138 Z";
const FOLDS = Array.from({ length: 7 }, (_, i) => {
  // each fold runs from the rod, through the tie-back waist, and fans out to the floor
  const x0 = 386 + i * 30, xw = 482 + i * 16, xb = 420 + i * 26, wv = (i % 2 ? 6 : -5);
  return `M${x0} 142 C ${x0 + wv} 230, ${xw - wv} 300, ${xw} 356 C ${xw + wv} 410, ${xb - wv} 452, ${xb} 498`;
});
type Grp = "sign" | "body" | "curtain" | "fold";
const SHAPES: { d: string; fill?: boolean; step?: number; grp: Grp; win?: boolean }[] = [
  { d: RR(118, 12, 404, 80, 20), grp: "sign" }, { d: RR(134, 25, 372, 54, 12), step: 9, grp: "sign" },
  { d: L(202, 92, 199, 112), grp: "sign" }, { d: L(438, 92, 441, 112), grp: "sign" },
  { d: RR(40, 110, 560, 394, 26), grp: "body" }, { d: L(44, 132, 598, 129), step: 9, grp: "body" }, { d: L(330, 132, 332, 502), grp: "body" },
  { d: RR(66, 156, 218, 138, 12), grp: "body", win: true },
  { d: RR(150, 350, 50, 18, 8), grp: "body" }, { d: L(152, 376, 199, 375), step: 9, grp: "body" },
  // stool, then the curtain pulled across it, tied back
  { d: "M366 430 C 366 422, 446 420, 446 430 C 446 440, 366 441, 366 430 Z", grp: "body" }, { d: L(406, 441, 407, 495), grp: "body" }, { d: L(383, 498, 430, 497), grp: "body" },
  { d: L(336, 137, 596, 135), grp: "body" },
  { d: CURTAIN, fill: true, grp: "curtain" },
  ...FOLDS.map((d) => ({ d, step: 9, grp: "fold" as Grp })),
  { d: "M474 352 C 500 366, 560 368, 596 352", grp: "curtain" },
];
type Stitch = { x: number; y: number; h: number; r: number; o: number; w: number; deep: boolean; tw: number };
// where the embroidery has worn away: a soft noise field, plus the floor and a lower corner
const wear = (x: number, y: number) => {
  const n = 0.5 + 0.28 * Math.sin(x * 0.021 + 0.7) * Math.sin(y * 0.018 + 2.3) + 0.22 * Math.sin((x * 0.6 - y) * 0.011 + 1.1);
  let d = Math.max(0, (n - 0.68) * 2.6);
  d += Math.max(0, (y - 470) / 50) * 0.7; // the floor line frays
  d += Math.max(0, 1 - Math.hypot(x - 40, y - 500) / 120) * 0.8; // bottom-left corner dissolves
  d += Math.max(0, 1 - Math.hypot(x - 522, y - 12) / 70) * 0.6; // a worn patch on the sign
  return Math.min(1, d);
};
function stitchPath(p: SVGPathElement, step: number, seed: number): Stitch[] {
  const rand = rng(seed), out: Stitch[] = [], len = p.getTotalLength();
  const f1 = rand() * 6.28, f2 = rand() * 6.28;
  for (let t = step * rand(); t < len; t += step * (0.7 + rand() * 0.42)) {
    const q = p.getPointAtLength(t), q2 = p.getPointAtLength(Math.min(len, t + 1));
    let nx = -(q2.y - q.y), ny = q2.x - q.x; const nl = Math.hypot(nx, ny) || 1; nx /= nl; ny /= nl;
    const wob = 1.7 * Math.sin(t * 0.045 + f1) + 1.0 * Math.sin(t * 0.13 + f2) + (rand() - 0.5) * 1.2;
    let x = q.x + nx * wob, y = q.y + ny * wob;
    const d = wear(x, y);
    if (rand() < d * 0.8) continue; // worn away
    x += (rand() - 0.5) * 9 * d; y += (rand() - 0.5) * 9 * d; // loose threads drift
    out.push({
      x: +x.toFixed(1), y: +y.toFixed(1),
      h: (step > 8 ? 1.9 : 2.2) * (0.7 + rand() * 0.6) * (1 - d * 0.3),
      r: (rand() - 0.5) * 0.6,
      o: +((0.95 - d * 0.7) * (0.55 + rand() * 0.45)).toFixed(2),
      w: 1.25 + rand() * 1.0,
      deep: rand() < 0.16,
      tw: rand() < 0.08 ? +(rand() * 6).toFixed(2) : -1,
    });
  }
  return out;
}

type Stage = "outside" | "inside" | "printing";

export default function Photobooth() {
  const [stage, setStage] = useState<Stage>("outside");
  const [ink, setInk] = useState(INKS[0]);
  const [count, setCount] = useState<number | null>(null);
  const [shot, setShot] = useState(0);
  const [flash, setFlash] = useState(false);
  const [strip, setStrip] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [stitches, setStitches] = useState<Stitch[][]>([]);
  const [samples, setSamples] = useState<string[]>([]);
  const video = useRef<HTMLVideoElement>(null);
  const preview = useRef<HTMLCanvasElement>(null);
  const measure = useRef<SVGGElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const shots = useRef<HTMLCanvasElement[]>([]);
  const inkRef = useRef(ink); inkRef.current = ink;
  const busy = useRef(false);

  // turn every outline into hand-made cross stitches
  useEffect(() => {
    const g = measure.current; if (!g) return;
    const paths = Array.from(g.querySelectorAll("path"));
    setStitches(paths.map((p, i) => stitchPath(p, SHAPES[i].step ?? 7.5, 101 + i * 17)));
  }, [stage]);

  // sample strips for the booth window: a stick figure striking three poses, printed the same way
  useEffect(() => {
    const poses = [
      { arms: [[-0.9, -0.6], [0.9, -0.6]], legs: [[-0.45, 1], [0.45, 1]] }, // star jump
      { arms: [[-0.7, 0.5], [0.75, -1.0]], legs: [[-0.3, 1], [0.3, 1]] }, // wave
      { arms: [[-0.6, -1.0], [0.6, -1.0]], legs: [[-0.55, 0.9], [0.2, 1]] }, // hands up
    ];
    const frame = (pose: (typeof poses)[number], tilt: number) => {
      const c = document.createElement("canvas"); c.width = FW; c.height = FH;
      const g = c.getContext("2d")!;
      const bgd = g.createLinearGradient(0, 0, 0, FH); bgd.addColorStop(0, "#4f86c9"); bgd.addColorStop(0.62, "#a9c7e6"); bgd.addColorStop(0.63, "#8a7a68"); bgd.addColorStop(1, "#3b3129");
      g.fillStyle = bgd; g.fillRect(0, 0, FW, FH);
      g.translate(FW / 2, FH * 0.53); g.scale(2.6, 2.6); g.rotate(tilt); g.strokeStyle = "#e0a07a"; g.fillStyle = "#e9b48f"; g.lineWidth = 8; g.lineCap = "round"; g.lineJoin = "round";
      g.beginPath(); g.arc(0, -52, 16, 0, 6.283); g.fill();
      g.beginPath(); g.moveTo(0, -34); g.lineTo(0, 16); g.stroke();
      pose.arms.forEach(([x, y]) => { g.beginPath(); g.moveTo(0, -22); g.lineTo(x * 42, -22 + y * 30); g.stroke(); });
      pose.legs.forEach(([x, y]) => { g.beginPath(); g.moveTo(0, 16); g.lineTo(x * 40, 16 + y * 46); g.stroke(); });
      return c;
    };
    document.fonts.ready.then(() => setSamples([0, 3, 1, 5].map((k, j) => {
      const frames = poses.map((pose, i) => {
        const c = document.createElement("canvas"); c.width = FW; c.height = FH;
        const cg = c.getContext("2d", { willReadFrequently: true })!;
        flashPhoto(frame(pose, (i - 1) * 0.12 * (j % 2 ? -1 : 1)), FW, FH, cg, FW, FH, false); stitchBorder(cg, FW, FH, INKS[k].ink);
        return c;
      });
      return makeStrip(frames, INKS[k].ink);
    })));
  }, []);

  const stop = () => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; };
  useEffect(() => stop, []);

  const enter = async () => {
    setErr(null);
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false });
      stream.current = s; setStage("inside");
    } catch {
      setErr("The booth needs your camera. Allow camera access in your browser, then try again.");
    }
  };

  // live vintage mirror while inside (rendered at a modest size so it stays smooth)
  useEffect(() => {
    if (stage !== "inside") return;
    const v = video.current!, c = preview.current!;
    v.srcObject = stream.current; v.play().catch(() => {});
    const g = c.getContext("2d", { willReadFrequently: true })!; let raf = 0;
    c.width = 640; c.height = 480;
    const draw = () => {
      if (v.videoWidth) { flashPhoto(v, v.videoWidth, v.videoHeight, g, c.width, c.height); stitchBorder(g, c.width, c.height, inkRef.current.ink, c.width / FW); }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [stage]);

  const build = useCallback(() => makeStrip(shots.current, inkRef.current.ink), []);

  const start = async () => {
    if (busy.current) return; busy.current = true;
    shots.current = [];
    const v = video.current!;
    for (let i = 0; i < SHOTS; i++) {
      setShot(i + 1);
      for (let n = 3; n >= 1; n--) { setCount(n); await new Promise((r) => setTimeout(r, 750)); }
      setCount(null); setFlash(true);
      const c = document.createElement("canvas"); c.width = FW; c.height = FH;
      const cg = c.getContext("2d", { willReadFrequently: true })!;
      flashPhoto(v, v.videoWidth, v.videoHeight, cg, FW, FH); stitchBorder(cg, FW, FH, inkRef.current.ink);
      shots.current.push(c);
      await new Promise((r) => setTimeout(r, 180)); setFlash(false);
      await new Promise((r) => setTimeout(r, 500));
    }
    setShot(0);
    setStrip(build());
    stop(); setStage("printing"); busy.current = false;
  };

  const again = () => { setStrip(null); setStage("outside"); };
  const save = () => {
    if (!strip) return;
    const a = document.createElement("a"); a.href = strip; a.download = `ramjeetsingh-photobooth-${Date.now()}.png`; a.click();
  };

  const X = (st: Stitch, k: string) => {
    const { x, y, h, r } = st, c1 = Math.cos(r + 0.785) * h, s1 = Math.sin(r + 0.785) * h, c2 = Math.cos(r + 2.356) * h, s2 = Math.sin(r + 2.356) * h;
    const d = `M${(x - c1).toFixed(1)} ${(y - s1).toFixed(1)}L${(x + c1).toFixed(1)} ${(y + s1).toFixed(1)}M${(x - c2).toFixed(1)} ${(y - s2).toFixed(1)}L${(x + c2).toFixed(1)} ${(y + s2).toFixed(1)}`;
    return <path key={k} d={d} strokeWidth={st.w.toFixed(2)} className={st.deep ? "pb-deep" : undefined}
      style={st.tw >= 0 ? { ["--o" as string]: st.o, animationDelay: `${st.tw}s` } : { opacity: st.o }} {...(st.tw >= 0 ? { "data-tw": "" } : {})} />;
  };
  const layer = (grp: Grp) => SHAPES.map((s, i) => s.grp !== grp ? null : (
    <g key={i} className={grp === "fold" ? "pb-fold" : undefined} style={grp === "fold" ? { animationDelay: `${-i * 0.7}s`, animationDuration: `${5 + (i % 3) * 0.8}s` } : undefined}>
      {(s.fill || s.win) && <path d={s.d} fill="#fff" stroke="none" />}
      {(stitches[i] ?? []).map((st, j) => X(st, `${i}-${j}`))}
      {/* sample strips sit inside their window */}
      {s.win && [0, 1, 2, 3].map((k) => samples[k] && (
        <image key={k} href={samples[k]} x={80 + k * 50} y="166" width="44" height="118" preserveAspectRatio="xMidYMin meet" transform={`rotate(${[-1.5, 1, -0.6, 1.8][k]} ${102 + k * 50} 225)`} />
      ))}
    </g>
  ));

  return (
    <div className="pb" style={{ ["--pb" as string]: ink.ink }}>
      {stage !== "inside" && (
        <div className={`pb-booth${stage === "printing" ? " has-strip" : ""}`}>
          <svg className="pb-svg" viewBox="0 0 640 520" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden>
            <defs><pattern id="pb-dots" width="4.2" height="4.2" patternUnits="userSpaceOnUse"><circle cx="2.1" cy="2.1" r="1.55" fill="currentColor" /></pattern></defs>
            {/* shapes used only to measure where the stitches go */}
            <g ref={measure} visibility="hidden">{SHAPES.map((s, i) => <path key={i} d={s.d} />)}</g>
            <g className="pb-float">
              {layer("sign")}
              {/* sign text, halftone dotted */}
              <text x="320" y="53" textAnchor="middle" dominantBaseline="central" fill="url(#pb-dots)" stroke="none" fontFamily="Anton, Impact, sans-serif" fontSize="44" letterSpacing="3" transform="rotate(-1.2 320 53)">photobooth</text>
            </g>
            {layer("body")}
            <g className="pb-sway">
              {layer("curtain")}
              {layer("fold")}
            </g>
          </svg>
          {stage === "outside" && (
            <button className="pb-enter" onClick={enter}>step inside →</button>
          )}
          {/* the printed strip slides out of the slot, then drops */}
          {stage === "printing" && strip && (
            <div className="pb-slotbox">
              <div className="pb-drop">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={strip} alt="Your photo strip" />
              </div>
            </div>
          )}
        </div>
      )}

      {stage === "inside" && (
        <div className="pb-inside">
          <div className="pb-frame">
            <canvas ref={preview} className="pb-live" aria-label="Live preview of your camera, with the vintage filter" />
            <video ref={video} playsInline muted className="pb-video" />
            {count !== null && <span className="pb-count display" aria-live="assertive">{count}</span>}
            {shot > 0 && <span className="pb-shot">{shot} / {SHOTS}</span>}
            {flash && <span className="pb-flash" />}
          </div>
          <div className="pb-controls">
            <div className="pb-inks" role="radiogroup" aria-label="Ink colour">
              {INKS.map((k) => (
                <button key={k.name} role="radio" aria-checked={ink.name === k.name} aria-label={k.name} style={{ ["--k" as string]: k.ink }} onClick={() => setInk(k)} disabled={shot > 0} />
              ))}
            </div>
            <button className="pb-go" onClick={start} disabled={shot > 0}>{shot > 0 ? "smile…" : "take 3 photos"}</button>
            <button className="pb-leave" onClick={() => { stop(); setStage("outside"); }} disabled={shot > 0}>leave</button>
          </div>
        </div>
      )}

      {stage === "printing" && (
        <div className="pb-after">
          <button className="pb-go" onClick={save}>download strip</button>
          <button className="pb-leave" onClick={again}>take another</button>
        </div>
      )}
      {err && <p className="pb-err" role="alert">{err}</p>}
    </div>
  );
}
