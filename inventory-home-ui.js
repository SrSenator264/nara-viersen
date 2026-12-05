'use strict';
// «Start» in inventory-foundation.html (Tab overview): zwei Kacheln (was fehlt · Belege zum Prüfen) + Bestellliste je Lieferant.
// Nur Lesen: holt /api/admin-data und /api/doc-router/inbox, ändert nichts. Rechnen: inventory-home.js.
(() => {
  const H = window.InventoryHome, panel = document.getElementById('overview');
  if (!H || !panel) return;
  const L = {
    tab: { de: 'Start', ar: 'الرئيسية', en: 'Home' },
    lowT: { de: 'Fehlt bald', ar: 'لازم ننتبه', en: 'Running low' },
    lowS: { de: 'Artikel leer oder unter Mindestbestand', ar: 'أصناف خلصت أو قربت تخلص', en: 'items out or below minimum' },
    lowA: { de: 'Zutaten ansehen →', ar: 'شوف الأصناف ←', en: 'See items →' },
    revT: { de: 'Wartet auf dich', ar: 'بدها نظرة منك', en: 'Waiting for you' },
    revS: { de: 'Belege angekommen, noch nicht geprüft', ar: 'فواتير وصلت ولسا ما حدا تأكد منها', en: 'documents in, not checked yet' },
    revA: { de: 'Belege öffnen →', ar: 'افتح الفواتير ←', en: 'Open documents →' },
    order: { de: 'Bestellliste', ar: 'قائمة الطلب', en: 'Order list' },
    orderH: { de: 'Automatisch aus allem, was fehlt — je Lieferant', ar: 'جاهزة لحالها من الأصناف الناقصة، مقسّمة حسب المورد', en: 'Built from everything running low — by supplier' },
    noSup: { de: 'Ohne Lieferant', ar: 'بدون مورد', en: 'No supplier' },
    noSupH: { de: 'Für diese Artikel ist kein Lieferantenartikel mit Gebinde hinterlegt.', ar: 'هالأصناف ما إلها مورد أو كرتونة معروفة.', en: 'These items have no supplier article with a pack size.' },
    have: { de: 'Da: {q}', ar: 'عنا: {q}', en: 'Have: {q}' },
    buy: { de: 'Bestellen: {q}', ar: 'اطلب {q}', en: 'Order {q}' },
    out: { de: 'leer', ar: 'خلص', en: 'out' }, low: { de: 'wenig', ar: 'قرب يخلص', en: 'low' },
    copy: { de: 'Bestellung kopieren', ar: 'انسخ الطلبية', en: 'Copy order' },
    copied: { de: 'Kopiert ✓ — beim Lieferanten einfügen', ar: 'انتسخت ✓ — الصقها للمورد', en: 'Copied ✓ — paste it to the supplier' },
    copyFail: { de: 'Kopieren ging nicht', ar: 'ما زبط النسخ', en: 'Copy failed' },
    allGood: { de: 'Alles da — nichts zu bestellen.', ar: 'كلشي متوفر، ما في شي لازم ينطلب.', en: 'Everything in stock — nothing to order.' },
    empty: { de: 'Noch keine Zutaten angelegt.', ar: 'ما في أصناف لسا.', en: 'No items yet.' },
    fail: { de: 'Daten konnten nicht geladen werden.', ar: 'ما قدرنا نجيب البيانات.', en: 'Could not load data.' },
    lessHalf: { de: 'unter ½', ar: 'أقل من ½', en: 'under ½' },
  };
  const PACK = {
    Flasche: { ar: 'قنينة', en: 'bottle' }, Packung: { ar: 'باكيت', en: 'pack' }, Karton: { ar: 'كرتونة', en: 'box' }, 'Stück': { ar: 'قطعة', en: 'piece' },
    Beutel: { ar: 'كيس', en: 'bag' }, Eimer: { ar: 'سطل', en: 'bucket' }, Kanister: { ar: 'جالون', en: 'canister' }, Sonstiges: { ar: 'عبوة', en: 'unit' },
  };
  const PIECE = { de: 'Stk', ar: 'حبة', en: 'pcs' };
  const lang = () => { const l = String((window.NARA_I18N && window.NARA_I18N.language) || localStorage.getItem('nara.language') || document.documentElement.lang || 'de').slice(0, 2); return ['de', 'ar', 'en'].includes(l) ? l : 'de'; };
  const t = (k, v) => String((L[k] && (L[k][lang()] || L[k].de)) || k).replace(/\{(\w+)\}/g, (_, x) => v && v[x] != null ? v[x] : '');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const numTxt = n => lang() === 'de' ? String(n).replace('.', ',') : String(n);
  const halfTxt = n => { const w = Math.floor(n), h = n - w > 0; return (w > 0 ? String(w) : '') + (h ? '½' : '') || '0'; };
  const packName = u => lang() === 'de' ? u : (PACK[u] && PACK[u][lang()]) || u;
  const baseTxt = b => numTxt(b.value) + ' ' + (b.unit === 'piece' ? PIECE[lang()] : b.unit);
  const haveTxt = l => l.packageUnit && l.have.packs != null ? (l.have.tiny ? t('lessHalf') : halfTxt(l.have.packs)) + ' ' + packName(l.packageUnit) + ' (' + baseTxt(l.have.base) + ')' : baseTxt(l.have.base);
  const orderTxt = l => l.order.packs != null ? l.order.packs + ' ' + packName(l.packageUnit) : baseTxt(l.order.base);

  if (!document.getElementById('ih-style')) {
    const st = document.createElement('style'); st.id = 'ih-style';
    st.textContent = '#inv-home{display:grid;gap:16px;margin:12px 0}#inv-home .ih-tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:14px}'
      + '#inv-home .ih-tile{display:flex;flex-direction:column;align-items:flex-start;gap:6px;text-align:start;padding:18px;border:1px solid #e6dfcc;border-radius:16px;background:#fff;cursor:pointer;font:inherit;color:#17202a}#inv-home .ih-tile:hover{border-color:#17202a}'
      + '#inv-home .ih-tile b{font-size:1rem}#inv-home .ih-n{font-size:2.4rem;font-weight:800;line-height:1.1}#inv-home .ih-sub{color:#4c5360}#inv-home .ih-go{color:#b8340e;font-weight:700}'
      + '#inv-home .ih-warn b{color:#7a4200}#inv-home .ih-rev b{color:#b8340e}#inv-home .ih-card{padding:20px;border:1px solid #e6dfcc;border-radius:16px;background:#fff}'
      + '#inv-home h2{margin:0;font-size:1.35rem}#inv-home .ih-mute{color:#5d6470;font-size:.92rem}#inv-home .ih-grp{border-top:1px solid #efe9da;margin-top:14px;padding-top:14px}'
      + '#inv-home .ih-gh{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px}#inv-home .ih-gh h3{margin:0;font-size:1.1rem}'
      + '#inv-home .ih-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px 14px;padding:9px 0;border-bottom:1px dashed #efe9da}#inv-home .ih-name{flex:1 1 180px;font-weight:700}'
      + '#inv-home .ih-pill{font-size:.78rem;font-weight:700;border-radius:99px;padding:1px 9px}#inv-home .ih-pill.OUT{background:#fbe0dc;color:#9b1f17}#inv-home .ih-pill.LOW{background:#fcebcc;color:#6a3900}'
      + '#inv-home .ih-buy{font-weight:800;padding:3px 10px;border-radius:9px;background:#f6f2e8}#inv-home .ih-copy{min-height:40px;border-radius:10px;padding:4px 14px;border:1.5px solid #e2dac6;background:#fff;font:inherit;cursor:pointer}'
      + '#inv-home .ih-ok{color:#1d5e34;font-weight:700;padding:10px 0}';
    document.head.appendChild(st);
  }

  const box = document.createElement('div'); box.id = 'inv-home';
  panel.prepend(box);
  [...panel.children].forEach(el => { if (el !== box) el.style.display = 'none'; }); // alte «Übersicht»-Karte (#summary bleibt im DOM für inventory-foundation.js)
  let HOME = null, PENDING = null, failed = false, copied = null;

  function setTabLabel() { const b = document.querySelector('[data-tab="overview"]'); if (b) b.textContent = t('tab'); }

  function draw() {
    setTabLabel();
    if (failed && !HOME) { box.innerHTML = '<div class="ih-card ih-mute">' + esc(t('fail')) + '</div>'; return; }
    if (!HOME) { box.innerHTML = ''; return; }
    const tiles = '<div class="ih-tiles">'
      + '<button type="button" class="ih-tile ih-warn" data-ih="low"><b>' + esc(t('lowT')) + '</b><span class="ih-n">' + HOME.lowCount + '</span><span class="ih-sub">' + esc(t('lowS')) + '</span><span class="ih-go">' + esc(t('lowA')) + '</span></button>'
      + (PENDING == null ? '' : '<button type="button" class="ih-tile ih-rev" data-ih="rev"><b>' + esc(t('revT')) + '</b><span class="ih-n">' + PENDING + '</span><span class="ih-sub">' + esc(t('revS')) + '</span><span class="ih-go">' + esc(t('revA')) + '</span></button>')
      + '</div>';
    let body;
    if (HOME.empty) body = '<p class="ih-mute">' + esc(t('empty')) + '</p>';
    else if (!HOME.groups.length) body = '<p class="ih-ok">' + esc(t('allGood')) + '</p>';
    else body = HOME.groups.map((g, gi) => '<div class="ih-grp"><div class="ih-gh"><h3>' + esc(g.supplierName || t('noSup')) + '</h3>'
      + '<button type="button" class="ih-copy" data-ih-copy="' + gi + '">' + esc(copied === gi ? t('copied') : t('copy')) + '</button></div>'
      + (g.supplierId ? '' : '<p class="ih-mute">' + esc(t('noSupH')) + '</p>')
      + g.lines.map(l => '<div class="ih-row"><span class="ih-name">' + esc(l.name) + '</span><span class="ih-pill ' + l.status + '">' + esc(t(l.status === 'OUT' ? 'out' : 'low')) + '</span>'
        + '<span class="ih-mute">' + esc(t('have', { q: haveTxt(l) })) + '</span><span class="ih-buy">' + esc(t('buy', { q: orderTxt(l) })) + '</span></div>').join('')
      + '</div>').join('');
    box.innerHTML = tiles + '<section class="ih-card"><h2>' + esc(t('order')) + '</h2><div class="ih-mute">' + esc(t('orderH')) + '</div>' + body + '</section>';
  }

  async function copyText(txt) {
    try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(txt); return true; } } catch (e) { /* Fallback */ }
    const ta = document.createElement('textarea'); ta.value = txt; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove(); return ok;
  }

  box.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.ih === 'low') { const tab = document.querySelector('[data-tab="items"]'); if (tab) tab.click(); return; }
    if (b.dataset.ih === 'rev') { location.hash = 'invoices'; return; }
    if (b.dataset.ihCopy != null) {
      const gi = Number(b.dataset.ihCopy), g = HOME && HOME.groups[gi]; if (!g) return;
      const ok = await copyText(H.orderText(g));
      if (ok) { copied = gi; draw(); } else b.textContent = t('copyFail');
    }
  });

  async function load() {
    try {
      const r = await fetch('/api/admin-data', { cache: 'no-store' });
      if (!r.ok) throw new Error(String(r.status));
      HOME = H.buildHome(await r.json()); failed = false;
    } catch (e) { failed = true; }
    try {
      const r = await fetch('/api/doc-router/inbox?ts=' + Date.now(), { cache: 'no-store' });
      PENDING = r.ok ? Number((await r.json()).pending) || 0 : null; // 401/403: kein Zugriff → Kachel weg
    } catch (e) { PENDING = null; }
    copied = null; draw();
  }

  document.addEventListener('doc-router-updated', e => { if (PENDING != null && e.detail && e.detail.pending != null) { PENDING = Number(e.detail.pending) || 0; draw(); } });
  window.addEventListener('nara-language-changed', () => setTimeout(draw, 0));
  document.addEventListener('click', e => { if (e.target.closest('[data-tab="overview"]')) load(); });
  window.addEventListener('hashchange', () => { if (!location.hash || location.hash === '#overview') load(); });
  setTabLabel();
  load();
})();
