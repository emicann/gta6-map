#!/usr/bin/env python3
"""Find dark-blue buildings that are shops, restaurants, bars, banks etc.
Matches Open GTA 6 Map (CC BY 4.0) business points to building masks; writes the
building ids to remove into tools/removed_shops.json. Paths below point at a local
clone of that project's public/data."""
import json,collections,re,math,sys
OGM=sys.argv[1] if len(sys.argv)>1 else 'ogm/repo/public/data'
L=json.load(open(OGM+'/locations.json'))+json.load(open(OGM+'/places.json'))
D=json.load(open(__import__('os').path.join(__import__('os').path.dirname(__file__),'..','buildings.json')))
B=[]
for a in D['buildings']:
    i,px,py,x,y,w,h,area,r=a
    m=set()
    for yy,row in enumerate(r.split(';')):
        if not row: continue
        v=[int(t,36) for t in row.split(',')]
        for k in range(0,len(v),2):
            for xx in range(v[k],v[k]+v[k+1]): m.add((x+xx,y+yy))
    B.append((i,px,py,x,y,w,h,m))
KINDS={'shop','food','store','clothing','bank','payday','smash','hotel','arcade','leisure'}
pts=[l for l in L if l['kind'] in KINDS]
print(collections.Counter(l['kind'] for l in pts))
TOL=24  # zoom-6 px
hit=collections.defaultdict(list)
for l in pts:
    X,Y=l['x']*64,l['y']*64
    best=None
    for b in B:
        i,px,py,x,y,w,h,m=b
        if not (x-TOL<=X<x+w+TOL and y-TOL<=Y<y+h+TOL): continue
        if (int(X),int(Y)) in m: d=0
        else: d=min(math.hypot(X-mx,Y-my) for mx,my in m)
        if d<=TOL and (best is None or d<best[0]): best=(d,i)
    if best: hit[best[1]].append((l['kind'],l['name'],round(best[0])))
print(len(hit),'buildings hit')
KEEP={'shop','food','store','clothing','bank','payday','smash','arcade','leisure'}   # hotels stay
out={}
for k,v in hit.items():
    good=[x for x in v if x[0] in KEEP and x[2]<=12 and not x[1].startswith('ATM')]
    if good: out[str(k)]=sorted({x[1] for x in good})
json.dump(out,open(''+__import__('os').path.join(__import__('os').path.dirname(__file__),'removed_shops.json')+'','w'),ensure_ascii=False,indent=0)
print(len(out),'to remove')
