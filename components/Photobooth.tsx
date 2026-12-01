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

// each photo gets its own cross-stitched border: ornamental scrolls, hopping rabbits, or hearts
const SCROLL = [
  "0111100011100",
  "1000010100010",
  "1011010100110",
  "1001000011100",
  "0110001111000",
  "0000011111000",
  "0001111110110",
  "0011110000110",
  "0110011000000",
  "0100001000000",
  "0110011000000",
  "0011110000000",
];
// running hares, one stretched out mid-leap and one gathered, after an old stamp print
const HARE_LONG = [
  "0000000000000000001000",
  "0000000000000000001100",
  "0000000000000000011110",
  "0001111111111111111111",
  "0111111111111111111110",
  "1111111111111111111000",
  "0110011111000000110000",
  "1100000011100000011000",
  "1000000000110000001110",
];
const HARE_TUCK = [
  "0000000000000100",
  "0000000000001100",
  "0000111111011110",
  "0011111111111111",
  "0111111111111110",
  "1111111111111100",
  "1111111111110000",
  "0111001111000000",
  "0011100011100000",
  "0110000001110000",
];
const HEART = ["01010", "11111", "01110", "00100"];
function stitchBorder(g: CanvasRenderingContext2D, w: number, h: number, ink: string, s = 1, variant = 0) {
  const c = 6 * s, k = c * 0.42, inset = 12 * s;
  const X = (x: number, y: number) => { g.moveTo(x - k, y - k); g.lineTo(x + k, y + k); g.moveTo(x - k, y + k); g.lineTo(x + k, y - k); };
  const art = (rows: string[], x0: number, y0: number, fx = false, fy = false) => rows.forEach((row, j) => [...row].forEach((ch, i) => {
    if (ch !== "1") return;
    const ii = fx ? row.length - 1 - i : i, jj = fy ? rows.length - 1 - j : j;
    X(x0 + ii * c + c / 2, y0 + jj * c + c / 2);
  }));
  const line = (x1: number, y1: number, x2: number, y2: number, every = 1) => {
    const n = Math.max(1, Math.round(Math.hypot(x2 - x1, y2 - y1) / c));
    for (let i = 0; i <= n; i += every) X(x1 + ((x2 - x1) * i) / n, y1 + ((y2 - y1) * i) / n);
  };
  g.save(); g.strokeStyle = ink; g.lineWidth = 1.7 * s; g.lineCap = "round";
  g.shadowColor = "rgba(255,251,240,.9)"; g.shadowBlur = 2 * s; // a paper halo so thread reads on any photo
  g.beginPath();
  const v = variant % 3;
  if (v === 0) {
    // ornamental scrolls in the four corners only
    const cw = SCROLL[0].length * c, ch = SCROLL.length * c;
    art(SCROLL, inset, inset); art(SCROLL, w - inset - cw, inset, true); art(SCROLL, inset, h - inset - ch, false, true); art(SCROLL, w - inset - cw, h - inset - ch, true, true);
  } else if (v === 1) {
    // a little run of hares across the top-right corner, no frame
    const hc = c * 0.8, gap = hc * 3;
    const hares = [HARE_LONG, HARE_TUCK, HARE_LONG];
    const total = hares.reduce((t, hh) => t + hh[0].length * hc, 0) + gap * 2;
    let x = w - inset - total;
    const cs = c; // draw at the smaller cell size
    hares.forEach((hh, i) => {
      hh.forEach((row, j) => [...row].forEach((chh, ii) => { if (chh === "1") { const k2 = hc * 0.42, px = x + ii * hc + hc / 2, py = inset + (i === 1 ? 0 : hc * 1.5) + j * hc + hc / 2; g.moveTo(px - k2, py - k2); g.lineTo(px + k2, py + k2); g.moveTo(px - k2, py + k2); g.lineTo(px + k2, py - k2); } }));
      x += hh[0].length * hc + gap;
    });
    void cs; void line;
  } else {
    // a ring of little hearts
    const hw = HEART[0].length * c, hh = HEART.length * c, nx = Math.floor((w - inset * 2) / (hw + c * 2)), ny = Math.floor((h - inset * 2 - hh * 2) / (hh + c * 3));
    for (let i = 0; i < nx; i++) {
      const x = inset + i * ((w - inset * 2 - hw) / (nx - 1));
      art(HEART, x, inset); art(HEART, x, h - inset - hh);
    }
    for (let j = 1; j <= ny; j++) {
      const y = inset + j * ((h - inset * 2 - hh) / (ny + 1));
      art(HEART, inset, y); art(HEART, w - inset - hw, y);
    }
  }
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

/* The booth: a sculptural, three-quarter view (front face, a side receding to the right, a lid on
   top), embroidered in clean, even cross stitch over soft airbrushed cobalt shading. The curtain
   hangs in the doorway, pulled back to show the stool, and drifts gently. */
const FRONT = "M84 168 C 84 156, 92 150, 104 150 L 412 150 C 424 150, 430 156, 430 168 L 430 512 C 430 520, 424 524, 416 524 L 98 524 C 90 524, 84 520, 84 512 Z";
const SIDE = "M430 168 C 430 156, 436 148, 446 144 L 544 112 C 554 109, 560 114, 560 124 L 560 468 C 560 476, 556 481, 548 484 L 444 520 C 436 522, 430 518, 430 510 Z";
const LID = "M104 150 L 412 150 C 420 150, 426 148, 434 145 L 536 114 C 542 112, 538 108, 530 108 L 226 108 C 214 108, 206 110, 198 113 L 100 146 C 96 148, 98 150, 104 150 Z";
const DOOR = "M250 524 L 250 236 C 250 208, 270 190, 298 190 L 364 190 C 392 190, 410 208, 410 236 L 410 524";
const CURTAIN = "M256 204 C 300 198, 362 208, 406 202 L 408 522 C 392 528, 374 516, 356 524 C 346 526, 338 520, 330 523 C 336 470, 350 414, 372 364 C 332 322, 280 268, 256 204 Z";
const FOLDS = Array.from({ length: 6 }, (_, i) => {
  // each fold flows from the rod, gathers at the tie-back, and fans out to the floor
  const x0 = 270 + i * 24, xw = 378 + i * 5.5, xb = 342 + i * 12.5, sw = i % 2 ? 9 : -8;
  return `M${x0} 208 C ${x0 + sw} 260, ${xw - 14 - sw} 312, ${xw} 362 C ${xw + 8} 410, ${xb - sw} 466, ${xb} 518`;
});
type Grp = "booth" | "curtain" | "fold";
const SHAPES: { d: string; step?: number; grp: Grp }[] = [
  { d: LID, grp: "booth" }, { d: FRONT, grp: "booth" }, { d: SIDE, grp: "booth" },
  { d: "M470 160 L 470 494", step: 9, grp: "booth" }, { d: "M510 146 L 510 480", step: 9, grp: "booth" }, // side panel seams
  { d: DOOR, grp: "booth" },
  { d: "M150 394 C 150 388, 154 386, 160 386 L 200 386 C 206 386, 210 388, 210 394", step: 7, grp: "booth" }, // slot
  // stool, inside the doorway
  { d: "M268 444 C 268 436, 332 434, 332 444 C 332 452, 268 453, 268 444 Z", grp: "booth" }, { d: "M300 454 L 300 512", grp: "booth" }, { d: "M280 516 C 292 512, 308 512, 320 516", grp: "booth" },
  { d: "M254 202 L 408 200", step: 7, grp: "curtain" }, // rod
  { d: CURTAIN, grp: "curtain" },
  ...FOLDS.map((d) => ({ d, step: 9, grp: "fold" as Grp })),
  { d: "M372 362 C 384 370, 398 368, 408 360", step: 6, grp: "curtain" }, // tie-back
];
type Stitch = [number, number];
function stitchPath(p: SVGPathElement, step: number): Stitch[] {
  const out: Stitch[] = [], len = p.getTotalLength(), n = Math.max(1, Math.round(len / step)), st = len / n;
  for (let i = 0; i < n; i++) { const q = p.getPointAtLength(i * st + st / 2); out.push([+q.x.toFixed(1), +q.y.toFixed(1)]); }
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
  const shotRef = useRef(shot); shotRef.current = shot;
  const [zoom, setZoom] = useState(false);
  const [ejecting, setEjecting] = useState(false);
  const [ej, setEj] = useState<{ dx: number; dy: number; s: number } | null>(null);
  const boothRef = useRef<HTMLDivElement>(null);
  const printRef = useRef<HTMLButtonElement>(null);

  // the strip comes out of the booth's slot, then flies down into place while the booth fades
  // (measured once the strip image has loaded, so we know its real size)
  const launch = () => {
    if (stage !== "printing" || !ejecting || ej) return;
    const svg = boothRef.current?.querySelector("svg"), btn = printRef.current;
    if (!svg || !btn) return;
    const r = svg.getBoundingClientRect(), b = btn.getBoundingClientRect();
    if (!b.width) return;
    const sx = r.left + (180 / 640) * r.width, sy = r.top + (394 / 590) * r.height;
    setEj({ dx: sx - (b.left + b.width / 2), dy: sy - b.top, s: ((46 / 640) * r.width) / b.width });
    window.setTimeout(() => { setEjecting(false); setEj(null); }, 3300);
  };
  const busy = useRef(false);

  // turn every outline into evenly spaced cross stitches
  useEffect(() => {
    const g = measure.current; if (!g) return;
    const paths = Array.from(g.querySelectorAll("path"));
    setStitches(paths.map((p, i) => stitchPath(p, SHAPES[i].step ?? 7.5)));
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
        flashPhoto(frame(pose, (i - 1) * 0.12 * (j % 2 ? -1 : 1)), FW, FH, cg, FW, FH, false); stitchBorder(cg, FW, FH, INKS[k].ink, 1, i);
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
      if (v.videoWidth) { flashPhoto(v, v.videoWidth, v.videoHeight, g, c.width, c.height); stitchBorder(g, c.width, c.height, inkRef.current.ink, c.width / FW, Math.max(0, shotRef.current - 1)); }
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
      flashPhoto(v, v.videoWidth, v.videoHeight, cg, FW, FH); stitchBorder(cg, FW, FH, inkRef.current.ink, 1, i);
      shots.current.push(c);
      await new Promise((r) => setTimeout(r, 180)); setFlash(false);
      await new Promise((r) => setTimeout(r, 500));
    }
    setShot(0);
    setStrip(build());
    stop(); setEj(null); setEjecting(!matchMedia("(prefers-reduced-motion: reduce)").matches); setStage("printing"); busy.current = false;
  };

  const again = () => { setStrip(null); setZoom(false); enter(); };
  const save = () => {
    if (!strip) return;
    const a = document.createElement("a"); a.href = strip; a.download = `ramjeetsingh-photobooth-${Date.now()}.png`; a.click();
  };

  const X = ([x, y]: Stitch, k: string, h = 2.2) => <path key={k} d={`M${x - h} ${y - h}L${x + h} ${y + h}M${x - h} ${y + h}L${x + h} ${y - h}`} />;
  const layer = (grp: Grp) => SHAPES.map((sh, i) => sh.grp !== grp ? null : (
    <g key={i} className={grp === "fold" ? "pb-fold" : undefined} style={grp === "fold" ? { animationDelay: `${-i * 0.9}s`, animationDuration: `${5.5 + (i % 3) * 0.9}s` } : undefined}>
      {(stitches[i] ?? []).map((st, j) => X(st, `${i}-${j}`, sh.step && sh.step > 8 ? 1.9 : 2.2))}
    </g>
  ));


  return (
    <div className="pb" style={{ ["--pb" as string]: ink.ink }}>
      {(stage === "outside" || (stage === "printing" && ejecting)) && (
        <div className={`pb-booth${stage === "printing" ? " pb-ghost" : ""}`} ref={boothRef}>
          <svg className="pb-svg" viewBox="0 0 640 590" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden>
            <defs>
              <pattern id="pb-dots" width="4.2" height="4.2" patternUnits="userSpaceOnUse"><circle cx="2.1" cy="2.1" r="1.55" fill="currentColor" /></pattern>
              <filter id="pb-air" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="34" /></filter>
              <filter id="pb-soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="7" /></filter>
              <linearGradient id="pb-side" x1="0" y1="0" x2="1" y2="0.4"><stop offset="0" stopColor="currentColor" stopOpacity=".34" /><stop offset="1" stopColor="currentColor" stopOpacity=".08" /></linearGradient>
              <linearGradient id="pb-lid" x1="0" y1="1" x2="0.3" y2="0"><stop offset="0" stopColor="currentColor" stopOpacity=".16" /><stop offset="1" stopColor="currentColor" stopOpacity=".02" /></linearGradient>
              <radialGradient id="pb-front" cx=".25" cy=".2" r="1.1"><stop offset="0" stopColor="currentColor" stopOpacity="0" /><stop offset=".55" stopColor="currentColor" stopOpacity=".05" /><stop offset="1" stopColor="currentColor" stopOpacity=".2" /></radialGradient>
              <radialGradient id="pb-inside" cx=".35" cy=".78" r=".8"><stop offset="0" stopColor="currentColor" stopOpacity=".08" /><stop offset=".6" stopColor="currentColor" stopOpacity=".32" /><stop offset="1" stopColor="currentColor" stopOpacity=".55" /></radialGradient>
              <linearGradient id="pb-cloth" x1="0" y1="0" x2="1" y2="0">
                {[0, 0.18, 0.36, 0.52, 0.66, 0.78, 0.88, 1].map((o, i) => <stop key={i} offset={o} stopColor={i % 2 ? "#ffffff" : "#dfe2ff"} />)}
              </linearGradient>
            </defs>
            {/* shapes used only to measure where the stitches go */}
            <g ref={measure} visibility="hidden">{SHAPES.map((sh, i) => <path key={i} d={sh.d} />)}</g>
            {/* airbrushed atmosphere behind the booth */}
            <g filter="url(#pb-air)" fill="currentColor" stroke="none" className="pb-haze">
              <ellipse cx="300" cy="320" rx="270" ry="210" opacity=".16" />
              <ellipse cx="540" cy="170" rx="120" ry="110" opacity=".22" />
              <ellipse cx="110" cy="470" rx="110" ry="90" opacity=".14" />
            </g>
            <ellipse cx="330" cy="540" rx="250" ry="20" fill="currentColor" opacity=".28" stroke="none" filter="url(#pb-soft)" />
            {/* soft shading on each face, then the stitched outlines */}
            <g stroke="none">
              {[LID, SIDE, FRONT].map((d, i) => <path key={i} d={d} fill="#fff" />)}
              <path d={LID} fill="url(#pb-lid)" />
              <path d={SIDE} fill="url(#pb-side)" />
              <path d={FRONT} fill="url(#pb-front)" />
              <path d={DOOR + " Z"} fill="url(#pb-inside)" />
            </g>
            {/* sample strips float on the front, slightly tilted */}
            {[0, 1, 2, 3].map((k) => samples[k] && (
              <image key={k} href={samples[k]} x={102 + k * 34} y={196 + (k % 2) * 6} width="30" height="82" preserveAspectRatio="xMidYMin meet" transform={`rotate(${[-4, 3, -2, 5][k]} ${117 + k * 34} 236)`} style={{ filter: "drop-shadow(0 4px 6px rgba(20,30,140,.25))" }} />
            ))}
            {layer("booth")}
            <g className="pb-sway">
              <path d={CURTAIN} fill="url(#pb-cloth)" stroke="none" />
              {layer("curtain")}
              {layer("fold")}
            </g>
            {/* the name floats above, in halftone dots, with a soft glow */}
            <g className="pb-float">
              <text x="320" y="66" textAnchor="middle" dominantBaseline="central" fill="currentColor" opacity=".25" filter="url(#pb-soft)" stroke="none" fontFamily="Anton, Impact, sans-serif" fontSize="62" letterSpacing="4">photobooth</text>
              <text x="320" y="66" textAnchor="middle" dominantBaseline="central" fill="url(#pb-dots)" stroke="none" fontFamily="Anton, Impact, sans-serif" fontSize="62" letterSpacing="4">photobooth</text>
            </g>
          </svg>
          {stage === "outside" && (
            <button className="pb-enter" onClick={enter}>step inside →</button>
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

      {stage === "printing" && strip && (
        <div className="pb-result">
          {/* the strip prints out of a stitched slot, then settles */}
          <button className="pb-print" ref={printRef} onClick={() => setZoom(true)} aria-label="See your strip bigger">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={strip} alt="Your photo strip" onLoad={launch} className={ej ? "eject" : ejecting ? "pending" : undefined}
              style={ej ? { ["--dx" as string]: `${ej.dx}px`, ["--dy" as string]: `${ej.dy}px`, ["--s" as string]: ej.s } : undefined} />
          </button>
          <div className={`pb-after${ejecting ? " later" : ""}`}>
            <button className="pb-go" onClick={save}>download strip</button>
            <button className="pb-leave" onClick={again}>take another</button>
          </div>
        </div>
      )}
      {zoom && strip && (
        <div className="pb-zoom" role="dialog" aria-label="Your photo strip" onClick={() => setZoom(false)}
          onKeyDown={(e) => e.key === "Escape" && setZoom(false)} tabIndex={-1} ref={(el) => el?.focus()}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={strip} alt="Your photo strip, full size" />
          <button className="pb-zoom-x" onClick={() => setZoom(false)}>close</button>
        </div>
      )}
      {err && <p className="pb-err" role="alert">{err}</p>}
    </div>
  );
}
