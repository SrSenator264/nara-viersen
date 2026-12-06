'use strict';
// Gescannte Kassenbon-Seiten: mehrere Bons auf EINER Seite → je Bon ein Entwurf; Zeitlimit → einmal wiederholen; «Neu lesen».
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const DR = require('../doc-router.js'), P = require('../invoice-extraction-provider.js');

let seq = 0;
const pdf = name => ({ filename: name, data: Buffer.from('%PDF-1.4 ' + name + ' ' + (++seq)).toString('base64') });
const bon = (supplierName, grossAmount, receiptKind = 'GOODS', invoiceDate = '2026-11-02') => ({ supplierName, invoiceNumber: null, invoiceDate, netAmount: null, vatAmount: null, grossAmount, currency: 'EUR', documentKind: 'INVOICE', receiptKind, lines: [] });
const timeoutErr = () => Object.assign(new Error('x'), { code: 'GEMINI_UNAVAILABLE', detail: 'GEMINI_TIMEOUT' });

function env({ cls = { docType: 'PURCHASE_INVOICE', confidence: 0.9 }, receipts = null, extract = [] } = {}) {
  const docs = fs.mkdtempSync(path.join(os.tmpdir(), 'nara-bon-'));
  let n = 0; const calls = { classify: 0, receipts: 0, extract: 0 };
  const data = { suppliers: [], invoices: [], documents: [], bankTransactions: [], platformInbox: [], auditEvents: [] };
  const deps = { readData: () => data, updateData: fn => fn(data), newId: p => p + '-' + (++n), docsDir: docs, now: () => '2026-12-03T10:00:00.000Z', retryDelays: [], timeoutRetryDelays: [0],
    classifyAI: async () => { calls.classify++; return typeof cls === 'function' ? cls() : cls; },
    extractReceipts: async () => { calls.receipts++; if (receipts instanceof Error) throw receipts; return typeof receipts === 'function' ? receipts() : receipts; },
    extractInvoice: async () => { calls.extract++; const next = extract.shift(); if (next instanceof Error) throw next; return next; } };
  const up = async name => { const r = DR.accept([pdf(name)], { source: 'UPLOAD', role: 'OWNER' }, deps); await DR.kick(deps); return data.documentInbox.find(x => x.id === r.body.items[0].id); };
  return { data, deps, calls, up, docs };
}

test('3 Bons auf einer Seite → Original SPLIT, 3 Eingänge mit je eigenem Entwurf; Tankstelle = Ausgabe Fahrzeug', async () => {
  const E = env({ cls: { docType: 'PURCHASE_INVOICE', confidence: 0.9, supplierName: 'Kaufland / Erciyes Markt / Shell', receiptCount: 3 },
    receipts: [bon('Kaufland', 23.4), bon('Erciyes Markt', 185), bon('Shell', 40.01, 'FUEL')] });
  const parent = await E.up('Rechnung_20261202_0003.pdf');
  assert.equal(parent.status, 'SPLIT');
  assert.equal(parent.summary.receipts.length, 3);
  assert.equal(E.calls.extract, 0, 'kein zweiter, langsamer Leser-Aufruf');
  const kids = E.data.documentInbox.filter(x => x.receiptOf === parent.id);
  assert.deepEqual(kids.map(k => [k.filename, k.status]), [['Rechnung_20261202_0003_Bon1von3.pdf', 'ROUTED'], ['Rechnung_20261202_0003_Bon2von3.pdf', 'ROUTED'], ['Rechnung_20261202_0003_Bon3von3.pdf', 'ROUTED']]);
  assert.equal(E.calls.classify, 1, 'Teile werden nicht nochmal klassifiziert');
  const inv = E.data.invoices;
  assert.deepEqual(inv.map(i => [i.supplierName, i.totalAmount, i.status, i.category || null]), [['Kaufland', 23.4, 'DRAFT', null], ['Erciyes Markt', 185, 'DRAFT', null], ['Shell', 40.01, 'DRAFT', 'VEHICLE']]);
  assert.equal(kids[2].classification.type, 'EXPENSE');
  for (const k of kids) assert.ok(fs.existsSync(path.join(E.docs, k.file)), 'jede Teil-Datei liegt da');
  assert.ok(E.data.auditEvents.some(e => e.type === 'DOCUMENT_RECEIPTS_SPLIT'));
  assert.equal((await DR.approve(kids[1].id, 'Chef', E.deps)).status, 200, 'Teil einzeln freigeben');
  assert.match(DR.ownerRoutedText(parent), /3 إيصالات/);
});

