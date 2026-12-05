'use strict';
// «Start» im Lager: was fehlt, Bestellvorschlag in Gebinden, je Lieferant, Bestelltext
const test = require('node:test'), assert = require('node:assert/strict');
const H = require('../inventory-home.js');

const data = () => ({
  suppliers: [{ id: 'm', name: 'Metro', customerNumber: '4711' }, { id: 'a', name: 'Aydin' }],
  inventoryItems: [
    { id: 'buns', name: 'Burger-Brötchen', baseUnit: 'piece', currentStock: 70, minimumStock: 96 },
    { id: 'fries', name: 'Pommes', baseUnit: 'g', currentStock: 5000, minimumStock: 15000 },
    { id: 'cheddar', name: 'Cheddar', baseUnit: 'piece', currentStock: -3, minimumStock: 84 },
    { id: 'tom', name: 'Tomaten', baseUnit: 'kg', currentStock: 2, minimumStock: 6 },
    { id: 'salt', name: 'Salz', baseUnit: 'g', currentStock: 0, minimumStock: 0 },
    { id: 'oil', name: 'Öl', baseUnit: 'ml', currentStock: 30000, minimumStock: 20000 },
    { id: 'old', name: 'Alt', baseUnit: 'g', currentStock: 0, minimumStock: 500, active: false },
    { id: 'napkin', name: 'Servietten', baseUnit: 'piece', currentStock: 100, minimumStock: 2000 },
  ],
  supplierArticles: [
    { id: 'a-buns', supplierId: 'm', inventoryItemId: 'buns', name: 'BURGER BUNS SESAM', articleNumber: '123', packageUnit: 'Karton', packageQuantity: 48, normalizedUnit: 'piece' },
    { id: 'a-fries', supplierId: 'm', inventoryItemId: 'fries', name: 'POMMES 9/9', packageUnit: 'Beutel', inventoryQuantityPerPackage: 2.5, inventoryBaseUnit: 'kg' },
    { id: 'a-ched', supplierId: 'm', inventoryItemId: 'cheddar', name: 'CHEDDAR 84ST', packageUnit: 'Packung', packageQuantity: 84 },
    { id: 'a-tom', supplierId: 'a', inventoryItemId: 'tom', name: 'Tomaten Kiste', packageUnit: 'Karton', packageQuantity: 6, normalizedUnit: 'kg' },
    { id: 'a-nap-bad', supplierId: 'm', inventoryItemId: 'napkin', name: 'Servietten 5kg', packageUnit: 'Karton', packageQuantity: 5, normalizedUnit: 'kg' },
  ],
  invoices: [],
  purchasePriceHistory: [],
});

test('Status: unter Mindestbestand = LOW, ≤ 0 = OUT, ohne Mindestbestand nie «fehlt»', () => {
  const d = data(), by = id => d.inventoryItems.find(i => i.id === id);
  assert.equal(H.itemStatus(by('buns')), 'LOW');
  assert.equal(H.itemStatus(by('cheddar')), 'OUT'); // negativer Bestand
  assert.equal(H.itemStatus(by('salt')), 'OK'); // Mindestbestand 0
  assert.equal(H.itemStatus({ currentStock: 0 }), 'OK'); // Mindestbestand fehlt
  assert.equal(H.itemStatus(by('oil')), 'OK');
  assert.equal(H.itemStatus({ currentStock: 96, minimumStock: 96 }), 'OK'); // genau am Minimum = ok
});

test('Bestellvorschlag: bis 2 × Minimum, auf ganze Gebinde aufgerundet, mindestens 1', () => {
  const home = H.buildHome(data()), line = id => home.groups.flatMap(g => g.lines).find(l => l.itemId === id);
  assert.deepEqual([line('buns').order.packs, line('buns').have.packs], [3, 1.5]); // (192 − 70) / 48 = 2,54 → 3 · 70/48 ≈ 1½
  assert.equal(line('fries').order.packs, 10); // kg-Gebinde, Lager in g: (30000 − 5000) / 2500
  assert.equal(line('cheddar').order.packs, 2); // negativer Bestand zählt als 0: 168 / 84
  assert.equal(line('tom').order.packs, 2); // Lager in kg, Gebinde 6 kg: (12 − 2) / 6 = 1,67 → 2
  assert.equal(H.orderSuggestion({ currentStock: 95.9, minimumStock: 96 }, { perPackage: 1000 }).packs, 1); // mindestens 1
});

test('Einheit des Gebindes passt nicht → ohne Gebinde, in Stk, unter «ohne Lieferant»', () => {
  const home = H.buildHome(data()), last = home.groups[home.groups.length - 1];
  assert.equal(last.supplierId, null);
  const l = last.lines.find(x => x.itemId === 'napkin');
  assert.equal(l.order.packs, null);
  assert.equal(l.packageUnit, null);
  assert.deepEqual(l.order.base, { value: 3900, unit: 'piece' });
  assert.deepEqual(l.have.base, { value: 100, unit: 'piece' });
});

