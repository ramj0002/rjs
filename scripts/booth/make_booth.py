"""Draws the photobooth for /photobooth as a risograph print.

Every part of the booth is first drawn as an ink-density map (0 = paper, 1 = solid ink), then
printed through a rotated halftone screen with grain, uneven ink and a slightly misregistered
line pass, the way a two-pass riso print looks. Outputs (into public/photobooth/):

  booth.webp   the booth body, sample strips in the display window, stool inside
  curtain.webp the curtain, on its own so the page can sway it gently
  strip.webp   a sample photo strip, for the one emerging from the dispensing slot
  inside.webp  the view from the stool: lens, viewfinder, control panel, curtains

Sample photos are frames from Ram's own Walk the Future (XYR) runway film.
Run:  python3 scripts/booth/make_booth.py <dir with full_*.jpg frames>
"""
import sys, os, math
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

OUT = os.path.join(os.path.dirname(__file__), "../../public/photobooth")
FRAMES = sys.argv[1] if len(sys.argv) > 1 else "/home/claude/booth"
FONT = "/usr/share/fonts/truetype/google-fonts/ofl/anton/Anton-Regular.ttf"
BLUE = (46, 55, 254)
PAPER = (247, 244, 236)
rng = np.random.default_rng(11)

W, H = 1200, 1560


