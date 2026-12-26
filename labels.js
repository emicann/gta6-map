// Neighbourhood and county names (gtadb.org sections, CC BY 4.0), drawn over the tiles.
// A neighbourhood shows once it is big enough on screen for its name; counties show zoomed out.
(async () => {
  const KEY = 'gta6-labels-v1';
  let on = true; try { on = JSON.parse(localStorage.getItem(KEY) ?? 'true'); } catch (e) {}
  let data; try { data = await (await fetch('labels.json?v=' + (window.GTA_V || ''))).json(); } catch (e) { return; }
  map.createPane('labels'); const pane = map.getPane('labels'); pane.style.zIndex = 450; pane.style.pointerEvents = 'none';
  const WATER = /ocean|gulf|bay|straits?|sound|lake|river|channel|lagoon|keys? waters/i;
  const ll = (x, y) => L.latLng(-y, x);
  const mk = (name, x, y, cls) => L.marker(ll(x, y), { pane: 'labels', interactive: false, keyboard: false,
    icon: L.divIcon({ className: 'nb-label ' + cls, html: `<span>${name.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</span>`, iconSize: null }) });
  const inside = (x, y, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [x1, y1] = r[i], [x2, y2] = r[j]; if ((y1 > y) !== (y2 > y) && x < (x2 - x1) * (y - y1) / (y2 - y1) + x1) c = !c; } return c; };
  // smallest neighbourhood under a point (water areas only when nothing else matches)
  const byArea = [...data.hoods].sort((a, b) => a[3] - b[3]);
  window.gtaPlaceAt = latlng => { const x = latlng.lng, y = -latlng.lat;
    const h = byArea.find(h => h[5] && inside(x, y, h[5])); return h ? h[0].replace(/</g, '&lt;') : ''; };
  map.fire('moveend');
  const hoods = data.hoods.map(([n, x, y, area, room]) => ({ m: mk(n, x, y, WATER.test(n) ? 'water' : 'hood'), room, len: n.length }));
  const counties = data.counties.map(([n, x, y]) => mk(n, x, y, 'county'));
  const layer = L.layerGroup();
  function refresh() {
    layer.clearLayers();
    if (!on) { map.removeLayer(layer); return; }
    const z = map.getZoom(), s = 2 ** z;
    if (z < 3.2) counties.forEach(m => layer.addLayer(m));
    else hoods.forEach(h => { if (h.room * s * 2 >= Math.max(70, h.len * 8)) layer.addLayer(h.m); });
    if (z < 2.2) hoods.forEach(h => { if (h.m.options.icon.options.className.includes('water') && h.room * s * 2 >= h.len * 8) layer.addLayer(h.m); });
    layer.addTo(map);
  }
  map.on('zoomend', refresh); refresh();
  const box = document.getElementById('lshow');
  if (box) {
    box.checked = on; box.closest('.fold').classList.toggle('off', !on);
    box.onchange = () => { on = box.checked; box.closest('.fold').classList.toggle('off', !on);
      try { localStorage.setItem(KEY, JSON.stringify(on)); } catch (e) {} refresh(); };
  }
  const attr = map.attributionControl; if (attr) attr.addAttribution('Nazwy dzielnic: gtadb.org, CC BY 4.0');
})();
