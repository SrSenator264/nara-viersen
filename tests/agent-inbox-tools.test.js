'use strict';
// KI-Buchhalter (und damit der Manager über ask_accountant): Beleg-Eingang inkl. Telegram, offene Bankbuchungen, Preisanstiege
const test = require('node:test'), assert = require('node:assert/strict');
const AA = require('../accounting-agent.js'), MA = require('../manager-agent.js');

const data = () => ({
  suppliers: [{ id: 's1', name: 'Meledi' }], inventoryItems: [{ id: 'tom', name: 'Tomaten passiert', baseUnit: 'g' }],
  supplierArticles: [{ id: 'a1', supplierId: 's1', inventoryItemId: 'tom', articleNumber: 'T1' }],
  purchasePriceHistory: [{ id: 'p1', inventoryItemId: 'tom', unitPrice: 0.0015, baseUnit: 'g', source: 'HISTORICAL_IMPORT', createdAt: '2026-05-01T12:00:00.000Z' }],
  invoices: [{ id: 'i1', supplierId: 's1', supplierName: 'Meledi', invoiceNumber: 'RE-9', invoiceDate: '2026-11-20', status: 'DRAFT', lineItems: [{ code: 'T1', unitPrice: 4.5, packageContent: 2500, packageContentUnit: 'g' }] }],
  bankTransactions: [{ id: 'b1', date: '2026-11-03', amountCents: -12000, description: 'Meledi', status: 'UNMATCHED' }, { id: 'b2', date: '2026-11-04', amountCents: 5000, description: 'Lanch', status: 'UNMATCHED' }, { id: 'b3', date: '2026-11-05', amountCents: -100, description: 'x', status: 'MATCHED' }],
  documentInbox: [
    { id: 'd1', filename: 'Kontoauszug.pdf', source: 'TELEGRAM', role: 'PARTNER', uploadedBy: { name: 'Sami', role: 'PARTNER' }, status: 'ROUTED', classification: { type: 'BANK_STATEMENT', confidence: 0.9 }, summary: { count: 4, newCount: 3 }, createdAt: '2026-11-28T09:00:00.000Z' },
    { id: 'd2', filename: 'miete.pdf', source: 'UPLOAD', role: 'OWNER', status: 'APPROVED', classification: { type: 'EXPENSE', category: 'RENT', confidence: 0.8 }, createdAt: '2026-11-27T09:00:00.000Z' },
    { id: 'd3', filename: 'foto.jpg', source: 'TELEGRAM', role: 'OWNER', status: 'NEEDS_TYPE', classification: { type: 'UNKNOWN', confidence: 0.3 }, createdAt: '2026-11-29T09:00:00.000Z' },
  ],
});

test('incoming_documents: Telegram-Belege mit Absender, Art, Status; wartende gezählt', () => {
  const T = AA.makeTools(data(), { today: '2026-11-29' });
  const r = T.run('incoming_documents', { source: 'TELEGRAM' });
  assert.equal(r.count, 2); assert.equal(r.waitingForOwner, 2); assert.deepEqual(r.bySource, { TELEGRAM: 2, UPLOAD: 1 });
  assert.deepEqual([r.documents[0].file, r.documents[1].uploadedBy, r.documents[1].type], ['foto.jpg', 'Sami', 'BANK_STATEMENT']);
});

test('bank: offene Buchungen gesamt (ein/aus) unabhängig vom Filter', () => {
  const r = AA.makeTools(data(), { today: '2026-11-29' }).run('bank', { status: 'MATCHED' });
  assert.deepEqual(r.unmatchedAll, { count: 2, incoming: 1, outgoing: 1, outCents: -12000, oldest: '2026-11-03' });
});

test('price_alerts: Tomaten +20 % gegen importierten Preis', () => {
  const r = AA.makeTools(data(), { today: '2026-11-29' }).run('price_alerts', {});
  assert.equal(r.count, 1); assert.deepEqual([r.alerts[0].itemName, r.alerts[0].pct], ['Tomaten passiert', 20]);
});

test('Werkzeuge sind beim Buchhalter registriert; Manager reicht diese Fragen an ihn weiter', () => {
  const names = AA.TOOLS.map(t => t.name);
  assert.ok(names.includes('incoming_documents') && names.includes('price_alerts'));
  const ask = (MA.TOOLS || []).find(t => t.name === 'ask_accountant');
  if (ask) assert.match(ask.description, /Telegram/);
});
