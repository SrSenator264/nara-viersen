'use strict';
// cogs-diff.js — NUR LESEN: alte automatische Wareneinsatz-Buchungen (journalEntries, sourceRef «COGS:<Bewegung>»)
// mit dem korrigierten Preis (price-unit.js, Preis pro Lagereinheit) neu rechnen und den Unterschied zeigen.
// Ändert nichts an den Daten. Eine Korrekturbuchung kommt (wenn überhaupt) als eigener Schritt nach Freigabe.
// Preiswahl wie beim Buchen in server.js: letzter Preis ohne HISTORICAL_IMPORT mit Geschäftstag ≤ Tag der Bewegung.
const PU = require('./price-unit.js');
const str = v => (v == null ? '' : String(v));
const cents = (qty, price) => Math.round(Math.abs(Number(qty) || 0) * (Number(price) || 0) * 100);

function build(data, { dayOf = v => str(v).slice(0, 10) } = {}) {
  const moves = new Map((data.stockMovements || []).map(m => [str(m.id), m]));
  const orders = new Map((data.orders || []).map(o => [str(o.id), o]));
  const items = new Map((data.inventoryItems || []).map(i => [str(i.id), i]));
  const closed = (data.accountingPeriods || []).filter(p => p && p.status === 'CLOSED');
  const inClosed = d => closed.some(p => str(p.from) <= d && str(p.to) >= d);
  const idx = PU.makeIndex(data);
  const rows = [];
  for (const e of data.journalEntries || []) {
    const ref = str(e.sourceRef); if (!ref.startsWith('COGS:')) continue;
    const moveId = ref.slice(5), m = moves.get(moveId);
    const booked = (e.lines || []).reduce((s, l) => s + (Number(l.debitCents) || 0), 0);
    const row = { entryId: e.id, number: e.number || null, date: str(e.date), status: str(e.status) || null, moveId, itemId: m ? str(m.inventoryItemId) : null,
      item: m ? ((items.get(str(m.inventoryItemId)) || {}).name || str(m.inventoryItemId)) : null, quantity: m ? Math.abs(Number(m.quantity) || 0) : null, unit: m ? m.unit || null : null,
      bookedCents: booked, correctCents: null, diffCents: null, storedPrice: null, unitPrice: null, basis: null, periodClosed: inClosed(str(e.date)), flag: null };
    if (!m) { row.flag = 'MOVEMENT_MISSING'; rows.push(row); continue; }
    const o = m.orderId ? orders.get(str(m.orderId)) : null;
    if (o && (o.training === true || o.isTest === true)) row.flag = 'TEST_ORDER';
    if (str(e.status).toUpperCase() !== 'POSTED') row.flag = row.flag || 'NOT_POSTED';
    const lp = PU.lastPrice(data, m.inventoryItemId, { untilDay: dayOf(m.createdAt || ''), dayOf, excludeHistorical: true, idx });
    if (!lp || lp.price == null) { row.flag = row.flag || 'NO_PRICE'; rows.push(row); continue; }
    Object.assign(row, { storedPrice: Number(lp.entry.unitPrice), unitPrice: lp.price, basis: lp.basis, correctCents: cents(m.quantity, lp.price) });
    row.diffCents = row.correctCents - booked;
    // Handeintrag ohne Rechnung (AS_STORED) gilt als schon pro Lagereinheit; nur echte Unklarheiten markieren
    if (!row.flag && ['PACKAGE_SIZE_UNKNOWN', 'BASE_UNIT_MISMATCH', 'BASE_UNKNOWN_ITEM_UNIT'].includes(lp.basis)) row.flag = lp.basis === 'PACKAGE_SIZE_UNKNOWN' ? lp.basis : 'UNIT_UNCLEAR';
    rows.push(row);
  }
  // Summen nur über sichere Zeilen (kein Flag); Rest wird getrennt gezeigt
  const sure = rows.filter(r => !r.flag), add = (o, k, r) => { const x = o[k] ??= { bookedCents: 0, correctCents: 0, diffCents: 0, entries: 0 }; x.bookedCents += r.bookedCents; x.correctCents += r.correctCents; x.diffCents += r.diffCents; x.entries++; };
  const byMonth = {}, byItem = {};
  for (const r of sure) { add(byMonth, r.date.slice(0, 7), r); add(byItem, r.item, r); }
  const total = sure.reduce((t, r) => ({ bookedCents: t.bookedCents + r.bookedCents, correctCents: t.correctCents + r.correctCents, diffCents: t.diffCents + r.diffCents, entries: t.entries + 1 }), { bookedCents: 0, correctCents: 0, diffCents: 0, entries: 0 });
  const flagged = rows.filter(r => r.flag), flags = flagged.reduce((o, r) => (o[r.flag] = (o[r.flag] || 0) + 1, o), {});
  return { entries: rows.length, total, byMonth, byItem, flags, flagged, rows, closedPeriodEntries: rows.filter(r => r.periodClosed).length };
}

