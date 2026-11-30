'use strict';
// Alte Rechnungen → Artikelstamm + Preisverlauf: kein Bestand, keine Rechnung, keine Buchung, nicht im Wareneinsatz
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const CI = require('../catalog-import.js'), CJ = require('../catalog-import-jobs.js');

const line = (o = {}) => ({ supplierArticleCode: '4711', originalDescription: 'Tomaten passiert 2,5kg Dose', suggestedInventoryName: 'Tomaten passiert', quantity: 6, packageUnit: 'Dose', packageContent: 2500, packageContentUnit: 'g', unitPrice: 3.75, lineTotal: 22.5, vatRate: 7, ...o });
const inv = (lines, o = {}) => ({ supplierName: 'MELEDI GmbH & Co. KG', invoiceNumber: 'RE-100', invoiceDate: '2025-03-14', lines, ...o });
const base = () => ({
  suppliers: [{ id: 'sup1', name: 'Meledi' }],
  inventoryItems: [{ id: 'it1', name: 'Mozzarella', baseUnit: 'g', currentStock: 1200 }],
  supplierArticles: [{ id: 'art1', supplierId: 'sup1', inventoryItemId: 'it1', articleNumber: 'M-1', name: 'Mozzarella 1kg' }],
  purchasePriceHistory: [], stockMovements: [{ id: 'm1' }], invoices: [{ id: 'i1' }], journalEntries: [], auditEvents: [],
});
const file = { id: 'job1-f0', filename: 'alt.pdf' };
let seq = 0; const newId = p => p + '-' + (++seq);

test('Einheiten: kg/l/Stk → Basiseinheit und Preis pro g/ml/Stück', () => {
  assert.deepEqual(CI.basePrice({ packagePrice: 3.75, packageContent: 2500, packageContentUnit: 'g' }), { baseUnit: 'g', unitPrice: 0.0015 });
  assert.deepEqual(CI.basePrice({ packagePrice: 12, packageContent: 10, packageContentUnit: 'L' }), { baseUnit: 'ml', unitPrice: 0.0012 });
  assert.deepEqual(CI.basePrice({ packagePrice: 8, packageContent: 2, packageContentUnit: 'kg' }), { baseUnit: 'g', unitPrice: 0.004 });
  assert.deepEqual(CI.basePrice({ packagePrice: 0.5, packageUnit: 'Stk' }), { baseUnit: 'piece', unitPrice: 0.5 });
  assert.equal(CI.basePrice({ packagePrice: 5, packageContent: 3, packageContentUnit: 'Karton' }), null);
  assert.equal(CI.basePrice({ packagePrice: 0, packageContent: 1, packageContentUnit: 'kg' }), null);
});

test('buildRows: Lieferant und Artikel erkannt, Pfand/Rabatt übersprungen, fehlender Preis aus Summe', () => {
  const rows = CI.buildRows(inv([
    line(), line({ supplierArticleCode: 'M-1', originalDescription: 'Mozzarella Block', packageContent: 1, packageContentUnit: 'kg', unitPrice: 7.9 }),
    line({ supplierArticleCode: '', originalDescription: 'Pfand Kiste', unitPrice: 3 }), line({ originalDescription: 'Rabatt 3%', unitPrice: -2 }),
    line({ supplierArticleCode: '99', originalDescription: 'Eier', suggestedInventoryName: 'Eier', packageUnit: 'Stk', packageContent: null, packageContentUnit: null, unitPrice: null, quantity: 30, lineTotal: 6 }),
  ]), file, base());
  assert.ok(rows.every(r => r.supplierId === 'sup1'));
  assert.equal(rows[0].action, 'NEW'); assert.equal(rows[0].unitPrice, 0.0015);
  assert.equal(rows[1].action, 'LINK'); assert.equal(rows[1].itemId, 'it1'); assert.equal(rows[1].matchedBy, 'ARTICLE');
  assert.equal(rows[2].action, 'SKIP'); assert.equal(rows[2].note, 'NOT_GOODS');
  assert.equal(rows[3].action, 'SKIP');
  assert.equal(rows[4].packagePrice, 0.2); assert.deepEqual([rows[4].baseUnit, rows[4].unitPrice], ['piece', 0.2]);
});

test('buildRows: unklare Einheit und fehlendes Datum werden markiert', () => {
  const [a] = CI.buildRows(inv([line({ packageContent: 3, packageContentUnit: 'Karton' })]), file, base());
  assert.equal(a.note, 'UNIT_UNKNOWN'); assert.equal(a.unitPrice, null);
  const [b] = CI.buildRows(inv([line()], { invoiceDate: null }), file, base());
  assert.equal(b.note, 'NO_DATE');
});

