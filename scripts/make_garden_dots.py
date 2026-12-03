"""Halftone dot fields for the footer flowers, written once as small SVGs (white dots, used as masks),
so pages don't each carry thousands of <circle>s. Same maths as field() used to do in SiteFooter."""
import math, os
OUT = os.path.join(os.path.dirname(__file__), "../public/garden")
def field(cx, cy, R, step, mx, mn):
    out, y = [], cy - R
    while y <= cy + R + 1e-9:
        row = round((y - (cy - R)) / step); x = cx - R + (step / 2 if row % 2 else 0)
        while x <= cx + R + 1e-9:
            t = math.hypot(x - cx, y - cy) / R
            if t <= 1:
                k = (1 - t) ** 0.7
                out.append((x, y, mn + (mx - mn) * k, 0.6 + 0.4 * k))
            x += step
        y += step
    return out
def write(name, dots, box, op=1.0):
    x0, y0, w, h = box
    body = "".join(f'<circle cx="{x:.2f}" cy="{y:.2f}" r="{r:.2f}" fill-opacity="{o*op:.2f}"/>' for x, y, r, o in dots)
    open(os.path.join(OUT, name), "w").write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{x0} {y0} {w} {h}" width="{w}" height="{h}"><g fill="#fff">{body}</g></svg>')
os.makedirs(OUT, exist_ok=True)
write("head.svg", field(60, 60, 50, 3.2, 1.7, 0.55), (8, 8, 104, 104))
write("leaf.svg", field(22, -6, 22, 3.2, 1.25, 0.3), (-2, -30, 48, 48), 0.85)
print("ok")
