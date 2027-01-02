#!/usr/bin/env python3
"""Build eggs.json and events.json: blurred areas for easter eggs and random encounters.

Inputs (pass the folders):
  --ogm    public/data of Open GTA 6 Map (https://github.com/fbritoferreira/gta6, CC BY 4.0):
           locations.json, l10n-pl.json
  --gtadb  gtadb.org data (CC BY 4.0): search.json, sections.json, roads.json

Each item: [id, cx, cy, name, description, place, where_hint, party, x, y, when, group, ref]
  cx, cy  centre moved up to 0.7 x RADIUS from the real spot, on purpose (the real spot is not stored)
  place   neighbourhood, county (gtadb sections)
  where   hint 1: nearest street / landmark, worded so it does not name the thing itself
  party   'D' together, 'SJ' solo as Jason, 'SL' solo as Lucia, '' not stated in the source
  x, y    the exact spot, shown only after the second hint
  when    time of day / chapter notes (tools/when.py), shown up front
  ref     easter eggs only: what it refers to (tools/refs.json, written by hand)
  group   items sharing it are the same thing seen elsewhere (tools/groups.py + groups_extra.json)
"""
import sys, argparse, collections, hashlib, json, math, random, re
import numpy as np

RADIUS = 3.5

ap = argparse.ArgumentParser()
ap.add_argument('--ogm', required=True)
ap.add_argument('--gtadb', required=True)
ap.add_argument('--out', default='.')
args = ap.parse_args()
rd = lambda d, f: json.load(open(f'{d}/{f}', encoding='utf-8'))

L = rd(args.ogm, 'locations.json'); PL = rd(args.ogm, 'l10n-pl.json')
S = rd(args.gtadb, 'search.json'); rows = S['items'] if isinstance(S, dict) else S

# ---- gtadb coordinates -> map units: affine fit on places named the same in both sources
g = collections.defaultdict(list)
for r in rows:
    if r[0] == 'landmark' and isinstance(r[3], list):
        g[r[2].split(',')[0].strip().lower()].append(r[3])
o = collections.defaultdict(list)
for i in L + rd(args.ogm, 'places.json'):
    o[(i.get('name') or '').strip().lower()].append((i['x'], i['y']))
pairs = [(g[k][0], o[k][0]) for k in g if k in o and len(g[k]) == 1 and len(o[k]) == 1 and k not in ('?', '')]
A = np.array([[a[0], a[1], 1] for a, b in pairs]); B = np.array([b for a, b in pairs])
for _ in range(4):
    X = np.linalg.lstsq(A, B, rcond=None)[0]
    err = np.linalg.norm(A @ X - B, axis=1); keep = err < max(2, np.median(err) * 3); A, B = A[keep], B[keep]
print(f'transform from {len(A)} shared places, median error {np.median(err):.3f} map units')
tf = lambda p: tuple(np.array([p[0], p[1], 1]) @ X)

# ---- neighbourhoods
secs = [(s[1], s[2], [tf(p) for p in s[5]]) for s in rd(args.gtadb, 'sections.json')['items']]
def inside(x, y, ring):
    c = False
    for i in range(len(ring)):
        (x1, y1), (x2, y2) = ring[i], ring[(i + 1) % len(ring)]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1: c = not c
    return c
def segd(px, py, a, b):
    (x1, y1), (x2, y2) = a, b; dx, dy = x2 - x1, y2 - y1
    t = max(0, min(1, ((px - x1) * dx + (py - y1) * dy) / ((dx * dx + dy * dy) or 1)))
    return math.hypot(x1 + t * dx - px, y1 + t * dy - py)
def place(x, y):
    for n, c, r in secs:
        if inside(x, y, r): return f'{n}, {c}' if c else n
    d, n, c = min((min(segd(x, y, r[i], r[(i + 1) % len(r)]) for i in range(len(r))), n, c) for n, c, r in secs)
    return (f'okolice: {n}, {c}' if c else f'okolice: {n}') if d < 15 else ''

# ---- streets and landmarks for hint 1
roads = rd(args.gtadb, 'roads.json'); N = np.array([tf(p) for p in roads['nodes']])
E = [e for e in roads['edges'] if e[6] > 0 and e[2] > 3]      # named, not water/train/race/runway
EA = N[[e[0] for e in E]]; EB = N[[e[1] for e in E]]; EN = [roads['names'][e[6]] for e in E]
def street(x, y):
    P = np.array([x, y]); d = EB - EA
    t = np.clip(((P - EA) * d).sum(1) / np.maximum((d * d).sum(1), 1e-9), 0, 1)
    dist = np.linalg.norm(EA + d * t[:, None] - P, axis=1); i = int(dist.argmin())
    return EN[i], float(dist[i])
LM = [(r[2].split(',')[0].strip(), tf(r[3])) for r in rows
      if r[0] == 'landmark' and isinstance(r[3], list) and '?' not in r[2].split(',')[0] and r[2].split(',')[0].strip()]
LP = np.array([p for n, p in LM])
words = lambda s: set(re.findall(r'[a-ząćęłńóśźż]{4,}', s.lower()))
def landmark(x, y, text):
    d = np.linalg.norm(LP - np.array([x, y]), axis=1); bad = words(text)
    for i in np.argsort(d)[:15]:
        if d[i] > 2.5: break
        if d[i] < 0.25 or words(LM[i][0]) & bad: continue      # too close (probably the thing itself) or gives it away
        return LM[i][0]
    return None

