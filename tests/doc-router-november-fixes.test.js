'use strict';
// Fehler aus dem Abgleich November 2026 (Programm vs. 88 echte Belege) — jeder Fall hier nachgestellt, ohne echte KI.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const DR = require('../doc-router.js'), EU = require('../euer-draft.js'), ZIP = require('../zip-read.js'), PS = require('../platform-statement.js');

let seq = 0;
const pdf = (name, body = '') => ({ filename: name, data: Buffer.from('%PDF-1.4 ' + body + name + ' ' + (++seq)).toString('base64') });
const bon = (supplierName, grossAmount, o = {}) => ({ supplierName, invoiceNumber: null, invoiceDate: '2026-11-02', netAmount: null, vatAmount: null, grossAmount, currency: 'EUR', documentKind: 'INVOICE', receiptKind: 'GOODS', lines: [], ...o });
const inv = (supplierName, grossAmount, o = {}) => ({ supplierName, invoiceNumber: 'R-' + (++seq), invoiceDate: '2026-11-05', deliveryDate: null, netAmount: null, vatAmount: null, grossAmount, currency: 'EUR', documentKind: 'INVOICE', lines: [], ...o });
const line = (lineTotal, vatRate) => ({ originalDescription: 'x', quantity: 1, unitPrice: lineTotal, lineTotal, vatRate });

function env({ cls = { docType: 'PURCHASE_INVOICE', confidence: 0.9 }, receipts = null, extract = [], envVars = {} } = {}) {
  const docs = fs.mkdtempSync(path.join(os.tmpdir(), 'nara-nov-'));
  let n = 0; const calls = { classify: 0, receipts: 0, extract: 0 };
  const data = { suppliers: [], invoices: [], documents: [], bankTransactions: [], platformInbox: [], auditEvents: [] };
  const deps = { readData: () => data, updateData: fn => fn(data), newId: p => p + '-' + (++n), docsDir: docs, now: () => '2026-11-26T10:00:00.000Z', retryDelays: [], timeoutRetryDelays: [], env: envVars,
    classifyAI: async () => { calls.classify++; return cls; },
    extractReceipts: async () => { calls.receipts++; return typeof receipts === 'function' ? receipts() : receipts; },
    extractInvoice: async () => { calls.extract++; const next = extract.shift(); if (next instanceof Error) throw next; return next; } };
  const up = async (file, meta = { source: 'UPLOAD', role: 'OWNER' }) => { const r = DR.accept([file], meta, deps); await DR.kick(deps); return data.documentInbox.find(x => x.id === r.body.items[0].id); };
  return { data, deps, calls, up };
}

// ---------- 1) Seiten mit mehreren Bons, die die Einstufung NICHT gemeldet hat ----------
test('Einstufung sagt «1 Beleg», Bon-Leser findet 2 → trotzdem geteilt (21 fehlende Bons im November)', async () => {
  const E = env({ cls: { docType: 'PURCHASE_INVOICE', confidence: 0.9, supplierName: 'Kaufland' }, receipts: [bon('Kaufland', 23.4), bon('Erciyes Markt', 41.2)] });
  const p = await E.up(pdf('Rechnung_20261102_0004.pdf'));
  assert.equal(p.status, 'SPLIT'); assert.equal(p.splitCheck, 'RECEIPTS_FOUND 2');
  assert.deepEqual(E.data.invoices.map(i => [i.supplierName, i.totalAmount]), [['Kaufland', 23.4], ['Erciyes Markt', 41.2]]);
  assert.equal(E.calls.extract, 0);
});

