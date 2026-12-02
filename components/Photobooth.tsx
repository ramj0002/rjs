"use client";
import { useCallback, useEffect, useRef, useState } from "react";

/* A small online photobooth. Step in, take three photos, and the booth prints a vintage strip
   (a direct-flash, late-90s point-and-shoot look, with a printed border) in a halftone-dotted frame in your ink,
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
const COUNTDOWN = 3000; // ms per photo
const FW = 480, FH = 360; // one photo on the strip (landscape; phones held upright take 360 x 480)
// phones held upright get a tall viewfinder and tall photos
const portrait = () => typeof window !== "undefined" && matchMedia("(max-width: 600px) and (orientation: portrait)").matches;
// any phone, upright or sideways: the viewfinder follows the camera's own shape
const phone = () => typeof window !== "undefined" && matchMedia("(max-width: 600px) and (orientation: portrait), (orientation: landscape) and (max-height: 500px)").matches;
// on phones the viewfinder takes the camera's own shape (set from the live feed), so the preview,
// the photos and the strip all show the camera's full view with nothing cropped or zoomed
const feedRatio = (v: HTMLVideoElement | null) => (v && v.videoWidth ? v.videoHeight / v.videoWidth : 4 / 3);
const PAPER = [255, 251, 240];
const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

/* Late-90s point-and-shoot look: harsh direct flash (bright centre, darker surroundings), crushed
   blacks, high contrast, warm skin and cool blues, muted colours elsewhere, and film grain.
   The photo keeps its own colours; the ink colour only goes on the frame and the borders. */
const CURVE = (() => {
  const lut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) {
    let x = Math.max(0, (v / 255 - 0.07) / 0.93); // crush the blacks
    x = 0.4 * x + 0.6 * (x * x * (3 - 2 * x)); // strong S-curve
    lut[v] = Math.round(Math.pow(x, 1.08) * 255);
  }
  return lut;
})();
export type Look = "original" | "after hours" | "noir" | "2004" | "daydream" | "blueprint";
export const LOOKS: { id: Look; name: string }[] = [
  { id: "original", name: "Original" }, { id: "after hours", name: "After Hours" }, { id: "noir", name: "Noir" },
  { id: "2004", name: "2004" }, { id: "daydream", name: "Daydream" }, { id: "blueprint", name: "Blueprint" },
];
const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);
const smooth = (x: number) => x * x * (3 - 2 * x);
const CUR_NOIR = Uint8ClampedArray.from({ length: 256 }, (_, v) => { const x = Math.max(0, (v / 255 - 0.1) / 0.85); return Math.min(1, smooth(Math.min(1, x)) * 1.04) * 255; });

/* Six looks, all applied the same way to the live view, the photos and the strip.
   Original: the camera, just exposed well.
   After Hours: late-90s direct flash (hot centre, crushed blacks, warm skin, cool shadows, grain).
   Noir: hard black and white, deep shadows, heavy grain, a dark vignette.
   2004: an early compact digital: cool cast, lifted blacks, soft low-res pixels, an orange date stamp.
   Daydream: soft pastel film, low contrast, a pink-warm haze and a glow round the highlights.
   Blueprint: a cyanotype, Prussian blue into paper white with a fine print grain. */
