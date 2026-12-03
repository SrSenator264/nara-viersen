'use strict';
// Mehrseitige Rechnung: «Seite 1 von 2» + «Seite 2 von 2» (zwei Dateien) werden EINE Rechnung — nicht «doppelt», nichts wird gelöscht.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const DR = require('../doc-router.js'), DA = require('../doc-archive.js'), IA = require('../invoice-archive.js'), P = require('../invoice-extraction-provider.js');

const MEL = 'MELKAA GmbH (ehem. Meledi Kaarst GmbH)';
const line = n => ({ supplierArticleCode: String(n), originalDescription: 'Artikel ' + n, suggestedInventoryName: 'Artikel ' + n, quantity: 1, packageUnit: 'Stück', packageContent: 1, packageContentUnit: 'piece', unitPrice: 1, lineTotal: 1, vatRate: 7 });
// Seite 1: Positionen, noch keine Summen
const page1 = (no = '500311816') => ({ supplierName: MEL, invoiceNumber: no, invoiceDate: '2026-11-02', netAmount: null, vatAmount: null, grossAmount: null, currency: 'EUR', documentKind: 'INVOICE', pageNumber: 1, pageCount: 2, lines: [line(1), line(2), line(3)] });
// Seite 2: nur Summen
const page2 = (no = '500311816') => ({ supplierName: MEL, invoiceNumber: no, invoiceDate: '2026-11-02', netAmount: 370.38, vatAmount: 27.51, grossAmount: 397.89, currency: 'EUR', documentKind: 'INVOICE', pageNumber: 2, pageCount: 2, lines: [] });
let seq = 0;
const pdf = name => ({ filename: name, data: Buffer.from('%PDF-1.4 ' + name + ' ' + (++seq)).toString('base64') });

function env() {
  const docs = fs.mkdtempSync(path.join(os.tmpdir(), 'nara-pg-'));
  let n = 0; const queue = [];
  const data = { suppliers: [], invoices: [], documents: [], bankTransactions: [], platformInbox: [], auditEvents: [] };
  const deps = { readData: () => data, updateData: fn => fn(data), newId: p => p + '-' + (++n), docsDir: docs, now: () => '2026-12-01T10:00:00.000Z',
    classifyAI: async () => ({ docType: 'PURCHASE_INVOICE', confidence: 0.9 }), extractInvoice: async () => queue.shift() };
  const up = async (name, ex) => { queue.push(ex); DR.accept([pdf(name)], { source: 'UPLOAD', role: 'OWNER' }, deps); await DR.kick(deps); return data.documentInbox[data.documentInbox.length - 1]; };
  return { data, deps, docs, up };
}

test('Seite 1 dann Seite 2 → eine Rechnung mit Summen, zweite Datei MERGED (nicht doppelt)', async () => {
  const E = env();
  const a = await E.up('Rechnung_0001.pdf', page1()), b = await E.up('Rechnung_0002.pdf', page2());
  assert.equal(a.status, 'ROUTED'); assert.equal(b.status, 'MERGED'); assert.equal(b.mergedInto, a.id);
  assert.equal(E.data.invoices.length, 1, 'keine zweite Rechnung');
  const inv = E.data.invoices[0], doc = E.data.documents[0];
  assert.deepEqual([inv.status, inv.totalAmount, inv.netAmount, inv.vatAmount, inv.lineItems.length], ['DRAFT', 397.89, 370.38, 27.51, 3]);
  assert.equal(doc.pageFiles.length, 2); assert.deepEqual(doc.originalFilenames, ['Rechnung_0001.pdf', 'Rechnung_0002.pdf']);
  assert.deepEqual(a.summary.pages, { files: 2, count: 2 }); assert.equal(a.summary.totalAmount, 397.89);
  assert.ok(E.data.auditEvents.some(e => e.type === 'DOCUMENT_PAGE_MERGED' && e.details.pages === 2));
  for (const f of doc.pageFiles) assert.ok(fs.existsSync(path.join(E.docs, f)), 'Dateien bleiben');
  assert.equal((await DR.approve(a.id, 'Chef', E.deps)).status, 200);
  assert.equal(E.data.invoices[0].status, 'APPROVED');
});

