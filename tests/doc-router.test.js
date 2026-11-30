'use strict';
// Beleg-Router: erkennen (Regeln + KI), weiterleiten als Entwurf, Freigabe nur per Klick, Typ ändern storniert den alten Entwurf.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const DR = require('../doc-router.js'), TA = require('../telegram-accounting.js');

const ex = (o = {}) => ({ supplierName: 'Meledi GmbH', invoiceNumber: 'RE-1', invoiceDate: '2026-11-10', deliveryDate: null, netAmount: 100, vatAmount: 7, grossAmount: 107, currency: 'EUR',
  lines: [{ supplierArticleCode: 'T1', originalDescription: 'Tomaten', suggestedInventoryName: 'Tomaten', quantity: 2, packageUnit: 'Karton', packageContent: 5000, packageContentUnit: 'g', unitPrice: 50, lineTotal: 100, vatRate: 7 }], ...o });
const pdf = name => ({ filename: name, data: Buffer.from('%PDF-1.4 ' + name).toString('base64') });

function env(over = {}) {
  const docs = fs.mkdtempSync(path.join(os.tmpdir(), 'nara-dr-'));
  let n = 0; const data = { suppliers: [{ id: 'sup1', name: 'Meledi' }], invoices: [], documents: [], bankTransactions: [{ id: 'b0', date: '2026-11-02', amountCents: -500, description: 'alt' }], platformInbox: [], platformStatements: [], stockMovements: [], auditEvents: [] };
  const calls = { ai: 0, inv: 0, ingest: [], bank: 0, decide: [], routed: [] };
  const deps = {
    readData: () => data, updateData: fn => fn(data), newId: p => p + '-' + (++n), docsDir: docs, now: () => '2026-11-29T10:00:00.000Z',
    parsePlatformCsv: t => (/Uber Eats Payout/.test(t) ? [{ platform: 'UBER_EATS', periodFrom: '2026-11-01', periodTo: '2026-11-07' }] : (() => { throw new Error('no'); })()),
    classifyAI: async () => { calls.ai++; return over.ai === undefined ? { docType: 'PURCHASE_INVOICE', confidence: 0.9, supplierName: 'Meledi' } : over.ai; },
    extractInvoice: async () => { calls.inv++; if (over.exErr) throw Object.assign(new Error('x'), { code: 'MISSING_KEY' }); return over.ex || ex(); },
    ingestPlatform: async p => { calls.ingest.push(p); const id = 'pin-' + calls.ingest.length; data.platformInbox.push({ id, status: 'PENDING_APPROVAL', items: [{ statement: { platform: p.platform || 'LIEFERANDO', periodFrom: '2026-11-01', periodTo: '2026-11-07', payoutCents: 12345 } }] }); return { status: 201, body: { ok: true, id, status: 'PENDING_APPROVAL' } }; },
    readBankStatement: async () => { calls.bank++; return { bankName: 'Qonto', periodFrom: '2026-11-01', periodTo: '2026-11-30', balanceCheck: 'OK', transactions: [{ date: '2026-11-02', amountCents: -500, description: 'alt' }, { date: '2026-11-05', amountCents: -90000, description: 'Miete' }] }; },
    decidePlatform: (id, dec) => { calls.decide.push([id, dec]); const r = data.platformInbox.find(x => x.id === id); if (!r || r.status !== 'PENDING_APPROVAL') return { ok: false, code: 'ALREADY_DECIDED' }; r.status = dec === 'approve' ? 'APPROVED' : 'REJECTED'; if (dec === 'approve') data.platformStatements.push({ id: 'ps1' }); return { ok: true, status: r.status, saved: 1 }; },
    onRouted: async rec => { calls.routed.push(rec.id); },
  };
  return { data, deps, calls, docs };
}
async function upload(E, files, meta = {}) { const r = DR.accept(files, { source: 'UPLOAD', role: 'OWNER', ...meta }, E.deps); await DR.kick(E.deps); return r; }
const rec = (E, i = 0) => E.data.documentInbox[i];

