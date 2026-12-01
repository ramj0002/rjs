"use client";
import { useCallback, useEffect, useRef, useState } from "react";

/* A small online photobooth. Step in, take four photos, and the booth prints a halftone
   strip that slides out of the slot and drops. Everything happens in the visitor's browser:
   the camera feed and photos never leave their device. */

const INKS = [
  { name: "blue", ink: "#2e37fe" },
  { name: "pink", ink: "#fb4bb6" },
  { name: "red", ink: "#ff3333" },
  { name: "ink", ink: "#151515" },
];
const SHOTS = 4;
const FW = 480, FH = 360; // one photo on the strip

// Draw a camera frame as halftone dots: darker areas get bigger dots.
function halftone(src: CanvasImageSource, sw: number, sh: number, out: CanvasRenderingContext2D, ow: number, oh: number, ink: string, cell: number) {
  const cols = Math.round(ow / cell), rows = Math.round(oh / cell);
  if (!cols || !rows || !sw || !sh) return;
  const tmp = document.createElement("canvas"); tmp.width = cols; tmp.height = rows;
  const t = tmp.getContext("2d", { willReadFrequently: true })!;
  // mirror (like a booth mirror), crop to fill
  const ar = ow / oh, sar = sw / sh;
  let cw = sw, ch = sh, cx = 0, cy = 0;
  if (sar > ar) { cw = sh * ar; cx = (sw - cw) / 2; } else { ch = sw / ar; cy = (sh - ch) / 2; }
  t.translate(cols, 0); t.scale(-1, 1);
  t.drawImage(src, cx, cy, cw, ch, 0, 0, cols, rows);
  const d = t.getImageData(0, 0, cols, rows).data;
  out.fillStyle = "#fffdf7"; out.fillRect(0, 0, ow, oh);
  out.fillStyle = ink;
  // light contrast stretch so faces read
  let lo = 255, hi = 0;
  for (let i = 0; i < d.length; i += 4) { const l = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11; if (l < lo) lo = l; if (l > hi) hi = l; }
  const span = Math.max(40, hi - lo);
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const i = (y * cols + x) * 4;
    const l = (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11 - lo) / span;
    const r = Math.pow(1 - Math.min(1, Math.max(0, l)), 0.9) * cell * 0.56;
    if (r < 0.35) continue;
    out.beginPath(); out.arc(x * cell + cell / 2 + (y % 2 ? cell / 2 : 0), y * cell + cell / 2, r, 0, 6.283); out.fill();
  }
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
        halftone(v, v.videoWidth, v.videoHeight, g, c.width, c.height, inkRef.current.ink, Math.max(7, c.width / 70));
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [stage]);

  const build = useCallback(() => {
    const pad = 28, gap = 18, foot = 120;
    const c = document.createElement("canvas");
    c.width = FW + pad * 2; c.height = pad + SHOTS * FH + (SHOTS - 1) * gap + foot;
    const g = c.getContext("2d")!;
    g.fillStyle = "#fffdf7"; g.fillRect(0, 0, c.width, c.height);
    shots.current.forEach((s, i) => g.drawImage(s, pad, pad + i * (FH + gap)));
    const y = c.height - foot / 2;
    flowerPath(g, pad + 26, y, 26, inkRef.current.ink);
    g.fillStyle = inkRef.current.ink; g.textBaseline = "middle";
    g.font = "32px Anton, Impact, sans-serif"; g.fillText("ramjeetsingh.com", pad + 64, y - 6);
    g.font = "italic 20px Baskervville, Georgia, serif";
    g.fillText(new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }).toLowerCase(), pad + 64, y + 26);
    return c.toDataURL("image/png");
  }, []);

  const start = async () => {
    if (busy.current) return; busy.current = true;
    shots.current = [];
    const v = video.current!;
    for (let i = 0; i < SHOTS; i++) {
      setShot(i + 1);
      for (let n = 3; n >= 1; n--) { setCount(n); await new Promise((r) => setTimeout(r, 750)); }
      setCount(null); setFlash(true);
      const c = document.createElement("canvas"); c.width = FW; c.height = FH;
      halftone(v, v.videoWidth, v.videoHeight, c.getContext("2d")!, FW, FH, inkRef.current.ink, 8);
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
            {/* left side: sample strips window and slot */}
            <rect x="70" y="160" width="210" height="130" rx="3" />
            {[0, 1, 2, 3, 4].map((i) => <rect key={i} x={86 + i * 39} y="174" width="24" height="102" strokeWidth="2" />)}
            <rect x="150" y="350" width="50" height="16" rx="2" />
            <line x1="150" y1="370" x2="200" y2="370" strokeWidth="2" />
            {/* curtain */}
            {[0, 1, 2, 3, 4, 5, 6].map((i) => <path key={i} d={`M${352 + i * 28} 134 C ${360 + i * 28} 200, ${344 + i * 28} 260, ${356 + i * 28} 330 S ${350 + i * 28} 400, ${358 + i * 28} 420`} strokeWidth="2.5" />)}
            <path d="M342 420 C 400 430, 470 430, 548 420" strokeWidth="2.5" />
            {/* stool */}
            <ellipse cx="452" cy="452" rx="40" ry="10" /><line x1="452" y1="462" x2="452" y2="500" /><line x1="430" y1="500" x2="474" y2="500" />
            {/* mirror on the side */}
            <rect x="560" y="150" width="28" height="120" rx="3" strokeWidth="2" />
          </svg>
          <p className="pb-sign display">photobooth</p>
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
            <button className="pb-go" onClick={start} disabled={shot > 0}>{shot > 0 ? "smile…" : "take 4 photos"}</button>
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
      <p className="pb-privacy">Photos are made in your browser and never uploaded.</p>
    </div>
  );
}
