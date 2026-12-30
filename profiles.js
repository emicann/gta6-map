// Profiles: each person on this device keeps their own progress, route, reminder and sync settings.
// The live keys always hold the active profile; the others wait under "gta6-p:<id>:<key>".
// Loaded before sync.js on purpose: the original Storage methods are taken here, so switching
// profiles never triggers a sync (that would push one person's state into another's gist).
(() => {
  const ls = localStorage;
  const rawSet = Storage.prototype.setItem, rawRemove = Storage.prototype.removeItem, rawGet = Storage.prototype.getItem;
  const get = k => rawGet.call(ls, k), set = (k, v) => rawSet.call(ls, k, v), del = k => rawRemove.call(ls, k);
  const META = 'gta6-profiles-v1';
  // per-person keys; layout preferences (panel sections, labels, filters) stay shared
  const PERSONAL = /^gta6-(buildings-|visited-v1|[a-z]+-found-v1|[a-z]+-miss-v1|route-v1|save-reminder-v1|sync-)/;
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let meta;
  try { meta = JSON.parse(get(META)); } catch (e) {}
  if (!meta || !Array.isArray(meta.list) || !meta.list.length) meta = { active: 'p1', list: [{ id: 'p1', name: 'Główny' }] };
  const saveMeta = () => set(META, JSON.stringify(meta));
  saveMeta();
  const active = () => meta.list.find(p => p.id === meta.active) || meta.list[0];
  const liveKeys = () => { const out = []; for (let i = 0; i < ls.length; i++) { const k = ls.key(i); if (PERSONAL.test(k)) out.push(k); } return out; };
  const storedKeys = id => { const pre = `gta6-p:${id}:`, out = []; for (let i = 0; i < ls.length; i++) { const k = ls.key(i); if (k.startsWith(pre)) out.push(k.slice(pre.length)); } return out; };

  function switchTo(id) {
    if (id === meta.active || !meta.list.some(p => p.id === id)) return;
    const from = meta.active;
    // the sync token goes first, so nothing below looks like a change worth syncing
    const keys = liveKeys().sort((a, b) => (b === 'gta6-sync-token') - (a === 'gta6-sync-token'));
    keys.forEach(k => { set(`gta6-p:${from}:${k}`, get(k)); });
    keys.forEach(k => del(k));
    storedKeys(id).filter(k => k !== 'gta6-sync-token').concat(storedKeys(id).filter(k => k === 'gta6-sync-token')).forEach(k => {
      set(k, get(`gta6-p:${id}:${k}`)); del(`gta6-p:${id}:${k}`);
    });
    meta.active = id; saveMeta();
    location.reload();
  }
  function add() {
    const name = (prompt('Nazwa nowego profilu (np. imię):', '') || '').trim().slice(0, 30);
    if (!name) return;
    const id = 'p' + Date.now().toString(36);
    meta.list.push({ id, name }); saveMeta();
    if (confirm(`Profil „${name}” jest gotowy, z czystym stanem. Przełączyć na niego teraz?`)) switchTo(id); else render();
  }
  function rename(id) {
    const p = meta.list.find(p => p.id === id); if (!p) return;
    const name = (prompt('Nowa nazwa profilu:', p.name) || '').trim().slice(0, 30);
    if (name) { p.name = name; saveMeta(); render(); }
  }
  function remove(id) {
    const p = meta.list.find(p => p.id === id); if (!p || id === meta.active) return;
    if (!confirm(`Usunąć profil „${p.name}” razem z jego postępami na tym urządzeniu? Tego nie da się cofnąć.`)) return;
    storedKeys(id).forEach(k => del(`gta6-p:${id}:${k}`));
    meta.list = meta.list.filter(x => x.id !== id); saveMeta(); render();
  }

  function render() {
    const chip = document.getElementById('profile-chip');
    if (chip) chip.textContent = '👤 ' + active().name;
    const box = document.getElementById('profiles'); if (!box) return;
    box.innerHTML = meta.list.map(p => `<div class="pf-row${p.id === meta.active ? ' on' : ''}">
        <button class="pf-use" data-id="${p.id}">${p.id === meta.active ? '● ' : '○ '}${esc(p.name)}${p.id === meta.active ? ' <small>(teraz)</small>' : ''}</button>
        <button class="pf-ren" data-id="${p.id}" title="Zmień nazwę">✏️</button>
        ${p.id === meta.active ? '' : `<button class="pf-del" data-id="${p.id}" title="Usuń">🗑️</button>`}
      </div>`).join('') + `<button class="pf-add">＋ Dodaj profil</button>
      <p class="hint">Każdy profil ma osobno: budynki, znajdźki, „nie ma tu tego”, trasę, przypomnienie o zapisie i synchronizację. Nowy profil zaczyna z czystym stanem. Synchronizację każda osoba włącza u siebie, swoim tokenem.</p>`;
    box.querySelectorAll('.pf-use').forEach(b => b.onclick = () => switchTo(b.dataset.id));
    box.querySelectorAll('.pf-ren').forEach(b => b.onclick = () => rename(b.dataset.id));
    box.querySelectorAll('.pf-del').forEach(b => b.onclick = () => remove(b.dataset.id));
    box.querySelector('.pf-add').onclick = add;
  }
  window.gtaProfile = () => active().name;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', render); else render();
  document.addEventListener('click', e => { if (e.target.closest('#profile-chip')) { const s = document.querySelector('[data-fold="profiles"]'); if (s) { s.classList.remove('closed'); s.scrollIntoView({ block: 'start', behavior: 'smooth' }); } } });
})();