test('Bon-Prüfung nur bei einer Seite, nicht für Sammler-Belege, abschaltbar (NARA_RECEIPT_CHECK=off)', async () => {
  const two = [bon('A', 1), bon('B', 2)];
  const off = env({ receipts: two, extract: [inv('Meledi', 100)], envVars: { NARA_RECEIPT_CHECK: 'off' } });
  await off.up(pdf('a.pdf')); assert.equal(off.calls.receipts, 0);
  const multi = env({ receipts: two, extract: [inv('Meledi', 100)] }); // 2 Seiten (z. B. Meledi «Seite 1 von 2») → nie als Bons teilen
  await multi.up(pdf('meledi.pdf', '/Type /Page /Type /Page ')); assert.equal(multi.calls.receipts, 0); assert.equal(multi.data.invoices.length, 1);
  const coll = env({ receipts: two, extract: [inv('LANCH GmbH', 100)] });
  await coll.up(pdf('LANCH_Rechnung.pdf'), { source: 'COLLECTOR', platform: 'LANCH', forceType: 'PURCHASE_INVOICE' }); assert.equal(coll.calls.receipts, 0);
  const fail = env({ receipts: () => { throw Object.assign(new Error('t'), { code: 'GEMINI_TIMEOUT' }); }, extract: [inv('Meledi', 100)] });
  const r = await fail.up(pdf('b.pdf')); // Zusatzprüfung im Zeitlimit → normaler Leser liest trotzdem
  assert.deepEqual([r.status, r.error, r.summary.totalAmount], ['ROUTED', null, 100]);
});

// ---------- 2) «Gegeben» statt Summe ----------
test('Erciyes: «Gegeben 185,00» als Summe gelesen → Summe der Positionen 184,34', () => {
  const a = DR.checkAmounts(bon('Erciyes Markt', 185, { tenderedAmount: 185, lines: [line(100.34, 7), line(84, 7)] }));
  assert.deepEqual([a.grossAmount, a.fixes], [184.34, ['TOTAL_NOT_TENDERED']]);
  const b = DR.checkAmounts(bon('Erciyes Markt', 185, { netAmount: 172.27, vatAmount: 12.07, lines: [line(100.34, 7), line(84, 7)] }));
  assert.deepEqual([b.grossAmount, b.fixes], [184.34, ['TOTAL_FROM_VAT_BLOCK']]);
  const ok = DR.checkAmounts(bon('Kaufland', 23.4, { tenderedAmount: 50, lines: [line(23.4, 7)] }));
  assert.deepEqual([ok.grossAmount, ok.fixes], [23.4, []]);
});

// ---------- 3) Handelshof-Lieferscheine: MwSt aus den Netto-Positionen ----------
test('Handelshof: MwSt falsch gelesen, Positionen netto × Satz ergeben genau Brutto → korrigiert', () => {
  // 100 € zu 7 % + 50 € zu 19 % = 150 netto + 16,50 MwSt = 166,50
  const a = DR.checkAmounts(inv('Handelshof Köln', 166.5, { netAmount: 159.86, vatAmount: 6.64, lines: [line(60, 7), line(40, 7), line(50, 19)] }));
  assert.deepEqual([a.netAmount, a.vatAmount, a.grossAmount, a.fixes], [150, 16.5, 166.5, ['VAT_FROM_LINES']]);
  const same = DR.checkAmounts(inv('Handelshof Köln', 166.5, { netAmount: 150, vatAmount: 16.5, lines: [line(100, 7), line(50, 19)] }));
  assert.deepEqual(same.fixes, []);
  // Brutto-Positionen (Bon-artig): nichts «korrigieren»
  const gross = DR.checkAmounts(inv('Metro', 107, { netAmount: 100, vatAmount: 7, lines: [line(107, 7)] }));
  assert.deepEqual([gross.vatAmount, gross.fixes, gross.warning], [7, [], null]);
});

test('Handelshof: Netto passt zu den Positionen, MwSt nicht, Brutto auch nicht → Warnung im Eingang, keine Auto-Buchung', async () => {
  const E = env({ receipts: null, extract: [inv('Handelshof Köln', 160, { netAmount: 150, vatAmount: 10, lines: [line(100, 7), line(50, 19)] })] });
  const r = await E.up(pdf('LS0580752.pdf'));
  assert.match(r.error, /MwSt prüfen: Positionen ergeben 16\.50 €, gelesen 10\.00 €/);
  assert.equal(E.data.invoices[0].amountWarning, r.error);
});

