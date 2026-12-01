"use client";
import { useCallback, useEffect, useRef, useState } from "react";

/* A small online photobooth. Step in, take three photos, and the booth prints a vintage strip
   (your chosen ink as a duotone, with grain and a soft vignette) in a halftone-dotted frame,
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

/* Vintage photo-booth print: black and white with auto levels (so a dark room or a bright window
   still shows your face), an S-curve, grain and a vignette, then mapped to a duotone:
   deep ink in the shadows, the ink in the mid-tones, warm paper in the highlights. */
function vintage(src: CanvasImageSource, sw: number, sh: number, out: CanvasRenderingContext2D, ow: number, oh: number, ink: string, mirror = true) {
  if (!sw || !sh || !ow || !oh) return;
  const ar = ow / oh, sar = sw / sh;
  let cw = sw, ch = sh;
  if (sar > ar) cw = sh * ar; else ch = sw / ar;
  const cx = (sw - cw) / 2, cy = (sh - ch) / 2;
  out.save();
  out.filter = "grayscale(1) blur(0.4px)";
  if (mirror) { out.translate(ow, 0); out.scale(-1, 1); }
  out.drawImage(src, cx, cy, cw, ch, 0, 0, ow, oh);
  out.restore();
  const img = out.getImageData(0, 0, ow, oh), d = img.data;
  // levels from the 2nd and 98th percentile, sampled
  const hist = new Uint32Array(256); let n = 0;
  for (let i = 0; i < d.length; i += 4 * 7) { hist[d[i]]++; n++; }
  let acc = 0, lo = 0, hi = 255;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc < n * 0.02) lo = v; if (acc < n * 0.98) hi = v; }
  const span = Math.max(30, hi - lo);
  const k = hex(ink), deep = k.map((c) => c * 0.42), lut: number[][] = [];
  for (let v = 0; v < 256; v++) {
    let t = Math.min(1, Math.max(0, (v - lo) / span));
    t = t * t * (3 - 2 * t) * 0.8 + t * 0.2; // gentle S-curve
    lut.push(t < 0.5 ? deep.map((c, j) => c + (k[j] - c) * (t / 0.5)) : k.map((c, j) => c + (PAPER[j] - c) * ((t - 0.5) / 0.5)));
  }
  for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
    const i = (y * ow + x) * 4;
    const dx = x / ow - 0.5, dy = y / oh - 0.5, vig = 1 - 0.55 * (dx * dx + dy * dy) * 2;
    const g = (Math.random() - 0.5) * 34;
    const v = Math.max(0, Math.min(255, Math.round(d[i] * vig + g * 0.5 + (lo * (1 - vig)))));
    const c = lut[v];
    d[i] = c[0] + g * 0.3; d[i + 1] = c[1] + g * 0.3; d[i + 2] = c[2] + g * 0.3;
  }
  out.putImageData(img, 0, 0);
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

/* The booth drawing, as shapes that get cross-stitched: each outline becomes a row of little X
   stitches along its length. `fill` paints paper behind the shape first, so the curtain hides
   the stool behind it. Order matters: later shapes sit on top. */
