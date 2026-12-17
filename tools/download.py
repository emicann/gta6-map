"""Download every tile of the GTABase GTA 6 map (Leaflet), for any style and zoom level.

Tiles live at  https://www.gtabase.com/images/gta-6/maps/tiles/<style>/{z}/{z},{row},{col}.webp
The per-zoom tile ranges are read from the site's map.js (falls back to known values).
Tile credit (per the site): "Map tiles: gtadb.org and contributors, CC BY 4.0".

Usage:
  python3 download.py                        # in-game style, zooms 0-6
  python3 download.py --styles in-game gtabase gtabase-night --max-zoom 7
Output: map-capture/tiles/<style>/<z>/<col>/<row>.webp   (standard Leaflet {z}/{x}/{y} layout)
"""
import argparse, json, os, re, sys, time
from concurrent.futures import ThreadPoolExecutor, as_completed
import requests

BASE = "https://www.gtabase.com"
PAGE = BASE + "/gta-6/map/"
TILE = BASE + "/images/gta-6/maps/tiles/{style}/{z}/{z},{row},{col}.{ext}{q}"
# [rowMin, rowMax, colMin, colMax] per zoom, from map.js (var im=...)
FALLBACK_RANGES = [[0,3,0,3],[1,6,1,6],[2,12,2,12],[5,24,5,25],[10,49,10,51],[21,99,21,103],[42,198,42,206],[84,397,84,413]]
FALLBACK_STYLES = {"in-game": {"ext": "webp", "native": 7}, "gtabase": {"ext": "webp", "native": 7, "v": "5"},
                   "gtabase-night": {"ext": "webp", "native": 7, "v": "5"}}

ap = argparse.ArgumentParser()
ap.add_argument("--styles", nargs="+", default=["in-game"])
ap.add_argument("--min-zoom", type=int, default=0)
ap.add_argument("--max-zoom", type=int, default=6, help="7 is the deepest (~100k tiles per style)")
ap.add_argument("--out", default="map-capture")
ap.add_argument("--workers", type=int, default=8)
a = ap.parse_args()

s = requests.Session()
s.headers.update({"User-Agent": "Mozilla/5.0 (map-tile-archiver)", "Referer": PAGE})
s.mount("https://", requests.adapters.HTTPAdapter(pool_maxsize=a.workers * 2))

def read_config():
    ranges, styles = FALLBACK_RANGES, FALLBACK_STYLES
    try:
        html = s.get(PAGE, timeout=30).text
        m = re.search(r'[^"\' ]*gtab-map/map\.js[^"\' ]*', html)
        src = m.group(0) if m else "/images/gta-6/maps/gtab-map/map.js"
        js = s.get(BASE + src if src.startswith("/") else src, timeout=60).text
        r = re.search(r"var im=(\[\[[\d,\[\]]+\]\])", js)
        if r: ranges = json.loads(r.group(1))
        st = re.search(r'var om=(\{"in-game".*?\}\})', js)
        if st: styles = json.loads(re.sub(r'([{,])(\w+):', r'\1"\2":', st.group(1)))
        print("Read tile config from map.js")
    except Exception as e:
        print("Could not read map.js, using built-in config:", e)
    return ranges, styles

ranges, styles = read_config()
manifest = {"source": PAGE, "credit": "Map tiles: gtadb.org and contributors, CC BY 4.0 (via GTABase)",
            "tileSize": 256, "ranges": ranges, "styles": {}}

def fetch(style, z, row, col, ext, q):
    path = os.path.join(a.out, "tiles", style, str(z), str(col), f"{row}.{ext}")
    if os.path.exists(path):
        return "skip"
    url = TILE.format(style=style, z=z, row=row, col=col, ext=ext, q=q)
    for attempt in range(4):
        try:
            r = s.get(url, timeout=30)
            if r.status_code == 404:
                return "missing"
            r.raise_for_status()
            os.makedirs(os.path.dirname(path), exist_ok=True)
            tmp = path + ".part"
            with open(tmp, "wb") as f:
                f.write(r.content)
            os.replace(tmp, path)
            return "ok"
        except Exception:
            time.sleep(2 ** attempt)
    return "error"

for style in a.styles:
    cfg = styles.get(style)
    if not cfg:
        sys.exit(f"Unknown style {style}; known: {list(styles)}")
    ext, q = cfg.get("ext", "webp"), (f"?v={cfg['v']}" if cfg.get("v") else "")
    top = min(a.max_zoom, cfg.get("native", 7), len(ranges) - 1)
    manifest["styles"][style] = {"ext": ext, "minZoom": a.min_zoom, "maxZoom": top}
    for z in range(a.min_zoom, top + 1):
        r0, r1, c0, c1 = ranges[z]
        jobs = [(row, col) for row in range(r0, r1 + 1) for col in range(c0, c1 + 1)]
        counts, t0 = {}, time.time()
        with ThreadPoolExecutor(a.workers) as ex:
            futs = [ex.submit(fetch, style, z, row, col, ext, q) for row, col in jobs]
            for i, f in enumerate(as_completed(futs), 1):
                res = f.result(); counts[res] = counts.get(res, 0) + 1
                if i % 500 == 0 or i == len(jobs):
                    print(f"\r{style} z{z}: {i}/{len(jobs)} {counts} {time.time()-t0:.0f}s", end="", flush=True)
        print()
        if counts.get("error"):
            print(f"  {counts['error']} tiles failed; rerun the same command to retry them")

os.makedirs(a.out, exist_ok=True)
mpath = os.path.join(a.out, "manifest.json")
if os.path.exists(mpath):  # merge with earlier runs
    old = json.load(open(mpath))
    for st, inf in old.get("styles", {}).items():
        cur = manifest["styles"].setdefault(st, inf)
        cur["minZoom"] = min(cur["minZoom"], inf["minZoom"]); cur["maxZoom"] = max(cur["maxZoom"], inf["maxZoom"])
with open(os.path.join(a.out, "manifest.json"), "w") as f:
    json.dump(manifest, f, indent=1)
print("Done. Next: python3 stitch.py", a.out)
