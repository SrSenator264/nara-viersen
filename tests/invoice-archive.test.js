'use strict';
// Rechnungs-Archiv: nur freigegebene Rechnungen, je Firma gruppiert (Logo), Datei nur innerhalb documents/.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const IA = require('../invoice-archive.js'), A = require('../auth.js');

test('Logos: Meledi/MELKAA, Metro, Netto … erkannt; unbekannte Firma ohne Logo', () => {
  assert.equal(IA.brandOf('MELKAA GmbH (ehem. Meledi Kaarst GmbH)').key, 'meledi');
  assert.equal(IA.brandOf('METRO Deutschland GmbH').key, 'metro');
  assert.equal(IA.brandOf('Netto Marken-Discount').key, 'netto');
  assert.equal(IA.brandOf('Jacob Brot GmbH').key, 'jacob');
  assert.equal(IA.brandOf('Karan Handels GmbH').key, 'karan');
  assert.equal(IA.brandOf('Stadtwerke Viersen'), null);
  for (const b of IA.BRANDS) assert.ok(fs.existsSync(path.join(__dirname, '..', b.logo)), b.logo + ' fehlt');
});

test('build: nur freigegebene, gruppiert, Monat/Jahr, neueste zuerst, Summe', () => {
  const d = { documents: [{ id: 'd1', invoiceId: 'i1', pageFiles: ['a.pdf'] }, { id: 'd2', invoiceId: 'i2', pageFiles: [] }],
    invoices: [
      { id: 'i1', documentId: 'd1', status: 'APPROVED', supplierName: 'MELKAA GmbH (ehem. Meledi Kaarst GmbH)', invoiceNumber: '500311819', invoiceDate: '2026-11-02', totalAmount: 119.3 },
      { id: 'i2', documentId: 'd2', status: 'POSTED', supplierName: 'Meledi', invoiceNumber: '1', invoiceDate: '2026-10-05', totalAmount: 10 },
      { id: 'i3', status: 'DRAFT', supplierName: 'Meledi', invoiceNumber: '2', invoiceDate: '2026-11-03', totalAmount: 999 },
      { id: 'i4', status: 'CANCELLED', supplierName: 'Meledi', invoiceNumber: '3', invoiceDate: '2026-11-04', totalAmount: 999 },
      { id: 'i5', status: 'APPROVED', supplierName: 'Stadtwerke Viersen GmbH', invoiceNumber: 'S1', invoiceDate: '', totalAmount: 50, category: 'ENERGY' },
    ] };
  const r = IA.build(d), mel = r.suppliers.find(s => s.key === 'meledi'), sw = r.suppliers.find(s => s.name === 'Stadtwerke Viersen');
  assert.equal(r.suppliers.length, 2);
  assert.deepEqual(mel.invoices.map(i => i.number), ['500311819', '1']); // neueste zuerst
  assert.equal(mel.count, 2); assert.equal(mel.totalAmount, 129.3); assert.equal(mel.logo, 'supplier-logos/meledi.jpg');
  assert.deepEqual([mel.invoices[0].hasFile, mel.invoices[1].hasFile], [true, false]);
  assert.equal(sw.logo, null); assert.equal(sw.invoices[0].date, '');
  assert.deepEqual(r.years, ['2026', '—']);
});

test('fileFor: bevorzugt Kopie in archiv/, nie außerhalb von documents/', () => {
  const docs = fs.mkdtempSync(path.join(os.tmpdir(), 'nara-ia-'));
  fs.mkdirSync(path.join(docs, 'archiv/2026/11'), { recursive: true });
  fs.writeFileSync(path.join(docs, 'doc_1_001.pdf'), 'ORIG'); fs.writeFileSync(path.join(docs, 'archiv/2026/11/x.pdf'), 'COPY');
  const d = { invoices: [{ id: 'i1', documentId: 'd1' }, { id: 'i2', documentId: 'd2' }], documents: [{ id: 'd1', archiveFile: 'archiv/2026/11/x.pdf', pageFiles: ['doc_1_001.pdf'] }, { id: 'd2', pageFiles: ['../../secret.pdf'] }] };
  assert.equal(fs.readFileSync(IA.fileFor(d, 'i1', docs).abs, 'utf8'), 'COPY');
  assert.equal(IA.fileFor(d, 'i1', docs).type, 'application/pdf');
  assert.equal(IA.fileFor(d, 'i2', docs), null, 'Pfad ausserhalb');
  assert.equal(IA.fileFor(d, 'nope', docs), null);
});

test('docFileFor: Seite n einer Mappe, nur innerhalb documents/ (Prüf-Seite, PDF ansehen)', () => {
  const docs = fs.mkdtempSync(path.join(os.tmpdir(), 'nara-ia-'));
  fs.writeFileSync(path.join(docs, 'd_001.pdf'), 'P1'); fs.writeFileSync(path.join(docs, 'd_002.jpg'), 'P2');
  const d = { documents: [{ id: 'd', pageFiles: ['d_001.pdf', 'd_002.jpg'] }, { id: 'evil', pageFiles: ['../x.pdf'] }] };
  assert.equal(fs.readFileSync(IA.docFileFor(d, 'd', docs, 1).abs, 'utf8'), 'P1');
  assert.deepEqual([IA.docFileFor(d, 'd', docs, 2).type, IA.docFileFor(d, 'd', docs).type], ['image/jpeg', 'application/pdf']);
  assert.equal(IA.docFileFor(d, 'd', docs, 3), null); assert.equal(IA.docFileFor(d, 'evil', docs, 1), null); assert.equal(IA.docFileFor(d, 'nope', docs, 1), null);
  assert.deepEqual(A.policyFor('GET', '/api/accounting/documents/file'), A.ACCT);
});

test('Prüf-Seite: «Öffnen» im Beleg-Eingang zeigt auf die Rechnung (?review=) und funktioniert auch auf derselben Seite', () => {
  const ui = fs.readFileSync(path.join(__dirname, '..', 'doc-router-ui.js'), 'utf8'), inv = fs.readFileSync(path.join(__dirname, '..', 'inventory-foundation.js'), 'utf8');
  assert.match(ui, /inventory-foundation\.html' \+ \(docId \? '\?review=' \+ encodeURIComponent\(docId\)/);
  assert.match(ui, /__naraOpenReviewDoc/); assert.match(inv, /__naraOpenFromQuery/); assert.match(inv, /URLSearchParams\(location\.search\)\.get\('review'\)/);
  assert.ok(!inv.includes('/data/documents/'), 'kein gesperrter /data/-Link mehr');
});

test('Zugriff: Seite + API nur für Buchhaltung (Inhaber/Manager/Buchhalter), Logos statisch', () => {
  assert.deepEqual(A.PAGE_ROLES['invoice-archive.html'], A.ACCT);
  assert.deepEqual(A.policyFor('GET', '/api/accounting/archive'), A.ACCT);
  assert.deepEqual(A.policyFor('GET', '/api/accounting/archive/file'), A.ACCT);
  assert.equal(A.staticAllowed('invoice-archive-ui.js'), true);
  assert.equal(A.staticAllowed('invoice-archive.js'), false, 'Server-Modul nicht ausliefern');
  assert.equal(A.staticAllowed('supplier-logos/meledi.jpg'), true);
  assert.equal(A.staticAllowed('supplier-logos/netto.svg'), true);
});