test('gleiche Datei nochmal hochladen → «doppelt» (Original), Bons kollidieren nicht miteinander', async () => {
  const E = env({ cls: { docType: 'PURCHASE_INVOICE', confidence: 0.9, receiptCount: 2 }, receipts: [bon('ALDI SÜD', 12), bon('Netto', 8)] });
  const file = pdf('scan.pdf');
  const r1 = DR.accept([file], { source: 'UPLOAD' }, E.deps); await DR.kick(E.deps);
  const r2 = DR.accept([file], { source: 'UPLOAD' }, E.deps);
  assert.equal(r2.body.items[0].duplicate, true); assert.equal(r2.body.items[0].id, r1.body.items[0].id);
  assert.equal(E.data.invoices.length, 2);
});

test('KI findet nur EINEN Bon → direkt übernommen, kein Teilen, kein zweiter Leser', async () => {
  const E = env({ cls: { docType: 'PURCHASE_INVOICE', confidence: 0.9, supplierName: 'Jet / dm' }, receipts: [bon('dm-drogerie markt', 22.97)] });
  const r = await E.up('Rechnung_20261201_0021.pdf');
  assert.deepEqual([r.status, r.summary.supplierName, r.summary.totalAmount, E.calls.extract], ['ROUTED', 'dm-drogerie markt', 22.97, 0]);
});

test('ein normaler Beleg (keine Mehrfach-Bons): Bon-Leser prüft die Seite, findet EINEN → voller Leser liest', async () => {
  const E = env({ cls: { docType: 'PURCHASE_INVOICE', confidence: 0.9, supplierName: 'BAUHAUS' }, receipts: [bon('BAUHAUS', 54.9)], extract: [bon('BAUHAUS', 54.9)] });
  const r = await E.up('Rechnung_20261201_0022.pdf');
  assert.deepEqual([r.status, E.calls.receipts, E.calls.extract, r.summary.totalAmount], ['ROUTED', 1, 1, 54.9]);
});

test('Bon-Leser fällt aus (Fehler, kein Zeitlimit) → normaler Leser als Reserve, Grund bleibt sichtbar', async () => {
  const E = env({ cls: { docType: 'PURCHASE_INVOICE', confidence: 0.9, receiptCount: 2 }, receipts: Object.assign(new Error('x'), { code: 'GEMINI_HTTP_500' }), extract: [bon('Kaufland', 30)] });
  const r = await E.up('scan.pdf');
  assert.equal(r.status, 'ROUTED'); assert.equal(E.calls.extract, 1); assert.match(r.splitCheck, /^RECEIPTS_FAILED GEMINI_HTTP_500/);
});

test('Bon-Leser im Zeitlimit → KEIN zweiter langsamer Leser hinterher, Fehler sichtbar, nächster Beleg läuft', async () => {
  const E = env({ cls: { docType: 'PURCHASE_INVOICE', confidence: 0.9, receiptCount: 2 }, receipts: Object.assign(new Error('x'), { code: 'GEMINI_TIMEOUT' }), extract: [bon('Kaufland', 30)] });
  const r = await E.up('scan.pdf');
  assert.deepEqual([r.status, r.error, E.calls.extract], ['ROUTED', 'GEMINI_UNAVAILABLE (GEMINI_TIMEOUT)', 0]);
  E.deps.extractReceipts = async () => null; // nächster Beleg: normaler Beleg
  const r2 = await E.up('next.pdf');
  assert.deepEqual([r2.status, r2.summary.totalAmount], ['ROUTED', 30]);
});