function flashPhoto(src: CanvasImageSource, sw: number, sh: number, out: CanvasRenderingContext2D, ow: number, oh: number, mirror = true, look: Look = "after hours") {
  if (!sw || !sh || !ow || !oh) return;
  const ar = ow / oh, sar = sw / sh;
  let cw = sw, ch = sh;
  if (sar > ar) cw = sh * ar; else ch = sw / ar;
  const cx = (sw - cw) / 2, cy = (sh - ch) / 2;
  out.save();
  out.imageSmoothingEnabled = true;
  if (mirror) { out.translate(ow, 0); out.scale(-1, 1); }
  if (look === "2004") {
    // a 0.3-megapixel sensor: draw small, then blow it back up
    const t = document.createElement("canvas"); t.width = Math.max(1, Math.round(ow / 3)); t.height = Math.max(1, Math.round(oh / 3));
    t.getContext("2d")!.drawImage(src, cx, cy, cw, ch, 0, 0, t.width, t.height);
    out.imageSmoothingEnabled = false; out.drawImage(t, 0, 0, ow, oh);
  } else out.drawImage(src, cx, cy, cw, ch, 0, 0, ow, oh);
  out.restore();
  const img = out.getImageData(0, 0, ow, oh), d = img.data;
  // auto exposure from the histogram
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
      let r = d[i], g = d[i + 1], b = d[i + 2];
      if (look === "original") {
        const k = 230 / Math.max(80, hi - lo);
        d[i] = clamp((r - lo * 0.6) * k); d[i + 1] = clamp((g - lo * 0.6) * k); d[i + 2] = clamp((b - lo * 0.6) * k);
        continue;
      }
      if (look === "after hours") {
        const fl = 1.18 - 1.25 * r2;
        r = (r - lo) * gain * fl; g = (g - lo) * gain * fl; b = (b - lo) * gain * fl;
        const l = (r * 0.3 + g * 0.59 + b * 0.11) / 255;
        const warm = r > g && g > b, blue = b > r && b > g;
        const sat = warm ? 1.05 : blue ? 1.08 : 0.72, gray = l * 255;
        r = gray + (r - gray) * sat; g = gray + (g - gray) * sat; b = gray + (b - gray) * sat;
        const hw = l * l, sw2 = (1 - l) * (1 - l);
        r += 16 * hw - 6 * sw2; g += 5 * hw - 1 * sw2; b += -12 * hw + 12 * sw2;
        const gr = (Math.random() - 0.5) * 26 * (0.6 + 0.4 * (1 - l));
        d[i] = CURVE[clamp(r + gr) | 0]; d[i + 1] = CURVE[clamp(g + gr) | 0]; d[i + 2] = CURVE[clamp(b + gr * 1.1) | 0];
        continue;
      }
      const L = ((r * 0.3 + g * 0.59 + b * 0.11) - lo) * gain;
      if (look === "noir") {
        const v = clamp(L * (1.05 - 0.9 * r2) + (Math.random() - 0.5) * 46);
        const o = CUR_NOIR[v | 0]; d[i] = d[i + 1] = d[i + 2] = o;
      } else if (look === "2004") {
        const k = gain * 0.92;
        r = 22 + (r - lo) * k * 0.94; g = 24 + (g - lo) * k * 1.0; b = 30 + (b - lo) * k * 1.06;
        const gray = (r + g + b) / 3; r = gray + (r - gray) * 0.8; g = gray + (g - gray) * 0.8; b = gray + (b - gray) * 0.8;
        const nz = (Math.random() - 0.5) * 14;
        d[i] = clamp(r + nz); d[i + 1] = clamp(g + nz); d[i + 2] = clamp(b + nz * 1.4);
      } else if (look === "daydream") {
        const k = gain * 0.78;
        r = 52 + (r - lo) * k; g = 44 + (g - lo) * k * 0.97; b = 50 + (b - lo) * k * 0.98;
        const gray = (r + g + b) / 3; r = gray + (r - gray) * 0.7 + 10; g = gray + (g - gray) * 0.7; b = gray + (b - gray) * 0.7 + 6;
        const nz = (Math.random() - 0.5) * 10;
        d[i] = clamp(r + nz); d[i + 1] = clamp(g + nz); d[i + 2] = clamp(b + nz);
      } else { // blueprint
        const t = smooth(Math.min(1, Math.max(0, L / 255 * (1.05 - 0.5 * r2) + (Math.random() - 0.5) * 0.12)));
        d[i] = 16 + (238 - 16) * t; d[i + 1] = 46 + (240 - 46) * t; d[i + 2] = 112 + (236 - 112) * t;
      }
    }
  }
  out.putImageData(img, 0, 0);
  if (look === "daydream") { // a soft glow round the highlights
    out.save(); out.globalCompositeOperation = "screen"; out.globalAlpha = 0.45; out.filter = `blur(${Math.max(2, ow / 60)}px)`;
    out.drawImage(out.canvas, 0, 0, out.canvas.width, out.canvas.height, 0, 0, ow, oh); out.restore();
  }
  if (look === "2004") { // the date stamp
    const f = Math.max(9, ow / 22), dt = new Date();
    const stamp = `'${String(dt.getFullYear()).slice(2)} ${String(dt.getMonth() + 1).padStart(2, " ")} ${String(dt.getDate()).padStart(2, " ")}`;
    out.save(); out.font = `bold ${f}px ui-monospace, Menlo, monospace`; out.textAlign = "right"; out.textBaseline = "bottom";
    out.fillStyle = "rgba(255, 140, 40, .92)"; out.shadowColor = "rgba(255, 110, 0, .8)"; out.shadowBlur = f / 4;
    out.fillText(stamp, ow - f * 0.9, oh - f * 0.7); out.restore();
  }
}

