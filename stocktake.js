'use strict';
// stocktake.js — ✅ Inventur: ein Artikel pro Bildschirm, Zahl eintippen, weiter. Am Ende Unterschiede, Inhaber bucht.
// Ablauf (DoD vom Inhaber, 7.12.2026):
//   start()  → eine offene Inventur (alle / ein Lieferant / nur ❓ nicht gezählt). Ändert keinen Bestand.
//   count()  → Zahl als Entwurf gespeichert (Bestand im System zu dem Zeitpunkt wird mitgemerkt). Ändert keinen Bestand.
//   skip()   → Artikel übersprungen (bleibt beim Buchen unverändert).
//   book()   → nur Inhaber: neuer Bestand = gezählt + (Bewegungen seit dem Zählen), also Verkäufe zwischen Zählen und
//              Buchen gehen nicht verloren. COUNT-Bewegung mit der Differenz, stockCounted = true.
//   cancel() → Inventur verworfen, nichts geändert.
const IH = require('./inventory-home.js');
const SS = require('./stock-screen.js');
const PU = require('./price-unit.js');
const IC = require('./item-cards.js');
const CU = require('./count-unit.js');

const str = v => (v == null ? '' : String(v));
const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const round = (n, d) => { const f = Math.pow(10, d); return Math.round(n * f) / f; };
const r6 = n => round(n, 6);
const isTestId = v => /^(TEST|UI_TEST)/i.test(str(v));
const fail = code => { throw Object.assign(new Error(code), { code }); };
const KINDS = new Set(['ALL', 'SUPPLIER', 'UNCOUNTED']);

const liveItem = (d, id) => (d.inventoryItems || []).find(i => i && i.id === id && i.active !== false && !isTestId(i.id)) || null;
const current = d => (d.stocktakes || []).find(s => s && s.status === 'OPEN') || null;

// Eingabe-Einheit: g-Artikel → kg tippen, ml → l, sonst die Einheit selbst
function inputOf(item) {
  const raw = str(item.baseUnit || item.unit).trim().toLowerCase(), u = IH.unitInfo(raw);
  if (!u) return { unit: raw, factor: 1 };
  if (u.unit === 'piece') return { unit: 'piece', factor: 1 };
  const big = u.unit === 'g' ? 'kg' : 'l';
  return { unit: big, factor: 1000 / u.factor }; // Lagereinheiten je Eingabe-Einheit
}

function start(d, { kind = 'ALL', supplierId = null } = {}, { at, by = 'OWNER', newId }) {
  if (current(d)) fail('OPEN_EXISTS');
  if (!KINDS.has(kind)) fail('BAD_SCOPE');
  const cards = SS.build(d).cards;
  let pick = cards;
  if (kind === 'SUPPLIER') { if (!supplierId) fail('BAD_SCOPE'); pick = cards.filter(c => c.supplierId === supplierId); }
  if (kind === 'UNCOUNTED') pick = cards.filter(c => !c.counted);
  if (!pick.length) fail('NO_ITEMS');
  // Reihenfolge: Lieferant, dann Name (so liegt die Ware meist zusammen)
  pick = [...pick].sort((a, b) => str(a.supplierName || '~').localeCompare(str(b.supplierName || '~'), 'de') || a.name.localeCompare(b.name, 'de'));
  const st = { id: newId('stocktake'), status: 'OPEN', scope: { kind, supplierId: kind === 'SUPPLIER' ? supplierId : null }, itemIds: pick.map(c => c.id), counts: {}, skipped: {}, startedAt: at, startedBy: by };
  (d.stocktakes ??= []).push(st);
  (d.auditEvents ??= []).push({ id: newId('audit'), type: 'STOCKTAKE_STARTED', entityId: st.id, createdAt: at, details: { by, kind, items: st.itemIds.length } });
  return st;
}

// quantity in der Lagereinheit des Artikels
function count(d, { itemId, quantity, confirm = false }, { at, by = 'OWNER' }) {
  const st = current(d); if (!st) fail('NO_OPEN');
  if (!st.itemIds.includes(itemId)) fail('NOT_IN_SESSION');
  const item = liveItem(d, itemId); if (!item) fail('NO_ITEM');
  if (quantity === '' || quantity == null) fail('BAD_QTY');
  const q = Number(quantity);
  if (!Number.isFinite(q) || q < 0) fail('BAD_QTY');
  if (inputOf(item).unit === 'piece' && Math.abs(q - Math.round(q)) > 1e-9) fail('BAD_QTY');
  const system = num(item.currentStock);
  if (!confirm && system > 0 && q > 10 * system) fail('UNUSUAL');
  st.counts[itemId] = { qty: r6(q), stockAtCount: system, at, by };
  delete st.skipped[itemId];
  return st.counts[itemId];
}

function skip(d, { itemId }, { at, by = 'OWNER' }) {
  const st = current(d); if (!st) fail('NO_OPEN');
  if (!st.itemIds.includes(itemId)) fail('NOT_IN_SESSION');
  delete st.counts[itemId];
  st.skipped[itemId] = { at, by };
  return true;
}

