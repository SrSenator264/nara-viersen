'use strict';
// Standard: Freigabe hält Name + Menge der Positionen fest (Gebinde/Liter/Stück), Lager bleibt unberührt.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const DR = require('../doc-router.js'), PL = require('../purchase-lines.js'), IA = require('../invoice-archive.js');

const ex = lines => ({ supplierName: 'MELKAA GmbH (ehem. Meledi Kaarst GmbH)', invoiceNumber: 'R1', invoiceDate: '2026-11-02', netAmount: 10, vatAmount: 0.7, grossAmount: 10.7, currency: 'EUR', documentKind: 'INVOICE', lines });
test('unitOf: Gebinde + Inhalt, Liter/Stück normalisiert', () => {
  assert.deepEqual(PL.unitOf({ packageUnit: 'Karton', packageContent: 5, packageContentUnit: 'kg' }), { unit: 'Karton', content: '5 kg' });
  assert.deepEqual(PL.unitOf({ packageUnit: '', packageContent: '', packageContentUnit: 'l' }), { unit: 'L', content: '' });
  assert.deepEqual(PL.unitOf({ packageUnit: 'Tray', packageContent: 24, packageContentUnit: 'Stk' }), { unit: 'Tray', content: '24 Stück' });
});
test('Freigabe: Positionen gespeichert, Lager unverändert, Archiv zeigt sie', async () => {
  const docs = fs.mkdtempSync(path.join(os.tmpdir(), 'nara-pl-')); let n = 0, q = [];
  const data = { suppliers: [{ id: 's', name: 'Meledi' }], invoices: [], documents: [], auditEvents: [], stockMovements: [], inventoryItems: [{ id: 'i', name: 'Cola', unit: 'piece', baseUnit: 'piece', currentStock: 5 }] };
  const deps = { readData: () => data, updateData: fn => fn(data), newId: p => p + '-' + (++n), docsDir: docs, now: () => '2026-12-01T10:00:00.000Z', classifyAI: async () => ({ docType: 'PURCHASE_INVOICE', confidence: 0.9 }), extractInvoice: async () => q.shift() };
  q.push(ex([{ supplierArticleCode: 'C1', originalDescription: 'Cola 0,33', suggestedInventoryName: 'Cola', quantity: 2, packageUnit: 'Tray', packageContent: 24, packageContentUnit: 'piece', unitPrice: 5, lineTotal: 10, vatRate: 7 }]));
  DR.accept([{ filename: 'a.pdf', data: Buffer.from('%PDF-1.4 x').toString('base64') }], { source: 'UPLOAD', role: 'OWNER' }, deps); await DR.kick(deps);
  const rec = data.documentInbox[0], r = await DR.approve(rec.id, 'Chef', deps);
  assert.equal(r.status, 200); assert.deepEqual(r.body.purchase, { recorded: true, positions: 1 }); assert.equal(r.body.stock, undefined);
  assert.equal(data.stockMovements.length, 0); assert.equal(data.inventoryItems[0].currentStock, 5);
  assert.equal(data.invoices[0].status, 'APPROVED');
  assert.deepEqual(data.purchaseLines.map(x => [x.name, x.quantity, x.unit, x.content]), [['Cola', 2, 'Tray', '24 Stück']]);
  assert.deepEqual(IA.build(data).suppliers[0].invoices[0].lines, [{ name: 'Cola', quantity: 2, unit: 'Tray', content: '24 Stück' }]);
});