# ---------- printing ----------
def lowfreq(h, w, scale, seed):
    r = np.random.default_rng(seed)
    small = r.random((max(2, h // scale), max(2, w // scale))).astype(np.float32)
    im = Image.fromarray((small * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC)
    return np.asarray(im, np.float32) / 255


def screen(h, w, cell, angle):
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    a = math.radians(angle)
    u = (xx * math.cos(a) + yy * math.sin(a)) * 2 * math.pi / cell
    v = (-xx * math.sin(a) + yy * math.cos(a)) * 2 * math.pi / cell
    return 0.5 - 0.25 * (np.cos(u) + np.cos(v))  # 0 at dot centres, 1 between dots


def halftone(D, cell=7.0, angle=22, grain=0.05, seed=1):
    """Density map -> ink coverage, through a riso-like halftone screen."""
    h, w = D.shape
    r = np.random.default_rng(seed)
    T = screen(h, w, cell, angle)
    Dn = D + r.normal(0, grain, D.shape).astype(np.float32)
    a = np.clip((Dn - T) / 0.09 + 0.5, 0, 1)
    a[D > 0.97] = 1  # solids print solid
    a[D < 0.015] = 0
    return a


def imperfect(a, seed=2, strength=0.22):
    """Uneven ink laydown, pin-holes and paper tooth."""
    h, w = a.shape
    r = np.random.default_rng(seed)
    lf = lowfreq(h, w, 90, seed) * 0.6 + lowfreq(h, w, 23, seed + 1) * 0.4
    a = a * (1 - strength + strength * (0.35 + 0.65 * lf))
    holes = r.random(a.shape) < 0.012
    a = np.where(holes & (a > 0.6), a * 0.35, a)
    tooth = r.random(a.shape).astype(np.float32)
    a = a * (0.9 + 0.1 * tooth)
    return np.clip(a, 0, 1)


def to_rgba(layers, ink=BLUE, paper=None):
    """Stack ink coverages (overprinting darkens, like riso) into an RGBA image."""
    h, w = layers[0].shape
    keep = np.ones((h, w), np.float32)
    for a in layers:
        keep *= 1 - a
    A = 1 - keep
    over = np.clip(sum(layers) - A, 0, 1)  # where passes overlap
    dark = 1 - 0.38 * np.clip(over / np.maximum(A, 1e-3), 0, 1)
    rgb = np.stack([np.full((h, w), c, np.float32) for c in ink], -1) * dark[..., None]
    if paper is not None:
        base = np.stack([np.full((h, w), c, np.float32) for c in paper], -1)
        rgb = base * (1 - A[..., None]) + rgb * A[..., None]
        return Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8), "RGB")
    out = np.dstack([np.clip(rgb, 0, 255), A * 255]).astype(np.uint8)
    return Image.fromarray(out, "RGBA")


# ---------- drawing helpers (all in density) ----------
def blank():
    return np.zeros((H, W), np.float32)


def mask_poly(pts, round_=0, size=(W, H)):
    m = Image.new("L", size, 0)
    ImageDraw.Draw(m).polygon(pts, fill=255)
    if round_:
        m = m.filter(ImageFilter.GaussianBlur(round_))
        a = np.asarray(m, np.float32) / 255
        return np.clip((a - 0.5) * 8 + 0.5, 0, 1)
    return np.asarray(m, np.float32) / 255


def mask_rrect(x0, y0, x1, y1, r, size=(W, H)):
    m = Image.new("L", size, 0)
    ImageDraw.Draw(m).rounded_rectangle([x0, y0, x1, y1], r, fill=255)
    return np.asarray(m, np.float32) / 255


def mask_ellipse(cx, cy, rx, ry, size=(W, H)):
    m = Image.new("L", size, 0)
    ImageDraw.Draw(m).ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=255)
    return np.asarray(m, np.float32) / 255


def edge(m, width=5):
    """Outline of a mask, as a solid line with slightly rough edges."""
    im = Image.fromarray((m * 255).astype(np.uint8))
    grown = np.asarray(im.filter(ImageFilter.MaxFilter(width | 1)), np.float32) / 255
    shrunk = np.asarray(im.filter(ImageFilter.MinFilter(width | 1)), np.float32) / 255
    e = np.clip(grown - shrunk, 0, 1)
    e = np.asarray(Image.fromarray((e * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.9)), np.float32) / 255
    n = rng.random(e.shape).astype(np.float32)
    return np.clip((e - 0.35 - 0.25 * n) * 3, 0, 1)


def lines(pts_list, width, size=(W, H)):
    m = Image.new("L", size, 0)
    d = ImageDraw.Draw(m)
    for pts in pts_list:
        d.line(pts, fill=255, width=width, joint="curve")
    m = m.filter(ImageFilter.GaussianBlur(0.8))
    e = np.asarray(m, np.float32) / 255
    n = rng.random(e.shape).astype(np.float32)
    return np.clip((e - 0.3 - 0.25 * n) * 3, 0, 1)


def text_mask(txt, font_size, cx, cy, size=(W, H), spacing=0):
    m = Image.new("L", size, 0)
    d = ImageDraw.Draw(m)
    f = ImageFont.truetype(FONT, font_size)
    x = cx - (d.textlength(txt, font=f) + spacing * (len(txt) - 1)) / 2
    for ch in txt:
        d.text((x, cy), ch, font=f, fill=255, anchor="lm")
        x += d.textlength(ch, font=f) + spacing
    return np.asarray(m, np.float32) / 255


def put(D, m, val):
    """Paint density `val` (array or number) where mask m is, over what is there."""
    return D * (1 - m) + m * val


# ---------- photos ----------
CROPS = [  # (frame time, x0, y0, x1, y1) in the 1280x714 frames; all 4:3
    ("1.25", 400, 0, 880, 360), ("0.4", 380, 40, 860, 400), ("2.1", 520, 0, 1040, 390),
    ("10.4", 320, 40, 840, 430), ("11.25", 420, 40, 940, 430), ("9.6", 800, 60, 1280, 420),
    ("1.25", 470, 0, 770, 225), ("3.75", 470, 120, 950, 480), ("4.6", 760, 230, 1280, 620),
    ("10.4", 420, 60, 700, 270), ("8.75", 480, 110, 880, 410), ("11.25", 440, 250, 840, 550),
]


def riso_photo(t, x0, y0, x1, y1, w=480, h=360, seed=0):
    im = Image.open(os.path.join(FRAMES, f"full_{t}.jpg")).convert("L").crop((x0, y0, x1, y1)).resize((w, h), Image.LANCZOS)
    a = np.asarray(im, np.float32) / 255
    lo, hi = np.percentile(a, 2), np.percentile(a, 98)
    a = np.clip((a - lo) / max(0.05, hi - lo), 0, 1)
    a = a * a * (3 - 2 * a)  # contrast
    D = np.clip((1 - a) ** 1.1 * 0.96, 0, 1)
    ink = imperfect(halftone(D, cell=5.2, angle=22, grain=0.07, seed=seed), seed=seed + 5, strength=0.25)
    return ink


STRIP_INKS = [BLUE, (63, 176, 192), (251, 75, 182), (255, 51, 51)]


def strip(index, scale=1.0):
    """A sample strip: three riso photos in blue, a halftone frame in the strip's own colour."""
    fw, fh, pad, gap, foot = 480, 360, 44, 26, 120
    sw, sh = fw + pad * 2, pad + 3 * fh + 2 * gap + foot
    photos = [riso_photo(*CROPS[index * 3 + k], seed=index * 10 + k) for k in range(3)]
    photo_layer = np.zeros((sh, sw), np.float32)
    for k, p in enumerate(photos):
        y = pad + k * (fh + gap)
        photo_layer[y:y + fh, pad:pad + fw] = p
    # frame: halftone density highest at the outer edge, fading in toward the photos
    yy, xx = np.mgrid[0:sh, 0:sw].astype(np.float32)
    e = np.minimum(np.minimum(xx, sw - xx), np.minimum(yy, sh - yy))
    Df = np.clip(1 - e / 46, 0, 1) ** 1.3 * 0.9
    for k in range(3):
        y = pad + k * (fh + gap)
        Df[y - 6:y + fh + 6, pad - 6:pad + fw + 6] = 0
    frame = imperfect(halftone(Df, cell=9, angle=45, grain=0.04, seed=40 + index), seed=50 + index)
    # wordmark in the frame colour
    tm = Image.new("L", (sw, sh), 0)
    d = ImageDraw.Draw(tm)
    d.text((pad + 4, sh - foot / 2 - 6), "ramjeetsingh.com", font=ImageFont.truetype(FONT, 34), fill=255, anchor="lm")
    frame = np.maximum(frame, np.asarray(tm, np.float32) / 255 * 0.95)
    # print: paper, then the frame colour, then blue photos (overprint)
    paper = np.stack([np.full((sh, sw), c, np.float32) for c in PAPER], -1)
    col = STRIP_INKS[index]
    out = paper
    for a, ink in ((frame, col), (photo_layer, BLUE)):
        inkc = np.array(ink, np.float32)
        out = out * (1 - a[..., None]) + (out * inkc / 255) * a[..., None]  # multiply, like overprinted ink
    img = Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), "RGB")
    if scale != 1:
        img = img.resize((int(sw * scale), int(sh * scale)), Image.LANCZOS)
    return img


