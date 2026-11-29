'use strict';
// Tab «Alte Rechnungen → Artikel & Preise» in inventory-foundation.html.
// Läuft VOR inventory-foundation.js, damit dessen Tab-Logik den neuen Tab mit übernimmt.
// Speichert nur Stammdaten + Preisverlauf: kein Bestand, keine Rechnung, keine Buchung, nicht im Wareneinsatz.
(() => {
  const L = {
    tab: { de: '📚 Alte Rechnungen', ar: '📚 فواتير قديمة', en: '📚 Old invoices' },
    title: { de: 'Alte Rechnungen → Artikel & Preise', ar: 'فواتير قديمة ← أصناف وأسعار', en: 'Old invoices → items & prices' },
    help: { de: 'Mehrere alte Einkaufsrechnungen auf einmal hochladen. Die KI liest Artikel, Lieferant, Einheit, Preis und Datum. Gespeichert wird erst nach deiner Freigabe — nur Artikelstamm und Preisverlauf: kein Bestand, keine Rechnung, keine Buchung, nicht im Wareneinsatz.', ar: 'ارفع كذا فاتورة شراء قديمة دفعة وحدة. الذكاء الاصطناعي بيقرا الصنف والمورّد والوحدة والسعر والتاريخ. ما بينحفظ شي قبل موافقتك — بس قاعدة الأصناف وتاريخ الأسعار: بدون مخزون، بدون فاتورة، بدون قيد، وما بتدخل بتكلفة البضاعة.', en: 'Upload several old purchase invoices at once. AI reads item, supplier, unit, price and date. Nothing is saved until you approve — only the item catalog and price history: no stock, no invoice, no booking, not in cost of goods.' },
    pick: { de: 'PDF / Fotos wählen (max. {n})', ar: 'اختار PDF أو صور (أكتر شي {n})', en: 'Choose PDFs / photos (max {n})' },
    start: { de: 'Lesen starten ({n} Dateien)', ar: 'ابدأ القراءة ({n} ملف)', en: 'Start reading ({n} files)' },
    noKey: { de: 'Für das Lesen braucht es ANTHROPIC_API_KEY oder GEMINI_API_KEY in der .env.', ar: 'للقراءة لازم ANTHROPIC_API_KEY أو GEMINI_API_KEY بملف .env.', en: 'Reading needs ANTHROPIC_API_KEY or GEMINI_API_KEY in .env.' },
    tooMany: { de: 'Höchstens {n} Dateien pro Stapel', ar: 'أكتر شي {n} ملف بالدفعة', en: 'At most {n} files per batch' },
    upFail: { de: 'Hochladen fehlgeschlagen', ar: 'ما زبط الرفع', en: 'Upload failed' },
    jobs: { de: 'Letzte Stapel', ar: 'آخر الدفعات', en: 'Recent batches' },
    progress: { de: '{r} von {t} gelesen · {f} fehlgeschlagen · {n} Positionen', ar: 'انقرا {r} من {t} · {f} ما انقرا · {n} سطر', en: '{r} of {t} read · {f} failed · {n} lines' },
    reading: { de: 'KI liest… (pro Rechnung ca. 10–60 Sek.)', ar: 'الذكاء الاصطناعي عم يقرا… (كل فاتورة تقريباً 10–60 ثانية)', en: 'AI is reading… (about 10–60 s per invoice)' },
    failed: { de: 'nicht gelesen', ar: 'ما انقرا', en: 'not read' },
    hSup: { de: 'Lieferant', ar: 'المورّد', en: 'Supplier' }, hDate: { de: 'Datum', ar: 'التاريخ', en: 'Date' }, hNr: { de: 'Rechnung', ar: 'الفاتورة', en: 'Invoice' },
    hName: { de: 'Artikel (Rechnung)', ar: 'الصنف (بالفاتورة)', en: 'Item (invoice)' }, hAct: { de: 'Zuordnung', ar: 'الربط', en: 'Mapping' },
    hPack: { de: 'Inhalt je Gebinde', ar: 'المحتوى بالعبوة', en: 'Content per pack' }, hPrice: { de: 'Preis je Gebinde', ar: 'سعر العبوة', en: 'Pack price' }, hBase: { de: 'Basispreis', ar: 'سعر الوحدة', en: 'Base price' },
    aLink: { de: 'Mit Artikel verknüpfen', ar: 'اربط بصنف موجود', en: 'Link to item' }, aNew: { de: 'Neuer Artikel', ar: 'صنف جديد', en: 'New item' }, aSkip: { de: 'Überspringen', ar: 'تجاهل', en: 'Skip' },
    n_NOT_GOODS: { de: 'keine Ware (Pfand/Rabatt/Fracht)', ar: 'مو بضاعة (Pfand/خصم/توصيل)', en: 'not goods (deposit/discount/freight)' },
    n_ALREADY_IMPORTED: { de: 'schon importiert', ar: 'مستوردة قبل', en: 'already imported' },
    n_UNIT_UNKNOWN: { de: 'Inhalt/Einheit prüfen', ar: 'راجع المحتوى/الوحدة', en: 'check content/unit' },
    n_NO_DATE: { de: 'Datum fehlt', ar: 'التاريخ ناقص', en: 'date missing' },
    save: { de: 'Ausgewählte speichern ({n})', ar: 'احفظ المحدّد ({n})', en: 'Save selected ({n})' },
    ask: { de: '{n} Positionen als Artikel + Preisverlauf speichern?\nBestand, Rechnungen und Buchhaltung bleiben unverändert.', ar: 'نحفظ {n} سطر كأصناف وتاريخ أسعار؟\nالمخزون والفواتير والمحاسبة ما بيتغيّروا.', en: 'Save {n} lines as items + price history?\nStock, invoices and accounting stay unchanged.' },
    saved: { de: '✅ {p} Preise · {i} neue Artikel · {s} neue Lieferanten · {e} Fehler', ar: '✅ {p} سعر · {i} صنف جديد · {s} مورّد جديد · {e} غلط', en: '✅ {p} prices · {i} new items · {s} new suppliers · {e} errors' },
    saveFail: { de: 'Speichern fehlgeschlagen', ar: 'ما انحفظ', en: 'Save failed' },
    e_NO_DATE: { de: 'Datum fehlt', ar: 'التاريخ ناقص', en: 'date missing' }, e_UNIT_UNKNOWN: { de: 'Einheit unklar', ar: 'الوحدة مو واضحة', en: 'unit unclear' }, e_NO_ITEM: { de: 'Artikel wählen', ar: 'اختار صنف', en: 'choose item' }, e_UNIT_MISMATCH: { de: 'Einheit passt nicht zum Artikel', ar: 'الوحدة ما بتناسب الصنف', en: 'unit does not fit item' },
    choose: { de: '— Artikel wählen —', ar: '— اختار صنف —', en: '— choose item —' },
    owner: { de: 'Nur der Inhaber kann alte Rechnungen importieren.', ar: 'بس المالك بيقدر يستورد الفواتير القديمة.', en: 'Only the owner can import old invoices.' },
  };
  const lang = () => (window.NARA_I18N && window.NARA_I18N.language) || localStorage.getItem('nara.language') || 'de';
  const t = (k, v) => String((L[k] && (L[k][lang()] || L[k].de)) || k).replace(/\{(\w+)\}/g, (_, x) => v && v[x] != null ? v[x] : '');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const eur = n => n == null ? '–' : new Intl.NumberFormat(lang() === 'ar' ? 'ar' : lang() === 'en' ? 'en-GB' : 'de-DE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 4 }).format(n);
  const perBase = r => r.unitPrice == null ? '–' : r.baseUnit === 'g' ? eur(r.unitPrice * 1000) + '/kg' : r.baseUnit === 'ml' ? eur(r.unitPrice * 1000) + '/l' : eur(r.unitPrice) + '/Stk';

  const nav = document.querySelector('nav.tabs'), main = document.querySelector('main');
  if (!nav || !main) return;
  const btn = document.createElement('button'); btn.dataset.tab = 'history-import'; btn.id = 'ci-tab'; nav.appendChild(btn);
  const panel = document.createElement('section'); panel.id = 'history-import'; panel.className = 'panel'; main.appendChild(panel);
  panel.innerHTML = '<div class="card"><h2 id="ci-title"></h2><p class="muted" id="ci-help"></p><p class="danger" id="ci-nokey" hidden></p>'
    + '<label><span id="ci-pick"></span><input id="ci-files" type="file" multiple accept=".pdf,application/pdf,image/png,image/jpeg"></label>'
    + '<p><button type="button" id="ci-start" disabled></button></p><p id="ci-msg" role="status"></p></div>'
    + '<div class="card" id="ci-job" hidden></div><div class="card"><h3 id="ci-jobs-h"></h3><table class="table"><tbody id="ci-jobs"></tbody></table></div>';
  const $ = id => document.getElementById(id);
  let META = { maxFiles: 20, aiReady: false, jobs: [] }, JOB = null, ITEMS = [], EDIT = {}, timer = null;

  function labels() {
    btn.textContent = t('tab'); $('ci-title').textContent = t('title'); $('ci-help').textContent = t('help'); $('ci-nokey').textContent = t('noKey');
    $('ci-pick').textContent = t('pick', { n: META.maxFiles }); $('ci-jobs-h').textContent = t('jobs');
    $('ci-start').textContent = t('start', { n: ($('ci-files').files || []).length });
  }
  const say = s => { $('ci-msg').textContent = s; };
  async function loadMeta() {
    try { const r = await fetch('/api/inventory/historical-import?ts=' + Date.now()); if (r.status === 403) { say(t('owner')); return; } if (r.ok) META = await r.json(); } catch (e) { /* offline */ }
    $('ci-nokey').hidden = !!META.aiReady; labels(); drawJobs();
  }
  function drawJobs() {
    $('ci-jobs').innerHTML = (META.jobs || []).map(j => `<tr><td>${esc(new Date(j.createdAt).toLocaleString())}</td><td>${esc(t('progress', { r: j.read, t: j.files, f: j.failed, n: j.rows }))}</td><td>${esc(j.status)}</td><td><button type="button" data-job="${esc(j.id)}">→</button></td></tr>`).join('');
    document.querySelectorAll('[data-job]').forEach(b => b.onclick = () => openJob(b.dataset.job));
  }
  async function openJob(id) {
    clearTimeout(timer);
    try { const r = await fetch('/api/inventory/historical-import/' + encodeURIComponent(id) + '?ts=' + Date.now()); const j = await r.json(); if (!r.ok) return say(j.error || t('upFail')); if (!JOB || JOB.id !== id) EDIT = {}; JOB = j.job; ITEMS = j.items || []; } catch (e) { return; }
    drawJob();
    if (JOB.status === 'READING') timer = setTimeout(() => openJob(id), 3000); else loadMeta();
  }
  const rowState = r => ({ ...r, ...(EDIT[r.rowId] || {}) });
  function drawJob() {
    const el = $('ci-job'); if (!JOB) { el.hidden = true; return; } el.hidden = false;
    const f = JOB.files, read = f.filter(x => x.status === 'READ').length, failed = f.filter(x => x.status === 'FAILED');
    const fails = failed.map(x => `<li>⚠️ ${esc(x.filename)} — ${esc(t('failed'))} (${esc(x.error || '')})</li>`).join('');
    const opts = (sel) => `<option value="">${esc(t('choose'))}</option>` + ITEMS.map(i => `<option value="${esc(i.id)}"${i.id === sel ? ' selected' : ''}>${esc(i.name)}${i.baseUnit ? ' (' + esc(i.baseUnit) + ')' : ''}</option>`).join('');
    const rows = (JOB.rows || []).map(rowState);
    el.innerHTML = `<h3>${esc(t('progress', { r: read, t: f.length, f: failed.length, n: rows.length }))}</h3>${JOB.status === 'READING' ? `<p class="muted">⏳ ${esc(t('reading'))}</p>` : ''}${fails ? '<ul>' + fails + '</ul>' : ''}
      <div style="overflow:auto"><table class="table"><thead><tr><th></th><th>${esc(t('hSup'))}</th><th>${esc(t('hDate'))}</th><th>${esc(t('hNr'))}</th><th>${esc(t('hName'))}</th><th>${esc(t('hAct'))}</th><th>${esc(t('hPack'))}</th><th>${esc(t('hPrice'))}</th><th>${esc(t('hBase'))}</th></tr></thead><tbody>
      ${rows.map(r => `<tr data-row="${esc(r.rowId)}"${r.alreadyImported ? ' style="opacity:.5"' : ''}><td><input type="checkbox" data-k="sel" ${r.action !== 'SKIP' ? 'checked' : ''} ${r.alreadyImported ? 'disabled' : ''}></td>
        <td>${esc(r.supplierName)}</td><td><input type="date" data-k="invoiceDate" value="${esc(r.invoiceDate || '')}" dir="ltr"></td><td dir="ltr">${esc(r.invoiceNumber)}</td>
        <td><b>${esc(r.originalName)}</b>${r.code ? `<br><small class="muted" dir="ltr">${esc(r.code)}</small>` : ''}${r.note ? `<br><small class="danger">${esc(t('n_' + r.note))}</small>` : ''}</td>
        <td><select data-k="action"><option value="LINK"${r.action === 'LINK' ? ' selected' : ''}>${esc(t('aLink'))}</option><option value="NEW"${r.action === 'NEW' ? ' selected' : ''}>${esc(t('aNew'))}</option><option value="SKIP"${r.action === 'SKIP' ? ' selected' : ''}>${esc(t('aSkip'))}</option></select>
          ${r.action === 'LINK' ? `<select data-k="itemId">${opts(r.itemId)}</select>` : r.action === 'NEW' ? `<input data-k="name" value="${esc(r.name != null ? r.name : r.suggestedName)}">` : ''}</td>
        <td dir="ltr"><input type="number" step=".001" data-k="packageContent" value="${esc(r.packageContent == null ? '' : r.packageContent)}" style="width:80px"> <input data-k="packageContentUnit" value="${esc(r.packageContentUnit || '')}" style="width:50px"> <small class="muted">${esc(r.packageUnit || '')}</small></td>
        <td dir="ltr"><input type="number" step=".01" data-k="packagePrice" value="${esc(r.packagePrice == null ? '' : r.packagePrice)}" style="width:90px"></td><td dir="ltr">${esc(perBase(r))}</td></tr>`).join('')}
      </tbody></table></div><p><button type="button" id="ci-save"></button></p>`;
    el.querySelectorAll('[data-row]').forEach(tr => tr.querySelectorAll('[data-k]').forEach(inp => inp.onchange = () => {
      const id = tr.dataset.row, k = inp.dataset.k, e = (EDIT[id] ??= {});
      if (k === 'sel') e.action = inp.checked ? ((JOB.rows.find(x => x.rowId === id) || {}).itemId ? 'LINK' : 'NEW') : 'SKIP';
      else e[k] = inp.type === 'number' ? (inp.value === '' ? null : Number(inp.value)) : inp.value;
      if (k === 'action' || k === 'sel') drawJob(); else updSave();
    }));
    updSave();
    $('ci-save').onclick = save;
  }
  const chosen = () => (JOB ? JOB.rows : []).map(rowState).filter(r => r.action !== 'SKIP' && !r.alreadyImported);
  function updSave() { const b = $('ci-save'); if (!b) return; const n = chosen().length; b.textContent = '💾 ' + t('save', { n }); b.disabled = !n || JOB.status === 'READING'; }
  async function save() {
    const rows = chosen(); if (!rows.length || !confirm(t('ask', { n: rows.length }))) return;
    $('ci-save').disabled = true;
    try {
      const r = await fetch('/api/inventory/historical-import/' + encodeURIComponent(JOB.id) + '/approve', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rows: rows.map(x => ({ rowId: x.rowId, ...(EDIT[x.rowId] || {}), action: x.action, itemId: x.itemId, name: x.name != null ? x.name : x.suggestedName })) }) });
      const j = await r.json().catch(() => ({}));
      say(r.ok ? t('saved', { p: j.prices, i: j.newItems, s: j.newSuppliers, e: (j.errors || []).length }) + ((j.errors || []).length ? ' — ' + j.errors.slice(0, 5).map(x => t('e_' + x.error)).join(', ') : '') : (j.error || t('saveFail')));
    } catch (e) { say(t('saveFail')); }
    EDIT = {}; openJob(JOB.id);
  }
  const b64 = f => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = no; r.readAsDataURL(f); });
  $('ci-files').onchange = () => { const n = $('ci-files').files.length; $('ci-start').disabled = !n || !META.aiReady; labels(); if (n > META.maxFiles) { say(t('tooMany', { n: META.maxFiles })); $('ci-start').disabled = true; } else say(''); };
  $('ci-start').onclick = async () => {
    const fl = [...$('ci-files').files]; if (!fl.length) return;
    $('ci-start').disabled = true; say('⏳ ' + t('reading'));
    try {
      const files = await Promise.all(fl.map(async f => ({ filename: f.name, mime: f.type, data: await b64(f) })));
      const r = await fetch('/api/inventory/historical-import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ files }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { say(r.status === 403 ? t('owner') : r.status === 409 ? t('noKey') : (j.error || t('upFail'))); $('ci-start').disabled = false; return; }
      $('ci-files').value = ''; labels(); openJob(j.id);
    } catch (e) { say(t('upFail')); $('ci-start').disabled = false; }
  };
  window.addEventListener('nara-language-changed', () => { labels(); drawJob(); drawJobs(); });
  labels();
  btn.addEventListener('click', loadMeta);
  if (location.hash === '#history-import') setTimeout(() => { btn.click(); }, 0);
  else loadMeta();
})();