test('Entwurf übernimmt die korrigierte MwSt und merkt sich die gelesenen Werte', async () => {
  const E = env({ extract: [inv('Handelshof Köln', 166.5, { netAmount: 159.86, vatAmount: 6.64, lines: [line(100, 7), line(50, 19)] })] });
  const r = await E.up(pdf('LS0579913.pdf'));
  const i = E.data.invoices[0];
  assert.deepEqual([i.netAmount, i.vatAmount, i.totalAmount, i.amountFixes.codes, i.amountFixes.read.vat, r.error], [150, 16.5, 166.5, ['VAT_FROM_LINES'], 6.64, null]);
  assert.equal((await DR.approve(r.id, 'Chef', E.deps)).status, 200);
});

// ---------- 4) Ausländische Bons (Venlo) ----------
test('NL-Bon: BTW ist keine deutsche Vorsteuer → MwSt 0, BTW getrennt; Metzgerei neben Tankstelle ≠ Fahrzeug', async () => {
  const a = DR.checkAmounts(bon('Kafkas Slagerij', 100, { supplierCountry: 'nl', netAmount: 91.74, vatAmount: 8.26 }));
  assert.deepEqual([a.vatAmount, a.netAmount, a.foreignVatAmount, a.supplierCountry, a.fixes], [0, 100, 8.26, 'NL', ['FOREIGN_VAT']]);
  assert.equal(DR.checkAmounts(bon('Kaufland', 10, { supplierCountry: 'DE', vatAmount: 0.65 })).vatAmount, 0.65);
  const pageCls = { type: 'EXPENSE', category: 'VEHICLE', confidence: 0.9 };
  assert.deepEqual(DR.receiptCls(pageCls, bon('Kafkas', 30, { receiptKind: 'OTHER' })).category, 'OTHER');
  assert.equal(DR.receiptCls(pageCls, bon('Kafkas', 30)).type, 'PURCHASE_INVOICE');
  assert.equal(DR.receiptCls(pageCls, bon('Shell', 40, { receiptKind: 'FUEL' })).category, 'VEHICLE');
  const E = env({ cls: { docType: 'EXPENSE', expenseCategory: 'VEHICLE', confidence: 0.9, receiptCount: 2 },
    receipts: [bon('Kafkas Slagerij', 100, { supplierCountry: 'NL', netAmount: 91.74, vatAmount: 8.26 }), bon('Tango', 50, { receiptKind: 'FUEL', supplierCountry: 'NL', vatAmount: 8.68 })] });
  await E.up(pdf('venlo.pdf'));
  assert.deepEqual(E.data.invoices.map(i => [i.supplierName, i.vatAmount, i.foreignVatAmount, i.category || null]), [['Kafkas Slagerij', 0, 8.26, null], ['Tango', 0, 8.68, 'VEHICLE']]);
});

// ---------- 5) Jahr verlesen ----------
test('Meledi 25.11.2025 (eingegangen Nov 2026) → kein Datum, Freigabe verlangt eins; echte Daten bleiben', () => {
  assert.equal(DR.plausibleDay('2025-11-25', '2026-11-26T10:00:00Z'), '');
  assert.equal(DR.plausibleDay('2026-11-25', '2026-11-26T10:00:00Z'), '2026-11-25');
  assert.equal(DR.plausibleDay('2026-03-10', '2026-11-26T10:00:00Z'), '2026-03-10', 'alter Beleg aus diesem Jahr bleibt');
  assert.equal(DR.plausibleDay('2026-12-28', '2027-01-05T10:00:00Z'), '2026-12-28', 'Jahreswechsel');
  assert.equal(DR.plausibleDay('2025-12-01', '2026-11-26T10:00:00Z'), '', 'Jahr verlesen (ein Jahr minus 5 Tage)');
});

// ---------- 6) Kartenzahlungsbeleg ----------
test('Kundenbeleg (EC-Karte) neben dem Handelshof-Bon → nur abgelegt, keine zweite Ausgabe', async () => {
  const E = env({ receipts: [bon('Handelshof', 76.91, { lines: [line(76.91, 7)] }), bon('Handelshof', 76.91, { documentKind: 'PAYMENT_SLIP' })] });
  await E.up(pdf('Rechnung_20261110_0001.pdf'));
  assert.equal(E.data.invoices.length, 1);
  const slip = E.data.documentInbox.find(x => x.receiptIndex === 2);
  assert.deepEqual([slip.status, slip.target.kind, slip.summary.documentKind], ['FILED', 'REFERENCE', 'PAYMENT_SLIP']);
  assert.match(DR.ownerRoutedText(slip), /إيصال دفع بالكرت/);
});

