'use strict';
// Freigegebene Rechnungen werden zusätzlich nach Rechnungsdatum abgelegt (archiv/JJJJ/MM/…); Original bleibt, nichts wird überschrieben.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const DR = require('../doc-router.js'), DA = require('../doc-archive.js');

const MEL = 'MELKAA GmbH (ehem. Meledi Kaarst GmbH)';
const inv = (no, date = '2026-11-02', gross = 119.3) => ({ supplierName: MEL, invoiceNumber: no, invoiceDate: date, netAmount: 100.24, vatAmount: 19.06, grossAmount: gross, currency: 'EUR', documentKind: 'INVOICE', lines: [] });
let seq = 0;
const pdf = name => ({ filename: name, data: Buffer.from('%PDF-1.4 ' + name + ' ' + (++seq)).toString('base64') });

function env() {
  const docs = fs.mkdtempSync(path.join(os.tmpdir(), 'nara-arch-'));
  let n = 0; const queue = [];
  const data = { suppliers: [], invoices: [], documents: [], auditEvents: [] };
  const deps = { readData: () => data, updateData: fn => fn(data), newId: p => p + '-' + (++n), docsDir: docs, now: () => '2026-12-01T10:00:00.000Z',
    classifyAI: async () => ({ docType: 'PURCHASE_INVOICE', confidence: 0.9 }), extractInvoice: async () => queue.shift() };
  const up = async (name, ex) => { queue.push(ex); DR.accept([pdf(name)], { source: 'UPLOAD', role: 'OWNER' }, deps); await DR.kick(deps); return data.documentInbox[data.documentInbox.length - 1]; };
  return { data, deps, docs, up };
}

test('name parts: supplier without legal form / old name, safe number', () => {
  assert.equal(DA.supplierPart(MEL), 'MELKAA');
  assert.equal(DA.supplierPart('Metro Deutschland GmbH & Co. KG'), 'Metro-Deutschland');
  assert.equal(DA.supplierPart(''), 'Lieferant');
  assert.equal(DA.numberPart('RE/500 311/819'), 'RE500311819');
});

test('approve → copy at archiv/2026/11/2026-11-02_MELKAA_500311819.pdf, original stays', async () => {
  const E = env();
  const a = await E.up('Rechnung_20261201_0001.pdf', inv('500311819'));
  assert.equal((await DR.approve(a.id, 'Chef', E.deps)).status, 200);
  const doc = E.data.documents.find(d => d.id === a.target.documentId);
  assert.equal(doc.archiveFile, 'archiv/2026/11/2026-11-02_MELKAA_500311819.pdf');
  assert.ok(fs.existsSync(path.join(E.docs, doc.archiveFile)));
  assert.ok(fs.existsSync(path.join(E.docs, doc.pageFiles[0])), 'original kept');
  assert.deepEqual(fs.readFileSync(path.join(E.docs, doc.archiveFile)), fs.readFileSync(path.join(E.docs, doc.pageFiles[0])));
});

test('not approved → nothing archived', async () => {
  const E = env();
  const a = await E.up('a.pdf', inv('1'));
  assert.equal(DA.archiveApproved(E.data, E.docs), 0);
  assert.equal(E.data.documents.find(d => d.id === a.target.documentId).archiveFile, undefined);
  assert.ok(!fs.existsSync(path.join(E.docs, 'archiv')));
});

test('same name, other file → _2 (never overwrite); running again changes nothing', async () => {
  const E = env();
  const a = await E.up('a.pdf', inv('500'));
  await DR.approve(a.id, 'Chef', E.deps);
  const b = await E.up('b.pdf', inv('500 ')); // gleiche Nummer, andere Datei → doppelt, nur mit Bestätigung
  assert.equal((await DR.approve(b.id, 'Chef', E.deps, { confirmDuplicate: true })).status, 200);
  const files = E.data.documents.map(d => d.archiveFile).sort();
  assert.deepEqual(files, ['archiv/2026/11/2026-11-02_MELKAA_500.pdf', 'archiv/2026/11/2026-11-02_MELKAA_500_2.pdf']);
  assert.equal(DA.archiveApproved(E.data, E.docs), 0);
});

test('older approved invoices without archive are filed later (backfill); missing date → ohne-datum', () => {
  const docs = fs.mkdtempSync(path.join(os.tmpdir(), 'nara-arch-'));
  fs.writeFileSync(path.join(docs, 'doc_1_001.jpg'), 'IMG');
  const d = { invoices: [{ id: 'i1', documentId: 'doc_1', status: 'POSTED', supplierName: 'Metro', invoiceNumber: '9', invoiceDate: '' }],
    documents: [{ id: 'doc_1', invoiceId: 'i1', pageFiles: ['doc_1_001.jpg', 'gibts-nicht.jpg'] }] };
  assert.equal(DA.archiveApproved(d, docs), 1);
  assert.equal(d.documents[0].archiveFile, 'archiv/ohne-datum/Metro_9.jpg');
});

test('sortDay: invoice date first, then bank/platform period, else upload time', () => {
  assert.equal(DA.sortDay({ summary: { invoiceDate: '2026-11-02' }, createdAt: '2026-12-01T10:00:00Z' }), '2026-11-02');
  assert.equal(DA.sortDay({ summary: { periodTo: '2026-10-31' }, createdAt: '2026-12-01T10:00:00Z' }), '2026-10-31');
  assert.equal(DA.sortDay({ summary: null, createdAt: '2026-12-01T10:00:00Z' }), '2026-12-01');
});