test('Einstufung im Zeitlimit → nicht wiederholt (sonst Wartezeit × 3)', async () => {
  let n = 0;
  const E = env({ extract: [bon('Kaufland', 9)] });
  E.deps.retryDelays = [0, 0];
  E.deps.classifyAI = async () => { n++; throw Object.assign(new Error('x'), { code: 'GEMINI_TIMEOUT' }); };
  await E.up('Rechnung_x.pdf');
  assert.equal(n, 1);
});

test('ohne Einstellung keine zusätzliche Wiederholung im Router nach Zeitlimit (Budget liegt im Leser)', async () => {
  const E = env({ extract: [timeoutErr(), bon('ALDI SÜD', 1)] });
  delete E.deps.timeoutRetryDelays;
  const r = await E.up('a.pdf');
  assert.deepEqual([r.error, E.calls.extract], ['GEMINI_UNAVAILABLE (GEMINI_TIMEOUT)', 1]);
});

test('Schlüssel-Kette: Zeitlimit → einmal direkt zum letzten (bezahlten) Schlüssel, nicht alle durch', async () => {
  const tried = [];
  const send = async (model, body, key) => { tried.push(key); throw Object.assign(new Error('t'), { code: 'GEMINI_TIMEOUT' }); };
  await assert.rejects(P.requestWithKeys('m', {}, ['k1', 'k2', 'k3', 'k4'], Date.now, Infinity, send), e => e.code === 'GEMINI_TIMEOUT');
  assert.deepEqual(tried, ['k1', 'k4']);
  const ok = [];
  const res = await P.requestWithKeys('m', {}, ['k1', 'k2', 'k3', 'k4'], Date.now, Infinity, async (m, b, key) => { ok.push(key); if (key === 'k1') throw Object.assign(new Error('t'), { code: 'GEMINI_TIMEOUT' }); return 'fine'; });
  assert.deepEqual([res, ok], ['fine', ['k1', 'k4']]);
});

test('Schlüssel-Kette: Limit 429 wechselt weiter wie bisher; Zeitbudget leer → sofort Zeitlimit', async () => {
  const tried = [];
  const res = await P.requestWithKeys('m429', {}, ['a', 'b', 'c'], Date.now, Infinity, async (m, b, key) => { tried.push(key); if (key !== 'c') throw Object.assign(new Error('l'), { status: 429 }); return 'ok'; });
  assert.deepEqual([res, tried], ['ok', ['a', 'b', 'c']]);
  P._keyCooldown.clear();
  let t = 0;
  await assert.rejects(P.requestWithKeys('m', {}, ['a'], () => 1000, 3000, async () => { t++; return 'x'; }), e => e.code === 'GEMINI_TIMEOUT' && e.budget);
  assert.equal(t, 0);
});

test('Zeitbudget über beide Modelle: hängender Beleg dauert höchstens das Budget', async () => {
  const saved = { b: process.env.NARA_INVOICE_BUDGET_MS, t: process.env.NARA_GEMINI_TIMEOUT_MS, k: process.env.GEMINI_API_KEY };
  process.env.NARA_INVOICE_BUDGET_MS = '10000'; process.env.NARA_GEMINI_TIMEOUT_MS = '6000'; process.env.GEMINI_API_KEY = 'kk';
  const realFetch = global.fetch; let calls = 0;
  global.fetch = (url, opt) => { calls++; return new Promise((_, rej) => opt.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })))); };
  const t0 = Date.now();
  try { await assert.rejects(P.extract({ files: ['AAAA'], mimeTypes: ['application/pdf'] }), e => e.code === 'GEMINI_UNAVAILABLE'); }
  finally { global.fetch = realFetch; for (const [k, v] of [['NARA_INVOICE_BUDGET_MS', saved.b], ['NARA_GEMINI_TIMEOUT_MS', saved.t], ['GEMINI_API_KEY', saved.k]]) { if (v == null) delete process.env[k]; else process.env[k] = v; } }
  const ms = Date.now() - t0;
  assert.ok(ms < 12000, 'dauerte ' + ms + ' ms');
  assert.ok(calls <= 2, 'Aufrufe: ' + calls);
});