const R = (x: number, y: number, w: number, h: number) => `M${x} ${y}h${w}v${h}h${-w}Z`;
const L = (x1: number, y1: number, x2: number, y2: number) => `M${x1} ${y1}L${x2} ${y2}`;
const CURTAIN = "M366 136 L596 136 L596 502 L408 502 C 420 452, 446 404, 474 356 C 440 300, 384 226, 366 136 Z";
const FOLDS = Array.from({ length: 7 }, (_, i) => {
  // each fold runs from the rod, through the tie-back waist, and fans out to the floor
  const x0 = 384 + i * 30, xw = 482 + i * 16, xb = 418 + i * 26;
  return `M${x0} 140 C ${x0} 240, ${xw} 300, ${xw} 356 C ${xw} 410, ${xb} 450, ${xb} 500`;
});
const SHAPES: { d: string; fill?: boolean; step?: number }[] = [
  { d: R(120, 12, 400, 78) }, { d: R(132, 24, 376, 54), step: 9 },
  { d: L(200, 90, 200, 108) }, { d: L(440, 90, 440, 108) },
  { d: R(40, 108, 560, 396) }, { d: L(40, 130, 600, 130), step: 9 }, { d: L(330, 130, 330, 504) },
  { d: R(66, 156, 218, 138) },
  { d: R(150, 350, 50, 16) }, { d: L(150, 374, 200, 374), step: 9 },
  // stool, then the curtain pulled across it, tied back
  { d: "M366 430 a40 10 0 1 0 80 0 a40 10 0 1 0 -80 0" }, { d: L(406, 440, 406, 496) }, { d: L(384, 498, 428, 498) },
  { d: L(334, 136, 596, 136) },
  { d: CURTAIN, fill: true },
  ...FOLDS.map((d) => ({ d, step: 9 })),
  { d: "M474 352 Q 535 366, 596 352" },
];
type Stitch = [number, number];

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

  // turn every outline into evenly spaced cross stitches
  useEffect(() => {
    const g = measure.current; if (!g) return;
    const paths = Array.from(g.querySelectorAll("path"));
    setStitches(paths.map((p, i) => {
      const len = p.getTotalLength(), step = SHAPES[i].step ?? 7.5, out: Stitch[] = [];
      for (let t = step / 2; t < len; t += step) { const q = p.getPointAtLength(t); out.push([+q.x.toFixed(1), +q.y.toFixed(1)]); }
      return out;
    }));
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
      const bgd = g.createRadialGradient(FW / 2, FH * 0.4, 20, FW / 2, FH / 2, FW * 0.7); bgd.addColorStop(0, "#f4f4f4"); bgd.addColorStop(1, "#6a6a6a");
      g.fillStyle = bgd; g.fillRect(0, 0, FW, FH);
      g.translate(FW / 2, FH * 0.53); g.scale(2.6, 2.6); g.rotate(tilt); g.strokeStyle = "#111"; g.fillStyle = "#111"; g.lineWidth = 8; g.lineCap = "round"; g.lineJoin = "round";
      g.beginPath(); g.arc(0, -52, 16, 0, 6.283); g.fill();
      g.beginPath(); g.moveTo(0, -34); g.lineTo(0, 16); g.stroke();
      pose.arms.forEach(([x, y]) => { g.beginPath(); g.moveTo(0, -22); g.lineTo(x * 42, -22 + y * 30); g.stroke(); });
      pose.legs.forEach(([x, y]) => { g.beginPath(); g.moveTo(0, 16); g.lineTo(x * 40, 16 + y * 46); g.stroke(); });
      return c;
    };
    document.fonts.ready.then(() => setSamples([0, 3, 1, 5].map((k, j) => {
      const frames = poses.map((pose, i) => {
        const c = document.createElement("canvas"); c.width = FW; c.height = FH;
        vintage(frame(pose, (i - 1) * 0.12 * (j % 2 ? -1 : 1)), FW, FH, c.getContext("2d", { willReadFrequently: true })!, FW, FH, INKS[k].ink, false);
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
      if (v.videoWidth) vintage(v, v.videoWidth, v.videoHeight, g, c.width, c.height, inkRef.current.ink);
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
      vintage(v, v.videoWidth, v.videoHeight, c.getContext("2d", { willReadFrequently: true })!, FW, FH, inkRef.current.ink);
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

  const X = (x: number, y: number, k: string, h = 2.3) => <path key={k} d={`M${x - h} ${y - h}L${x + h} ${y + h}M${x - h} ${y + h}L${x + h} ${y - h}`} />;

  return (
    <div className="pb" style={{ ["--pb" as string]: ink.ink }}>
      {stage !== "inside" && (
        <div className={`pb-booth${stage === "printing" ? " has-strip" : ""}`}>
          <svg className="pb-svg" viewBox="0 0 640 520" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden>
            <defs><pattern id="pb-dots" width="4.2" height="4.2" patternUnits="userSpaceOnUse"><circle cx="2.1" cy="2.1" r="1.55" fill="currentColor" /></pattern></defs>
            {/* shapes used only to measure where the stitches go */}
            <g ref={measure} visibility="hidden">{SHAPES.map((s, i) => <path key={i} d={s.d} />)}</g>
            {SHAPES.map((s, i) => (
              <g key={i}>
                {s.fill && <path d={s.d} fill="#fffdf7" stroke="none" />}
                {i === 7 && <path d={s.d} fill="#fffdf7" stroke="none" />}
                {(stitches[i] ?? []).map(([x, y], j) => X(x, y, `${i}-${j}`, s.step ? 2 : 2.3))}
                {/* sample strips sit inside their window */}
                {i === 7 && [0, 1, 2, 3].map((k) => samples[k] && (
                  <image key={k} href={samples[k]} x={80 + k * 50} y="166" width="44" height="118" preserveAspectRatio="xMidYMin meet" />
                ))}
              </g>
            ))}
            {/* sign text, halftone dotted */}
            <text x="320" y="52" textAnchor="middle" dominantBaseline="central" fill="url(#pb-dots)" stroke="none" fontFamily="Anton, Impact, sans-serif" fontSize="44" letterSpacing="3">photobooth</text>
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
