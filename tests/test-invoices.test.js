'use strict';
// Testrechnungen (TEST-…/UI-TEST-…, ohne Lieferant) verschwinden aus dem Archiv; echte Rechnungen bleiben.
const test = require('node:test'), assert = require('node:assert/strict');
const T = require('../test-invoices.js'), A = require('../invoice-archive.js');

test('nur Testrechnungen ohne Lieferant werden storniert, einmalig', () => {
  const d = { invoices: [
    { id: 'a', invoiceNumber: 'UI-TEST-001', status: 'APPROVED', invoiceDate: '2026-09-23', totalAmount: 10 },
    { id: 'b', invoiceNumber: 'TEST-INV-001', status: 'POSTED', invoiceDate: '2026-09-23', totalAmount: 7 },
    { id: 'c', invoiceNumber: 'TEST-500282754-CONVERSION-1790553980444', status: 'APPROVED', supplierName: '', invoiceDate: '2026-02-16', totalAmount: 7.77 },
    { id: 'r', invoiceNumber: 'TEST-9', status: 'APPROVED', supplierName: 'Loco Chicken', invoiceDate: '2026-12-02', totalAmount: 50 },
    { id: 'm', invoiceNumber: 'RE-7', status: 'APPROVED', supplierName: 'Meledi GmbH', invoiceDate: '2026-12-01', totalAmount: 107 },
  ], purchaseLines: [{ invoiceId: 'a' }, { invoiceId: 'm' }], auditEvents: [] };
  let n = 0; const ctx = { newId: p => p + (++n), at: '2026-12-02T22:00:00.000Z' };
  assert.equal(T.cleanup(d, ctx), 3); assert.equal(T.cleanup(d, ctx), 0, 'zweiter Lauf ändert nichts');
  assert.deepEqual(d.invoices.filter(i => i.status === 'CANCELLED').map(i => i.id), ['a', 'b', 'c']);
  assert.deepEqual(d.purchaseLines, [{ invoiceId: 'm' }]);
  assert.deepEqual(A.build(d).suppliers.map(s => s.name).sort(), ['Loco Chicken', 'Meledi']);
});