const eur = c => (c / 100).toFixed(2).replace('.', ',') + ' €';
const csvCell = v => { const s = v == null ? '' : String(v); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
function toCsv(r) {
  const cols = ['entryId', 'number', 'date', 'status', 'moveId', 'item', 'quantity', 'unit', 'storedPrice', 'unitPrice', 'basis', 'bookedCents', 'correctCents', 'diffCents', 'periodClosed', 'flag'];
  return [cols.join(';'), ...r.rows.map(x => cols.map(c => csvCell(x[c])).join(';'))].join('\n') + '\n';
}
function toMarkdown(r, { generatedAt = new Date().toISOString(), source = 'data/nara-admin.json' } = {}) {
  const L = [`# فرق قيود COGS (تقرير قراءة بس)`, '', `- انعمل: ${generatedAt}`, `- المصدر: \`${source}\` (ما تغيّر)`, `- قيود COGS: ${r.entries} · أكيدة: ${r.total.entries} · بدها مراجعة: ${r.flagged.length} · بفترات مسكّرة: ${r.closedPeriodEntries}`, '',
    '## المجموع (القيود الأكيدة بس)', '', '| المرحّل | الصح | الفرق |', '|---:|---:|---:|', `| ${eur(r.total.bookedCents)} | ${eur(r.total.correctCents)} | ${eur(r.total.diffCents)} |`, '',
    'الفرق السالب = المرحّل أكبر من الحقيقة (لازم ينقص Wareneinsatz).', '', '## حسب الشهر', '', '| الشهر | قيود | المرحّل | الصح | الفرق |', '|---|---:|---:|---:|---:|'];
  for (const [k, v] of Object.entries(r.byMonth).sort()) L.push(`| ${k} | ${v.entries} | ${eur(v.bookedCents)} | ${eur(v.correctCents)} | ${eur(v.diffCents)} |`);
  L.push('', '## حسب الصنف (أكبر فرق أول)', '', '| الصنف | قيود | المرحّل | الصح | الفرق |', '|---|---:|---:|---:|---:|');
  for (const [k, v] of Object.entries(r.byItem).sort((a, b) => Math.abs(b[1].diffCents) - Math.abs(a[1].diffCents)).slice(0, 50)) L.push(`| ${k} | ${v.entries} | ${eur(v.bookedCents)} | ${eur(v.correctCents)} | ${eur(v.diffCents)} |`);
  const why = { MOVEMENT_MISSING: 'حركة المخزون انحذفت', TEST_ORDER: 'طلب تدريب/اختبار', NOT_POSTED: 'القيد مو POSTED', NO_PRICE: 'ما في سعر قبل تاريخ البيع', PACKAGE_SIZE_UNKNOWN: 'حجم العبوة مو معروف', UNIT_UNCLEAR: 'وحدة السعر ما بتركب على وحدة الصنف' };
  L.push('', '## بدها مراجعة (برّا المجموع)', '');
  if (!r.flagged.length) L.push('ولا شي.');
  else { for (const [k, n] of Object.entries(r.flags)) L.push(`- ${why[k] || k}: ${n}`); L.push('', '| القيد | التاريخ | الصنف | المرحّل | السبب |', '|---|---|---|---:|---|'); for (const x of r.flagged.slice(0, 100)) L.push(`| ${x.number || x.entryId} | ${x.date} | ${x.item || '—'} | ${eur(x.bookedCents)} | ${why[x.flag] || x.flag} |`); }
  L.push('', 'التفاصيل لكل قيد بملف الـ CSV جنب هالملف. ما انعمل ولا قيد تصحيح.');
  return L.join('\n') + '\n';
}

module.exports = { build, toCsv, toMarkdown };