test('Kartenbeleg nicht erkannt: gleicher Laden + Tag + Betrag, einer ohne Artikel → mögliche Doppelte (Bestätigung nötig)', async () => {
  const E = env({ extract: [inv('Handelshof Köln', 76.91, { invoiceNumber: '0418782', lines: [line(71.88, 7)] }), inv('Handelshof Köln', 76.91, { invoiceNumber: '4711' })] });
  E.data.suppliers = [];
  await E.up(pdf('hh-bon.pdf')); const slip = await E.up(pdf('hh-karte.pdf'));
  assert.deepEqual(slip.summary.duplicates.map(d => d.reason), ['SAME_AMOUNT_DAY']);
  assert.equal((await DR.approve(slip.id, 'Chef', E.deps)).body.code, 'POSSIBLE_DUPLICATE');
  // zwei echte Bons mit Artikeln, gleicher Betrag → kein Hinweis
  assert.deepEqual(DR.findDuplicates([{ id: 'a', supplierName: 'Aldi', invoiceDate: '2026-11-02', totalAmount: 5, lineItems: [{}] }], { id: 'b', supplierName: 'Aldi', invoiceDate: '2026-11-02', totalAmount: 5, lineItems: [{}] }), []);
  // ohne Lieferantennamen nie (sonst passt «alles zu allem»)
  assert.deepEqual(DR.findDuplicates([{ id: 'a', supplierName: '', invoiceDate: '2026-11-02', totalAmount: 5 }], { id: 'b', supplierName: 'Aldi', invoiceDate: '2026-11-02', totalAmount: 5 }), []);
});

// ---------- 7) Gutschrift an uns (RevierFett Altfett) ----------
test('Gutschrift: Beträge positiv im Entwurf, in der GuV Einnahme statt Ausgabe (USt der Gutschrift = Umsatzsteuer)', async () => {
  const E = env({ extract: [inv('RevierFett GmbH', -35.7, { documentKind: 'CREDIT_NOTE', netAmount: -30, vatAmount: -5.7, invoiceDate: '2026-11-12' })] });
  const r = await E.up(pdf('revierfett.pdf'));
  const i = E.data.invoices[0];
  assert.deepEqual([i.documentKind, i.totalAmount, i.netAmount, i.vatAmount], ['CREDIT_NOTE', 35.7, 30, 5.7]);
  assert.equal((await DR.approve(r.id, 'Chef', E.deps)).status, 200);
  const data = { settings: { accounting: { vatRegime: 'REGEL' } }, orders: [], payments: [], suppliers: [], fiscalTransactions: [], receipts: [], platformStatements: [], payrollPayments: [], fixedAssets: [],
    invoices: [i, { supplierName: 'Meledi', invoiceDate: '2026-11-03', totalAmount: 107, vatAmount: 7, status: 'APPROVED', lineItems: [{}] }] };
  const g = EU.buildPeriod(data, '2026-11-01', '2026-11-30');
  assert.equal(g.income.creditNotesCents, 3000); assert.equal(g.counts.creditNotes, 1); assert.equal(g.counts.invoices, 1);
  assert.equal(g.expenses.totalCents, 10000, 'Gutschrift ist keine Ausgabe (nur Meledi netto)');
  assert.deepEqual([g.vat.outputCents, g.vat.inputCents], [570, 700]);
  const k = EU.buildPeriod({ ...data, settings: { accounting: { vatRegime: 'KLEIN' } } }, '2026-11-01', '2026-11-30');
  assert.equal(k.income.creditNotesCents, 3570);
});

