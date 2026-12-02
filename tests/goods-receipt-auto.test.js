'use strict';
// Freigabe im Beleg-Eingang bucht den Wareneingang automatisch — nur wenn ALLE Positionen schon einem Lagerartikel zugeordnet sind.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const DR = require('../doc-router.js'), GA = require('../goods-receipt-auto.js');

const MEL = 'MELKAA GmbH (ehem. Meledi Kaarst GmbH)';
const line = (code, o = {}) => ({ supplierArticleCode: code, originalDescription: 'Artikel ' + code, suggestedInventoryName: 'Artikel ' + code, quantity: 2, packageUnit: 'Beutel', packageContent: 1, packageContentUnit: 'kg', unitPrice: 5, lineTotal: 10, vatRate: 7, ...o });
const ex = (lines, o = {}) => ({ supplierName: MEL, invoiceNumber: '500311816', invoiceDate: '2026-11-02', netAmount: 10, vatAmount: 0.7, grossAmount: 10.7, currency: 'EUR', documentKind: 'INVOICE', lines, ...o });
let seq = 0;
const pdf = name => ({ filename: name, data: Buffer.from('%PDF-1.4 ' + name + ' ' + (++seq)).toString('base64') });

function env(articles = [], items) {
  const docs = fs.mkdtempSync(path.join(os.tmpdir(), 'nara-gr-'));
  let n = 0; const queue = [];
  const data = { settings: { autoGoodsReceipt: true }, suppliers: [{ id: 'sup_m', name: 'Meledi' }], invoices: [], documents: [], auditEvents: [], stockMovements: [], purchasePriceHistory: [],
    inventoryItems: items || [{ id: 'i_wings', name: 'Wings', unit: 'kg', baseUnit: 'kg', currentStock: 1 }, { id: 'i_cola', name: 'Cola', unit: 'piece', baseUnit: 'piece', currentStock: 0 }],
    supplierArticles: articles };
  const deps = { readData: () => data, updateData: fn => fn(data), newId: p => p + '-' + (++n), docsDir: docs, now: () => '2026-12-01T10:00:00.000Z',
    classifyAI: async () => ({ docType: 'PURCHASE_INVOICE', confidence: 0.9 }), extractInvoice: async () => queue.shift() };
  const up = async (name, e) => { queue.push(e); DR.accept([pdf(name)], { source: 'UPLOAD', role: 'OWNER' }, deps); await DR.kick(deps); return data.documentInbox[data.documentInbox.length - 1]; };
  return { data, deps, docs, up };
}
const art = (code, itemId, per, unit) => ({ id: 'art_' + code, supplierId: 'sup_m', articleNumber: code, inventoryItemId: itemId, inventoryQuantityPerPackage: per, inventoryBaseUnit: unit });

test('alle Positionen zugeordnet → Freigabe bucht Bestand, Bewegungen, Preise; Rechnung POSTED', async () => {
  const E = env([art('W1', 'i_wings', 1, 'kg'), art('C1', 'i_cola', 24, 'piece')]);
  const a = await E.up('r.pdf', ex([line('W1', { quantity: 3 }), line('C1', { quantity: 2, packageUnit: 'Tray', packageContentUnit: 'piece' })]));
  assert.equal(E.data.invoices[0].supplierId, 'sup_m');
  const r = await DR.approve(a.id, 'Chef', E.deps);
  assert.equal(r.status, 200); assert.deepEqual([r.body.stock.booked, r.body.stock.positions, r.body.stock.items], [true, 2, 2]);
  const inv = E.data.invoices[0];
  assert.deepEqual([inv.status, inv.postedAt], ['POSTED', '2026-12-01T10:00:00.000Z']);
  assert.equal(E.data.inventoryItems.find(i => i.id === 'i_wings').currentStock, 1 + 3 * 1);
  assert.equal(E.data.inventoryItems.find(i => i.id === 'i_cola').currentStock, 2 * 24);
  assert.deepEqual(E.data.stockMovements.map(m => [m.type, m.inventoryItemId, m.quantity, m.referenceId]), [['GOODS_RECEIPT', 'i_wings', 3, inv.id], ['GOODS_RECEIPT', 'i_cola', 48, inv.id]]);
  assert.equal(E.data.purchasePriceHistory.length, 2);
  assert.ok(E.data.auditEvents.some(e => e.type === 'GOODS_RECEIPT_AUTO'));
  assert.equal(a.summary.stock.booked, true);
  assert.equal((await DR.approve(a.id, 'Chef', E.deps)).status, 409, 'nicht doppelt buchen');
  assert.equal(E.data.stockMovements.length, 2);
});

