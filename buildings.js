// Dark-blue buildings tracker, in the style of an interactive collectibles map.
// buildings.json is made by tools/detect_buildings.py from the zoom 6 tiles:
// [id, pinX, pinY, boxX, boxY, boxW, boxH, area, runLengthMask] in zoom-6 pixels.
// Visited ids are kept in this browser (localStorage); "Zapisz kopię" / "Wczytaj kopię" move them.
(async function () {
  const UNIT = 64;                                   // map units -> zoom-6 pixels
  const KEY = 'gta6-buildings-visited-v1';
  const OLD_KEY = 'gta6-visited-v1';                 // shapes from the first tap-to-mark version
  const UI_KEY = 'gta6-ui-v1';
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
  try { raw = await (await fetch('buildings.json')).json(); }
  catch (e) { $('sb-status').textContent = 'Nie udało się wczytać listy budynków.'; return; }
  const B = raw.buildings.map(a => ({ id: a[0], px: a[1], py: a[2], x: a[3], y: a[4], w: a[5], h: a[6], area: a[7], r: a[8] }));
  const byId = new Map(B.map(b => [b.id, b]));
  const sectorOf = (x, y) => {
    const c = Math.min(GRID.n - 1, Math.max(0, Math.floor((x - GRID.x0) / (GRID.w / GRID.n))));
    const r = Math.min(GRID.n - 1, Math.max(0, Math.floor((y - GRID.y0) / (GRID.h / GRID.n))));
    return COLS[c] + (r + 1);
  };
  B.forEach(b => { b.sector = sectorOf(b.px, b.py); });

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
  let ui = { filter: 'all', pins: true, grid: true, open: innerWidth > 700 };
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
  B.forEach(b => {
    const p = L.circleMarker(ll(b.px, b.py), pinStyle(b));
    p.on('click', e => { L.DomEvent.stop(e); select(b); });
    pinOf.set(b.id, p);
  });

  function shown(b) {
    const v = visited.has(b.id);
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
    d.innerHTML = `<div class="bp-title">Budynek #${b.id}</div>
      <div class="bp-meta">Sektor ${esc(b.sector)} · ${v ? 'odwiedzony' : 'jeszcze nie odwiedzony'}</div>
      <button class="bp-main ${v ? 'is-done' : ''}">${v ? '✓ Byłam tu (odznacz)' : 'Byłam tu'}</button>
      <button class="bp-next">Najbliższy nieodwiedzony →</button>`;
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
    toast(was ? `Odznaczony #${b.id}` : `Byłam tu ✓ (#${b.id})`,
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
  map.on('click', e => {
    const x = Math.floor(e.latlng.lng * UNIT), y = Math.floor(-e.latlng.lat * UNIT);
    let hit = B.find(b => inside(b, x, y));
    if (!hit) {                                      // forgiving: nearest pin within ~24 screen px
      const tol = 24 * UNIT / 2 ** map.getZoom();
      let bd = tol * tol;
      B.forEach(b => { const d = (b.px - x) ** 2 + (b.py - y) ** 2; if (d < bd) { bd = d; hit = b; } });
    }
    if (hit && shown(hit)) select(hit);
  });

  // ---------- sidebar ----------
  const sectors = {};
  B.forEach(b => { (sectors[b.sector] = sectors[b.sector] || []).push(b); });
  const sectorNames = Object.keys(sectors).sort((a, b) => a[0] === b[0] ? +a.slice(1) - +b.slice(1) : a < b ? -1 : 1);

  function renderSidebar() {
    const n = visited.size, total = B.length, pct = total ? n / total * 100 : 0;
    $('bcount').textContent = `${n} / ${total}`;
    $('bpct').textContent = `${pct.toFixed(1).replace('.', ',')}%`;
    $('bbar').style.width = pct + '%';
    $('sectors').innerHTML = sectorNames.map(s => {
      const list = sectors[s], d = list.filter(b => visited.has(b.id)).length, p = d / list.length * 100;
      return `<li><button data-s="${s}" class="${d === list.length ? 'complete' : ''}">
        <span class="s-name">${s}</span><span class="s-bar"><i style="width:${p}%"></i></span>
        <span class="s-num">${d}/${list.length}</span></button></li>`;
    }).join('');
    document.querySelectorAll('.seg button').forEach(x => x.classList.toggle('on', x.dataset.f === ui.filter));
    $('tpins').checked = ui.pins; $('tgrid').checked = ui.grid;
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
  document.querySelectorAll('.seg button').forEach(btn => btn.onclick = () => { ui.filter = btn.dataset.f; saveUi(); refreshLayers(); renderSidebar(); map.closePopup(); });
  $('tpins').onchange = e => { ui.pins = e.target.checked; saveUi(); refreshLayers(); };
  $('tgrid').onchange = e => { ui.grid = e.target.checked; saveUi(); ui.grid ? gridLayer.addTo(map) : map.removeLayer(gridLayer); };
  $('sbtoggle').onclick = () => { ui.open = !ui.open; saveUi(); renderSidebar(); setTimeout(() => map.invalidateSize(), 260); };
  $('bnext').onclick = () => {
    const c = map.getCenter(), at = { px: c.lng * UNIT, py: -c.lat * UNIT };
    nearest(at);
  };

  // backup
  $('bexport').onclick = () => {
    const blob = new Blob([JSON.stringify({ app: 'gta6-map', kind: 'visited-buildings', version: 1, saved: new Date().toISOString(), visited: [...visited] })], { type: 'application/json' });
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
      const ids = (data.visited || []).filter(id => byId.has(id));
      const before = visited.size; ids.forEach(id => visited.add(id));
      save(); refreshLayers(); renderSidebar();
      toast(`Wczytano: ${visited.size - before} nowych`);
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

  if (ui.grid) gridLayer.addTo(map);
  refreshLayers(); renderSidebar();
  $('sb-status').textContent = '';
})();
