"""Stitch downloaded tiles into big images.

Usage:
  python3 stitch.py map-capture                      # every style, every zoom up to 5 as one image
  python3 stitch.py map-capture --style in-game --zoom 6 --chunk 8192
Zooms too big for one image (6 and 7) are written as a grid of chunk images: <name>_r<row>_c<col>.jpg
"""
import argparse, json, os
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
ap = argparse.ArgumentParser()
ap.add_argument("capture_dir")
ap.add_argument("--style", nargs="+")
ap.add_argument("--zoom", type=int, nargs="+")
ap.add_argument("--chunk", type=int, default=24576, help="max side (px) of one output image")
ap.add_argument("--fill", default="#2F90B0", help="colour for tiles the server does not have (map sea colour)")
ap.add_argument("--format", default="jpg", choices=["jpg", "png", "webp"])
a = ap.parse_args()

m = json.load(open(os.path.join(a.capture_dir, "manifest.json")))
TS = m["tileSize"]
out_dir = os.path.join(a.capture_dir, "stitched")
os.makedirs(out_dir, exist_ok=True)

def save(img, path):
    kw = {"quality": 92} if a.format in ("jpg", "webp") else {}
    img.save(path, **kw)
    print("  wrote", path, f"{img.width}x{img.height}")

for style in a.style or m["styles"]:
    info = m["styles"][style]
    zooms = a.zoom or [z for z in range(info["minZoom"], info["maxZoom"] + 1) if z <= 5]
    for z in zooms:
        r0, r1, c0, c1 = m["ranges"][z]
        W, H = (c1 - c0 + 1) * TS, (r1 - r0 + 1) * TS
        per = max(1, a.chunk // TS)  # tiles per chunk side
        nr, nc = -(-(r1 - r0 + 1) // per), -(-(c1 - c0 + 1) // per)
        print(f"{style} z{z}: full size {W}x{H}px -> {nr*nc} image(s)")
        for cr in range(nr):
            for cc in range(nc):
                rows = range(r0 + cr * per, min(r1 + 1, r0 + (cr + 1) * per))
                cols = range(c0 + cc * per, min(c1 + 1, c0 + (cc + 1) * per))
                img = Image.new("RGB", (len(cols) * TS, len(rows) * TS), a.fill)
                for i, row in enumerate(rows):
                    for j, col in enumerate(cols):
                        p = os.path.join(a.capture_dir, "tiles", style, str(z), str(col), f"{row}.{info['ext']}")
                        if os.path.exists(p):
                            img.paste(Image.open(p).convert("RGB"), (j * TS, i * TS))
                name = f"{style}_z{z}" + ("" if nr * nc == 1 else f"_r{cr}_c{cc}")
                save(img, os.path.join(out_dir, f"{name}.{a.format}"))