test('Regeln: Plattform-CSV, Bank-CSV, Dateinamen; unsicher → keine Regel', () => {
  const p = t => (/Uber Eats Payout/.test(t) ? [{ platform: 'UBER_EATS' }] : (() => { throw new Error('no'); })());
  assert.deepEqual([DR.classifyByRules({ filename: 'x.csv', csvText: 'Uber Eats Payout;...\n1', parsePlatformCsv: p }).type, DR.classifyByRules({ filename: 'x.csv', csvText: 'Uber Eats Payout\n1', parsePlatformCsv: p }).platform], ['PLATFORM_STATEMENT', 'UBER_EATS']);
  assert.equal(DR.classifyByRules({ filename: 'export.csv', csvText: 'Buchungstag;Betrag;Verwendungszweck\n01.11.2026;-5,00;x', parsePlatformCsv: p }).type, 'BANK_STATEMENT');
  assert.equal(DR.classifyByRules({ filename: 'Kontoauszug_11_2026.pdf' }).type, 'BANK_STATEMENT');
  const w = DR.classifyByRules({ filename: 'Wolt_Abrechnung_KW45.pdf' }); assert.deepEqual([w.type, w.platform], ['PLATFORM_STATEMENT', 'WOLT']);
  const m = DR.classifyByRules({ filename: 'Miete Dezember.pdf' }); assert.deepEqual([m.type, m.category], ['EXPENSE', 'RENT']);
  assert.equal(DR.classifyByRules({ filename: 'scan_0001.pdf' }), null);
  assert.equal(DR.classifyByRules({ filename: 'Lieferando.pdf' }), null); // nur Name ohne «Abrechnung» → KI entscheidet
});

test('decide: sichere Regel gewinnt, sonst KI; unter 60 % → UNKNOWN', () => {
  assert.equal(DR.decide({ type: 'BANK_STATEMENT', confidence: 0.9, by: 'RULES' }, DR.normalizeAi({ docType: 'PURCHASE_INVOICE', confidence: 0.99 })).type, 'BANK_STATEMENT');
  assert.equal(DR.decide({ type: 'EXPENSE', category: 'RENT', confidence: 0.65, by: 'RULES' }, DR.normalizeAi({ docType: 'PURCHASE_INVOICE', confidence: 0.9 })).type, 'PURCHASE_INVOICE');
  const u = DR.decide(null, DR.normalizeAi({ docType: 'EXPENSE', confidence: 0.4 })); assert.deepEqual([u.type, u.hint], ['UNKNOWN', 'EXPENSE']);
  assert.equal(DR.decide(null, DR.normalizeAi({ docType: 'OTHER', confidence: 0.9 })).type, 'UNKNOWN');
  assert.equal(DR.decide(null, DR.normalizeAi({ docType: 'EXPENSE', confidence: 0.8, supplierName: 'Telekom Deutschland' })).category, 'TELECOM');
});

test('Einkaufsrechnung → Beleg + Entwurf mit Positionen (DRAFT), Lieferant erkannt, kein Lager, nichts freigegeben', async () => {
  const E = env();
  const r = await upload(E, [pdf('scan1.pdf')]);
  assert.equal(r.status, 202);
  const x = rec(E);
  assert.deepEqual([x.status, x.classification.type, x.target.kind], ['ROUTED', 'PURCHASE_INVOICE', 'INVOICE']);
  const inv = E.data.invoices[0];
  assert.deepEqual([inv.status, inv.supplierId, inv.totalAmount, inv.lineItems.length, inv.lineItems[0].description], ['DRAFT', 'sup1', 107, 1, 'Tomaten']);
  const doc = E.data.documents.find(d => d.id === x.target.documentId);
  assert.deepEqual([doc.type, doc.invoiceId], ['SUPPLIER_INVOICE', inv.id]);
  assert.ok(fs.existsSync(path.join(E.docs, doc.pageFiles[0])));
  assert.equal(E.data.stockMovements.length, 0);
  assert.equal(E.calls.routed.length, 1);
});

