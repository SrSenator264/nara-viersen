'use strict';
// Tab «📦 Lager» in inventory-foundation.html — erste Seite im Lager: Kacheln (leer / wenig / nicht gezählt / Wert),
// große Karten mit Emoji, Suche, Filter. NUR LESEN (GET /api/inventory/stock-screen).
// Läuft VOR inventory-foundation.js, damit dessen Tab-Logik den neuen Tab mit übernimmt.
(() => {
  const L = {
    tab: { de: '📦 Lager', ar: '📦 المخزون', en: '📦 Stock' },
    title: { de: '📦 Lager', ar: '📦 المخزون', en: '📦 Stock' },
    t_OUT: { de: 'leer', ar: 'خالص', en: 'out' }, t_LOW: { de: 'wenig', ar: 'قليل', en: 'low' },
    t_UNCOUNTED: { de: 'nicht gezählt', ar: 'لسا ما انعدّ', en: 'not counted' }, t_VALUE: { de: 'Lagerwert', ar: 'قيمة المخزون', en: 'stock value' },
    valueNote: { de: '{n} Artikel ohne Preis nicht drin', ar: '{n} صنف بدون سعر مو محسوبين', en: '{n} items without price not included' },
    all: { de: 'Alle', ar: 'الكل', en: 'All' },
    search: { de: '🔎 Suchen: Pommes, Cola…', ar: '🔎 دوّر: Pommes، Cola…', en: '🔎 Search: fries, cola…' },
    s_OUT: { de: '🔴 leer', ar: '🔴 خالص', en: '🔴 out' }, s_LOW: { de: '🟠 wenig', ar: '🟠 قليل', en: '🟠 low' },
    s_OK: { de: '🟢 ok', ar: '🟢 تمام', en: '🟢 ok' }, s_UNCOUNTED: { de: '❓ nicht gezählt', ar: '❓ لسا ما انعدّ', en: '❓ not counted' },
    neg: { de: '⚠️ Bestand war unter 0', ar: '⚠️ المخزون كان تحت الصفر', en: '⚠️ stock was below 0' },
    lastIn: { de: '📦 zuletzt rein {d}', ar: '📦 آخر إدخال {d}', en: '📦 last in {d}' },
    min: { de: 'Mindestbestand', ar: 'الحد الأدنى', en: 'Minimum' }, price: { de: 'Letzter Preis', ar: 'آخر سعر', en: 'Last price' },
    value: { de: 'Wert', ar: 'القيمة', en: 'Value' }, moves: { de: 'Letzte Bewegungen', ar: 'آخر الحركات', en: 'Last movements' },
    noMoves: { de: 'Noch keine Bewegungen', ar: 'لسا ما في حركات', en: 'No movements yet' },
    empty: { de: 'Nichts gefunden', ar: 'ما في شي', en: 'Nothing found' },
    noItems: { de: 'Noch keine Artikel — im Tab «🃏 Neue Karten» übernehmen.', ar: 'لسا ما في أصناف — اعتمدها من تبويب «🃏 بطاقات جديدة».', en: 'No items yet — approve them in «🃏 New cards».' },
    piece: { de: 'Stk', ar: 'قطعة', en: 'pcs' },
    cu: { de: '📏 Zähleinheit', ar: '📏 وحدة العدّ', en: '📏 Count unit' }, cuStd: { de: 'Standard', ar: 'الافتراضي', en: 'Default' }, cuChange: { de: 'ändern', ar: 'غيّر', en: 'change' },
    m_GOODS_RECEIPT: { de: '📦 Wareneingang', ar: '📦 إدخال بضاعة', en: '📦 Goods in' }, m_PURCHASE: { de: '🛒 Einkauf', ar: '🛒 شراء', en: '🛒 Purchase' },
    m_COUNT: { de: '🔢 Gezählt', ar: '🔢 جرد', en: '🔢 Counted' }, m_SALE_CONSUMPTION: { de: '🍔 Verkauf', ar: '🍔 مبيع', en: '🍔 Sale' },
    m_SALE_REVERSAL: { de: '↩️ Storno', ar: '↩️ إلغاء', en: '↩️ Reversal' },
  };
  const lang = () => (window.NARA_I18N && window.NARA_I18N.language) || localStorage.getItem('nara.language') || 'de';
  const t = (k, v) => String((L[k] && (L[k][lang()] || L[k].de)) || k).replace(/\{(\w+)\}/g, (_, x) => v && v[x] != null ? v[x] : '');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const loc = () => lang() === 'ar' ? 'ar' : lang() === 'en' ? 'en-GB' : 'de-DE';
  const nf = (n, d = 2) => new Intl.NumberFormat(loc(), { maximumFractionDigits: d }).format(n);
  const eur = n => n == null ? '–' : new Intl.NumberFormat(loc(), { style: 'currency', currency: 'EUR' }).format(n);
  const unit = u => u === 'piece' ? t('piece') : u;
  const qty = q => q ? nf(q.value) + ' ' + unit(q.unit) : '';
  const day = s => s ? s.slice(8, 10) + '.' + s.slice(5, 7) + '.' : '';

  const nav = document.querySelector('nav.tabs'), main = document.querySelector('main');
  if (!nav || !main) return;
  const btn = document.createElement('button'); btn.dataset.tab = 'stock'; btn.id = 'ss-tab'; nav.insertBefore(btn, nav.firstChild);
  const panel = document.createElement('section'); panel.id = 'stock'; panel.className = 'panel'; nav.insertAdjacentElement('afterend', panel);
  const css = document.createElement('style');
  css.textContent = `#stock .ss-tiles{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:6px 0 14px}@media(min-width:720px){#stock .ss-tiles{grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}}
#stock .ss-tile{border:2px solid transparent;border-radius:20px;padding:14px 16px;cursor:pointer;text-align:start;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.08);font:inherit}
#stock .ss-tile .n{display:block;font-size:32px;font-weight:800;line-height:1.1;overflow-wrap:anywhere}@media(max-width:420px){#stock .ss-tile.val .n{font-size:24px}}
#stock .ss-tile .l{display:block;font-size:15px;font-weight:600;color:#57534e}
#stock .ss-tile.out{background:#fef2f2}#stock .ss-tile.low{background:#fff7ed}#stock .ss-tile.unc{background:#f5f5f4}#stock .ss-tile.val{background:#f0fdf4;cursor:default}
#stock .ss-tile.on{border-color:#222}
#stock .ss-search{width:100%;box-sizing:border-box;min-height:56px;border-radius:16px;border:1px solid #ddd;font-size:18px;padding:0 18px}
#stock .ss-chips{display:flex;gap:8px;overflow-x:auto;padding:10px 0;-webkit-overflow-scrolling:touch}
#stock .ss-chip{flex:0 0 auto;min-height:44px;padding:0 16px;border-radius:999px;border:1px solid #ddd;background:#fff;font-weight:600;cursor:pointer}
#stock .ss-chip.on{background:#222;color:#fff;border-color:#222}
#stock .ss-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:12px}
#stock .ss-card{position:relative;background:#fff;border:1px solid #e7e2d9;border-inline-start:8px solid #22c55e;border-radius:20px;padding:14px 16px;cursor:pointer;text-align:start;font:inherit;width:100%}
#stock .ss-card.OUT{border-inline-start-color:#ef4444}#stock .ss-card.LOW{border-inline-start-color:#f97316}#stock .ss-card.UNCOUNTED{border-inline-start-color:#a8a29e;background:#fafaf9}
#stock .ss-card.open{grid-column:1/-1}
#stock .ss-top{display:flex;gap:12px;align-items:center}
#stock .ss-emo{font-size:44px;line-height:1}
#stock .ss-name{font-size:18px;font-weight:700}
#stock .ss-qty{font-size:26px;font-weight:800;margin-top:8px}
#stock .ss-card.UNCOUNTED .ss-qty{color:#78716c}
#stock .ss-packs{font-size:15px;color:#44403c}
#stock .ss-pill{display:inline-block;font-size:13px;font-weight:700;padding:3px 10px;border-radius:999px;background:#f5f5f4;margin-top:8px}
#stock .ss-sub{font-size:14px;color:#57534e;margin-top:6px}
#stock .ss-det{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;border-top:1px solid #f1eee8;margin-top:12px;padding-top:12px}
#stock .ss-det b{display:block;font-size:13px;color:#78716c;font-weight:600}
#stock .ss-det span{font-size:17px;font-weight:700}
#stock .ss-moves{grid-column:1/-1;font-size:15px}
#stock .ss-moves div{display:flex;justify-content:space-between;gap:10px;padding:6px 0;border-bottom:1px dashed #eee}
#stock .up{color:#b91c1c}#stock .down{color:#1d4ed8}`;
  document.head.appendChild(css);
  panel.innerHTML = '<div class="card"><h2 id="ss-title" style="margin:0 0 6px"></h2><div class="ss-tiles" id="ss-tiles"></div>'
    + '<input type="search" class="ss-search" id="ss-q" autocomplete="off"><div class="ss-chips" id="ss-chips"></div><div class="ss-grid" id="ss-grid"></div></div>';
  const $ = id => document.getElementById(id);
  let DATA = null, F = 'ALL', SUP = '', Q = '', OPEN = null;

  const tile = (cls, f, n, label, extra = '') => `<button type="button" class="ss-tile ${cls}${F === f ? ' on' : ''}" ${f ? `data-f="${f}"` : ''}><span class="n"><bdi>${esc(n)}</bdi></span><span class="l">${esc(label)}</span>${extra}</button>`;
  const matches = c => (F === 'ALL' || c.status === F) && (!SUP || c.supplierId === SUP)
    && (!Q || (c.name + ' ' + (c.supplierName || '')).toLowerCase().includes(Q));

  function card(c) {
    const packs = c.packs ? `${nf(c.packs.full, 0)} × ${esc(c.packs.packageUnit)}${c.packs.rest ? ' + ' + esc(qty(c.packs.rest)) : ''}` : '';
    const CUx = window.NaraCountUnit, cu = c.cu && c.cu.current, ca = c.countAs && CUx ? CUx.fmt(c.countAs.value, c.countAs.kind) : '';
    const sub = [c.supplierName, c.lastReceiptAt ? t('lastIn', { d: day(c.lastReceiptAt) }) : ''].filter(Boolean).join(' · ');
    let det = '';
    if (OPEN === c.id) {
      const ch = c.changePct ? ` <small class="${c.changePct > 0 ? 'up' : 'down'}"><bdi>${c.changePct > 0 ? '↑' : '↓'} ${esc(nf(Math.abs(c.changePct), 1))} %</bdi></small>` : '';
      const moves = c.moves.length ? c.moves.map(m => `<div><span>${esc(t('m_' + m.type))}</span><b dir="ltr">${m.qty.value > 0 && m.type !== 'COUNT' ? '+' : ''}${esc(qty(m.qty))}</b><small>${esc(day(m.at))}</small></div>`).join('') : `<p class="muted">${esc(t('noMoves'))}</p>`;
      det = `<div class="ss-det"><div><b>${esc(t('price'))}</b><span dir="ltr">${c.price ? esc(eur(c.price.value)) + ' / ' + esc(unit(c.price.unit)) : '–'}</span>${ch}</div>
        <div><b>${esc(t('min'))}</b><span dir="ltr">${c.min ? esc(qty(c.min)) : '–'}</span></div>
        <div><b>${esc(t('value'))}</b><span dir="ltr">${esc(eur(c.value))}</span></div>
        ${CUx ? `<div><b>${esc(t('cu'))}</b><span>${cu ? esc(CUx.label(cu.kind)) : esc(t('cuStd'))}</span>${cu && cu.contentQty ? `<small style="display:block">${esc(CUx.contentText(cu))}</small>` : ''} <button type="button" class="ss-chip" data-cu="${esc(c.id)}">✏️ ${esc(t('cuChange'))}</button></div>` : ''}
        <div class="ss-moves"><b>${esc(t('moves'))}</b>${moves}</div></div>`;
    }
    return `<div class="ss-card ${esc(c.status)}${OPEN === c.id ? ' open' : ''}" data-id="${esc(c.id)}" role="button" tabindex="0">
      <div class="ss-top"><div class="ss-emo">${esc(c.emoji)}</div><div class="ss-name">${esc(c.name)}</div></div>
      <div class="ss-qty"><bdi>${!c.counted ? '? ' + esc(ca ? CUx.word(c.countAs.kind) : unit(c.stock.unit)) : esc(ca || qty(c.stock))}</bdi></div>
      ${c.counted && ca ? `<div class="ss-packs">(<bdi>${esc(qty(c.stock))}</bdi>)</div>` : packs && c.counted ? `<div class="ss-packs">${packs}</div>` : ''}
      <span class="ss-pill">${esc(t('s_' + c.status))}</span>${c.negative ? ` <span class="ss-pill">${esc(t('neg'))}</span>` : ''}
      ${sub ? `<div class="ss-sub">${esc(sub)}</div>` : ''}${det}</div>`;
  }

  function draw() {
    btn.textContent = t('tab'); $('ss-title').textContent = t('title'); $('ss-q').placeholder = t('search');
    if (!DATA) return;
    const T = DATA.tiles;
    $('ss-tiles').innerHTML = tile('out', 'OUT', T.out, '🔴 ' + t('t_OUT')) + tile('low', 'LOW', T.low, '🟠 ' + t('t_LOW')) + tile('unc', 'UNCOUNTED', T.uncounted, '❓ ' + t('t_UNCOUNTED'))
      + tile('val', '', eur(T.value), '💶 ' + t('t_VALUE'), T.valueMissing ? `<small class="muted">${esc(t('valueNote', { n: T.valueMissing }))}</small>` : '');
    $('ss-tiles').querySelectorAll('[data-f]').forEach(b => b.onclick = () => { F = F === b.dataset.f ? 'ALL' : b.dataset.f; OPEN = null; draw(); });
    $('ss-chips').innerHTML = `<button type="button" class="ss-chip${F === 'ALL' && !SUP ? ' on' : ''}" data-all="1">${esc(t('all'))} · ${DATA.cards.length}</button>`
      + ['OUT', 'LOW', 'UNCOUNTED'].map(f => `<button type="button" class="ss-chip${F === f ? ' on' : ''}" data-f="${f}">${esc(t('s_' + f))}</button>`).join('')
      + DATA.suppliers.map(s => `<button type="button" class="ss-chip${SUP === s.id ? ' on' : ''}" data-s="${esc(s.id)}">🚚 ${esc(s.name)} · ${s.count}</button>`).join('');
    $('ss-chips').querySelectorAll('button').forEach(b => b.onclick = () => {
      if (b.dataset.all) { F = 'ALL'; SUP = ''; } else if (b.dataset.f) F = F === b.dataset.f ? 'ALL' : b.dataset.f; else SUP = SUP === b.dataset.s ? '' : b.dataset.s;
      OPEN = null; draw();
    });
    const list = DATA.cards.filter(matches);
    $('ss-grid').innerHTML = !DATA.cards.length ? `<p class="muted">${esc(t('noItems'))}</p>` : list.length ? list.map(card).join('') : `<p class="muted">${esc(t('empty'))}</p>`;
    $('ss-grid').querySelectorAll('[data-cu]').forEach(b => b.onclick = async e => {
      e.stopPropagation(); const c = DATA.cards.find(x => x.id === b.dataset.cu);
      if (c && window.NaraCountUnit && await window.NaraCountUnit.pick(c)) load();
    });
    $('ss-grid').querySelectorAll('.ss-card').forEach(el => {
      const go = () => { OPEN = OPEN === el.dataset.id ? null : el.dataset.id; draw(); };
      el.onclick = go; el.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } };
    });
  }
  async function load() {
    try { const r = await fetch('/api/inventory/stock-screen?ts=' + Date.now()); if (r.ok) DATA = await r.json(); } catch (e) { /* offline */ }
    draw();
  }
  $('ss-q').oninput = () => { Q = $('ss-q').value.trim().toLowerCase(); OPEN = null; draw(); };
  window.addEventListener('nara-language-changed', draw);
  btn.textContent = t('tab');
  btn.addEventListener('click', load);
  // erste Seite im Lager: ohne Hash (oder #stock) nach inventory-foundation.js öffnen (das zuerst «Start» zeigt)
  if (!location.hash || location.hash === '#stock') window.addEventListener('load', () => setTimeout(() => btn.click(), 50));
})();