# ---------- the booth ----------
def booth():
    tone, line = blank(), blank()
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    FX0, FX1, FY0, FY1 = 170, 800, 250, 1395
    SX1, LIFT = 975, 58  # side face reaches x=975 and rises 58px (perspective)

    # floor shadow: a soft halftone pool, darker right under the booth
    sh = np.clip(1 - np.hypot((xx - 600) / 470, (yy - 1418) / 46), 0, 1) ** 1.2 * 0.75
    tone = np.maximum(tone, sh)

    # side face: darker, deepening toward the back and the bottom
    side = mask_poly([(FX1 - 6, FY0 + 6), (SX1, FY0 - LIFT + 18), (SX1, FY1 - LIFT), (FX1 - 6, FY1)], round_=7)
    sd = 0.42 + 0.22 * ((xx - FX1) / (SX1 - FX1)) + 0.14 * ((yy - FY0) / (FY1 - FY0))
    tone = put(tone, side, np.clip(sd, 0, 0.86))
    # side panel seams and a vent
    for sx in (865, 925):
        line = np.maximum(line, lines([[(sx, FY0 - (sx - FX1) * LIFT / (SX1 - FX1) + 40), (sx, FY1 - (sx - FX1) * LIFT / (SX1 - FX1) - 40)]], 4))
    # lid
    lid = mask_poly([(FX0 + 30, FY0 + 2), (FX0 + 110, FY0 - LIFT + 4), (SX1 - 22, FY0 - LIFT + 4), (SX1, FY0 - LIFT + 22), (FX1, FY0 + 2)], round_=10)
    tone = put(tone, lid, 0.2 + 0.12 * ((xx - FX0) / (SX1 - FX0)))
    # front face, lightly shaded: brighter top-left, deeper toward the floor; the rounded
    # corner into the side face rolls darker
    front = mask_rrect(FX0, FY0, FX1, FY1, 46)
    fd = 0.05 + 0.13 * ((yy - FY0) / (FY1 - FY0)) + 0.05 * (1 - (xx - FX0) / (FX1 - FX0))
    fd += np.clip((xx - (FX1 - 46)) / 46, 0, 1) ** 2 * 0.32
    fd += np.clip(((FX0 + 40) - xx) / 40, 0, 1) ** 2 * 0.18
    tone = put(tone, front, fd)
    # sign band across the top, solid ink with the name knocked out
    sign = mask_rrect(FX0 + 28, FY0 + 30, FX1 - 28, FY0 + 148, 18)
    tone = put(tone, sign, 0.93)
    name = text_mask("PHOTOBOOTH", 96, (FX0 + FX1) / 2, FY0 + 92, spacing=6)
    tone = put(tone, name, 0.0)
    # base plinth
    plinth = mask_rrect(FX0 - 8, FY1 - 36, FX1 + 6, FY1 + 10, 10)
    tone = put(tone, plinth, 0.72)
    plinth_s = mask_poly([(FX1, FY1 - 36), (SX1 + 6, FY1 - LIFT - 36), (SX1 + 6, FY1 - LIFT + 10), (FX1, FY1 + 10)], round_=3)
    tone = put(tone, plinth_s, 0.86)

    # doorway: recessed, dark inside, rail exactly on its top edge
    DX0, DX1, DY0 = 505, 772, 470
    door = mask_rrect(DX0, DY0, DX1, FY1 - 36, 6)
    inside = 0.9 - 0.25 * ((yy - DY0) / (FY1 - DY0)) - 0.12 * ((xx - DX0) / (DX1 - DX0))
    tone = put(tone, door, np.clip(inside, 0, 1))
    floor = mask_poly([(DX0, 1300), (DX1, 1300), (DX1, FY1 - 36), (DX0, FY1 - 36)])
    tone = put(tone, floor * door, 0.5)
    # stool: a light seat and post against the dark booth interior
    seat_top = mask_ellipse(588, 1128, 64, 17)
    seat_side = mask_rrect(524, 1128, 652, 1150, 8)
    post = mask_rrect(580, 1150, 596, 1300, 4)
    base = mask_ellipse(588, 1304, 44, 10)
    tone = put(tone, seat_side, 0.42)
    tone = put(tone, seat_top, 0.12)
    tone = put(tone, post, 0.3 + 0.1 * ((xx - 580) / 16))
    tone = put(tone, base, 0.28)
    line = np.maximum(line, edge(np.maximum(seat_top, seat_side), 4))
    # rail
    rail = mask_rrect(DX0 - 10, DY0 - 9, DX1 + 10, DY0 + 7, 7)
    tone = put(tone, rail, 0.98)

    # display window with sample strips, recessed
    WX0, WY0, WX1, WY1 = 212, 462, 468, 958
    win_o = mask_rrect(WX0 - 14, WY0 - 14, WX1 + 14, WY1 + 14, 14)
    tone = put(tone, win_o, 0.3)
    win = mask_rrect(WX0, WY0, WX1, WY1, 8)
    inset = 0.06 + np.clip((WY0 + 34 - yy) / 34, 0, 1) * 0.42 + np.clip((WX0 + 26 - xx) / 26, 0, 1) * 0.3
    tone = put(tone, win, inset)
    line = np.maximum(line, edge(win_o, 5))

    # instruction plate
    plate = mask_rrect(254, 990, 426, 1046, 8)
    tone = put(tone, plate, 0.16)
    tone = put(tone, text_mask("3 PHOTOS · 1 STRIP", 26, 340, 1019, spacing=2), 0.95)

    # dispensing slot: a bezel, a deep slot, a lit lip under it
    SLX0, SLX1, SLY = 262, 418, 1118
    bez = mask_rrect(SLX0 - 18, SLY - 26, SLX1 + 18, SLY + 24, 16)
    tone = put(tone, bez, 0.32)
    slot = mask_rrect(SLX0, SLY - 7, SLX1, SLY + 7, 6)
    tone = put(tone, slot, 1.0)
    lip = mask_rrect(SLX0 - 6, SLY + 9, SLX1 + 6, SLY + 16, 4)
    tone = put(tone, lip, 0.08)
    line = np.maximum(line, edge(bez, 4))

    # silhouettes, printed as the second (line) pass
    line = np.maximum(line, edge(front, 6))
    line = np.maximum(line, edge(np.maximum(side, lid), 6))
    line = np.maximum(line, edge(door, 6))
    line = np.maximum(line, edge(plinth, 4))

    # print the two passes; the line pass sits a hair off-register
    t_ink = imperfect(halftone(tone, cell=7.5, angle=22, grain=0.045, seed=3), seed=4)
    l_ink = imperfect(line * 0.95, seed=6, strength=0.3)
    l_ink = np.roll(np.roll(l_ink, 2, axis=1), 2, axis=0)
    img = to_rgba([t_ink, l_ink])

    # sample strips in the window (already printed, pinned at slight angles)
    for k in range(4):
        s = strip(k, scale=0.17)
        s = s.convert("RGBA").rotate([-3, 2.5, -1.5, 3.5][k], expand=True, resample=Image.BICUBIC)
        x = WX0 + 18 + (k % 2) * 118 + (6 if k == 3 else 0)
        y = WY0 + 16 + (k // 2) * 238
        img.alpha_composite(s, (int(x), int(y)))
    return img


def curtain():
    """The curtain, pushed to the right of the doorway, hanging straight from the rail."""
    CW, CH = 300, 860  # covers x 480..780, y 462..1322 of the booth
    yy, xx = np.mgrid[0:CH, 0:CW].astype(np.float32)
    top = 14
    # left edge drifts out a little toward the floor; hem lifts slightly at the left
    left = 172 - 40 * ((yy / CH) ** 1.6) + 6 * np.sin(yy / 70) + 3 * np.sin(yy / 23)
    right = 288
    hem = CH - 18 - 18 * np.clip((180 - xx) / 180, 0, 1) + 5 * np.sin(xx / 17)
    m = ((xx > left) & (xx < right) & (yy > top) & (yy < hem)).astype(np.float32)
    m = np.asarray(Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2)), np.float32) / 255
    # folds: tight gathers at the rail opening into long soft drapes
    rel = (xx - left) / np.maximum(1, right - left)
    period = 0.2 + 0.07 * (yy / CH)
    ph = rel / period * 2 * math.pi + 0.9 * np.sin(rel * 7.3 + yy / 170) + 0.35 * np.sin(rel * 17 + yy / 64) + 0.25 * np.sin(yy / 41)
    amp = 0.75 + 0.25 * np.sin(rel * 5 + yy / 230)
    fold = 0.5 + 0.5 * np.cos(ph)
    D = 0.14 + 0.52 * amp * fold ** 1.5
    D += 0.18 * np.clip(1 - rel / 0.18, 0, 1)  # shadow side by the opening
    D += 0.12 * np.clip((yy - (hem - 60)) / 60, 0, 1)  # weight gathers at the hem
    D *= m
    # fold valleys get a fine line, the way a print would define them
    valley = np.clip((np.cos(ph) - 0.9) / 0.1, 0, 1) * amp * m * (yy > top + 30)
    ln = np.clip(valley * 1.2 * (0.6 + 0.4 * (yy / CH)), 0, 1)
    # rings along the rail
    rings = Image.new("L", (CW, CH), 0)
    d = ImageDraw.Draw(rings)
    for i in range(7):
        x = 176 + i * 18
        d.ellipse([x - 7, 0, x + 7, 22], outline=255, width=4)
    ln = np.maximum(ln, np.asarray(rings, np.float32) / 255)
    edge_l = np.clip((m - np.asarray(Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(7)), np.float32) / 255) * 2, 0, 1)
    ln = np.maximum(ln, edge_l)
    t_ink = imperfect(halftone(D, cell=7.5, angle=22, grain=0.045, seed=8), seed=9)
    l_ink = imperfect(np.roll(ln * 0.9, 2, axis=1), seed=10, strength=0.3)
    # the cloth itself is opaque: paper under the ink so the dark doorway doesn't show through
    paper = m[..., None] * np.array([255, 255, 255], np.float32)
    rgba = np.asarray(to_rgba([t_ink, l_ink]), np.float32)
    a = rgba[..., 3:] / 255
    rgb = paper * (1 - a) + rgba[..., :3] * a
    A = np.maximum(m, a[..., 0])
    return Image.fromarray(np.dstack([np.clip(rgb / np.maximum(A[..., None], 1e-3), 0, 255), A * 255]).astype(np.uint8), "RGBA")


