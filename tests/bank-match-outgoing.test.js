'use strict';
// Ausgehende Bankbuchungen: Rechnung (auch Entwurf/Ausgabe), Skonto, Alias (MELKAA = Meledi), mehrere Rechnungen in einer Überweisung,
// Plattform-Abbuchung; alles nur Vorschlag — bestätigt wird per Klick.
const test = require('node:test'), assert = require('node:assert/strict');
const BM = require('../bank-match.js'), BC = require('../bank-category.js');
const tx = (id, amountCents, description, o = {}) => ({ id, date: '2026-11-20', amountCents, description, reference: '', status: 'UNMATCHED', ...o });
const run = data => new Map(BM.suggest({ suppliers: [], invoices: [], platformStatements: [], ...data }).map(x => [x.transactionId, x.candidates]));

test('Alias im Kontoauszug: MELKAA GmbH = Lieferant Meledi', () => {
  const s = run({ suppliers: [{ id: 's1', name: 'Meledi' }], invoices: [{ id: 'i1', supplierId: 's1', invoiceNumber: 'R-9', invoiceDate: '2026-11-15', totalAmount: 230.4, status: 'APPROVED' }, { id: 'i2', supplierName: 'Andere GmbH', invoiceDate: '2026-11-15', totalAmount: 230.4, status: 'APPROVED' }],
    bankTransactions: [tx('b1', -23040, 'SEPA Lastschrift MELKAA GmbH')] });
  assert.equal(s.get('b1')[0].entityId, 'i1'); assert.ok(s.get('b1')[0].score > s.get('b1')[1].score);
});

test('Skonto 2 %: Lieferant im Text → Vorschlag mit Hinweis; ohne Namen kein Skonto-Vorschlag', () => {
  const inv = { id: 'i1', supplierName: 'Jacob Brot GmbH', invoiceNumber: 'B-77', invoiceDate: '2026-11-12', totalAmount: 500, status: 'APPROVED' };
  const s = run({ invoices: [inv], bankTransactions: [tx('b1', -49000, 'Jacob Brot B-77'), tx('b2', -49000, 'Überweisung')] });
  const c = s.get('b1')[0];
  assert.deepEqual([c.entityId, c.note], ['i1', 'SKONTO']); assert.match(c.label, /Skonto 2 %/);
  assert.ok(!s.has('b2'));
});

test('Ausgabe-Entwurf aus dem Beleg-Eingang wird vorgeschlagen, aber schwächer als freigegebene Rechnung', () => {
  const s = run({ invoices: [{ id: 'e1', supplierName: 'Telekom Deutschland GmbH', invoiceDate: '2026-11-05', totalAmount: 49.99, status: 'DRAFT', category: 'TELECOM' }, { id: 'e2', supplierName: 'Telekom Deutschland GmbH', invoiceDate: '2026-11-05', totalAmount: 49.99, status: 'APPROVED', category: 'TELECOM' }],
    bankTransactions: [tx('b1', -4999, 'Telekom Deutschland GmbH')] });
  const [a, b] = s.get('b1');
  assert.equal(a.entityId, 'e2'); assert.match(b.label, /Entwurf/);
});

test('eine Überweisung = zwei Rechnungen desselben Lieferanten', () => {
  const s = run({ invoices: [
    { id: 'i1', supplierName: 'Meledi GmbH', invoiceNumber: 'R-1', invoiceDate: '2026-11-03', totalAmount: 120.5, status: 'APPROVED' },
    { id: 'i2', supplierName: 'Meledi GmbH', invoiceNumber: 'R-2', invoiceDate: '2026-11-10', totalAmount: 79.5, status: 'APPROVED' },
    { id: 'i3', supplierName: 'Meledi GmbH', invoiceNumber: 'R-3', invoiceDate: '2026-11-11', totalAmount: 33, status: 'APPROVED' },
  ], bankTransactions: [tx('b1', -20000, 'Meledi Sammelzahlung R-1 R-2')] });
  const c = s.get('b1')[0];
  assert.deepEqual([c.entityType, c.entityId], ['INVOICES', 'i1+i2']); assert.equal(c.confidence, 'high');
});

test('gruppiert abgeglichene Rechnungen gelten als benutzt', () => {
  const s = run({ invoices: [{ id: 'i1', supplierName: 'Meledi GmbH', invoiceDate: '2026-11-03', totalAmount: 120.5 }],
    bankTransactions: [tx('b0', -1, 'x', { status: 'MATCHED', matchedEntityType: 'INVOICES', matchedEntityId: 'i1+i9' }), tx('b1', -12050, 'Meledi')] });
  assert.ok(!s.has('b1'));
});

test('Plattform zieht Gebühren ein: gespeicherte Abrechnung mit negativer Auszahlung → sicher; sonst Gebühren-Vorschlag', () => {
  const s = run({ platformStatements: [{ id: 'p1', platform: 'LANCH', periodFrom: '2026-11-01', periodTo: '2026-11-15', payoutCents: -8450, commissionGrossCents: 9000 }],
    bankTransactions: [tx('b1', -8450, 'LANCH GmbH Lastschrift'), tx('b2', -1999, 'Wolt Enterprises Gebühr')] });
  assert.deepEqual([s.get('b1')[0].entityType, s.get('b1')[0].confidence], ['PLATFORM_STATEMENT', 'high']);
  assert.equal(s.get('b2')[0].entityType, 'PLATFORM_FEES');
  assert.equal(BC.suggest({ ...tx('b1', -8450, 'LANCH'), status: 'MATCHED', matchedEntityType: 'PLATFORM_STATEMENT' }).category, 'PLATFORM_FEES');
  assert.equal(BC.suggest({ ...tx('b3', 8450, 'LANCH'), status: 'MATCHED', matchedEntityType: 'PLATFORM_STATEMENT' }).category, 'PLATFORM_PAYOUT');
});