test('apply: Artikel + Preisverlauf, KEIN Bestand / keine Bewegung / keine Rechnung / keine Buchung', () => {
  const data = base(), job = { id: 'job1', rows: CI.buildRows(inv([line(), line({ supplierArticleCode: 'M-1', originalDescription: 'Mozzarella Block', packageContent: 1, packageContentUnit: 'kg', unitPrice: 7.9 })]), file, data) };
  const before = JSON.stringify({ s: data.stockMovements, i: data.invoices, j: data.journalEntries });
  const r = CI.apply(data, job, job.rows.map(x => ({ rowId: x.rowId, action: x.action, itemId: x.itemId })), { now: new Date('2026-11-29T10:00:00Z'), newId, by: 'Chef' });
  assert.deepEqual([r.prices, r.newItems, r.newSuppliers, r.newArticles, r.errors.length], [2, 1, 0, 1, 0]);
  assert.equal(JSON.stringify({ s: data.stockMovements, i: data.invoices, j: data.journalEntries }), before);
  assert.equal(data.inventoryItems.find(i => i.id === 'it1').currentStock, 1200);
  const tom = data.inventoryItems.find(i => i.name === 'Tomaten passiert');
  assert.deepEqual([tom.unit, tom.baseUnit, tom.currentStock], ['g', 'g', 0]); // unit = Pflichtfeld der Server-Validierung
  const p = data.purchasePriceHistory;
  assert.ok(p.every(x => x.source === 'HISTORICAL_IMPORT' && x.createdAt.startsWith('2025-03-14') && x.invoiceId === null));
  assert.equal(p.find(x => x.inventoryItemId === 'it1').unitPrice, 0.0079);
  assert.equal(data.auditEvents.at(-1).type, 'CATALOG_HISTORICAL_IMPORT');
});

test('apply: dieselbe Rechnung zweimal → nichts doppelt; neuer Lieferant wird angelegt; Fehler je Zeile', () => {
  const data = base();
  const job = { id: 'j', rows: CI.buildRows(inv([line()]), file, data) };
  CI.apply(data, job, [{ rowId: job.rows[0].rowId, action: 'NEW' }], { newId });
  const again = { id: 'j2', rows: CI.buildRows(inv([line()]), { id: 'j2-f0' }, data) };
  assert.equal(again.rows[0].alreadyImported, true); assert.equal(again.rows[0].action, 'SKIP');
  const r = CI.apply(data, again, [{ rowId: again.rows[0].rowId, action: 'NEW' }], { newId });
  assert.deepEqual(r.errors.map(e => e.error), ['ALREADY_IMPORTED']); assert.equal(data.purchasePriceHistory.length, 1);

  const other = { id: 'j3', rows: CI.buildRows(inv([line({ supplierArticleCode: 'X' }), line({ supplierArticleCode: 'Y' }), line({ supplierArticleCode: 'Z', packageContentUnit: 'Karton' })], { supplierName: 'Jacob Brot GmbH', invoiceNumber: 'B-1' }), { id: 'j3-f0' }, data) };
  const r3 = CI.apply(data, other, [
    { rowId: other.rows[0].rowId, action: 'NEW', name: 'Brötchen' },
    { rowId: other.rows[1].rowId, action: 'LINK', itemId: null },
    { rowId: other.rows[2].rowId, action: 'NEW', packageContentUnit: 'Karton' },
  ], { newId });
  assert.equal(r3.newSuppliers, 1); assert.equal(data.suppliers.at(-1).name, 'Jacob Brot GmbH');
  assert.deepEqual(r3.errors.map(e => e.error), ['NO_ITEM', 'UNIT_UNKNOWN']);
  // Inhaber korrigiert Einheit → geht
  const fixed = CI.apply(data, other, [{ rowId: other.rows[2].rowId, action: 'NEW', name: 'Saft', packageContent: 6, packageContentUnit: 'l' }], { newId });
  assert.equal(fixed.prices, 1); assert.equal(data.inventoryItems.at(-1).baseUnit, 'ml');
});

test('apply: Einheit passt nicht zum verknüpften Artikel → Fehler statt falscher Preis', () => {
  const data = base(), job = { id: 'j', rows: CI.buildRows(inv([line({ supplierArticleCode: 'M-1', packageContent: 1, packageContentUnit: 'l' })]), file, data) };
  const r = CI.apply(data, job, [{ rowId: job.rows[0].rowId, action: 'LINK', itemId: 'it1' }], { newId });
  assert.deepEqual(r.errors.map(e => e.error), ['UNIT_MISMATCH']); assert.equal(data.purchasePriceHistory.length, 0);
});

