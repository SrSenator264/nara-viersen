'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const A = require('../analytics.js');
// November 2026 = MEZ (UTC+1). Montag 23.11. … Sonntag 29.11.
const utc = (day, hBerlin, m = 0) => new Date(Date.parse(day + 'T00:00:00Z') + ((hBerlin - 1) * 60 + m) * 60000).toISOString();
const mk = () => ({
  orders: [], payments: [], auditEvents: [],
  products: [{ id: 'p1', name: 'Classic Burger', priceCents: 1000 }, { id: 'p2', name: 'Pommes', priceCents: 400 }, { id: 'd1', name: 'Cola', priceCents: 300 }],
  inventoryItems: [{ id: 'i-patty', name: 'Patty', unit: 'Stk' }, { id: 'i-bun', name: 'Bun', unit: 'Stk' }, { id: 'i-pot', name: 'Kartoffel', unit: 'kg' }, { id: 'i-can', name: 'Cola Dose', unit: 'Stk' }],
  purchasePriceHistory: [
    { inventoryItemId: 'i-patty', unitPrice: 2, createdAt: '2026-11-01' }, { inventoryItemId: 'i-bun', unitPrice: 0.5, createdAt: '2026-11-01' },
    { inventoryItemId: 'i-pot', unitPrice: 1.5, createdAt: '2026-11-01' }, { inventoryItemId: 'i-can', unitPrice: 0.6, createdAt: '2026-11-01' },
  ],
  recipes: [
    { productId: 'p1', status: 'APPROVED', ingredientLines: [{ inventoryItemId: 'i-patty', quantity: 1 }, { inventoryItemId: 'i-bun', quantity: 1 }] }, // 2,50 €
    { productId: 'p2', status: 'APPROVED', ingredientLines: [{ inventoryItemId: 'i-pot', quantity: 0.2 }] }, // 0,30 €
    { productId: 'd1', status: 'APPROVED', ingredientLines: [{ inventoryItemId: 'i-can', quantity: 1 }] }, // 0,60 €
  ],
});
let seq = 0;
const line = (pid, name, unitCents, quantity = 1) => ({ id: pid + '-1732000000000', name, unitCents, quantity });
const B = (q = 1) => line('p1', 'Classic Burger', 1000, q), P = (q = 1) => line('p2', 'Pommes', 400, q), C = (q = 1) => line('d1', 'Cola', 300, q);
function sale(d, at, cart, o = {}, p = {}) {
  const id = 'o' + (++seq), amount = cart.reduce((s, i) => s + i.unitCents * i.quantity, 0);
  d.orders.push({ id, status: 'COMPLETED', createdAt: at, type: 'pickup', cart, ...o });
  d.payments.push({ id: 'pay-' + id, orderId: id, status: 'COMPLETED', amountCents: amount, createdAt: at, method: 'CASH', ...p });
  return id;
}
function platform(d, at, total, o = {}) {
  const id = 'pf' + (++seq);
  d.orders.push({ id, platform: 'LIEFERANDO', status: 'COMPLETED', placedAt: at, totalCents: total, type: 'delivery', cart: [line('x', 'Classic Burger', total)], ...o });
  return id;
}

test('Zeitraum: Länge, Vorperiode, Fehler', () => {
  assert.deepEqual(A.period('2026-11-23', '2026-11-29'), { from: '2026-11-23', to: '2026-11-29', days: 7, prevFrom: '2026-11-16', prevTo: '2026-11-22' });
  assert.deepEqual(A.period('2026-03-01', '2026-03-01'), { from: '2026-03-01', to: '2026-03-01', days: 1, prevFrom: '2026-02-28', prevTo: '2026-02-28' });
  const code = (f, t) => { try { A.period(f, t); return null; } catch (e) { assert.ok(e instanceof A.AnalyticsError); assert.equal(e.status, 422); return e.code; } };
  assert.equal(code('2026-11-30', '2026-11-01'), 'BAD_RANGE');
  assert.equal(code('2026-02-30', '2026-03-01'), 'BAD_DATE');
  assert.equal(code('heute', '2026-03-01'), 'BAD_DATE');
  assert.equal(code('2025-01-01', '2026-01-02'), 'RANGE_TOO_LONG');
  assert.equal(code('2025-01-01', '2026-01-01'), null); // 366 Tage erlaubt
});

