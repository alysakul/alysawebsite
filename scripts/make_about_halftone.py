#!/usr/bin/env python3
"""Make the About-page halftone portrait: crop the original slightly at the top and bottom, then
dissolve the edges into transparency (a static PNG, no JavaScript needed on the page).

    python3 scripts/make_about_halftone.py SOURCE_IMAGE assets/images/about/alysa-halftone.png [TOP] [BOTTOM]

SOURCE_IMAGE is the halftone picture exactly as it was made. TOP / BOTTOM are the rows to crop to
(default 40 and 1195 for the 1280-row original: this trims the empty top and drops the watermark
strip at the bottom).

How the edge works: the picture is a regular halftone screen (dots on a 45-degree grid), so the
script measures that grid and then works one dot at a time. Toward the border each dark dot first
shrinks into a small round particle and then vanishes, at a random moment for each one, inside a
soft, uneven shape: a rounded rectangle with very soft corners. Light pixels simply fade away smoothly, so
no stray light specks are left over the page. Nothing is ever added to the picture.

It also writes a small "shimmer map" next to the picture (OUT with -edge before the extension),
read by js/halftone-shimmer.js. Its three channels say, for every spot on the picture:
  red   - 0 in the middle, 1 out in the dissolving edge zone;
  green - how much halftone texture is there (0 on a solid area such as the shirt, 1 where light
          and dark dots are mixed, as in the face), so solid areas can be left perfectly still;
  blue  - how light the surroundings are on average (0 = mostly dark with a few light dots,
          1 = mostly light with a few dark dots), so each dot knows which way to fade.
"""
import sys
import numpy as np
from PIL import Image, ImageFilter

R0, R1 = 0.62, 1.04   # whole inside this size (0 = centre, 1 = edge midpoint), gone by R1
SHAPE_POWER = 3.4     # 2 = oval, higher = more rectangular (with soft, rounded corners)
WOBBLE = 0.22         # how uneven the dissolving edge is
CENTER_Y = 0.02       # nudge the centre of the shape (in half-heights, down is positive)


def fract(a):
    return a - np.floor(a)


def h21(px, py):
    """Same little hash as the old shader: a random number 0..1 for each (px, py)."""
    a = fract(px * 123.34)
    b = fract(py * 456.21)
    d = a * (a + 45.32) + b * (b + 45.32)
    a = a + d
    b = b + d
    return fract(a * b)


def vnoise(x, y):
    """Smooth random value noise."""
    ix, iy = np.floor(x), np.floor(y)
    fx, fy = fract(x), fract(y)
    fx = fx * fx * (3 - 2 * fx)
    fy = fy * fy * (3 - 2 * fy)
    a = h21(ix, iy)
    b = h21(ix + 1, iy)
    c = h21(ix, iy + 1)
    d = h21(ix + 1, iy + 1)
    return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def measure_grid(lum):
    """Find the halftone screen: its frequency and the position (phase) of the light dots."""
    h, w = lum.shape
    y, x = np.mgrid[0:h, 0:w]
    p = (lum - lum.mean()) * (np.hanning(h)[:, None] * np.hanning(w)[None, :])

    def s(fx, fy):
        return (p * np.exp(-2j * np.pi * (fx * x + fy * y))).sum()

    best = max(((abs(s(fx, fx)), fx) for fx in np.linspace(0.128, 0.138, 101)))
    f = best[1]
    u0 = -np.angle(s(f, f)) / (2 * np.pi)
    v0 = -np.angle(s(f, -f)) / (2 * np.pi)
    return f, u0, v0


def main():
    src, out = sys.argv[1], sys.argv[2]
    top = int(sys.argv[3]) if len(sys.argv) > 3 else 40
    bottom = int(sys.argv[4]) if len(sys.argv) > 4 else 1195

    im = Image.open(src).convert('RGB')
    im = im.crop((0, top, im.width, bottom))
    rgb = np.asarray(im).astype(np.float64) / 255.0
    h, w, _ = rgb.shape
    lum = rgb @ np.array([0.299, 0.587, 0.114])

    f, u0, v0 = measure_grid(lum * 255)
    print('halftone grid: freq %.5f  u0 %.3f  v0 %.3f' % (f, u0, v0))

    y, x = np.mgrid[0:h, 0:w].astype(np.float64)
    gu = (x + y) * f - u0
    gv = (x - y) * f - v0
    # light dots are centred on whole cells, dark dots on the cells in between
    idd_x, idd_y = np.floor(gu) + 31.7, np.floor(gv) + 31.7
    local = np.hypot(fract(gu) - 0.5, fract(gv) - 0.5)  # distance from the dark dot's centre

    lt = np.clip((lum - 0.08) / (0.86 - 0.08), 0, 1)  # 0 on the dark colour, 1 on the light

    # the dissolving edge: an uneven, soft rounded rectangle
    px = (x + 0.5) / w * 2 - 1
    py = (y + 0.5) / h * 2 - 1 - CENTER_Y
    n = 0.6 * vnoise(px * 1.7 + 3.1, py * 1.7 + 3.1) + 0.4 * vnoise(px * 4.1 - 8.7, py * 4.1 - 8.7)
    d = (np.abs(px) ** SHAPE_POWER + np.abs(py) ** SHAPE_POWER) ** (1 / SHAPE_POWER) + WOBBLE * (n - 0.5)
    keep = 1 - smoothstep(R0, R1, d)
    # whatever the wobble does, nothing may reach the picture's own border (no cut-off edge)
    border = np.minimum(np.minimum(x + 0.5, w - x - 0.5) / w, np.minimum(y + 0.5, h - y - 0.5) / h)
    keep = keep * smoothstep(0.0, 0.05, border)

    # dark dots shrink into round particles and vanish, each at its own random moment
    r_d = h21(idd_x, idd_y)
    q = np.clip((keep - r_d * 0.5) / 0.5, 0, 1)  # always 1 where keep is 1: the inside is untouched
    rad = 0.8 * np.sqrt(q)
    a_dark = 1 - smoothstep(rad - 0.16, rad + 0.05, local)
    a_light = smoothstep(0.0, 0.4, keep)
    alpha = a_dark + (a_light - a_dark) * lt

    # shimmer map (see the top of this file)
    edge = np.clip(1 - keep, 0, 1)
    ink = Image.fromarray((lt * 255 + 0.5).astype(np.uint8))
    mean = np.asarray(ink.filter(ImageFilter.GaussianBlur(6.5))).astype(np.float64) / 255.0
    mixed = 4 * mean * (1 - mean)                       # 0 on a solid area, 1 where dots are mixed 50/50
    texture = smoothstep(0.08, 0.5, mixed)

    def small(a):
        return Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)).resize(
            (w // 6, h // 6), Image.BILINEAR)

    sm = Image.merge('RGB', (small(edge), small(texture), small(mean)))
    edge_path = out.rsplit('.', 1)[0] + '-edge.png'
    sm.save(edge_path, optimize=True)
    print('wrote', edge_path, sm.size)

    outimg = np.dstack([rgb, alpha])
    Image.fromarray((np.clip(outimg, 0, 1) * 255 + 0.5).astype(np.uint8)).save(out, optimize=True)
    print('wrote', out, (w, h))


if __name__ == '__main__':
    main()
