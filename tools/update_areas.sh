#!/bin/sh
# Daily refresh of the easter egg and encounter layers from the newest Open GTA 6 Map data.
# usage: sh tools/update_areas.sh <work dir>   (prints NEW: lines for new items without Polish text)
set -e
W=${1:-/tmp/gta6-src}; mkdir -p "$W/gtadb"
rm -rf "$W/ogm"; git clone -q --depth 1 https://github.com/fbritoferreira/gta6 "$W/ogm"
# gtadb.org inputs (CC BY 4.0) change rarely: a copy is kept in tools/src/gtadb
for f in search sections roads; do gzip -dc "$(dirname "$0")/src/gtadb/$f.json.gz" > "$W/gtadb/$f.json"; done
python3 -c "import json,sys; print('\\n'.join(i[0] for f in ('eggs','events') for i in json.load(open(sys.argv[1]+'/../'+f+'.json'))['items']))" "$(dirname "$0")" > "$W/old_ids"
python3 "$(dirname "$0")/build_areas.py" --ogm "$W/ogm/public/data" --gtadb "$W/gtadb" --out "$(dirname "$0")/.."
(cd "$(dirname "$0")/.." && python3 tools/update_scoop.py "$W/ogm/public")
python3 - "$W/ogm/public/data" "$(dirname "$0")" "$W/old_ids" <<'PY'
import json, sys
L = json.load(open(sys.argv[1] + '/locations.json')); PL = json.load(open(sys.argv[1] + '/l10n-pl.json'))
X = json.load(open(sys.argv[2] + '/pl_extra.json', encoding='utf-8')); OLD = set(open(sys.argv[3]).read().split())
for i in L:
    if i['kind'] in ('event', 'easteregg') and i['id'] not in OLD and i['id'] not in X and not PL['items'].get(i['id'], {}).get('d') and i.get('description'):
        print('NEW:', i['id'], '|', i['name'], '|', i['description'])
PY