test('Zeitlimit beim Lesen → einmal wiederholen, dann klappt es', async () => {
  const E = env({ extract: [timeoutErr(), bon('ALDI SÜD', 62.73)] });
  const r = await E.up('Rechnung_20261201_0019.pdf');
  assert.deepEqual([r.status, r.error, E.calls.extract, r.summary.totalAmount], ['ROUTED', null, 2, 62.73]);
});

test('zweimal Zeitlimit → Fehler sichtbar; «Neu lesen» liest ohne neue Einstufung, alter Entwurf storniert', async () => {
  const E = env({ cls: { docType: 'PURCHASE_INVOICE', confidence: 0.95, supplierName: 'ALDI SÜD' }, extract: [timeoutErr(), timeoutErr()] });
  const r = await E.up('Rechnung_20261201_0019.pdf');
  assert.equal(r.status, 'ROUTED'); assert.equal(r.error, 'GEMINI_UNAVAILABLE (GEMINI_TIMEOUT)'); assert.equal(E.calls.extract, 2);
  // kein Entwurf ohne Daten, nur Beleg-Mappe
  assert.equal(r.target.kind, 'DOCUMENT');
  E.deps.extractInvoice = async () => { E.calls.extract++; return bon('ALDI SÜD', 62.73); };
  const rr = DR.reread(r.id, 'Chef', E.deps);
  assert.equal(rr.status, 200); await DR.kick(E.deps);
  const x = E.data.documentInbox.find(q => q.id === r.id);
  assert.deepEqual([x.status, x.error, x.summary.totalAmount, E.calls.classify], ['ROUTED', null, 62.73, 1]);
  assert.ok(E.data.documents.some(d => d.superseded), 'alte Mappe bleibt (superseded), nichts gelöscht');
  assert.ok(E.data.auditEvents.some(e => e.type === 'DOCUMENT_REREAD'));
});

test('«Neu lesen» mit vorhandenem Entwurf → Entwurf CANCELLED (REREAD), nicht gelöscht', async () => {
  const E = env({ extract: [bon('Kaufland', 10), bon('Kaufland', 12.5)] });
  const r = await E.up('x.pdf');
  assert.equal(DR.reread(r.id, 'Chef', E.deps).status, 200); await DR.kick(E.deps);
  assert.deepEqual(E.data.invoices.map(i => [i.status, i.cancelReason || null, i.totalAmount]), [['CANCELLED', 'REREAD', 10], ['DRAFT', null, 12.5]]);
});

test('«Neu lesen» gesperrt: Teil einer Bon-Seite, freigegeben, Kontoauszug', async () => {
  const E = env({ cls: { docType: 'PURCHASE_INVOICE', confidence: 0.9, receiptCount: 2 }, receipts: [bon('A', 1), bon('B', 2)] });
  const p = await E.up('scan.pdf');
  const kid = E.data.documentInbox.find(x => x.receiptOf === p.id);
  assert.equal(DR.reread(kid.id, 'Chef', E.deps).body.code, 'RECEIPT_PART');
  assert.equal(DR.reread(p.id, 'Chef', E.deps).body.code, 'SPLIT');
  await DR.approve(kid.id, 'Chef', E.deps);
  assert.equal(DR.reread(kid.id, 'Chef', E.deps).body.code, 'ALREADY_APPROVED');
  E.data.documentInbox.push({ id: 'bank1', status: 'ROUTED', target: { kind: 'BANK_PREVIEW', id: 'b' }, classification: { type: 'BANK_STATEMENT' } });
  assert.equal(DR.reread('bank1', 'Chef', E.deps).body.code, 'NOT_AN_INVOICE');
});