test('Ausgabe: Versorger-Rechnung wird EXPENSE mit Kategorie; Freigabe = APPROVED ohne Lager', async () => {
  const E = env({ ai: { docType: 'PURCHASE_INVOICE', confidence: 0.7 }, ex: ex({ supplierName: 'Stadtwerke Viersen GmbH', lines: [{ originalDescription: 'Strom Abschlag November', quantity: 1, unitPrice: 180, lineTotal: 180 }], netAmount: 151.26, vatAmount: 28.74, grossAmount: 180 }) });
  await upload(E, [pdf('scan2.pdf')]);
  const x = rec(E), inv = E.data.invoices[0];
  assert.deepEqual([x.classification.type, x.classification.category, inv.category, inv.lineItems.length, inv.expenseLines.length], ['EXPENSE', 'ENERGY', 'ENERGY', 0, 1]);
  const a = await DR.approve(x.id, 'Chef', E.deps);
  assert.equal(a.status, 200); assert.equal(inv.status, 'APPROVED'); assert.equal(x.status, 'APPROVED');
  assert.equal((await DR.approve(x.id, 'Chef', E.deps)).status, 409);
  assert.ok(E.data.auditEvents.some(e => e.type === 'INVOICE_APPROVED' && e.details.via === 'DOC_ROUTER'));
});

test('Freigabe prüft Pflichtfelder (fehlendes Datum → 422, bleibt DRAFT)', async () => {
  const E = env({ ex: ex({ invoiceDate: null }) });
  await upload(E, [pdf('scan3.pdf')]);
  const a = await DR.approve(rec(E).id, 'Chef', E.deps);
  assert.equal(a.status, 422); assert.deepEqual(a.body.fields, ['invoiceDate']); assert.equal(E.data.invoices[0].status, 'DRAFT'); assert.equal(rec(E).status, 'ROUTED');
});

test('Plattform: Provisionsrechnung von Lieferando geht an platform-ingest; Freigabe = ✅ dort', async () => {
  const E = env({ ai: { docType: 'PURCHASE_INVOICE', confidence: 0.8 }, ex: ex({ supplierName: 'Takeaway.com Express Germany GmbH', lines: [{ originalDescription: 'Provision Bestellungen KW45', quantity: 1, unitPrice: 300, lineTotal: 300 }] }) });
  await upload(E, [pdf('rechnung.pdf')]);
  const x = rec(E);
  assert.deepEqual([x.classification.type, x.classification.platform, x.target.kind], ['PLATFORM_STATEMENT', 'LIEFERANDO', 'PLATFORM_INBOX']);
  assert.equal(E.data.invoices.length, 0); assert.equal(E.data.platformStatements.length, 0);
  const a = await DR.approve(x.id, 'Chef', E.deps);
  assert.equal(a.status, 200); assert.equal(E.data.platformStatements.length, 1); assert.equal(x.status, 'APPROVED');
});

test('Bank: PDF → Vorschau mit Duplikat-Markierung; Buchungen erst nach Freigabe (UNMATCHED)', async () => {
  const E = env();
  await upload(E, [pdf('Kontoauszug November.pdf')]);
  const x = rec(E);
  assert.equal(E.calls.ai, 0); // sichere Regel → keine KI
  assert.deepEqual([x.status, x.target.kind, x.summary.count, x.summary.newCount], ['ROUTED', 'BANK_PREVIEW', 2, 1]);
  assert.equal(E.data.bankTransactions.length, 1);
  const a = await DR.approve(x.id, 'Chef', E.deps);
  assert.equal(a.body.imported, 1); assert.equal(E.data.bankTransactions.length, 2); assert.equal(E.data.bankTransactions[1].status, 'UNMATCHED');
});

test('Bank-CSV ohne KI: Spalten erkannt, deutsches Format', async () => {
  const E = env();
  const csv = 'Buchungstag;Betrag;Verwendungszweck;Referenz\n03.11.2026;-1.234,50;Meledi GmbH;RE-9\n04.11.2026;346,56;LANCH GmbH;\n';
  await upload(E, [{ filename: 'umsatz.csv', data: Buffer.from(csv).toString('base64') }]);
  const x = rec(E);
  assert.deepEqual(x.bank.transactions.map(t => [t.date, t.amountCents, t.description]), [['2026-11-03', -123450, 'Meledi GmbH'], ['2026-11-04', 34656, 'LANCH GmbH']]);
  assert.equal(E.calls.bank, 0); assert.equal(E.calls.ai, 0);
});

