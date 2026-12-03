'use strict';
// Verbrauch (stock-rules.html): Regeln «Position/Option enthält X → Lagerartikel −Menge», Inventur, Aktivieren. Dreisprachig.
(function () {
  const L = {
    de: { title: '📉 Verbrauch & Bestand', home: '← Buchhaltung', status: 'Status', on: 'Aktiv seit', off: 'Aus — es wird nichts abgebucht.', start: 'Jetzt starten', stop: 'Ausschalten', pending: n => n + ' Bestellungen warten auf Buchung', movs: n => n + ' Buchungen bisher',
      hint: 'Erst Anfangsbestand eintragen (Inventur), dann starten. Gebucht wird jede abgeschlossene Bestellung (Kasse, Lieferando, Uber …) genau einmal, ab dem Startzeitpunkt.',
      rules: 'Regeln', add: '+ Regel', preset: 'Vorschlag laden (Loco)', save: 'Regeln speichern', saved: 'Gespeichert.', label: 'Name', match: 'Trifft, wenn der Name enthält (mit | trennen)', exclude: 'Ausnahmen (mit | trennen)', brand: 'Nur Marke (leer = alle, z. B. loco)', target: 'Gilt für', tItem: 'Position', tOption: 'Option / Soße', tBoth: 'Beides', per: 'Menge je Stück', item: 'Lagerartikel', pick: '— wählen —', newItem: '+ neuer Artikel', newName: 'Artikelname', unit: 'Einheit', open: 'Anfangsbestand', preview: 'Trifft im Menü', none: 'Kein Treffer im Menü — Schreibweise prüfen', del: 'Entfernen',
      stock: 'Bestand', count: 'Zählen', counted: 'Bestand gesetzt.', err: 'Fehler beim Speichern.', units: { piece: 'Stück/Portion', g: 'g', kg: 'kg', ml: 'ml', l: 'l' } },
    ar: { title: '📉 الاستهلاك والمخزون', home: '← المحاسبة', status: 'الحالة', on: 'شغّال من', off: 'مطفي — ما بينخصم شي.', start: 'ابدأ هلأ', stop: 'أطفي', pending: n => n + ' طلب بانتظار التسجيل', movs: n => n + ' حركة لحد هلأ',
      hint: 'اكتب الجرد (الكمية الحالية) أول، بعدين ابدأ. كل طلب مكتمل (كاشير، ليفراندو، أوبر…) بينخصم مرة وحدة من وقت البداية.',
      rules: 'القواعد', add: '+ قاعدة', preset: 'حمّل اقتراح (لوكو)', save: 'احفظ القواعد', saved: 'انحفظ.', label: 'الاسم', match: 'بتنطبق إذا الاسم فيه (افصل بـ |)', exclude: 'استثناءات (افصل بـ |)', brand: 'بس لماركة (فاضي = الكل، مثلاً loco)', target: 'بتشمل', tItem: 'صنف', tOption: 'خيار / صوص', tBoth: 'الاثنين', per: 'الكمية لكل وحدة', item: 'صنف المخزون', pick: '— اختار —', newItem: '+ صنف جديد', newName: 'اسم الصنف', unit: 'الوحدة', open: 'الكمية الحالية', preview: 'بينطبق على بالمنيو', none: 'ما في تطابق بالمنيو — تأكد من الكتابة', del: 'احذف',
      stock: 'المخزون', count: 'جرد', counted: 'انحفظ الجرد.', err: 'صار خطأ بالحفظ.', units: { piece: 'قطعة/حصة', g: 'غ', kg: 'كغ', ml: 'مل', l: 'ل' } },
    en: { title: '📉 Usage & stock', home: '← Accounting', status: 'Status', on: 'Active since', off: 'Off — nothing is deducted.', start: 'Start now', stop: 'Turn off', pending: n => n + ' orders waiting to be booked', movs: n => n + ' bookings so far',
      hint: 'Enter the opening count first, then start. Every completed order (till, Lieferando, Uber …) is booked exactly once from the start time.',
      rules: 'Rules', add: '+ Rule', preset: 'Load suggestion (Loco)', save: 'Save rules', saved: 'Saved.', label: 'Name', match: 'Matches when the name contains (separate with |)', exclude: 'Exceptions (separate with |)', brand: 'Only brand (empty = all, e.g. loco)', target: 'Applies to', tItem: 'Item', tOption: 'Option / sauce', tBoth: 'Both', per: 'Quantity each', item: 'Stock item', pick: '— choose —', newItem: '+ new item', newName: 'Item name', unit: 'Unit', open: 'Opening stock', preview: 'Matches in menu', none: 'No match in the menu — check the spelling', del: 'Remove',
      stock: 'Stock', count: 'Count', counted: 'Stock set.', err: 'Could not save.', units: { piece: 'piece/portion', g: 'g', kg: 'kg', ml: 'ml', l: 'l' } },
  };
  const lang = () => { const l = String(document.documentElement.lang || localStorage.getItem('nara.language') || 'de').slice(0, 2); return L[l] ? l : 'de'; };
  const t = () => L[lang()], loc = () => ({ de: 'de-DE', ar: 'ar', en: 'en-GB' })[lang()];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = id => document.getElementById(id), main = $('sr-main');
  const dt = v => { try { return new Intl.DateTimeFormat(loc(), { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(v)); } catch (e) { return v; } };
  const num = n => new Intl.NumberFormat(loc(), { maximumFractionDigits: 2 }).format(Number(n) || 0);
  const PRESET = [
    { label: 'Loco Brötchen (3 für 2)', target: 'item', match: '3 für 2', exclude: 'hot dog', perUnit: 3, newItem: { name: 'Loco Burger-Brötchen', unit: 'piece', openingStock: 0 } },
    { label: 'Loco Cheese Sauce', target: 'both', match: 'cheese sauce|cheesesauce', exclude: 'chilli|chili|garlic|knoblauch', perUnit: 1, newItem: { name: 'Loco Cheese Sauce', unit: 'piece', openingStock: 0 } },
    { label: 'Loco Truffle Mayo', target: 'both', match: 'truffle mayo|truffel mayo|trüffel mayo', exclude: '', perUnit: 1, newItem: { name: 'Loco Truffle Mayo', unit: 'piece', openingStock: 0 } },
  ];
  let S = null, rules = [];

  async function api(path, body) { const r = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || r.status); return j; }

  function ruleHtml(r, i) {
    const opts = S.items.map(x => `<option value="${esc(x.id)}"${r.inventoryItemId === x.id ? ' selected' : ''}>${esc(x.name)}</option>`).join('');
    const isNew = !r.inventoryItemId && r.newItem, ni = r.newItem || { name: '', unit: 'piece', openingStock: 0 };
    return `<div class="rule" data-i="${i}"><div class="row"><label>${esc(t().label)}<input data-f="label" value="${esc(r.label)}"></label><label>${esc(t().per)}<input data-f="perUnit" type="number" step="any" min="0" value="${esc(r.perUnit)}"></label></div>
      <div class="row"><label>${esc(t().match)}<input data-f="match" value="${esc(r.match)}"></label><label>${esc(t().exclude)}<input data-f="exclude" value="${esc(r.exclude || '')}"></label><label>${esc(t().brand)}<input data-f="brand" value="${esc(r.brand || '')}"></label></div>
      <div class="row"><label>${esc(t().target)}<select data-f="target">${['item', 'option', 'both'].map(v => `<option value="${v}"${(r.target || 'both') === v ? ' selected' : ''}>${esc(t()[{ item: 'tItem', option: 'tOption', both: 'tBoth' }[v]])}</option>`).join('')}</select></label>
      <label>${esc(t().item)}<select data-f="inventoryItemId"><option value="">${esc(t().pick)}</option>${opts}<option value="__new"${isNew ? ' selected' : ''}>${esc(t().newItem)}</option></select></label></div>
      <div class="row new" data-new${isNew ? '' : ' hidden'}><label>${esc(t().newName)}<input data-f="newName" value="${esc(ni.name)}"></label><label>${esc(t().unit)}<select data-f="newUnit">${Object.entries(t().units).map(([k, v]) => `<option value="${k}"${ni.unit === k ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></label><label>${esc(t().open)}<input data-f="newOpen" type="number" step="any" min="0" value="${esc(ni.openingStock || 0)}"></label></div>
      <div class="mute">${esc(t().preview)}: ${(r.preview && r.preview.length) ? r.preview.map(n => `<span class="tag">${esc(n)}</span>`).join(' ') : `<i>${esc(t().none)}</i>`}</div>
      <button class="lnk" data-del="${i}">${esc(t().del)}</button></div>`;
  }

  function draw() {
    const on = S.enabled;
    main.innerHTML = `<section class="card"><h2>${esc(t().status)}</h2><p>${on ? `✅ ${esc(t().on)} <b>${esc(dt(S.startAt))}</b> · ${esc(t().pending(S.pending))} · ${esc(t().movs(S.movements))}` : esc(t().off)}</p><p class="mute">${esc(t().hint)}</p>
      <button class="btn" id="sr-toggle">${esc(on ? t().stop : t().start)}</button></section>
      <section class="card"><h2>${esc(t().rules)}</h2>${rules.map(ruleHtml).join('')}<div class="bar"><button class="chip" id="sr-add">${esc(t().add)}</button>${rules.length ? '' : `<button class="chip" id="sr-preset">${esc(t().preset)}</button>`}<button class="btn" id="sr-save">${esc(t().save)}</button><span id="sr-msg" class="mute" role="status"></span></div></section>
      <section class="card"><h2>${esc(t().stock)}</h2>${S.items.length ? S.items.map(x => `<div class="inv"><span class="n">${esc(x.name)}</span><span class="a" dir="ltr">${esc(num(x.currentStock))} ${esc(t().units[x.unit] || x.unit || '')}</span><input type="number" step="any" min="0" data-c="${esc(x.id)}" placeholder="${esc(t().count)}"><button class="chip" data-count="${esc(x.id)}">${esc(t().count)}</button></div>`).join('') : '<div class="mute">—</div>'}</section>`;
    bind();
  }
  const readRules = () => [...main.querySelectorAll('.rule')].map((el, i) => { const g = f => (el.querySelector(`[data-f="${f}"]`) || {}).value; const sel = g('inventoryItemId'), isNew = sel === '__new';
    return { id: rules[i].id, label: g('label'), perUnit: Number(g('perUnit')), match: g('match'), exclude: g('exclude'), brand: g('brand'), target: g('target'), inventoryItemId: isNew ? '' : sel, newItem: isNew ? { name: g('newName'), unit: g('newUnit'), openingStock: Number(g('newOpen')) || 0 } : undefined, preview: rules[i].preview }; });
  const msg = s => { const m = $('sr-msg'); if (m) m.textContent = s; };
  function bind() {
    $('sr-toggle').onclick = async () => { try { await api('/api/accounting/stock-rules/activate', { enabled: !S.enabled }); await load(); } catch (e) { msg(t().err); } };
    $('sr-add').onclick = () => { rules = readRules(); rules.push({ label: '', match: '', exclude: '', target: 'both', perUnit: 1, inventoryItemId: '', newItem: { name: '', unit: 'piece', openingStock: 0 } }); draw(); };
    const p = $('sr-preset'); if (p) p.onclick = () => { rules = PRESET.map(x => ({ ...x, inventoryItemId: '', preview: [] })); draw(); };
    main.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { rules = readRules(); rules.splice(Number(b.dataset.del), 1); draw(); });
    main.querySelectorAll('select[data-f="inventoryItemId"]').forEach(s => s.onchange = () => { s.closest('.rule').querySelector('[data-new]').hidden = s.value !== '__new'; });
    $('sr-save').onclick = async () => { try { await api('/api/accounting/stock-rules', { rules: readRules().map(({ preview, ...r }) => r) }); await load(); msg(t().saved); } catch (e) { msg(t().err + ' (' + e.message + ')'); } };
    main.querySelectorAll('[data-count]').forEach(b => b.onclick = async () => { const inp = main.querySelector(`[data-c="${b.dataset.count}"]`); if (!inp || inp.value === '') return; try { await api('/api/accounting/stock-rules/count', { inventoryItemId: b.dataset.count, quantity: Number(inp.value) }); await load(); msg(t().counted); } catch (e) { msg(t().err); } });
  }
  async function load() { $('sr-title').textContent = t().title; $('sr-home').textContent = t().home; try { S = await api('/api/accounting/stock-rules?ts=' + Date.now()); } catch (e) { main.innerHTML = `<div class="empty">${esc(t().err)}</div>`; return; } rules = S.rules.map(r => ({ ...r })); draw(); }
  load();
})();
