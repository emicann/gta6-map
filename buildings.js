// Dark-blue buildings tracker, in the style of an interactive collectibles map.
// buildings.json is made by tools/detect_buildings.py from the zoom 6 tiles:
// [id, pinX, pinY, boxX, boxY, boxW, boxH, area, runLengthMask] in zoom-6 pixels.
// Visited ids are kept in this browser (localStorage); "Zapisz kopię" / "Wczytaj kopię" move them.
(async function () {
  const UNIT = 64;                                   // map units -> zoom-6 pixels
  const KEY = 'gta6-buildings-visited-v1';
  const OLD_KEY = 'gta6-visited-v1';                 // shapes from the first tap-to-mark version
  const UI_KEY = 'gta6-ui-v1';
  const CUSTOM_KEY = 'gta6-buildings-custom-v1';   // buildings added by hand (long press)
  // 8 x 8 sector grid over the land (zoom-6 pixels), A-H left to right, 1-8 top to bottom
  const GRID = { x0: 10752, y0: 10752, w: 42240, h: 40192, n: 8 };
  const COLS = 'ABCDEFGH';
  const GREEN = [34, 197, 94, 215], PICK = [255, 209, 102, 230];

  const $ = id => document.getElementById(id);
  const ll = (x, y) => L.latLng(-y / UNIT, x / UNIT);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- data ----------
  $('bcount').textContent = '…';
  let raw;
  try { raw = await (await fetch('buildings.json?v=' + (window.GTA_V || ''))).json(); }
  catch (e) { $('sb-status').textContent = 'Nie udało się wczytać listy budynków.'; return; }
  const skip = new Set(raw.skip || []);           // businesses: shops, restaurants, bars, banks
  const B = raw.buildings.filter(a => !skip.has(a[0])).map(a => ({ id: a[0], px: a[1], py: a[2], x: a[3], y: a[4], w: a[5], h: a[6], area: a[7], r: a[8] }));
  const byId = new Map(B.map(b => [b.id, b]));
  const sectorOf = (x, y) => {
    const c = Math.min(GRID.n - 1, Math.max(0, Math.floor((x - GRID.x0) / (GRID.w / GRID.n))));
    const r = Math.min(GRID.n - 1, Math.max(0, Math.floor((y - GRID.y0) / (GRID.h / GRID.n))));
    return COLS[c] + (r + 1);
  };
  B.forEach(b => { b.sector = sectorOf(b.px, b.py); });
  // buildings added by hand: same fields, string ids starting with "c"
  let custom = [];
  try { custom = JSON.parse(localStorage.getItem(CUSTOM_KEY) || '[]').filter(b => b && b.id && b.r); } catch (e) {}
  custom.forEach(b => { b.custom = true; b.sector = sectorOf(b.px, b.py); B.push(b); byId.set(b.id, b); });
  const saveCustom = () => {
    try { localStorage.setItem(CUSTOM_KEY, JSON.stringify(B.filter(b => b.custom).map(({ mask, custom, sector, ...b }) => b))); }
    catch (e) { toast('Nie udało się zapisać'); }
  };

  function maskOf(b) {
    if (b.mask) return b.mask;
    const m = new Uint8Array(b.w * b.h);
    b.r.split(';').forEach((row, y) => {
      if (!row) return;
      const a = row.split(',').map(v => parseInt(v, 36));
      for (let i = 0; i < a.length; i += 2) m.fill(1, y * b.w + a[i], y * b.w + a[i] + a[i + 1]);
    });
    return (b.mask = m);
  }
  const inside = (b, x, y) => x >= b.x && y >= b.y && x < b.x + b.w && y < b.y + b.h && maskOf(b)[(y - b.y) * b.w + (x - b.x)];

  // ---------- saved state ----------
  let visited = new Set();
  try { visited = new Set(JSON.parse(localStorage.getItem(KEY) || '[]')); } catch (e) {}
  // bring over buildings marked with the first version (stored as shapes)
  try {
    const old = JSON.parse(localStorage.getItem(OLD_KEY) || '[]');
    if (old.length && !localStorage.getItem(KEY + '-migrated')) {
      old.forEach(o => {
        const cx = Math.round(o.x + o.w / 2), cy = Math.round(o.y + o.h / 2);
        const hit = B.find(b => inside(b, cx, cy)) ||
          B.find(b => b.px >= o.x && b.px < o.x + o.w && b.py >= o.y && b.py < o.y + o.h);
        if (hit) visited.add(hit.id);
      });
      localStorage.setItem(KEY + '-migrated', '1');
      save();
    }
  } catch (e) {}
  let ui = { filter: 'all', pins: true, grid: true, show: true, open: innerWidth > 700 };
  try { ui = Object.assign(ui, JSON.parse(localStorage.getItem(UI_KEY) || '{}')); } catch (e) {}
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify([...visited])); } catch (e) { toast('Nie udało się zapisać'); }
  }
  const saveUi = () => { try { localStorage.setItem(UI_KEY, JSON.stringify(ui)); } catch (e) {} };

  // ---------- map layers ----------
  const renderer = L.canvas({ padding: 0.5 });
  const shapes = L.layerGroup().addTo(map);           // green fills of visited buildings
  const pins = L.layerGroup().addTo(map);
  const gridLayer = L.layerGroup();
  const pinOf = new Map(), shapeOf = new Map();
  let picked = null, pickOverlay = null;

  function shapeImage(b, rgba) {
    const c = document.createElement('canvas'); c.width = b.w; c.height = b.h;
    const g = c.getContext('2d'), img = g.createImageData(b.w, b.h), m = maskOf(b);
    for (let i = 0; i < m.length; i++) if (m[i]) img.data.set(rgba, i * 4);
    g.putImageData(img, 0, 0);
    return c.toDataURL();
  }
  const boxOf = b => L.latLngBounds(ll(b.x, b.y + b.h), ll(b.x + b.w, b.y));
  const pinRadius = () => { const z = map.getZoom(); return z <= 1 ? 2.5 : z <= 3 ? 4 : z <= 4 ? 6 : 8; };

  function pinStyle(b) {
    const v = visited.has(b.id);
    return { renderer, radius: pinRadius(), weight: 2, color: '#fff', fillOpacity: 1, fillColor: v ? '#16a34a' : '#f97316' };
  }
  function makePin(b) {
    const p = L.circleMarker(ll(b.px, b.py), pinStyle(b));
    p.on('click', e => { L.DomEvent.stop(e); select(b); });
    pinOf.set(b.id, p);
  }
  B.forEach(makePin);

  function shown(b) {
    const v = visited.has(b.id);
    if (!ui.show) return false;
    return ui.filter === 'all' || (ui.filter === 'todo' && !v) || (ui.filter === 'done' && v);
  }
  function refreshLayers() {
    pins.clearLayers(); shapes.clearLayers();
    B.forEach(b => {
      if (!shown(b)) return;
      if (ui.pins) { const p = pinOf.get(b.id); p.setStyle(pinStyle(b)); pins.addLayer(p); }
      if (visited.has(b.id)) {
        if (!shapeOf.has(b.id)) shapeOf.set(b.id, L.imageOverlay(shapeImage(b, GREEN), boxOf(b), { interactive: false }));
        shapes.addLayer(shapeOf.get(b.id));
      }
    });
  }
  map.on('zoomend', () => { const r = pinRadius(); pinOf.forEach(p => p.setRadius(r)); });

  // sector grid
  for (let i = 0; i <= GRID.n; i++) {
    const x = GRID.x0 + i * GRID.w / GRID.n, y = GRID.y0 + i * GRID.h / GRID.n;
    const line = { color: '#0f172a', weight: 1, opacity: .25, dashArray: '4 6', interactive: false };
    gridLayer.addLayer(L.polyline([ll(x, GRID.y0), ll(x, GRID.y0 + GRID.h)], line));
    gridLayer.addLayer(L.polyline([ll(GRID.x0, y), ll(GRID.x0 + GRID.w, y)], line));
  }
  for (let c = 0; c < GRID.n; c++) for (let r = 0; r < GRID.n; r++) {
    const x = GRID.x0 + (c + .5) * GRID.w / GRID.n, y = GRID.y0 + r * GRID.h / GRID.n + 900;
    gridLayer.addLayer(L.marker(ll(x, y), { interactive: false, icon: L.divIcon({ className: 'sector-label', html: COLS[c] + (r + 1), iconSize: [40, 20] }) }));
  }

  // ---------- selecting a building ----------
  const popup = L.popup({ closeButton: true, autoPanPadding: [40, 40], className: 'bpopup', maxWidth: 260 });
  function select(b, fly) {
    picked = b;
    if (pickOverlay) map.removeLayer(pickOverlay);
    pickOverlay = L.imageOverlay(shapeImage(b, PICK), boxOf(b), { interactive: false }).addTo(map);
    const v = visited.has(b.id);
    const d = document.createElement('div');
    d.innerHTML = `<div class="bp-title">${b.custom ? 'Budynek dodany ręcznie' : 'Budynek #' + esc(b.id)}</div>
      <div class="bp-meta">Sektor ${esc(b.sector)} · ${v ? 'odwiedzony' : 'jeszcze nie odwiedzony'}</div>
      <button class="bp-main ${v ? 'is-done' : ''}">${v ? '✓ Byłam tu (odznacz)' : 'Byłam tu'}</button>
      <button class="bp-next">Najbliższy nieodwiedzony →</button>
      ${b.custom ? '<button class="bp-del">Usuń z listy</button>' : ''}`;
    if (b.custom) d.querySelector('.bp-del').onclick = () => setTimeout(() => removeCustom(b));
    // run after the click has finished bubbling: rebuilding the popup during the click
    // would detach its target, and the map would treat it as a click outside and close the popup
    d.querySelector('.bp-main').onclick = () => setTimeout(() => toggle(b));
    d.querySelector('.bp-next').onclick = () => setTimeout(() => nearest(b));
    popup.setLatLng(ll(b.px, b.py)).setContent(d);
    if (fly) map.flyTo(ll(b.px, b.py), Math.max(map.getZoom(), 5), { duration: .6 });
    popup.openOn(map);
  }
  map.on('popupclose', () => { picked = null; if (pickOverlay) { map.removeLayer(pickOverlay); pickOverlay = null; } });

  function toggle(b) {
    const was = visited.has(b.id);
    was ? visited.delete(b.id) : visited.add(b.id);
    save(); refreshLayers(); renderSidebar();
    if (map.hasLayer(popup)) select(b);
    const name = b.custom ? '' : ` (#${b.id})`;
    toast(was ? `Odznaczony${name}` : `Byłam tu ✓${name}`,
      { label: 'Cofnij', run() { was ? visited.add(b.id) : visited.delete(b.id); save(); refreshLayers(); renderSidebar(); if (picked === b) select(b); } });
  }
  function nearest(from) {
    let best = null, bd = Infinity;
    B.forEach(b => {
      if (visited.has(b.id) || b === from) return;
      const d = (b.px - from.px) ** 2 + (b.py - from.py) ** 2;
      if (d < bd) { bd = d; best = b; }
    });
    if (best) select(best, true); else toast('Wszystkie odwiedzone! 🎉');
  }

  // tap on the building itself (not only its pin)
  // collectibles.js asks this so a building under the finger wins over a faint area circle
  window.gtaBuildingsLeft = () => B.filter(b => !visited.has(b.id)).map(b => ({ key: 'buildings', id: b.id, x: b.px / UNIT, y: b.py / UNIT, name: '🏢 Ciemnoniebieski budynek' }));
  window.gtaBuildingVisited = id => visited.has(id);
  window.gtaBuildingOpen = id => { const b = B.find(b => b.id === id); if (b) select(b, true); };
  window.gtaBuildingAt = latlng => {
    const x = Math.floor(latlng.lng * UNIT), y = Math.floor(-latlng.lat * UNIT);
    const tol = 16 * UNIT / 2 ** map.getZoom();
    return B.some(b => shown(b) && (inside(b, x, y) || (b.px - x) ** 2 + (b.py - y) ** 2 < tol * tol));
  };
  map.on('click', e => {
    if (window.gtaRoutePick && window.gtaRoutePick(e.latlng)) return;
    if (window.gtaCollectTap && window.gtaCollectTap(e.latlng)) return;
    const x = Math.floor(e.latlng.lng * UNIT), y = Math.floor(-e.latlng.lat * UNIT);
    let hit = B.find(b => inside(b, x, y));
    if (!hit) {                                      // forgiving: nearest pin within ~24 screen px
      const tol = 24 * UNIT / 2 ** map.getZoom();
      let bd = tol * tol;
      B.forEach(b => { const d = (b.px - x) ** 2 + (b.py - y) ** 2; if (d < bd) { bd = d; hit = b; } });
    }
    if (hit && shown(hit)) select(hit);
  });

  // ---------- adding a missing building by hand (long press / right click) ----------
  // The shape is found like a paint bucket: the connected patch of the pressed colour
  // in the zoom 6 tiles. The person sees it highlighted and confirms before it is added.
  const TS = 256, WIN = 2, MAX_PX = 250000;
  const tileData = new Map();
  const tcv = document.createElement('canvas'); tcv.width = tcv.height = TS;
  const tcx = tcv.getContext('2d', { willReadFrequently: true });
  function loadTile(x, y) {
    const k = x + ',' + y;
    if (tileData.has(k)) return Promise.resolve();
    return new Promise(res => {
      const img = new Image();
      const done = d => { tileData.set(k, d); if (tileData.size > 120) tileData.delete(tileData.keys().next().value); res(); };
      img.onload = () => { tcx.clearRect(0, 0, TS, TS); tcx.drawImage(img, 0, 0); let d = null; try { d = tcx.getImageData(0, 0, TS, TS).data; } catch (e) {} done(d); };
      img.onerror = () => done(null);
      img.src = `tiles/in-game/6/${x}/${y}.webp`;
    });
  }
  function px6(x, y) {
    const d = tileData.get(Math.floor(x / TS) + ',' + Math.floor(y / TS));
    if (!d) return null;
    const i = ((y % TS) * TS + (x % TS)) * 4;
    return [d[i], d[i + 1], d[i + 2]];
  }
  // things that are never a building: grey ground, light roads, water, parks
  const notBuilding = c => !c || c[0] < 110 || c[1] > c[2] + 4 || (c[2] - c[0] <= 16 && Math.abs(c[0] - c[1]) <= 12);

  async function findShape(x, y) {
    const tx = Math.floor(x / TS), ty = Math.floor(y / TS), jobs = [];
    for (let dx = -WIN; dx <= WIN; dx++) for (let dy = -WIN; dy <= WIN; dy++) jobs.push(loadTile(tx + dx, ty + dy));
    await Promise.all(jobs);
    // reference colour: the most common building-like colour in a 7x7 square around the press
    const count = new Map();
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      const c = px6(x + dx, y + dy); if (notBuilding(c)) continue;
      const k = c.join(','); count.set(k, (count.get(k) || 0) + 1);
    }
    if (!count.size) return null;
    const ref = [...count.entries()].sort((a, b) => b[1] - a[1])[0][0].split(',').map(Number);
    const near = c => c && Math.abs(c[0] - ref[0]) <= 14 && Math.abs(c[1] - ref[1]) <= 14 && Math.abs(c[2] - ref[2]) <= 14 &&
      Math.abs((c[2] - c[0]) - (ref[2] - ref[0])) <= 12;
    let start = null;
    for (let r = 0; r <= 3 && !start; r++) for (let dx = -r; dx <= r && !start; dx++) for (let dy = -r; dy <= r && !start; dy++)
      if (near(px6(x + dx, y + dy))) start = [x + dx, y + dy];
    if (!start) return null;
    const ox = (tx - WIN) * TS, oy = (ty - WIN) * TS, W = (2 * WIN + 1) * TS;
    const seen = new Uint8Array(W * W), q = new Int32Array(MAX_PX + 8);
    let head = 0, tail = 0, x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
    const push = (x, y) => {
      const lx = x - ox, ly = y - oy;
      if (lx < 0 || ly < 0 || lx >= W || ly >= W) return;
      const i = ly * W + lx;
      if (seen[i]) return; seen[i] = 1;
      if (near(px6(x, y))) { seen[i] = 2; q[tail++] = i; }
    };
    push(start[0], start[1]);
    while (head < tail) {
      if (head >= MAX_PX) return { tooBig: true };
      const i = q[head++], lx = i % W, ly = (i - lx) / W, X = lx + ox, Y = ly + oy;
      if (X < x0) x0 = X; if (X > x1) x1 = X; if (Y < y0) y0 = Y; if (Y > y1) y1 = Y;
      push(X + 1, Y); push(X - 1, Y); push(X, Y + 1); push(X, Y - 1);
    }
    if (tail < 40) return null;
    const w = x1 - x0 + 1, h = y1 - y0 + 1, mask = new Uint8Array(w * h);
    let sx = 0, sy = 0, n = 0;
    for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++)
      if (seen[(yy + y0 - oy) * W + (xx + x0 - ox)] === 2) { mask[yy * w + xx] = 1; sx += xx; sy += yy; n++; }
    // pin: the shape's pixel nearest to its centre
    const cx = sx / n, cy = sy / n; let best = 0, bd = Infinity;
    for (let i = 0; i < mask.length; i++) if (mask[i]) { const d = (i % w - cx) ** 2 + (Math.floor(i / w) - cy) ** 2; if (d < bd) { bd = d; best = i; } }
    const rows = [];
    for (let yy = 0; yy < h; yy++) {
      const runs = []; let xx = 0;
      while (xx < w) {
        while (xx < w && !mask[yy * w + xx]) xx++;
        const st = xx;
        while (xx < w && mask[yy * w + xx]) xx++;
        if (xx > st) runs.push(st.toString(36), (xx - st).toString(36));
      }
      rows.push(runs.join(','));
    }
    return { px: x0 + best % w, py: y0 + Math.floor(best / w), x: x0, y: y0, w, h, area: n, r: rows.join(';'), mask };
  }

  let busy = false;
  map.on('contextmenu', async e => {
    if (busy) return;
    const x = Math.floor(e.latlng.lng * UNIT), y = Math.floor(-e.latlng.lat * UNIT);
    const hit = B.find(b => inside(b, x, y));
    if (hit) { select(hit); return; }
    if (map.getZoom() < 5) { toast('Przybliż mapę, żeby dodać budynek'); return; }
    busy = true; toast('Szukam budynku…');
    const shape = await findShape(x, y);
    busy = false;
    $('toast').classList.remove('show');
    if (!shape) { toast('Tu nie widzę budynku'); return; }
    if (shape.tooBig) { toast('To za duże na budynek. Przybliż i spróbuj dokładniej.'); return; }
    previewAdd(shape);
  });

  function previewAdd(shape) {
    map.closePopup();
    if (pickOverlay) map.removeLayer(pickOverlay);
    pickOverlay = L.imageOverlay(shapeImage(shape, PICK), boxOf(shape), { interactive: false }).addTo(map);
    const d = document.createElement('div');
    d.innerHTML = `<div class="bp-title">Dodać ten budynek?</div>
      <div class="bp-meta">Sektor ${esc(sectorOf(shape.px, shape.py))} · podświetlony na żółto</div>
      <button class="bp-main">Dodaj</button>
      <button class="bp-next bp-add-done">Dodaj i odhacz (byłam tu)</button>`;
    const add = markDone => setTimeout(() => {
      const b = Object.assign({ id: 'c' + Date.now().toString(36), custom: true, sector: sectorOf(shape.px, shape.py) }, shape);
      B.push(b); byId.set(b.id, b); makePin(b);
      if (markDone) { visited.add(b.id); save(); }
      saveCustom(); refreshLayers(); renderSidebar(); select(b);
      toast(markDone ? 'Dodany i odhaczony ✓' : 'Dodany do listy', { label: 'Cofnij', run() { removeCustom(b, true); } });
    });
    d.querySelector('.bp-main').onclick = () => add(false);
    d.querySelector('.bp-add-done').onclick = () => add(true);
    popup.setLatLng(ll(shape.px, shape.py)).setContent(d).openOn(map);
  }

  function removeCustom(b, silent) {
    const i = B.indexOf(b); if (i < 0) return;
    const wasVisited = visited.has(b.id);
    B.splice(i, 1); byId.delete(b.id); visited.delete(b.id); pinOf.delete(b.id); shapeOf.delete(b.id);
    save(); saveCustom(); map.closePopup(); refreshLayers(); renderSidebar();
    if (!silent) toast('Usunięty z listy', { label: 'Cofnij', run() {
      B.push(b); byId.set(b.id, b); makePin(b); if (wasVisited) visited.add(b.id);
      save(); saveCustom(); refreshLayers(); renderSidebar(); select(b);
    } });
  }

  // ---------- sidebar ----------
  let sectors = {}, sectorNames = [];
  function groupSectors() {
    sectors = {};
    B.forEach(b => { (sectors[b.sector] = sectors[b.sector] || []).push(b); });
    sectorNames = Object.keys(sectors).sort((a, b) => a[0] === b[0] ? +a.slice(1) - +b.slice(1) : a < b ? -1 : 1);
  }

  function renderSidebar() {
    groupSectors();
    const n = B.filter(b => visited.has(b.id)).length, total = B.length, pct = total ? n / total * 100 : 0;
    $('bcount').textContent = `${n} / ${total}`; $('bcount2').textContent = `${n} / ${total}`;
    $('bpct').textContent = `${pct.toFixed(1).replace('.', ',')}%`;
    $('bbar').style.width = pct + '%';
    $('sectors').innerHTML = sectorNames.map(s => {
      const list = sectors[s], d = list.filter(b => visited.has(b.id)).length, p = d / list.length * 100;
      return `<li><button data-s="${s}" class="${d === list.length ? 'complete' : ''}">
        <span class="s-name">${s}</span><span class="s-bar"><i style="width:${p}%"></i></span>
        <span class="s-num">${d}/${list.length}</span></button></li>`;
    }).join('');
    document.querySelectorAll('.seg button[data-f]').forEach(x => x.classList.toggle('on', x.dataset.f === ui.filter));
    $('tpins').checked = ui.pins; $('tgrid').checked = ui.grid; $('gshow').checked = ui.grid;
    $('bshow').checked = ui.show; $('bshow').closest('.fold').classList.toggle('off', !ui.show);
    $('sidebar').classList.toggle('open', ui.open);
    $('sbtoggle').setAttribute('aria-expanded', ui.open);
  }
  $('sectors').onclick = e => {
    const btn = e.target.closest('button[data-s]'); if (!btn) return;
    const s = btn.dataset.s, c = COLS.indexOf(s[0]), r = +s.slice(1) - 1;
    const x0 = GRID.x0 + c * GRID.w / GRID.n, y0 = GRID.y0 + r * GRID.h / GRID.n;
    map.flyToBounds(L.latLngBounds(ll(x0, y0 + GRID.h / GRID.n), ll(x0 + GRID.w / GRID.n, y0)), { duration: .6 });
    if (innerWidth <= 700) { ui.open = false; saveUi(); renderSidebar(); }
  };
  document.querySelectorAll('.seg button[data-f]').forEach(btn => btn.onclick = () => { ui.filter = btn.dataset.f; saveUi(); refreshLayers(); renderSidebar(); map.closePopup(); });
  $('tpins').onchange = e => { ui.pins = e.target.checked; saveUi(); refreshLayers(); };
  $('tgrid').onchange = $('gshow').onchange = e => { ui.grid = e.target.checked; saveUi(); renderSidebar(); ui.grid ? gridLayer.addTo(map) : map.removeLayer(gridLayer); };
  $('bshow').onchange = e => { ui.show = e.target.checked; saveUi(); refreshLayers(); renderSidebar(); map.closePopup(); };
  $('sbtoggle').onclick = () => { ui.open = !ui.open; saveUi(); renderSidebar(); setTimeout(() => map.invalidateSize(), 260); };
  // phones: the panel covers the map, so close it when a button sends you to the map or you touch the map
  const closeOnPhone = () => { if (innerWidth <= 700 && ui.open) { ui.open = false; saveUi(); renderSidebar(); } };
  $('sidebar').addEventListener('click', e => { if (e.target.closest('button.primary, .c-next, [data-next]')) setTimeout(closeOnPhone, 0); });
  map.on('dragstart', closeOnPhone);
  $('bnext').onclick = () => {
    const c = map.getCenter(), at = { px: c.lng * UNIT, py: -c.lat * UNIT };
    nearest(at);
  };

  // backup
  $('bexport').onclick = () => {
    const blob = new Blob([JSON.stringify({ app: 'gta6-map', kind: 'visited-buildings', version: 2, saved: new Date().toISOString(), visited: [...visited], ...(window.gtaCollect ? window.gtaCollect.get() : {}), custom: B.filter(b => b.custom).map(({ mask, custom, sector, ...b }) => b) })], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `gta6-odwiedzone-${new Date().toLocaleDateString('sv')}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  $('bimport').onchange = async e => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      (data.custom || []).forEach(b => {
        if (!b || !b.id || !b.r || byId.has(b.id)) return;
        b.custom = true; b.sector = sectorOf(b.px, b.py); B.push(b); byId.set(b.id, b); makePin(b);
      });
      saveCustom();
      const ids = (data.visited || []).filter(id => byId.has(id));
      const before = visited.size; ids.forEach(id => visited.add(id));
      const sc = window.gtaCollect ? window.gtaCollect.merge(data) : 0;
      save(); refreshLayers(); renderSidebar();
      toast(`Wczytano: ${visited.size - before} budynków, ${sc} znajdziek`);
    } catch (err) { toast('To nie jest plik z kopią'); }
  };
  $('bclear').onclick = () => {
    if (!visited.size || !confirm(`Wyczyścić wszystkie odwiedzone (${visited.size})?`)) return;
    const before = new Set(visited); visited.clear(); save(); refreshLayers(); renderSidebar();
    toast('Wyczyszczone', { label: 'Cofnij', run() { visited = before; save(); refreshLayers(); renderSidebar(); } });
  };

  // ---------- toast ----------
  const t = $('toast'); let tt;
  function toast(msg, action) {
    t.textContent = msg;
    if (action) {
      const b = document.createElement('button'); b.textContent = action.label;
      b.onclick = () => { t.classList.remove('show'); action.run(); };
      t.appendChild(b);
    }
    t.classList.add('show'); clearTimeout(tt);
    tt = setTimeout(() => t.classList.remove('show'), action ? 4000 : 2000);
  }

  window.gtaToast = toast;
  if (ui.grid) gridLayer.addTo(map);
  refreshLayers(); renderSidebar();
  $('sb-status').textContent = '';
})();