// ---------- 8) ZIP (LANCH: Einkauf + Verkauf in einem Archiv) ----------
test('ZIP hochladen → jede PDF darin wird ein eigener Beleg; kaputtes/leeres ZIP sauber abgelehnt', async () => {
  const E = env({ extract: [inv('LANCH GmbH', 10), inv('LANCH GmbH', 20)] });
  const z = ZIP.zip([{ name: 'Einkauf.pdf', data: '%PDF-1.4 einkauf' }, { name: 'Verkauf.pdf', data: '%PDF-1.4 verkauf' }, { name: '__MACOSX/._Einkauf.pdf', data: 'x' }, { name: 'liesmich.txt', data: 'hallo' }]);
  const r = DR.accept([{ filename: 'LANCH_Bestellungen_26-11-1.zip', data: z.toString('base64') }], { source: 'COLLECTOR', platform: 'LANCH', docType: 'food_orders' }, E.deps);
  assert.equal(r.status, 202);
  assert.deepEqual(E.data.documentInbox.map(x => [x.filename, x.mime, x.fromZip, x.collector.platform]), [
    ['LANCH_Bestellungen_26-11-1_Einkauf.pdf', 'application/pdf', 'LANCH_Bestellungen_26-11-1.zip', 'LANCH'],
    ['LANCH_Bestellungen_26-11-1_Verkauf.pdf', 'application/pdf', 'LANCH_Bestellungen_26-11-1.zip', 'LANCH']]);
  assert.equal(DR.accept([{ filename: 'x.zip', data: Buffer.from('PK\x03\x04kaputt').toString('base64') }], {}, E.deps).body.code, 'BAD_ZIP');
  assert.equal(DR.accept([{ filename: 'y.zip', data: ZIP.zip([{ name: 'a.txt', data: 'x' }]).toString('base64') }], {}, E.deps).body.code, 'EMPTY_ZIP');
  assert.deepEqual(ZIP.unzip(z).map(x => [x.name, x.data.toString()]), [['Einkauf.pdf', '%PDF-1.4 einkauf'], ['Verkauf.pdf', '%PDF-1.4 verkauf'], ['liesmich.txt', 'hallo']]);
});

// ---------- 9) LANCH-Abrechnung lesen: Gemini statt Claude (AI_ERROR auf dem Server) ----------
test('Plattform-Abrechnung: mit Gemini-Schlüssel liest Gemini (Schema ohne «null»-Typen); ohne Schlüssel NO_AI_KEY', async () => {
  let seen = null;
  const r = await PS.read({ files: ['QQ=='], mimeTypes: ['application/pdf'] }, { env: { GEMINI_API_KEY: 'g' }, gemini: async a => { seen = a; return { platform: 'LANCH', documentKind: 'COMMISSION_INVOICE', commissionNet: 10, commissionVat: 0.7, goods: 50 }; } });
  assert.deepEqual([r.platform, r.documentKind, r.commissionNetCents, r.goodsCents], ['LANCH', 'COMMISSION_INVOICE', 1000, 5000]);
  assert.equal(seen.schema.properties.goods.type, 'number'); assert.equal(seen.schema.properties.goods.nullable, true);
  assert.doesNotMatch(seen.prompt, /save_platform_statement/);
  await assert.rejects(PS.read({ files: ['QQ=='], mimeTypes: ['application/pdf'] }, { env: {} }), e => e.code === 'NO_AI_KEY');
  await assert.rejects(PS.read({ files: ['QQ=='], mimeTypes: ['application/pdf'] }, { env: { GEMINI_API_KEY: 'g' }, gemini: async () => { throw Object.assign(new Error('x'), { status: 503 }); } }), e => e.code === 'AI_ERROR');
  // Gemini fällt aus, Claude-Schlüssel da → Claude als Reserve
  const c = await PS.read({ files: ['QQ=='], mimeTypes: ['application/pdf'] }, { env: { GEMINI_API_KEY: 'g', ANTHROPIC_API_KEY: 'k' }, gemini: async () => { throw new Error('down'); },
    fetchImpl: async () => ({ ok: true, json: async () => ({ content: [{ type: 'tool_use', name: 'save_platform_statement', input: { platform: 'LANCH', documentKind: 'SETTLEMENT', payout: 5 } }] }) }) });
  assert.equal(c.payoutCents, 500);
});
