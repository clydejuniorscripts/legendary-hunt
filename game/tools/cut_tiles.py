"""Cut the tiles Legendary Hunt needs out of SirMalo's "HGSS for RMXP" sheets and pack them into a small atlas.

Run from the repo root (Pillow required):
    python -I games/legendary-hunt/tools/cut_tiles.py [vendor_dir]

Reads vendor/hgss-tiles/{NatureRMXP,UrbanRMXP}.png (git-ignored, never shipped) and writes
games/legendary-hunt/assets/tiles.png + tiles.json (name -> x, y, w, h). Only this cut-down atlas is committed.

Sheet format: 16 px tile grid; content columns are 128 px wide at x = 16 + 144 * k (16 px dotted dividers between).
Pink is the transparent key ((240,91,161) on Nature/Urban, (255,0,255) on Buildings); yellow (255,245,104) marks empty
tiles and is never cut. Every rect below is on the 16 px grid.

Autotiles ("at_*") are the right-hand 64x64 copy of a ground patch (edges over pink + the four concave inner corners
meeting at the block centre); "fill_*" is a 32x32 interior from the left-hand copy. The game composes them per 32x32
cell from 16x16 quarters (blob method, see render/tiles.ts).
"""

import json
import os
import sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
VENDOR = sys.argv[1] if len(sys.argv) > 1 else os.path.join(REPO, 'vendor', 'hgss-tiles')
OUT = os.path.join(HERE, '..', 'assets')

KEYS = {'NatureRMXP.png': (240, 91, 161), 'UrbanRMXP.png': (240, 91, 161), 'BuildingsRMXP.png': (255, 0, 255)}
YELLOW = (255, 245, 104)

N = 'NatureRMXP.png'
U = 'UrbanRMXP.png'

# name: (sheet, x0, y0, x1, y1)
PIECES = {
    # ---- ground (Nature col 0)
    'grass_0': (N, 16, 0, 32, 16),
    'grass_1': (N, 32, 0, 48, 16),
    'grass_2': (N, 48, 0, 64, 16),
    'grass_3': (N, 16, 80, 32, 96),
    'grass_4': (N, 32, 80, 48, 96),
    'tuft': (N, 48, 80, 64, 96),
    'flower_o': (N, 64, 0, 80, 16),
    'flower_w': (N, 80, 0, 96, 16),
    'at_sand': (N, 80, 96, 144, 160),
    'fill_sand': (N, 32, 112, 64, 144),
    'at_dirt': (N, 80, 176, 144, 240),
    'fill_dirt': (N, 32, 192, 64, 224),
    'at_pond': (N, 80, 624, 144, 688),
    'fill_pond': (N, 32, 640, 64, 672),
    # ---- tall grass (Nature col 1)
    'at_tall': (N, 224, 96, 288, 160),
    'fill_tall': (N, 176, 112, 208, 144),
    # ---- forest clumps (Nature col 2): two interlocking trees + overhang strips, trunk row on grass
    # The 16 px strips either side hold the trees' 4 px overhangs plus wrap-around slivers of the neighbouring
    # repeat (far half, cleared); the tile right of the trunk row is a colour swatch, not tree (cleared).
    'clump_dark': (N, 304, 0, 400, 96, [(0, 0, 8, 96), (88, 0, 96, 96), (80, 80, 96, 96)]),
    'clump_light': (N, 304, 96, 400, 192, [(0, 0, 8, 96), (88, 0, 96, 96), (80, 0, 96, 16), (80, 80, 96, 96)]),
    # ---- single trees / props (Nature col 3)
    'tree_a': (N, 448, 576, 512, 640),
    'tree_b': (N, 512, 576, 576, 640),
    'tree_orange': (N, 448, 640, 512, 704),
    'tree_red': (N, 512, 640, 576, 704),
    'tree_bush': (N, 448, 704, 512, 768),
    'stump': (N, 512, 704, 544, 768),
    'dead_tree': (N, 544, 704, 576, 768),
    'firs': (N, 464, 768, 560, 864),
    'hedge': (N, 448, 384, 528, 416),
    'rock_s1': (N, 448, 432, 464, 448),
    'rock_s2': (N, 464, 432, 480, 448),
    'rock_s3': (N, 512, 432, 528, 448),
    'bush_s': (N, 480, 432, 496, 448),
    'boulder_g': (N, 464, 464, 496, 496),
    'boulder_b': (N, 496, 464, 528, 496),
    'rock_tall': (N, 528, 448, 576, 512),
    'rock_pile': (N, 448, 528, 480, 560),
    'boulder_g2': (N, 496, 528, 528, 560),
    'boulder_r': (N, 544, 528, 576, 560),
    # ---- water props (Nature col 4)
    'lilies': (N, 688, 720, 720, 752),
    # ---- tower (Urban)
    'fill_plank': (U, 80, 560, 112, 592),
    'fill_brick': (U, 80, 640, 112, 672),
    'room_light': (U, 16, 560, 80, 624),
    'room_dark': (U, 16, 624, 80, 688),
    'fill_ember': (U, 160, 912, 192, 944),
    'fill_stone': (U, 32, 192, 64, 224),
    'crate_a': (U, 304, 160, 352, 224),
    'crate_b': (U, 352, 256, 416, 320),
    'manhole': (U, 112, 608, 144, 640),
}

