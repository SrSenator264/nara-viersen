'use strict';
// ✅ Inventur im Tab «📦 Lager»: ein Artikel pro Bildschirm, große Eingabe, ✅ weiter. Am Ende Unterschiede, Inhaber bucht.
// Systembestand wird beim Zählen NICHT gezeigt (erst in der Zusammenfassung). Jede Zahl wird sofort als Entwurf gespeichert.
(() => {
  const L = {
    start: { de: '✅ Inventur starten', ar: '✅ ابدأ الجرد', en: '✅ Start stocktake' },
    resume: { de: '✅ Inventur weiter ({d} / {n})', ar: '✅ كمّل الجرد ({d} / {n})', en: '✅ Continue stocktake ({d} / {n})' },
    what: { de: 'Was zählen?', ar: 'شو بدك تعدّ؟', en: 'What to count?' },
    k_ALL: { de: '📋 Alles', ar: '📋 الكل', en: '📋 Everything' },
    k_UNCOUNTED: { de: '❓ Nur noch nicht gezählte', ar: '❓ بس اللي لسا ما انعدّوا', en: '❓ Only not counted yet' },
    close: { de: 'Schließen', ar: 'سكّر', en: 'Close' },
    loose: { de: 'lose', ar: 'فرط', en: 'loose' }, piece: { de: 'Stk', ar: 'قطعة', en: 'pcs' },
    packOf: { de: '{u} à {s}', ar: '{u} ({s})', en: '{u} of {s}' },
    next: { de: '✅ Weiter', ar: '✅ التالي', en: '✅ Next' }, skip: { de: '⏭️ Überspringen', ar: '⏭️ تخطّى', en: '⏭️ Skip' }, back: { de: '← Zurück', ar: '→ رجوع', en: '← Back' },
    counted: { de: '✔️ gezählt: {q}', ar: '✔️ انعدّ: {q}', en: '✔️ counted: {q}' }, skipped: { de: '⏭️ übersprungen', ar: '⏭️ متخطّى', en: '⏭️ skipped' },
    empty: { de: 'Bitte eine Zahl eingeben (auch 0) — oder überspringen.', ar: 'اكتب رقم (حتى لو 0) — أو تخطّى.', en: 'Enter a number (even 0) — or skip.' },
    unusual: { de: '{q} ist sehr viel mehr als erwartet. Stimmt das?', ar: '{q} أكتر بكتير من المتوقع. متأكد؟', en: '{q} is much more than expected. Is that right?' },
    sumTitle: { de: '📋 Unterschiede', ar: '📋 الفروقات', en: '📋 Differences' },
    sumLine: { de: '{c} gezählt · {s} übersprungen · {o} offen', ar: '{c} انعدّ · {s} متخطّى · {o} باقي', en: '{c} counted · {s} skipped · {o} open' },
    total: { de: 'Unterschied gesamt', ar: 'مجموع الفرق', en: 'Total difference' },
    noPrice: { de: '{n} ohne Preis', ar: '{n} بدون سعر', en: '{n} without price' },
    sys: { de: 'System', ar: 'النظام', en: 'System' }, cnt: { de: 'Gezählt', ar: 'المعدود', en: 'Counted' },
    countMore: { de: '✏️ Weiter zählen', ar: '✏️ كمّل العدّ', en: '✏️ Keep counting' },
    book: { de: '✅ Inventur buchen', ar: '✅ اعتمد الجرد', en: '✅ Book stocktake' },
    askBook: { de: 'Inventur buchen?\n{c} Artikel bekommen den gezählten Bestand. Übersprungene bleiben unverändert.', ar: 'نعتمد الجرد؟\n{c} صنف رح ياخدوا الرقم المعدود. المتخطّى ما بيتغيّر.', en: 'Book the stocktake?\n{c} items get the counted stock. Skipped ones stay unchanged.' },
    booked: { de: '✅ Gebucht: {n} Artikel', ar: '✅ انعتمد: {n} صنف', en: '✅ Booked: {n} items' },
    discard: { de: '🗑️ Inventur verwerfen', ar: '🗑️ إلغاء الجرد', en: '🗑️ Discard stocktake' },
    askDiscard: { de: 'Inventur verwerfen? Gezählte Zahlen gehen verloren, der Bestand bleibt wie er ist.', ar: 'نلغي الجرد؟ الأرقام المعدودة بتروح، والمخزون بيضل متل ما هو.', en: 'Discard the stocktake? Counted numbers are lost, stock stays as it is.' },
    owner: { de: 'Buchen kann nur der Inhaber. Die Zahlen sind gespeichert.', ar: 'الاعتماد للمالك بس. الأرقام محفوظة.', en: 'Only the owner can book. The numbers are saved.' },
    err: { de: 'Nicht gespeichert — nochmal versuchen', ar: 'ما انحفظ — جرّب مرة تانية', en: 'Not saved — try again' },
    e_NO_ITEMS: { de: 'Keine Artikel in dieser Auswahl', ar: 'ما في أصناف بهالاختيار', en: 'No items in this selection' },
    e_BAD_QTY: { de: 'Zahl ungültig (Stück nur ganze Zahlen)', ar: 'الرقم غلط (القطع بس أرقام صحيحة)', en: 'Invalid number (pieces whole numbers only)' },
    unit: { de: '📏 Einheit ändern', ar: '📏 غيّر الوحدة', en: '📏 Change unit' },
  };
  const lang = () => (window.NARA_I18N && window.NARA_I18N.language) || localStorage.getItem('nara.language') || 'de';
  const t = (k, v) => String((L[k] && (L[k][lang()] || L[k].de)) || k).replace(/\{(\w+)\}/g, (_, x) => v && v[x] != null ? v[x] : '');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const loc = () => lang() === 'ar' ? 'ar' : lang() === 'en' ? 'en-GB' : 'de-DE';
  const nf = (n, d = 3) => new Intl.NumberFormat(loc(), { maximumFractionDigits: d }).format(n);
  const eur = n => n == null ? '–' : new Intl.NumberFormat(loc(), { style: 'currency', currency: 'EUR', signDisplay: 'exceptZero' }).format(n);
  const unit = u => u === 'piece' ? t('piece') : u;
  const qty = q => q ? nf(q.value) + ' ' + unit(q.unit) : '';
  const CUx = () => window.NaraCountUnit;
  // Menge (Lagereinheit) → Text in der gewählten Zähleinheit oder kg / l / Stück
  const showIt = (it, q) => { const cu = it.cu && it.cu.current; return cu && CUx() ? CUx().fmt(q / cu.per, cu.kind) : nf(q / it.input.factor) + ' ' + unit(it.input.unit); };
  const parse = v => { const s = String(v == null ? '' : v).trim().replace(',', '.'); return s === '' ? null : Number(s); };

  const panel = document.getElementById('stock');
  if (!panel) return;
  const css = document.createElement('style');
  css.textContent = `#st-bar{margin:4px 0 12px}#st-bar button{min-height:56px;padding:0 22px;border-radius:16px;border:0;background:#15803d;color:#fff;font-weight:800;font-size:17px;cursor:pointer}
#st-ov{position:fixed;inset:0;z-index:9999;background:#fafaf9;overflow:auto;display:flex;justify-content:center}
#st-ov .w{width:100%;max-width:640px;padding:16px;box-sizing:border-box}
#st-ov .top{display:flex;justify-content:space-between;align-items:center;gap:10px}
#st-ov .x{min-height:44px;padding:0 14px;border-radius:12px;border:1px solid #ddd;background:#fff;font-weight:700;cursor:pointer}
#st-ov .prog{height:10px;border-radius:99px;background:#e7e5e4;margin:12px 0;overflow:hidden}#st-ov .prog i{display:block;height:100%;background:#22c55e}
#st-ov .emo{font-size:84px;text-align:center;line-height:1.1;margin-top:10px}
#st-ov .nm{font-size:26px;font-weight:800;text-align:center;margin:6px 0 4px}
#st-ov .st{text-align:center;color:#57534e;min-height:22px}
#st-ov .in{display:flex;align-items:center;gap:10px;margin:14px 0}
#st-ov .in input{flex:1;min-width:0;height:72px;border-radius:18px;border:2px solid #d6d3d1;font-size:34px;font-weight:800;text-align:center;box-sizing:border-box}
#st-ov .in input:focus{border-color:#15803d;outline:none}
#st-ov .in span{flex:0 0 112px;font-size:18px;font-weight:700}#st-ov .in span small{display:block;font-size:13px;font-weight:600;color:#57534e}
#st-ov .cub{display:block;margin:6px auto 0;min-height:40px;padding:0 14px;border-radius:999px;border:1px solid #d6d3d1;background:#fff;font-weight:700;cursor:pointer}
#st-ov .msg{color:#b91c1c;font-weight:700;min-height:22px;text-align:center}
#st-ov .btns{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:12px}
#st-ov .btns button,#st-ov .big{min-height:60px;border-radius:16px;border:1px solid #ddd;background:#fff;font-size:18px;font-weight:700;cursor:pointer}
#st-ov .go{grid-column:1/-1;background:#15803d!important;color:#fff;border:0!important;min-height:72px!important;font-size:22px!important}
#st-ov .big{width:100%;margin:8px 0;text-align:start;padding:0 18px}
#st-ov .ln{display:grid;grid-template-columns:auto 1fr auto;gap:10px;align-items:center;background:#fff;border:1px solid #e7e2d9;border-radius:14px;padding:10px 12px;margin:8px 0}
#st-ov .ln.big2{border-color:#f97316;background:#fff7ed}
#st-ov .ln .e{font-size:30px}#st-ov .ln small{display:block;color:#57534e}
#st-ov .plus{color:#15803d;font-weight:800}#st-ov .minus{color:#b91c1c;font-weight:800}
#st-ov .tot{font-size:22px;font-weight:800;margin:10px 0}`;
  document.head.appendChild(css);
  const bar = document.createElement('div'); bar.id = 'st-bar';
  const tiles = panel.querySelector('#ss-tiles'); tiles.parentNode.insertBefore(bar, tiles);
  let S = null, I = 0, MODE = 'count', SUPS = [];

  async function api(body) {
    const r = await fetch('/api/inventory/stocktake', { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    return { status: r.status, j };
  }
  const done = it => it.count || it.skipped;
  function drawBar() {
    if (S) { const d = S.items.filter(done).length; bar.innerHTML = `<button type="button">${esc(t('resume', { d, n: S.items.length }))}</button>`; }
    else bar.innerHTML = `<button type="button">${esc(t('start'))}</button>`;
    bar.querySelector('button').onclick = () => { if (S) { MODE = 'count'; I = Math.max(0, S.items.findIndex(x => !done(x))); if (I < 0 || S.items.every(done)) MODE = 'sum'; } else MODE = 'pick'; open(); };
  }
  async function refresh() { try { const { j } = await api(); S = j.open || null; } catch (e) { /* offline */ } drawBar(); }

  let ov = null;
  function open() { if (!ov) { ov = document.createElement('div'); ov.id = 'st-ov'; document.body.appendChild(ov); } draw(); }
  function shut() { if (ov) { ov.remove(); ov = null; } drawBar(); const tab = document.getElementById('ss-tab'); if (tab) tab.click(); }
  const head = title => `<div class="top"><b style="font-size:20px">${esc(title)}</b><button type="button" class="x" data-x="1">✖ ${esc(t('close'))}</button></div>`;

  function draw() {
    if (!ov) return;
    if (MODE === 'pick') {
      ov.innerHTML = `<div class="w">${head(t('what'))}
        <button type="button" class="big" data-k="ALL">${esc(t('k_ALL'))}</button><button type="button" class="big" data-k="UNCOUNTED">${esc(t('k_UNCOUNTED'))}</button>
        ${SUPS.map(s => `<button type="button" class="big" data-k="SUPPLIER" data-s="${esc(s.id)}">🚚 ${esc(s.name)} · ${s.count}</button>`).join('')}<p class="msg" id="st-msg"></p></div>`;
      ov.querySelectorAll('[data-k]').forEach(b => b.onclick = async () => {
        const { status, j } = await api({ action: 'start', kind: b.dataset.k, supplierId: b.dataset.s });
        if (status !== 200 && j.code !== 'OPEN_EXISTS') { ov.querySelector('#st-msg').textContent = t('e_' + j.code) !== 'e_' + j.code ? t('e_' + j.code) : (j.error || t('err')); return; }
        if (j.open) S = j.open; else await refresh();
        MODE = 'count'; I = Math.max(0, S.items.findIndex(x => !done(x))); draw();
      });
    } else if (MODE === 'count') {
      const it = S.items[I], n = S.items.length, d = S.items.filter(done).length;
      const unitLabel = unit(it.input.unit);
      const prev = it.count ? it.count.qty : null;
      let inputs;
      const cu = it.cu && it.cu.current;
      if (cu) {  // 📏 gewählte Zähleinheit (+ lose in kg / l / Stück)
        const main = prev != null ? (cu.loose ? Math.floor(prev / cu.per + 1e-9) : Math.round(prev / cu.per * 1000) / 1000) : '';
        const rest = prev != null && cu.loose ? Math.round((prev - main * cu.per) / it.input.factor * 1000) / 1000 : '';
        inputs = `<div class="in"><input id="st-c" inputmode="${cu.whole ? 'numeric' : 'decimal'}" value="${esc(main)}" placeholder="0"><span>${esc(CUx().word(cu.kind))}${cu.contentQty ? `<small>${esc(CUx().contentText(cu))}</small>` : ''}</span></div>`
          + (cu.loose ? `<div class="in"><input id="st-l" inputmode="decimal" value="${esc(rest)}" placeholder="0" aria-label="${esc(t('loose'))}"><span>+ ${esc(unitLabel)} ${esc(t('loose'))}</span></div>` : '');
      } else if (it.pack) {
        const per = it.pack.per / it.input.factor;  // Inhalt je Gebinde in Eingabe-Einheit
        const packs = prev != null ? Math.floor(prev / it.pack.per + 1e-9) : '', rest = prev != null ? Math.round((prev - packs * it.pack.per) / it.input.factor * 1000) / 1000 : '';
        inputs = `<div class="in"><input id="st-p" inputmode="numeric" value="${esc(packs)}" placeholder="0" aria-label="${esc(it.pack.packageUnit)}"><span>× ${esc(t('packOf', { u: it.pack.packageUnit, s: nf(per) + ' ' + unitLabel }))}</span></div>
          <div class="in"><input id="st-l" inputmode="decimal" value="${esc(rest)}" placeholder="0" aria-label="${esc(t('loose'))}"><span>${esc(unitLabel)} ${esc(t('loose'))}</span></div>`;
      } else {
        inputs = `<div class="in"><input id="st-q" inputmode="${it.input.unit === 'piece' ? 'numeric' : 'decimal'}" value="${esc(prev != null ? Math.round(prev / it.input.factor * 1000) / 1000 : '')}" placeholder=""><span>${esc(unitLabel)}</span></div>`;
      }
      const state = it.count ? t('counted', { q: showIt(it, it.count.qty) }) : it.skipped ? t('skipped') : '';
      ov.innerHTML = `<div class="w">${head((I + 1) + ' / ' + n)}<div class="prog"><i style="width:${Math.round(d / n * 100)}%"></i></div>
        <div class="emo">${esc(it.emoji)}</div><div class="nm">${esc(it.name)}</div><div class="st">${esc(state)}</div>${CUx() ? `<button type="button" class="cub" data-a="unit">${esc(t('unit'))}${cu ? ' · ' + esc(CUx().label(cu.kind)) : ''}</button>` : ''}${inputs}
        <p class="msg" id="st-msg"></p>
        <div class="btns"><button type="button" class="go" data-a="next">${esc(t('next'))}</button><button type="button" data-a="back"${I === 0 ? ' disabled' : ''}>${esc(t('back'))}</button><button type="button" data-a="skip">${esc(t('skip'))}</button></div></div>`;
      const first = ov.querySelector('input'); if (first) setTimeout(() => first.focus(), 30);
      ov.querySelectorAll('input').forEach(x => x.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); act('next'); } });
      ov.querySelectorAll('[data-a]').forEach(b => b.onclick = () => act(b.dataset.a));
    } else {
      const s = S.summary, T = s.totals;
      const lines = s.lines.map(l => {
        const neg = l.diff.value < 0, zero = l.diff.value === 0;
        return `<div class="ln${l.big ? ' big2' : ''}"><div class="e">${esc(l.emoji || '📦')}</div><div><b>${esc(l.name)}</b><small>${esc(t('sys'))} <bdi>${esc(qty(l.system))}</bdi> → ${esc(t('cnt'))} <bdi>${esc(qty(l.counted))}</bdi></small></div>
          <div style="text-align:end"><b class="${zero ? '' : neg ? 'minus' : 'plus'}"><bdi>${zero ? '±0' : (neg ? '' : '+') + esc(qty(l.diff))}</bdi></b><small><bdi>${esc(eur(l.diffValue))}</bdi></small></div></div>`;
      }).join('');
      ov.innerHTML = `<div class="w">${head(t('sumTitle'))}<p>${esc(t('sumLine', { c: T.counted, s: T.skipped, o: T.open }))}</p>
        <div class="tot">${esc(t('total'))}: <bdi>${esc(eur(T.diffValue))}</bdi>${T.missingPrice ? ` <small class="muted">(${esc(t('noPrice', { n: T.missingPrice }))})</small>` : ''}</div>
        ${lines}<p class="msg" id="st-msg"></p>
        <div class="btns"><button type="button" class="go" data-a="book"${T.counted ? '' : ' disabled'}>${esc(t('book'))}</button><button type="button" data-a="more">${esc(t('countMore'))}</button><button type="button" data-a="discard">${esc(t('discard'))}</button></div></div>`;
      ov.querySelectorAll('[data-a]').forEach(b => b.onclick = () => act(b.dataset.a));
    }
    ov.querySelector('[data-x]').onclick = shut;
  }

  const say = s => { const m = ov && ov.querySelector('#st-msg'); if (m) m.textContent = s; };
  function step() { I++; if (I >= S.items.length) { const k = S.items.findIndex(x => !done(x)); if (k >= 0) I = k; else { MODE = 'sum'; } } draw(); }
  async function act(a) {
    const it = MODE === 'count' ? S.items[I] : null;
    try {
      if (a === 'unit') { if (await CUx().pick(it)) { const { j } = await api(); if (j.open) S = j.open; draw(); } return; }
      if (a === 'back') { I = Math.max(0, I - 1); return draw(); }
      if (a === 'more') { MODE = 'count'; I = Math.max(0, S.items.findIndex(x => !done(x))); return draw(); }
      if (a === 'skip') { const { status, j } = await api({ action: 'skip', itemId: it.id }); if (status !== 200) return say(j.error || t('err')); S = j.open; return step(); }
      if (a === 'next') {
        let q;
        const cu = it.cu && it.cu.current;
        if (cu) { const c = parse(ov.querySelector('#st-c').value), l = cu.loose ? parse(ov.querySelector('#st-l').value) : null; if (c == null && l == null) return say(t('empty')); if (cu.whole && c != null && Math.abs(c - Math.round(c)) > 1e-9) return say(t('e_BAD_QTY')); q = (c || 0) * cu.per + (l || 0) * it.input.factor; }
        else if (it.pack) { const p = parse(ov.querySelector('#st-p').value), l = parse(ov.querySelector('#st-l').value); if (p == null && l == null) return say(t('empty')); q = (p || 0) * it.pack.per + (l || 0) * it.input.factor; }
        else { const v = parse(ov.querySelector('#st-q').value); if (v == null) return say(t('empty')); q = v * it.input.factor; }
        if (!Number.isFinite(q) || q < 0) return say(t('e_BAD_QTY'));
        q = Math.round(q * 1e6) / 1e6;
        let r = await api({ action: 'count', itemId: it.id, quantity: q });
        if (r.status === 409 && r.j.code === 'UNUSUAL') { if (!confirm(t('unusual', { q: showIt(it, q) }))) return; r = await api({ action: 'count', itemId: it.id, quantity: q, confirm: true }); }
        if (r.status !== 200) return say(r.j.code === 'BAD_QTY' ? t('e_BAD_QTY') : (r.j.error || t('err')));
        S = r.j.open; return step();
      }
      if (a === 'book') {
        if (!confirm(t('askBook', { c: S.summary.totals.counted }))) return;
        const { status, j } = await api({ action: 'book' });
        if (status === 403) return say(t('owner'));
        if (status !== 200) return say(j.error || t('err'));
        S = null; alert(t('booked', { n: j.result.items })); return shut();
      }
      if (a === 'discard') {
        if (!confirm(t('askDiscard'))) return;
        const { status, j } = await api({ action: 'cancel' });
        if (status !== 200) return say(j.error || t('err'));
        S = null; return shut();
      }
    } catch (e) { say(t('err')); }
  }

  // Lieferanten für die Auswahl aus der Lager-Startseite
  async function loadSups() { try { const r = await fetch('/api/inventory/stock-screen?ts=' + Date.now()); if (r.ok) SUPS = (await r.json()).suppliers || []; } catch (e) { /* offline */ } }
  const tab = document.getElementById('ss-tab');
  if (tab) tab.addEventListener('click', () => { refresh(); loadSups(); });
  window.addEventListener('nara-language-changed', () => { drawBar(); draw(); });
  drawBar();
})();