test('Seite 2 zuerst, dann Seite 1 → gleiches Ergebnis, Seiten in richtiger Reihenfolge', async () => {
  const E = env();
  const b = await E.up('zweite.pdf', page2()), a = await E.up('erste.pdf', page1());
  assert.equal(b.status, 'ROUTED'); assert.equal(a.status, 'MERGED');
  const inv = E.data.invoices[0], doc = E.data.documents[0];
  assert.equal(E.data.invoices.length, 1);
  assert.deepEqual([inv.totalAmount, inv.lineItems.length], [397.89, 3]);
  assert.deepEqual(doc.originalFilenames, ['erste.pdf', 'zweite.pdf'], 'Seite 1 vor Seite 2');
});

test('nur Seite 1 da → Freigabe verlangt Bestätigung; mit Bestätigung greift trotzdem «Betrag fehlt»', async () => {
  const E = env();
  const a = await E.up('erste.pdf', page1());
  assert.deepEqual(DR.pageInfoFor(E.data, E.data.invoices[0]), { files: 1, count: 2, missing: true, numbers: [1] });
  const r = await DR.approve(a.id, 'Chef', E.deps);
  assert.deepEqual([r.status, r.body.code, r.body.have, r.body.count], [409, 'PAGES_MISSING', 1, 2]);
  const r2 = await DR.approve(a.id, 'Chef', E.deps, { confirmIncomplete: true });
  assert.deepEqual([r2.status, r2.body.error], [422, 'MISSING_FIELDS']);
});

test('gleiche Nummer ohne Hinweis auf mehrere Seiten → bleibt DOPPELT (wie bisher)', async () => {
  const E = env();
  const one = { ...page2(), pageNumber: null, pageCount: null, lines: [line(1)] };
  await E.up('a.pdf', { ...one }); const b = await E.up('b.pdf', { ...one });
  assert.equal(b.status, 'DUPLICATE');
});

test('dieselbe Seite zweimal (Seite 1 + Seite 1) → doppelt, nicht zusammengelegt', async () => {
  const E = env();
  await E.up('a.pdf', page1()); const b = await E.up('b.pdf', page1());
  assert.equal(b.status, 'DUPLICATE'); assert.equal(E.data.documents.length, 2);
});

test('andere Rechnungsnummer oder anderer Lieferant → keine Zusammenlegung', async () => {
  const E = env();
  await E.up('a.pdf', page1('500311816'));
  const b = await E.up('b.pdf', page2('500311819'));
  assert.equal(b.status, 'ROUTED'); assert.equal(E.data.invoices.length, 2);
  const c = await E.up('c.pdf', { ...page2('500311816'), supplierName: 'Metro Deutschland GmbH' });
  assert.equal(c.status, 'ROUTED'); assert.equal(E.data.invoices.length, 3);
});

test('bereits freigegebene Rechnung bekommt keine weitere Seite (nur Entwürfe werden ergänzt)', async () => {
  const E = env();
  const a = await E.up('a.pdf', { ...page1(), pageCount: null, pageNumber: null, grossAmount: 119.3, netAmount: 100.24, vatAmount: 19.06 });
  assert.equal((await DR.approve(a.id, 'Chef', E.deps)).status, 200);
  const b = await E.up('b.pdf', page2());
  assert.notEqual(b.status, 'MERGED');
});

