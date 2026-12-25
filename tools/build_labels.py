#!/usr/bin/env python3
"""Neighbourhood and county labels from gtadb.org sections (CC BY 4.0).

  python3 tools/build_labels.py --gtadb <dir with sections.json> --out labels.json

Coordinates are converted to map units with the affine fit used in build_areas.py.
Each neighbourhood gets an interior point (the spot farthest from its edges);
each county is placed at the area-weighted centre of its neighbourhoods.
"""
import argparse, json, math, collections

ap = argparse.ArgumentParser(); ap.add_argument('--gtadb', required=True); ap.add_argument('--out', default='labels.json')
a = ap.parse_args()
tf = lambda p: (0.031274 * p[0] + 512.158, -0.031266 * p[1] + 512.009)

def area_c(r):
    A = cx = cy = 0
    for i in range(len(r)):
        (x1, y1), (x2, y2) = r[i], r[(i + 1) % len(r)]
        f = x1 * y2 - x2 * y1; A += f; cx += (x1 + x2) * f; cy += (y1 + y2) * f
    A /= 2
    return abs(A), (cx / (6 * A), cy / (6 * A)) if A else r[0]
def inside(x, y, r):
    c = False
    for i in range(len(r)):
        (x1, y1), (x2, y2) = r[i], r[(i + 1) % len(r)]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1: c = not c
    return c
def edge_d(x, y, r):
    best = 1e9
    for i in range(len(r)):
        (x1, y1), (x2, y2) = r[i], r[(i + 1) % len(r)]; dx, dy = x2 - x1, y2 - y1
        t = max(0, min(1, ((x - x1) * dx + (y - y1) * dy) / ((dx * dx + dy * dy) or 1)))
        best = min(best, math.hypot(x1 + t * dx - x, y1 + t * dy - y))
    return best
def interior(r):
    xs, ys = [p[0] for p in r], [p[1] for p in r]
    best, bp = -1, None
    n = 24
    for i in range(n + 1):
        for j in range(n + 1):
            x = min(xs) + (max(xs) - min(xs)) * i / n; y = min(ys) + (max(ys) - min(ys)) * j / n
            if inside(x, y, r):
                d = edge_d(x, y, r)
                if d > best: best, bp = d, (x, y)
    return bp, best

S = json.load(open(a.gtadb + '/sections.json', encoding='utf-8'))['items']
hoods, county = [], collections.defaultdict(lambda: [0, 0, 0])
for s in S:
    name, cty, pts = s[1], s[2], s[5]
    if not pts or len(pts) < 3: continue
    r = [tf(p) for p in pts]
    A, c = area_c(r)
    p, room = interior(r)
    if not p: continue
    hoods.append([name, round(p[0], 2), round(p[1], 2), round(A, 1), round(room, 2), [[round(x, 1), round(y, 1)] for x, y in r]])
    if cty: k = county[cty]; k[0] += A; k[1] += c[0] * A; k[2] += c[1] * A
counties = [[n, round(v[1] / v[0], 2), round(v[2] / v[0], 2)] for n, v in county.items() if v[0]]
json.dump({'source': 'gtadb.org sections, CC BY 4.0', 'counties': counties, 'hoods': sorted(hoods, key=lambda h: -h[3])},
          open(a.out, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(len(hoods), 'neighbourhoods,', len(counties), 'counties')
