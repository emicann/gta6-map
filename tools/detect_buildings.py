"""Find every dark-blue building on the map (zoom 6 tiles) and write buildings.json.

Uses the same colour rules as visited.js:
  dark  = flat dark blue, about rgb(151,167,190)
  light = brighter bluish roof (light buildings); a dark patch whose edge mostly touches
          light roof is the shaded side of a light house, not a dark-blue building.
Works in chunks of 16x16 tiles with a margin, so memory stays small.

Usage: python3 tools/detect_buildings.py [tiles_dir] [out.json]
"""
import json, os, sys
import numpy as np
from PIL import Image
from scipy import ndimage as ndi

TILES = sys.argv[1] if len(sys.argv) > 1 else "tiles/in-game/6"
OUT = sys.argv[2] if len(sys.argv) > 2 else "buildings.json"
TS = 256
ROWS, COLS = (42, 198), (42, 206)       # zoom 6 tile range (rows, cols) from the site's map.js
CORE = 16                               # tiles per chunk side
MARGIN = 3                              # tiles of overlap around each chunk (768 px)
MIN_AREA, MAX_AREA, MAX_LIGHT_EDGE = 150, 600_000, 0.3
CROSS = ndi.generate_binary_structure(2, 1)


def load_block(c0, r0, nc, nr):
    img = np.zeros((nr * TS, nc * TS, 3), np.int16)
    for j in range(nr):
        for i in range(nc):
            p = os.path.join(TILES, str(c0 + i), f"{r0 + j}.webp")
            if os.path.exists(p):
                img[j * TS:(j + 1) * TS, i * TS:(i + 1) * TS] = np.asarray(Image.open(p).convert("RGB"), np.int16)
    return img


def rle(mask):
    rows = []
    for row in mask:
        d = np.diff(np.concatenate(([0], row.astype(np.int8), [0])))
        s, e = np.flatnonzero(d == 1), np.flatnonzero(d == -1)
        rows.append(",".join(f"{np.base_repr(a, 36).lower()},{np.base_repr(b - a, 36).lower()}" for a, b in zip(s, e)))
    return ";".join(rows)


found = []
for r_core in range(ROWS[0], ROWS[1] + 1, CORE):
    for c_core in range(COLS[0], COLS[1] + 1, CORE):
        c0, r0 = c_core - MARGIN, r_core - MARGIN
        nc = nr = CORE + 2 * MARGIN
        img = load_block(c0, r0, nc, nr)
        r, g, b = img[..., 0], img[..., 1], img[..., 2]
        dark = (abs(r - 151) <= 12) & (abs(g - 167) <= 11) & (abs(b - 191) <= 12) & (b - r >= 30) & (b - r <= 50)
        if not dark.any():
            continue
        light = (r >= 100) & (b - r >= 20) & (b - r <= 70) & (b - g >= 8) & (r + g + b >= 535)
        light_near = ndi.binary_dilation(light, CROSS)
        labels, n = ndi.label(dark, CROSS)
        ring = ndi.binary_dilation(dark, CROSS) & ~dark
        ring_lab = ndi.grey_dilation(labels, footprint=CROSS) * ring
        idx = np.arange(1, n + 1)
        edge = ndi.sum(ring, ring_lab, idx)
        light_edge = ndi.sum(ring & light_near, ring_lab, idx)
        H, W = dark.shape
        ox, oy = c0 * TS, r0 * TS
        for k, sl in enumerate(ndi.find_objects(labels)):
            if sl is None:
                continue
            ys, xs = sl
            # skip shapes cut by the block edge (they are whole in a neighbouring block)
            if ys.start == 0 or xs.start == 0 or ys.stop == H or xs.stop == W:
                continue
            m = labels[sl] == k + 1
            area = int(m.sum())
            if area < MIN_AREA or area > MAX_AREA or light_edge[k] / max(edge[k], 1) > MAX_LIGHT_EDGE:
                continue
            cy, cx = ndi.center_of_mass(m)
            # keep each building once: in the chunk whose core holds its centre
            gx, gy = ox + xs.start + cx, oy + ys.start + cy
            if not (c_core * TS <= gx < (c_core + CORE) * TS and r_core * TS <= gy < (r_core + CORE) * TS):
                continue
            # a pin point inside the shape, nearest to the centre
            py, px = np.argwhere(m)[np.argmin(((np.argwhere(m) - (cy, cx)) ** 2).sum(1))]
            found.append({"x": ox + xs.start, "y": oy + ys.start, "w": int(m.shape[1]), "h": int(m.shape[0]),
                          "px": int(ox + xs.start + px), "py": int(oy + ys.start + py), "a": area, "r": rle(m)})
        print(f"\rchunk r{r_core} c{c_core}: {len(found)} buildings", end="", flush=True)

# stable ids: sort top-to-bottom, left-to-right
found.sort(key=lambda f: (f["py"] // 512, f["px"]))
for i, f in enumerate(found, 1):
    f["id"] = i
with open(OUT, "w") as fh:
    json.dump({"version": 1, "zoom": 6, "count": len(found),
               "fields": "id, pin x/y and shape box x/y/w/h in zoom-6 pixels, area a, run-length mask r",
               "buildings": [[f["id"], f["px"], f["py"], f["x"], f["y"], f["w"], f["h"], f["a"], f["r"]] for f in found]},
              fh, separators=(",", ":"))
print(f"\n{len(found)} buildings -> {OUT} ({os.path.getsize(OUT) / 1e6:.1f} MB)")