test('Archiv: freigegebene Mehrseiten-Rechnung → beide Seiten abgelegt, Seite 2 abrufbar', async () => {
  const E = env();
  const a = await E.up('erste.pdf', page1()); await E.up('zweite.pdf', page2());
  await DR.approve(a.id, 'Chef', E.deps);
  const doc = E.data.documents[0];
  assert.deepEqual(doc.archiveFiles, ['archiv/2026/11/2026-11-02_MELKAA_500311816_S1.pdf', 'archiv/2026/11/2026-11-02_MELKAA_500311816_S2.pdf']);
  const inv = E.data.invoices[0];
  assert.match(fs.readFileSync(IA.fileFor(E.data, inv.id, E.docs, 2).abs, 'utf8'), /zweite\.pdf/);
  assert.match(fs.readFileSync(IA.fileFor(E.data, inv.id, E.docs, 1).abs, 'utf8'), /erste\.pdf/);
  assert.equal(IA.build(E.data).suppliers[0].invoices[0].pages, 2);
});

test('Leser: Folgeseite nur mit Summen gilt als lesbar; normale leere Antwort nicht', () => {
  assert.equal(P.isContinuation(page2()), true);
  assert.equal(P.isContinuation({ ...page2(), pageNumber: 1 }), false, 'Seite 1 ohne Positionen ist kein Ergebnis');
  assert.equal(P.isContinuation({ ...page2(), invoiceNumber: '' }), false);
  assert.equal(P.isContinuation({ ...page2(), grossAmount: null }), false);
  assert.equal(P.isContinuation(page1()), false);
});

