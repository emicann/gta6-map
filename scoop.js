// SCOOP containers: markers from Open GTA 6 Map (fbritoferreira), CC BY 4.0,
// https://github.com/fbritoferreira/gta6 (only that category; Polish texts from its l10n-pl.json).
// Coordinates are map units (zoom 0 pixels), the same grid as the tiles here.
(async () => {
  const KEY = 'gta6-scoop-found-v1', UI = 'gta6-scoop-ui-v1';
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (m, a) => window.gtaToast && window.gtaToast(m, a);
  const ll = (x, y) => L.latLng(-y, x);

  let data;
  try { data = await (await fetch('scoop.json')).json(); }
  catch (e) { $('scount').textContent = 'Nie udało się wczytać'; return; }
  const S = data.items.map(a => ({ id: a[0], x: a[1], y: a[2], name: a[3], desc: a[4], shot: a[5] }));
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
  let found = new Set(load(KEY, []).filter(id => S.some(s => s.id === id)));
  const ui = Object.assign({ show: true, hideFound: false }, load(UI, {}));
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify([...found])); } catch (e) { toast('Nie udało się zapisać'); } };
  const saveUi = () => { try { localStorage.setItem(UI, JSON.stringify(ui)); } catch (e) {} };
  window.gtaScoop = { get: () => [...found], merge(ids) { const n = found.size; (ids || []).forEach(id => S.some(s => s.id === id) && found.add(id)); save(); refresh(); return found.size - n; } };

  const layer = L.layerGroup();
  const icon = done => { const z = map.getZoom(), n = z < 2 ? 10 : z < 4 ? 14 : 20; return L.divIcon({ className: 'scoop-pin' + (done ? ' done' : '') + (n < 20 ? ' small' : ''), html: done && n >= 14 ? '✓' : '', iconSize: [n, n] }); };
  const markerOf = new Map();
  S.forEach(s => {
    const m = L.marker(ll(s.x, s.y), { icon: icon(false), keyboard: false, title: s.name, bubblingMouseEvents: false });
    m.on('click', () => select(s));
    markerOf.set(s.id, m);
  });

  function refresh() {
    layer.clearLayers();
    if (ui.show) S.forEach(s => {
      const done = found.has(s.id);
      if (done && ui.hideFound) return;
      const m = markerOf.get(s.id); m.setIcon(icon(done)); layer.addLayer(m);
    });
    if (ui.show) layer.addTo(map); else map.removeLayer(layer);
    $('scount').textContent = `${found.size} / ${S.length}`;
    $('sbar').style.width = (100 * found.size / S.length) + '%';
    $('sshow').checked = ui.show; $('shide').checked = ui.hideFound;
  }

  const popup = L.popup({ className: 'bpopup', maxWidth: 280, autoPanPadding: [40, 40] });
  function select(s, fly) {
    const done = found.has(s.id);
    const d = document.createElement('div');
    d.innerHTML = `<div class="bp-title">${esc(s.name)}</div>
      <div class="bp-meta">${done ? 'zebrany' : 'jeszcze nie zebrany'}</div>
      ${s.desc ? `<p class="sp-desc">${esc(s.desc)}</p>` : ''}
      ${s.shot ? `<img class="sp-shot" src="${esc(s.shot)}" alt="" loading="lazy">` : ''}
      <button class="bp-main ${done ? 'is-done' : 'sp-todo'}">${done ? '✓ Zebrany (odznacz)' : 'Zebrany'}</button>
      <button class="bp-next">Najbliższy niezebrany →</button>`;
    d.querySelector('.bp-main').onclick = () => setTimeout(() => toggle(s));
    d.querySelector('.bp-next').onclick = () => setTimeout(() => nearest(s));
    const img = d.querySelector('img'); if (img) img.onload = () => popup.update();
    popup.setLatLng(ll(s.x, s.y)).setContent(d);
    if (fly) map.flyTo(ll(s.x, s.y), Math.max(map.getZoom(), 5), { duration: .6 });
    popup.openOn(map);
  }
  function toggle(s) {
    const was = found.has(s.id);
    was ? found.delete(s.id) : found.add(s.id);
    save(); refresh(); select(s);
    toast(was ? 'Odznaczony' : `Zebrany ✓ (${found.size}/${S.length})`, { label: 'Cofnij', run() { was ? found.add(s.id) : found.delete(s.id); save(); refresh(); map.closePopup(); } });
  }
  function nearest(from) {
    const c = from ? { x: from.x, y: from.y } : (p => ({ x: p.lng, y: -p.lat }))(map.getCenter());
    let best, bd = Infinity;
    S.forEach(s => { if (s === from || found.has(s.id)) return; const d = (s.x - c.x) ** 2 + (s.y - c.y) ** 2; if (d < bd) { bd = d; best = s; } });
    if (best) { if (!ui.show) { ui.show = true; saveUi(); refresh(); } select(best, true); }
    else toast('Wszystkie zebrane! 🎉');
  }

  // A tap that misses the small square still opens the nearest container within ~30 screen px.
  // buildings.js asks this first, so a container near the finger wins over a building.
  window.gtaScoopTap = latlng => {
    if (!ui.show) return false;
    const p = map.latLngToContainerPoint(latlng);
    let best, bd = 30 * 30;
    S.forEach(s => {
      if (ui.hideFound && found.has(s.id)) return;
      const q = map.latLngToContainerPoint(ll(s.x, s.y)), d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2;
      if (d < bd) { bd = d; best = s; }
    });
    if (best) select(best);
    return !!best;
  };

  $('sshow').onchange = e => { ui.show = e.target.checked; saveUi(); refresh(); };
  $('shide').onchange = e => { ui.hideFound = e.target.checked; saveUi(); refresh(); };
  $('snext').onclick = () => nearest();
  map.attributionControl.addAttribution('SCOOP: <a href="https://github.com/fbritoferreira/gta6" target="_blank" rel="noopener">Open GTA 6 Map</a>, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>');
  let lastSize; map.on('zoomend', () => { const z = map.getZoom(), k = z < 2 ? 0 : z < 4 ? 1 : 2; if (k !== lastSize) { lastSize = k; refresh(); } });
  refresh();
})();