def interior():
    """First person, sitting inside: the camera housing and viewfinder ahead, a control panel
    below it, side walls in perspective and the curtains hanging at both edges."""
    IW, IH = 1600, 1000
    yy, xx = np.mgrid[0:IH, 0:IW].astype(np.float32)
    sz = (IW, IH)
    tone = np.zeros((IH, IW), np.float32)
    line = np.zeros((IH, IW), np.float32)
    # back wall, lit from the flash above: lighter in the middle, darker at the edges
    tone += 0.1 + 0.18 * (np.abs(xx - IW / 2) / (IW / 2)) ** 1.5 + 0.12 * (yy / IH)
    # side walls in perspective
    lw = mask_poly([(0, 0), (250, 86), (250, 990), (0, IH)], size=sz)
    rw = mask_poly([(IW, 0), (IW - 250, 86), (IW - 250, 990), (IW, IH)], size=sz)
    tone = put(tone, lw, 0.45 + 0.2 * (1 - xx / 250))
    tone = put(tone, rw, 0.45 + 0.2 * (1 - (IW - xx) / 250))
    # ceiling
    ceil = mask_poly([(0, 0), (IW, 0), (IW - 250, 86), (250, 86)], size=sz)
    tone = put(tone, ceil, 0.62 - 0.2 * (yy / 86))
    # back wall seams
    for sx in (430, 1170):
        line = np.maximum(line, lines([[(sx, 96), (sx, 650)]], 3, size=sz))
    # camera housing with the recessed viewfinder (4:3, x 530..1070, y 150..555)
    house = mask_rrect(468, 112, 1132, 618, 30, size=sz)
    tone = put(tone, house, 0.55 + 0.15 * ((yy - 112) / 506))
    bevel = mask_rrect(510, 132, 1090, 575, 18, size=sz)
    tone = put(tone, bevel, 0.82)
    vf = mask_rrect(530, 150, 1070, 555, 10, size=sz)
    tone = put(tone, vf, 1.0)
    line = np.maximum(line, edge(house, 5))
    # flash bar above the housing
    fl = mask_rrect(620, 96, 980, 118, 8, size=sz)
    tone = put(tone, fl, 0.04)
    for k in range(12):
        x = 640 + k * 28
        line = np.maximum(line, lines([[(x, 100), (x + 10, 114)]], 2, size=sz))
    tone = put(tone, text_mask("LOOK INTO THE LENS", 22, 800, 594, size=sz, spacing=3), 0.05)
    # control panel: a slanted shelf, then its front lip
    top = mask_poly([(330, 680), (1270, 680), (1350, 920), (250, 920)], round_=4, size=sz)
    tone = put(tone, top, 0.2 + 0.18 * ((yy - 680) / 240))
    lip = mask_poly([(250, 920), (1350, 920), (1352, 1000), (248, 1000)], size=sz)
    tone = put(tone, lip, 0.7)
    line = np.maximum(line, edge(np.maximum(top, lip), 5))
    # wells for the ink buttons, the shutter and the timer window
    for i in range(6):
        cx = 418 + i * 64
        well = mask_ellipse(cx, 812, 27, 22, size=sz)
        tone = put(tone, well, 0.62)
    tone = put(tone, text_mask("FRAME INK", 22, 578, 754, size=sz, spacing=3), 0.92)
    sw_ = mask_ellipse(860, 810, 78, 62, size=sz)
    tone = put(tone, sw_, 0.7)
    tone = put(tone, text_mask("PRESS", 22, 860, 896, size=sz, spacing=4), 0.92)
    tm = mask_rrect(1080, 762, 1236, 858, 10, size=sz)
    tone = put(tone, tm, 0.3)
    tw = mask_rrect(1094, 774, 1222, 846, 6, size=sz)
    tone = put(tone, tw, 1.0)
    tone = put(tone, text_mask("TIMER", 22, 1158, 742, size=sz, spacing=4), 0.92)
    line = np.maximum(line, edge(tm, 4))
    # curtains at both edges, closest to us: darkest, with soft folds
    for side in (0, 1):
        cw = 230
        x_in = xx if side == 0 else IW - xx
        edge_x = cw - 18 * np.sin(yy / 90) - 30 * (yy / IH) ** 2
        m = (x_in < edge_x).astype(np.float32)
        m = np.asarray(Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2)), np.float32) / 255
        rel = x_in / cw
        ph = rel * 2 * math.pi * 4.2 + 0.8 * np.sin(rel * 6 + yy / 150) + 0.3 * np.sin(yy / 47)
        D = 0.35 + 0.42 * (0.5 + 0.5 * np.cos(ph)) ** 1.4 + 0.15 * np.clip(1 - (edge_x - x_in) / 50, 0, 1)
        tone = put(tone, m, D)
        line = np.maximum(line, np.clip((np.cos(ph) - 0.9) / 0.1, 0, 1) * m)
        line = np.maximum(line, edge(m, 5))
    rail = mask_rrect(0, 0, IW, 16, 4, size=sz)
    tone = put(tone, rail, 0.95)
    t_ink = imperfect(halftone(np.clip(tone, 0, 1), cell=8, angle=22, grain=0.045, seed=21), seed=22)
    l_ink = imperfect(np.roll(np.roll(line * 0.95, 2, axis=1), 2, axis=0), seed=23, strength=0.3)
    return to_rgba([t_ink, l_ink], paper=(255, 255, 255))


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    booth().save(os.path.join(OUT, "booth.webp"), quality=88, method=6)
    curtain().save(os.path.join(OUT, "curtain.webp"), quality=88, method=6)
    strip(0, scale=0.42).save(os.path.join(OUT, "strip.webp"), quality=88, method=6)
    interior().save(os.path.join(OUT, "inside.webp"), quality=84, method=6)
    print("done")