test('apply: Fehlerzeile mit unbekanntem Lieferanten legt keinen Lieferanten an (kein Waisen-Lieferant)', () => {
  const data = base(), job = { id: 'j', rows: CI.buildRows(inv([line({ packageContent: 1, packageContentUnit: 'l' })], { supplierName: 'Neu Feinkost GmbH' }), file, data) };
  const r1 = CI.apply(data, job, [{ rowId: job.rows[0].rowId, action: 'LINK', itemId: 'it1' }], { newId });
  const r2 = CI.apply(data, job, [{ rowId: job.rows[0].rowId, action: 'LINK', itemId: 'gibtsnicht' }], { newId });
  assert.deepEqual([r1.errors[0].error, r2.errors[0].error], ['UNIT_MISMATCH', 'NO_ITEM']);
  assert.equal(data.suppliers.length, 1); assert.equal(r1.newSuppliers + r2.newSuppliers, 0);
});

test('Lieferant: Branchenwort als erste Silbe reicht nicht («Getränke Müller» ≠ «Getränke Schmidt»), echte Namen weiter', () => {
  const data = { suppliers: [{ id: 's1', name: 'Getränke Schmidt GmbH' }, { id: 's2', name: 'Bäckerei Krause' }, { id: 's3', name: 'Getränke' }, { id: 'm', name: 'Meledi' }, { id: 'h', name: 'Hamberger Großmarkt' }] };
  assert.equal(CI.matchSupplier(data, 'Getränke Müller KG'), null);
  assert.equal(CI.matchSupplier(data, 'Bäckerei Schulz'), null);
  assert.equal(CI.matchSupplier(data, 'GETRÄNKE SCHMIDT'), data.suppliers[0]);
  assert.equal(CI.matchSupplier(data, 'Getränke'), data.suppliers[2]); // exakt gleich geht immer
  assert.equal(CI.matchSupplier(data, 'MELEDI GmbH & Co. KG'), data.suppliers[3]);
  assert.equal(CI.matchSupplier(data, 'Hamberger Großmarkt Düsseldorf'), data.suppliers[4]);
  assert.equal(CI.matchSupplier(data, 'Hamberger Food Service'), data.suppliers[4]); // erste Silbe kein Branchenwort
});

test('Wareneinsatz-Filter: historische Preise zählen nicht', () => {
  assert.equal(CI.countsForCogs({ source: 'HISTORICAL_IMPORT' }), false);
  assert.equal(CI.countsForCogs({ invoiceId: 'x' }), true);
});

test('Stapel: ablegen, nacheinander lesen (Fehler je Datei), freigeben', async () => {
  const docs = fs.mkdtempSync(path.join(os.tmpdir(), 'nara-catimp-'));
  let data = base(); const deps = { readData: () => data, updateData: fn => fn(data), docsDir: docs, newId };
  assert.equal(CJ.create({ files: [] }, deps).status, 422);
  assert.equal(CJ.create({ files: Array.from({ length: 21 }, (_, i) => ({ filename: i + '.pdf', data: 'eA==' })) }, deps).body.code, 'TOO_MANY_FILES');
  assert.equal(CJ.create({ files: [{ filename: 'x.exe', data: 'eA==' }] }, deps).body.code, 'BAD_FILE');
  const c = CJ.create({ files: [{ filename: 'a.pdf', mime: 'application/pdf', data: 'data:application/pdf;base64,JVBERi0=' }, { filename: 'b.jpg', data: '/9j/' }] }, { ...deps, by: 'Chef' });
  assert.equal(c.status, 202);
  const job = data.catalogImports[0];
  assert.ok(fs.existsSync(path.join(docs, 'historical', job.files[0].stored)));
  assert.equal((data.documents || []).length, 0); // kein Buchhaltungs-Dokument
  let calls = 0;
  await CJ.run(c.body.id, { ...deps, extract: async ({ mimeTypes }) => { calls++; if (mimeTypes[0] === 'image/jpeg') throw Object.assign(new Error('x'), { code: 'CLAUDE_TIMEOUT' }); return inv([line()]); } });
  assert.equal(calls, 2); assert.equal(job.status, 'READY');
  assert.deepEqual(job.files.map(f => f.status), ['READ', 'FAILED']); assert.equal(job.files[1].error, 'CLAUDE_TIMEOUT');
  assert.equal(job.rows.length, 1);
  const a = CJ.approve(job.id, [{ rowId: job.rows[0].rowId, action: 'NEW' }], { ...deps, by: 'Chef' });
  assert.equal(a.status, 200); assert.equal(a.body.prices, 1);
  assert.equal(job.rows[0].alreadyImported, true);
  assert.equal(CJ.approve('nope', [], deps).status, 404);
  fs.rmSync(docs, { recursive: true, force: true });
});
