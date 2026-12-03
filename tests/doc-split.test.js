'use strict';
// Scanner-Stapel: mehrere Rechnungen in EINER PDF → je Rechnung eine eigene Datei + eigener Eingang (Original bleibt).
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { PDFDocument } = require('pdf-lib');
const DR = require('../doc-router.js'), PS = require('../pdf-split.js');

// Seiten unterscheidbar über die Breite: Seite k ist 100+k breit
async function pdfWith(n) { const d = await PDFDocument.create(); for (let k = 1; k <= n; k++) d.addPage([100 + k, 200]); return Buffer.from(await d.save()); }
const widths = async buf => (await PDFDocument.load(buf)).getPages().map(p => Math.round(p.getWidth()) - 100);
const inv = (no, extra = {}) => ({ supplierName: 'Meledi', invoiceNumber: no, invoiceDate: '2026-11-20', netAmount: 10, vatAmount: 0.7, grossAmount: 10.7, currency: 'EUR', documentKind: 'INVOICE', pageNumber: 1, pageCount: 1, lines: [], ...extra });

function env(segment) {
  const docs = fs.mkdtempSync(path.join(os.tmpdir(), 'nara-split-')); let n = 0; const read = [];
  const data = { suppliers: [], invoices: [], documents: [], auditEvents: [] };
  const deps = { readData: () => data, updateData: fn => fn(data), newId: p => p + '-' + (++n), docsDir: docs, now: () => '2026-12-03T10:00:00.000Z', retryDelays: [],
    classifyAI: async () => ({ docType: 'PURCHASE_INVOICE', confidence: 0.9 }),
    extractInvoice: async ({ files }) => { const w = await widths(Buffer.from(files[0], 'base64')); read.push(w); return inv('R' + w.join('-')); },
    segmentPages: segment };
  return { data, deps, docs, read };
}

test('3 Seiten, 2 Rechnungen (Seiten 2,1 vertauscht + 3) → 2 Eingänge, Seiten richtig sortiert, Original bleibt', async () => {
  let asked = null;
  const E = env(async (b64, mime, n) => { asked = n; return [{ pages: [2, 1] }, { pages: [3] }]; });
  const buf = await pdfWith(3);
  DR.accept([{ filename: 'Rechnung_20261201_0006.pdf', buffer: buf }], { source: 'UPLOAD', role: 'OWNER' }, E.deps); await DR.kick(E.deps);
  assert.equal(asked, 3);
  const [parent, a, b] = E.data.documentInbox;
  assert.equal(parent.status, 'SPLIT'); assert.equal(parent.summary.parts, 2); assert.deepEqual(parent.target.ids, [a.id, b.id]);
  assert.deepEqual([a.filename, b.filename], ['Rechnung_20261201_0006_Teil1von2.pdf', 'Rechnung_20261201_0006_Teil2von2.pdf']);
  assert.deepEqual([a.status, b.status], ['ROUTED', 'ROUTED']); assert.deepEqual([a.splitFrom, a.splitPages], [parent.id, [2, 1]]);
  assert.deepEqual(E.read, [[2, 1], [3]], 'jede Rechnung einzeln gelesen, Seite 2 vor 1 wie von der KI geordnet');
  assert.deepEqual(E.data.invoices.map(i => i.invoiceNumber), ['R2-1', 'R3']);
  assert.deepEqual(fs.readFileSync(path.join(E.docs, parent.file)), buf, 'Originaldatei unverändert');
  assert.ok(E.data.auditEvents.some(e => e.type === 'DOCUMENT_SPLIT' && e.entityId === parent.id));
  assert.equal(DR.retype(parent.id, { type: 'EXPENSE' }, 'Chef', E.deps).status, 409, 'Original nicht umtypen — die Teile einzeln');
  assert.match(DR.ownerRoutedText(parent), /انقسم/);
});

test('KI sagt «ein Beleg» / Fehler / Bild / 1 Seite → nicht teilen, wie bisher lesen', async () => {
  for (const seg of [async () => [{ pages: [1, 2] }], async () => { throw new Error('down'); }, async () => null]) {
    const E = env(seg);
    DR.accept([{ filename: 'a.pdf', buffer: await pdfWith(2) }], { source: 'UPLOAD', role: 'OWNER' }, E.deps); await DR.kick(E.deps);
    assert.equal(E.data.documentInbox.length, 1); assert.equal(E.data.documentInbox[0].status, 'ROUTED'); assert.deepEqual(E.read, [[1, 2]]);
  }
  let called = 0; const E = env(async () => { called++; return [{ pages: [1] }, { pages: [2] }]; });
  DR.accept([{ filename: 'one.pdf', buffer: await pdfWith(1) }], { source: 'UPLOAD', role: 'OWNER' }, E.deps); await DR.kick(E.deps);
  assert.equal(called, 0, 'eine Seite → keine Rückfrage an die KI');
});

test('validGroups: doppelte/ungültige Seiten raus, vergessene Seiten als eigene Gruppe, eine Gruppe = nicht teilen', () => {
  assert.deepEqual(PS.validGroups([{ pages: [1, 2] }, { pages: [2, 9, 0] }, { pages: [4] }], 4), [[1, 2], [4], [3]]);
  assert.equal(PS.validGroups([{ pages: [1, 2, 3] }], 3), null);
  assert.equal(PS.validGroups('quatsch', 3), null);
  assert.equal(PS.validGroups([], 3), null);
});