test('Bank-CSV mit BOM (Excel-Export): Kopfzeile trotzdem erkannt', () => {
  const csv = '﻿Datum;Empfänger;Betrag\n03.11.2026;Meledi GmbH;-12,50\n';
  assert.deepEqual(DR.parseBankCsv(csv).map(t => [t.date, t.amountCents, t.description]), [['2026-11-03', -1250, 'Meledi GmbH']]);
});

test('hängen geblieben (ROUTING nach Neustart) → beim nächsten Lauf wieder verarbeitet, nicht für immer gesperrt', async () => {
  const E = env();
  DR.accept([pdf('stuck.pdf')], { source: 'UPLOAD', role: 'OWNER' }, E.deps);
  rec(E).status = 'ROUTING'; // Server ist mitten im Lesen neu gestartet
  await DR.kick(E.deps);
  assert.equal(rec(E).status, 'ROUTED'); assert.equal(E.data.invoices.length, 1);
});

test('Datei fehlt auf der Platte → FAILED statt ewig ROUTING; Typ ändern bleibt möglich', async () => {
  const E = env();
  DR.accept([pdf('gone.pdf')], { source: 'UPLOAD', role: 'OWNER' }, E.deps);
  fs.unlinkSync(path.join(E.docs, rec(E).file));
  await DR.kick(E.deps);
  assert.equal(rec(E).status, 'FAILED'); assert.ok(rec(E).error);
  assert.equal(DR.retype(rec(E).id, { type: 'EXPENSE' }, 'Chef', E.deps).status, 200);
});

// ---------- Grenzfälle ----------
const filesIn = E => fs.existsSync(path.join(E.docs, 'inbox')) ? fs.readdirSync(path.join(E.docs, 'inbox')) : [];

test('Grenze: Datei > 20 MB → 413, ganzer Stapel abgelehnt, nichts gespeichert; genau 20 MB geht', () => {
  const E = env(), big = Buffer.alloc(20 * 1024 * 1024 + 1, 0x41), exact = Buffer.alloc(20 * 1024 * 1024, 0x42);
  const r = DR.accept([{ filename: 'ok.pdf', buffer: Buffer.from('%PDF ok') }, { filename: 'riesig.pdf', buffer: big }], { source: 'UPLOAD' }, E.deps);
  assert.deepEqual([r.status, r.body.code], [413, 'FILE_TOO_LARGE']);
  assert.equal((E.data.documentInbox || []).length, 0); assert.deepEqual(filesIn(E), []);
  assert.equal(DR.accept([{ filename: 'grenze.pdf', buffer: exact }], { source: 'UPLOAD' }, E.deps).status, 202);
});

test('Grenze: genau 10 Dateien gehen, 11 → TOO_MANY_FILES ohne etwas zu speichern', () => {
  const E = env();
  const eleven = DR.accept(Array.from({ length: 11 }, (_, i) => pdf('x' + i + '.pdf')), {}, E.deps);
  assert.deepEqual([eleven.status, eleven.body.max], [422, 10]); assert.deepEqual(filesIn(E), []);
  const ten = DR.accept(Array.from({ length: 10 }, (_, i) => pdf('y' + i + '.pdf')), {}, E.deps);
  assert.equal(ten.status, 202); assert.equal(E.data.documentInbox.length, 10);
});

test('Grenze: CSV leer (0 Byte) → EMPTY_FILE; nur Kopfzeile → FAILED NOTHING_FOUND; nur Leerzeilen → NEEDS_TYPE, nie Buchungen', async () => {
  const E = env();
  assert.equal(DR.accept([{ filename: 'leer.csv', data: '' }], {}, E.deps).body.code, 'EMPTY_FILE');
  await upload(E, [{ filename: 'kopf.csv', data: Buffer.from('Buchungstag;Betrag;Verwendungszweck\n').toString('base64') }]);
  assert.deepEqual([rec(E).status, rec(E).error], ['FAILED', 'NOTHING_FOUND']);
  await upload(E, [{ filename: 'nichts.csv', data: Buffer.from('\n\n  \n').toString('base64') }]);
  assert.equal(rec(E, 1).status, 'NEEDS_TYPE');
  assert.equal(E.calls.ai, 0); assert.equal(E.data.bankTransactions.length, 1); // nur die alte Buchung aus env()
});

