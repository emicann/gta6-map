#!/usr/bin/env python3
"""Add SCOOP containers that are new in Open GTA 6 Map (CC BY 4.0) to scoop.json, with Polish texts from l10n-pl.json.
usage: update_scoop.py <ogm checkout>/public   (run from the repo root)"""
import json, os, shutil, sys
O = sys.argv[1].rstrip('/') + '/'
L = json.load(open(O + 'data/locations.json')); PL = json.load(open(O + 'data/l10n-pl.json'))
S = json.load(open('scoop.json')); ours = {i[0] for i in S['items']}; n = 0
for i in L:
    if i['kind'] != 'scoop' or i['id'] in ours: continue
    src, shot = O + (i.get('screenshot') or ''), ''
    if i.get('screenshot') and os.path.isfile(src): shot = 'scoop/' + os.path.basename(src); shutil.copy(src, shot)
    S['items'].append([i['id'], round(i['x'], 3), round(i['y'], 3), PL['names'].get(i['name'], i['name']),
                       PL['items'].get(i['id'], {}).get('d') or i.get('description') or '', shot]); n += 1
if n: json.dump(S, open('scoop.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print('scoop: added', n)