# ---- duo or solo: hand-checked from the descriptions, only where the source says so (tools/party.json)
# 'D' Jason and Lucia together, 'SJ' solo as Jason, 'SL' solo as Lucia; missing = not stated
import os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from when import tag as when_tag
from cue import cue as cue_of
PLX = {k: v for k, v in json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'pl_extra.json'), encoding='utf-8')).items() if not k.startswith('_')}
DROPS = {k: v for k, v in json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'drops.json'))).items() if not k.startswith('_')}
_xl = lambda f: {k: v for k, v in json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), f), encoding='utf-8')).items() if not k.startswith('_')}
XEV = {'event': _xl('extra_events.json'), 'easteregg': _xl('extra_eggs.json')}
CUES = {k: v for k, v in json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'cues.json'))).items() if not k.startswith('_')}
from groups import norm as group_norm
EXTRA = {i: k for k, v in json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'groups_extra.json'))).items() for i in v}
REFS = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'refs.json'), encoding='utf-8'))
def ref_of(i):
    if i['id'] in REFS['ids']: return REFS['ids'][i['id']]
    for pat, text in REFS['match']:
        if re.search(pat, i['name'] or '', re.I): return text
    return REFS['none']
PARTY = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'party.json')))
# the same thing listed as both an easter egg and an encounter is kept in one category only (tools/moves.json)
MOVES = {k: v for k, v in json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'moves.json'))).items() if not k.startswith('_')}

SRC = ('Open GTA 6 Map (fbritoferreira), CC BY 4.0, https://github.com/fbritoferreira/gta6 - only the %s category, '
       'Polish texts from its l10n-pl.json; positions blurred into areas; places, streets and landmarks from gtadb.org, CC BY 4.0')
for kind, out, label in [('easteregg', 'eggs.json', 'easter eggs'), ('event', 'events.json', 'random events')]:
    items = []
    for i in L:
        if MOVES.get(i['id'], i['kind']) != kind or i['id'] in DROPS: continue
        rnd = random.Random(int(hashlib.sha256(i['id'].encode()).hexdigest(), 16))
        a = rnd.uniform(0, 2 * math.pi); r = RADIUS * 0.7 * math.sqrt(rnd.random())
        x = PLX.get(i['id'], {})
        name = x.get('n') or PL['names'].get(i['name'], i['name'])
        desc = x.get('d') or PL['items'].get(i['id'], {}).get('d') or i.get('description') or ''
        s, sd = street(i['x'], i['y']); lm = landmark(i['x'], i['y'], f"{name} {i['name']} {desc} {i.get('description') or ''}")
        parts = ([f'przy ulicy {s}'] if sd < 1.5 else [f'niedaleko ulicy {s}'] if sd < 5 else []) + ([f'blisko: {lm}'] if lm else [])
        where = 'Szukaj ' + ', '.join(parts) + '.' if parts else 'Szukaj z dala od ulic, w terenie.'
        items.append([i['id'], round(i['x'] + r * math.cos(a), 2), round(i['y'] + r * math.sin(a), 2),
                      name, desc, place(i['x'], i['y']), where, PARTY.get(i['id'], ''), round(i['x'], 2), round(i['y'], 2),
                      ' · '.join(when_tag(i.get('description'))), EXTRA.get(i['id']) or group_norm(i['name']),
                      ref_of(i) if i['kind'] == 'easteregg' else '',
                      CUES.get(i['id'], cue_of(i.get('description')).replace('L', ''))])
    if True:
        # uncertain: placed from another guide's written location (field 15 = source)
        for xid, (x0, y0, name, desc, party, when, src) in XEV[kind].items():
            rnd = random.Random(int(hashlib.sha256(xid.encode()).hexdigest(), 16))
            a = rnd.uniform(0, 2 * math.pi); r = RADIUS * 0.7 * math.sqrt(rnd.random())
            s, sd = street(x0, y0)
            where = ('Szukaj ' + (f'przy ulicy {s}' if sd < 1.5 else f'niedaleko ulicy {s}') + '.') if sd < 5 else 'Szukaj z dala od ulic, w terenie.'
            items.append([xid, round(x0 + r * math.cos(a), 2), round(y0 + r * math.sin(a), 2), name, desc, place(x0, y0), where, party,
                          x0, y0, when, '', '', CUES.get(xid, ''), src])
    cnt = collections.Counter(x[11] for x in items)
    for x in items:
        if cnt[x[11]] < 2: x[11] = ''
    own = {x[0] for x in items}
    json.dump({'source': SRC % label, 'radius': RADIUS, 'redirect': {k: v for k, v in DROPS.items() if v in own},
               'note': 'Each circle centre is moved by up to 0.7 x radius from the real spot on purpose; the exact spot (last two fields) is shown only after the third hint.', 'items': items},
              open(f'{args.out}/{out}', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print(out, len(items), collections.Counter(x[7] for x in items), 'when', sum(1 for x in items if x[10]), 'grouped', sum(1 for x in items if x[11]))
