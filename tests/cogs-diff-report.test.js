'use strict';
// Bericht «alte COGS-Buchungen vs. korrigierter Preis»: nur lesen, Summen nur über sichere Zeilen, Rest markiert.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto'), { execFileSync } = require('node:child_process');
const CD = require('../cogs-diff.js');

const je = (id, moveId, cents, o = {}) => ({ id, number: 'AUTO-' + id, date: '2026-11-12', status: 'POSTED', sourceRef: 'COGS:' + moveId, lines: [{ accountId: 'a5000', debitCents: cents, creditCents: 0 }, { accountId: 'a1300', debitCents: 0, creditCents: cents }], ...o });
const sale = (id, itemId, qty, o = {}) => ({ id, type: 'SALE_CONSUMPTION', inventoryItemId: itemId, quantity: -qty, unit: 'kg', createdAt: '2026-11-12T18:00:00.000Z', ...o });
const fixture = () => ({
  inventoryItems: [{ id: 'mehl', name: 'Mehl', unit: 'kg', baseUnit: 'kg' }, { id: 'oel', name: 'Öl', unit: 'l', baseUnit: 'l' }, { id: 'salz', name: 'Salz', unit: 'kg', baseUnit: 'kg' }, { id: 'neu', name: 'Neu', unit: 'kg', baseUnit: 'kg' }],
  invoices: [{ id: 'inv1', status: 'POSTED', lineItems: [{ inventoryItemId: 'mehl', inventoryQuantityPerPackage: 5, unitPrice: 10 }] }],
  purchasePriceHistory: [
    { id: 'p1', inventoryItemId: 'mehl', invoiceId: 'inv1', unitPrice: 10, createdAt: '2026-11-01T09:00:00.000Z' },       // 10 € / 5 kg = 2 €/kg
    { id: 'p2', inventoryItemId: 'oel', invoiceId: null, unitPrice: 3, createdAt: '2026-11-01T09:00:00.000Z' },           // Handeintrag, schon pro l
    { id: 'p3', inventoryItemId: 'salz', invoiceId: 'weg', unitPrice: 4, createdAt: '2026-11-01T09:00:00.000Z' },          // Rechnung fehlt, Inhalt unbekannt
    { id: 'p4', inventoryItemId: 'neu', invoiceId: 'inv1', unitPrice: 9, createdAt: '2026-12-01T09:00:00.000Z' },          // erst nach dem Verkauf
    { id: 'h1', inventoryItemId: 'mehl', unitPrice: 0.001, baseUnit: 'g', source: 'HISTORICAL_IMPORT', createdAt: '2026-11-05T12:00:00.000Z' }, // zählt nicht für COGS
  ],
  orders: [{ id: 'o-train', training: true, isTest: true }],
  stockMovements: [sale('m1', 'mehl', 3), sale('m2', 'oel', 2, { unit: 'l' }), sale('m3', 'salz', 1), sale('m4', 'neu', 1), sale('m5', 'mehl', 1, { orderId: 'o-train' }), sale('m6', 'mehl', 2)],
  journalEntries: [je('j1', 'm1', 3000), je('j2', 'm2', 600), je('j3', 'm3', 400), je('j4', 'm4', 900), je('j5', 'm5', 1000), je('j6', 'gone', 500), je('j7', 'm6', 2000, { status: 'DRAFT' }),
    { id: 'jx', sourceRef: 'INVOICE:inv1', date: '2026-11-01', lines: [{ debitCents: 5000 }] }],
  accountingPeriods: [{ from: '2026-11-01', to: '2026-11-30', status: 'CLOSED' }],
});

test('Gebindepreis-Buchung → Unterschied; richtige Buchung → 0; HISTORICAL_IMPORT bleibt draußen', () => {
  const r = CD.build(fixture()), by = id => r.rows.find(x => x.entryId === id);
  assert.deepEqual([by('j1').bookedCents, by('j1').correctCents, by('j1').diffCents, by('j1').basis], [3000, 600, -2400, 'INVOICE_LINE']); // 3 kg × 2 €
  assert.deepEqual([by('j2').correctCents, by('j2').diffCents, by('j2').flag], [600, 0, null]);
  assert.equal(r.entries, 7); // Rechnungsbuchung jx ist kein COGS
});

test('Markiert statt mitgezählt: unbekannte Gebindegröße, kein Preis, Testbestellung, Bewegung weg, nicht POSTED', () => {
  const r = CD.build(fixture()), flag = id => r.rows.find(x => x.entryId === id).flag;
  assert.deepEqual(['j3', 'j4', 'j5', 'j6', 'j7'].map(flag), ['PACKAGE_SIZE_UNKNOWN', 'NO_PRICE', 'TEST_ORDER', 'MOVEMENT_MISSING', 'NOT_POSTED']);
  assert.deepEqual(r.total, { bookedCents: 3600, correctCents: 1200, diffCents: -2400, entries: 2 });
  assert.equal(r.byMonth['2026-11'].diffCents, -2400); assert.equal(r.byItem.Mehl.diffCents, -2400);
  assert.equal(r.closedPeriodEntries, 7);
});

test('Markdown/CSV: Summen, Gründe, Spalten', () => {
  const r = CD.build(fixture()), md = CD.toMarkdown(r, { generatedAt: 'X' }), csv = CD.toCsv(r);
  assert.match(md, /-24,00 €/); assert.match(md, /حجم العبوة مو معروف: 1/); assert.match(md, /ما انعمل ولا قيد تصحيح/);
  assert.equal(csv.trim().split('\n').length, 8); assert.match(csv.split('\n')[0], /^entryId;number;date/);
});

test('Skript: liest Datei, schreibt nur in den Ausgabe-Ordner, Datendatei unverändert', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nara-cogsdiff-')), file = path.join(dir, 'nara-admin.json'), out = path.join(dir, 'out');
  fs.writeFileSync(file, JSON.stringify(fixture()));
  const h = () => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'), before = h();
  try {
    const res = JSON.parse(execFileSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'cogs-diff-report.mjs'), file, out], { encoding: 'utf8' }));
    assert.deepEqual([res.entries, res.sure, res.diffCents], [7, 2, -2400]);
    assert.equal(h(), before);
    assert.deepEqual(fs.readdirSync(out).map(f => path.extname(f)).sort(), ['.csv', '.md']);
    assert.deepEqual(fs.readdirSync(dir).sort(), ['nara-admin.json', 'out']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
