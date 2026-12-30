#!/usr/bin/env python3
"""Drivable road graph for the route planner, from gtadb roads.json (CC BY 4.0).

Keeps car roads only, merges chains of degree-2 nodes into one edge with its
shape, and converts gtadb coordinates to map units. Output roads.json:
  nodes: [x, y] of junctions (map units, 2 decimals)
  edges: [a, b, oneway, cost, [x0,y0,x1,y1,...]]  oneway 1 = a->b only, cost = seconds-ish
Usage: build_roads.py <gtadb roads.json> <out roads.json>
"""
import json, sys, math
from collections import defaultdict

src, out = sys.argv[1], sys.argv[2]
r = json.load(open(src))
T = r['types']
CAR = {i for i, t in enumerate(T) if t in ('race track', 'highway', 'expressway', 'car park', 'street (A/B/C)', 'offroad',
                                            'service', 'private', 'restricted', 'alleyway', 'other (class 13)')}
SLOW = {T.index('offroad'): 1.6, T.index('alleyway'): 1.3, T.index('car park'): 1.5, T.index('private'): 1.3, T.index('restricted'): 2.0}
tf = lambda p: (0.031274 * p[0] + 512.158, -0.031266 * p[1] + 512.009)
N = [tf(p) for p in r['nodes']]

# directed-ish edge list: (a, b, oneway, cost, length)
E = []
# field 3 is the one-way direction: 1 = a->b, 2 = b->a, 0 = both ways (checked: with this reading the
# oncoming carriageway of divided roads is on the driver's left, i.e. right-hand traffic, ~90% of the time)
for a, b, typ, dirn, _f4, speed, _name in r['edges']:
    if typ not in CAR or a == b: continue
    ow = 1 if dirn in (1, 2) else 0
    if dirn == 2: a, b = b, a
    L = math.dist(N[a], N[b])
    # hw: highways and expressways, where a stop can't be (you can't park there)
    E.append([a, b, 1 if ow == 1 else 0, L / max(speed, 10) * SLOW.get(typ, 1.0) * 100, 1 if T[typ] in ('highway', 'expressway') else 0])

adj = defaultdict(list)
for i, (a, b, ow, c, hw) in enumerate(E):
    adj[a].append(i); adj[b].append(i)
# junctions: degree != 2, or where one-way-ness changes
def junction(n):
    es = adj[n]
    if len(es) != 2: return True
    return E[es[0]][2] != E[es[1]][2] or E[es[0]][4] != E[es[1]][4]
J = {n for n in adj if junction(n)}
used = [False] * len(E)
out_nodes, idx, out_edges = [], {}, []
def nid(n):
    if n not in idx: idx[n] = len(out_nodes); out_nodes.append([round(N[n][0], 2), round(N[n][1], 2)])
    return idx[n]
def walk(start, ei):
    """follow a chain from junction `start` through edge ei to the next junction"""
    pts, cost, ow, fwd, cur = [start], 0.0, E[ei][2], True, start
    while True:
        a, b, o, c, _hw = E[ei]; used[ei] = True
        nxt = b if a == cur else a
        if o and a != cur: fwd = False          # walking against a one-way edge
        cost += c; pts.append(nxt); cur = nxt
        if cur in J or cur == start: break
        ei = next((e for e in adj[cur] if not used[e]), None)
        if ei is None: break
    return pts, cost, ow, fwd
for s in list(J) + [n for n in adj]:           # second pass catches pure loops
    for ei in adj[s]:
        if used[ei]: continue
        pts, cost, ow, fwd = walk(s, ei)
        if ow and not fwd: pts.reverse()
        shape = []
        for p in pts[1:-1]: shape += [round(N[p][0], 2), round(N[p][1], 2)]
        out_edges.append([nid(pts[0]), nid(pts[-1]), ow, round(cost, 1), shape, E[ei][4]])
json.dump({'source': 'gtadb.org roads, CC BY 4.0', 'nodes': out_nodes, 'edges': out_edges}, open(out, 'w'), separators=(',', ':'))
print(len(out_nodes), 'nodes', len(out_edges), 'edges')