test('Seitenzahl: pdf-lib auch für komprimierte PDFs, Schnellzählung für Scanner-PDFs', async () => {
  assert.equal(await PS.pageCount(await pdfWith(5)), 5);
  assert.equal(await PS.pageCount(Buffer.from('kaputt')), null);
  assert.equal(DR.pdfPageCount(Buffer.from('%PDF-1.4\n<</Type /Pages /Count 3>>\n<</Type /Page>><</Type/Page>><</Type /Page >>')), 3);
  assert.equal(DR.pdfPageCount(Buffer.from('\xff\xd8 jpeg')), 1);
});

test('segmentWithGemini: ohne Gemini-Schlüssel null; sonst Seitenzahl im Prompt + Schema', async () => {
  assert.equal(await DR.segmentWithGemini('QUJD', 'application/pdf', 3, { env: {}, gemini: async () => { throw new Error('nie'); } }), null);
  let got = null;
  const r = await DR.segmentWithGemini('QUJD', 'application/pdf', 7, { env: { GEMINI_API_KEY: 'k' }, gemini: async o => { got = o; return { documents: [{ pages: [1] }] }; } });
  assert.deepEqual(r, [{ pages: [1] }]); assert.match(got.prompt, /7 gescannte Seiten/); assert.equal(got.model, 'gemini-flash-latest'); assert.ok(got.schema.properties.documents);
});

test('ignorierte Datei nochmal hochladen → wird neu gelesen (nicht «schon da»); nicht ignorierte bleibt «schon da»', async () => {
  const E = env(async () => null), buf = await pdfWith(1);
  DR.accept([{ filename: 'x.pdf', buffer: buf }], { source: 'UPLOAD', role: 'OWNER' }, E.deps); await DR.kick(E.deps);
  const first = E.data.documentInbox[0];
  assert.equal(DR.accept([{ filename: 'x.pdf', buffer: buf }], { role: 'OWNER' }, E.deps).body.items[0].duplicate, true);
  assert.equal(DR.dismiss(first.id, 'Chef', E.deps).status, 200);
  const again = DR.accept([{ filename: 'x.pdf', buffer: buf }], { source: 'UPLOAD', role: 'OWNER' }, E.deps).body.items[0];
  assert.equal(again.duplicate, false); await DR.kick(E.deps);
  const rec = E.data.documentInbox.find(r => r.id === again.id);
  assert.equal(rec.status, 'ROUTED', 'alter Entwurf storniert → keine Doppel-Sperre'); assert.equal(first.status, 'DISMISSED');
});
test('nicht geteilt → Grund steht am Eingang (splitCheck), auch in der Ansicht', async () => {
  const cases = [[async () => [{ pages: [1, 2] }], /^ONE_DOCUMENT/], [async () => { throw Object.assign(new Error('x'), { code: 'GEMINI_429' }); }, /^SEGMENT_FAILED GEMINI_429/], [async () => null, /^SEGMENT_NO_ANSWER/]];
  for (const [seg, re] of cases) {
    const E = env(seg);
    DR.accept([{ filename: 'a.pdf', buffer: await pdfWith(2) }], { source: 'UPLOAD', role: 'OWNER' }, E.deps); await DR.kick(E.deps);
    const r = E.data.documentInbox[0]; assert.match(r.splitCheck, re); assert.match(DR.view(r).splitCheck, re); assert.equal(r.status, 'ROUTED');
  }
});
test('Datum: deutsche Schreibweisen werden JJJJ-MM-TT; unplausible Jahre → leer (Inhaber prüft)', () => {
  const D = DR.isoDay;
  assert.deepEqual(['02.11.2026', '02-11-2026', '2/11/26', '2026-11-05', '2026.11.21', '13.11.2026 10:00', '31.02.2026', 'quatsch', ''].map(D),
    ['2026-11-02', '2026-11-02', '2026-11-02', '2026-11-05', '2026-11-21', '2026-11-13', '', '', '']);
  const P = v => DR.plausibleDay(D(v), '2026-12-03T01:00:00Z');
  assert.deepEqual(['25-11-2026', '2025-11-25', '2021.11.20', '2027-03-01', '01.10.2026'].map(P), ['2026-11-25', '', '', '', '2026-10-01']);
});

test('Freigabe klappt mit deutschem Datum; alte Entwürfe ohne Datum werden beim Freigeben nachgetragen', async () => {
  const E = env(async () => null);
  E.deps.extractInvoice = async () => inv('500314515', { invoiceDate: '25-11-2026' });
  E.deps.now = () => '2026-12-03T01:00:00.000Z';
  DR.accept([{ filename: 'm.pdf', buffer: await pdfWith(1) }], { source: 'UPLOAD', role: 'OWNER' }, E.deps); await DR.kick(E.deps);
  assert.equal(E.data.invoices[0].invoiceDate, '2026-11-25');
  E.data.invoices[0].invoiceDate = ''; // so wie vor der Korrektur gespeichert
  assert.equal((await DR.approve(E.data.documentInbox[0].id, 'Chef', E.deps)).status, 200);
  assert.deepEqual([E.data.invoices[0].status, E.data.invoices[0].invoiceDate], ['APPROVED', '2026-11-25']);
});