'use strict';
// Doc router: same invoice number + same supplier is marked duplicate while still in the inbox; «ignore» hides a document without deleting anything.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const DR = require('../doc-router.js');

const inv = (supplier, no, gross = 119.3) => ({ supplierName: supplier, invoiceNumber: no, invoiceDate: '2026-11-02', deliveryDate: null, netAmount: 100.24, vatAmount: 19.06, grossAmount: gross, currency: 'EUR', documentKind: 'INVOICE', lines: [{ supplierArticleCode: '1', originalDescription: 'Cola', suggestedInventoryName: 'Cola', quantity: 1, packageUnit: 'Kiste', packageContent: 24, packageContentUnit: 'piece', unitPrice: 100.24, lineTotal: 100.24, vatRate: 19 }] });
const MEL = 'MELKAA GmbH (ehem. Meledi Kaarst GmbH)';
let seq = 0;
const pdf = name => ({ filename: name, data: Buffer.from('%PDF-1.4 ' + name + ' ' + (++seq)).toString('base64') });

function env() {
  const docs = fs.mkdtempSync(path.join(os.tmpdir(), 'nara-drd-'));
  let n = 0; const queue = [], platformCalls = [];
  const data = { suppliers: [{ id: 'meledi', name: 'Meledi' }], invoices: [], documents: [], bankTransactions: [], platformInbox: [], auditEvents: [] };
  const deps = {
    readData: () => data, updateData: fn => fn(data), newId: p => p + '-' + (++n), docsDir: docs, now: () => '2026-12-01T10:00:00.000Z',
    classifyAI: async () => ({ docType: 'PURCHASE_INVOICE', confidence: 0.9 }),
    extractInvoice: async () => { const x = queue.shift(); if (x instanceof Error) throw x; return x; },
    decidePlatform: (id, what) => { platformCalls.push([id, what]); return { ok: true }; },
  };
  const up = async (name, ex) => { queue.push(ex); DR.accept([pdf(name)], { source: 'UPLOAD', role: 'OWNER' }, deps); await DR.kick(deps); return data.documentInbox[data.documentInbox.length - 1]; };
  return { data, deps, up, platformCalls };
}
const drafts = E => E.data.invoices.filter(i => i.status === 'DRAFT');

test('same number + same supplier while both wait → second is DUPLICATE, not counted as a draft; first unchanged', async () => {
  const E = env();
  const a = await E.up('Rechnung_0001.pdf', inv(MEL, '500311819'));
  const b = await E.up('Rechnung_0002.pdf', inv(MEL, '500311819'));
  assert.equal(a.status, 'ROUTED');
  assert.equal(b.status, 'DUPLICATE');
  assert.deepEqual(b.summary.duplicateOf, { invoiceId: a.target.id, invoiceNumber: '500311819', filename: 'Rechnung_0001.pdf' });
  assert.equal(drafts(E).length, 1, 'only the first one waits for review');
  const second = E.data.invoices.find(i => i.id === b.target.id);
  assert.deepEqual([second.status, second.cancelReason], ['CANCELLED', 'DUPLICATE']);
  assert.ok(E.data.auditEvents.some(e => e.type === 'DOCUMENT_ROUTED' && e.details.duplicateOf === a.target.id));
});

test('number written differently (RE-500311819) still counts as the same invoice', async () => {
  const E = env();
  await E.up('a.pdf', inv(MEL, '500311819'));
  assert.equal((await E.up('b.pdf', inv(MEL, 'RE-500311819'))).status, 'DUPLICATE');
});

test('same number but another supplier → not a duplicate', async () => {
  const E = env();
  await E.up('a.pdf', inv(MEL, '1001'));
  assert.equal((await E.up('b.pdf', inv('Metro Deutschland GmbH', '1001'))).status, 'ROUTED');
  assert.equal(drafts(E).length, 2);
});

test('invoice already approved, same one uploaded again → DUPLICATE', async () => {
  const E = env();
  const a = await E.up('a.pdf', inv(MEL, '777'));
  assert.equal((await DR.approve(a.id, 'Chef', E.deps)).status, 200);
  assert.equal((await E.up('again.pdf', inv(MEL, '777'))).status, 'DUPLICATE');
});

test('owner sure it is not a duplicate → approve only with confirmation, then the draft comes back and is approved', async () => {
  const E = env();
  await E.up('a.pdf', inv(MEL, '42'));
  const b = await E.up('b.pdf', inv(MEL, '42'));
  const first = await DR.approve(b.id, 'Chef', E.deps);
  assert.deepEqual([first.status, first.body.code], [409, 'POSSIBLE_DUPLICATE']);
  const ok = await DR.approve(b.id, 'Chef', E.deps, { confirmDuplicate: true });
  assert.equal(ok.status, 200);
  assert.equal(E.data.invoices.find(i => i.id === b.target.id).status, 'APPROVED');
});

test('ignore: unread invoice (GEMINI_UNAVAILABLE) disappears, file and document stay, audit written', async () => {
  const E = env();
  const x = await E.up('Rechnung_0002.pdf', Object.assign(new Error('x'), { code: 'GEMINI_UNAVAILABLE' }));
  assert.deepEqual([x.status, x.target.kind], ['ROUTED', 'DOCUMENT']);
  const r = DR.dismiss(x.id, 'Chef', E.deps);
  assert.equal(r.status, 200);
  assert.deepEqual([x.status, x.dismissedBy, x.statusBeforeDismiss], ['DISMISSED', 'Chef', 'ROUTED']);
  assert.ok(fs.existsSync(path.join(E.deps.docsDir, x.file)), 'uploaded file is kept');
  assert.ok(E.data.documents.some(d => d.id === x.target.id), 'document stays in the archive');
  assert.ok(E.data.auditEvents.some(e => e.type === 'DOCUMENT_DISMISSED' && e.entityId === x.id && e.details.by === 'Chef'));
  assert.equal(DR.dismiss(x.id, 'Chef', E.deps).status, 200, 'second click is harmless');
});

test('ignore a waiting invoice draft → draft cancelled (not deleted)', async () => {
  const E = env();
  const x = await E.up('a.pdf', inv(MEL, '9'));
  DR.dismiss(x.id, 'Chef', E.deps);
  const d = E.data.invoices.find(i => i.id === x.target.id);
  assert.deepEqual([d.status, d.cancelReason], ['CANCELLED', 'DISMISSED']);
  assert.equal(drafts(E).length, 0);
});

test('ignore an approved document → 409, nothing changes', async () => {
  const E = env();
  const x = await E.up('a.pdf', inv(MEL, '10'));
  await DR.approve(x.id, 'Chef', E.deps);
  const r = DR.dismiss(x.id, 'Chef', E.deps);
  assert.deepEqual([r.status, r.body.code, x.status], [409, 'ALREADY_APPROVED', 'APPROVED']);
});

test('ignore an unknown id → 404; a document still being read → 409', async () => {
  const E = env();
  assert.equal(DR.dismiss('nope', 'Chef', E.deps).status, 404);
  DR.accept([pdf('wait.pdf')], { source: 'UPLOAD', role: 'OWNER' }, E.deps);
  const q = E.data.documentInbox[E.data.documentInbox.length - 1];
  assert.deepEqual([DR.dismiss(q.id, 'Chef', E.deps).status, q.status], [409, 'QUEUED']);
});
