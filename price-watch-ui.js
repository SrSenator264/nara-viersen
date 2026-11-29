'use strict';
// Hinweis «Preis gestiegen ≥ 10 %» in der Rechnungs-Prüfmaske (inventory-foundation). Liest nur die Felder, ändert nichts.
(() => {
  const L = {
    head: { de: '📈 Preis gestiegen (≥ {t} % gegenüber letztem Einkauf)', ar: '📈 السعر ارتفع (≥ {t}% عن آخر شراء)', en: '📈 Price went up (≥ {t} % vs. last purchase)' },
    line: { de: '{n}: {o} → {p}{u} (+{x} %) · letzter Preis {d}', ar: '{n}: {o} ← {p}{u} (+{x}%) · آخر سعر {d}', en: '{n}: {o} → {p}{u} (+{x} %) · last price {d}' },
    pack: { de: '/Gebinde', ar: '/عبوة', en: '/pack' },
  };
  const lang = () => { const l = String(document.documentElement.lang || localStorage.getItem('nara.language') || 'de').slice(0, 2); return ['de', 'ar', 'en'].includes(l) ? l : 'de'; };
  const t = (k, v) => String(L[k][lang()] || L[k].de).replace(/\{(\w+)\}/g, (_, x) => v && v[x] != null ? v[x] : '');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const eur = n => new Intl.NumberFormat(lang() === 'ar' ? 'ar' : lang() === 'en' ? 'en-GB' : 'de-DE', { style: 'currency', currency: 'EUR' }).format(n);
  const day = s => { try { return new Intl.DateTimeFormat(lang() === 'ar' ? 'ar' : lang() === 'en' ? 'en-GB' : 'de-DE', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(s + 'T00:00:00Z')); } catch (e) { return s; } };
  let timer = null, last = '', alerts = [], threshold = 10;

  const val = (root, name) => { const el = root.querySelector('[name="' + name + '"]'); return el ? el.value : ''; };
  function collect() {
    const lines = document.getElementById('review-lines'); if (!lines) return null;
    const form = document.getElementById('review-form'), sup = document.getElementById('review-supplier-select');
    return { supplierId: sup ? sup.value : null, invoiceDate: form ? val(form, 'invoiceDate') : '', invoiceNumber: form ? val(form, 'invoiceNumber') : '',
      lineItems: [...lines.querySelectorAll('tr')].map(tr => ({ inventoryItemId: val(tr, 'inventoryItemId'), code: val(tr, 'code'), description: val(tr, 'description'), unitPrice: val(tr, 'unitPrice'), packageContent: val(tr, 'packageContent'), packageContentUnit: val(tr, 'packageContentUnit'), packageUnit: val(tr, 'packageUnit') })) };
  }
  function draw() {
    const lines = document.getElementById('review-lines'); if (!lines) return;
    let box = document.getElementById('pw-banner');
    if (!alerts.length) { if (box) box.remove(); return; }
    if (!box) { box = document.createElement('div'); box.id = 'pw-banner'; box.setAttribute('role', 'status'); box.style.cssText = 'margin:10px 0;padding:10px 14px;border-radius:12px;background:#fff4e5;border:1px solid #f0b35a;color:#7a4a00'; const tbl = lines.closest('table') || lines; tbl.parentNode.insertBefore(box, tbl); }
    box.innerHTML = '<b>' + esc(t('head', { t: threshold })) + '</b><ul style="margin:6px 0 0;padding-inline-start:18px">' + alerts.map(a => {
      const big = a.kind === 'BASE' && a.baseUnit !== 'piece', o = big ? a.oldPrice * 1000 : a.oldPrice, p = big ? a.newPrice * 1000 : a.newPrice;
      const u = a.kind === 'BASE' ? (a.baseUnit === 'g' ? '/kg' : a.baseUnit === 'ml' ? '/l' : '/Stk') : t('pack');
      return '<li>' + esc(t('line', { n: a.itemName, o: eur(o), p: eur(p), u, x: a.pct, d: day(a.oldDate) })) + '</li>';
    }).join('') + '</ul>';
  }
  async function check() {
    const inv = collect(); if (!inv) { alerts = []; return; }
    const key = JSON.stringify(inv); if (key === last) return; last = key;
    if (!inv.lineItems.some(l => Number(l.unitPrice) > 0)) { alerts = []; draw(); return; }
    try { const r = await fetch('/api/accounting/price-check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ invoice: inv }) }); if (!r.ok) return; const j = await r.json(); alerts = j.alerts || []; threshold = j.threshold || 10; } catch (e) { return; }
    draw();
  }
  const soon = () => { clearTimeout(timer); timer = setTimeout(check, 700); };
  document.addEventListener('input', e => { if (e.target.closest && e.target.closest('#review-lines,#review-form')) soon(); }, true);
  document.addEventListener('change', e => { if (e.target.closest && e.target.closest('#review-lines,#review-form,#review-supplier-select')) soon(); }, true);
  new MutationObserver(() => { if (document.getElementById('review-lines')) soon(); }).observe(document.body, { childList: true, subtree: true });
  new MutationObserver(() => draw()).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
})();
