// "Byłam tu": tap a building to mark it as visited (tap again to unmark).
// Buildings are pixels in the tiles, not objects, so a tap flood-fills the connected
// patch of bluish-grey "building" colour at native zoom 6 and stores that shape.
// Everything is saved in this browser (localStorage); Kopia / Wczytaj move it between devices.
(function () {
  const Z = 6, TS = 256;                 // native zoom the shapes are measured in
  const UNIT = 2 ** Z;                   // map units -> zoom-6 pixels
  const MIN_ZOOM = 5;                    // tapping below this is too imprecise
  const MAX_PIXELS = 250000;             // bigger than this is not a building (fill leaked)
  const WINDOW = 2;                      // tiles loaded around the tap in each direction
  const KEY = 'gta6-visited-v1';
  const FILL = [34, 197, 94, 210];       // visited colour (rgba)

  // ---------- tiles -> pixels ----------
  const tiles = new Map();               // "x,y" -> Uint8ClampedArray | null, small LRU
  const cv = document.createElement('canvas'); cv.width = cv.height = TS;
  const cx = cv.getContext('2d', { willReadFrequently: true });

  function loadTile(x, y) {
    const k = x + ',' + y;
    if (tiles.has(k)) return Promise.resolve(tiles.get(k));
    return new Promise(res => {
      const img = new Image();
      img.onload = () => {
        cx.clearRect(0, 0, TS, TS); cx.drawImage(img, 0, 0);
        let d = null;
        try { d = cx.getImageData(0, 0, TS, TS).data; } catch (e) { d = null; }
        put(k, d); res(d);
      };
      img.onerror = () => { put(k, null); res(null); };
      img.src = `tiles/in-game/${Z}/${x}/${y}.webp`;
    });
  }
  function put(k, d) {
    tiles.set(k, d);
    if (tiles.size > 160) tiles.delete(tiles.keys().next().value);
  }
  function pixel(px, py) {
    const d = tiles.get(Math.floor(px / TS) + ',' + Math.floor(py / TS));
    if (!d) return null;
    const i = ((py % TS) * TS + (px % TS)) * 4;
    return [d[i], d[i + 1], d[i + 2]];
  }
  // Dark-blue buildings are one flat colour, about rgb(151,167,190). Light buildings are brighter
  // (about 174,187,203) with shaded roofs, whose dark side is close to the dark blue.
  const isDark = c => c && Math.abs(c[0] - 151) <= 12 && Math.abs(c[1] - 167) <= 11 && Math.abs(c[2] - 191) <= 12 && c[2] - c[0] >= 30 && c[2] - c[0] <= 50;
  const isLight = c => c && c[0] >= 100 && c[2] - c[0] >= 20 && c[2] - c[0] <= 70 && c[2] - c[1] >= 8 && c[0] + c[1] + c[2] >= 535;
  const MAX_LIGHT_EDGE = 0.3;            // more of the edge touching light roof = shaded side of a light house

  async function floodFill(px, py) {
    const tx = Math.floor(px / TS), ty = Math.floor(py / TS);
    const jobs = [];
    for (let dx = -WINDOW; dx <= WINDOW; dx++) for (let dy = -WINDOW; dy <= WINDOW; dy++) jobs.push(loadTile(tx + dx, ty + dy));
    await Promise.all(jobs);
    const ox = (tx - WINDOW) * TS, oy = (ty - WINDOW) * TS, W = (2 * WINDOW + 1) * TS;
    // start from the nearest building pixel within 4px of the tap
    let start = null;
    for (let r = 0; r <= 4 && !start; r++)
      for (let dx = -r; dx <= r && !start; dx++)
        for (let dy = -r; dy <= r && !start; dy++)
          if (isDark(pixel(px + dx, py + dy))) start = [px + dx, py + dy];
    if (!start) return { error: 'To nie jest ciemnoniebieski budynek' };
    const seen = new Uint8Array(W * W), q = new Int32Array(MAX_PIXELS + 8);
    let head = 0, tail = 0, n = 0, edge = 0, lightEdge = 0, x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
    const pushP = (x, y, fx, fy) => {
      const lx = x - ox, ly = y - oy;
      if (lx < 0 || ly < 0 || lx >= W || ly >= W) return;
      const i = ly * W + lx;
      if (seen[i]) return; seen[i] = 1;
      const c = pixel(x, y);
      if (!isDark(c)) {             // edge pixel: what lies just outside the shape?
        edge++;
        if (isLight(c) || isLight(pixel(2 * x - fx, 2 * y - fy))) lightEdge++;
        return;
      }
      seen[i] = 2; q[tail++] = i;
    };
    pushP(start[0], start[1], start[0], start[1]);
    while (head < tail) {
      if (++n > MAX_PIXELS) return { error: 'To za duże na budynek. Przybliż i stuknij dokładniej.' };
      const i = q[head++], lx = i % W, ly = (i - lx) / W, x = lx + ox, y = ly + oy;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      pushP(x + 1, y, x, y); pushP(x - 1, y, x, y); pushP(x, y + 1, x, y); pushP(x, y - 1, x, y);
    }
    if (n < 150 || lightEdge / Math.max(edge, 1) > MAX_LIGHT_EDGE) return { error: 'To nie jest ciemnoniebieski budynek' };
    const w = x1 - x0 + 1, h = y1 - y0 + 1, mask = new Uint8Array(w * h);
    for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++)
      if (seen[(yy + y0 - oy) * W + (xx + x0 - ox)] === 2) mask[yy * w + xx] = 1;
    return { x: x0, y: y0, w, h, mask };
  }

  // ---------- shapes <-> compact strings (run-length per row, base 36) ----------
  function encode(mask, w, h) {
    const rows = [];
    for (let y = 0; y < h; y++) {
      const runs = []; let x = 0;
      while (x < w) {
        while (x < w && !mask[y * w + x]) x++;
        const s = x;
        while (x < w && mask[y * w + x]) x++;
        if (x > s) runs.push(s.toString(36), (x - s).toString(36));
      }
      rows.push(runs.join(','));
    }
    return rows.join(';');
  }
  function decode(str, w, h) {
    const mask = new Uint8Array(w * h);
    str.split(';').forEach((row, y) => {
      if (!row) return;
      const a = row.split(',').map(v => parseInt(v, 36));
      for (let i = 0; i < a.length; i += 2) mask.fill(1, y * w + a[i], y * w + a[i] + a[i + 1]);
    });
    return mask;
  }

  // ---------- storage ----------
  let list = [];
  try { list = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { list = []; }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(list)); }
    catch (e) { toast('Nie udało się zapisać (brak miejsca w przeglądarce?)'); }
    updateCount();
  }

  // ---------- drawing ----------
  const layer = L.layerGroup().addTo(map);
  const overlays = new Map();            // id -> { overlay, mask }
  function draw(b) {
    const mask = decode(b.r, b.w, b.h);
    const c = document.createElement('canvas'); c.width = b.w; c.height = b.h;
    const g = c.getContext('2d'), img = g.createImageData(b.w, b.h);
    for (let i = 0; i < mask.length; i++) if (mask[i]) img.data.set(FILL, i * 4);
    g.putImageData(img, 0, 0);
    const bounds = L.latLngBounds([-(b.y + b.h) / UNIT, b.x / UNIT], [-b.y / UNIT, (b.x + b.w) / UNIT]);
    const overlay = L.imageOverlay(c.toDataURL(), bounds, { interactive: false, className: 'visited' }).addTo(layer);
    overlays.set(b.id, { overlay, mask });
  }
  function hit(px, py) {
    return list.find(b => px >= b.x && py >= b.y && px < b.x + b.w && py < b.y + b.h &&
      overlays.get(b.id).mask[(py - b.y) * b.w + (px - b.x)]);
  }
  function redrawAll() { layer.clearLayers(); overlays.clear(); list.forEach(draw); updateCount(); }

  // ---------- tapping ----------
  let marking = true, busy = false;
  map.doubleClickZoom.disable();         // a double tap would mark and unmark at once
  map.on('click', async e => {
    if (!marking || busy) return;
    if (map.getZoom() < MIN_ZOOM) { toast('Przybliż mapę, żeby odznaczać budynki'); return; }
    const px = Math.floor(e.latlng.lng * UNIT), py = Math.floor(-e.latlng.lat * UNIT);
    // tapped a visited one (or right next to it): unmark
    let old = hit(px, py);
    if (!old) for (const [dx, dy] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) if ((old = hit(px + dx, py + dy))) break;
    if (old) {
      list = list.filter(b => b !== old);
      layer.removeLayer(overlays.get(old.id).overlay); overlays.delete(old.id);
      save(); toast('Odznaczone', undoRemove(old)); return;
    }
    busy = true; toast('…');
    const r = await floodFill(px, py);
    busy = false;
    if (r.error) { toast(r.error); return; }
    const b = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), x: r.x, y: r.y, w: r.w, h: r.h, r: encode(r.mask, r.w, r.h), t: Date.now() };
    list.push(b); draw(b); save();
    toast('Byłam tu ✓');
  });
  function undoRemove(b) {
    return { label: 'Cofnij', run() { list.push(b); draw(b); save(); toast('Przywrócone'); } };
  }

  // ---------- controls ----------
  const Panel = L.Control.extend({
    onAdd() {
      const d = L.DomUtil.create('div', 'hud visited-panel');
      d.innerHTML = `
        <div class="vp-row"><span>Odwiedzone: <b id="vcount">0</b></span>
          <button id="vmode" class="on" aria-pressed="true" title="Tryb odznaczania">✓ Odznaczanie</button></div>
        <details><summary>Więcej</summary>
          <div class="vp-menu">
            <button id="vexport">Zapisz kopię</button>
            <label class="vbtn">Wczytaj kopię<input id="vimport" type="file" accept=".json,application/json" hidden></label>
            <button id="vclear" class="danger">Wyczyść wszystko</button>
          </div>
        </details>`;
      L.DomEvent.disableClickPropagation(d); L.DomEvent.disableScrollPropagation(d);
      return d;
    }
  });
  new Panel({ position: 'topright' }).addTo(map);
  const $ = id => document.getElementById(id);
  function updateCount() { $('vcount').textContent = list.length; }
  $('vmode').onclick = () => {
    marking = !marking;
    $('vmode').classList.toggle('on', marking); $('vmode').setAttribute('aria-pressed', marking);
    $('vmode').textContent = marking ? '✓ Odznaczanie' : 'Odznaczanie wył.';
    marking ? map.doubleClickZoom.disable() : map.doubleClickZoom.enable();
    toast(marking ? 'Stuknij budynek, żeby go odznaczyć' : 'Tylko przeglądanie');
  };
  $('vexport').onclick = () => {
    const blob = new Blob([JSON.stringify({ app: 'gta6-map', version: 1, visited: list })], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `gta6-odwiedzone-${new Date().toLocaleDateString('sv')}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  $('vimport').onchange = async e => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      const incoming = (data.visited || []).filter(b => b && b.id && b.r && b.w > 0 && b.h > 0);
      const ids = new Set(list.map(b => b.id));
      const added = incoming.filter(b => !ids.has(b.id));
      list = list.concat(added); save(); redrawAll();
      toast(`Wczytano ${added.length} budynków`);
    } catch (err) { toast('To nie jest plik z kopią mapy'); }
  };
  $('vclear').onclick = () => {
    if (!list.length) return;
    if (!confirm(`Usunąć wszystkie odwiedzone budynki (${list.length})?`)) return;
    const before = list; list = []; save(); redrawAll();
    toast('Wyczyszczone', { label: 'Cofnij', run() { list = before; save(); redrawAll(); } });
  };

  // ---------- toast ----------
  const t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t);
  let tt;
  function toast(msg, action) {
    t.textContent = msg;
    if (action) {
      const b = document.createElement('button'); b.textContent = action.label;
      b.onclick = () => { t.classList.remove('show'); action.run(); };
      t.appendChild(b);
    }
    t.classList.add('show'); clearTimeout(tt);
    tt = setTimeout(() => t.classList.remove('show'), action ? 4000 : 1800);
  }

  redrawAll();
})();
