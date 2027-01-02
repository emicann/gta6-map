// Collectibles layers (SCOOP containers, style magazines) and approximate areas (easter eggs, encounters).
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
    { key: 'net', file: 'net.json', title: '📱 Znajdźki z neta', colour: '#2dd4bf', shape: 'round net',
      store: 'gta6-net-found-v1', uiStore: 'gta6-net-ui-v1', done: 'Sprawdzone', notDone: 'jeszcze nie sprawdzone', doneMeta: 'sprawdzone',
      nextLabel: 'Najbliższe niesprawdzone', allDone: 'Wszystkie znajdźki z neta sprawdzone! 🎉' },
    { key: 'quests', file: 'quests.json', title: '📜 Questy poboczne', colour: '#f5f5f4', shape: 'round quest', list: true,
      store: 'gta6-quests-found-v1', uiStore: 'gta6-quests-ui-v1', done: 'Zrobione', notDone: 'jeszcze nie zrobione', doneMeta: 'zrobione',
      nextLabel: 'Najbliższy niezrobiony', allDone: 'Wszystkie questy poboczne zrobione! 🎉' },
    // area: the file holds only a blurred centre; the real spot is somewhere inside the circle
    { key: 'eggs', file: 'eggs.json', title: '🥚 Easter eggi', label: '🥚 Easter egg', colour: '#38bdf8', area: true,
      store: 'gta6-eggs-found-v1', uiStore: 'gta6-eggs-ui-v1', done: 'Znalezione', notDone: 'jeszcze nie znalezione', doneMeta: 'znalezione',
      nextLabel: 'Najbliższy nieznaleziony', allDone: 'Wszystkie easter eggi znalezione! 🎉' },
    { key: 'events', file: 'events.json', title: '🧍 Dziwni ludzie i spotkania', label: '🧍 Spotkanie', colour: '#fb7185', area: true,
      store: 'gta6-events-found-v1', uiStore: 'gta6-events-ui-v1', done: 'Spotkane', notDone: 'jeszcze nie spotkane', doneMeta: 'spotkane',
      nextLabel: 'Najbliższe niespotkane', allDone: 'Wszystkie spotkania zaliczone! 🎉' },
  ];
  map.createPane('areas').style.zIndex = 350;          // under the building pins and markers
  const areaRenderer = L.canvas({ pane: 'areas', padding: 0.5 });
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (m, a) => window.gtaToast && window.gtaToast(m, a);
  const ll = (x, y) => L.latLng(-y, x);
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
  const box = $('collect');

  // ---------- one category ----------
  function setup(cat, data) {
    cat.radius = data.radius || 5;
    const S = data.items.map(a => cat.area
      ? { id: a[0], x: a[1], y: a[2], name: a[3], desc: a[4], district: a[5], where: a[6], party: a[7], ex: a[8], ey: a[9], when: a[10] || '', group: a[11] || '', ref: a[12] || '', cue: a[13] || '', unc: a[14] || '', cat }
      : { id: a[0], x: a[1], y: a[2], name: a[3], desc: a[4], shot: a[5], who: a[6], approx: a[7], after: a[8] || '', cat });
    const ids = new Set(S.map(s => s.id));
    // places dropped from the data (wrong or duplicate): their ticks move to the place that stays
    const redirect = data.redirect || {};
    if (Object.keys(redirect).length) [cat.store, cat.store.replace('-found-', '-miss-'), cat.store.replace('-found-', '-tried-')].forEach(k => {
      const raw = load(k, null); if (!Array.isArray(raw) || !raw.some(id => redirect[id])) return;
      try { localStorage.setItem(k, JSON.stringify([...new Set(raw.map(id => redirect[id] || id))])); } catch (e) {}
    });
    cat.items = S;
    cat.found = new Set(load(cat.store, []).filter(id => ids.has(id)));
    cat.ui = Object.assign({ show: true, hideFound: false }, load(cat.uiStore, {}));
    cat.save = () => { try { localStorage.setItem(cat.store, JSON.stringify([...cat.found])); } catch (e) { toast('Nie udało się zapisać'); } };
    // "Nie ma tu tego": places checked and found empty (areas only)
    cat.missStore = cat.store.replace('-found-', '-miss-');
    cat.miss = new Set(cat.area ? load(cat.missStore, []).filter(id => ids.has(id)) : []);
    cat.saveMiss = () => { try { localStorage.setItem(cat.missStore, JSON.stringify([...cat.miss])); } catch (e) { toast('Nie udało się zapisać'); } };
    // "not met": went there, nothing happened this time; the place stays in play (other time, other character)
    cat.triedStore = cat.store.replace('-found-', '-tried-');
    cat.tried = new Set(cat.area ? load(cat.triedStore, []).filter(id => ids.has(id)) : []);
    cat.saveTried = () => { try { localStorage.setItem(cat.triedStore, JSON.stringify([...cat.tried])); } catch (e) { toast('Nie udało się zapisać'); } };
    cat.gone = id => cat.found.has(id) || cat.miss.has(id);
    // a later step of a quest line stays secret until the step before it is done
    cat.locked = s => !!(s.after && !cat.found.has(s.after) && !cat.found.has(s.id));
    cat.saveUi = () => { try { localStorage.setItem(cat.uiStore, JSON.stringify(cat.ui)); } catch (e) {} };
    // one thing seen in many places (same group): meeting it once ticks every place
    const byGroup = new Map(); S.forEach(s => { if (s.group) (byGroup.get(s.group) || byGroup.set(s.group, []).get(s.group)).push(s); });
    cat.mates = s => (s.group && byGroup.get(s.group)) || [s];
    const thing = s => s.group || s.id;
    cat.things = () => new Set(S.map(thing)).size;
    cat.thingsDone = () => new Set(S.filter(s => cat.found.has(s.id)).map(thing)).size;
    cat.expand = () => {
      let ch = false, chm = false;
      S.forEach(s => { if (s.group && cat.found.has(s.id)) cat.mates(s).forEach(o => {
        if (!cat.found.has(o.id)) { cat.found.add(o.id); ch = true; }
        if (cat.miss.delete(o.id)) chm = true; }); });
      if (ch) cat.save(); if (chm) cat.saveMiss();
    };
    cat.merge = list => { const n = cat.found.size; (list || []).forEach(id => ids.has(id) && cat.found.add(id)); cat.save(); cat.refresh(); return cat.found.size - n; };

    const sec = document.createElement('section');
    sec.className = 'fold collect';
    sec.dataset.fold = cat.key;
    sec.innerHTML = `<div class="fold-head">
        <input type="checkbox" class="fold-show c-show" aria-label="Pokaż na mapie: ${cat.title}" style="accent-color:${cat.colour}">
        <button class="fold-btn" aria-expanded="false"><span>${cat.title}</span><b class="c-count">…</b><i class="chev">▾</i></button>
      </div>
      <div class="fold-body"><div class="controls">
      <div class="bar"><i class="c-bar" style="background:${cat.colour}"></i></div>
      ${cat.gameTotal && cat.gameTotal > S.length ? `<small class="c-note">Na mapie ${S.length} z ${cat.gameTotal} w grze: reszty nie ma jeszcze w otwartych danych.</small>` : ''}
      <div class="checks">
        <label><input type="checkbox" class="c-hide"> Ukryj ${cat.doneMeta.replace(/y$/, 'e')}${cat.area ? ' i puste' : ''}</label>${cat.area ? '<p class="hint c-miss"></p>' : ''}
      </div>
      <button class="primary c-next" style="background:${cat.colour}">${cat.nextLabel}</button>${cat.list ? '<div class="c-list"></div>' : ''}</div></div>`;
    box.appendChild(sec);
    if (window.gtaFold) window.gtaFold(sec);
    const q = s => sec.querySelector(s);

    const layer = L.layerGroup();
    const icon = done => {
      const z = map.getZoom(), n = z < 2 ? 10 : z < 4 ? 14 : 20;
      return L.divIcon({ className: `c-pin ${cat.shape}${done ? ' done' : ''}${n < 20 ? ' small' : ''}`,
        html: done && n >= 14 ? '✓' : '', iconSize: [n, n] });
    };
    const markerOf = new Map();
    // areas: a small dot per item; the circle is drawn only for the selected one
    const dotR = () => map.getZoom() < 5 ? 4 : 6;
    const dotStyle = (done, miss, tried) => miss
      ? { color: '#0f172a', weight: 1.5, fillColor: '#64748b', fillOpacity: 0.55 }
      : tried && !done
      ? { color: '#fff', weight: 2, dashArray: '3 2', fillColor: cat.colour, fillOpacity: 0.45 }
      : done
      ? { color: '#fff', weight: 1.5, fillColor: '#16a34a', fillOpacity: 0.9 }
      : { color: '#0f172a', weight: 1.5, fillColor: cat.colour, fillOpacity: 0.95 };
    cat.areaStyle = done => done
      ? { color: '#16a34a', weight: 2, dashArray: '4 4', fillColor: '#16a34a', fillOpacity: 0.08 }
      : { color: cat.colour, weight: 2, dashArray: null, fillColor: cat.colour, fillOpacity: 0.16 };
    // zoomed out, nearby dots merge into a bubble with a count
    const CLUSTER_BELOW = 4.5, CELL = 72;
    const clusters = L.layerGroup();
    const areaStyle = done => done
      ? { color: '#16a34a', weight: 1.5, dashArray: '4 4', fillColor: '#16a34a', fillOpacity: 0.08 }
      : { color: cat.colour, weight: 1.5, dashArray: null, fillColor: cat.colour, fillOpacity: 0.14 };
    S.forEach(s => {
      const m = cat.area
        ? L.circleMarker(ll(s.x, s.y), Object.assign({ radius: dotR(), renderer: areaRenderer, interactive: false }, dotStyle(false)))
        : L.marker(ll(s.x, s.y), { icon: icon(false), keyboard: false, title: s.name, bubblingMouseEvents: false });
      if (!cat.area) m.on('click', () => select(s));
      if (s.approx) s.ring = L.circle(ll(s.x, s.y), { radius: s.approx, renderer: areaRenderer, interactive: false,
        color: cat.colour, weight: 1.5, dashArray: '4 4', fillColor: cat.colour, fillOpacity: 0.1 });
      markerOf.set(s.id, m);
    });
    cat.visible = s => cat.ui.show && !cat.locked(s) && !(cat.ui.hideFound && cat.gone(s.id));
    cat.clustered = () => cat.area && map.getZoom() < CLUSTER_BELOW;
    function buildClusters() {
      clusters.clearLayers();
      const cells = new Map();
      S.forEach(s => {
        if (!cat.visible(s)) return;
        const p = map.project(ll(s.x, s.y)), k = Math.floor(p.x / CELL) + ',' + Math.floor(p.y / CELL);
        (cells.get(k) || cells.set(k, []).get(k)).push(s);
      });
      cells.forEach(list => {
        const n = list.length, x = list.reduce((a, s) => a + s.x, 0) / n, y = list.reduce((a, s) => a + s.y, 0) / n;
        const left = list.filter(s => !cat.gone(s.id)).length, size = n === 1 ? 12 : n < 10 ? 24 : n < 50 ? 30 : 36;
        const m = L.marker(ll(x, y), { keyboard: false, bubblingMouseEvents: false,
          icon: L.divIcon({ className: 'c-cluster' + (left ? '' : ' done'), html: `<b style="background:${left ? cat.colour : '#16a34a'}">${n > 1 ? n : ''}</b>`, iconSize: [size, size] }) });
        m.on('click', () => {
          if (n === 1) return select(list[0], true);
          map.flyToBounds(L.latLngBounds(list.map(s => ll(s.x, s.y))).pad(0.3), { duration: .6, maxZoom: CLUSTER_BELOW + 0.6 });
        });
        clusters.addLayer(m);
      });
    }
    cat.refresh = () => {
      layer.clearLayers(); clusters.clearLayers();
      if (cat.ui.show && cat.clustered()) buildClusters();
      else if (cat.ui.show) S.forEach(s => {
        const done = cat.found.has(s.id);
        if (!cat.visible(s)) return;
        const m = markerOf.get(s.id);
        if (cat.area) { m.setStyle(Object.assign({ dashArray: null }, dotStyle(done, cat.miss.has(s.id), cat.tried.has(s.id)))); m.setRadius(dotR()); } else m.setIcon(icon(done));
        layer.addLayer(m);
        if (s.ring) layer.addLayer(s.ring);
      });
      if (cat.ui.show) { layer.addTo(map); clusters.addTo(map); } else { map.removeLayer(layer); map.removeLayer(clusters); }
      if (cat.ui.show) layer.addTo(map); else map.removeLayer(layer);
      q('.c-count').textContent = cat.area ? `${cat.thingsDone()} / ${cat.things()}` : `${cat.found.size} / ${S.length}`;
      if (q('.c-miss')) { const nt = [...cat.tried].filter(id => !cat.found.has(id)).length;
        q('.c-miss').textContent = [cat.miss.size ? `🚫 ${cat.miss.size} sprawdzonych miejsc bez niczego (szare kropki)` : '',
          nt ? `🤷 ${nt} jeszcze nie spotkanych (kropki z przerywaną obwódką)` : ''].filter(Boolean).join(' · '); }
      q('.c-bar').style.width = (cat.area ? 100 * cat.thingsDone() / cat.things() : 100 * cat.found.size / S.length) + '%';
      q('.c-show').checked = cat.ui.show; sec.classList.toggle('off', !cat.ui.show); q('.c-hide').checked = cat.ui.hideFound;
      if (cat.list) renderList();
    };
    // a list by chapter: tap a name to see it on the map, 🧭 for a route through what is left in that chapter
    function renderList() {
      const groups = new Map();
      S.forEach(s => { const ch = (s.who || '').split(' · ')[0] || 'inne'; (groups.get(ch) || groups.set(ch, []).get(ch)).push(s); });
      q('.c-list').innerHTML = [...groups].map(([ch, list], gi) => {
        const secret = list.filter(s => cat.locked(s)).length;
        list = list.filter(s => !cat.locked(s));
        const left = list.filter(s => !cat.found.has(s.id)).length;
        if (!list.length) return `<div class="cl-head"><b>${esc(ch[0].toUpperCase() + ch.slice(1))}</b></div><small class="cl-secret">🔒 ukryte kroki: ${secret}</small>`;
        return `<div class="cl-head"><b>${esc(ch[0].toUpperCase() + ch.slice(1))}</b><small>${list.length - left} / ${list.length}</small>`
          + (left ? `<button class="cl-route" data-g="${gi}">🧭 Trasa (${left})</button>` : '<small>✓ wszystko</small>') + '</div>'
          + list.map(s => `<button class="cl-item${cat.found.has(s.id) ? ' done' : ''}" data-id="${esc(s.id)}"><i>${cat.found.has(s.id) ? '✓' : '○'}</i>${esc(s.name)}</button>`).join('')
        + (secret ? `<small class="cl-secret">🔒 ukryte dalsze kroki: ${secret} (pokażą się po zrobieniu poprzednich)</small>` : '');
      }).join('');
      const gl = [...groups.values()].map(l => l.filter(s => !cat.locked(s)));
      q('.c-list').querySelectorAll('.cl-item').forEach(b => b.onclick = () => {
        const s = S.find(s => s.id === b.dataset.id);
        if (!cat.ui.show) { cat.ui.show = true; cat.saveUi(); cat.refresh(); }
        const sb = document.getElementById('sidebar'), tg = document.getElementById('sbtoggle');
        if (innerWidth < 900 && sb && tg && sb.classList.contains('open')) tg.click();
        setTimeout(() => select(s, true), 280);
      });
      q('.c-list').querySelectorAll('.cl-route').forEach(b => b.onclick = () => {
        const list = gl[+b.dataset.g].filter(s => !cat.found.has(s.id));
        if (!window.gtaRouteThrough) return;
        if (!cat.ui.show) { cat.ui.show = true; cat.saveUi(); cat.refresh(); }
        window.gtaRouteThrough(list.map(s => ({ key: cat.key, id: s.id })), 'questy: ' + b.closest('.cl-head').querySelector('b').textContent.toLowerCase());
      });
    }
    q('.c-show').onchange = e => { cat.ui.show = e.target.checked; cat.saveUi(); cat.refresh(); };
    q('.c-hide').onchange = e => { cat.ui.hideFound = e.target.checked; cat.saveUi(); cat.refresh(); };
    q('.c-next').onclick = () => nearest(cat);
    if (cat.area) {
      let was = cat.clustered(), wasR = dotR();
      map.on('zoomend', () => { const c = cat.clustered(); if (c || c !== was || dotR() !== wasR) cat.refresh(); was = c; wasR = dotR(); });
    }
    cat.refresh();
  }

  // ---------- popup, shared by all categories ----------
  const popup = L.popup({ className: 'bpopup', maxWidth: 280, autoPanPadding: [40, 40] });
  function select(s, fly, others) {
    const cat = s.cat, done = cat.found.has(s.id);
    const d = document.createElement('div');
    if (cat.area) return selectArea(s, fly, others || [], d, done);
    d.innerHTML = `<div class="bp-title">${esc(s.name)}</div>
      <div class="bp-meta">${s.who ? esc(s.who) + ' · ' : ''}${done ? cat.doneMeta : cat.notDone}</div>
      ${s.approx ? '<div class="sp-party">📍 lokalizacja przybliżona: szukaj w zaznaczonym kółku</div>' : ''}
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
  // Areas don't give the answer away: the name only shows once found or after the second hint.
  const shownName = s => s.cat.found.has(s.id) ? s.name : s.cat.label;
  const PARTY = { D: '👥 w dwójkę', SJ: '👤 pojedynczo (Jason)', SL: '👤 pojedynczo (Lucia)', J: '👤 Jason (sam albo z Lucią)',
    L: '👤 Lucia (sama albo z Jasonem)', S: '👤 pojedynczo (dowolna postać)' };
  const partyLine = s => `<div class="sp-party">${PARTY[s.party] || '👥/👤 nie wiadomo, czy w dwójkę, czy pojedynczo'}</div>`
    + (s.when ? `<div class="sp-party">${esc(s.when)}</div>` : '')
    + (s.unc ? `<div class="sp-party">⚠️ Niepewne: nie ma tego w otwartych danych, miejsce ustalone z opisu (${esc(s.unc)})</div>` : '')
    + (s.cue === 'S' ? '<div class="sp-party">🔊 Najpierw to usłyszysz (w grze ikona dźwięku)</div>'
      : s.cue === 'L' ? '<div class="sp-party">👀 Nic nie słychać: trzeba wypatrzyć i się przyjrzeć</div>' : '');
  // exact spots: the selected item (red) and, after hint 3, its other known places (orange)
  const exactLayer = L.layerGroup().addTo(map);
  const dot = (x, y, cls) => L.marker(ll(x, y), { interactive: false, keyboard: false, zIndexOffset: 1000,
    icon: L.divIcon({ className: 'exact-pin ' + cls, html: '<i></i>', iconSize: cls ? [18, 18] : [26, 26] }) });
  map.on('popupclose', () => exactLayer.clearLayers());
  // ---- focus mode: all places of one thing, big and numbered, everything else dimmed ----
  map.createPane('focus').style.zIndex = 660;
  const focusLayer = L.layerGroup();
  let focusOf = null;
  const bar = document.createElement('div'); bar.className = 'focus-bar'; bar.hidden = true;
  document.body.appendChild(bar);
  function endFocus() {
    focusOf = null; focusLayer.clearLayers(); map.removeLayer(focusLayer);
    map.getContainer().classList.remove('focus'); bar.hidden = true;
  }
  function startFocus(s, sib) {
    map.closePopup();
    focusOf = s; focusLayer.clearLayers();
    const every = [s, ...sib], all = every.filter(o => !o.cat.miss.has(o.id)), out = every.length - all.length;
    if (!all.length) { endFocus(); return toast('Wszystkie miejsca oznaczone „nie ma tu tego”'); }
    all.forEach((o, i) => {
      const m = L.marker(ll(o.ex, o.ey), { pane: 'focus', keyboard: false, bubblingMouseEvents: false,
        icon: L.divIcon({ className: 'focus-pin' + (i ? '' : ' here') + (o.cat.found.has(o.id) ? ' done' : o.cat.miss.has(o.id) ? ' miss' : ''),
          html: `<b>${i + 1}</b>`, iconSize: [40, 40] }) });
      m.on('click', () => { if (map.getZoom() >= 6) { const t = o; endFocus(); select(t, false); } else map.flyTo(ll(o.ex, o.ey), Math.max(map.getZoom(), 6.5), { duration: .6 }); });
      focusLayer.addLayer(m);
    });
    focusLayer.addTo(map);
    map.getContainer().classList.add('focus');
    bar.innerHTML = `<span>🔎 ${out ? `Zostało <b>${all.length}</b> ${all.length === 1 ? 'miejsce' : 'miejsc'} do sprawdzenia (${out} odrzuconych).` : `To samo w <b>${all.length}</b> miejscach.`} Dotknij numeru, żeby przybliżyć.</span>
      <button class="fb-all">Wszystkie</button>${window.gtaRouteThrough && all.length > 1 ? '<button class="fb-route">🧭 Trasa</button>' : ''}<button class="fb-desc">Opis</button><button class="fb-x" aria-label="Zakończ">✕</button>`;
    bar.hidden = false;
    // keep the numbers clear of the bar on top and the toast at the bottom
    const fit = () => map.flyToBounds(L.latLngBounds(all.map(o => ll(o.ex, o.ey))), { duration: .6, maxZoom: 5,
      paddingTopLeft: [40, (bar.offsetHeight || 80) + 40], paddingBottomRight: [40, 110] });
    bar.querySelector('.fb-all').onclick = fit;
    const fr = bar.querySelector('.fb-route');
    if (fr) fr.onclick = () => { const list = all.map(o => ({ key: o.cat.key, id: o.id })); endFocus(); window.gtaRouteThrough(list, 'wybrane miejsca'); };
    bar.querySelector('.fb-desc').onclick = () => { const t = focusOf; endFocus(); if (t) select(t, false); };
    bar.querySelector('.fb-x').onclick = endFocus;
    fit();
  }
  window.gtaFocusActive = () => !!focusOf;
  const siblings = s => s.group ? s.cat.items.filter(o => o !== s && o.group === s.group) : [];
  const selCircle = L.circle([0, 0], { radius: 1, renderer: areaRenderer, interactive: false });
  map.on('popupclose', () => map.removeLayer(selCircle));
  function selectArea(s, fly, others, d, done) {
    const miss = s.cat.miss.has(s.id), tried = !done && !miss && s.cat.tried.has(s.id);
    const cat = s.cat, sib = siblings(s), sibLeft = sib.filter(o => !cat.miss.has(o.id));
    selCircle.setLatLng(ll(s.x, s.y)).setRadius(cat.radius).setStyle(cat.areaStyle(done)).addTo(map);
    d.innerHTML = `<div class="bp-title">${esc(done ? s.name : cat.label)}</div>
      <div class="bp-meta">${esc(s.district || '')} · ${done ? cat.doneMeta : miss ? '🚫 sprawdzone, nic tu nie było' : tried ? '🤷 byłaś tu, jeszcze nie spotkane' : cat.notDone}</div>
      ${tried ? '<div class="sp-party">Spróbuj o innej porze dnia, inną postacią albo w dwójkę / pojedynczo.</div>' : ''}
      ${partyLine(s)}
      ${done && s.desc ? `<p class="sp-desc">${esc(s.desc)}</p>` : ''}
      ${done && s.ref ? `<p class="sp-desc sp-ref">🎬 <b>Nawiązanie:</b> ${esc(s.ref)}</p>` : ''}
      <button class="sp-hint sp-h1"${done ? ' hidden' : ''}>Podpowiedź 1: obszar</button>
      <p class="sp-desc sp-where" hidden>Gdzieś w tym kółku. ${esc(s.where || '')}</p>
      <button class="sp-hint sp-h2"${done ? '' : ' hidden'}>${done ? '📍 Dokładne miejsce' : 'Podpowiedź 2: dokładne miejsce'}</button>
      <p class="sp-desc sp-exact" hidden>📍 Czerwona kropka na mapie.</p>
      <button class="sp-hint sp-h3" hidden>Podpowiedź 3: inne miejsca</button>
      <p class="sp-desc sp-sib" hidden>${sibLeft.length ? `To samo widziano też w ${sibLeft.length} ${sibLeft.length === 1 ? 'innym miejscu' : 'innych miejscach'}${sib.length > sibLeft.length ? ` (bez ${sib.length - sibLeft.length} odrzuconych)` : ''}: pokazuję je na mapie jako duże numery. Gdy spotkasz to w jednym, odhaczą się wszystkie.` : sib.length ? 'Pozostałe miejsca oznaczyłaś już jako „nie ma tu tego”.' : 'Nie ma go w innych miejscach (według danych).'}</p>
      ${done ? '' : `<button class="sp-hint sp-h4" hidden>Podpowiedź 4: co to jest</button>
      <div class="sp-what" hidden><b>${esc(s.name)}</b>${s.desc ? `<p class="sp-desc">${esc(s.desc)}</p>` : ''}${s.ref ? `<p class="sp-desc sp-ref">🎬 <b>Nawiązanie:</b> ${esc(s.ref)}</p>` : ''}</div>`}
      <button class="bp-main ${done ? 'is-done' : ''}" style="${done ? '' : 'background:' + cat.colour}">${done ? '✓ ' + cat.done + ' (odznacz)' : cat.done}</button>
      ${done || miss ? '' : `<button class="sp-miss sp-tried${tried ? ' on' : ''}">${tried ? '↩ Cofnij „nie spotkane”' : '🤷 Nie spotkane (spróbuję jeszcze)'}</button>`}
      ${done ? '' : `<button class="sp-miss sp-nothere${miss ? ' on' : ''}">${miss ? '↩ Jednak może tu być (cofnij „nie ma”)' : '🚫 Nie ma tu tego'}</button>`}
      <button class="bp-next">${cat.nextLabel} →</button>
      ${others.length ? `<div class="sp-more">Tu jest też:</div>${others.slice(0, 6).map((o, i) => `<button class="sp-other" data-i="${i}">${esc(shownName(o))}${o.cat.found.has(o.id) ? ' ✓' : ''}</button>`).join('')}` : ''}`;
    const q = sel => d.querySelector(sel);
    const step = (btn, show, next, then) => btn && (btn.onclick = () => setTimeout(() => {
      btn.remove(); q(show).hidden = false; if (next && q(next)) q(next).hidden = false; if (then) then(); popup.update();
    }));
    step(q('.sp-h1'), '.sp-where', '.sp-h2', () => { s.level = Math.max(s.level || 0, 1); });
    step(q('.sp-h2'), '.sp-exact', '.sp-h3', () => {
      s.level = Math.max(s.level || 0, 2);
      exactLayer.clearLayers(); dot(s.ex, s.ey, '').addTo(exactLayer);
      popup.setLatLng(ll(s.ex, s.ey));
      map.flyTo(ll(s.ex, s.ey), Math.max(map.getZoom(), 6), { duration: .6 });
    });
    step(q('.sp-h3'), '.sp-sib', '.sp-h4', () => { s.level = Math.max(s.level || 0, 3); if (sibLeft.length) startFocus(s, sib); });
    step(q('.sp-h4'), '.sp-what', null, () => { s.level = 4; });
    // hints already opened earlier for this item stay open
    if (!done && s.level) {
      ['.sp-h1', '.sp-h2', '.sp-h3', '.sp-h4'].slice(0, s.level).forEach(sel => q(sel) && q(sel).remove());
      ['.sp-where', '.sp-exact', '.sp-sib', '.sp-what'].slice(0, s.level).forEach(sel => q(sel) && (q(sel).hidden = false));
      const nxt = ['.sp-h1', '.sp-h2', '.sp-h3', '.sp-h4'][s.level]; if (nxt && q(nxt)) q(nxt).hidden = false;
      if (s.level >= 2) { exactLayer.clearLayers(); dot(s.ex, s.ey, '').addTo(exactLayer); }
      if (s.level >= 3 && sibLeft.length) q('.sp-sib').innerHTML += ' <button class="sp-link">Pokaż je znowu</button>';
      const link = q('.sp-link'); if (link) link.onclick = () => setTimeout(() => startFocus(s, sib));
    }
    d.querySelectorAll('.sp-other').forEach(b => b.onclick = () => setTimeout(() => {
      const o = others[+b.dataset.i]; select(o, false, [s, ...others.filter(x => x !== o)]);
    }));
    q('.bp-main').onclick = () => setTimeout(() => toggle(s));
    if (q('.sp-nothere')) q('.sp-nothere').onclick = () => setTimeout(() => toggleMiss(s));
    if (q('.sp-tried')) q('.sp-tried').onclick = () => setTimeout(() => {
      const was = cat.tried.has(s.id), flip = () => { was ? cat.tried.add(s.id) : cat.tried.delete(s.id); cat.saveTried(); cat.refresh(); };
      was ? cat.tried.delete(s.id) : cat.tried.add(s.id); cat.saveTried(); cat.refresh(); select(s);
      toast(was ? 'Cofnięte' : '🤷 Zapisane: jeszcze nie spotkane, miejsce zostaje na mapie', { label: 'Cofnij', run() { flip(); map.closePopup(); } });
    });
    q('.bp-next').onclick = () => setTimeout(() => nearest(cat, s));
    popup.setLatLng(ll(s.x, s.y)).setContent(d);
    if (fly) map.flyTo(ll(s.x, s.y), Math.max(map.getZoom(), 5), { duration: .6 });
    popup.openOn(map);
  }
  function toggleMiss(s) {
    const cat = s.cat, was = cat.miss.has(s.id);
    was ? cat.miss.delete(s.id) : cat.miss.add(s.id);
    cat.saveMiss(); cat.refresh();
    const left = siblings(s).filter(o => !cat.gone(o.id));
    if (focusOf) startFocus(focusOf, siblings(focusOf));   // keep the big numbers up to date
    else if (!was && left.length) startFocus(s, siblings(s));   // show only the places still to check
    else select(s);
    toast(was ? 'Cofnięte: może tu być' : '🚫 Zapisane: tu nic nie było',
      { label: 'Cofnij', run() { was ? cat.miss.add(s.id) : cat.miss.delete(s.id); cat.saveMiss(); cat.refresh(); map.closePopup(); } });
  }
  function toggle(s) {
    const cat = s.cat, was = cat.found.has(s.id);
    const group = cat.area && cat.mates ? cat.mates(s) : [s], before = new Set(cat.found), missBefore = new Set(cat.miss);
    group.forEach(o => { was ? cat.found.delete(o.id) : cat.found.add(o.id); if (!was) cat.miss.delete(o.id); });
    cat.saveMiss(); cat.save(); cat.refresh(); if (focusOf) endFocus(); select(s);
    const n = cat.area ? `${cat.thingsDone()}/${cat.things()}` : `${cat.found.size}/${cat.items.length}`;
    toast(was ? 'Odznaczony' : `${cat.done} ✓ (${n})${group.length > 1 ? ` · odhaczone też ${group.length - 1} innych miejsc` : ''}`,
      { label: 'Cofnij', run() { cat.found = before; cat.miss = missBefore; cat.save(); cat.saveMiss(); cat.refresh(); map.closePopup(); } });
  }
  function nearest(cat, from) {
    const c = from ? { x: from.x, y: from.y } : (p => ({ x: p.lng, y: -p.lat }))(map.getCenter());
    let best, bd = Infinity;
    cat.items.forEach(s => { if (s === from || cat.gone(s.id) || cat.locked(s)) return; const d = (s.x - c.x) ** 2 + (s.y - c.y) ** 2; if (d < bd) { bd = d; best = s; } });
    if (best) { if (!cat.ui.show) { cat.ui.show = true; cat.saveUi(); cat.refresh(); } select(best, true); }
    else toast(cat.allDone);
  }

  // A tap that misses the small marker still opens the nearest visible one within ~30 screen px.
  // buildings.js asks this first, so a collectible near the finger wins over a building.
  window.gtaCollectTap = latlng => {
    if (focusOf) return true;          // focus mode: only the big numbers react
    const p = map.latLngToContainerPoint(latlng);
    let best, bd = 30 * 30;
    CATS.forEach(cat => {
      if (!cat.items || !cat.ui.show || (cat.area && cat.clustered())) return;
      cat.items.forEach(s => {
        if (cat.locked(s) || (cat.ui.hideFound && cat.gone(s.id))) return;
        const q = map.latLngToContainerPoint(ll(s.x, s.y)), d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2;
        if (d < bd) { bd = d; best = s; }
      });
    });
    if (!best) return false;
    if (!best.cat.area) { select(best); return true; }
    // other dots right next to it are listed in the popup
    const near = [];
    CATS.forEach(cat => {
      if (!cat.items || !cat.area || !cat.ui.show || cat.clustered()) return;
      cat.items.forEach(s => {
        if (s === best || (cat.ui.hideFound && cat.gone(s.id))) return;
        const q = map.latLngToContainerPoint(ll(s.x, s.y)), d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2;
        if (d < 30 * 30) near.push([d, s]);
      });
    });
    select(best, false, near.sort((a, b) => a[0] - b[0]).map(h => h[1]));
    return true;
  };
  // backup file support (buildings.js writes and reads the file)
  window.gtaCollect = {
    get: () => Object.fromEntries(CATS.filter(c => c.items).map(c => [c.key, [...c.found]])),
    merge: obj => CATS.reduce((n, c) => n + (c.items && obj && obj[c.key] ? c.merge(obj[c.key]) : 0), 0),
    // for the route planner
    cats: () => CATS.filter(c => c.items).map(c => ({ key: c.key, title: c.title, colour: c.colour })),
    open: (key, id) => { const c = CATS.find(c => c.key === key), s = c && c.items.find(s => s.id === id); if (s) select(s, true); },
    left: keys => CATS.filter(c => c.items && c.gone && keys.includes(c.key)).flatMap(c => c.items.filter(s => !c.gone(s.id) && !c.locked(s))
      .map(s => ({ key: c.key, id: s.id, x: s.x, y: s.y, name: c.area ? (c.label || c.title) : s.name }))),
    item: (key, id) => { const c = CATS.find(c => c.key === key), s = c && c.items && c.items.find(s => s.id === id);
      return s ? { key, id, x: s.x, y: s.y, name: c.area ? (c.label || c.title) : s.name, miss: !!(c.miss && c.miss.has(id)) } : null; },
    isGone: (key, id) => { const c = CATS.find(c => c.key === key); return !!(c && c.gone && c.gone(id)); },
  };

  for (const cat of CATS) {
    try { setup(cat, await (await fetch(cat.file + '?v=' + (window.GTA_V || ''))).json()); }
    catch (e) { const p = document.createElement('div'); p.className = 'controls'; p.textContent = cat.title + ': nie udało się wczytać'; box.appendChild(p); }
  }
  // some things moved between easter eggs and encounters: carry their ticks over, then tick whole groups
  const areas = CATS.filter(c => c.items && c.area);
  areas.forEach(c => ['store', 'missStore'].forEach(k => {
    const raw = load(c[k], []); if (!Array.isArray(raw)) return;
    areas.forEach(o => { if (o === c) return;
      const set = k === 'store' ? o.found : o.miss, own = new Set(o.items.map(s => s.id)); let ch = false;
      raw.forEach(id => { if (own.has(id) && !set.has(id)) { set.add(id); ch = true; } });
      if (ch) k === 'store' ? o.save() : o.saveMiss(); });
  }));
  areas.forEach(c => { c.expand(); c.refresh(); });
  window.gtaCollectReady = true; window.dispatchEvent(new Event('gta-collect-ready'));
  // a link that ticks things off: #odhacz=<category>:<id>,<id>;<category>:<id>…
  window.gtaTickLink = hash => {
    const h = new URLSearchParams(String(hash || '').replace(/^#/, ''));
    if (!h.get('odhacz')) return false;
    let n = 0;
    h.get('odhacz').split(';').forEach(part => { const [key, ids] = part.split(':'); const c = CATS.find(c => c.key === (key || '').trim());
      if (c && c.merge) n += c.merge((ids || '').split(',').map(s => s.trim()).filter(Boolean)); });
    history.replaceState(null, '', location.pathname + location.search);
    toast(n ? `Odhaczone z linku: ${n}` : 'Wszystko z tego linku było już odhaczone');
    return true;
  };
  window.gtaTickLink(window.gtaStartHash || location.hash);
  window.addEventListener('hashchange', () => window.gtaTickLink(location.hash));
  map.attributionControl.addAttribution('Znajdźki: <a href="https://github.com/fbritoferreira/gta6" target="_blank" rel="noopener">Open GTA 6 Map</a>, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>');
  let lastSize; map.on('zoomend', () => { const z = map.getZoom(), k = z < 2 ? 0 : z < 4 ? 1 : 2; if (k !== lastSize) { lastSize = k; CATS.forEach(c => c.items && c.refresh()); } });
})();