function cancel(d, { at, by = 'OWNER', newId }) {
  const st = current(d); if (!st) fail('NO_OPEN');
  Object.assign(st, { status: 'CANCELLED', cancelledAt: at, cancelledBy: by });
  (d.auditEvents ??= []).push({ id: newId('audit'), type: 'STOCKTAKE_CANCELLED', entityId: st.id, createdAt: at, details: { by, counted: Object.keys(st.counts).length } });
  return st;
}

// Unterschiede: System (beim Zählen) → gezählt, ± Menge und €
function summary(d, st) {
  const idx = PU.makeIndex(d), lines = [];
  let diffValue = 0, missingPrice = 0;
  for (const id of st.itemIds) {
    const c = st.counts[id], item = liveItem(d, id);
    if (!c || !item) continue;
    const diff = r6(c.qty - c.stockAtCount), price = SS.lastSafePrice(d, id, idx);
    const value = price != null ? round(diff * price, 2) : null;
    if (value != null) diffValue += value; else if (diff) missingPrice++;
    const pct = c.stockAtCount > 0 ? Math.abs(diff) / c.stockAtCount : (diff ? 1 : 0);
    lines.push({ id, name: str(item.name), emoji: str(item.emoji) || IC.emojiOf(item.name), system: SS.showQty(c.stockAtCount, item), counted: SS.showQty(c.qty, item),
      diff: IH.formatBase(diff, item), diffValue: value, big: (value != null && Math.abs(value) >= 20) || pct >= 0.25 });
  }
  lines.sort((a, b) => (b.big - a.big) || Math.abs(b.diffValue || 0) - Math.abs(a.diffValue || 0) || a.name.localeCompare(b.name, 'de'));
  const counted = Object.keys(st.counts).length, skipped = Object.keys(st.skipped).length;
  return { lines, totals: { items: st.itemIds.length, counted, skipped, open: st.itemIds.length - counted - skipped, diffValue: round(diffValue, 2), missingPrice } };
}

// Ansicht für den Bildschirm (ohne Systembestand pro Artikel — der kommt erst in der Zusammenfassung)
function view(d, st = current(d)) {
  if (!st) return null;
  const items = st.itemIds.map(id => {
    const item = (d.inventoryItems || []).find(i => i && i.id === id);
    if (!item || item.active === false) return null;
    const pack = IH.packFor(d, item), c = st.counts[id];
    return { id, name: str(item.name), emoji: str(item.emoji) || IC.emojiOf(item.name), unit: str(item.baseUnit || item.unit), input: inputOf(item),
      pack: pack && !(inputOf(item).unit === 'piece' && pack.perPackage === 1) ? { per: pack.perPackage, packageUnit: pack.packageUnit } : null,
      count: c ? { qty: c.qty, at: c.at, by: c.by } : null, skipped: !!st.skipped[id], cu: CU.info(d, item) };
  }).filter(Boolean);
  return { id: st.id, status: st.status, scope: st.scope, startedAt: st.startedAt, startedBy: st.startedBy, items, summary: summary(d, st) };
}

function book(d, { at, by = 'OWNER', newId }) {
  const st = current(d); if (!st) fail('NOT_OPEN');
  if (!Object.keys(st.counts).length) fail('NOTHING_COUNTED');
  const sum = summary(d, st);
  let moves = 0;
  for (const id of st.itemIds) {
    const c = st.counts[id], item = liveItem(d, id);
    if (!c || !item) continue;
    const now = num(item.currentStock), since = r6(now - c.stockAtCount);   // Verkäufe/Wareneingang seit dem Zählen
    const next = r6(c.qty + since), delta = r6(next - now);
    item.currentStock = next;
    Object.assign(item, { stockCounted: true, countedAt: c.at, updatedAt: at });
    (d.stockMovements ??= []).push({ id: newId('mov'), type: 'COUNT', inventoryItemId: id, quantity: delta, unit: item.baseUnit || item.unit, referenceId: st.id, createdAt: at,
      notes: 'Inventur: System ' + c.stockAtCount + ' → gezählt ' + c.qty + (since ? ' (seit dem Zählen ' + (since > 0 ? '+' : '') + since + ')' : ''), via: 'STOCKTAKE', countedAt: c.at, countedBy: c.by });
    moves++;
  }
  Object.assign(st, { status: 'BOOKED', bookedAt: at, bookedBy: by, result: { items: moves, diffValue: sum.totals.diffValue } });
  (d.auditEvents ??= []).push({ id: newId('audit'), type: 'STOCKTAKE_BOOKED', entityId: st.id, createdAt: at, details: { by, items: moves, diffValue: sum.totals.diffValue } });
  return { items: moves, diffValue: sum.totals.diffValue, skipped: sum.totals.skipped, open: sum.totals.open };
}

module.exports = { current, inputOf, start, count, skip, cancel, summary, view, book };