// each photo gets its own border, in the chosen frame ink: Ram's scroll flourish in all four
// corners, a run of hares across the top right, or a ring of cross-stitched hearts
const ART: Record<string, HTMLImageElement | null> = { corner: null, hares: null };
if (typeof window !== "undefined") {
  (["corner", "hares"] as const).forEach((k) => { const im = new Image(); im.src = `/photobooth/${k}.png`; im.onload = () => (ART[k] = im); });
}
const tinted = (im: HTMLImageElement, ink: string, w: number, h: number) => {
  const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
  const g = c.getContext("2d")!;
  g.drawImage(im, 0, 0, c.width, c.height);
  g.globalCompositeOperation = "source-in"; g.fillStyle = ink; g.fillRect(0, 0, c.width, c.height);
  return c;
};
// a cross-stitched heart: every square is one X
const HEART = [
  "01110001110",
  "11111011111",
  "11111111111",
  "11111111111",
  "01111111110",
  "00111111100",
  "00011111000",
  "00001110000",
  "00000100000",
];
// borders are drawn once per size, ink and design, then stamped onto every frame: drawing the heart
// border's ~2,000 stitches live on each camera frame was what made the third photo lag
const BORDERS = new Map<string, HTMLCanvasElement>();
function photoBorder(g: CanvasRenderingContext2D, w: number, h: number, ink: string, variant = 0) {
  const key = `${w}x${h}|${ink}|${variant % 3}|${ART.corner ? 1 : 0}${ART.hares ? 1 : 0}`;
  let c = BORDERS.get(key);
  if (!c) {
    c = document.createElement("canvas"); c.width = w; c.height = h;
    drawBorder(c.getContext("2d")!, w, h, ink, variant);
    if (BORDERS.size > 40) BORDERS.clear();
    BORDERS.set(key, c);
  }
  g.drawImage(c, 0, 0);
}
function drawBorder(g: CanvasRenderingContext2D, w: number, h: number, ink: string, variant = 0) {
  const inset = w * 0.025;
  g.save();
  g.shadowColor = "rgba(255,251,240,.75)"; g.shadowBlur = Math.max(1, w / 300);
  const v = variant % 3;
  if (v === 0 && ART.corner) {
    const ch = Math.min(h * 0.6, w * 0.46 * (ART.corner.height / ART.corner.width)), cw = ch * (ART.corner.width / ART.corner.height), t = tinted(ART.corner, ink, cw, ch);
    ([[1, 1], [-1, 1], [1, -1], [-1, -1]] as const).forEach(([sx, sy]) => {
      g.save(); g.translate(sx > 0 ? inset : w - inset, sy > 0 ? inset : h - inset); g.scale(sx, sy); g.drawImage(t, 0, 0); g.restore();
    });
  } else if (v === 1 && ART.hares) {
    const hw = w * 0.5, hh = hw * (ART.hares.height / ART.hares.width);
    g.drawImage(tinted(ART.hares, ink, hw, hh), w - inset - hw, inset * 1.2);
  } else if (v === 2) {
    // a ring of cross-stitched hearts round the edge
    const c = w / 150, k = c * 0.36, hw = HEART[0].length * c, hh = HEART.length * c;
    g.strokeStyle = ink; g.lineWidth = c * 0.26; g.lineCap = "round";
    const heart = (x0: number, y0: number) => HEART.forEach((row, j) => [...row].forEach((ch, i) => {
      if (ch !== "1") return;
      const x = x0 + i * c + c / 2, y = y0 + j * c + c / 2;
      g.moveTo(x - k, y - k); g.lineTo(x + k, y + k); g.moveTo(x - k, y + k); g.lineTo(x + k, y - k);
    }));
    g.beginPath();
    const nx = Math.max(2, Math.floor((w - inset * 2) / (hw + c * 3))), ny = Math.max(0, Math.floor((h - inset * 2 - hh * 2) / (hh + c * 3)));
    for (let i = 0; i < nx; i++) { const x = inset + i * ((w - inset * 2 - hw) / (nx - 1)); heart(x, inset); heart(x, h - inset - hh); }
    for (let j = 1; j <= ny; j++) { const y = inset + j * ((h - inset * 2 - hh) / (ny + 1)); heart(inset, y); heart(w - inset - hw, y); }
    g.stroke();
  }
  g.restore();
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
  const FW = frames[0].width, FH = frames[0].height;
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

type Stage = "outside" | "entering" | "inside" | "leaving" | "printing";

// the dispensing slot on the riso artwork (booth-ink.webp is 1600 x 1400)
const SLOT = { x: 423 / 1600, y: 895 / 1400 };

export default function Photobooth() {
  const [stage, setStage] = useState<Stage>("outside");
  const [ink, setInk] = useState(INKS[0]);
  const [count, setCount] = useState<number | null>(null);
  const [shot, setShot] = useState(0);
  const [flash, setFlash] = useState(false);
  const [strip, setStrip] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [zoom, setZoom] = useState(false);
  const [ring, setRing] = useState<{ t0: number; n: number } | null>(null);
  const [pulse, setPulse] = useState(0);
  const [ejecting, setEjecting] = useState(false);
  const [ej, setEj] = useState<{ dx: number; dy: number; s: number } | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const preview = useRef<HTMLCanvasElement>(null);
  const unitRef = useRef<HTMLDivElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const shots = useRef<HTMLCanvasElement[]>([]);
  const inkRef = useRef(ink); inkRef.current = ink;
  const [look, setLook] = useState<Look>("after hours");
  const lookRef = useRef(look); lookRef.current = look;
  const thumbs = useRef<(HTMLCanvasElement | null)[]>([]);
  const shotRef = useRef(shot); shotRef.current = shot;
  const busy = useRef(false);
  const boothRef = useRef<HTMLDivElement>(null);
  const printRef = useRef<HTMLButtonElement>(null);
  const reduced = () => typeof window !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

  const stop = () => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; };
  // while inside, the booth is the whole screen: no page scroll behind it
  useEffect(() => {
    const inside = stage === "inside" || stage === "entering" || stage === "leaving";
    document.documentElement.classList.toggle("pb-locked", inside);
    return () => document.documentElement.classList.remove("pb-locked");
  }, [stage]);
  useEffect(() => stop, []);

  // step inside: ask for the camera while the curtain draws back and we walk in
  const enter = async () => {
    setErr(null);
    setStage("entering");
    const walk = new Promise((r) => setTimeout(r, reduced() ? 0 : 1500));
    try {
      // ask for the camera in the same shape as the screen: an upright phone gets an upright picture,
      // so the tall viewfinder isn't cropped out of a landscape one (that looked zoomed in and soft)
      const up = portrait();
      const s = await navigator.mediaDevices.getUserMedia({ video: up
        ? { facingMode: "user", width: { ideal: 1080 }, height: { ideal: 1920 }, aspectRatio: { ideal: 9 / 16 } }
        : { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false });
      stream.current = s;
      await walk;
      setStage("inside");
    } catch {
      setStage("outside");
      setErr("The booth needs your camera. Allow camera access in your browser, then try again.");
    }
  };
  const leave = () => {
    if (shot > 0) return;
    stop(); setStage("leaving");
    setTimeout(() => setStage("outside"), reduced() ? 0 : 700);
  };

  // live preview in the viewfinder: the flash look, with the next photo's border in the frame ink
  useEffect(() => {
    if (stage !== "inside") return;
    const v = video.current!, c = preview.current!;
    v.srcObject = stream.current; v.play().catch(() => {});
    const g = c.getContext("2d", { willReadFrequently: true })!; let raf = 0, tick = 0;
    const draw = () => {
      const want = phone() ? [640, Math.round(640 * feedRatio(v))] : [640, 480];
      if (v.videoWidth) unitRef.current?.style.setProperty("--ar", `${v.videoWidth} / ${v.videoHeight}`);
      if (c.width !== want[0] || c.height !== want[1]) { c.width = want[0]; c.height = want[1]; }
      if (v.videoWidth && ++tick % 8 === 1) thumbs.current.forEach((t, k) => { if (t) flashPhoto(v, v.videoWidth, v.videoHeight, t.getContext("2d", { willReadFrequently: true })!, t.width, t.height, true, LOOKS[k].id); });
      if (v.videoWidth) { flashPhoto(v, v.videoWidth, v.videoHeight, g, c.width, c.height, true, lookRef.current); photoBorder(g, c.width, c.height, inkRef.current.ink, Math.max(0, shotRef.current - 1)); }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [stage]);

  const build = useCallback(() => makeStrip(shots.current, inkRef.current.ink), []);

  const start = async () => {
    if (busy.current) return; busy.current = true;
    (navigator as Navigator & { vibrate?: (n: number) => boolean }).vibrate?.(12);
    shots.current = [];
    const v = video.current!;
    for (let i = 0; i < SHOTS; i++) {
      setShot(i + 1);
      // one clock for everything: the ring (a 3 s linear CSS animation started now), the numbers,
      // and the capture when 3 s have passed
      setRing({ t0: performance.now(), n: i });
      await new Promise<void>((done) => {
        const t0 = performance.now();
        const tick = () => {
          const e = performance.now() - t0;
          if (e >= COUNTDOWN) { done(); return; }
          setCount(3 - Math.floor(e / 1000));
          requestAnimationFrame(tick);
        };
        tick();
      });
      setCount(null); setRing(null); setFlash(true); setPulse((p) => p + 1);
      const [pw, ph] = phone() ? (feedRatio(v) > 1 ? [360, Math.round(360 * feedRatio(v))] : [FW, Math.round(FW * feedRatio(v))]) : [FW, FH];
      const c = document.createElement("canvas"); c.width = pw; c.height = ph;
      const cg = c.getContext("2d", { willReadFrequently: true })!;
      flashPhoto(v, v.videoWidth, v.videoHeight, cg, pw, ph, true, lookRef.current); photoBorder(cg, pw, ph, inkRef.current.ink, i);
      shots.current.push(c);
      await new Promise((r) => setTimeout(r, 180)); setFlash(false);
      await new Promise((r) => setTimeout(r, 500));
    }
    setShot(0);
    setStrip(build());
    stop(); setEj(null); setEjecting(!reduced()); setStage("printing"); busy.current = false;
  };

  // the strip comes out of the booth's slot, then drops down into place while the booth fades
  const launch = () => {
    if (stage !== "printing" || !ejecting || ej) return;
    const box = boothRef.current, btn = printRef.current;
    if (!box || !btn) return;
    const r = box.getBoundingClientRect(), b = btn.getBoundingClientRect();
    if (!b.width) return;
    setEj({ dx: r.left + SLOT.x * r.width - (b.left + b.width / 2), dy: r.top + SLOT.y * r.height - b.top, s: ((112 / 1600) * r.width) / b.width });
    window.setTimeout(() => { setEjecting(false); setEj(null); }, 3300);
  };

  const again = () => { setStrip(null); setZoom(false); enter(); };
  // phones: the share sheet (Save Image puts it in Photos); elsewhere, a normal download
  const save = async () => {
    if (!strip) return;
    const name = `ramjeetsingh-photobooth-${Date.now()}.png`;
    const blob = await (await fetch(strip)).blob();
    const file = new File([blob], name, { type: "image/png" });
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
    if (nav.canShare?.({ files: [file] }) && matchMedia("(pointer: coarse)").matches) {
      try { await navigator.share({ files: [file], title: "my photo strip" }); return; } catch (e) { if ((e as Error).name === "AbortError") return; }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };


  const showBooth = stage === "outside" || stage === "entering" || stage === "leaving" || (stage === "printing" && ejecting);
  const showInside = stage === "inside" || stage === "entering" || stage === "leaving";

  return (
    <div className={`pb pb-${stage}`} style={{ ["--pb" as string]: ink.ink }}>
      {/* fabric ripple for the curtains: slow, drifting noise bends the cloth */}
      <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden>
        <filter id="pb-flow" x="-5%" y="0" width="110%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.006 0.018" numOctaves="2" seed="4">
            <animate attributeName="baseFrequency" dur="9s" values="0.006 0.018;0.008 0.013;0.005 0.02;0.006 0.018" repeatCount="indefinite" />
          </feTurbulence>
          <feDisplacementMap in="SourceGraphic" scale="14" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </svg>
      {showBooth && (
        <div className={`pb-booth${stage === "printing" ? " pb-ghost" : ""}`} ref={boothRef}>
          {/* the riso art is printed in the chosen ink: each picture is an ink mask filled with it */}
          <span className="pb-ink pb-body" style={{ ["--m" as string]: "url(/photobooth/booth-ink.webp)" }} />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="pb-body" src="/photobooth/booth-strips.webp" alt="" draggable={false} />
          <span className="pb-plate">3 photos · 1 strip</span>
          <span className="pb-curtain">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="pb-cloth" src="/photobooth/curtain.webp" alt="" draggable={false} />
            <span className="pb-ink" style={{ ["--m" as string]: "url(/photobooth/curtain-ink.webp)" }} />
          </span>
          {/* a sample strip slowly feeds out of the dispensing slot */}
          {stage === "outside" && (
            <div className="pb-feed" aria-hidden>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/photobooth/strip.webp" alt="" draggable={false} />
            </div>
          )}
          {stage === "outside" && <button className="pb-enter" onClick={enter}>come in!</button>}
        </div>
      )}

      {showInside && (
        <div className="pb-in" role="dialog" aria-modal="true" aria-label="Inside the photobooth"
          onKeyDown={(e) => e.key === "Escape" && leave()} tabIndex={-1} ref={(el) => { if (el && stage === "inside" && !el.contains(document.activeElement)) el.focus(); }}>
          <span className="pb-wall" aria-hidden />
          <span className="pb-ink pb-drape pb-drape-l" style={{ ["--m" as string]: "url(/photobooth/drape-ink.webp)" }} />
          <span className="pb-ink pb-drape pb-drape-r" style={{ ["--m" as string]: "url(/photobooth/drape-ink.webp)" }} />
          <div className="pb-top">
            <button className="pb-out" onClick={leave} disabled={shot > 0}><span aria-hidden>←</span> step out</button>
          </div>
          <div className="pb-console">
          <div className="pb-stage">
            <div className="pb-unit" ref={unitRef}>
              <canvas ref={preview} className="pb-live" aria-label="Your camera, through the booth's lens" />
              <span className="pb-ink pb-unit-img" style={{ ["--m" as string]: "url(/photobooth/unit-ink.webp)" }} />
              <video ref={video} playsInline muted className="pb-video" />
              {/* the countdown shows on the screen itself */}
              {count !== null && <span key={`${shot}-${count}`} className="pb-count display" aria-live="assertive">{count}</span>}
              {shot > 0 && <span className="pb-shotno">photo {shot} of {SHOTS}</span>}
            </div>
          </div>
          <div className="pb-panel">
            <div className="pb-ctl pb-ctl-look">
              <span className="pb-lbl" id="pb-look-lbl">film</span>
              <div className="pb-looks" role="radiogroup" aria-labelledby="pb-look-lbl">
                {LOOKS.map((l, k) => (
                  <button key={l.id} role="radio" aria-checked={look === l.id} onClick={() => setLook(l.id)} disabled={shot > 0}>
                    <canvas ref={(el) => { thumbs.current[k] = el; }} width={72} height={54} aria-hidden />
                    <span>{l.name}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="pb-ctl pb-ctl-ink">
              <span className="pb-lbl" id="pb-ink-lbl">frame colour</span>
              <div className="pb-keys" role="radiogroup" aria-labelledby="pb-ink-lbl">
                {INKS.map((k) => (
                  <button key={k.name} role="radio" aria-checked={ink.name === k.name} aria-label={k.name} title={k.name} style={{ ["--k" as string]: k.ink }} onClick={() => setInk(k)} disabled={shot > 0} />
                ))}
              </div>
              <span className="pb-val">{ink.name}</span>
            </div>
            <div className="pb-ctl pb-ctl-go">
              <button className={`pb-shutter${shot > 0 ? " busy" : ""}`} onClick={start} disabled={shot > 0 || stage !== "inside"} aria-label="Start: take 3 photos">
                {/* the countdown runs round the collar, clockwise, once per photo */}
                <svg className="pb-ring" viewBox="0 0 100 100" aria-hidden>
                  <circle className="pb-ring-track" cx="50" cy="50" r="46" pathLength={100} />
                  {ring && <circle key={ring.n} className="pb-ring-fill" cx="50" cy="50" r="46" pathLength={100} style={{ animationDuration: `${COUNTDOWN}ms` }} />}
                </svg>
                {count !== null && <span key={`n${count}`} className="pb-shutter-n">{count}</span>}
                {pulse > 0 && <span key={`p${pulse}`} className="pb-pulse" aria-hidden />}
              </button>
              <span className="pb-lbl">{shot > 0 ? "smile!" : "take 3 photos"}</span>
            </div>
          </div>
          </div>
          {flash && <span className="pb-flash" />}
        </div>
      )}

      {stage === "printing" && strip && (
        <div className="pb-result">
          <button className="pb-print" ref={printRef} onClick={() => setZoom(true)} aria-label="See your strip bigger">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={strip} alt="Your photo strip" onLoad={launch} className={ej ? "eject" : ejecting ? "pending" : undefined}
              style={ej ? { ["--dx" as string]: `${ej.dx}px`, ["--dy" as string]: `${ej.dy}px`, ["--s" as string]: ej.s } : undefined} />
          </button>
          <div className={`pb-after${ejecting ? " later" : ""}`}>
            <button className="pb-go" onClick={save}>save strip</button>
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