test('Anzeige: g/ml ab 1000 als kg/l, Bestand ≤ 0 als 0', () => {
  assert.deepEqual(H.formatBase(25000, { baseUnit: 'g' }), { value: 25, unit: 'kg' });
  assert.deepEqual(H.formatBase(750, { baseUnit: 'ml' }), { value: 750, unit: 'ml' });
  assert.deepEqual(H.formatBase(2.5, { baseUnit: 'kg' }), { value: 2.5, unit: 'kg' });
  assert.deepEqual(H.formatBase(3, { baseUnit: 'Kiste' }), { value: 3, unit: 'Kiste' }); // unbekannte Einheit bleibt
  const ched = H.buildHome(data()).groups.flatMap(g => g.lines).find(l => l.itemId === 'cheddar');
  assert.deepEqual(ched.have.base, { value: 0, unit: 'piece' });
  assert.deepEqual(H.packCount(10, 48), { packs: 0, tiny: true });
});

test('Gruppen: je Lieferant, «ohne Lieferant» zuletzt; fehlend zuerst; inaktive Artikel raus', () => {
  const home = H.buildHome(data());
  assert.deepEqual(home.groups.map(g => g.supplierName), ['Aydin', 'Metro', null]);
  assert.deepEqual(home.groups[1].lines.map(l => l.itemId), ['cheddar', 'buns', 'fries']);
  assert.equal(home.lowCount, 5); // buns, fries, cheddar, tom, napkin — nicht «old» (inaktiv), nicht «salt»
  assert.equal(home.outCount, 1);
  assert.equal(home.itemCount, 7);
  assert.equal(home.groups.flatMap(g => g.lines).some(l => l.itemId === 'old'), false);
});

test('Mehrere Lieferanten: zuletzt gekauft gewinnt (Rechnung vor Artikel-Datum)', () => {
  const d = data();
  d.suppliers.push({ id: 't', name: 'Transgourmet' });
  d.supplierArticles.push({ id: 'a-buns-t', supplierId: 't', inventoryItemId: 'buns', name: 'BUNS 24', packageUnit: 'Karton', packageQuantity: 24, updatedAt: '2026-12-01T00:00:00Z' });
  d.invoices.push({ id: 'i1', invoiceDate: '2026-11-20', lineItems: [{ supplierArticleId: 'a-buns' }] });
  assert.equal(H.packFor(d, d.inventoryItems[0]).supplierId, 'm');
  d.invoices.push({ id: 'i2', invoiceDate: '2026-11-28', lineItems: [{ supplierArticleId: 'a-buns-t' }] });
  const p = H.packFor(d, d.inventoryItems[0]);
  assert.deepEqual([p.supplierId, p.perPackage], ['t', 24]);
  // nie gekauft: neueres Artikel-Datum gewinnt; inaktiver Lieferantenartikel zählt nicht
  const d2 = data();
  d2.supplierArticles.push({ id: 'x', supplierId: 'a', inventoryItemId: 'buns', packageUnit: 'Karton', packageQuantity: 24, createdAt: '2026-12-02T00:00:00Z' });
  assert.equal(H.packFor(d2, d2.inventoryItems[0]).supplierId, 'a');
  d2.supplierArticles[d2.supplierArticles.length - 1].active = false;
  assert.equal(H.packFor(d2, d2.inventoryItems[0]).supplierId, 'm');
});

test('Lieferant fehlt in der Liste → «ohne Lieferant», Gebinde bleibt', () => {
  const d = data();
  d.suppliers = d.suppliers.filter(s => s.id !== 'a');
  const home = H.buildHome(d), last = home.groups[home.groups.length - 1];
  const tom = last.lines.find(l => l.itemId === 'tom');
  assert.equal(last.supplierId, null);
  assert.equal(tom.order.packs, 2);
});

test('Leere Daten → empty, keine Gruppen', () => {
  assert.deepEqual(H.buildHome({}), { empty: true, itemCount: 0, lowCount: 0, outCount: 0, groups: [] });
  assert.equal(H.buildHome(null).empty, true);
});

test('Bestelltext auf Deutsch: Kundennummer, Gebinde × Lieferanten-Name, Art.-Nr.; ohne Gebinde in kg/Stk', () => {
  const home = H.buildHome(data());
  const metro = home.groups.find(g => g.supplierName === 'Metro');
  const txt = H.orderText(metro);
  assert.match(txt, /^Bestellung Flamo\nKundennummer: 4711\n/);
  assert.match(txt, /- 3 × Karton BURGER BUNS SESAM \(Art\.-Nr\. 123\)/);
  assert.match(txt, /- 10 × Beutel POMMES 9\/9\n/);
  const none = home.groups.find(g => !g.supplierId);
  assert.match(H.orderText(none), /- 3900 Stk Servietten/);
  assert.doesNotMatch(H.orderText(none), /Kundennummer/);
});
