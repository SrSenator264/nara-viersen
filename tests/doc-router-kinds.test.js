'use strict';
// Beleg-Router: Lieferschein ≠ Rechnung, Sammelrechnung enthält Lieferscheine, Doppelte nur mit Bestätigung freigeben.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const DR = require('../doc-router.js');

const POOL = 'THE POOL CHEFS COMPANION GmbH & Co. KG';
const line = (d, total) => ({ supplierArticleCode: '60195804', originalDescription: d, suggestedInventoryName: d, quantity: 1, packageUnit: 'KT', packageContent: 10000, packageContentUnit: 'g', unitPrice: total, lineTotal: total, vatRate: 7 });
const note = (no, gross, o = {}) => ({ supplierName: POOL, invoiceNumber: no, invoiceDate: '2026-09-02', deliveryDate: '2026-09-02', netAmount: Math.round(gross / 1.07 * 100) / 100, vatAmount: Math.round((gross - gross / 1.07) * 100) / 100, grossAmount: gross, currency: 'EUR', documentKind: 'DELIVERY_NOTE', relatedDocumentNumbers: [], lines: [line('Chick.Cri.Strip', 83.72)], ...o });
const coll = (no, rel, gross) => ({ ...note(no, gross), invoiceDate: '2026-09-15', documentKind: 'COLLECTIVE_INVOICE', relatedDocumentNumbers: rel, lines: [line('Chick.Cri.Strip', 83.72), line('Loco Wing', 59.99)] });
const pdf = name => ({ filename: name, data: Buffer.from('%PDF-1.4 ' + name).toString('base64') });

function env() {
  const docs = fs.mkdtempSync(path.join(os.tmpdir(), 'nara-drk-'));
  let n = 0; const queue = env.queue = [];
  const data = { suppliers: [{ id: 'pool', name: 'The Pool' }], invoices: [], documents: [], bankTransactions: [], platformInbox: [], stockMovements: [], auditEvents: [] };
  const deps = {
    readData: () => data, updateData: fn => fn(data), newId: p => p + '-' + (++n), docsDir: docs, now: () => '2026-11-30T10:00:00.000Z',
    classifyAI: async () => ({ docType: 'PURCHASE_INVOICE', confidence: 0.9 }),
    extractInvoice: async () => queue.shift(),
  };
  const up = async (name, ex) => { queue.push(ex); DR.accept([pdf(name)], { source: 'UPLOAD', role: 'OWNER' }, deps); await DR.kick(deps); return data.documentInbox[data.documentInbox.length - 1]; };
  return { data, deps, up };
}
const live = E => E.data.invoices.filter(i => i.status !== 'CANCELLED');

test('Lieferschein → nur abgelegt (FILED), kein Entwurf, keine Ausgabe; Freigabe nicht möglich', async () => {
  const E = env();
  const x = await E.up('509680018.pdf', note('509680018', 860.33));
  assert.deepEqual([x.status, x.target.kind, x.classification.documentKind], ['FILED', 'REFERENCE', 'DELIVERY_NOTE']);
  assert.equal(E.data.invoices.length, 0);
  const doc = E.data.documents.find(d => d.id === x.target.id);
  assert.deepEqual([doc.type, doc.accountingType, doc.documentNumber, doc.supplierId, doc.totalAmount, doc.lineItems.length], ['DELIVERY_NOTE', 'NONE', '509680018', 'pool', 860.33, 1]);
  assert.equal((await DR.approve(x.id, 'Chef', E.deps)).body.code, 'NOT_READY');
  assert.match(DR.ownerRoutedText(x), /ورقة توصيل/);
  assert.equal(DR.view(x).status, 'FILED');
});

test('Bestellnachweis → ebenfalls nur abgelegt', async () => {
  const E = env();
  const x = await E.up('bestellnachweis.pdf', note('', 0, { documentKind: 'ORDER_CONFIRMATION', grossAmount: null }));
  assert.deepEqual([x.status, x.summary.documentKind, E.data.invoices.length], ['FILED', 'ORDER_CONFIRMATION', 0]);
});

test('Sammelrechnung nach Lieferscheinen: ein Entwurf, Lieferscheine verknüpft, keine Doppel-Warnung', async () => {
  const E = env();
  const a = await E.up('ls1.pdf', note('509680018', 860.33));
  await E.up('ls2.pdf', note('509703360', 942.23, { invoiceDate: '2026-09-11' }));
  const s = await E.up('S509713968.pdf', coll('509713968', ['509680018', '509703360'], 1802.56));
  assert.deepEqual([s.status, s.target.kind, s.summary.documentKind, s.summary.includedDeliveryNotes, s.summary.linkedDeliveryNotes, s.summary.duplicates], ['ROUTED', 'INVOICE', 'COLLECTIVE_INVOICE', 2, 2, null]);
  assert.equal(live(E).length, 1);
  const inv = live(E)[0];
  assert.deepEqual([inv.totalAmount, inv.documentKind, inv.includedDeliveryNotes], [1802.56, 'COLLECTIVE_INVOICE', ['509680018', '509703360']]);
  assert.ok(E.data.documents.filter(d => d.type === 'DELIVERY_NOTE').every(d => d.linkedInvoiceId === inv.id));
  assert.equal(a.status, 'FILED');
  assert.equal((await DR.approve(s.id, 'Chef', E.deps)).status, 200);
});