GUTTER = 2
ATLAS_W = 512


def near(c, k, tol):
    return abs(c[0] - k[0]) + abs(c[1] - k[1]) + abs(c[2] - k[2]) <= tol


def cut(sheets, name, spec):
    sheet, x0, y0, x1, y1 = spec[:5]
    clear = spec[5] if len(spec) > 5 else []
    for v in (x0, y0, x1, y1):
        assert v % 16 == 0, f'{name}: {v} not on the 16 px grid'
    col0 = (x0 - 16) // 144
    assert x0 >= 16 + col0 * 144 and x1 <= 16 + col0 * 144 + 128, f'{name}: crosses a column divider'
    im = sheets[sheet].crop((x0, y0, x1, y1)).copy()
    px = im.load()
    for cx0, cy0, cx1, cy1 in clear:
        for yy in range(cy0, cy1):
            for xx in range(cx0, cx1):
                px[xx, yy] = (0, 0, 0, 0)
    key = KEYS[sheet]
    yel = 0
    for y in range(im.height):
        for x in range(im.width):
            p = px[x, y]
            if p[:3] == key:
                px[x, y] = (0, 0, 0, 0)
            elif p[:3] == YELLOW:
                yel += 1
                px[x, y] = (0, 0, 0, 0)
    # yellow is only allowed as whole empty 16x16 tiles (they become transparent); a partial one means a bad rect
    src = sheets[sheet]
    for ty in range(y0, y1, 16):
        for tx in range(x0, x1, 16):
            if any(cx0 <= tx - x0 < cx1 and cy0 <= ty - y0 < cy1 for cx0, cy0, cx1, cy1 in clear):
                continue
            n = sum(1 for yy in range(ty, ty + 16) for xx in range(tx, tx + 16) if src.getpixel((xx, yy))[:3] == YELLOW)
            assert n in (0, 256), f'{name}: tile {tx},{ty} is partly yellow ({n})'
    return im


def main():
    sheets = {}
    for f in (N, U):
        sheets[f] = Image.open(os.path.join(VENDOR, f)).convert('RGBA')
    imgs = {n: cut(sheets, n, s) for n, s in PIECES.items()}
    # shelf pack, tallest first
    order = sorted(imgs, key=lambda n: (-imgs[n].height, -imgs[n].width, n))
    x = y = GUTTER
    shelf = 0
    rects = {}
    for n in order:
        im = imgs[n]
        if x + im.width + GUTTER > ATLAS_W:
            x = GUTTER
            y += shelf + GUTTER
            shelf = 0
        rects[n] = (x, y, im.width, im.height)
        x += im.width + GUTTER
        shelf = max(shelf, im.height)
    h = y + shelf + GUTTER
    h = (h + 15) // 16 * 16
    atlas = Image.new('RGBA', (ATLAS_W, h), (0, 0, 0, 0))
    for n, (ax, ay, w, hh) in rects.items():
        atlas.paste(imgs[n], (ax, ay))
    # verify: no key colours and no near-pink stragglers left anywhere
    bad = 0
    apx = atlas.load()
    for i in range(atlas.width * atlas.height):
        p = apx[i % atlas.width, i // atlas.width]
        if p[3] == 0:
            continue
        if any(near(p, k, 30) for k in ((240, 91, 161), (255, 0, 255), YELLOW)):
            bad += 1
    assert bad == 0, f'{bad} pink/yellow-ish pixels left in the atlas'
    os.makedirs(OUT, exist_ok=True)
    atlas.save(os.path.join(OUT, 'tiles.png'), optimize=True)
    with open(os.path.join(OUT, 'tiles.json'), 'w', encoding='utf-8') as f:
        json.dump({n: {'x': r[0], 'y': r[1], 'w': r[2], 'h': r[3]} for n, r in sorted(rects.items())}, f, indent=1)
    print(f'atlas {ATLAS_W}x{h}, {len(rects)} pieces, 0 key-colour pixels')


if __name__ == '__main__':
    main()
