// Automatic progress sync between devices through a private (secret) GitHub gist.
// Each device keeps a token with only the "gist" scope in its own localStorage.
// Merge is three-way per item: what this device added or removed since the last sync is
// applied on top of what the gist holds, so marking and unmarking both carry over.
(() => {
  const FILE = 'gta6-map-sync.json', PFILE = 'gta6-map-profiles.json';
  // each profile has its own file in the gist; the first profile keeps the original one
  const fileOf = () => { const sid = window.gtaProfiles ? window.gtaProfiles.activeSid() : 'main'; return sid === 'main' ? FILE : `gta6-map-sync-${sid}.json`; };
  const TOKEN = 'gta6-sync-token', GIST = 'gta6-sync-gist', BASE = 'gta6-sync-base', LAST = 'gta6-sync-last';
  // id lists (sets) and the hand-added buildings (objects with an id)
  const SETS = ['gta6-buildings-visited-v1', 'gta6-scoop-found-v1', 'gta6-styles-found-v1', 'gta6-net-found-v1',
                'gta6-eggs-found-v1', 'gta6-events-found-v1', 'gta6-quests-found-v1', 'gta6-eggs-miss-v1', 'gta6-events-miss-v1',
                'gta6-eggs-tried-v1', 'gta6-events-tried-v1'];
  const OBJS = ['gta6-buildings-custom-v1'];
  const KEYS = [...SETS, ...OBJS];
  const API = 'https://api.github.com';

  const ls = window.localStorage;
  const rawSet = Storage.prototype.setItem;
  const read = (k, d) => { try { return JSON.parse(ls.getItem(k)) ?? d; } catch (e) { return d; } };
  const write = (k, v) => rawSet.call(ls, k, JSON.stringify(v));   // bypasses the change hook below
  const snapshot = () => Object.fromEntries(KEYS.map(k => [k, read(k, [])]));

  function mergeSet(base = [], local = [], remote = []) {
    const b = new Set(base), l = new Set(local);
    const added = local.filter(x => !b.has(x)), removed = new Set(base.filter(x => !l.has(x)));
    return [...new Set([...remote.filter(x => !removed.has(x)), ...added])];
  }
  function mergeObjs(base = [], local = [], remote = []) {
    const id = o => o && o.id;
    const ids = mergeSet(base.map(id), local.map(id), remote.map(id));
    const byId = new Map([...remote, ...local].filter(id).map(o => [o.id, o]));   // local wins
    return ids.map(i => byId.get(i)).filter(Boolean);
  }
  const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
  const sameObjs = (a, b) => same(a.map(o => JSON.stringify(o)), b.map(o => JSON.stringify(o)));

  async function gh(path, opts = {}) {
    const r = await fetch(API + path, Object.assign({}, opts, { headers: Object.assign({
      Authorization: 'Bearer ' + ls.getItem(TOKEN), Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json' }, opts.headers || {}) , cache: 'no-store' }));
    if (r.status === 401) throw new Error('token');
    if (!r.ok) throw new Error('http ' + r.status);
    return r.json();
  }
  async function findGist() {
    const known = ls.getItem(GIST);
    if (known) { try { return await gh('/gists/' + known); } catch (e) { if (e.message === 'token') throw e; } }
    for (let page = 1; page <= 10; page++) {
      const list = await gh(`/gists?per_page=100&page=${page}`);
      const g = list.find(g => g.files && g.files[FILE]);
      if (g) { rawSet.call(ls, GIST, g.id); return gh('/gists/' + g.id); }
      if (list.length < 100) break;
    }
    const g = await gh('/gists', { method: 'POST', body: JSON.stringify({ public: false, description: 'Mapa GTA 6: postęp (synchronizacja)',
      files: { [FILE]: { content: JSON.stringify({ version: 1, data: {} }) } } }) });
    rawSet.call(ls, GIST, g.id);
    return g;
  }
  async function remoteJSON(g, name) {
    const f = g.files[name];
    if (!f) return null;
    const text = f.truncated ? await (await fetch(f.raw_url, { cache: 'no-store' })).text() : f.content;
    try { return JSON.parse(text); } catch (e) { return null; }
  }
  const remoteData = async (g, name) => ((await remoteJSON(g, name)) || {}).data || {};

  let busy = null, again = false;
  async function sync(why) {
    if (!ls.getItem(TOKEN)) return;
    if (busy) { again = true; return busy; }
    busy = (async () => {
      status('Synchronizuję…');
      try {
        const g = await findGist(), file = fileOf(), files = {};
        // the list of profiles is shared by every device
        let profilesChanged = false;
        if (window.gtaProfiles) {
          const rp = await remoteJSON(g, PFILE);
          profilesChanged = window.gtaProfiles.merge(rp);
          const mine = window.gtaProfiles.list();
          if (!rp || JSON.stringify({ list: rp.list, gone: rp.gone }) !== JSON.stringify(mine)) files[PFILE] = { content: JSON.stringify(mine) };
        }
        const remote = await remoteData(g, file), base = read(BASE, {}), local = snapshot();
        const merged = {};
        let localChanged = false, remoteChanged = false;
        for (const k of KEYS) {
          const isObj = OBJS.includes(k), r = remote[k] || [], l = local[k] || [];
          const m = (isObj ? mergeObjs : mergeSet)(base[k] || [], l, r);
          merged[k] = m;
          const eq = isObj ? sameObjs : same;
          if (!eq(m, l)) localChanged = true;
          if (!eq(m, r)) remoteChanged = true;
        }
        if (remoteChanged || !g.files[file]) files[file] = { content: JSON.stringify({ version: 1, updated: new Date().toISOString(), data: merged }) };
        if (Object.keys(files).length) await gh('/gists/' + g.id, { method: 'PATCH', body: JSON.stringify({ files }) });
        if (profilesChanged && window.gtaToast) window.gtaToast('Profile zaktualizowane z innego urządzenia');
        for (const k of KEYS) write(k, merged[k]);
        write(BASE, merged);
        rawSet.call(ls, LAST, new Date().toISOString());
        status();
        if (localChanged) {
          // another device changed something: reload once so every layer reads the new state
          if (window.gtaToast) window.gtaToast('Wczytuję postęp z innego urządzenia…');
          setTimeout(() => location.reload(), 600);
        }
      } catch (e) {
        status(e.message === 'token' ? '⚠️ Token nie działa: wklej nowy (Wyłącz → Włącz).' : '⚠️ Brak połączenia, spróbuję później.');
      }
    })();
    try { await busy; } finally { busy = null; if (again) { again = false; sync('again'); } }
  }

  // push soon after any change to the tracked keys
  let timer;
  Storage.prototype.setItem = function (k, v) {
    rawSet.call(this, k, v);
    if (this === ls && KEYS.includes(k) && ls.getItem(TOKEN)) { clearTimeout(timer); timer = setTimeout(() => sync('change'), 2500); }
  };
  const rawRemove = Storage.prototype.removeItem;
  Storage.prototype.removeItem = function (k) {
    rawRemove.call(this, k);
    if (this === ls && KEYS.includes(k) && ls.getItem(TOKEN)) { clearTimeout(timer); timer = setTimeout(() => sync('change'), 2500); }
  };
  window.gtaSyncSoon = () => { if (ls.getItem(TOKEN)) { clearTimeout(timer); timer = setTimeout(() => sync('profiles'), 1500); } };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') sync('visible');
    else if (timer) { clearTimeout(timer); timer = null; sync('hide'); }
  });

  // ---------- panel ----------
  function status(msg) {
    const el = document.getElementById('sync-status'); if (!el) return;
    const on = !!ls.getItem(TOKEN), last = ls.getItem(LAST);
    el.textContent = msg || (on
      ? '✅ Włączona' + (last ? ' · ostatnio ' + new Date(last).toLocaleString('pl-PL', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : '')
      : 'Wyłączona: postęp jest tylko na tym urządzeniu.');
    document.getElementById('sync-on').hidden = on;
    document.getElementById('sync-now').hidden = !on;
    document.getElementById('sync-off').hidden = !on;
  }
  function initPanel() {
    document.getElementById('sync-on').onclick = () => {
      const t = (prompt('Wklej token z GitHuba (zaczyna się od ghp_ albo github_pat_):') || '').trim();
      if (!t) return;
      rawSet.call(ls, TOKEN, t);
      rawRemove.call(ls, GIST);
      sync('enable');
    };
    document.getElementById('sync-now').onclick = () => sync('button');
    document.getElementById('sync-off').onclick = () => {
      if (!confirm('Wyłączyć synchronizację na tym urządzeniu? Postęp tutaj zostaje.')) return;
      [TOKEN, GIST, BASE, LAST].forEach(k => rawRemove.call(ls, k));
      status();
    };
    status();
    sync('load');
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initPanel); else initPanel();
})();
