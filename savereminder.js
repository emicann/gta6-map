// "Save your game" reminder: every 40 or 60 minutes while the map is open.
// Time is kept as a timestamp, so a tab that slept in the background catches up when it wakes.
(() => {
  const KEY = 'gta6-save-reminder-v1';
  let st = { every: 0, last: Date.now(), snooze: 0 };
  try { st = Object.assign(st, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} };
  const box = document.createElement('div');
  box.className = 'save-pop'; box.hidden = true; box.setAttribute('role', 'alertdialog');
  box.innerHTML = `<div class="sv-icon">💾</div><div class="sv-text"><b>Zapisz grę!</b><span class="sv-sub"></span></div>
    <div class="sv-btns"><button class="sv-ok">Zapisane ✓</button><button class="sv-later">Za 10 min</button></div>`;
  document.body.appendChild(box);
  let audio;
  function beep() {
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      [0, .18].forEach(t => { const o = audio.createOscillator(), g = audio.createGain();
        o.frequency.value = 880; g.gain.setValueAtTime(.0001, audio.currentTime + t);
        g.gain.exponentialRampToValueAtTime(.25, audio.currentTime + t + .02); g.gain.exponentialRampToValueAtTime(.0001, audio.currentTime + t + .15);
        o.connect(g).connect(audio.destination); o.start(audio.currentTime + t); o.stop(audio.currentTime + t + .16); });
    } catch (e) {}
    if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
  }
  const due = () => st.every && Date.now() >= (st.snooze || st.last + st.every * 60000);
  function check() {
    if (!due() || !box.hidden) return;
    const mins = Math.round((Date.now() - st.last) / 60000);
    box.querySelector('.sv-sub').textContent = `Ostatni zapis ${mins >= 60 ? Math.floor(mins / 60) + ' h ' + (mins % 60) + ' min' : mins + ' min'} temu.`;
    box.hidden = false; beep();
  }
  box.querySelector('.sv-ok').onclick = () => { st.last = Date.now(); st.snooze = 0; save(); box.hidden = true; render(); };
  box.querySelector('.sv-later').onclick = () => { st.snooze = Date.now() + 10 * 60000; save(); box.hidden = true; render(); };
  setInterval(check, 20000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  // the first tap anywhere unlocks sound on iPhone
  document.addEventListener('pointerdown', () => { try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); } catch (e) {} }, { once: true });

  // ---------- panel ----------
  function render() {
    const sec = document.querySelector('[data-fold="save"]'); if (!sec) return;
    sec.classList.toggle('off', !st.every);
    sec.querySelector('.fold-show').checked = !!st.every;
    sec.querySelectorAll('.sv-opt').forEach(b => b.classList.toggle('on', +b.dataset.m === st.every));
    const next = st.every ? new Date(st.snooze || st.last + st.every * 60000) : null;
    sec.querySelector('.sv-next').textContent = next ? `Następne przypomnienie około ${next.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}.` : 'Wyłączone.';
    sec.querySelector('.fold-btn b').textContent = st.every ? `co ${st.every} min` : '';
  }
  function set(m) { st.every = m; st.last = Date.now(); st.snooze = 0; save(); render(); }
  function init() {
    const sec = document.querySelector('[data-fold="save"]'); if (!sec) return;
    sec.querySelectorAll('.sv-opt').forEach(b => b.onclick = () => set(+b.dataset.m));
    sec.querySelector('.fold-show').onchange = e => set(e.target.checked ? (st.every || 60) : 0);
    sec.querySelector('.sv-now').onclick = () => { st.last = Date.now(); st.snooze = 0; save(); render(); };
    render(); check();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
