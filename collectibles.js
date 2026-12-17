// Collectibles layers (SCOOP containers, style magazines).
// Markers from Open GTA 6 Map (fbritoferreira), CC BY 4.0, https://github.com/fbritoferreira/gta6
// (only these categories; Polish texts from its l10n-pl.json).
// Coordinates are map units (zoom 0 pixels), the same grid as the tiles here.
(async () => {
  const CATS = [
    { key: 'scoop', file: 'scoop.json', title: '🧰 Kontenery SCOOP', colour: '#facc15', shape: 'sq',
      store: 'gta6-scoop-found-v1', uiStore: 'gta6-scoop-ui-v1', done: 'Zebrany', notDone: 'jeszcze nie zebrany', doneMeta: 'zebrany',
      nextLabel: 'Najbliższy niezebrany', allDone: 'Wszystkie kontenery zebrane! 🎉' },
    { key: 'styles', file: 'styles.json', title: '💇 Magazyny ze stylami', colour: '#e879f9', shape: 'round', gameTotal: 45,
      store: 'gta6-styles-found-v1', uiStore: 'gta6-styles-ui-v1', done: 'Zeskanowany', notDone: 'jeszcze nie zeskanowany', doneMeta: 'zeskanowany',
      nextLabel: 'Najbliższy niezeskanowany', allDone: 'Wszystkie magazyny zeskanowane! 🎉' },
  ];
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (m, a) => window.gtaToast && window.gtaToast(m, a);
  const ll = (x, y) => L.latLng(-y, x);
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
  const box = $('collect');

  // ---------- one category ----------
  function setup(cat, data) {
    const S = data.items.map(a => ({ id: a[0], x: a[1], y: a[2], name: a[3], desc: a[4], shot: a[5], who: a[6], cat }));
    const ids = new Set(S.map(s => s.id));
    cat.items = S;
    cat.found = new Set(load(cat.store, []).filter(id => ids.has(id)));
    cat.ui = Object.assign({ show: true, hideFound: false }, load(cat.uiStore, {}));
    cat.save = () => { try { localStorage.setItem(cat.store, JSON.stringify([...cat.found])); } catch (e) { toast('Nie udało się zapisać'); } };
    cat.saveUi = () => { try { localStorage.setItem(cat.uiStore, JSON.stringify(cat.ui)); } catch (e) {} };
    cat.merge = list => { const n = cat.found.size; (list || []).forEach(id => ids.has(id) && cat.found.add(id)); cat.save(); cat.refresh(); return cat.found.size - n; };

    const sec = document.createElement('div');
    sec.className = 'controls collect';
    sec.innerHTML = `<div class="sec-head"><span>${cat.title}</span><b class="c-count">…</b></div>
      <div class="bar"><i class="c-bar" style="background:${cat.colour}"></i></div>
      ${cat.gameTotal && cat.gameTotal > S.length ? `<small class="c-note">Na mapie ${S.length} z ${cat.gameTotal} w grze: reszty nie ma jeszcze w otwartych danych.</small>` : ''}
      <div class="checks">
        <label><input type="checkbox" class="c-show"> Pokaż</label>
        <label><input type="checkbox" class="c-hide"> Ukryj ${cat.doneMeta.replace(/y$/, 'e')}</label>
      </div>
      <button class="primary c-next" style="background:${cat.colour}">${cat.nextLabel}</button>`;
    box.appendChild(sec);
    const q = s => sec.querySelector(s);

    const layer = L.layerGroup();
    const icon = done => {
      const z = map.getZoom(), n = z < 2 ? 10 : z < 4 ? 14 : 20;
      return L.divIcon({ className: `c-pin ${cat.shape}${done ? ' done' : ''}${n < 20 ? ' small' : ''}`,
        html: done && n >= 14 ? '✓' : '', iconSize: [n, n] });
    };
    const markerOf = new Map();
    S.forEach(s => {
      const m = L.marker(ll(s.x, s.y), { icon: icon(false), keyboard: false, title: s.name, bubblingMouseEvents: false });
      m.on('click', () => select(s));
      markerOf.set(s.id, m);
    });
    cat.refresh = () => {
      layer.clearLayers();
      if (cat.ui.show) S.forEach(s => {
        const done = cat.found.has(s.id);
        if (done && cat.ui.hideFound) return;
        const m = markerOf.get(s.id); m.setIcon(icon(done)); layer.addLayer(m);
      });
      if (cat.ui.show) layer.addTo(map); else map.removeLayer(layer);
      q('.c-count').textContent = `${cat.found.size} / ${S.length}`;
      q('.c-bar').style.width = (100 * cat.found.size / S.length) + '%';
      q('.c-show').checked = cat.ui.show; q('.c-hide').checked = cat.ui.hideFound;
    };
    q('.c-show').onchange = e => { cat.ui.show = e.target.checked; cat.saveUi(); cat.refresh(); };
    q('.c-hide').onchange = e => { cat.ui.hideFound = e.target.checked; cat.saveUi(); cat.refresh(); };
    q('.c-next').onclick = () => nearest(cat);
    cat.refresh();
  }

  // ---------- popup, shared by all categories ----------
  const popup = L.popup({ className: 'bpopup', maxWidth: 280, autoPanPadding: [40, 40] });
  function select(s, fly) {
    const cat = s.cat, done = cat.found.has(s.id);
    const d = document.createElement('div');
    d.innerHTML = `<div class="bp-title">${esc(s.name)}</div>
      <div class="bp-meta">${s.who ? esc(s.who) + ' · ' : ''}${done ? cat.doneMeta : cat.notDone}</div>
      ${s.desc ? `<p class="sp-desc">${esc(s.desc)}</p>` : ''}
      ${s.shot ? `<img class="sp-shot" src="${esc(s.shot)}" alt="" loading="lazy">` : ''}
      <button class="bp-main ${done ? 'is-done' : ''}" style="${done ? '' : 'background:' + cat.colour}">${done ? '✓ ' + cat.done + ' (odznacz)' : cat.done}</button>
      <button class="bp-next">${cat.nextLabel} →</button>`;
    d.querySelector('.bp-main').onclick = () => setTimeout(() => toggle(s));
    d.querySelector('.bp-next').onclick = () => setTimeout(() => nearest(cat, s));
    const img = d.querySelector('img'); if (img) img.onload = () => popup.update();
    popup.setLatLng(ll(s.x, s.y)).setContent(d);
    if (fly) map.flyTo(ll(s.x, s.y), Math.max(map.getZoom(), 5), { duration: .6 });
    popup.openOn(map);
  }
  function toggle(s) {
    const cat = s.cat, was = cat.found.has(s.id);
    was ? cat.found.delete(s.id) : cat.found.add(s.id);
    cat.save(); cat.refresh(); select(s);
    toast(was ? 'Odznaczony' : `${cat.done} ✓ (${cat.found.size}/${cat.items.length})`,
      { label: 'Cofnij', run() { was ? cat.found.add(s.id) : cat.found.delete(s.id); cat.save(); cat.refresh(); map.closePopup(); } });
  }
  function nearest(cat, from) {
    const c = from ? { x: from.x, y: from.y } : (p => ({ x: p.lng, y: -p.lat }))(map.getCenter());
    let best, bd = Infinity;
    cat.items.forEach(s => { if (s === from || cat.found.has(s.id)) return; const d = (s.x - c.x) ** 2 + (s.y - c.y) ** 2; if (d < bd) { bd = d; best = s; } });
    if (best) { if (!cat.ui.show) { cat.ui.show = true; cat.saveUi(); cat.refresh(); } select(best, true); }
    else toast(cat.allDone);
  }

  // A tap that misses the small marker still opens the nearest visible one within ~30 screen px.
  // buildings.js asks this first, so a collectible near the finger wins over a building.
  window.gtaCollectTap = latlng => {
    const p = map.latLngToContainerPoint(latlng);
    let best, bd = 30 * 30;
    CATS.forEach(cat => {
      if (!cat.items || !cat.ui.show) return;
      cat.items.forEach(s => {
        if (cat.ui.hideFound && cat.found.has(s.id)) return;
        const q = map.latLngToContainerPoint(ll(s.x, s.y)), d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2;
        if (d < bd) { bd = d; best = s; }
      });
    });
    if (best) select(best);
    return !!best;
  };
  // backup file support (buildings.js writes and reads the file)
  window.gtaCollect = {
    get: () => Object.fromEntries(CATS.filter(c => c.items).map(c => [c.key, [...c.found]])),
    merge: obj => CATS.reduce((n, c) => n + (c.items && obj && obj[c.key] ? c.merge(obj[c.key]) : 0), 0),
  };

  for (const cat of CATS) {
    try { setup(cat, await (await fetch(cat.file)).json()); }
    catch (e) { const p = document.createElement('div'); p.className = 'controls'; p.textContent = cat.title + ': nie udało się wczytać'; box.appendChild(p); }
  }
  map.attributionControl.addAttribution('Znajdźki: <a href="https://github.com/fbritoferreira/gta6" target="_blank" rel="noopener">Open GTA 6 Map</a>, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>');
  let lastSize; map.on('zoomend', () => { const z = map.getZoom(), k = z < 2 ? 0 : z < 4 ? 1 : 2; if (k !== lastSize) { lastSize = k; CATS.forEach(c => c.items && c.refresh()); } });
})();