test('KI-Erkennung fällt bei Seite 2 aus → Wiederholung, dann Dateiname «Rechnung_…» → Seite wird trotzdem angehängt', async () => {
  const E = env(); let calls = 0;
  const a = await E.up('Rechnung_20261201_0001.pdf', page1());
  E.deps.retryDelays = [1, 1];
  E.deps.classifyAI = async () => { calls++; throw Object.assign(new Error('Claude HTTP 529'), { code: 'CLASSIFY_HTTP_529' }); };
  const b = await E.up('Rechnung_20261201_0002.pdf', page2());
  assert.equal(calls, 3, 'erster Versuch + 2 Wiederholungen');
  assert.equal(b.status, 'MERGED'); assert.equal(b.mergedInto, a.id); assert.equal(b.classification.aiError, 'CLASSIFY_HTTP_529');
  assert.equal(E.data.invoices.length, 1); assert.equal(E.data.invoices[0].totalAmount, 397.89);
});
test('KI fällt aus, Dateiname ohne Hinweis → bleibt «Art wählen» (nichts geraten)', async () => {
  const E = env(); E.deps.retryDelays = []; E.deps.classifyAI = async () => { throw new Error('timeout'); };
  const r = await E.up('scan_123.pdf', page1());
  assert.equal(r.status, 'NEEDS_TYPE'); assert.equal(r.classification.aiError, 'Error');
});
test('Erkennung: dauerhafter Fehler (400, z. B. kein Guthaben) wird nicht wiederholt', async () => {
  const E = env(); let calls = 0; E.deps.retryDelays = [1, 1];
  E.deps.classifyAI = async () => { calls++; throw Object.assign(new Error('Claude HTTP 400'), { code: 'CLASSIFY_HTTP_400' }); };
  await E.up('Rechnung_x.pdf', page1());
  assert.equal(calls, 1);
});
test('Summen passen nicht (INVOICE_REVIEW_REQUIRED) → gelesene Folgeseite wird trotzdem an Seite 1 gehängt', async () => {
  const E = env();
  const a = await E.up('Rechnung_0004.pdf', page1('500314614'));
  E.deps.extractInvoice = async () => { throw Object.assign(new Error('review'), { code: 'INVOICE_REVIEW_REQUIRED', candidate: { ...page2('500314614'), pageNumber: null } }); };
  const b = await E.up('Rechnung_0014.pdf', null);
  assert.equal(b.status, 'MERGED'); assert.equal(b.mergedInto, a.id); assert.equal(E.data.invoices.length, 1);
  assert.equal(E.data.invoices[0].totalAmount, 397.89);
});
test('Summen passen nicht, eigene Rechnung → Entwurf mit Positionen + Warnung (nicht verworfen)', async () => {
  const E = env();
  E.deps.extractInvoice = async () => { throw Object.assign(new Error('review'), { code: 'INVOICE_REVIEW_REQUIRED', candidate: { ...page1('777'), pageCount: 1, pageNumber: 1, grossAmount: 99 } }); };
  const r = await E.up('Rechnung_x.pdf', null);
  assert.equal(r.status, 'ROUTED'); assert.equal(r.error, 'INVOICE_REVIEW_REQUIRED');
  assert.equal(E.data.invoices.length, 1); assert.equal(E.data.invoices[0].lineItems.length, 3);
});
test('Gemini nicht erreichbar → Fehlertext nennt den Grund', async () => {
  const E = env(); E.deps.extractInvoice = async () => { throw Object.assign(new Error('x'), { code: 'GEMINI_UNAVAILABLE', detail: 'GEMINI_TIMEOUT' }); };
  const r = await E.up('Rechnung_y.pdf', null);
  assert.equal(r.error, 'GEMINI_UNAVAILABLE (GEMINI_TIMEOUT)');
});
test('Dateiname «Rechnung_…» überstimmt die KI nicht: KI sagt OTHER → Art wählen; KI sagt EXPENSE → Ausgabe', () => {
  const rules = DR.classifyByRules({ filename: 'Rechnung_20261201_0014.pdf' });
  assert.equal(rules.reason, 'FILENAME_INVOICE');
  assert.equal(DR.decide(rules, DR.normalizeAi({ docType: 'OTHER', confidence: 0.95 })).type, 'UNKNOWN');
  assert.equal(DR.decide(rules, DR.normalizeAi({ docType: 'EXPENSE', expenseCategory: 'OTHER', confidence: 0.8 })).type, 'EXPENSE');
  assert.equal(DR.decide(rules, null).type, 'PURCHASE_INVOICE', 'nur bei KI-Ausfall greift der Dateiname');
});
test('Gebührenbescheid einer Behörde → Ausgabe, Kategorie FEES (Erkennung + Ersatz über Absender)', () => {
  const c = DR.decide(DR.classifyByRules({ filename: 'Rechnung_20261201_0013.pdf' }), DR.normalizeAi({ docType: 'EXPENSE', expenseCategory: 'FEES', supplierName: 'Stadt Viersen', confidence: 0.9 }));
  assert.deepEqual([c.type, c.category], ['EXPENSE', 'FEES']);
  assert.equal(DR.expenseOf('Stadt Viersen'), 'FEES'); assert.equal(DR.expenseOf('Stadtwerke Viersen'), 'ENERGY', 'Stadtwerke bleibt Energie');
  const c2 = DR.decide(null, DR.normalizeAi({ docType: 'EXPENSE', supplierName: 'Finanzamt Viersen', confidence: 0.9 }));
  assert.equal(c2.category, 'FEES');
});
test('Scanner legt beide Seiten in EIN PDF → kein Fehlalarm «1 von 2», Freigabe ohne Rückfrage', async () => {
  const E = env(), two = Buffer.from('%PDF-1.4\n1 0 obj <</Type /Pages /Kids [2 0 R 3 0 R] /Count 2>>\n2 0 obj <</Type /Page>>\n3 0 obj <</Type/Page>>\n').toString('base64');
  E.deps.extractInvoice = async () => ({ ...page1(), ...page2(), pageNumber: 1, pageCount: 2, lines: [line(1)] });
  DR.accept([{ filename: 'Rechnung_20261201_0001.pdf', data: two }], { source: 'UPLOAD', role: 'OWNER' }, E.deps); await DR.kick(E.deps);
  const a = E.data.documentInbox[0];
  assert.deepEqual(a.summary.pages, { files: 2, count: 2 });
  assert.equal(DR.pageInfoFor(E.data, E.data.invoices[0]).missing, false);
  assert.equal((await DR.approve(a.id, 'Chef', E.deps)).status, 200);
});