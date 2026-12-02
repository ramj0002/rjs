"""Draws the photobooth for /photobooth as a risograph print.

Every part of the booth is first drawn as an ink-density map (0 = paper, 1 = solid ink), then
printed through a rotated halftone screen with grain, uneven ink and a slightly misregistered
line pass, the way a two-pass riso print looks. Outputs (into public/photobooth/):

  booth.webp   the booth body, sample strips in the display window, stool inside
  curtain.webp the curtain, on its own so the page can sway it gently
  strip.webp   a sample photo strip, for the one emerging from the dispensing slot
  room.webp    the inside of the booth, from the stool (fills the screen)
  drape.webp   a side curtain, gathered at the screen edge (mirrored for the other side)
  unit.webp    the camera housing and control panel; controls are added in HTML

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

W, H = 1600, 1400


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
# the booth is a proper cuboid in oblique projection: every receding edge uses the same
# vector (DX, -DY), so the roof, front, side and base all meet cleanly
FX0, FX1, FY0, FY1 = 140, 1250, 210, 1270
DX, DY = 160, 74
DOOR = (720, 1196, 430)  # x0, x1, top (rail sits on it)
CUR_W, CUR_H = 380, 840


def booth(with_strips=True):
    tone, line = blank(), blank()
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    BX1, BY0, BY1 = FX1 + DX, FY0 - DY, FY1 - DY

    # floor shadow, cast back and to the right
    sh = np.clip(1 - np.hypot((xx - (FX0 + FX1) / 2 - 70) / 760, (yy - FY1 - 6) / 42), 0, 1) ** 1.2 * 0.7
    tone = np.maximum(tone, sh)

    # side face: a parallelogram, darker toward the back and the floor
    side = mask_poly([(FX1 - 2, FY0 + 2), (BX1, BY0 + 2), (BX1, BY1), (FX1 - 2, FY1)], round_=3)
    f = np.clip((xx - FX1) / DX, 0, 1)
    tone = put(tone, side, np.clip(0.46 + 0.2 * f + 0.12 * ((yy - FY0) / (FY1 - FY0)), 0, 0.85))
    for k in (0.36, 0.7):  # panel seams, on the same receding vector
        x = FX1 + k * DX
        line = np.maximum(line, lines([[(x, FY0 - k * DY + 34), (x, FY1 - k * DY - 50)]], 3))
    # roof: parallelogram on top
    roof = mask_poly([(FX0 + 2, FY0), (FX0 + DX, BY0), (BX1, BY0), (FX1, FY0)], round_=3)
    tone = put(tone, roof, 0.2 + 0.1 * np.clip((xx - FX0) / (BX1 - FX0), 0, 1))
    # front face, softly rounded; lighter at the top left, deeper toward the floor
    front = mask_rrect(FX0, FY0, FX1, FY1, 22)
    fd = 0.05 + 0.12 * ((yy - FY0) / (FY1 - FY0)) + 0.04 * (1 - (xx - FX0) / (FX1 - FX0))
    fd += np.clip((xx - (FX1 - 26)) / 26, 0, 1) ** 2 * 0.25  # the rounded edge rolls into the side
    tone = put(tone, front, fd)
    # sign band across the top, solid ink with the name knocked out
    sign = mask_rrect(FX0 + 34, FY0 + 30, FX1 - 34, FY0 + 150, 16)
    tone = put(tone, sign, 0.93)
    tone = put(tone, text_mask("PHOTOBOOTH", 104, (FX0 + FX1) / 2, FY0 + 92, spacing=14), 0.0)
    # base: a plinth across the front and the side, following the same edges
    plinth = mask_rrect(FX0 - 8, FY1 - 40, FX1 + 2, FY1 + 10, 8)
    tone = put(tone, plinth, 0.72)
    plinth_s = mask_poly([(FX1, FY1 - 40), (BX1 + 6, BY1 - 40), (BX1 + 6, BY1 + 10), (FX1, FY1 + 10)], round_=2)
    tone = put(tone, plinth_s, 0.86)

    # doorway: wide enough to walk into, dark inside, rail exactly on its top edge
    DX0, DX1, DY0 = DOOR
    DB = FY1 - 40
    door = mask_rrect(DX0, DY0, DX1, DB, 6)
    inside = 0.88 - 0.22 * ((yy - DY0) / (DB - DY0)) - 0.1 * ((xx - DX0) / (DX1 - DX0))
    tone = put(tone, door, np.clip(inside, 0, 1))
    floor = mask_poly([(DX0, DB - 70), (DX1, DB - 70), (DX1, DB), (DX0, DB)])
    tone = put(tone, floor * door, 0.5)
    # back wall seam and a hint of the camera unit inside
    tone = put(tone, mask_rrect(DX0 + 40, DY0 + 90, DX0 + 300, DY0 + 300, 10) * door, 0.62)
    # stool
    SX = DX0 + 170
    seat_top = mask_ellipse(SX, DB - 205, 74, 19)
    seat_side = mask_rrect(SX - 74, DB - 205, SX + 74, DB - 180, 9)
    post = mask_rrect(SX - 9, DB - 180, SX + 9, DB - 12, 4)
    base = mask_ellipse(SX, DB - 8, 50, 11)
    tone = put(tone, seat_side, 0.42)
    tone = put(tone, seat_top, 0.12)
    tone = put(tone, post, 0.3 + 0.1 * ((xx - SX + 9) / 18))
    tone = put(tone, base, 0.28)
    line = np.maximum(line, edge(np.maximum(seat_top, seat_side), 4))
    rail = mask_rrect(DX0 - 12, DY0 - 10, DX1 + 12, DY0 + 7, 7)
    tone = put(tone, rail, 0.98)

    # display window with the sample strips, recessed
    WX0, WY0, WX1, WY1 = 196, 410, 650, 730
    win_o = mask_rrect(WX0 - 14, WY0 - 14, WX1 + 14, WY1 + 14, 14)
    tone = put(tone, win_o, 0.3)
    win = mask_rrect(WX0, WY0, WX1, WY1, 8)
    inset = 0.06 + np.clip((WY0 + 34 - yy) / 34, 0, 1) * 0.42 + np.clip((WX0 + 26 - xx) / 26, 0, 1) * 0.3
    tone = put(tone, win, inset)
    line = np.maximum(line, edge(win_o, 5))
    # instruction plate
    # (its words are set in the page, in clean type)
    plate = mask_rrect(286, 772, 560, 838, 10)
    tone = put(tone, plate, 0.08)
    line = np.maximum(line, edge(plate, 4))
    # dispensing slot
    SLX0, SLX1, SLY = 330, 516, 888
    bez = mask_rrect(SLX0 - 20, SLY - 28, SLX1 + 20, SLY + 26, 16)
    tone = put(tone, bez, 0.32)
    tone = put(tone, mask_rrect(SLX0, SLY - 7, SLX1, SLY + 7, 6), 1.0)
    tone = put(tone, mask_rrect(SLX0 - 6, SLY + 9, SLX1 + 6, SLY + 16, 4), 0.08)
    line = np.maximum(line, edge(bez, 4))

    # silhouettes, the second (line) pass
    line = np.maximum(line, edge(front, 6))
    line = np.maximum(line, edge(np.maximum(side, roof), 6))
    line = np.maximum(line, lines([[(FX1, FY0), (BX1, BY0)], [(BX1, BY0), (BX1, BY1)]], 5))
    line = np.maximum(line, edge(door, 6))
    line = np.maximum(line, edge(plinth, 4))

    t_ink = imperfect(halftone(tone, cell=7.5, angle=22, grain=0.045, seed=3), seed=4)
    l_ink = imperfect(line * 0.95, seed=6, strength=0.3)
    l_ink = np.roll(np.roll(l_ink, 2, axis=1), 2, axis=0)
    img = to_rgba([t_ink, l_ink])

    # sample strips in the window, one row, pinned at slight angles
    if not with_strips:
        return img
    for k in range(4):
        st = strip(k, scale=0.17).convert("RGBA").rotate([-3, 2.5, -1.5, 3.5][k], expand=True, resample=Image.BICUBIC)
        img.alpha_composite(st, (int(WX0 + 14 + k * 110), int(WY0 + 22 + (k % 2) * 8)))
    return img


def curtain():
    """The curtain, pushed to the right of the doorway, hanging straight from the rail."""
    CW, CH = CUR_W, CUR_H  # hangs from the rail, right part of the doorway
    yy, xx = np.mgrid[0:CH, 0:CW].astype(np.float32)
    top = 14
    # left edge drifts out a little toward the floor; hem lifts slightly at the left
    left = CW * 0.5 - CW * 0.16 * ((yy / CH) ** 1.6) + 6 * np.sin(yy / 70) + 3 * np.sin(yy / 23)
    right = CW - 14
    hem = CH - 18 - 18 * np.clip((CW * 0.6 - xx) / (CW * 0.6), 0, 1) + 5 * np.sin(xx / 17)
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
    for i in range(9):
        x = CW * 0.5 + 4 + i * (CW * 0.46 - 8) / 8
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


def room():
    """The booth seen from the stool: one-point perspective, vanishing point at eye level in the
    middle. Back wall, two side walls, ceiling and floor meet at clean corners. Light halftone."""
    RW, RH = 1920, 1200
    sz = (RW, RH)
    yy, xx = np.mgrid[0:RH, 0:RW].astype(np.float32)
    BX0, BX1, BY0, BY1 = 330, 1590, 150, 1050  # back wall
    tone = np.zeros((RH, RW), np.float32)
    line = np.zeros((RH, RW), np.float32)
    # back wall: lit by the flash, brightest just above the middle
    lit = np.clip(1 - np.hypot((xx - 960) / 900, (yy - 520) / 640), 0, 1)
    tone += 0.2 - 0.12 * lit
    ceil = mask_poly([(0, 0), (RW, 0), (BX1, BY0), (BX0, BY0)], size=sz)
    tone = put(tone, ceil, 0.26 - 0.08 * (yy / BY0))
    lw = mask_poly([(0, 0), (BX0, BY0), (BX0, BY1), (0, RH)], size=sz)
    rw = mask_poly([(RW, 0), (BX1, BY0), (BX1, BY1), (RW, RH)], size=sz)
    tone = put(tone, lw, 0.2 + 0.1 * (1 - xx / BX0))
    tone = put(tone, rw, 0.2 + 0.1 * (1 - (RW - xx) / (RW - BX1)))
    floor = mask_poly([(0, RH), (BX0, BY1), (BX1, BY1), (RW, RH)], size=sz)
    tone = put(tone, floor, 0.3 + 0.08 * ((yy - BY1) / (RH - BY1)))
    # corners as fine printed lines
    for (x1, y1, x2, y2) in ((0, 0, BX0, BY0), (RW, 0, BX1, BY0), (0, RH, BX0, BY1), (RW, RH, BX1, BY1),
                             (BX0, BY0, BX1, BY0), (BX0, BY1, BX1, BY1), (BX0, BY0, BX0, BY1), (BX1, BY0, BX1, BY1)):
        line = np.maximum(line, lines([[(x1, y1), (x2, y2)]], 3, size=sz))
    # a panel seam on each side wall, following the perspective
    for f in (0.45,):
        xl = BX0 * f
        line = np.maximum(line, lines([[(xl, BY0 * f), (xl, RH - (RH - BY1) * f)]], 2, size=sz))
        xr = RW - (RW - BX1) * f
        line = np.maximum(line, lines([[(xr, BY0 * f), (xr, RH - (RH - BY1) * f)]], 2, size=sz))
    t_ink = imperfect(halftone(np.clip(tone, 0, 1), cell=11, angle=22, grain=0.035, seed=31), seed=32, strength=0.18)
    l_ink = imperfect(np.roll(line * 0.7, 2, axis=1), seed=33, strength=0.25)
    return to_rgba([t_ink, l_ink], paper=(255, 255, 255))


def side_curtain():
    """A tall curtain gathered at the left edge of the screen (mirrored for the right)."""
    CW, CH = 560, 1800
    yy, xx = np.mgrid[0:CH, 0:CW].astype(np.float32)
    top = 34
    right = 430 + 40 * (yy / CH) ** 1.5 + 14 * np.sin(yy / 160) + 5 * np.sin(yy / 47)
    m = ((xx < right) & (yy > top)).astype(np.float32)
    m = np.asarray(Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.4)), np.float32) / 255
    rel = xx / np.maximum(1, right)
    period = 0.15 + 0.05 * (yy / CH)
    ph = rel / period * 2 * math.pi + 0.9 * np.sin(rel * 6.1 + yy / 260) + 0.35 * np.sin(rel * 15 + yy / 90) + 0.2 * np.sin(yy / 53)
    amp = 0.75 + 0.25 * np.sin(rel * 4 + yy / 300)
    fold = 0.5 + 0.5 * np.cos(ph)
    D = (0.18 + 0.46 * amp * fold ** 1.5 + 0.12 * np.clip(1 - (right - xx) / 70, 0, 1)) * m
    valley = np.clip((np.cos(ph) - 0.9) / 0.1, 0, 1) * amp * m * (yy > top + 40)
    ln = valley * 0.85
    edge_r = np.clip((m - np.asarray(Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(7)), np.float32) / 255) * 2, 0, 1)
    ln = np.maximum(ln, edge_r)
    rail = np.zeros_like(D); rail[8:30, :] = 1
    rings = Image.new("L", (CW, CH), 0)
    d = ImageDraw.Draw(rings)
    for i in range(12):
        x = 18 + i * 36
        d.ellipse([x - 9, 6, x + 9, 40], outline=255, width=5)
    ln = np.maximum(ln, np.asarray(rings, np.float32) / 255)
    D = np.maximum(D, rail * 0.95)
    t_ink = imperfect(halftone(D, cell=10, angle=22, grain=0.04, seed=41), seed=42, strength=0.2)
    l_ink = imperfect(np.roll(ln * 0.85, 2, axis=1), seed=43, strength=0.28)
    A0 = np.maximum(m, rail)
    rgba = np.asarray(to_rgba([t_ink, l_ink]), np.float32)
    a = rgba[..., 3:] / 255
    rgb = 255 * A0[..., None] * (1 - a) + rgba[..., :3] * a
    A = np.maximum(A0, a[..., 0])
    return Image.fromarray(np.dstack([np.clip(rgb / np.maximum(A[..., None], 1e-3), 0, 255), A * 255]).astype(np.uint8), "RGBA")


def unit():
    """The camera housing and control panel facing the stool, at 2x of a 1000 x 960 layout.
    Controls and labels are added in HTML on top, so this is only the physical body."""
    UW, UH = 2000, 1920
    sz = (UW, UH)
    yy, xx = np.mgrid[0:UH, 0:UW].astype(np.float32)
    tone = np.zeros((UH, UW), np.float32)
    line = np.zeros((UH, UW), np.float32)
    S = 2
    # housing
    house = mask_rrect(40 * S, 20 * S, 960 * S, 700 * S, 36 * S, size=sz)
    tone = put(tone, house, 0.16 + 0.08 * (yy / (700 * S)) + 0.06 * np.clip((xx - 880 * S) / (80 * S), 0, 1))
    # flash window above the lens: frosted, with a fine grille
    fl = mask_rrect(330 * S, 40 * S, 670 * S, 78 * S, 10 * S, size=sz)
    tone = put(tone, fl, 0.03)
    for k in range(26):
        x = (344 + k * 12.5) * S
        line = np.maximum(line, lines([[(x, 46 * S), (x, 72 * S)]], 2, size=sz))
    line = np.maximum(line, edge(fl, 4))
    # viewfinder: a deep bezel stepping down to the glass
    b1 = mask_rrect(112 * S, 96 * S, 888 * S, 688 * S, 26 * S, size=sz)
    tone = put(tone, b1, 0.3)
    b2 = mask_rrect(128 * S, 110 * S, 872 * S, 674 * S, 18 * S, size=sz)
    tone = put(tone, b2, 0.42)
    glass = mask_rrect(140 * S, 122 * S, 860 * S, 662 * S, 10 * S, size=sz)
    tone = put(tone, glass, 1.0)
    line = np.maximum(line, edge(house, 5))
    line = np.maximum(line, edge(glass, 5))
    line = np.maximum(line, edge(b1, 3))
    # control panel: a plate below the housing, its top edge catching the light
    lipm = mask_rrect(16 * S, 712 * S, 984 * S, 736 * S, 8 * S, size=sz)
    tone = put(tone, lipm, 0.05)
    plate = mask_rrect(20 * S, 734 * S, 980 * S, 944 * S, 16 * S, size=sz)
    tone = put(tone, plate, 0.24 + 0.1 * ((yy - 734 * S) / (210 * S)))
    line = np.maximum(line, edge(np.maximum(lipm, plate), 5))
    for (sx, sy) in ((44, 758), (956, 758), (44, 920), (956, 920)):
        sc = mask_ellipse(sx * S, sy * S, 7 * S, 7 * S, size=sz)
        tone = put(tone, sc, 0.55)
        line = np.maximum(line, lines([[((sx - 4) * S, sy * S), ((sx + 4) * S, sy * S)]], 3, size=sz))
    t_ink = imperfect(halftone(np.clip(tone, 0, 1), cell=10, angle=22, grain=0.035, seed=51), seed=52, strength=0.18)
    l_ink = imperfect(np.roll(line * 0.8, 2, axis=1), seed=53, strength=0.25)
    alpha_mask = np.maximum(house, np.maximum(lipm, plate))
    rgba = np.asarray(to_rgba([t_ink, l_ink]), np.float32)
    a = rgba[..., 3:] / 255
    rgb = 255 * alpha_mask[..., None] * (1 - a) + rgba[..., :3] * a
    A = np.maximum(alpha_mask, a[..., 0])
    # the glass stays see-through: the camera sits underneath it in the page
    A = A * (1 - glass)
    return Image.fromarray(np.dstack([np.clip(rgb / np.maximum(A[..., None], 1e-3), 0, 255), A * 255]).astype(np.uint8), "RGBA")


def ink_mask(img):
    """Ink coverage of a riso image as an alpha mask, so the page can print it in any colour."""
    im = img.convert("RGBA")
    bg = Image.new("RGBA", im.size, (255, 255, 255, 255)); bg.alpha_composite(im)
    g = np.asarray(bg, np.float32)[..., 1]
    cov = np.clip((255 - g) / (255 - BLUE[1]), 0, 1)
    return Image.fromarray(np.dstack([np.zeros_like(cov)] * 3 + [cov * 255]).astype(np.uint8), "RGBA")


def strips_only():
    """Just the four sample strips, placed where they sit in the booth window."""
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    WX0, WY0 = 196, 410
    for k in range(4):
        st = strip(k, scale=0.17).convert("RGBA").rotate([-3, 2.5, -1.5, 3.5][k], expand=True, resample=Image.BICUBIC)
        img.alpha_composite(st, (int(WX0 + 14 + k * 110), int(WY0 + 22 + (k % 2) * 8)))
    return img


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    b = booth(with_strips=False)
    ink_mask(b).save(os.path.join(OUT, "booth-ink.webp"), quality=86, method=6)
    strips_only().save(os.path.join(OUT, "booth-strips.webp"), quality=88, method=6)
    c = curtain()
    c.save(os.path.join(OUT, "curtain.webp"), quality=88, method=6)  # its shape is the opaque cloth
    ink_mask(c).save(os.path.join(OUT, "curtain-ink.webp"), quality=86, method=6)
    strip(0, scale=0.42).save(os.path.join(OUT, "strip.webp"), quality=88, method=6)
    ink_mask(side_curtain()).save(os.path.join(OUT, "drape-ink.webp"), quality=80, method=6)
    ink_mask(unit()).save(os.path.join(OUT, "unit-ink.webp"), quality=80, method=6)
    print("done")
