// Route planner: from A to B, pick every unfound thing within a chosen distance of the way
// and order the stops so the total trip is short (nearest neighbour, then 2-opt).
// Stops near the straight line A-B are picked, then ordered and joined by driving along the gtadb road graph.
(() => {
  const KEY = 'gta6-route-v1';
  const ll = (x, y) => L.latLng(-y, x);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (m, a) => window.gtaToast && window.gtaToast(m, a);
  const WATER = /ocean|gulf|bay|straits?|sound|lake|river|channel|lagoon|keys? waters|atlantic/i;
  const WIDTH = { 1: 5, 2: 10, 3: 18 };          // map units either side of the straight line
  const MAX_STOPS = 80;
  const ALL = ['scoop', 'styles', 'net', 'eggs', 'events', 'buildings'];
  let st = { from: '', to: '', width: 2, cats: ALL.slice(), stops: [], show: true, v: 3 };
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; st = Object.assign(st, saved); } catch (e) {}
  // older settings: everything is searched by default now, and routes are recalculated once
  // (stops used to snap onto highways)
  let stale = false;
  if (localStorage.getItem(KEY) && (saved.v || 0) < 3) { st.cats = ALL.slice(); stale = st.stops.length > 0; st.v = 3; }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} };
  let hoods = [];

  map.createPane('routeLine').style.zIndex = 630;
  map.getPane('routeLine').style.pointerEvents = 'none';
  map.createPane('route').style.zIndex = 640;
  const layer = L.layerGroup();

  // a place: a neighbourhood name, or "x,y" for a point picked from the map
  function placeXY(v) {
    if (!v) return null;
    const m = /^@(-?[\d.]+),(-?[\d.]+)$/.exec(v); if (m) return { x: +m[1], y: +m[2] };
    const h = hoods.find(h => h[0].toLowerCase() === v.trim().toLowerCase()); return h ? { x: h[1], y: h[2] } : null;
  }
  const placeName = v => /^@/.test(v) ? (window.gtaPlaceAt ? (window.gtaPlaceAt(ll(...v.slice(1).split(',').map(Number))) || 'punkt z mapy') + ' (punkt z mapy)' : 'punkt z mapy') : v;
  const gone = s => s.key === 'buildings' ? window.gtaBuildingVisited && window.gtaBuildingVisited(s.id) : window.gtaCollect.isGone(s.key, s.id);

  // distance from p to segment a-b
  function segDist(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy;
    const t = L2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2)) : 0;
    return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
  }
  const d = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);

  function order(a, b, pts) {
    // nearest neighbour from a, then 2-opt with fixed ends
    const left = pts.slice(), path = [a];
    while (left.length) {
      const cur = path[path.length - 1]; let bi = 0, bd = Infinity;
      left.forEach((p, i) => { const v = d(cur, p); if (v < bd) { bd = v; bi = i; } });
      path.push(left.splice(bi, 1)[0]);
    }
    path.push(b);
    for (let improved = true, guard = 0; improved && guard < 50; guard++) {
      improved = false;
      for (let i = 1; i < path.length - 2; i++) for (let k = i + 1; k < path.length - 1; k++) {
        const before = d(path[i - 1], path[i]) + d(path[k], path[k + 1]);
        const after = d(path[i - 1], path[k]) + d(path[i], path[k + 1]);
        if (after < before - 1e-9) { path.splice(i, k - i + 1, ...path.slice(i, k + 1).reverse()); improved = true; }
      }
    }
    return path.slice(1, -1);
  }


  // ---------- road graph (gtadb.org roads, CC BY 4.0), loaded on first use ----------
  let R = null;
  async function roads() {
    if (R) return R;
    const g = await (await fetch('roads.json?v=' + (window.GTA_V || ''))).json();
    const n = g.nodes.length, adj = Array.from({ length: n }, () => []);
    g.edges.forEach(([a, b, ow, c], i) => { adj[a].push(b, c, i, 1); if (!ow) adj[b].push(a, c, i, 0); });
    // undirected components, to snap everything onto the network the start is on
    const comp = new Int32Array(n).fill(-1), und = Array.from({ length: n }, () => []);
    g.edges.forEach(([a, b]) => { und[a].push(b); und[b].push(a); });
    for (let s = 0, k = 0; s < n; s++) if (comp[s] < 0) { const q = [s]; comp[s] = k; while (q.length) { const u = q.pop(); for (const v of und[u]) if (comp[v] < 0) { comp[v] = k; q.push(v); } } k++; }
    // the main network: small cut-off fragments (trails, private yards) are never used for snapping
    const sizes = new Map(); comp.forEach(c => sizes.set(c, (sizes.get(c) || 0) + 1));
    const main = [...sizes].sort((x, y) => y[1] - x[1])[0][0];
    const CELL = 4, grid = new Map();
    g.nodes.forEach(([x, y], i) => { const k = Math.floor(x / CELL) + ',' + Math.floor(y / CELL); (grid.get(k) || grid.set(k, []).get(k)).push(i); });
    function snap(p, onComp) {
      for (let r = 0; r < 40; r++) {
        let best = -1, bd = Infinity;
        const cx = Math.floor(p.x / CELL), cy = Math.floor(p.y / CELL);
        for (let i = cx - r; i <= cx + r; i++) for (let j = cy - r; j <= cy + r; j++) {
          if (Math.max(Math.abs(i - cx), Math.abs(j - cy)) !== r) continue;
          for (const v of grid.get(i + ',' + j) || []) {
            if (onComp != null && comp[v] !== onComp) continue;
            const dd = (g.nodes[v][0] - p.x) ** 2 + (g.nodes[v][1] - p.y) ** 2; if (dd < bd) { bd = dd; best = v; }
          }
        }
        if (best >= 0 && Math.sqrt(bd) <= (r + 1) * CELL) return best;
        if (best >= 0 && r > 2) return best;
      }
      return -1;
    }
    function dijkstra(src) {
      const dist = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), pe = new Int32Array(n).fill(-1);
      const h = [[0, src]]; dist[src] = 0;
      const push = it => { h.push(it); let i = h.length - 1; while (i) { const p = (i - 1) >> 1; if (h[p][0] <= h[i][0]) break; [h[p], h[i]] = [h[i], h[p]]; i = p; } };
      const pop = () => { const top = h[0], last = h.pop(); if (h.length) { h[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i;
        if (l < h.length && h[l][0] < h[m][0]) m = l; if (r < h.length && h[r][0] < h[m][0]) m = r; if (m === i) break; [h[m], h[i]] = [h[i], h[m]]; i = m; } } return top; };
      while (h.length) {
        const [du, u] = pop(); if (du > dist[u]) continue;
        const a = adj[u];
        for (let k = 0; k < a.length; k += 4) { const v = a[k], nd = du + a[k + 1]; if (nd < dist[v]) { dist[v] = nd; prev[v] = u; pe[v] = a[k + 2] * 2 + a[k + 3]; push([nd, v]); } }
      }
      return { dist, prev, pe };
    }
    // node path -> points, using each edge's shape in the right direction
    function shape(tree, to) {
      const out = []; let v = to;
      for (; tree.prev[v] >= 0; v = tree.prev[v]) {
        const e = g.edges[tree.pe[v] >> 1], fwd = tree.pe[v] & 1, sh = [];
        for (let i = 0; i < e[4].length; i += 2) sh.push([e[4][i], e[4][i + 1]]);
        if (!fwd) sh.reverse();
        out.push([g.nodes[v][0], g.nodes[v][1]], ...sh.reverse());
      }
      out.push([g.nodes[v][0], g.nodes[v][1]]);
      return out.reverse();
    }
    // ---- snapping onto the nearest point of a street (not just the nearest junction) ----
    const P = g.edges.map(([a, b, , , sh]) => { const pts = [g.nodes[a]]; for (let i = 0; i < sh.length; i += 2) pts.push([sh[i], sh[i + 1]]); pts.push(g.nodes[b]); return pts; });
    const CUM = P.map(pts => { const c = [0]; for (let i = 1; i < pts.length; i++) c.push(c[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); return c; });
    const SG = new Map(), SC = 2;
    P.forEach((pts, e) => { if (comp[g.edges[e][0]] !== main || g.edges[e][5]) return;
      for (let i = 1; i < pts.length; i++) {
        const x0 = Math.floor(Math.min(pts[i - 1][0], pts[i][0]) / SC), x1 = Math.floor(Math.max(pts[i - 1][0], pts[i][0]) / SC);
        const y0 = Math.floor(Math.min(pts[i - 1][1], pts[i][1]) / SC), y1 = Math.floor(Math.max(pts[i - 1][1], pts[i][1]) / SC);
        for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { const k = x + ',' + y; (SG.get(k) || SG.set(k, []).get(k)).push(e, i); }
      } });
    function snapEdge(p) {
      const cx = Math.floor(p.x / SC), cy = Math.floor(p.y / SC);
      let best = null, bd = Infinity;
      for (let r = 0; r < 25 && !(best && bd < (r * SC) ** 2); r++) {
        for (let i = cx - r; i <= cx + r; i++) for (let j = cy - r; j <= cy + r; j++) {
          if (Math.max(Math.abs(i - cx), Math.abs(j - cy)) !== r) continue;
          const L = SG.get(i + ',' + j); if (!L) continue;
          for (let t = 0; t < L.length; t += 2) {
            const e = L[t], k = L[t + 1], A = P[e][k - 1], B = P[e][k];
            const dx = B[0] - A[0], dy = B[1] - A[1], l2 = dx * dx + dy * dy;
            const u = l2 ? Math.max(0, Math.min(1, ((p.x - A[0]) * dx + (p.y - A[1]) * dy) / l2)) : 0;
            const x = A[0] + u * dx, y = A[1] + u * dy, dd = (x - p.x) ** 2 + (y - p.y) ** 2;
            if (dd < bd) { const tot = CUM[e][CUM[e].length - 1] || 1; bd = dd; best = { e, f: (CUM[e][k - 1] + u * Math.sqrt(l2)) / tot, x, y }; }
          }
        }
      }
      return best;
    }
    // points of edge e between length fractions f0 and f1 (either direction)
    function partial(e, f0, f1) {
      const pts = P[e], c = CUM[e], tot = c[c.length - 1] || 1, at = f => {
        const d = f * tot; let i = 1; while (i < c.length - 1 && c[i] < d) i++;
        const seg = c[i] - c[i - 1] || 1, u = Math.max(0, Math.min(1, (d - c[i - 1]) / seg));
        return [pts[i - 1][0] + u * (pts[i][0] - pts[i - 1][0]), pts[i - 1][1] + u * (pts[i][1] - pts[i - 1][1])];
      };
      const out = [at(f0)], lo = Math.min(f0, f1) * tot, hi = Math.max(f0, f1) * tot, mid = [];
      for (let i = 1; i < c.length - 1; i++) if (c[i] > lo && c[i] < hi) mid.push(pts[i]);
      if (f1 < f0) mid.reverse();
      return out.concat(mid, [at(f1)]);
    }
    // Dijkstra starting part-way along an edge
    function fromLoc(L) {
      const [a, b, ow, c] = g.edges[L.e], seeds = [[b, c * (1 - L.f)]]; if (!ow) seeds.push([a, c * L.f]);
      const dist = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), pe = new Int32Array(n).fill(-1), h = [];
      const push = it => { h.push(it); let i = h.length - 1; while (i) { const q = (i - 1) >> 1; if (h[q][0] <= h[i][0]) break; [h[q], h[i]] = [h[i], h[q]]; i = q; } };
      const pop = () => { const top = h[0], last = h.pop(); if (h.length) { h[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i;
        if (l < h.length && h[l][0] < h[m][0]) m = l; if (r < h.length && h[r][0] < h[m][0]) m = r; if (m === i) break; [h[m], h[i]] = [h[i], h[m]]; i = m; } } return top; };
      seeds.forEach(([v, d0]) => { if (d0 < dist[v]) { dist[v] = d0; push([d0, v]); } });
      while (h.length) {
        const [du, u] = pop(); if (du > dist[u]) continue;
        const ad = adj[u];
        for (let k = 0; k < ad.length; k += 4) { const v = ad[k], nd = du + ad[k + 1]; if (nd < dist[v]) { dist[v] = nd; prev[v] = u; pe[v] = ad[k + 2] * 2 + ad[k + 3]; push([nd, v]); } }
      }
      return { dist, prev, pe, L };
    }
    // best way from tree's start to location T: [cost, how]
    function to(tree, T) {
      const S = tree.L, [a, b, ow, c] = g.edges[T.e], opts = [[tree.dist[a] + c * T.f, 'a']];
      if (!ow) opts.push([tree.dist[b] + c * (1 - T.f), 'b']);
      if (S.e === T.e && (T.f >= S.f || !ow)) opts.push([c * Math.abs(T.f - S.f), 'direct']);
      return opts.sort((x, y) => x[0] - y[0])[0];
    }
    function legPts(tree, T) {
      const S = tree.L, [cost, how] = to(tree, T); if (!isFinite(cost)) return [];
      if (how === 'direct') return partial(S.e, S.f, T.f);
      const [a2, b2] = g.edges[T.e], X = how === 'a' ? a2 : b2;
      let v = X; while (tree.prev[v] >= 0) v = tree.prev[v];          // the end of the start edge we left through
      const start = partial(S.e, S.f, v === g.edges[S.e][1] ? 1 : 0);
      const end = partial(T.e, how === 'a' ? 0 : 1, T.f);
      return start.concat(shape(tree, X), end);
    }
    map.attributionControl.addAttribution('Drogi do trasy: gtadb.org, CC BY 4.0');
    return (R = { g, comp, main, snap, dijkstra, shape, snapEdge, fromLoc, to, legPts });
  }

  // order the stops by driving cost; ends fixed; cost matrix may be asymmetric (one-way streets)
  function orderBy(M, k) {
    const last = k - 1, left = []; for (let i = 1; i < last; i++) left.push(i);
    const path = [0];
    while (left.length) { const u = path[path.length - 1]; let bi = 0; left.forEach((v, i) => { if (M[u][v] < M[u][left[bi]]) bi = i; }); path.push(left.splice(bi, 1)[0]); }
    path.push(last);
    const cost = p => { let c = 0; for (let i = 1; i < p.length; i++) c += M[p[i - 1]][p[i]]; return c; };
    let best = cost(path);
    for (let improved = true, guard = 0; improved && guard < 30; guard++) {
      improved = false;
      for (let i = 1; i < path.length - 2; i++) for (let j = i + 1; j < path.length - 1; j++) {
        const t = path.slice(0, i).concat(path.slice(i, j + 1).reverse(), path.slice(j + 1)), c = cost(t);
        if (c < best - 1e-6) { path.splice(0, path.length, ...t); best = c; improved = true; }
      }
      // or-opt: move one stop to any other place in the order
      for (let i = 1; i < path.length - 1; i++) for (let j = 1; j < path.length - 1; j++) {
        if (i === j) continue;
        const t = path.slice(); const [x] = t.splice(i, 1); t.splice(j, 0, x);
        const c = cost(t); if (c < best - 1e-6) { path.splice(0, path.length, ...t); best = c; improved = true; }
      }
    }
    return path;
  }
  async function roadPlan(a, b, pts, open) {
    const r = await roads();
    const all = [a, ...pts, b], locs = all.map(p => r.snapEdge(p));
    if (locs.some(l => !l)) return null;
    const trees = locs.map(l => r.fromLoc(l));
    const k = all.length, M = all.map((p, i) => all.map((q, j) => { if (i === j) return 0; const c = r.to(trees[i], locs[j])[0]; return isFinite(c) ? c : 1e9; }));
    if (open) M.forEach(row => { row[k - 1] = 0; });     // no fixed end: finish at whichever stop comes last
    const ord = orderBy(M, k), legs = [];
    for (let t = 1; t < ord.length - (open ? 1 : 0); t++) {
      const i = ord[t - 1], j = ord[t];
      legs.push(r.legPts(trees[i], locs[j]).map(([x, y]) => [+x.toFixed(2), +y.toFixed(2)]));
    }
    return { stops: ord.slice(1, -1).map(i => all[i]), path: { legs }, km: 0 };
  }

  async function plan(quiet) {
    const a = placeXY(st.from), b = placeXY(st.to) || a;
    if (!a) return toast('Wybierz, skąd jedziesz');
    let pts, cut = 0;
    if (st.only && st.only.length) {
      // a route through chosen places only (a link or the 🧭 button of the big numbers)
      pts = st.only.map(o => window.gtaCollect.item(o.key, o.id)).filter(p => p && !p.miss).map(({ miss, ...p }) => p);
    } else {
    if (!st.cats.length) return toast('Zaznacz, czego szukać');
    const w = WIDTH[st.width] || 10;
    pts = window.gtaCollect.left(st.cats.filter(k => k !== 'buildings'));
    if (st.cats.includes('buildings') && window.gtaBuildingsLeft) pts = pts.concat(window.gtaBuildingsLeft());
    pts = pts.filter(p => (d(a, b) < 1 ? d(p, a) : segDist(p, a, b)) <= w);
    }
    if (pts.length > MAX_STOPS) {           // keep the ones closest to the way
      pts.sort((p, q) => segDist(p, a, b) - segDist(q, a, b)); cut = pts.length - MAX_STOPS; pts = pts.slice(0, MAX_STOPS);
    }
    const btn = q('.rt-go'); btn.disabled = true; btn.textContent = 'Liczę trasę po ulicach…';
    if (!quiet) toast('Liczę trasę po ulicach…');
    let res = null;
    try { res = pts.length ? await roadPlan(a, b, pts, !!(st.only && st.only.length && !placeXY(st.to))) : null; } catch (e) { console.error(e); }
    btn.disabled = false; btn.textContent = 'Wyznacz trasę';
    const keep = p => ({ key: p.key, id: p.id, x: p.x, y: p.y, name: p.name });
    cur = -1;
    if (res) { st.stops = res.stops.map(keep); st.path = res.path; st.km = res.km; }
    else { st.stops = order(a, b, pts).map(keep); st.path = null; st.km = 0;
      if (pts.length) toast('Nie udało się policzyć trasy po ulicach, pokazuję linię prostą. Spróbuj odświeżyć stronę.'); }
    save(); draw(!quiet); render();
    if (quiet) return;
    if (!st.stops.length) toast('Nic nie zostało po drodze. Spróbuj szerzej albo zaznacz więcej kategorii.');
    else if (cut) toast(`Za dużo naraz: wzięłam ${MAX_STOPS} najbliżej drogi, ${cut} pominęłam. Zawęź trasę albo kategorie.`);
  }

  const colourOf = key => key === 'buildings' ? '#1e40af' : ((window.gtaCollect.cats().find(c => c.key === key) || {}).colour || '#fff');
  function draw(fit) {
    layer.clearLayers();
    map.getContainer().classList.toggle('routing', !!(st.show && st.stops.length));
    if (!st.show || !st.stops.length) { map.removeLayer(layer); return; }
    const a = placeXY(st.from), b = placeXY(st.to) || a;
    const seq = [a, ...st.stops, b];
    let line;
    if (st.path && st.path.legs) {
      // drive along the roads; the bit between the road and the place itself is on foot (dotted)
      const walk = [];
      st.path.legs.forEach((leg, t) => {
        if (!leg.length) return;
        walk.push([ll(seq[t].x, seq[t].y), ll(leg[0][0], leg[0][1])]);
        walk.push([ll(leg[leg.length - 1][0], leg[leg.length - 1][1]), ll(seq[t + 1].x, seq[t + 1].y)]);
      });
      line = st.path.legs.map(leg => leg.map(([x, y]) => ll(x, y)));
      L.polyline(line, { pane: 'routeLine', color: '#0f172a', weight: 8, opacity: .6, interactive: false }).addTo(layer);
      L.polyline(line, { pane: 'routeLine', color: '#facc15', weight: 4, interactive: false }).addTo(layer);
      L.polyline(walk, { pane: 'routeLine', color: '#fff', weight: 2.5, dashArray: '2 6', opacity: .95, interactive: false }).addTo(layer);
      line = line.flat().concat(seq.filter(Boolean).map(p => ll(p.x, p.y)));
    } else {
      line = seq.filter(Boolean).map(p => ll(p.x, p.y));
      L.polyline(line, { pane: 'routeLine', color: '#0f172a', weight: 7, opacity: .55, interactive: false }).addTo(layer);
      L.polyline(line, { pane: 'routeLine', color: '#facc15', weight: 3.5, dashArray: '8 7', interactive: false }).addTo(layer);
    }
    const end = (p, t) => p && L.marker(ll(p.x, p.y), { pane: 'route', interactive: false,
      icon: L.divIcon({ className: 'rt-end', html: `<b>${t}</b>`, iconSize: [30, 30] }) }).addTo(layer);
    end(a, 'A'); if (st.to) end(b, 'B');
    st.stops.forEach((s, i) => {
      const done = gone(s);
      const m = L.marker(ll(s.x, s.y), { pane: 'route', keyboard: false, bubblingMouseEvents: false,
        icon: L.divIcon({ className: 'rt-stop' + (done ? ' done' : ''), html: `<b style="border-color:${colourOf(s.key)}">${done ? '✓' : i + 1}</b>`, iconSize: [26, 26] }) });
      m.on('click', () => go(i));
      layer.addLayer(m);
    });
    layer.addTo(map);
    // wait for the panel to close (the map resizes), then show the whole route
    if (fit) { const bb = L.latLngBounds(line).pad(0.15); setTimeout(() => { map.invalidateSize(); map.flyToBounds(bb, { duration: .6, maxZoom: 5.5 }); }, 450); }
  }

  let cur = -1;
  function go(i) {
    const s = st.stops[i]; if (!s) return;
    cur = i; floatBar();
    if (s.key === 'buildings') window.gtaBuildingOpen ? window.gtaBuildingOpen(s.id) : map.flyTo(ll(s.x, s.y), Math.max(map.getZoom(), 6.3), { duration: .6 });
    else window.gtaCollect.open(s.key, s.id);
  }
  // next stop not yet done, after the current one (then from the start)
  function next(step = 1) {
    const n = st.stops.length; if (!n) return;
    for (let k = 1; k <= n; k++) { const i = ((cur < 0 ? (step > 0 ? -1 : 0) : cur) + step * k + n * k) % n; if (!gone(st.stops[i])) return go(i); }
    toast('Trasa zaliczona! 🎉');
  }

  // ---------- bar on the map: current stop and 'next', without opening the panel ----------
  const fb = document.createElement('div'); fb.className = 'rt-float'; fb.hidden = true; document.body.appendChild(fb);
  const sig = () => cur + ':' + st.stops.map(s => gone(s) ? 1 : 0).join('');
  // ticks show up as soon as something is marked, also while its popup is still open
  setInterval(() => { if (!fb.hidden && fb.dataset.sig !== sig()) { floatBar(); draw(); } }, 800);
  function floatBar() {
    document.body.classList.toggle('has-rt-float', !!(st.show && st.stops.length));
    const left = st.stops.filter(s => !gone(s)).length;
    if (!st.show || !st.stops.length) { fb.hidden = true; return; }
    const s = st.stops[cur];
    fb.innerHTML = `<button class="rf-prev" aria-label="Poprzedni">◀</button>
      <div class="rf-txt">${s ? `<b>${cur + 1}/${st.stops.length}</b> ${esc(s.name)}${gone(s) ? ' ✓' : ''}` : `🧭 Trasa: <b>${left}</b> z ${st.stops.length} do zaliczenia`}</div>
      <button class="rf-next">${s || left < st.stops.length ? 'Następny ▶' : 'Start ▶'}</button>`;
    fb.hidden = false; fb.dataset.sig = sig();
    fb.querySelector('.rf-next').onclick = () => { map.closePopup(); setTimeout(() => next(1)); };
    fb.querySelector('.rf-prev').onclick = () => { map.closePopup(); setTimeout(() => next(-1)); };
  }
  // ---------- panel ----------
  const sec = document.querySelector('[data-fold="route"]'); if (!sec) return;
  const q = s => sec.querySelector(s);
  function render() {
    sec.classList.toggle('off', !st.show); q('.fold-show').checked = st.show;
    q('.rt-from').value = /^@/.test(st.from) ? '' : st.from; q('.rt-from').placeholder = /^@/.test(st.from) ? placeName(st.from) : 'np. Belville';
    q('.rt-to').value = /^@/.test(st.to) ? '' : st.to; q('.rt-to').placeholder = /^@/.test(st.to) ? placeName(st.to) : 'puste = tylko okolica startu';
    sec.querySelectorAll('.rt-w').forEach(b => b.classList.toggle('on', +b.dataset.w === st.width));
    sec.querySelectorAll('.rt-cat').forEach(c => c.checked = st.cats.includes(c.value));
    const left = st.stops.filter(s => !gone(s)).length;
    q('.fold-btn b').textContent = st.stops.length ? `${left} / ${st.stops.length}` : '';
    q('.rt-list').innerHTML = (st.only && st.only.length ? `<p class="hint">🧭 Trasa tylko przez ${esc(st.onlyTitle || 'wybrane miejsca')} (${st.only.length}). <button class="sp-link rt-only-x">Wróć do trasy po kategoriach</button></p>` : '') + (st.stops.length ? `<p class="hint">${left ? `Zostało ${left} z ${st.stops.length} przystanków.` : 'Wszystko zaliczone! 🎉'} ${st.path ? 'Trasa po ulicach, z uwzględnieniem jednokierunkowych. Ostatni kawałek do znajdźki bywa pieszo albo przez podwórko.' : 'Linia jest prosta, nie po drogach.'}</p>` +
      `<ol>${st.stops.map((s, i) => `<li class="${gone(s) ? 'done' : ''}"><button data-i="${i}" data-next><i style="background:${colourOf(s.key)}"></i>${esc(s.name)}</button></li>`).join('')}</ol>` : '');
    const ox = q('.rt-only-x'); if (ox) ox.onclick = () => { st.only = null; st.onlyTitle = ''; st.stops = []; st.path = null; save(); draw(); render(); };
    q('.rt-next').hidden = q('.rt-clear').hidden = !st.stops.length;
    q('.rt-list').querySelectorAll('button[data-i]').forEach(b => b.onclick = () => go(+b.dataset.i));
    floatBar();
  }
  function fromInput(inp, k) {
    const v = inp.value.trim();
    if (!v) { if (k === 'to') st.to = ''; save(); render(); return; }
    const h = hoods.find(h => h[0].toLowerCase() === v.toLowerCase()) || hoods.find(h => h[0].toLowerCase().startsWith(v.toLowerCase()));
    if (!h) { toast('Nie znam takiej dzielnicy. Wybierz z listy albo użyj środka mapy.'); return; }
    st[k] = h[0]; inp.value = h[0]; save(); render();
  }
  q('.rt-from').onchange = e => fromInput(e.target, 'from');
  q('.rt-to').onchange = e => fromInput(e.target, 'to');
  // pick on the map: the next tap sets the point (a building, a street, anything)
  let picking = [];                                  // queue of 'from' / 'to'
  const bar = document.createElement('div'); bar.className = 'focus-bar rt-bar'; bar.hidden = true; document.body.appendChild(bar);
  function askNext() {
    if (!picking.length) { bar.hidden = true; return; }
    bar.innerHTML = `<span>👆 Dotknij na mapie: <b>${picking[0] === 'from' ? 'gdzie jesteś (start A)' : 'dokąd jedziesz (cel B)'}</b>.${picking[0] === 'to' ? ' Możesz przesunąć i przybliżyć mapę.' : ''}</span>
      ${picking[0] === 'to' ? '<button class="rt-b-near">Bez celu: tylko okolica</button>' : ''}<button class="fb-x rt-b-x">Anuluj</button>`;
    bar.hidden = false;
    bar.querySelector('.rt-b-x').onclick = () => { picking = []; bar.hidden = true; };
    const near = bar.querySelector('.rt-b-near'); if (near) near.onclick = () => { st.to = ''; picking = []; bar.hidden = true; save(); render(); plan(); };
  }
  function pick(list) {
    picking = list; map.closePopup();
    // the whole map is needed for tapping, also on an iPad where the panel sits beside it
    const sb = document.getElementById('sidebar'), tg = document.getElementById('sbtoggle');
    if (sb && tg && sb.classList.contains('open')) tg.click();
    askNext();
  }
  // while picking, a tap anywhere on the map (also on a marker, a building or an old stop) sets the point
  const mc = map.getContainer();
  const pickTap = e => {
    if (!picking.length) return;
    if (e.target.closest('.leaflet-control, .leaflet-popup, .rt-bar, .rt-float')) return;
    if (map.dragging && map.dragging.moved && map.dragging.moved()) return;
    e.stopPropagation(); e.preventDefault();
    window.gtaRoutePick(map.mouseEventToLatLng(e));
  };
  mc.addEventListener('click', pickTap, true);
  setInterval(() => mc.classList.toggle('rt-picking', picking.length > 0), 300);
  window.gtaRoutePick = latlng => {
    if (!picking.length) return false;
    const k = picking.shift();
    st[k] = `@${latlng.lng.toFixed(2)},${(-latlng.lat).toFixed(2)}`; save(); render();
    layer.clearLayers(); layer.addTo(map);
    [['from', 'A'], ['to', 'B']].forEach(([kk, t]) => { const p = placeXY(st[kk]); if (p && (kk === 'from' || picking.length === 0 || kk === k))
      L.marker(ll(p.x, p.y), { pane: 'route', interactive: false, icon: L.divIcon({ className: 'rt-end', html: `<b>${t}</b>`, iconSize: [30, 30] }) }).addTo(layer); });
    toast(`${k === 'from' ? 'Start A' : 'Cel B'}: ${placeName(st[k])}`);
    if (picking.length) askNext(); else { bar.hidden = true; plan(); }
    return true;
  };
  // start a route through given places: tap where you are, the order is worked out from there
  window.gtaRouteThrough = (list, title) => {
    st.only = list; st.onlyTitle = title || ''; st.to = ''; st.stops = []; st.path = null; st.show = true; save(); draw(); render();
    toast(`Trasa przez ${list.length} miejsc: dotknij na mapie, gdzie jesteś`);
    pick(['from']);
  };
  q('.rt-pick').onclick = () => { if (st.only) { st.only = null; st.onlyTitle = ''; } pick(['from', 'to']); };
  q('.rt-from-here').onclick = () => pick(['from']);
  q('.rt-to-here').onclick = () => pick(['to']);
  q('.rt-swap').onclick = () => { if (!st.to) return; [st.from, st.to] = [st.to, st.from]; save(); render(); };
  sec.querySelectorAll('.rt-w').forEach(b => b.onclick = () => { st.width = +b.dataset.w; save(); render(); });
  sec.querySelectorAll('.rt-cat').forEach(c => c.onchange = () => { st.cats = [...sec.querySelectorAll('.rt-cat:checked')].map(c => c.value); save(); });
  q('.rt-go').onclick = () => plan();
  q('.rt-next').onclick = () => next(1);
  // the route is not synced: a link carries its places to another device or the home-screen app
  q('.rt-copy').onclick = () => {
    const left = (st.stops || []).filter(s => s.key && s.key !== 'buildings' && s.id && !gone(s));
    if (!left.length) return toast('Najpierw wyznacz trasę');
    const by = {}; left.forEach(s => (by[s.key] = by[s.key] || []).push(s.id));
    const url = location.origin + location.pathname + '#trasa=' + Object.entries(by).map(([k, ids]) => k + ':' + ids.join(',')).join(';')
      + (st.onlyTitle ? '&nazwa=' + encodeURIComponent(st.onlyTitle) : '');
    const ok = () => toast(`Skopiowane: ${left.length} miejsc. Wklej w aplikacji przez „🔗 Wklej link”`);
    if (navigator.clipboard) navigator.clipboard.writeText(url).then(ok, () => prompt('Skopiuj link:', url)); else prompt('Skopiuj link:', url);
  };
  q('.rt-clear').onclick = () => { st.stops = []; save(); draw(); render(); };
  // links open in Safari, not in the home-screen app: paste them here instead
  q('.rt-paste').onclick = () => {
    const t = (prompt('Wklej link trasy (z #trasa=…):') || '').trim(); if (!t) return;
    const i = t.indexOf('#'); if (i < 0 || !/trasa=|odhacz=/.test(t)) return toast('To nie jest link do trasy');
    if (/odhacz=/.test(t)) window.gtaTickLink(t.slice(i)); else linkRoute(t.slice(i));
  };
  q('.fold-show').onchange = e => { st.show = e.target.checked; save(); draw(); render(); };
  // found/unfound changes: refresh the ticks
  map.on('popupclose', () => setTimeout(() => { if (st.stops.length) { draw(); render(); } }, 50));
  window.addEventListener('storage', () => { draw(); render(); });

  function start() {
    if (!window.gtaCollect || !window.gtaCollect.cats) return;
    const cats = [...window.gtaCollect.cats(), { key: 'buildings', title: '🏢 Ciemnoniebieskie budynki' }];
    q('.rt-cats').innerHTML = cats.map(c => `<label><input type="checkbox" class="rt-cat" value="${c.key}"> ${esc(c.title)}</label>`).join('');
    sec.querySelectorAll('.rt-cat').forEach(c => c.onchange = () => { st.cats = [...sec.querySelectorAll('.rt-cat:checked')].map(c => c.value); save(); });
    render(); draw(false);
    // a route saved before street routing (or when it failed) is recalculated along the roads
    if (st.stops.length && (stale || !(st.path && st.path.legs)) && placeXY(st.from)) plan(true);
    started = true;
    linkRoute(window.gtaStartHash || location.hash);
  }
  // the link opened while the page is already open only changes the hash (maybe before the data is in)
  let started = false;
  window.addEventListener('hashchange', () => {
    if (!/trasa=/.test(location.hash)) return;
    if (started) linkRoute(location.hash); else window.gtaStartHash = location.hash;
  });
  // a shared link: #trasa=<category>:<id>,<id>;<category>:<id>…&nazwa=<title>
  // short ids in links: events:37 = random-event-037, eggs:5 = easter-egg-005
  const short = (key, id) => /^\d+$/.test(id) ? ({ events: 'random-event-', eggs: 'easter-egg-' }[key] || '') + id.padStart(3, '0') : id;
  function linkRoute(hash) {
    const h = new URLSearchParams(String(hash || '').replace(/^#/, ''));
    if (!h.get('trasa')) return;
    window.gtaStartHash = '';
    const list = h.get('trasa').split(';').flatMap(part => { const [key, ids] = part.split(':'); return (ids || '').split(',').filter(Boolean).map(id => ({ key: key.trim(), id: short(key.trim(), id.trim()) })); })
      .filter(o => window.gtaCollect.item(o.key, o.id));
    history.replaceState(null, '', location.pathname + location.search);
    if (list.length) setTimeout(() => window.gtaRouteThrough(list, h.get('nazwa') || ''), 400);
    else toast('Ten link do trasy nie pasuje do danych mapy');
  }
  fetch('labels.json?v=' + (window.GTA_V || '')).then(r => r.json()).then(L => {
    hoods = L.hoods.filter(h => !WATER.test(h[0])).sort((a, b) => a[0].localeCompare(b[0]));
    document.getElementById('rt-hoods').innerHTML = hoods.map(h => `<option value="${esc(h[0])}">`).join('');
    if (window.gtaCollectReady) start(); else window.addEventListener('gta-collect-ready', start, { once: true });
  });
})();