test('Grenze: gleiche Datei zweimal im selben Stapel (auch unter anderem Namen) → einmal gespeichert', async () => {
  const E = env(), same = Buffer.from('%PDF gleich').toString('base64');
  const r = await upload(E, [{ filename: 'a.pdf', data: same }, { filename: 'b.pdf', data: same }]);
  assert.deepEqual(r.body.items.map(x => x.duplicate), [false, true]);
  assert.equal(r.body.items[0].id, r.body.items[1].id);
  assert.equal(E.data.documentInbox.length, 1); assert.equal(E.data.invoices.length, 1); assert.equal(filesIn(E).length, 1);
});

test('Grenze: nach APPROVED kein Typwechsel und keine zweite Freigabe — Bank-Buchungen nicht doppelt', async () => {
  const E = env();
  await upload(E, [pdf('Kontoauszug Nov.pdf')]);
  assert.equal((await DR.approve(rec(E).id, 'Chef', E.deps)).status, 200);
  const n = E.data.bankTransactions.length, inv = E.data.invoices.length;
  const rt = DR.retype(rec(E).id, { type: 'PURCHASE_INVOICE' }, 'Chef', E.deps);
  assert.deepEqual([rt.status, rt.body.code], [409, 'ALREADY_APPROVED']);
  assert.equal((await DR.approve(rec(E).id, 'Chef', E.deps)).body.code, 'ALREADY_APPROVED');
  await DR.kick(E.deps);
  assert.deepEqual([rec(E).status, E.data.bankTransactions.length, E.data.invoices.length], ['APPROVED', n, inv]);
});

test('Grenze: Rechnung woanders schon freigegeben → Typwechsel 409, Eingang unverändert', async () => {
  const E = env();
  await upload(E, [pdf('scan7.pdf')]);
  E.data.invoices[0].status = 'APPROVED'; // z. B. über «Rechnungen prüfen»
  const rt = DR.retype(rec(E).id, { type: 'EXPENSE' }, 'Chef', E.deps);
  assert.deepEqual([rt.status, rt.body.code], [409, 'INVOICE_NOT_DRAFT']);
  assert.deepEqual([rec(E).status, rec(E).target.kind, E.data.invoices[0].status], ['ROUTED', 'INVOICE', 'APPROVED']);
});

test('Plattform-CSV (Uber) → platform-ingest ohne KI', async () => {
  const E = env();
  await upload(E, [{ filename: 'payout.csv', data: Buffer.from('Uber Eats Payout;a\n1;2').toString('base64') }]);
  assert.equal(rec(E).target.kind, 'PLATFORM_INBOX'); assert.equal(E.calls.ingest[0].platform, 'UBER_EATS');
});

test('unsicher → NEEDS_TYPE; Inhaber wählt Typ → wird weitergeleitet', async () => {
  const E = env({ ai: { docType: 'OTHER', confidence: 0.3 } });
  await upload(E, [pdf('scan9.pdf')]);
  assert.equal(rec(E).status, 'NEEDS_TYPE'); assert.equal(E.data.invoices.length, 0);
  assert.equal((await DR.approve(rec(E).id, 'Chef', E.deps)).status, 409);
  assert.equal(DR.retype(rec(E).id, { type: 'EXPENSE', category: 'INSURANCE' }, 'Chef', E.deps).status, 200);
  await DR.kick(E.deps);
  assert.deepEqual([rec(E).status, rec(E).classification.by, E.data.invoices[0].category], ['ROUTED', 'OWNER', 'INSURANCE']);
});

