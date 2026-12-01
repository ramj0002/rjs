"use client";
import { useCallback, useEffect, useRef, useState } from "react";

/* A small online photobooth. Step in, take three photos, and the booth prints a cross-stitch
   strip that slides out of the slot and drops. Everything happens in the visitor's browser:
   the camera feed and photos never leave their device. */

const INKS = [
  { name: "blue", ink: "#2e37fe" },
  { name: "pink", ink: "#fb4bb6" },
  { name: "purple", ink: "#9f49be" },
  { name: "teal", ink: "#3fb0c0" },
  { name: "yellow", ink: "#e0aa00" },
  { name: "red", ink: "#ff3333" },
];
const STYLES = ["stitch", "dots"] as const;
type Style = (typeof STYLES)[number];
const SHOTS = 3;
const FW = 480, FH = 360; // one photo on the strip

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);

/* Draw an image as cross stitches (or halftone dots): darker areas get bigger, heavier marks.
   zoom/oy crop in for the sample strips. */
function render(src: CanvasImageSource, sw: number, sh: number, out: CanvasRenderingContext2D, ow: number, oh: number,
  ink: string, cell: number, style: Style, mirror = true, zoom = 1, oy = 0.5) {
  const cols = Math.round(ow / cell), rows = Math.round(oh / cell);
  if (!cols || !rows || !sw || !sh) return;
  const tmp = document.createElement("canvas"); tmp.width = cols; tmp.height = rows;
  const t = tmp.getContext("2d", { willReadFrequently: true })!;
  const ar = ow / oh, sar = sw / sh;
  let cw = sw, ch = sh;
  if (sar > ar) cw = sh * ar; else ch = sw / ar;
  cw /= zoom; ch /= zoom;
  const cx = (sw - cw) / 2, cy = (sh - ch) * oy;
  if (mirror) { t.translate(cols, 0); t.scale(-1, 1); }
  t.drawImage(src, cx, cy, cw, ch, 0, 0, cols, rows);
  const d = t.getImageData(0, 0, cols, rows).data;
  // tone: luminance, a little sharpening so eyes and mouth read, then levels from the 1st and 99th
  // percentile, so a dark room or a bright window doesn't swallow the face
  const L0 = new Float32Array(cols * rows);
  for (let i = 0; i < L0.length; i++) L0[i] = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11;
  const L = new Float32Array(cols * rows);
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    let sum = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= cols || yy >= rows) continue; sum += L0[yy * cols + xx]; n++;
    }
    const v = L0[y * cols + x]; L[y * cols + x] = v + (v - sum / n) * 0.6;
  }
  const sorted = Array.from(L).sort((x, y) => x - y);
  const lo = sorted[Math.floor(L.length * 0.01)], hi = sorted[Math.floor(L.length * 0.99)];
  const span = Math.max(40, hi - lo);
  out.fillStyle = "#fffdf7"; out.fillRect(0, 0, ow, oh);
  out.fillStyle = ink; out.strokeStyle = ink; out.lineCap = "round";
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const v = Math.pow(1 - Math.min(1, Math.max(0, (L[y * cols + x] - lo) / span)), 1.1); // darkness 0..1
    if (style === "dots") {
      const r = Math.sqrt(v) * cell * 0.6; // area follows darkness, so tones stay even
      if (r < 0.45) continue;
      out.beginPath(); out.arc(x * cell + cell / 2 + (y % 2 ? cell / 2 : 0), y * cell + cell / 2, r, 0, 6.283); out.fill();
    } else {
      // real cross stitch: every stitch is the same full X, and tone comes from which squares get one
      // (ordered dither), plus a lighter thread for the in-between squares
      const th = BAYER[(y % 4) * 4 + (x % 4)];
      const px = x * cell + cell / 2, py = y * cell + cell / 2, hh = cell * 0.38;
      if (v > th) { out.globalAlpha = 1; out.lineWidth = cell * 0.26; }
      else if (v > th * 0.55 && v > 0.12) { out.globalAlpha = 0.35; out.lineWidth = cell * 0.2; }
      else continue;
      out.beginPath(); out.moveTo(px - hh, py + hh); out.lineTo(px + hh, py - hh); out.moveTo(px - hh, py - hh); out.lineTo(px + hh, py + hh); out.stroke();
    }
  }
  out.globalAlpha = 1;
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