test('Vorgaben: diese Woche, letzte Woche, Monat, 30 Tage', () => {
  assert.deepEqual(A.preset('week', '2026-11-26'), { from: '2026-11-23', to: '2026-11-26' });
  assert.deepEqual(A.preset('lastweek', '2026-11-26'), { from: '2026-11-16', to: '2026-11-22' });
  assert.deepEqual(A.preset('month', '2026-11-26'), { from: '2026-11-01', to: '2026-11-26' });
  assert.deepEqual(A.preset('30d', '2026-11-26'), { from: '2026-10-28', to: '2026-11-26' });
  assert.deepEqual(A.preset('week', '2026-11-23'), { from: '2026-11-23', to: '2026-11-23' }); // Montag
  assert.throws(() => A.preset('year', '2026-11-26'), { code: 'BAD_PRESET' });
});

test('Leerer Zeitraum: alles 0, keine Fehler', () => {
  const r = A.build(mk(), '2026-11-23', '2026-11-29');
  assert.equal(r.kpis.revenueCents, 0); assert.equal(r.kpis.orders, 0); assert.equal(r.kpis.avgCents, 0);
  assert.equal(r.change.revenuePct, null);
  assert.deepEqual(r.products.topByQty, []);
  assert.equal(r.matrix.available, false);
  assert.equal(r.time.peakHour, null); assert.equal(r.time.bestWeekday, null);
  assert.deepEqual(r.channels, []);
});

test('Kennzahlen + Vergleich mit Vorwoche', () => {
  const d = mk();
  sale(d, utc('2026-11-24', 18), [B(), C()]); // 13,00
  sale(d, utc('2026-11-25', 19), [B(2)]); // 20,00
  sale(d, utc('2026-11-17', 18), [B()]); // Vorwoche 10,00
  const r = A.build(d, '2026-11-23', '2026-11-29');
  assert.equal(r.kpis.revenueCents, 3300); assert.equal(r.kpis.orders, 2); assert.equal(r.kpis.avgCents, 1650); assert.equal(r.kpis.items, 4);
  assert.equal(r.previous.revenueCents, 1000);
  assert.equal(r.change.revenuePct, 230); assert.equal(r.change.ordersPct, 100); assert.equal(r.change.avgPct, 65);
});

test('Test-, Trainings-, stornierte und abgebrochene Bestellungen zählen nicht', () => {
  const d = mk();
  sale(d, utc('2026-11-24', 18), [B()]);
  sale(d, utc('2026-11-24', 18), [B()], { isTest: true });
  sale(d, utc('2026-11-24', 18), [B()], { training: true });
  sale(d, utc('2026-11-24', 18), [B()], {}, { isTest: true });
  sale(d, utc('2026-11-24', 18), [B()], {}, { status: 'PENDING' });
  const st = sale(d, utc('2026-11-24', 18), [B()]);
  d.auditEvents.push({ type: 'STORNO', orderId: st, createdAt: utc('2026-11-24', 19), details: { amountCents: 1000 } });
  const part = sale(d, utc('2026-11-24', 18), [B(), C()]); // Teil-Storno: Cola
  d.auditEvents.push({ type: 'STORNO', orderId: part, createdAt: utc('2026-11-24', 19), details: { amountCents: 300 } });
  platform(d, utc('2026-11-24', 20), 1500, { status: 'CANCELLED' });
  platform(d, utc('2026-11-24', 20), 1500, { isTest: true });
  const r = A.build(d, '2026-11-23', '2026-11-29');
  assert.equal(r.kpis.orders, 2);
  assert.equal(r.kpis.revenueCents, 2000);
  assert.equal(r.excluded.stornoOrders, 1);
  assert.equal(r.excluded.platformCancelled, 1);
});

