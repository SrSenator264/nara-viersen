'use strict';
// Tab «🚚 Lieferanten» in inventory-foundation.html (supplier-screen.js): Karten je Lieferant mit Logo, Rechnungen,
// Summen, Artikeln; «✏️ Bearbeiten» → POST /api/inventory/supplier-edit (nur ein Lieferant).
// Läuft nach stock-screen-ui.js und VOR inventory-foundation.js (dessen Tab-Logik übernimmt den neuen Knopf).
(() => {
  const L = {
    tab: { de: '🚚 Lieferanten', ar: '🚚 الموردين', en: '🚚 Suppliers' },
    search: { de: '🔎 Suchen: METRO, Meledi…', ar: '🔎 دوّر: METRO، Meledi…', en: '🔎 Search: METRO, Meledi…' },
    all: { de: 'Alle', ar: 'الكل', en: 'All' }, f_saved: { de: '✅ gespeichert', ar: '✅ محفوظ', en: '✅ saved' }, f_name: { de: '🧾 nur auf Rechnungen', ar: '🧾 بس عالفواتير', en: '🧾 invoices only' },
    t_sup: { de: 'Lieferanten', ar: 'مورّد', en: 'suppliers' }, t_year: { de: 'Einkauf {y}', ar: 'مشتريات {y}', en: 'Purchases {y}' },
    inv: { de: '{n} Rechnungen', ar: '{n} فاتورة', en: '{n} invoices' }, inv1: { de: '1 Rechnung', ar: 'فاتورة وحدة', en: '1 invoice' }, inv0: { de: 'keine Rechnung', ar: 'ولا فاتورة', en: 'no invoices' },
    year: { de: '{y}', ar: '{y}', en: '{y}' }, allTime: { de: 'gesamt', ar: 'الكل', en: 'all time' }, lastInv: { de: 'zuletzt {d}', ar: 'آخر فاتورة {d}', en: 'last {d}' },
    nameOnly: { de: 'nur als Name auf Rechnungen — beim Speichern wird er angelegt', ar: 'بس اسم عالفواتير — بينحفظ كمورّد أول ما تعدّله', en: 'only a name on invoices — saved as supplier when you edit it' },
    cust: { de: 'Kundennummer', ar: 'رقم الزبون', en: 'Customer no.' }, phone: { de: 'Telefon', ar: 'التلفون', en: 'Phone' }, email: { de: 'E-Mail', ar: 'الإيميل', en: 'Email' },
    contact: { de: 'Ansprechpartner', ar: 'شخص التواصل', en: 'Contact person' }, notes: { de: 'Notizen', ar: 'ملاحظات', en: 'Notes' }, name: { de: 'Name', ar: 'الاسم', en: 'Name' },
    aliases: { de: 'Auch so auf Rechnungen', ar: 'أسماء تانية عالفواتير', en: 'Also on invoices as' },
    items: { de: 'Artikel von hier', ar: 'أصناف منجيبها منه', en: 'Items from here' }, noItems: { de: 'Noch keine Artikel zugeordnet', ar: 'لسا ما في أصناف مربوطة فيه', en: 'No items linked yet' },
    lastFive: { de: 'Letzte Rechnungen', ar: 'آخر الفواتير', en: 'Last invoices' }, toArchive: { de: '🗂️ Alle im Rechnungs-Archiv', ar: '🗂️ كلهن بأرشيف الفواتير', en: '🗂️ All in invoice archive' },
    edit: { de: '✏️ Bearbeiten', ar: '✏️ عدّل', en: '✏️ Edit' }, eTitle: { de: '✏️ {n} bearbeiten', ar: '✏️ تعديل {n}', en: '✏️ Edit {n}' },
    save: { de: '💾 Speichern', ar: '💾 احفظ', en: '💾 Save' }, close: { de: 'Schließen', ar: 'سكّر', en: 'Close' },
    hide: { de: '🙈 Lieferant ausblenden', ar: '🙈 خبّي المورّد', en: '🙈 Hide supplier' },
    hideAsk: { de: '«{n}» ausblenden? Nichts wird gelöscht, auch keine Rechnung.', ar: 'بدك تخبّي «{n}»؟ ما بينمسح شي، ولا فاتورة.', en: 'Hide «{n}»? Nothing is deleted, no invoices either.' },
    renameNote: { de: 'Alter Name bleibt gemerkt, damit alte Rechnungen dranbleiben.', ar: 'الاسم القديم بينحفظ، لحتى الفواتير القديمة تضل مربوطة فيه.', en: 'The old name is kept so old invoices stay linked.' },
    noChange: { de: 'Nichts geändert', ar: 'ما تغيّر شي', en: 'Nothing changed' }, empty: { de: 'Nichts gefunden', ar: 'ما في شي', en: 'Nothing found' },
    w_DUPLICATE_NAME: { de: '⚠️ Gespeichert — aber ein anderer Lieferant heißt schon so.', ar: '⚠️ انحفظ — بس في مورّد تاني بنفس الاسم.', en: '⚠️ Saved — but another supplier already has this name.' },
    e_BAD_NAME: { de: 'Bitte einen Namen eingeben (max. 80 Zeichen)', ar: 'اكتب اسم (80 حرف بالأكتر)', en: 'Enter a name (max 80 characters)' },
    e_BAD_PHONE: { de: 'Telefon: nur Ziffern, +, Leerzeichen, -', ar: 'التلفون: أرقام و + و - بس', en: 'Phone: digits, +, spaces, - only' },
    e_BAD_EMAIL: { de: 'E-Mail sieht falsch aus', ar: 'الإيميل مو مزبوط', en: 'Email looks wrong' },
    e_BAD_CUSTOMERNUMBER: { de: 'Kundennummer zu lang', ar: 'رقم الزبون طويل', en: 'Customer number too long' },
    e_BAD_CONTACT: { de: 'Ansprechpartner zu lang', ar: 'اسم شخص التواصل طويل', en: 'Contact too long' },
    e_BAD_NOTES: { de: 'Notizen zu lang (max. 500)', ar: 'الملاحظات طويلة (500 بالأكتر)', en: 'Notes too long (max 500)' },
    e_OWNER_ONLY: { de: 'Nur der Inhaber darf das', ar: 'هاد للمالك بس', en: 'Owner only' },
    e_NO_SUPPLIER: { de: 'Lieferant nicht gefunden', ar: 'المورّد مو موجود', en: 'Supplier not found' },
    err: { de: 'Nicht gespeichert — nochmal versuchen', ar: 'ما انحفظ — جرّب مرة تانية', en: 'Not saved — try again' },
  };
  const lang = () => (window.NARA_I18N && window.NARA_I18N.language) || localStorage.getItem('nara.language') || 'de';
  const t = (k, v) => String((L[k] && (L[k][lang()] || L[k].de)) || k).replace(/\{(\w+)\}/g, (_, x) => v && v[x] != null ? v[x] : '');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const loc = () => lang() === 'ar' ? 'ar' : lang() === 'en' ? 'en-GB' : 'de-DE';
  const eur = n => new Intl.NumberFormat(loc(), { style: 'currency', currency: 'EUR' }).format(n || 0);
  const day = s => s ? s.slice(8, 10) + '.' + s.slice(5, 7) + '.' + s.slice(2, 4) : '';
  const invN = n => n === 0 ? t('inv0') : n === 1 ? t('inv1') : t('inv', { n });
  const COLORS = ['#2563eb', '#0f766e', '#7c3aed', '#c2410c', '#be123c', '#15803d', '#a16207', '#0369a1'];
  const color = s => COLORS[[...String(s)].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];

  const nav = document.querySelector('nav.tabs'), main = document.querySelector('main');
  if (!nav || !main) return;
  const btn = document.createElement('button'); btn.dataset.tab = 'vendors'; btn.id = 'sv-tab';
  const after = document.getElementById('ss-tab'); nav.insertBefore(btn, after ? after.nextSibling : nav.firstChild);
  const panel = document.createElement('section'); panel.id = 'vendors'; panel.className = 'panel'; nav.insertAdjacentElement('afterend', panel);
  const css = document.createElement('style');
  css.textContent = `#vendors .sv-tiles{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:6px 0 14px}
#vendors .sv-tile{border-radius:20px;padding:14px 16px;background:#f0fdf4;box-shadow:0 1px 3px rgba(0,0,0,.08)}#vendors .sv-tile.b{background:#eff6ff}
#vendors .sv-tile .n{display:block;font-size:30px;font-weight:800;line-height:1.1;overflow-wrap:anywhere}#vendors .sv-tile .l{display:block;font-size:15px;font-weight:600;color:#57534e}
#vendors .sv-search{width:100%;box-sizing:border-box;min-height:56px;border-radius:16px;border:1px solid #ddd;font-size:18px;padding:0 18px}
#vendors .sv-chips{display:flex;gap:8px;overflow-x:auto;padding:10px 0}
#vendors .sv-chip{flex:0 0 auto;min-height:44px;padding:0 16px;border-radius:999px;border:1px solid #ddd;background:#fff;font-weight:600;cursor:pointer}
#vendors .sv-chip.on{background:#222;color:#fff;border-color:#222}
#vendors .sv-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:12px}
#vendors .sv-card{background:#fff;border:1px solid #e7e2d9;border-radius:20px;overflow:hidden;cursor:pointer;text-align:start}
#vendors .sv-card.open{grid-column:1/-1;cursor:default}
#vendors .sv-card.ghost{border-style:dashed}
#vendors .sv-logo{height:96px;display:flex;align-items:center;justify-content:center;background:#fff;padding:12px;border-bottom:1px solid #f1eee8;box-sizing:border-box}
#vendors .sv-logo img{max-width:100%;max-height:100%;object-fit:contain}
#vendors .sv-ini{width:72px;height:72px;border-radius:50%;display:flex;align-items:center;justify-content:center;color:#fff;font-size:32px;font-weight:800}
#vendors .sv-body{padding:12px 16px 14px}
#vendors .sv-name{font-size:18px;font-weight:800}
#vendors .sv-meta{font-size:14px;color:#57534e;margin-top:4px}
#vendors .sv-year{font-size:22px;font-weight:800;color:#c2410c;margin-top:6px}
#vendors .sv-pill{display:inline-block;font-size:12px;font-weight:700;padding:3px 10px;border-radius:999px;background:#f5f5f4;margin-top:6px}
#vendors .sv-det{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;border-top:1px solid #f1eee8;margin-top:12px;padding-top:12px}
#vendors .sv-det b{display:block;font-size:13px;color:#78716c;font-weight:600}#vendors .sv-det span,#vendors .sv-det a{font-size:16px;font-weight:700;overflow-wrap:anywhere}
#vendors .sv-wide{grid-column:1/-1}
#vendors .sv-items{display:flex;flex-wrap:wrap;gap:6px;margin-top:4px}#vendors .sv-items span{font-size:14px;font-weight:600;background:#f5f5f4;border-radius:999px;padding:4px 10px}
#vendors .sv-inv{display:flex;justify-content:space-between;gap:10px;padding:6px 0;border-bottom:1px dashed #eee;font-size:15px}
#vendors .sv-edit{grid-column:1/-1;min-height:52px;border-radius:14px;border:2px solid #222;background:#fff;font-size:17px;font-weight:800;cursor:pointer}
#sv-ov{position:fixed;inset:0;z-index:10000;background:rgba(0,0,0,.45);display:flex;align-items:flex-end;justify-content:center}
#sv-ov .w{width:100%;max-width:560px;max-height:92vh;overflow:auto;background:#fff;border-radius:22px 22px 0 0;padding:16px;box-sizing:border-box}
@media(min-width:600px){#sv-ov{align-items:center}#sv-ov .w{border-radius:22px}}
#sv-ov .top{display:flex;justify-content:space-between;gap:10px;align-items:center;margin-bottom:8px}
#sv-ov .x{min-height:44px;padding:0 14px;border-radius:12px;border:1px solid #ddd;background:#fff;font-weight:700;cursor:pointer}
#sv-ov label{display:block;font-weight:700;margin:12px 0 4px}
#sv-ov input,#sv-ov textarea{width:100%;box-sizing:border-box;min-height:54px;border-radius:14px;border:2px solid #d6d3d1;font-size:18px;font-weight:600;padding:8px 12px;font-family:inherit}
#sv-ov textarea{min-height:90px}
#sv-ov .hint{color:#57534e;font-size:13px;margin:6px 0 0}
#sv-ov .msg{color:#b91c1c;font-weight:700;min-height:22px;margin-top:10px}
#sv-ov .btns{display:grid;gap:8px;margin-top:8px}
#sv-ov .btns button{min-height:56px;border-radius:14px;border:1px solid #ddd;background:#fff;font-size:17px;font-weight:700;cursor:pointer}
#sv-ov .btns .go{background:#15803d;color:#fff;border:0}#sv-ov .btns .hide{color:#b91c1c}`;
  document.head.appendChild(css);
  panel.innerHTML = '<div class="card"><div class="sv-tiles" id="sv-tiles"></div><input type="search" class="sv-search" id="sv-q" autocomplete="off"><div class="sv-chips" id="sv-chips"></div><div class="sv-grid" id="sv-grid"></div></div>';
  const $ = id => document.getElementById(id);
  let DATA = null, F = 'ALL', Q = '', OPEN = null, ROLE = null;

  const logo = c => c.logo ? `<img src="${esc(c.logo)}" alt="${esc(c.name)}" loading="lazy">` : `<div class="sv-ini" style="background:${color(c.name)}">${esc((c.name || '?').trim().charAt(0).toUpperCase())}</div>`;
  const matches = c => (F === 'ALL' || (F === 'SAVED' ? c.saved : !c.saved)) && (!Q || [c.name, c.customerNumber, ...(c.aliases || [])].join(' ').toLowerCase().includes(Q));
  const field = (k, v, html) => v ? `<div><b>${esc(t(k))}</b>${html || `<span>${esc(v)}</span>`}</div>` : '';

  function card(c) {
    let det = '';
    if (OPEN === c.id) {
      det = `<div class="sv-det"><button type="button" class="sv-edit" data-edit="${esc(c.id)}">${esc(t('edit'))}</button>
        ${!c.saved ? `<div class="sv-wide"><span class="sv-pill">🧾 ${esc(t('nameOnly'))}</span></div>` : ''}
        ${field('cust', c.customerNumber)}${field('phone', c.phone, `<a dir="ltr" href="tel:${esc(c.phone.replace(/[^0-9+]/g, ''))}">${esc(c.phone)}</a>`)}
        ${field('email', c.email, `<a dir="ltr" href="mailto:${esc(c.email)}">${esc(c.email)}</a>`)}${field('contact', c.contact)}
        <div><b>${esc(t('allTime'))}</b><span dir="ltr">${esc(eur(c.total))}</span></div>
        ${c.notes ? `<div class="sv-wide"><b>${esc(t('notes'))}</b><span style="white-space:pre-wrap;font-weight:600">${esc(c.notes)}</span></div>` : ''}
        ${c.aliases.length ? `<div class="sv-wide"><b>${esc(t('aliases'))}</b><span>${esc(c.aliases.join(' · '))}</span></div>` : ''}
        ${c.saved ? `<div class="sv-wide"><b>${esc(t('items'))}</b>${c.items.length ? `<div class="sv-items">${c.items.map(i => `<span>${esc(i.emoji)} ${esc(i.name)}</span>`).join('')}</div>` : `<span class="muted" style="font-weight:600">${esc(t('noItems'))}</span>`}</div>` : ''}
        ${c.last.length ? `<div class="sv-wide"><b>${esc(t('lastFive'))}</b>${c.last.map(i => `<div class="sv-inv"><span dir="ltr">${esc(day(i.date))}</span><span>${esc(i.number || '—')}</span><b dir="ltr" style="color:#222;font-size:15px">${esc(eur(i.totalAmount))}</b></div>`).join('')}
          ${c.archiveKey ? `<a href="invoice-archive.html#s=${encodeURIComponent(c.archiveKey)}" style="display:inline-block;margin-top:8px">${esc(t('toArchive'))}</a>` : ''}</div>` : ''}</div>`;
    }
    return `<div class="sv-card${OPEN === c.id ? ' open' : ''}${c.saved ? '' : ' ghost'}" data-id="${esc(c.id)}" role="button" tabindex="0">
      <div class="sv-logo">${logo(c)}</div><div class="sv-body"><div class="sv-name">${esc(c.name)}</div>
      <div class="sv-meta">${esc(invN(c.count))}${c.lastDate ? ' · ' + esc(t('lastInv', { d: day(c.lastDate) })) : ''}</div>
      <div class="sv-year" dir="ltr">${esc(eur(c.totalYear))} <small style="font-size:13px;color:#78716c;font-weight:600">${esc(DATA.year)}</small></div>
      ${c.saved ? '' : `<span class="sv-pill">${esc(t('f_name'))}</span>`}${det}</div></div>`;
  }

  function draw() {
    btn.textContent = t('tab'); $('sv-q').placeholder = t('search');
    if (!DATA) return;
    $('sv-tiles').innerHTML = `<div class="sv-tile b"><span class="n">${esc(DATA.totals.suppliers)}</span><span class="l">🚚 ${esc(t('t_sup'))}</span></div>`
      + `<div class="sv-tile"><span class="n" dir="ltr">${esc(eur(DATA.totals.year))}</span><span class="l">💶 ${esc(t('t_year', { y: DATA.year }))}</span></div>`;
    const n = { ALL: DATA.cards.length, SAVED: DATA.cards.filter(c => c.saved).length, NAME: DATA.cards.filter(c => !c.saved).length };
    $('sv-chips').innerHTML = [['ALL', t('all')], ['SAVED', t('f_saved')], ['NAME', t('f_name')]].map(([f, l]) => `<button type="button" class="sv-chip${F === f ? ' on' : ''}" data-f="${f}">${esc(l)} · ${n[f]}</button>`).join('');
    $('sv-chips').querySelectorAll('[data-f]').forEach(b => b.onclick = () => { F = b.dataset.f; OPEN = null; draw(); });
    const list = DATA.cards.filter(matches);
    $('sv-grid').innerHTML = list.length ? list.map(card).join('') : `<p class="muted">${esc(t('empty'))}</p>`;
    $('sv-grid').querySelectorAll('[data-edit]').forEach(b => b.onclick = async e => {
      e.stopPropagation(); const c = DATA.cards.find(x => x.id === b.dataset.edit);
      if (c && await editSupplier(c)) load();
    });
    $('sv-grid').querySelectorAll('.sv-card a').forEach(a => a.onclick = e => e.stopPropagation());
    $('sv-grid').querySelectorAll('.sv-card').forEach(el => {
      const go = () => { if (OPEN === el.dataset.id) return; OPEN = el.dataset.id; draw(); el.scrollIntoView && document.querySelector(`.sv-card[data-id="${CSS.escape(OPEN)}"]`)?.scrollIntoView({ block: 'nearest' }); };
      el.onclick = go; el.onkeydown = e => { if (e.target === el && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); go(); } };
    });
  }
  async function load() {
    try { const r = await fetch('/api/inventory/suppliers-screen?ts=' + Date.now()); if (r.ok) DATA = await r.json(); } catch (e) { /* offline */ }
    if (DATA && OPEN && !DATA.cards.some(c => c.id === OPEN)) OPEN = null;
    draw();
  }

  const myRole = async () => { if (ROLE != null) return ROLE; try { const j = await (await fetch('/api/auth/me')).json(); ROLE = (j.user && j.user.role) || ''; } catch (e) { ROLE = ''; } return ROLE; };
  const FIELDS = [['name', 'name', 80], ['customerNumber', 'cust', 40], ['phone', 'phone', 40], ['email', 'email', 120], ['contact', 'contact', 80], ['notes', 'notes', 500]];
  async function editSupplier(c) {
    const owner = (await myRole()) === 'OWNER';
    return new Promise(resolve => {
      const ov = document.createElement('div'); ov.id = 'sv-ov'; document.body.appendChild(ov);
      const end = x => { ov.remove(); resolve(x); };
      ov.innerHTML = `<div class="w" role="dialog" aria-modal="true"><div class="top"><b style="font-size:19px">${esc(t('eTitle', { n: c.name }))}</b><button type="button" class="x" data-x="1">✖ ${esc(t('close'))}</button></div>
        ${c.saved ? '' : `<p class="hint">🧾 ${esc(t('nameOnly'))}</p>`}
        ${FIELDS.map(([k, l, max]) => `<label for="sv-${k}">${esc(t(l))}</label>${k === 'notes' ? `<textarea id="sv-${k}" maxlength="${max}">${esc(c[k])}</textarea>`
          : `<input id="sv-${k}" maxlength="${max}" value="${esc(c[k])}"${k === 'phone' ? ' inputmode="tel" dir="ltr"' : k === 'email' ? ' inputmode="email" dir="ltr"' : ''}>`}${k === 'name' && c.saved ? `<p class="hint">${esc(t('renameNote'))}</p>` : ''}`).join('')}
        <p class="msg"></p><div class="btns"><button type="button" class="go" data-a="save">${esc(t('save'))}</button>${owner && c.saved ? `<button type="button" class="hide" data-a="hide">${esc(t('hide'))}</button>` : ''}</div></div>`;
      const say = s => { ov.querySelector('.msg').textContent = s; };
      const send = async body => {
        try {
          const r = await fetch('/api/inventory/supplier-edit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...(c.saved ? { supplierId: c.id } : { fromName: c.name }), ...body }) });
          const j = await r.json().catch(() => ({}));
          if (!r.ok) { say(L['e_' + j.code] ? t('e_' + j.code) : (j.error || t('err'))); return; }
          if ((j.warnings || []).includes('DUPLICATE_NAME')) alert(t('w_DUPLICATE_NAME'));
          if (j.supplierId) OPEN = j.supplierId;
          end(true);
        } catch (e) { say(t('err')); }
      };
      ov.querySelector('[data-x]').onclick = () => end(false);
      ov.addEventListener('click', e => { if (e.target === ov) end(false); });
      ov.querySelector('[data-a="save"]').onclick = () => {
        const body = {};
        for (const [k] of FIELDS) { const v = ov.querySelector('#sv-' + k).value.trim(); if (v !== String(c[k] || '').trim()) body[k] = v; }
        if (!Object.keys(body).length && c.saved) return say(t('noChange'));
        send(body);
      };
      const h = ov.querySelector('[data-a="hide"]'); if (h) h.onclick = () => { if (confirm(t('hideAsk', { n: c.name }))) { OPEN = null; send({ active: false }); } };
      setTimeout(() => ov.querySelector('#sv-name').focus(), 30);
    });
  }

  $('sv-q').oninput = () => { Q = $('sv-q').value.trim().toLowerCase(); OPEN = null; draw(); };
  window.addEventListener('nara-language-changed', draw);
  btn.textContent = t('tab');
  btn.addEventListener('click', load);
  if (location.hash === '#vendors') window.addEventListener('load', () => setTimeout(() => btn.click(), 60));
})();
