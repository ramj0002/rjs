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
  // levels from the 4th and 96th percentile, so the face fills the range and the background stays light
  const L = new Float32Array(cols * rows);
  for (let i = 0; i < L.length; i++) L[i] = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11;
  const sorted = Array.from(L).sort((x, y) => x - y);
  const lo = sorted[Math.floor(L.length * 0.04)], hi = sorted[Math.floor(L.length * 0.96)];
  const span = Math.max(30, hi - lo);
  out.fillStyle = "#fffdf7"; out.fillRect(0, 0, ow, oh);
  out.fillStyle = ink; out.strokeStyle = ink; out.lineCap = "round";
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const v = Math.pow(1 - Math.min(1, Math.max(0, (L[y * cols + x] - lo) / span)), 1.25); // darkness 0..1
    if (style === "dots") {
      const r = v * cell * 0.62;
      if (r < 0.5) continue;
      out.beginPath(); out.arc(x * cell + cell / 2 + (y % 2 ? cell / 2 : 0), y * cell + cell / 2, r, 0, 6.283); out.fill();
    } else {
      if (v < 0.1) continue;
      const px = x * cell + cell / 2, py = y * cell + cell / 2, h = cell * (0.18 + 0.32 * v);
      out.lineWidth = cell * (0.1 + 0.2 * v);
      out.globalAlpha = 0.7 + 0.3 * v;
      out.beginPath(); out.moveTo(px - h, py + h); out.lineTo(px + h, py - h); out.stroke();
      out.globalAlpha = 1;
      out.beginPath(); out.moveTo(px - h, py - h); out.lineTo(px + h, py + h); out.stroke();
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

// shading dots for the booth drawing
const SHADE: [number, number, number][] = [];
for (let y = 138, row = 0; y < 500; y += 8, row++) for (let x = 46 + (row % 2) * 4; x < 596; x += 8) {
  let r = 0;
  if (x > 334) { const f = 0.5 - 0.5 * Math.cos(((x - 336) / 29) * Math.PI * 2); r = (0.35 + 1.6 * f) * (0.55 + 0.45 * (y - 134) / 366); }
  else if (x < 326) {
    if (x > 64 && x < 286 && y > 154 && y < 296) continue; // sample window
    if (x > 140 && x < 210 && y > 340 && y < 378) continue; // slot
    r = 0.2 + 1.7 * Math.pow((y - 134) / 366, 1.6) * (0.6 + 0.4 * (326 - x) / 280);
  }
  if (r > 0.3) SHADE.push([x, y, +r.toFixed(2)]);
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
  const video = useRef<HTMLVideoElement>(null);
  const preview = useRef<HTMLCanvasElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const shots = useRef<HTMLCanvasElement[]>([]);
  const inkRef = useRef(ink); inkRef.current = ink;
  const [style, setStyle] = useState<Style>("stitch");
  const styleRef = useRef(style); styleRef.current = style;
  const [samples, setSamples] = useState<string[]>([]);

  // sample strips for the booth window, made from my own photo with the same renderer
  useEffect(() => {
    const img = new Image(); img.src = "/about/me.webp";
    img.onload = () => {
      const crops: [number, number][] = [[1, 0.3], [1.5, 0.25], [2.1, 0.2]];
      setSamples([0, 1, 2, 3].map((k) => {
        const frames = crops.map(([z, oy]) => {
          const c = document.createElement("canvas"); c.width = FW; c.height = FH;
          render(img, img.naturalWidth, img.naturalHeight, c.getContext("2d")!, FW, FH, INKS[[0, 1, 3, 5][k]].ink, 12, k % 2 ? "dots" : "stitch", false, z, oy);
          return c;
        });
        return makeStrip(frames, INKS[[0, 1, 3, 5][k]].ink);
      }));
    };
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
        render(v, v.videoWidth, v.videoHeight, g, c.width, c.height, inkRef.current.ink, Math.max(9, c.width / 64), styleRef.current);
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
      render(v, v.videoWidth, v.videoHeight, c.getContext("2d")!, FW, FH, inkRef.current.ink, 10, styleRef.current);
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
          <svg className="pb-svg" viewBox="0 0 640 520" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            {/* sign */}
            <rect x="120" y="12" width="400" height="78" rx="6" />
            <rect x="132" y="24" width="376" height="54" rx="4" strokeWidth="2" />
            <line x1="200" y1="90" x2="200" y2="108" /><line x1="440" y1="90" x2="440" y2="108" />
            {/* booth body */}
            <rect x="40" y="108" width="560" height="396" rx="4" />
            <line x1="40" y1="130" x2="600" y2="130" strokeWidth="2" />
            <line x1="330" y1="130" x2="330" y2="504" />
            {/* halftone shading */}
            <g fill="currentColor" stroke="none" opacity=".55">
              {SHADE.map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r} />)}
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
            {/* curtain, rod to floor */}
            <line x1="334" y1="136" x2="596" y2="136" strokeWidth="2" />
            {Array.from({ length: 9 }, (_, i) => 336 + i * 29).map((x, i) => (
              <path key={i} d={`M${x} 136 C ${x + 6} 220, ${x - 6} 300, ${x + 3} 380 S ${x - 3} 460, ${x + 2} 502`} strokeWidth="2.5" />
            ))}
            {/* sign text, centred in the sign */}
            <text x="320" y="52" textAnchor="middle" dominantBaseline="central" fill="currentColor" stroke="none" fontFamily="Anton, Impact, sans-serif" fontSize="40" letterSpacing="3">photobooth</text>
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