test('Nach Mitternacht zählt zum Vortag (Geschäftstag), Stunde in Berlin', () => {
  const d = mk();
  sale(d, utc('2026-11-30', 0, 30), [B()]); // Mo 00:30 → Sonntag 29.11.
  sale(d, utc('2026-11-23', 4, 59), [B()]); // Mo 04:59 → Sonntag 22.11. (Vorwoche)
  const r = A.build(d, '2026-11-23', '2026-11-29');
  assert.equal(r.kpis.orders, 1);
  assert.equal(r.time.hours[0].orders, 1);
  assert.equal(r.time.weekdays[6].orders, 1); // Sonntag
  assert.equal(r.time.heat[6][0], 1);
  assert.equal(r.previous.orders, 1);
});

test('Stunden, Wochentage, Spitzenstunde, bester Tag (Ø je Tag)', () => {
  const d = mk();
  sale(d, utc('2026-11-27', 19), [B()]); sale(d, utc('2026-11-27', 19, 30), [B()]); sale(d, utc('2026-11-27', 13), [P()]); // Fr
  sale(d, utc('2026-11-24', 19), [C()]); // Di
  const r = A.build(d, '2026-11-23', '2026-11-29');
  assert.equal(r.time.peakHour, 19);
  assert.equal(r.time.hours[19].orders, 3);
  assert.equal(r.time.hours[13].revenueCents, 400);
  assert.equal(r.time.bestWeekday, 4); // Freitag
  assert.equal(r.time.weekdays[4].avgRevenueCents, 2400);
  assert.equal(r.time.activeDays, 2);
});

test('Kanäle und Bestellart: Kasse, Website, Lieferando, Loco; Abholung/Lieferung/vor Ort', () => {
  const d = mk();
  sale(d, utc('2026-11-24', 18), [B()], { type: 'local' });
  sale(d, utc('2026-11-24', 18), [B()], { source: 'WEB', type: 'delivery' });
  platform(d, utc('2026-11-24', 20), 2000);
  platform(d, utc('2026-11-24', 20), 1000, { platform: 'UBER_EATS', brand: 'Loco Chicken', type: 'pickup' });
  const r = A.build(d, '2026-11-23', '2026-11-29');
  const ch = Object.fromEntries(r.channels.map(c => [c.key, c]));
  assert.equal(ch.KASSE.revenueCents, 1000); assert.equal(ch.WEBSITE.revenueCents, 1000); assert.equal(ch.LIEFERANDO.revenueCents, 2000); assert.equal(ch.LOCO.revenueCents, 1000);
  assert.equal(ch.LIEFERANDO.sharePct, 40);
  assert.equal(r.channels[0].key, 'LIEFERANDO');
  const ty = Object.fromEntries(r.types.map(c => [c.key, c.orders]));
  assert.deepEqual(ty, { local: 1, delivery: 2, pickup: 1 });
  assert.equal(A.typeOf({ type: 'TAKEAWAY' }), 'pickup');
  assert.equal(A.typeOf({ orderType: 'DELIVERY' }), 'delivery');
  assert.equal(A.typeOf({}), 'other');
});

test('Artikel: Top nach Menge/Umsatz, Liefergebühr raus, Name aus der Bestellung bei unbekanntem Produkt', () => {
  const d = mk();
  sale(d, utc('2026-11-24', 18), [B(3), P()]);
  sale(d, utc('2026-11-24', 18), [P(2), C(), { name: 'Liefergebühr', kind: 'DELIVERY_FEE', unitCents: 250, quantity: 1 }]);
  sale(d, utc('2026-11-24', 18), [{ id: 'gone-1732000000000', name: 'Alter Wrap', unitCents: 800, quantity: 1 }]);
  const r = A.build(d, '2026-11-23', '2026-11-29');
  assert.equal(r.products.count, 4);
  assert.deepEqual(r.products.topByQty.map(p => [p.name, p.qty]), [['Classic Burger', 3], ['Pommes', 3], ['Alter Wrap', 1], ['Cola', 1]]);
  assert.equal(r.products.topByRevenue[0].name, 'Classic Burger');
  assert.equal(r.products.topByRevenue[0].revenueCents, 3000);
  const pommes = r.products.topByQty.find(p => p.name === 'Pommes');
  assert.equal(pommes.orders, 2);
  assert.equal(r.products.topByQty.find(p => p.name === 'Alter Wrap').hasRecipe, false);
  assert.equal(r.products.bottomByQty.length, 0); // ≤ 10 Artikel → keine «schwächsten 10»
});

