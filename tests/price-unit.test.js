'use strict';
// purchasePriceHistory.unitPrice: gebuchte Rechnung = Gebindepreis, Import = Preis pro g/ml/Stück.
// price-unit.js bringt beides beim Lesen auf «Preis pro Lagereinheit» — ohne die Daten zu ändern.
const test = require('node:test'), assert = require('node:assert/strict');
const PU = require('../price-unit.js'), DC = require('../dish-cost.js'), AN = require('../accounting-anomalies.js');

const data = (o = {}) => ({
  inventoryItems: [{ id: 'moz', name: 'Mozzarella', unit: 'g', baseUnit: 'g' }, { id: 'mehl', name: 'Mehl', unit: 'kg', baseUnit: 'kg' }],
  supplierArticles: [{ id: 'art-moz', supplierId: 's1', inventoryItemId: 'moz', inventoryQuantityPerPackage: 1000 }],
  invoices: [{ id: 'inv1', status: 'POSTED', lineItems: [
    { inventoryItemId: 'moz', supplierArticleId: 'art-moz', quantity: 4, inventoryQuantityPerPackage: 1000, inventoryBaseUnit: 'g', unitPrice: 9 },
    { inventoryItemId: 'mehl', quantity: 2, inventoryQuantityPerPackage: 25, inventoryBaseUnit: 'kg', unitPrice: 20 },
  ] }],
  purchasePriceHistory: [], ...o,
});
const posted = (itemId, unitPrice, extra = {}) => ({ id: 'p-' + itemId + unitPrice, inventoryItemId: itemId, invoiceId: 'inv1', unitPrice, createdAt: '2026-11-10T10:00:00.000Z', ...extra });
const imported = (itemId, unitPrice, baseUnit, extra = {}) => ({ id: 'h-' + itemId + unitPrice, inventoryItemId: itemId, invoiceId: null, unitPrice, baseUnit, source: 'HISTORICAL_IMPORT', createdAt: '2026-10-01T12:00:00.000Z', ...extra });

test('gebuchte Rechnung: Gebindepreis ÷ Inhalt der Rechnungszeile', () => {
  const d = data();
  assert.deepEqual(PU.itemUnitPrice(d, posted('moz', 9, { supplierArticleId: 'art-moz' })), { price: 0.009, normalized: true, basis: 'INVOICE_LINE' });
  assert.equal(PU.itemUnitPrice(d, posted('mehl', 20)).price, 0.8); // 20 € / 25 kg
});

test('Rechnungszeile fehlt → Inhalt vom Lieferantenartikel; nichts bekannt → Preis unverändert, normalized:false', () => {
  const d = data({ invoices: [] });
  assert.deepEqual(PU.itemUnitPrice(d, posted('moz', 9, { supplierArticleId: 'art-moz' })), { price: 0.009, normalized: true, basis: 'SUPPLIER_ARTICLE' });
  assert.deepEqual(PU.itemUnitPrice(d, posted('mehl', 20)), { price: 20, normalized: false, basis: 'PACKAGE_SIZE_UNKNOWN' });
  assert.deepEqual(PU.itemUnitPrice(d, { inventoryItemId: 'mehl', unitPrice: 0.8 }), { price: 0.8, normalized: false, basis: 'AS_STORED' }); // Handeintrag ohne Rechnung
  assert.equal(PU.itemUnitPrice(d, { inventoryItemId: 'mehl', unitPrice: 'x' }).price, null);
});

test('Import (Preis pro g/ml) → in die Lagereinheit: g-Artikel gleich, kg-Artikel ×1000; Einheit passt nicht → unverändert markiert', () => {
  const d = data();
  assert.equal(PU.itemUnitPrice(d, imported('moz', 0.009, 'g')).price, 0.009);
  assert.equal(PU.itemUnitPrice(d, imported('mehl', 0.0008, 'g')).price, 0.8);
  assert.deepEqual(PU.itemUnitPrice(d, imported('mehl', 0.002, 'ml')), { price: 0.002, normalized: false, basis: 'BASE_UNIT_MISMATCH' });
});

test('Rezeptkosten: gleicher Preis als Gebinde (Rechnung) oder pro g (Import) → gleiche Kosten', () => {
  const recipe = { recipes: [{ productId: 'pz', ingredientLines: [{ inventoryItemId: 'moz', quantity: 125 }, { inventoryItemId: 'mehl', quantity: 0.25 }] }], products: [{ id: 'pz', name: 'Pizza', priceCents: 900 }] };
  const a = DC.build(data({ ...recipe, purchasePriceHistory: [posted('moz', 9, { supplierArticleId: 'art-moz' }), posted('mehl', 20)] })).dishes[0];
  const b = DC.build(data({ ...recipe, purchasePriceHistory: [imported('moz', 0.009, 'g'), imported('mehl', 0.0008, 'g')] })).dishes[0];
  assert.equal(a.costCents, 113 + 20); // 125 g × 0,009 € + 0,25 kg × 0,80 €
  assert.equal(a.costCents, b.costCents);
});

test('Preissprung: Gebindepreis nach Import-Preis pro g ist kein +100000 %-Sprung; echter Anstieg wird gemeldet', () => {
  const today = '2026-11-20';
  const same = AN.detect(data({ purchasePriceHistory: [imported('moz', 0.009, 'g'), posted('moz', 9, { supplierArticleId: 'art-moz' })] }), { today }).filter(x => x.type === 'PRICE_JUMP');
  assert.equal(same.length, 0);
  const up = AN.detect(data({ purchasePriceHistory: [imported('moz', 0.006, 'g'), posted('moz', 9, { supplierArticleId: 'art-moz' })] }), { today }).filter(x => x.type === 'PRICE_JUMP');
  assert.equal(up.length, 1); assert.equal(up[0].changePct, 50);
});

test('lastPrice: bis Stichtag, ohne Import für den Wareneinsatz', () => {
  const d = data({ purchasePriceHistory: [imported('mehl', 0.0007, 'g'), posted('mehl', 20)] });
  assert.equal(PU.lastPrice(d, 'mehl').price, 0.8);
  assert.equal(PU.lastPrice(d, 'mehl', { untilDay: '2026-10-15' }).price, 0.7);
  assert.equal(PU.lastPrice(d, 'mehl', { untilDay: '2026-10-15', excludeHistorical: true }), null);
});