test('Einstufung: receiptCount aus der KI, Mehrfach-Bon auch am Namen erkennbar; Tankstellen = Fahrzeug', () => {
  assert.equal(DR.normalizeAi({ docType: 'PURCHASE_INVOICE', confidence: 0.9, receiptCount: 3 }).receiptCount, 3);
  assert.equal(DR.normalizeAi({ docType: 'PURCHASE_INVOICE', confidence: 0.9, receiptCount: 1 }).receiptCount, undefined);
  assert.equal(DR.decide(null, DR.normalizeAi({ docType: 'PURCHASE_INVOICE', confidence: 0.9, receiptCount: 2 })).receiptCount, 2);
  assert.equal(DR.multiReceipt({ supplierName: 'Albert Heijn / Jet Tankstelle' }), true);
  assert.equal(DR.multiReceipt({ supplierName: 'Multiple (Erciyes Markt, Shell, Kaufland)' }), true);
  assert.equal(DR.multiReceipt({ supplierName: 'Haus der Gewürze' }), false);
  for (const n of ['JET', 'Shell', 'Aral', 'Circle K', 'Jet Tankstelle 459']) assert.equal(DR.expenseOf(n), 'VEHICLE', n);
  assert.equal(DR.expenseOf('Kaufland'), null);
});

test('Bon-Leser (Provider): mehrere Bons → Rechnungs-Form je Bon, leere Einträge raus', async () => {
  const payload = { candidates: [{ content: { parts: [{ text: JSON.stringify({ receipts: [
    { supplierName: 'Kaufland', receiptKind: 'GOODS', invoiceDate: '2026-11-04', grossAmount: 23.4, lines: [{ originalDescription: 'Milch', quantity: 2, unitPrice: 1.1, lineTotal: 2.2, vatRate: 7 }] },
    { supplierName: 'Jet', receiptKind: 'FUEL', grossAmount: 20.01, lines: [] },
    { supplierName: '', receiptKind: 'OTHER', grossAmount: null } ] }) }] } }] };
  let seen = null;
  const out = await P.extractReceipts({ files: ['AAAA'], mimeTypes: ['application/pdf'] }, { keys: ['k'], request: async (model, body) => { seen = { model, body }; return payload; } });
  assert.equal(out.length, 2);
  assert.deepEqual(out.map(x => [x.supplierName, x.grossAmount, x.receiptKind, x.lines.length]), [['Kaufland', 23.4, 'GOODS', 1], ['Jet', 20.01, 'FUEL', 0]]);
  assert.equal(out[0].lines[0].vatRate, 7);
  assert.ok(seen.body.generationConfig.responseSchema.properties.receipts);
});

test('Lesefehler aus November (Karan 2021, Handelshof Netto/MwSt) werden nicht still übernommen', async () => {
  // Karan 89066: Jahr als 2021 gelesen → 2021 nie still übernommen; Entwurf schlägt 2026-11-21 vor und warnt (Inhaber bestätigt)
  assert.equal(DR.plausibleDay('2021-11-21', '2026-12-03'), '');
  const E = env({ extract: [{ ...bon('KARAN Handels GmbH', 120, 'GOODS', '2021-11-21'), invoiceNumber: '89066' },
    { ...bon('Handelshof Köln', 274.26), invoiceNumber: '0760234', netAmount: 249.35, vatAmount: 30.5 }] });
  const karan = await E.up('karan.pdf');
  const ki = E.data.invoices.find(i => i.invoiceNumber === '89066');
  assert.equal(ki.invoiceDate, '2026-11-21'); assert.match(karan.error, /Datum prüfen: Jahr gelesen 2021-11-21/);
  const hh = await E.up('handelshof.pdf');
  assert.equal((await DR.approve(hh.id, 'Chef', E.deps)).body.error, 'NET_VAT_MISMATCH');
});