function makeStrip(frames: HTMLCanvasElement[], ink: string) {
  const pad = 28, gap = 18, foot = 120;
  const c = document.createElement("canvas");
  c.width = FW + pad * 2; c.height = pad + frames.length * FH + (frames.length - 1) * gap + foot;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fffdf7"; g.fillRect(0, 0, c.width, c.height);
  frames.forEach((s, i) => g.drawImage(s, pad, pad + i * (FH + gap)));
  const y = c.height - foot / 2;
  flowerPath(g, pad + 26, y, 26, ink);
  g.fillStyle = ink; g.textBaseline = "middle";
  g.font = "32px Anton, Impact, sans-serif"; g.fillText("ramjeetsingh.com", pad + 64, y - 6);
  g.font = "italic 20px Baskervville, Georgia, serif";
  g.fillText(new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }).toLowerCase(), pad + 64, y + 26);
  return c.toDataURL("image/png");
}

// the booth is drawn like the footer flowers: dotted lines, and halftone fields that are
// densest in the middle of each panel and fade out to its edges
type Dot = [number, number, number, number];
const SHADE: Dot[] = [];
const field = (x0: number, y0: number, x1: number, y1: number, cx: number, cy: number, R: number, max: number, skip?: (x: number, y: number) => boolean, fold = false) => {
  for (let y = y0, row = 0; y < y1; y += 7, row++) for (let x = x0 + (row % 2) * 3.5; x < x1; x += 7) {
    if (skip?.(x, y)) continue;
    let k = Math.max(0, 1 - Math.hypot((x - cx) / R, (y - cy) / (R * 1.1)));
    if (fold) k *= 0.35 + 0.65 * (0.5 - 0.5 * Math.cos(((x - 470) / 21) * Math.PI * 2));
    k = Math.pow(k, 0.8);
    const r = 0.3 + max * k;
    if (k > 0.03) SHADE.push([x, y, +r.toFixed(2), +(0.35 + 0.55 * k).toFixed(2)]);
  }
};
field(46, 136, 326, 502, 186, 420, 230, 1.9, (x, y) => (x > 62 && x < 288 && y > 152 && y < 298) || (x > 140 && x < 210 && y > 340 && y < 378));
field(468, 140, 596, 502, 540, 330, 200, 2.0, undefined, true); // gathered curtain
field(334, 140, 466, 502, 400, 470, 130, 1.2, (x, y) => Math.hypot((x - 400) / 46, (y - 432) / 12) < 1 || (x > 396 && x < 404 && y > 440)); // floor shadow inside

type Stage = "outside" | "inside" | "printing";

