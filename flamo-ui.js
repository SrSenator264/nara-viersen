'use strict';
// flamo-ui.js — Seitenübergänge für alle internen Seiten (Aussehen dazu: flamo-ui.css).
// Wird vom Server eingefügt (server-auth.js → injectUi), nicht per Hand.
//   • Richtung: vorwärts / zurück (data-nav am <html>), Arabisch läuft gespiegelt
//   • Vorladen: Seite wird schon geholt, wenn die Maus auf dem Link steht (nur HTML, keine API)
//   • Ladebalken oben, wenn eine Seite länger braucht
// Alte Browser ohne View Transitions wechseln die Seite wie früher.
(function () {
  if (window.__FLAMO_UI__) return;
  window.__FLAMO_UI__ = true;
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
})();