test('Lieferschein nach der Sammelrechnung: wird abgelegt und als «gehört zu …» verknüpft', async () => {
  const E = env();
  await E.up('S509788578.pdf', coll('509788578', ['509765160'], 1201.64));
  const x = await E.up('509765160.pdf', note('509765160', 1201.64));
  assert.deepEqual([x.status, x.summary.linkedInvoiceNumber, live(E).length], ['FILED', '509788578', 1]);
  assert.match(DR.ownerRoutedText(x), /509788578/);
});

test('Inhaber wählt bei einem Lieferschein selbst «Einkauf» → Entwurf (Lieferant ohne Rechnung); Sammelrechnung danach → Doppel-Warnung', async () => {
  const E = env();
  const x = await E.up('ls.pdf', note('509652470', 720.07));
  assert.equal(DR.retype(x.id, { type: 'PURCHASE_INVOICE' }, 'Chef', E.deps).status, 200);
  env.queue.push(note('509652470', 720.07));
  await DR.kick(E.deps);
  assert.deepEqual([x.status, x.target.kind, live(E).length], ['ROUTED', 'INVOICE', 1]);
  assert.equal(E.data.documents.find(d => d.type === 'DELIVERY_NOTE').superseded, true);
  const s = await E.up('S509677615.pdf', coll('509677615', ['509652470'], 720.07));
  assert.deepEqual(s.summary.duplicates.map(d => [d.invoiceNumber, d.reason]), [['509652470', 'CONTAINS_DELIVERY_NOTE']]);
  assert.match(DR.ownerRoutedText(s), /مكررة/);
});

test('Freigabe einer möglichen Doppelten: 409 POSSIBLE_DUPLICATE, bleibt DRAFT; mit Bestätigung → APPROVED + Audit', async () => {
  const E = env();
  const first = await E.up('a.pdf', { ...note('RE-77', 107), documentKind: 'INVOICE' });
  assert.equal((await DR.approve(first.id, 'Chef', E.deps)).status, 200);
  const second = await E.up('a-scan.pdf', { ...note('RE 77', 107), documentKind: 'INVOICE' }); // andere Datei, gleiche Nummer
  assert.deepEqual(second.summary.duplicates.map(d => [d.reason, d.status]), [['SAME_NUMBER', 'APPROVED']]);
  const blocked = await DR.approve(second.id, 'Chef', E.deps);
  assert.deepEqual([blocked.status, blocked.body.code, blocked.body.duplicates.length], [409, 'POSSIBLE_DUPLICATE', 1]);
  // since 2026-12-01: an exact duplicate waits as DUPLICATE (draft parked as CANCELLED/DUPLICATE, not counted), approval still possible with confirmation
  assert.equal(second.status, 'DUPLICATE');
  assert.deepEqual(['status', 'cancelReason'].map(k => E.data.invoices.find(i => i.id === second.target.id)[k]), ['CANCELLED', 'DUPLICATE']);
  const ok = await DR.approve(second.id, 'Chef', E.deps, { confirmDuplicate: true });
  assert.equal(ok.status, 200);
  assert.ok(E.data.auditEvents.some(e => e.type === 'DOCUMENT_ROUTE_APPROVED' && e.entityId === second.id && e.details.duplicateConfirmed));
});

test('findDuplicates: stornierte zählen nicht, anderer Lieferant nicht, leere Nummer nie', () => {
  const inv = { id: 'n', supplierId: 'pool', invoiceNumber: '123' };
  assert.equal(DR.findDuplicates([{ id: 'o', supplierId: 'pool', invoiceNumber: '123', status: 'CANCELLED' }], inv).length, 0);
  assert.equal(DR.findDuplicates([{ id: 'o', supplierId: 'other', invoiceNumber: '123', status: 'DRAFT' }], inv).length, 0);
  assert.equal(DR.findDuplicates([{ id: 'o', supplierId: 'pool', invoiceNumber: '', status: 'DRAFT' }], { ...inv, invoiceNumber: '' }).length, 0);
  assert.equal(DR.findDuplicates([{ id: 'o', supplierName: 'The Pool Chefs Companion GmbH', invoiceNumber: '123', status: 'DRAFT' }], { id: 'n', supplierName: 'THE POOL CHEFS COMPANION GmbH & Co. KG', invoiceNumber: '123' }).length, 1);
  assert.equal(DR.findDuplicates([{ id: 'o', supplierId: 'pool', invoiceNumber: 'X', includedDeliveryNotes: ['123'], status: 'APPROVED' }], inv)[0].reason, 'IN_COLLECTIVE_INVOICE');
});

test('ohne documentKind (alter Leser / Gemini) → wie bisher normale Rechnung', async () => {
  const E = env();
  const ex = note('RE-1', 107); delete ex.documentKind; delete ex.relatedDocumentNumbers;
  const x = await E.up('alt.pdf', ex);
  assert.deepEqual([x.status, x.target.kind, live(E)[0].documentKind], ['ROUTED', 'INVOICE', 'INVOICE']);
});