test('Marge aus Rezept: tatsächlicher Verkaufspreis − Rezeptkosten', () => {
  const d = mk();
  sale(d, utc('2026-11-24', 18), [B(2)]);
  sale(d, utc('2026-11-24', 18), [{ ...B(), unitCents: 800 }]); // Rabattpreis → Ø 9,33
  const r = A.build(d, '2026-11-23', '2026-11-29');
  const b = r.products.topByQty[0];
  assert.equal(b.hasRecipe, true);
  assert.equal(b.costCents, 250);
  assert.equal(b.unitCents, 933);
  assert.equal(b.unitMarginCents, 683);
  assert.equal(b.marginCents, 2049);
  assert.equal(r.products.withRecipe, 1);
});

test('Menü-Matrix: Stern, Arbeitspferd, Rätsel, Verlierer', () => {
  const rows = [
    { key: 'a', name: 'A', qty: 50, hasRecipe: true, unitMarginCents: 700 }, // beliebt + gute Marge → Stern
    { key: 'b', name: 'B', qty: 40, hasRecipe: true, unitMarginCents: 200 }, // beliebt + schwache Marge → Arbeitspferd
    { key: 'c', name: 'C', qty: 5, hasRecipe: true, unitMarginCents: 900 }, // selten + gute Marge → Rätsel
    { key: 'd', name: 'D', qty: 5, hasRecipe: true, unitMarginCents: 100 }, // selten + schwach → Verlierer
    { key: 'e', name: 'E', qty: 99, hasRecipe: false, unitMarginCents: null }, // ohne Rezept → nicht in der Matrix
  ];
  const m = A.menuMatrix(rows);
  assert.equal(m.available, true);
  assert.equal(m.withRecipe, 4);
  assert.deepEqual(Object.fromEntries(m.rows.map(r => [r.key, r.class])), { a: 'star', b: 'plowhorse', c: 'puzzle', d: 'dog' });
  assert.deepEqual(m.counts, { star: 1, plowhorse: 1, puzzle: 1, dog: 1 });
  assert.equal(m.popularityLinePct, 17.5); // 70 % von 1/4
  assert.equal(m.avgMarginCents, 480); // (50×700+40×200+5×900+5×100)/100
  assert.equal(A.menuMatrix(rows.slice(0, 1)).available, false);
});

test('Plattform ohne Artikeldetails zählt nur beim Umsatz', () => {
  const d = mk();
  platform(d, utc('2026-11-24', 20), 2500, { cart: [] });
  const r = A.build(d, '2026-11-23', '2026-11-29');
  assert.equal(r.kpis.revenueCents, 2500);
  assert.equal(r.products.count, 0);
  assert.equal(r.excluded.noItems, 1);
});

test('Geteilte Zahlung = eine Bestellung', () => {
  const d = mk();
  const id = sale(d, utc('2026-11-24', 18), [B(2)], {}, { amountCents: 1200 });
  d.payments.push({ id: 'pay2', orderId: id, status: 'COMPLETED', amountCents: 800, createdAt: utc('2026-11-24', 18, 5), method: 'CARD' });
  const r = A.build(d, '2026-11-23', '2026-11-29');
  assert.equal(r.kpis.orders, 1); assert.equal(r.kpis.revenueCents, 2000);
});

test('Schwächste 10 bei mehr als 10 Artikeln (wenigste zuerst)', () => {
  const d = mk();
  for (let i = 1; i <= 12; i++) sale(d, utc('2026-11-24', 18), [{ id: 'z' + i, name: 'Artikel ' + i, unitCents: 500, quantity: i }]);
  const r = A.build(d, '2026-11-23', '2026-11-29');
  assert.equal(r.products.bottomByQty.length, 10);
  assert.equal(r.products.bottomByQty[0].name, 'Artikel 1');
  assert.equal(r.products.topByQty[0].name, 'Artikel 12');
});
