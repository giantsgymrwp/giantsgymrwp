// "Update available, tap to refresh": shown when a newer version of the app has been published
// while this one is open. Never refreshes by itself, so nothing half-typed is lost.
(() => {
  const APP = /member/.test(document.currentScript?.dataset.app || '') ? 'member' : 'staff';
  const EVERY = 10 * 60e3, GAP = 60e3, LATER = 60 * 60e3;
  let mine = null, last = 0, quiet = 0;
  const latest = async () => {
    try { const r = await fetch('version.json', { cache: 'no-store' }); return r.ok ? (await r.json())[APP] || null : null; } catch (_) { return null; }
  };
  function show() {
    if (document.getElementById('upd-bar')) return;
    const el = document.createElement('div');
    el.id = 'upd-bar'; el.setAttribute('role', 'status');
    el.innerHTML = `<button type="button" class="upd-go">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-.6 4M20 4v7h-7"/></svg>
        <span><b>Update available</b><small>Tap to refresh</small></span></button>
      <button type="button" class="upd-x" aria-label="Later">✕</button>`;
    el.querySelector('.upd-go').addEventListener('click', e => { e.currentTarget.disabled = true; el.querySelector('small').textContent = 'Refreshing…'; location.reload(); });
    el.querySelector('.upd-x').addEventListener('click', () => { quiet = Date.now() + LATER; el.remove(); });
    document.body.appendChild(el);
  }
  async function check() {
    if (document.visibilityState !== 'visible' || Date.now() - last < GAP) return;
    last = Date.now();
    const v = await latest();
    if (!v) return;
    if (!mine) { mine = v; return; }
    if (v !== mine) { if (Date.now() >= quiet) show(); }
    else document.getElementById('upd-bar')?.remove();
  }
  check();
  setInterval(check, EVERY);
  document.addEventListener('visibilitychange', check);
  window.addEventListener('online', check);
})();
