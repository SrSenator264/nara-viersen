'use strict';
// 📏 Zähleinheit wählen (Inventur + Lager-Karte): window.NaraCountUnit.pick(item) → Promise<true wenn gespeichert>.
// Ändert nur Anzeige/Eingabe; der Bestand bleibt wie er ist (POST /api/inventory/count-unit, count-unit.js).
(() => {
  const L = {
    k_piece: { de: '🔢 Stück', ar: '🔢 قطعة', en: '🔢 piece' }, k_bag: { de: '🛍️ Beutel', ar: '🛍️ كيس', en: '🛍️ bag' },
    k_box: { de: '📦 Karton', ar: '📦 كرتونة', en: '📦 box' }, k_can: { de: '🥫 Dose', ar: '🥫 علبة', en: '🥫 can' },
    k_bottle: { de: '🍾 Flasche', ar: '🍾 قنينة', en: '🍾 bottle' }, k_bucket: { de: '🪣 Eimer', ar: '🪣 سطل', en: '🪣 bucket' },
    k_kg: { de: '⚖️ kg', ar: '⚖️ كيلو', en: '⚖️ kg' }, k_g: { de: '⚖️ g', ar: '⚖️ غرام', en: '⚖️ g' },
    k_l: { de: '🧴 Liter', ar: '🧴 لتر', en: '🧴 litre' }, k_ml: { de: '🧴 ml', ar: '🧴 مل', en: '🧴 ml' },
    u_piece: { de: 'Stück', ar: 'قطعة', en: 'pcs' }, u_kg: { de: 'kg', ar: 'كغ', en: 'kg' }, u_g: { de: 'g', ar: 'غ', en: 'g' }, u_l: { de: 'l', ar: 'ل', en: 'l' }, u_ml: { de: 'ml', ar: 'مل', en: 'ml' },
    title: { de: '📏 Wie zählst du {n}?', ar: '📏 بشو بتعدّ {n}؟', en: '📏 How do you count {n}?' },
    inside: { de: 'Wie viel ist in 1 {k}?', ar: 'قديش في بـ 1 {k}؟', en: 'How much is in 1 {k}?' },
    pieceW: { de: 'Wie viel wiegt 1 Stück?', ar: 'قديش وزن القطعة؟', en: 'How much does 1 piece weigh?' },
    fromInv: { de: 'Vorschlag aus der Rechnung: {s}', ar: 'اقتراح من الفاتورة: {s}', en: 'Suggested from invoice: {s}' },
    note: { de: 'Nur Anzeige und Eingabe — der Bestand ändert sich nicht.', ar: 'بيغيّر العرض والإدخال بس — المخزون ما بيتغيّر.', en: 'Only display and input — stock does not change.' },
    save: { de: '💾 Speichern', ar: '💾 احفظ', en: '💾 Save' }, reset: { de: '↩️ Standard', ar: '↩️ الافتراضي', en: '↩️ Default' }, close: { de: 'Schließen', ar: 'سكّر', en: 'Close' },
    err: { de: 'Nicht gespeichert — nochmal versuchen', ar: 'ما انحفظ — جرّب مرة تانية', en: 'Not saved — try again' },
    e_BAD_CONTENT: { de: 'Bitte den Inhalt eingeben (mehr als 0, Stück ganze Zahl)', ar: 'اكتب قديش فيها (أكتر من 0، والقطع رقم صحيح)', en: 'Enter the content (more than 0, pieces whole number)' },
    e_WRONG_UNIT: { de: 'Diese Einheit passt nicht zu dem Artikel', ar: 'هالوحدة ما بتمشي مع هالصنف', en: 'This unit does not fit this item' },
    e_BAD_ITEM_UNIT: { de: 'Artikel hat keine bekannte Einheit', ar: 'الصنف ما إلو وحدة معروفة', en: 'Item has no known unit' },
  };
  const lang = () => (window.NARA_I18N && window.NARA_I18N.language) || localStorage.getItem('nara.language') || 'de';
  const t = (k, v) => String((L[k] && (L[k][lang()] || L[k].de)) || k).replace(/\{(\w+)\}/g, (_, x) => v && v[x] != null ? v[x] : '');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const loc = () => lang() === 'ar' ? 'ar' : lang() === 'en' ? 'en-GB' : 'de-DE';
  const nf = (n, d = 3) => new Intl.NumberFormat(loc(), { maximumFractionDigits: d }).format(n);
  const PACKS = ['bag', 'box', 'can', 'bottle', 'bucket'];
  const KINDS = { g: ['piece', ...PACKS, 'kg', 'g'], ml: ['piece', ...PACKS, 'l', 'ml'], piece: ['piece', ...PACKS] };
  const CONTENT = { g: ['kg', 'g'], ml: ['l', 'ml'], piece: ['piece'] };
  const needs = (k, dim) => PACKS.includes(k) || (k === 'piece' && dim !== 'piece');
  const label = k => t('k_' + k);                                  // «🛍️ كيس»
  const word = k => label(k).replace(/^\S+\s/, '');                // «كيس»
  const unitWord = u => t('u_' + u);
  const fmt = (q, k) => nf(q, 2) + ' ' + word(k);                  // «3 كيس»
  const contentText = cu => cu && cu.contentQty ? '1 ' + word(cu.kind) + ' = ' + nf(cu.contentQty) + ' ' + unitWord(cu.contentUnit) : '';

  const css = document.createElement('style');
  css.textContent = `#cu-ov{position:fixed;inset:0;z-index:10000;background:rgba(0,0,0,.45);display:flex;align-items:flex-end;justify-content:center}
#cu-ov .w{width:100%;max-width:560px;max-height:92vh;overflow:auto;background:#fff;border-radius:22px 22px 0 0;padding:16px;box-sizing:border-box}
@media(min-width:600px){#cu-ov{align-items:center}#cu-ov .w{border-radius:22px}}
#cu-ov .top{display:flex;justify-content:space-between;gap:10px;align-items:center}
#cu-ov .x{min-height:44px;padding:0 14px;border-radius:12px;border:1px solid #ddd;background:#fff;font-weight:700;cursor:pointer}
#cu-ov .g{display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:8px;margin:12px 0}
#cu-ov .g button{min-height:58px;border-radius:14px;border:2px solid #e7e5e4;background:#fafaf9;font-size:17px;font-weight:700;cursor:pointer}
#cu-ov .g button.on{border-color:#15803d;background:#f0fdf4}
#cu-ov .c{display:flex;gap:8px;align-items:center;margin:8px 0}
#cu-ov .c input{flex:1;min-width:0;height:60px;border-radius:14px;border:2px solid #d6d3d1;font-size:28px;font-weight:800;text-align:center}
#cu-ov .c select{height:60px;border-radius:14px;border:2px solid #d6d3d1;font-size:18px;font-weight:700;padding:0 10px;background:#fff}
#cu-ov .c b{font-size:18px}
#cu-ov .hint{color:#57534e;font-size:14px;margin:4px 0}
#cu-ov .msg{color:#b91c1c;font-weight:700;min-height:22px}
#cu-ov .btns{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px}
#cu-ov .btns button{min-height:56px;border-radius:14px;border:1px solid #ddd;background:#fff;font-size:17px;font-weight:700;cursor:pointer}
#cu-ov .btns .go{grid-column:1/-1;background:#15803d;color:#fff;border:0}`;
  document.head.appendChild(css);

  // item: { id, name, cu: { dim, current, suggest } }
  function pick(item) {
    return new Promise(resolve => {
      const cu = item.cu || {}, dim = cu.dim;
      if (!dim) { alert(t('e_BAD_ITEM_UNIT')); return resolve(false); }
      const cur = cu.current, sug = cu.suggest;
      let kind = cur ? cur.kind : sug ? sug.kind : null;
      let cQty = cur && cur.contentQty ? cur.contentQty : sug ? sug.contentQty : '';
      let cUnit = cur && cur.contentUnit ? cur.contentUnit : sug ? sug.contentUnit : CONTENT[dim][0];
      const ov = document.createElement('div'); ov.id = 'cu-ov'; document.body.appendChild(ov);
      const end = v => { ov.remove(); resolve(v); };
      const say = s => { const m = ov.querySelector('.msg'); if (m) m.textContent = s; };
      function draw() {
        const need = kind && needs(kind, dim);
        const content = need ? `<p style="margin:10px 0 0;font-weight:700">${esc(kind === 'piece' ? t('pieceW') : t('inside', { k: word(kind) }))}</p>
          <div class="c"><b>1 ${esc(word(kind))} =</b><input id="cu-q" inputmode="decimal" value="${esc(cQty)}" placeholder="0">
          ${CONTENT[dim].length > 1 ? `<select id="cu-u">${CONTENT[dim].map(u => `<option value="${u}"${u === cUnit ? ' selected' : ''}>${esc(unitWord(u))}</option>`).join('')}</select>` : `<b>${esc(unitWord(CONTENT[dim][0]))}</b>`}</div>
          ${sug ? `<p class="hint">${esc(t('fromInv', { s: sug.packageUnit + ' = ' + nf(sug.contentQty) + ' ' + unitWord(sug.contentUnit) }))}</p>` : ''}` : '';
        ov.innerHTML = `<div class="w" role="dialog" aria-modal="true"><div class="top"><b style="font-size:19px">${esc(t('title', { n: item.name }))}</b><button type="button" class="x" data-x="1">✖ ${esc(t('close'))}</button></div>
          <div class="g">${KINDS[dim].map(k => `<button type="button" data-k="${k}" class="${k === kind ? 'on' : ''}">${esc(label(k))}</button>`).join('')}</div>
          ${content}<p class="hint">${esc(t('note'))}</p><p class="msg"></p>
          <div class="btns"><button type="button" class="go" data-a="save"${kind ? '' : ' disabled'}>${esc(t('save'))}</button>${cur ? `<button type="button" data-a="reset">${esc(t('reset'))}</button>` : ''}</div></div>`;
        ov.querySelector('[data-x]').onclick = () => end(false);
        ov.querySelectorAll('[data-k]').forEach(b => b.onclick = () => { keep(); kind = b.dataset.k; draw(); });
        ov.querySelectorAll('[data-a]').forEach(b => b.onclick = () => send(b.dataset.a));
        const q = ov.querySelector('#cu-q'); if (q) { setTimeout(() => q.focus(), 30); q.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); send('save'); } }; }
      }
      function keep() { const q = ov.querySelector('#cu-q'), u = ov.querySelector('#cu-u'); if (q) cQty = q.value.trim().replace(',', '.'); if (u) cUnit = u.value; }
      async function send(a) {
        keep();
        const body = a === 'reset' ? { itemId: item.id, kind: null } : { itemId: item.id, kind, contentQty: needs(kind, dim) ? (cQty === '' ? null : Number(cQty)) : undefined, contentUnit: dim === 'piece' ? 'piece' : cUnit };
        if (a === 'save' && needs(kind, dim) && !(Number(cQty) > 0)) return say(t('e_BAD_CONTENT'));
        try {
          const r = await fetch('/api/inventory/count-unit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
          const j = await r.json().catch(() => ({}));
          if (!r.ok) return say(L['e_' + j.code] ? t('e_' + j.code) : (j.error || t('err')));
          end(true);
        } catch (e) { say(t('err')); }
      }
      ov.addEventListener('click', e => { if (e.target === ov) end(false); });
      draw();
    });
  }
  window.NaraCountUnit = { pick, label, word, fmt, contentText, unitWord };
})();
