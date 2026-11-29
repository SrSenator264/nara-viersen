'use strict';
// Preisanstieg ≥ 10 %: gegen letzten Preis (12 Monate, auch HISTORICAL_IMPORT), nur gleiche Einheit / gleicher Lieferantenartikel
const test = require('node:test'), assert = require('node:assert/strict');
const PW = require('../price-watch.js');

const data = () => ({
  suppliers: [{ id: 's1', name: 'Meledi' }],
  inventoryItems: [{ id: 'tom', name: 'Tomaten passiert', baseUnit: 'g', unit: 'g' }, { id: 'oel', name: 'Frittieröl', baseUnit: 'ml', unit: 'ml' }, { id: 'egg', name: 'Eier', baseUnit: 'piece', unit: 'piece' }],
  supplierArticles: [{ id: 'a1', supplierId: 's1', inventoryItemId: 'tom', articleNumber: 'T1', inventoryQuantityPerPackage: 2500, inventoryBaseUnit: 'g' }, { id: 'a2', supplierId: 's1', inventoryItemId: 'oel', articleNumber: 'O1' }],
  purchasePriceHistory: [
    { id: 'p1', inventoryItemId: 'tom', unitPrice: 0.0015, baseUnit: 'g', source: 'HISTORICAL_IMPORT', createdAt: '2026-03-14T12:00:00.000Z' }, // 3,75 € / 2,5 kg
    { id: 'p0', inventoryItemId: 'tom', unitPrice: 0.0005, baseUnit: 'g', source: 'HISTORICAL_IMPORT', createdAt: '2024-01-01T12:00:00.000Z' }, // zu alt
    { id: 'p2', inventoryItemId: 'oel', supplierArticleId: 'a2', invoiceId: 'old', unitPrice: 20, createdAt: '2026-10-01T09:00:00.000Z' }, // Gebindepreis aus gebuchter Rechnung
    { id: 'p3', inventoryItemId: 'egg', unitPrice: 0.2, baseUnit: 'piece', source: 'HISTORICAL_IMPORT', createdAt: '2025-01-01T12:00:00.000Z' }, // älter als 12 Monate
  ],
  invoices: [],
});
const inv = (lines, o = {}) => ({ id: 'new', supplierId: 's1', supplierName: 'Meledi', invoiceNumber: 'RE-9', invoiceDate: '2026-11-20', status: 'DRAFT', lineItems: lines, ...o });

test('≥ 10 % teurer pro kg (Artikel über Lieferanten-Code erkannt) → Hinweis mit altem Datum', () => {
  const a = PW.checkInvoice(data(), inv([{ code: 'T1', description: 'Tomaten 2,5kg', unitPrice: 4.5, packageContent: 2500, packageContentUnit: 'g' }]));
  assert.equal(a.length, 1);
  assert.deepEqual([a[0].itemName, a[0].kind, a[0].pct, a[0].oldDate, a[0].oldSource], ['Tomaten passiert', 'BASE', 20, '2026-03-14', 'HISTORICAL_IMPORT']);
  assert.deepEqual(PW.shown(a[0]).map(x => Math.round(x * 100) / 100), [1.5, 1.8]);
  assert.match(PW.telegramText(a), /Tomaten passiert: 1,50 € → 1,80 €\/kg \(\+20%\)/);
});

test('unter 10 % oder billiger → kein Hinweis', () => {
  assert.equal(PW.checkInvoice(data(), inv([{ code: 'T1', unitPrice: 4.1, packageContent: 2500, packageContentUnit: 'g' }])).length, 0);
  assert.equal(PW.checkInvoice(data(), inv([{ code: 'T1', unitPrice: 3, packageContent: 2500, packageContentUnit: 'g' }])).length, 0);
});

test('gebuchter Gebindepreis: nur gleicher Lieferantenartikel, Gebinde gegen Gebinde', () => {
  const a = PW.checkInvoice(data(), inv([{ code: 'O1', unitPrice: 23, packageContent: 10, packageContentUnit: 'l' }]));
  assert.deepEqual([a[0].kind, a[0].pct], ['PACKAGE', 15]);
  assert.equal(PW.checkInvoice(data(), inv([{ inventoryItemId: 'oel', unitPrice: 23, packageContent: 10, packageContentUnit: 'l' }])).length, 0); // anderer/kein Artikel → kein Vergleich Gebinde↔Basis
});

test('ältere Preise (> 12 Monate) zählen nicht; Einheit muss passen; eigene Rechnung ausgeschlossen', () => {
  assert.equal(PW.checkInvoice(data(), inv([{ inventoryItemId: 'egg', unitPrice: 0.5, packageUnit: 'Stk' }])).length, 0);
  assert.equal(PW.checkInvoice(data(), inv([{ code: 'T1', unitPrice: 9, packageContent: 2, packageContentUnit: 'l' }])).length, 0);
  const d = data(); d.purchasePriceHistory.push({ inventoryItemId: 'tom', unitPrice: 0.0018, baseUnit: 'g', invoiceId: 'new', createdAt: '2026-11-20T10:00:00.000Z' });
  assert.equal(PW.checkInvoice(d, inv([{ code: 'T1', unitPrice: 4.5, packageContent: 2500, packageContentUnit: 'g' }]))[0].pct, 20);
});

test('recent: Hinweise aus Rechnungen der letzten 60 Tage, stornierte nicht', () => {
  const d = data();
  d.invoices = [inv([{ code: 'T1', unitPrice: 4.5, packageContent: 2500, packageContentUnit: 'g' }]), inv([{ code: 'O1', unitPrice: 30 }], { id: 'x', status: 'CANCELLED' }), inv([{ code: 'O1', unitPrice: 30 }], { id: 'y', invoiceDate: '2026-06-01' })];
  const r = PW.recent(d, { today: '2026-11-29' });
  assert.deepEqual(r.map(a => a.invoiceId), ['new']);
});
