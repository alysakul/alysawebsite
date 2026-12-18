#!/usr/bin/env python3
"""Turn a photo into the two-colour halftone that make_about_halftone.py then dissolves at the edges.

    python3 scripts/make_halftone_source.py PHOTO OUT.png [CROP_X CROP_Y CROP_W]

The result is 960x1280 (make_about_halftone.py keeps rows 40..1195 of it, so the finished
picture is 960x1155).
CROP_X / CROP_Y / CROP_W pick the part of the photo to use, in the photo's own pixels: a column of
CROP_W pixels wide and CROP_W * 1280 / 960 tall starting at (CROP_X, CROP_Y). Left out, it takes the
widest column that fits, centred.

The screen is the same as the original About picture: round dots on a 45-degree grid, about 7.5 px
apart along a row, in the site's navy (#150d30) and cream (#f2ead6). Light dots sit on the whole
cells of the grid and dark dots on the cells in between, so as the tone goes from black to white the
light dots swell and join up, and then the dark dots between them shrink away.
"""
import sys
import numpy as np
from PIL import Image, ImageFilter, ImageOps

W, H = 960, 1280
FREQ = 0.133                      # grid frequency along x+y and x-y (the edge script looks near here)
DARK = np.array([21, 13, 48], dtype=np.float64)
LIGHT = np.array([242, 234, 214], dtype=np.float64)
# tone curve: the photo's own black and white points (percentiles), then a gamma
BLACK_PCT, WHITE_PCT, GAMMA = 12.0, 97.0, 1.5
BLUR = 1.6                        # soften the photo to about the dot size before screening


def main():
    src, out = sys.argv[1], sys.argv[2]
    im = ImageOps.exif_transpose(Image.open(src)).convert('RGB')
    pw, ph = im.size
    if len(sys.argv) > 5:
        cx, cy, cw = int(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5])
    else:
        cw = min(pw, int(ph * W / H))
        cx, cy = (pw - cw) // 2, 0
    ch = int(round(cw * H / W))
    im = im.crop((cx, cy, cx + cw, cy + ch)).resize((W, H), Image.LANCZOS)

    gray = im.convert('L').filter(ImageFilter.GaussianBlur(BLUR))
    g = np.asarray(gray).astype(np.float64)
    lo, hi = np.percentile(g, BLACK_PCT), np.percentile(g, WHITE_PCT)
    t = np.clip((g - lo) / (hi - lo), 0, 1) ** GAMMA          # 0 = black .. 1 = white

    y, x = np.mgrid[0:H, 0:W].astype(np.float64)
    u, v = (x + y) * FREQ, (x - y) * FREQ
    screen = (np.cos(2 * np.pi * u) + np.cos(2 * np.pi * v)) / 2   # +1 on light-dot centres, -1 between
    value = (t * 2 - 1) + screen                                    # > 0 means light
    light = np.clip(value / 0.5 * 0.5 + 0.5, 0, 1)                  # about one pixel of anti-aliasing

    rgb = DARK[None, None, :] + (LIGHT - DARK)[None, None, :] * light[..., None]
    Image.fromarray((rgb + 0.5).astype(np.uint8)).save(out, optimize=True)
    print('wrote', out, (W, H), 'crop', (cx, cy, cw, ch))


if __name__ == '__main__':
    main()