export default function Photobooth() {
  const [stage, setStage] = useState<Stage>("outside");
  const [ink, setInk] = useState(INKS[0]);
  const [count, setCount] = useState<number | null>(null);
  const [shot, setShot] = useState(0);
  const [flash, setFlash] = useState(false);
  const [strip, setStrip] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const preview = useRef<HTMLCanvasElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const shots = useRef<HTMLCanvasElement[]>([]);
  const inkRef = useRef(ink); inkRef.current = ink;
  const [style, setStyle] = useState<Style>("stitch");
  const styleRef = useRef(style); styleRef.current = style;
  const [samples, setSamples] = useState<string[]>([]);

  // sample strips for the booth window: a stick figure striking three poses, through the same renderer
  useEffect(() => {
    const poses = [
      { arms: [[-0.9, -0.6], [0.9, -0.6]], legs: [[-0.45, 1], [0.45, 1]] }, // star jump
      { arms: [[-0.7, 0.5], [0.75, -1.0]], legs: [[-0.3, 1], [0.3, 1]] }, // wave
      { arms: [[-0.6, -1.0], [0.6, -1.0]], legs: [[-0.55, 0.9], [0.2, 1]] }, // hands up
    ];
    const frame = (pose: (typeof poses)[number], tilt: number) => {
      const c = document.createElement("canvas"); c.width = 240; c.height = 180;
      const g = c.getContext("2d")!;
      const bgd = g.createRadialGradient(120, 80, 10, 120, 90, 160); bgd.addColorStop(0, "#ffffff"); bgd.addColorStop(1, "#9a9a9a");
      g.fillStyle = bgd; g.fillRect(0, 0, 240, 180);
      g.translate(120, 96); g.scale(1.3, 1.3); g.rotate(tilt); g.strokeStyle = "#000"; g.fillStyle = "#000"; g.lineWidth = 9; g.lineCap = "round"; g.lineJoin = "round";
      g.beginPath(); g.arc(0, -52, 17, 0, 6.283); g.fill();
      g.beginPath(); g.moveTo(0, -34); g.lineTo(0, 16); g.stroke();
      pose.arms.forEach(([x, y]) => { g.beginPath(); g.moveTo(0, -22); g.lineTo(x * 42, -22 + y * 30); g.stroke(); });
      pose.legs.forEach(([x, y]) => { g.beginPath(); g.moveTo(0, 16); g.lineTo(x * 40, 16 + y * 50); g.stroke(); });
      return c;
    };
    document.fonts.ready.then(() => setSamples([0, 3, 1, 5].map((k, j) => {
      const frames = poses.map((pose, i) => {
        const c = document.createElement("canvas"); c.width = FW; c.height = FH;
        const src = frame(pose, (i - 1) * 0.12 * (j % 2 ? -1 : 1));
        render(src, 240, 180, c.getContext("2d")!, FW, FH, INKS[k].ink, 12, j % 2 ? "dots" : "stitch", false);
        return c;
      });
      return makeStrip(frames, INKS[k].ink);
    })));
  }, []);
  const busy = useRef(false);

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

  // live halftone mirror while inside
  useEffect(() => {
    if (stage !== "inside") return;
    const v = video.current!, c = preview.current!;
    v.srcObject = stream.current; v.play().catch(() => {});
    const g = c.getContext("2d")!; let raf = 0;
    const draw = () => {
      if (v.videoWidth) {
        const b = c.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2);
        if (c.width !== Math.round(b.width * dpr)) { c.width = Math.round(b.width * dpr); c.height = Math.round(b.height * dpr); }
        render(v, v.videoWidth, v.videoHeight, g, c.width, c.height, inkRef.current.ink, Math.max(8, c.width / (styleRef.current === "stitch" ? 78 : 64)), styleRef.current);
      }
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
      render(v, v.videoWidth, v.videoHeight, c.getContext("2d")!, FW, FH, inkRef.current.ink, styleRef.current === "stitch" ? 8 : 10, styleRef.current);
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

  return (
    <div className="pb" style={{ ["--pb" as string]: ink.ink }}>
      {stage !== "inside" && (
        <div className={`pb-booth${stage === "printing" ? " has-strip" : ""}`}>
          <svg className="pb-svg" viewBox="0 0 640 520" fill="none" stroke="currentColor" strokeWidth="3.4" strokeDasharray="0 6.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <defs><pattern id="pb-dots" width="4.2" height="4.2" patternUnits="userSpaceOnUse"><circle cx="2.1" cy="2.1" r="1.55" fill="currentColor" /></pattern></defs>
            {/* sign */}
            <rect x="120" y="12" width="400" height="78" rx="6" />
            <rect x="132" y="24" width="376" height="54" rx="4" strokeWidth="2" />
            <line x1="200" y1="90" x2="200" y2="108" /><line x1="440" y1="90" x2="440" y2="108" />
            {/* booth body */}
            <rect x="40" y="108" width="560" height="396" rx="4" />
            <line x1="40" y1="130" x2="600" y2="130" strokeWidth="2" />
            <line x1="330" y1="130" x2="330" y2="504" />
            {/* halftone shading */}
            <g fill="currentColor" stroke="none">
              {SHADE.map(([x, y, r, o], i) => <circle key={i} cx={x} cy={y} r={r} opacity={o} />)}
            </g>
            {/* left side: sample strips window and slot */}
            <rect x="66" y="156" width="218" height="138" rx="3" fill="#fffdf7" />
            {[0, 1, 2, 3].map((i) => (
              <g key={i}>
                {samples[i] && <image href={samples[i]} x={80 + i * 50} y="166" width="44" height="118" preserveAspectRatio="xMidYMin meet" />}
                <rect x={80 + i * 50} y="166" width="44" height="118" strokeWidth="1.5" />
              </g>
            ))}
            <rect x="150" y="350" width="50" height="16" rx="2" fill="#fffdf7" />
            <line x1="150" y1="370" x2="200" y2="370" strokeWidth="2" />
            {/* stool inside, curtain gathered to the right, rod to floor */}
            <ellipse cx="400" cy="430" rx="40" ry="10" /><line x1="400" y1="440" x2="400" y2="496" /><line x1="378" y1="498" x2="422" y2="498" />
            <line x1="334" y1="136" x2="596" y2="136" strokeWidth="2.6" />
            {Array.from({ length: 6 }, (_, i) => 470 + i * 21).map((x, i) => (
              <path key={i} d={`M${x} 136 C ${x + 5} 220, ${x - 5} 300, ${x + 3} 380 S ${x - 3} 460, ${x + 2} 502`} strokeWidth="3" />
            ))}
            <path d="M468 136 C 474 230, 462 320, 470 502" strokeWidth="3" />
            {/* sign text, centred in the sign */}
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
                <img src={strip} alt="Your halftone photo strip" />
              </div>
            </div>
          )}
        </div>
      )}

      {stage === "inside" && (
        <div className="pb-inside">
          <div className="pb-frame">
            <canvas ref={preview} className="pb-live" aria-label="Live halftone preview of your camera" />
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
            <div className="pb-styles" role="radiogroup" aria-label="Print style">
              {STYLES.map((k) => (
                <button key={k} role="radio" aria-checked={style === k} onClick={() => setStyle(k)} disabled={shot > 0}>{k}</button>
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
