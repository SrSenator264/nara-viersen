'use strict';
// flamo-ui.js — Seitenübergänge für alle internen Seiten (Aussehen dazu: flamo-ui.css).
// Wird vom Server eingefügt (server-auth.js → injectUi), nicht per Hand.
//   • Richtung: vorwärts / zurück (data-nav am <html>), Arabisch läuft gespiegelt
//   • Vorladen: Seite wird schon geholt, wenn die Maus auf dem Link steht (nur HTML, keine API)
//   • Ladebalken oben, wenn eine Seite länger braucht
//   • Nach einem Update: offene Seiten laden sich selbst neu, sobald niemand darin arbeitet (sonst Knopf unten)
// Alte Browser ohne View Transitions wechseln die Seite wie früher.
(function () {
  if (window.__FLAMO_UI__) return;
  window.__FLAMO_UI__ = true;
  const MY_VERSION = (document.currentScript && document.currentScript.dataset.v) || '';
  const root = document.documentElement;

  // ── Richtung des Übergangs ──
  function direction(act) {
    if (!act || !act.from || !act.entry) return 'fwd';
    return act.navigationType === 'traverse' && act.entry.index < act.from.index ? 'back' : 'fwd';
  }
  function mark(e, act) {
    if (!e.viewTransition) return;
    root.dataset.nav = direction(act);
    const clear = () => { delete root.dataset.nav; };
    e.viewTransition.finished.then(clear, clear);
  }
  window.addEventListener('pageswap', e => mark(e, e.activation));
  window.addEventListener('pagereveal', e => mark(e, window.navigation && navigation.activation));

  // ── Vorladen beim Draufzeigen ──
  try {
    if (window.HTMLScriptElement && HTMLScriptElement.supports && HTMLScriptElement.supports('speculationrules')) {
      const s = document.createElement('script');
      s.type = 'speculationrules';
      s.textContent = JSON.stringify({ prefetch: [{
        where: { and: [{ href_matches: '/*.html' }, { not: { href_matches: '/web-prototype/*' } }, { not: { selector_matches: '[download],[target=_blank]' } }] },
        eagerness: 'moderate',
      }] });
      document.head.appendChild(s);
    }
  } catch (e) { /* ohne Vorladen geht es auch */ }

  // ── Ladebalken (erst nach 200 ms, damit schnelle Wechsel ruhig bleiben) ──
  let timer = 0, stop = 0;
  function idle() { clearTimeout(timer); clearTimeout(stop); root.classList.remove('fu-loading'); }
  function busy() { idle(); timer = setTimeout(() => root.classList.add('fu-loading'), 200); stop = setTimeout(idle, 8000); }
  if (window.navigation && navigation.addEventListener) {
    navigation.addEventListener('navigate', e => {
      if (e.hashChange || e.downloadRequest != null || !e.destination || e.destination.sameDocument) return;
      try { if (/\.html$/.test(new URL(e.destination.url).pathname)) busy(); } catch (x) { /* ignore */ }
    });
    navigation.addEventListener('navigateerror', idle);
  }
  window.addEventListener('pageshow', idle);

  // ── Neue Version auf dem Server → offene Seite neu laden ──
  // Nie mitten in der Arbeit: offene Bestellung, offener Dialog, getippter Text, laufendes Speichern → nur Knopf zeigen.
  if (!MY_VERSION) return;
  const PAGE = root.dataset.page || '', KEY = 'flamo-reloaded-for', MIN = 60000;
  const SCREENS = ['kasse', 'kitchen', 'reception', 'live-orders', 'dispatch', 'nara-app']; // laufen den ganzen Tag
  const CHATS = ['manager', 'accounting-agent'];                                         // Verlauf steht nur in der Seite
  const quiet = CHATS.includes(PAGE) ? Infinity : SCREENS.includes(PAGE) ? MIN : 10 * MIN;
  const TX = { de: 'Neue Version – jetzt laden', ar: 'في نسخة جديدة – حدّث الصفحة', en: 'New version – reload now' };
  const typed = new Set();
  let used = Date.now(), writes = 0, fresh = '', box = null;

  const touch = e => { if (e.isTrusted) used = Date.now(); };
  for (const ev of ['pointerdown', 'keydown', 'wheel', 'touchstart']) window.addEventListener(ev, touch, { capture: true, passive: true });
  window.addEventListener('input', e => { touch(e); if (e.isTrusted && e.target && 'value' in e.target) typed.add(e.target); }, true);

  // laufende Schreib-Anfragen zählen (Antwort bleibt unverändert)
  const send = window.fetch;
  window.fetch = function (input, init) {
    const p = send.apply(this, arguments);
    const m = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
    if (m !== 'GET' && m !== 'HEAD') { writes++; const done = () => { writes--; }; p.then(done, done); }
    return p;
  };

  function openOrder() {
    if (PAGE !== 'kasse') return false;
    try { // Kasse im Speicher und gespeicherter Stand (falls sie noch lädt)
      const k = window.NARA_LEGACY_KASSE_STATE;
      return [].concat(k ? k.getOrders() : [], JSON.parse(localStorage.getItem('nara-kasse-orders') || '[]')).some(o => o && Array.isArray(o.cart) && o.cart.length > 0 && !['COMPLETED', 'CANCELLED', 'STORNIERT'].includes(String(o.status || 'OPEN')));
    } catch (e) { return true; }
  }
  const seen = el => !!(el && el.isConnected && el.getClientRects().length);
  function working() {
    if (writes > 0 || Date.now() - used < quiet || openOrder()) return true;
    if ([...document.querySelectorAll('dialog[open],[aria-modal=true]')].some(seen)) return true;
    return [...typed].some(el => seen(el) && String(el.value || '') !== '');
  }
  function reload() { try { sessionStorage.setItem(KEY, fresh); } catch (e) { /* ignore */ } location.reload(); }
  function offer() {
    if (box || !document.body) return;
    box = document.createElement('button');
    box.type = 'button'; box.className = 'fu-new';
    const l = window.NARA_LANG ? NARA_LANG.get() : root.lang;
    box.textContent = '🔄 ' + (TX[l] || TX.de);
    box.onclick = reload;
    document.body.appendChild(box);
  }
  function act() {
    if (!fresh) return;
    let before = ''; try { before = sessionStorage.getItem(KEY) || ''; } catch (e) { /* ignore */ }
    if (before !== fresh && !working()) return reload(); // pro Version höchstens einmal von selbst
    offer();
  }
  async function look() {
    try {
      const r = await send.call(window, '/api/health', { cache: 'no-store' });
      const j = r.ok ? await r.json() : null;
      if (!j || !j.ok || !j.version) return;
      fresh = j.version === MY_VERSION ? '' : j.version;
      if (!fresh && box) { box.remove(); box = null; }
    } catch (e) { /* Server startet gerade neu */ }
  }
  setInterval(() => look().then(act), MIN);
  setInterval(act, 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) look().then(act); });
})();