test('eine Position nicht zugeordnet → nur freigegeben, Bestand unverändert, Hinweis mit Anzahl', async () => {
  const E = env([art('W1', 'i_wings', 1, 'kg')]);
  const a = await E.up('r.pdf', ex([line('W1'), line('X9')]));
  const r = await DR.approve(a.id, 'Chef', E.deps);
  assert.equal(r.status, 200); assert.deepEqual([r.body.stock.booked, r.body.stock.reason, r.body.stock.open, r.body.stock.total], [false, 'LINES_OPEN', 1, 2]);
  assert.deepEqual(r.body.stock.sample, ['Artikel X9']);
  assert.equal(E.data.invoices[0].status, 'APPROVED');
  assert.equal(E.data.inventoryItems[0].currentStock, 1); assert.equal(E.data.stockMovements.length, 0);
});

test('Einheit passt nicht (Artikel in kg, Lager in Stück) → nicht gebucht, alles oder nichts', async () => {
  const E = env([art('W1', 'i_cola', 1, 'kg'), art('C1', 'i_cola', 24, 'piece')]);
  const a = await E.up('r.pdf', ex([line('C1', { packageContentUnit: 'piece' }), line('W1')]));
  const r = await DR.approve(a.id, 'Chef', E.deps);
  assert.equal(r.body.stock.booked, false); assert.equal(E.data.inventoryItems.find(i => i.id === 'i_cola').currentStock, 0);
  assert.equal(E.data.invoices[0].status, 'APPROVED');
});

test('Artikel eines anderen Lieferanten zählt nicht', async () => {
  const E = env([{ ...art('W1', 'i_wings', 1, 'kg'), supplierId: 'other' }]);
  const a = await E.up('r.pdf', ex([line('W1')]));
  assert.equal((await DR.approve(a.id, 'Chef', E.deps)).body.stock.booked, false);
});

test('Ausgabe (Strom, Miete …) und Rechnung ohne Positionen: kein Lager', async () => {
  const E = env([]);
  const a = await E.up('r.pdf', ex([]));
  const r = await DR.approve(a.id, 'Chef', E.deps);
  assert.deepEqual([r.status, r.body.stock.booked, r.body.stock.reason], [200, false, 'NO_LINES']);
  const E2 = env([]);
  const b = await E2.up('stadtwerke.pdf', { ...ex([line('S1')]), supplierName: 'Stadtwerke Viersen', invoiceNumber: 'S-1' });
  assert.equal(b.classification.type, 'EXPENSE');
  assert.equal((await DR.approve(b.id, 'Chef', E2.deps)).body.stock, undefined);
});

test('mehrseitig: Positionen von Seite 1 + Summen von Seite 2 → zusammen gebucht', async () => {
  const E = env([art('W1', 'i_wings', 1, 'kg')]);
  const p1 = await E.up('p1.pdf', { ...ex([line('W1')], { netAmount: null, vatAmount: null, grossAmount: null }), pageNumber: 1, pageCount: 2 });
  await E.up('p2.pdf', { ...ex([], { netAmount: 10, vatAmount: 0.7, grossAmount: 10.7 }), pageNumber: 2, pageCount: 2 });
  const r = await DR.approve(p1.id, 'Chef', E.deps);
  assert.deepEqual([r.status, r.body.stock.booked], [200, true]);
  assert.equal(E.data.inventoryItems[0].currentStock, 3);
});

test('unitOk: gleiche Regel wie /api/goods-receipt', () => {
  assert.equal(GA.unitOk('st', 'piece'), true); assert.equal(GA.unitOk('Stück', 'piece'), true); assert.equal(GA.unitOk('kg', 'kg'), true);
  assert.equal(GA.unitOk('kg', 'g'), false); assert.equal(GA.unitOk('', 'kg'), false); assert.equal(GA.unitOk('l', 'ml'), false);
});