test('Typ ändern: alter Entwurf → CANCELLED (nicht gelöscht), Plattform-Eingang → abgelehnt; nach Freigabe verboten', async () => {
  const E = env();
  await upload(E, [pdf('scan4.pdf')]);
  const x = rec(E), first = E.data.invoices[0];
  assert.equal(DR.retype(x.id, { type: 'PLATFORM_STATEMENT', platform: 'WOLT' }, 'Chef', E.deps).status, 200);
  await DR.kick(E.deps);
  assert.equal(first.status, 'CANCELLED'); assert.equal(E.data.invoices.length, 1);
  assert.equal(E.data.documents[0].superseded, true);
  assert.equal(x.target.kind, 'PLATFORM_INBOX'); assert.equal(E.calls.ingest[0].platform, 'WOLT');
  DR.retype(x.id, { type: 'PURCHASE_INVOICE' }, 'Chef', E.deps); await DR.kick(E.deps);
  assert.deepEqual(E.calls.decide[0], ['pin-1', 'reject']);
  await DR.approve(x.id, 'Chef', E.deps);
  assert.equal(DR.retype(x.id, { type: 'EXPENSE' }, 'Chef', E.deps).status, 409);
  assert.equal(DR.retype(x.id, { type: 'QUATSCH' }, 'Chef', E.deps).status, 422);
});

test('Lesen fehlgeschlagen → Beleg zur Prüfung, kein Entwurf; Freigabe → NEEDS_REVIEW', async () => {
  const E = env({ exErr: true });
  await upload(E, [pdf('scan5.pdf')]);
  const x = rec(E);
  assert.deepEqual([x.status, x.target.kind, x.error], ['ROUTED', 'DOCUMENT', 'MISSING_KEY']);
  assert.equal(E.data.invoices.length, 0);
  assert.equal((await DR.approve(x.id, 'Chef', E.deps)).body.code, 'NEEDS_REVIEW');
});

test('Eingang: gleiche Datei zweimal = Duplikat; falscher Typ / zu viele Dateien abgelehnt', async () => {
  const E = env();
  await upload(E, [pdf('a.pdf')]);
  const r = DR.accept([pdf('a.pdf')], { source: 'UPLOAD' }, E.deps);
  assert.equal(r.body.items[0].duplicate, true); assert.equal(E.data.documentInbox.length, 1);
  assert.equal(DR.accept([{ filename: 'x.exe', data: 'eA==' }], {}, E.deps).body.code, 'BAD_FILE');
  assert.equal(DR.accept(Array.from({ length: 11 }, (_, i) => pdf(i + '.pdf')), {}, E.deps).body.code, 'TOO_MANY_FILES');
  assert.equal(DR.accept([], {}, E.deps).body.code, 'NO_FILES');
});

test('Telegram: Partner bekommt nur «وصل للمراجعة», nie Details; Inhaber bekommt Bescheid wohin', async () => {
  const E = env();
  const route = ({ buffer, filename, caption, uploadedBy }) => DR.accept([{ filename, buffer }], { source: 'TELEGRAM', uploadedBy, role: uploadedBy.role, caption }, E.deps);
  const msg = (n) => ({ chat: { id: 9 }, document: { file_id: 'f' + n, file_size: 10, mime_type: 'application/pdf', file_name: 'Kontoauszug ' + n + '.pdf' } });
  const tools = role => ({ download: async () => ({ buffer: Buffer.from('%PDF ' + role) }), who: role === 'OWNER' ? 'Chef' : 'Partner', role, chatId: 9 });
  const partnerReply = await TA.handleMessage(msg(1), tools('PARTNER'), { routeDocument: route });
  assert.equal(partnerReply, '📥 وصل للمراجعة ✅');
  await DR.kick(E.deps);
  const x = rec(E);
  assert.deepEqual([x.source, x.role, x.classification.type], ['TELEGRAM', 'PARTNER', 'BANK_STATEMENT']);
  const ownerText = DR.ownerRoutedText(x);
  assert.match(ownerText, /كشف بنك/); assert.match(ownerText, /Partner/);
  const ownerReply = await TA.handleMessage(msg(2), tools('OWNER'), { routeDocument: route });
  assert.match(ownerReply, /وصل الملف/);
  assert.match(await TA.handleMessage(msg(2), tools('OWNER'), { routeDocument: route }), /وصل من قبل/);
});
