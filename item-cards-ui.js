'use strict';
// Tab «🃏 Neue Karten» in inventory-foundation.html: Artikel-Karten aus freigegebenen Rechnungen.
// Läuft VOR inventory-foundation.js, damit dessen Tab-Logik den neuen Tab mit übernimmt.
// Nur Vorschlag: gespeichert wird erst mit ✅ / 🚫 / 🏠 (nur Inhaber). Kein Bestand, keine Rechnung, keine Buchung.
(() => {
  const L = {
    tab: { de: '🃏 Neue Karten', ar: '🃏 بطاقات جديدة', en: '🃏 New cards' },
    title: { de: '🃏 Neue Karten aus Rechnungen', ar: '🃏 بطاقات جديدة من الفواتير', en: '🃏 New cards from invoices' },
    sum: { de: '{i} freigegebene Rechnungen · {l} Zeilen → {c} Karten. Nichts wird gespeichert, bevor du ✅ drückst.', ar: '{i} فاتورة معتمدة · {l} سطر ← {c} بطاقة. ما بينحفظ شي قبل ما تكبس ✅.', en: '{i} approved invoices · {l} lines → {c} cards. Nothing is saved until you press ✅.' },
    f_REGULAR: { de: '🔁 Öfter gekauft', ar: '🔁 انشرى أكتر من مرة', en: '🔁 Bought often' },
    f_ONCE: { de: '1️⃣ Einmal gekauft', ar: '1️⃣ انشرى مرة', en: '1️⃣ Bought once' },
    f_MISC: { de: '🛒 Diverses / Tageseinkauf', ar: '🛒 متفرقات / مشتريات يومية', en: '🛒 Misc / daily' },
    f_CHECK: { de: '🤔 Prüfen', ar: '🤔 راجع', en: '🤔 Check' },
    f_DONE: { de: '✔️ Erledigt', ar: '✔️ خلصت', en: '✔️ Done' },
    search: { de: 'Suchen: Pommes, Cola, MELEDI…', ar: 'دوّر: Pommes، Cola، MELEDI…', en: 'Search: fries, cola, MELEDI…' },
    times: { de: '{n}× gekauft', ar: 'انشرى {n} مرة', en: 'bought {n}×' },
    lastOn: { de: 'zuletzt {d}', ar: 'آخر مرة {d}', en: 'last {d}' },
    same: { de: '→ gleich', ar: '→ نفس السعر', en: '→ same' },
    wasUp: { de: 'teurer, vorher {p}', ar: 'غلي، كان {p}', en: 'dearer, was {p}' },
    wasDown: { de: 'billiger, vorher {p}', ar: 'رخص، كان {p}', en: 'cheaper, was {p}' },
    linkTo: { de: '🔗 mit «{n}» verknüpfen', ar: '🔗 ربط مع «{n}»', en: '🔗 link to «{n}»' },
    w_PRICE_UNIT: { de: 'Preis mal Stück, mal Karton?', ar: 'السعر مرة بالقطعة ومرة بالكرتونة؟', en: 'Price per piece vs. per box?' },
    w_PACK_UNKNOWN: { de: 'Inhalt je Gebinde fehlt → ✏️', ar: 'محتوى العبوة ناقص ← ✏️', en: 'Pack content missing → ✏️' },
    ok: { de: 'Übernehmen', ar: 'اعتمد', en: 'Approve' }, edit: { de: 'Bearbeiten', ar: 'عدّل', en: 'Edit' },
    ign: { de: 'Kein Lagerartikel (wird nicht gezählt)', ar: 'مو للمخزون (ما بينعدّ)', en: 'Not a stock item (not counted)' },
    priv: { de: 'Privat (nicht fürs Geschäft)', ar: 'خاص (مو للمحل)', en: 'Private (not for the business)' },
    all: { de: '✅ Alle {n} übernehmen', ar: '✅ اعتمد الكل ({n})', en: '✅ Approve all {n}' },
    askAll: { de: '{n} Karten übernehmen?\nBestand, Rechnungen und Buchhaltung bleiben unverändert.', ar: 'نعتمد {n} بطاقة؟\nالمخزون والفواتير والمحاسبة ما بيتغيّروا.', en: 'Approve {n} cards?\nStock, invoices and accounting stay unchanged.' },
    askAllGr: { de: '{n} Karten übernehmen?\n📦 Offene Rechnungszeilen dieser Karten (ab Startdatum) kommen danach einmal ins Lager.', ar: 'نعتمد {n} بطاقة؟\n📦 أسطر الفواتير المفتوحة لهالبطاقات (من تاريخ البداية) بتنضاف للمخزون مرة وحدة.', en: 'Approve {n} cards?\n📦 Open invoice lines of these cards (since the start date) then go into stock once.' },
    d_NEW: { de: '✅ angelegt', ar: '✅ انعملت', en: '✅ created' }, d_LINK: { de: '🔗 verknüpft', ar: '🔗 انربطت', en: '🔗 linked' },
    d_IGNORE: { de: '🚫 kein Lager', ar: '🚫 مو للمخزون', en: '🚫 not stock' }, d_PRIVATE: { de: '🏠 privat', ar: '🏠 خاص', en: '🏠 private' },
    eName: { de: 'Name', ar: 'الاسم', en: 'Name' }, eEmoji: { de: 'Emoji', ar: 'إيموجي', en: 'Emoji' },
    ePack: { de: 'Gebinde', ar: 'العبوة', en: 'Pack' }, eSize: { de: 'Inhalt', ar: 'المحتوى', en: 'Content' },
    eLink: { de: 'Mit Artikel verknüpfen', ar: 'اربط بصنف موجود', en: 'Link to item' }, eNew: { de: '— neuer Artikel —', ar: '— صنف جديد —', en: '— new item —' },
    eSave: { de: '✅ So übernehmen', ar: '✅ اعتمد هيك', en: '✅ Approve like this' },
    saved: { de: '✅ {i} neu · {k} verknüpft · {g} aussortiert · {p} Preise', ar: '✅ {i} جديد · {k} مربوط · {g} مستبعد · {p} سعر', en: '✅ {i} new · {k} linked · {g} set aside · {p} prices' },
    err: { de: 'Nicht gespeichert', ar: 'ما انحفظ', en: 'Not saved' },
    e_PACK_UNKNOWN: { de: 'Inhalt fehlt', ar: 'المحتوى ناقص', en: 'content missing' }, e_UNIT_MISMATCH: { de: 'Einheit passt nicht', ar: 'الوحدة ما بتناسب', en: 'unit does not fit' },
    e_NO_ITEM: { de: 'Artikel fehlt', ar: 'الصنف مو موجود', en: 'item missing' }, e_NO_CARD: { de: 'Karte weg', ar: 'البطاقة مو موجودة', en: 'card gone' },
    owner: { de: 'Nur der Inhaber kann Karten übernehmen.', ar: 'بس المالك بيقدر يعتمد البطاقات.', en: 'Only the owner can approve cards.' },
    empty: { de: 'Nichts in dieser Liste 🎉', ar: 'ما في شي هون 🎉', en: 'Nothing here 🎉' },
    loose: { de: 'lose', ar: 'فرط', en: 'loose' },
    grTitle: { de: '📦 Wareneingang automatisch', ar: '📦 إدخال البضاعة تلقائي', en: '📦 Automatic goods receipt' },
    grOn: { de: '🟢 AN — ab {d}: Rechnungszeilen mit Karte kommen beim Freigeben ins Lager', ar: '🟢 شغّال — من {d}: أسطر الفواتير اللي إلها بطاقة بتنضاف للمخزون وقت الاعتماد', en: '🟢 ON — from {d}: invoice lines with a card go into stock on approval' },
    grOff: { de: '⚪ AUS — Freigeben ändert den Bestand nicht', ar: '⚪ مطفي — الاعتماد ما بيغيّر المخزون', en: '⚪ OFF — approving does not change stock' },
    grStart: { de: 'Ab Datum', ar: 'من تاريخ', en: 'From date' },
    grTurnOn: { de: 'Einschalten', ar: 'شغّل', en: 'Turn on' }, grTurnOff: { de: 'Ausschalten', ar: 'طفّي', en: 'Turn off' },
    grAskOn: { de: 'Wareneingang ab {d} einschalten?\nZeilen mit Karte aus Rechnungen ab diesem Datum kommen ins Lager (jede nur einmal).', ar: 'نشغّل إدخال البضاعة من {d}؟\nأسطر الفواتير اللي إلها بطاقة من هالتاريخ بتنضاف للمخزون (كل سطر مرة وحدة بس).', en: 'Turn on goods receipt from {d}?\nLines with a card from invoices since that date go into stock (each only once).' },
    grBooked: { de: '📦 {n} Zeilen ins Lager', ar: '📦 {n} سطر انضافوا للمخزون', en: '📦 {n} lines into stock' },
  };
  const lang = () => (window.NARA_I18N && window.NARA_I18N.language) || localStorage.getItem('nara.language') || 'de';
  const t = (k, v) => String((L[k] && (L[k][lang()] || L[k].de)) || k).replace(/\{(\w+)\}/g, (_, x) => v && v[x] != null ? v[x] : '');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const loc = () => lang() === 'ar' ? 'ar' : lang() === 'en' ? 'en-GB' : 'de-DE';
  const eur = n => n == null ? '–' : new Intl.NumberFormat(loc(), { style: 'currency', currency: 'EUR' }).format(n);
  const day = s => s ? s.slice(8, 10) + '.' + s.slice(5, 7) + '.' : '';
  const size = c => {
    if (!c.packSize || !c.baseUnit) return '';
    if (c.loose) return t('loose') + ', kg';
    const n = c.packSize, f = v => new Intl.NumberFormat(loc(), { maximumFractionDigits: 3 }).format(v);
    if (c.baseUnit === 'g') return n >= 1000 ? f(n / 1000) + ' kg' : f(n) + ' g';
    if (c.baseUnit === 'ml') return n >= 1000 ? f(n / 1000) + ' L' : f(n) + ' ml';
    return n === 1 ? '' : f(n) + ' St.';
  };

  const nav = document.querySelector('nav.tabs'), main = document.querySelector('main');
  if (!nav || !main) return;
  const btn = document.createElement('button'); btn.dataset.tab = 'item-cards'; btn.id = 'ic-tab'; nav.insertBefore(btn, nav.children[1] || null);
  const panel = document.createElement('section'); panel.id = 'item-cards'; panel.className = 'panel'; main.appendChild(panel);
  const css = document.createElement('style');
  css.textContent = `#item-cards .ic-head{display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between}
#item-cards .ic-chips{display:flex;flex-wrap:wrap;gap:8px;margin:14px 0}
#item-cards .ic-chip{min-height:44px;padding:0 16px;border-radius:999px;border:1px solid #ddd;background:#fff;font-weight:600;cursor:pointer}
#item-cards .ic-chip.on{background:#222;color:#fff;border-color:#222}
#item-cards .ic-search{width:100%;box-sizing:border-box;min-height:52px;border-radius:14px;border:1px solid #ddd;font-size:17px;padding:0 16px}
#item-cards .ic-row{display:flex;flex-wrap:wrap;align-items:center;gap:14px;background:#fff;border:1px solid #e7e2d9;border-radius:18px;padding:12px 16px;margin:10px 0}
#item-cards .ic-emo{font-size:40px;line-height:1;width:52px;text-align:center}
#item-cards .ic-main{flex:999 1 240px;min-width:0}
#item-cards .ic-name{font-size:18px;font-weight:700}
#item-cards .ic-sub{font-size:14px;color:#57534e}
#item-cards .ic-price{flex:1 1 140px}
#item-cards .ic-price b{font-size:18px}
#item-cards .ic-badge{display:inline-block;font-size:13px;font-weight:700;padding:3px 10px;border-radius:999px;background:#f5f5f4;color:#57534e}
#item-cards .ic-badge.up{background:#fff7ed;color:#9a3412}#item-cards .ic-badge.down{background:#eff6ff;color:#1d4ed8}
#item-cards .ic-warn{font-size:13px;color:#9a3412}
#item-cards .ic-btns{display:flex;gap:8px}
#item-cards .ic-btns button{width:52px;height:52px;border-radius:14px;border:1px solid #e7e2d9;background:#fff;font-size:22px;cursor:pointer;padding:0}
#item-cards .ic-btns button.go{background:#dcfce7;border-color:#86efac}
#item-cards .ic-big{min-height:52px;padding:0 20px;border-radius:14px;border:0;background:#15803d;color:#fff;font-weight:700;font-size:16px;cursor:pointer}
#item-cards .ic-edit{flex-basis:100%;display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;border-top:1px solid #f1eee8;padding-top:10px}
#item-cards .ic-done{opacity:.6}
#item-cards .ic-gr{display:flex;flex-wrap:wrap;gap:10px;align-items:center;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:16px;padding:10px 14px;margin-top:12px}
#item-cards .ic-gr.off{background:#fafaf9;border-color:#e7e5e4}
#item-cards .ic-gr input{min-height:44px;border-radius:12px;border:1px solid #ddd;padding:0 10px;font-size:16px}
#item-cards .ic-gr button{min-height:44px;padding:0 16px;border-radius:12px;border:1px solid #ddd;background:#fff;font-weight:700;cursor:pointer}`;
  document.head.appendChild(css);
  panel.innerHTML = '<div class="card"><div class="ic-head"><div><h2 id="ic-title" style="margin:0"></h2><p class="muted" id="ic-sum"></p></div><button type="button" class="ic-big" id="ic-all"></button></div>'
    + '<div class="ic-gr off" id="ic-gr"></div>'
    + '<div class="ic-chips" id="ic-chips"></div><input type="search" class="ic-search" id="ic-q"><p id="ic-msg" role="status"></p><div id="ic-list"></div></div>';
  const $ = id => document.getElementById(id);
  let DATA = { stats: {}, cards: [], items: [] }, FILTER = 'REGULAR', Q = '', OPEN = null;
  const say = s => { $('ic-msg').textContent = s; };

  const inFilter = c => FILTER === 'DONE' ? !!c.decision : !c.decision && (FILTER === 'CHECK' ? c.warn.length > 0 : c.group === FILTER);
  const matches = c => !Q || (c.name + ' ' + c.supplierName + ' ' + (c.code || '') + ' ' + c.samples.join(' ')).toLowerCase().includes(Q);
  const visible = () => DATA.cards.filter(c => inFilter(c) && matches(c));
  const count = f => DATA.cards.filter(c => (f === 'DONE' ? !!c.decision : !c.decision && (f === 'CHECK' ? c.warn.length > 0 : c.group === f))).length;

  function trend(c) {
    if (c.changePct == null) return '';
    if (c.changePct === 0) return `<span class="ic-badge">${esc(t('same'))}</span>`;
    // «↓ 25 % · vorher 7,99 €» statt zwei Preise mit Pfeil (in Arabisch kippte die Reihenfolge)
    const up = c.changePct > 0;
    return `<span class="ic-badge ${up ? 'up' : 'down'}"><bdi>${up ? '↑' : '↓'} ${esc(Math.round(Math.abs(c.changePct)))} %</bdi> · ${esc(t(up ? 'wasUp' : 'wasDown', { p: eur(c.firstPrice) }))}</span>`;
  }
  function row(c) {
    const pack = [c.packageUnit, size(c)].filter(Boolean).join(' ');
    const sub = [c.supplierName, pack, t('times', { n: c.timesBought }), t('lastOn', { d: day(c.lastDate) })].filter(Boolean).join(' · ');
    const link = c.suggestion.action === 'LINK' ? `<div class="ic-warn">${esc(t('linkTo', { n: c.suggestion.itemName }))}</div>` : '';
    const warn = c.warn.map(w => `<div class="ic-warn">⚠️ ${esc(t('w_' + w))}</div>`).join('');
    const right = c.decision ? `<span class="ic-badge">${esc(t('d_' + c.decision.action))}</span>`
      : `<div class="ic-btns"><button type="button" class="go" data-act="ok" title="${esc(t('ok'))}" aria-label="${esc(t('ok'))}">✅</button><button type="button" data-act="edit" title="${esc(t('edit'))}" aria-label="${esc(t('edit'))}">✏️</button><button type="button" data-act="ign" title="${esc(t('ign'))}" aria-label="${esc(t('ign'))}">🚫</button><button type="button" data-act="priv" title="${esc(t('priv'))}" aria-label="${esc(t('priv'))}">🏠</button></div>`;
    const edit = OPEN === c.key ? editor(c) : '';
    return `<div class="ic-row${c.decision ? ' ic-done' : ''}" data-key="${esc(c.key)}"><div class="ic-emo">${esc(c.emoji)}</div>
      <div class="ic-main"><div class="ic-name">${esc(c.name)}</div><div class="ic-sub">${esc(sub)}</div>${link}${warn}</div>
      <div class="ic-price"><b dir="ltr">${esc(eur(c.lastPrice))}</b><br>${trend(c)}</div>${right}${edit}</div>`;
  }
  function editor(c) {
    const s = c.suggestion, opts = `<option value="">${esc(t('eNew'))}</option>` + DATA.items.map(i => `<option value="${esc(i.id)}"${s.itemId === i.id ? ' selected' : ''}>${esc(i.name)}${i.baseUnit ? ' (' + esc(i.baseUnit) + ')' : ''}</option>`).join('');
    return `<div class="ic-edit"><label>${esc(t('eEmoji'))}<input data-e="emoji" value="${esc(c.emoji)}" maxlength="8"></label>
      <label>${esc(t('eName'))}<input data-e="name" value="${esc(c.name)}"></label>
      <label>${esc(t('ePack'))}<input data-e="packageUnit" value="${esc(c.packageUnit || '')}"></label>
      <label>${esc(t('eSize'))}<span style="display:flex;gap:6px"><input data-e="packSize" type="number" step=".001" min="0" value="${esc(c.packSize == null ? '' : c.packSize)}" style="min-width:0;flex:1" dir="ltr">
        <select data-e="baseUnit"><option value="g"${c.baseUnit === 'g' ? ' selected' : ''}>g</option><option value="ml"${c.baseUnit === 'ml' ? ' selected' : ''}>ml</option><option value="piece"${c.baseUnit === 'piece' ? ' selected' : ''}>St.</option></select></span></label>
      <label>${esc(t('eLink'))}<select data-e="itemId">${opts}</select></label>
      <button type="button" class="ic-big" data-act="save">${esc(t('eSave'))}</button></div>`;
  }
  function draw() {
    btn.textContent = t('tab');
    $('ic-title').textContent = t('title');
    const s = DATA.stats || {};
    $('ic-sum').textContent = t('sum', { i: s.invoices || 0, l: s.lines || 0, c: s.cards || 0 });
    $('ic-q').placeholder = t('search');
    $('ic-chips').innerHTML = ['REGULAR', 'ONCE', 'MISC', 'CHECK', 'DONE'].map(f => `<button type="button" class="ic-chip${FILTER === f ? ' on' : ''}" data-f="${f}">${esc(t('f_' + f))} · ${count(f)}</button>`).join('');
    $('ic-chips').querySelectorAll('[data-f]').forEach(b => b.onclick = () => { FILTER = b.dataset.f; OPEN = null; draw(); });
    const list = visible(), open = list.filter(c => !c.decision);
    $('ic-all').textContent = t('all', { n: open.length }); $('ic-all').hidden = !open.length || FILTER === 'CHECK';
    $('ic-list').innerHTML = list.length ? list.map(row).join('') : `<p class="muted">${esc(t('empty'))}</p>`;
    $('ic-list').querySelectorAll('[data-key]').forEach(el => {
      const c = DATA.cards.find(x => x.key === el.dataset.key);
      el.querySelectorAll('[data-act]').forEach(b => b.onclick = () => {
        const a = b.dataset.act;
        if (a === 'ok') send([{ key: c.key, action: c.suggestion.action, itemId: c.suggestion.itemId }]);
        else if (a === 'ign') send([{ key: c.key, action: 'IGNORE' }]);
        else if (a === 'priv') send([{ key: c.key, action: 'PRIVATE' }]);
        else if (a === 'edit') { OPEN = OPEN === c.key ? null : c.key; draw(); }
        else if (a === 'save') {
          const v = k => { const i = el.querySelector(`[data-e="${k}"]`); return i ? i.value : ''; };
          const itemId = v('itemId'), packSize = v('packSize') === '' ? null : Number(v('packSize'));
          send([{ key: c.key, action: itemId ? 'LINK' : 'NEW', itemId: itemId || undefined, name: v('name'), emoji: v('emoji'), packageUnit: v('packageUnit'), packSize, baseUnit: v('baseUnit') }]);
        }
      });
    });
  }
  // 📦 Schalter Wareneingang (nur Inhaber kann umschalten)
  let GR = null;
  const today = () => new Date().toISOString().slice(0, 10);
  function drawGr() {
    const box = $('ic-gr'); if (!GR) { box.hidden = true; return; }
    box.hidden = false; box.className = 'ic-gr' + (GR.enabled ? '' : ' off');
    box.innerHTML = `<b>${esc(t('grTitle'))}</b><span style="flex:1 1 260px">${esc(GR.enabled ? t('grOn', { d: day(GR.startAt || '') + (GR.startAt || '').slice(0, 4) }) : t('grOff'))}</span>`
      + (GR.enabled ? `<button type="button" id="ic-gr-go">${esc(t('grTurnOff'))}</button>`
        : `<label>${esc(t('grStart'))} <input type="date" id="ic-gr-date" value="${esc(GR.startAt || today())}" dir="ltr"></label><button type="button" id="ic-gr-go">${esc(t('grTurnOn'))}</button>`);
    $('ic-gr-go').onclick = async () => {
      const enabled = !GR.enabled, startAt = enabled ? ($('ic-gr-date').value || today()) : undefined;
      if (enabled && !confirm(t('grAskOn', { d: startAt }))) return;
      say('⏳');
      try {
        const r = await fetch('/api/inventory/goods-receipt-settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled, startAt }) });
        const j = await r.json().catch(() => ({}));
        if (r.status === 403) return say(t('owner'));
        if (!r.ok) return say(j.error || t('err'));
        GR = { enabled: j.enabled, startAt: j.startAt };
        say(j.receipt && j.receipt.booked ? t('grBooked', { n: j.receipt.booked }) : '✅');
        drawGr();
      } catch (e) { say(t('err')); }
    };
  }
  async function load() {
    try { const r = await fetch('/api/inventory/card-proposals?ts=' + Date.now()); if (r.ok) DATA = await r.json(); } catch (e) { /* offline */ }
    try { const r = await fetch('/api/inventory/goods-receipt-settings?ts=' + Date.now()); if (r.ok) GR = await r.json(); } catch (e) { /* offline */ }
    draw(); drawGr();
  }
  async function send(picks) {
    say('⏳');
    try {
      const r = await fetch('/api/inventory/card-proposals/approve', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ picks }) });
      const j = await r.json().catch(() => ({}));
      if (r.status === 403) return say(t('owner'));
      if (!r.ok) return say(j.error || t('err'));
      const errs = (j.errors || []).map(x => t('e_' + x.error));
      say(t('saved', { i: j.newItems || 0, k: j.linked || 0, g: j.ignored || 0, p: j.prices || 0 }) + (j.receipt && j.receipt.booked ? ' · ' + t('grBooked', { n: j.receipt.booked }) : '') + (errs.length ? ' — ⚠️ ' + [...new Set(errs)].join(', ') : ''));
      OPEN = null;
    } catch (e) { say(t('err')); }
    load();
  }
  $('ic-q').oninput = () => { Q = $('ic-q').value.trim().toLowerCase(); draw(); };
  $('ic-all').onclick = () => {
    const picks = visible().filter(c => !c.decision).map(c => ({ key: c.key, action: c.suggestion.action, itemId: c.suggestion.itemId }));
    if (picks.length && confirm(t(GR && GR.enabled ? 'askAllGr' : 'askAll', { n: picks.length }))) send(picks);
  };
  window.addEventListener('nara-language-changed', () => { draw(); drawGr(); });
  btn.textContent = t('tab');
  btn.addEventListener('click', load);
  // nach inventory-foundation.js (das zuerst «Start» öffnet)
  if (location.hash === '#item-cards') window.addEventListener('load', () => setTimeout(() => btn.click(), 50));
})();
