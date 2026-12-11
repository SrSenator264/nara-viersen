'use strict';
// «Alle Abrechnungen» (statements.html): Ordnung nach Monat/Plattform, fehlende Zeiträume, Originaldatei nur für den Inhaber
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { spawn } = require('node:child_process');
const { stopServer } = require('./helpers/stop-server.js');
const SO = require('../statements-overview.js'), A = require('../auth.js');
const root = path.resolve(__dirname, '..'), read = f => fs.readFileSync(path.join(root, f), 'utf8');

const st = (id, platform, periodFrom, periodTo, x = {}) => ({ id, platform, documentKind: 'SETTLEMENT', periodFrom, periodTo, createdAt: (periodTo || '2026-11-01') + 'T10:00:00Z', ...x });
const weeks = [['2026-11-01', '2026-11-07'], ['2026-11-08', '2026-11-14'], ['2026-11-15', '2026-11-21'], ['2026-11-22', '2026-11-28']];
const smashed = () => weeks.map(([a, b], i) => st('js' + i, 'JUST_VIRTUAL', a, b));
const monthOf = (r, m) => r.months.find(x => x.month === m), platOf = (r, m, p) => (monthOf(r, m) || { platforms: [] }).platforms.find(x => x.platform === p);

test('Ordnung: neuester Monat zuerst, je Plattform, neueste Abrechnung oben; Beträge bleiben, fehlende Werte null', () => {
  const r = SO.build({ platformStatements: [...smashed(), st('l1', 'LIEFERANDO', '2026-11-22', '2026-11-28', { grossCents: 1000, commissionGrossCents: 300, otherFeesCents: 20, payoutCents: 680 }), st('o1', 'LIEFERANDO', '2026-10-04', '2026-10-10')] }, { today: '2026-11-30' });
  assert.deepEqual(r.months.map(m => m.month), ['2026-11', '2026-10']);
  assert.deepEqual(monthOf(r, '2026-11').platforms.map(p => p.platform), ['JUST_VIRTUAL', 'LIEFERANDO']);
  assert.deepEqual(platOf(r, '2026-11', 'JUST_VIRTUAL').statements.map(s => s.id), ['js3', 'js2', 'js1', 'js0']);
  const l = platOf(r, '2026-11', 'LIEFERANDO').statements[0];
  assert.deepEqual([l.grossCents, l.feesCents, l.payoutCents], [1000, 320, 680]);
  assert.equal(platOf(r, '2026-10', 'LIEFERANDO').statements[0].feesCents, null, 'unbekannt ist nicht 0');
});

test('Fehlende Woche: Just Smashed 29.11.–05.12. ist ab 15.12. rot (kommt 9 Tage nach Wochenende) und steht in beiden Monaten', () => {
  const r = SO.build({ platformStatements: smashed() }, { today: '2026-12-15' });
  assert.deepEqual(r.missing, [{ platform: 'JUST_VIRTUAL', from: '2026-11-29', to: '2026-12-05' }]);
  assert.equal(platOf(r, '2026-11', 'JUST_VIRTUAL').missing.length, 1); assert.equal(platOf(r, '2026-12', 'JUST_VIRTUAL').missing.length, 1);
  assert.deepEqual(platOf(r, '2026-12', 'JUST_VIRTUAL').next, { from: '2026-12-06', to: '2026-12-12', expectedBy: '2026-12-22' });
});

test('Noch nicht fällig ist nicht rot: laufende Woche, halber Monat bei LANCH', () => {
  assert.deepEqual(SO.build({ platformStatements: smashed() }, { today: '2026-12-14' }).missing, []);
  const lf = weeks.map(([a, b], i) => st('lf' + i, 'LIEFERANDO', a, b)); assert.equal(SO.gaps(lf, '2026-12-09').missing.length, 0); assert.equal(SO.gaps(lf, '2026-12-10').missing.length, 1);
  const lanch = [st('a', 'LANCH', '2026-11-01', '2026-11-15'), st('b', 'LANCH', '2026-11-16', '2026-11-30')];
  const g = SO.gaps(lanch, '2026-12-11');
  assert.deepEqual(g.missing, []); assert.deepEqual(g.next, { from: '2026-12-01', to: '2026-12-15', expectedBy: '2026-12-25' });
  assert.deepEqual(SO.gaps(lanch, '2026-12-25').missing, [{ from: '2026-12-01', to: '2026-12-15' }]);
});

test('Lücke mittendrin ist immer rot; Monatsbericht deckt die Tage ab; Dokument der Art OTHER nicht', () => {
  const l = smashed(); l.splice(1, 1);
  assert.deepEqual(SO.gaps(l, '2026-11-30').missing, [{ from: '2026-11-08', to: '2026-11-14' }]);
  assert.deepEqual(SO.gaps([...l, st('x', 'JUST_VIRTUAL', '2026-11-08', '2026-11-14', { documentKind: 'OTHER' })], '2026-11-30').missing.length, 1);
  assert.deepEqual(SO.gaps([...l, st('m', 'JUST_VIRTUAL', '2026-11-01', '2026-11-30', { documentKind: 'MONTHLY_SUMMARY' })], '2026-12-01').missing, []);
});

test('Ruhende Plattform: nach 60 Tagen ein Hinweis statt roter Wochen ohne Ende', () => {
  const r = SO.build({ platformStatements: smashed() }, { today: '2027-03-01' });
  assert.deepEqual(r.missing, []); assert.deepEqual(r.stale, [{ platform: 'JUST_VIRTUAL', since: '2026-11-28' }]);
});

test('Wartet im Eingang: sichtbar als «wartet», zählt nicht als fehlend; Abgelehntes erscheint nicht', () => {
  const pin = status => ({ platformStatements: smashed(), platformInbox: [{ id: 'pin_1', status, file: 'platforms/pin_1.pdf', createdAt: '2026-12-08T10:00:00Z', items: [{ statement: st(undefined, 'JUST_VIRTUAL', '2026-11-29', '2026-12-05') }] }] });
  const r = SO.build(pin('PENDING_APPROVAL'), { today: '2026-12-15' });
  assert.deepEqual(r.missing, []); assert.equal(platOf(r, '2026-12', 'JUST_VIRTUAL').statements[0].pending, true); assert.equal(platOf(r, '2026-12', 'JUST_VIRTUAL').statements[0].id, 'pin_1');
  assert.equal(SO.build(pin('REJECTED'), { today: '2026-12-15' }).missing.length, 1);
});

test('Grenzfälle: zwei Monate, doppelt, ohne Zeitraum, ohne Datei, kaputtes Datum, leere Daten', () => {
  const r = SO.build({ platformStatements: [st('a', 'LIEFERANDO', '2026-10-25', '2026-11-01'), st('b', 'LIEFERANDO', '2026-10-25', '2026-11-01', { createdAt: '2026-12-01T10:00:00Z' }),
    st('c', 'UBER_EATS', null, null, { documentDate: '2026-11-03' }), st('d', 'UBER_EATS', '2026-11-40', '2026-11-41', { createdAt: '2026-11-05T10:00:00Z' })] }, { today: '2026-11-03' });
  const oct = platOf(r, '2026-10', 'LIEFERANDO').statements, nov = platOf(r, '2026-11', 'LIEFERANDO').statements;
  assert.equal(oct.length, 2); assert.equal(nov.length, 2); assert.ok(nov.every(s => s.twoMonths));
  assert.deepEqual(nov.map(s => [s.id, s.duplicate]).sort(), [['a', false], ['b', true]]);
  assert.deepEqual(platOf(r, '2026-11', 'UBER_EATS').statements.map(s => [s.id, s.pages]).sort(), [['c', 0], ['d', 0]]);
  assert.deepEqual(SO.build({}, { today: '2026-12-11' }), { months: [], missing: [], stale: [] });
});

test('Bank: Auszug mit Datei, Qonto ohne Datei, CSV getrennt; ignorierte/ersetzte Auszüge weg', () => {
  const doc = (id, x) => ({ id, type: 'BANK_STATEMENT', pageFiles: [id + '.pdf'], originalFilenames: [id + '-wise.pdf'], createdAt: '2026-12-02T10:00:00Z', ...x });
  const tx = (date, amountCents, x) => ({ id: date + amountCents, date, amountCents, ...x });
  const r = SO.build({ documents: [doc('w1', { bankName: 'Wise', periodFrom: '2026-11-01', periodTo: '2026-11-30' }), doc('w2', { bankName: 'Wise', periodFrom: '2026-11-01', periodTo: '2026-11-30', createdAt: '2026-12-03T10:00:00Z' }),
    doc('gone', { superseded: true }), doc('ign', { routedFrom: 'in1' }), doc('csv'), { id: 'inv', type: 'INVOICE', pageFiles: ['inv.pdf'] }],
  documentInbox: [{ id: 'in1', status: 'DISMISSED', target: { id: 'ign' } }],
  bankTransactions: [tx('2026-11-05', -5000, { sourceDocumentId: 'w1' }), tx('2026-11-06', 9000, { source: 'QONTO' }), tx('2026-11-07', -2000, { source: 'QONTO' }), tx('2026-11-08', -100), tx('2026-10-09', -300, { sourceDocumentId: 'csv' })] }, { today: '2026-12-11' });
  const nov = monthOf(r, '2026-11').bank;
  assert.deepEqual(nov.statements.map(s => [s.id, s.count, s.duplicate]), [['w1', 1, false], ['w2', 0, true]]);
  assert.deepEqual(nov.auto, [{ source: 'QONTO', count: 2, inCents: 9000, outCents: 2000 }, { source: 'OTHER', count: 1, inCents: 0, outCents: 100 }]);
  assert.equal(monthOf(r, '2026-10').bank.statements[0].id, 'csv', 'ohne Zeitraum → Monat der Buchungen');
  assert.ok(!JSON.stringify(r).match(/"(gone|ign|inv)"/));
});

test('Bank: leere Kopie desselben Auszugs verschwindet, der mit Buchungen bleibt ohne Warnung; sonst verschwindet nichts', () => {
  const doc = (id, x) => ({ id, type: 'BANK_STATEMENT', pageFiles: [id + '.pdf'], originalFilenames: ['wise_EUR.pdf'], bankName: 'Wise', periodFrom: '2026-10-01', periodTo: '2026-10-31', createdAt: '2026-11-25T10:00:00Z', ...x });
  const show = (documents, withTx) => { const d = { documents, bankTransactions: withTx.map((id, i) => ({ id: 't' + i, date: '2026-10-05', amountCents: -100, sourceDocumentId: id })) }, before = JSON.stringify(d); const r = monthOf(SO.build(d, { today: '2026-12-11' }), '2026-10').bank; assert.equal(JSON.stringify(d), before); return r.statements.map(s => [s.id, s.count, s.duplicate]); };
  const full = doc('full', { createdAt: '2026-11-26T10:00:00Z' });
  assert.deepEqual(show([doc('leer'), full], ['full']), [['full', 1, false]]);
  assert.deepEqual(show([full, doc('leer', { createdAt: '2026-11-27T10:00:00Z' })], ['full']), [['full', 1, false]], 'Reihenfolge egal');
  assert.deepEqual(show([doc('leer')], []), [['leer', 0, false]], 'leer ohne zweite Kopie bleibt');
  assert.deepEqual(show([doc('leer'), full], []).length, 2, 'beide leer → beide bleiben');
  assert.deepEqual(show([doc('a'), full], ['a', 'full']).length, 2, 'beide mit Buchungen → beide bleiben');
  assert.deepEqual(show([doc('usd', { originalFilenames: ['wise_USD.pdf'] }), full], ['full']).length, 2, 'anderes Konto, gleicher Zeitraum → bleibt');
  assert.deepEqual(show([doc('nov', { periodTo: '2026-10-30' }), full], ['full']).length, 2, 'anderer Zeitraum → bleibt');
});

test('Uber-Woche ohne Datei öffnet den Monatsbericht des Auszahlungsmonats; eigene Datei geht vor; ohne Bericht kein Knopf', () => {
  const mon = (id, a, b, x) => st(id, 'UBER_EATS', a, b, { documentKind: 'MONTHLY_SUMMARY', documentFile: id + '.pdf', ...x });
  const d = { platformStatements: [st('w1', 'UBER_EATS', '2026-09-28', '2026-10-04'), st('w2', 'UBER_EATS', '2026-10-19', '2026-10-25'), st('w3', 'UBER_EATS', '2026-10-26', '2026-11-01'), st('own', 'UBER_EATS', '2026-10-05', '2026-10-11', { documentFile: 'own.pdf' }),
    st('sep', 'UBER_EATS', '2026-09-14', '2026-09-20'), st('dez', 'UBER_EATS', '2026-11-30', '2026-12-06'), st('lf', 'LIEFERANDO', '2026-10-19', '2026-10-25'), st('leer', 'UBER_EATS', null, null),
    mon('okt', '2026-10-01', '2026-10-31'), mon('nov', '2026-11-01', '2026-11-30'), mon('dezOhne', '2026-12-01', '2026-12-31', { documentFile: undefined })] };
  const f = id => SO.filesOf(d, id);
  assert.deepEqual([f('w1'), f('w2'), f('w3'), f('own')], [['okt.pdf'], ['okt.pdf'], ['nov.pdf'], ['own.pdf']]);
  for (const id of ['sep', 'dez', 'lf', 'leer', 'dezOhne']) assert.deepEqual(f(id), [], id);
});

test('fileFor: Plattform, Eingang, Bank; nie andere Belege und nie außerhalb von documents/', t => {
  const docs = fs.mkdtempSync(path.join(os.tmpdir(), 'nara-so-')); t.after(() => fs.rmSync(docs, { recursive: true, force: true }));
  fs.mkdirSync(path.join(docs, 'platforms')); fs.writeFileSync(path.join(docs, 'platforms/p.pdf'), 'PDF'); fs.writeFileSync(path.join(docs, 'platforms/u.csv'), 'CSV'); fs.writeFileSync(path.join(docs, 'b1.pdf'), 'B1'); fs.writeFileSync(path.join(docs, 'b2.png'), 'B2'); fs.writeFileSync(path.join(docs, 'inv.pdf'), 'INV');
  const d = { platformStatements: [st('s1', 'LANCH', '2026-11-01', '2026-11-15', { documentFile: 'platforms/p.pdf' }), st('s2', 'UBER_EATS', '2026-11-01', '2026-11-07', { documentId: 'pin' }), st('s3', 'WOLT', '2026-11-01', '2026-11-07', { documentFile: '../../secret.pdf' }), st('s4', 'WOLT', '2026-11-08', '2026-11-14', { documentFile: 'platforms/weg.pdf' }), st('s5', 'WOLT', '2026-11-15', '2026-11-21', { documentId: 'inv' })],
    platformInbox: [{ id: 'pin', file: 'platforms/u.csv' }], documents: [{ id: 'bank', type: 'BANK_STATEMENT', pageFiles: ['b1.pdf', 'b2.png'] }, { id: 'inv', type: 'INVOICE', pageFiles: ['inv.pdf'] }] };
  const body = (id, p) => { const f = SO.fileFor(d, id, docs, p); return f && [fs.readFileSync(f.abs, 'utf8'), f.type]; };
  assert.deepEqual(body('s1'), ['PDF', 'application/pdf']); assert.deepEqual(body('s2'), ['CSV', 'text/plain; charset=utf-8']);
  assert.deepEqual(body('bank', 2), ['B2', 'image/png']); assert.equal(body('bank', 3), null);
  for (const id of ['s3', 's4', 's5', 'inv', 'nope', '']) assert.equal(body(id), null, id);
  const r = SO.build(d, { today: '2026-11-30', docsDir: docs });
  assert.equal(platOf(r, '2026-11', 'LANCH').statements[0].pages, 1); assert.ok(platOf(r, '2026-11', 'WOLT').statements.every(s => s.pages === 0), 'fehlende Datei → kein Knopf');
});

test('Von Hand gespeichert: Original aus dem Plattform-Eingang über die Nummer; mehrdeutig oder fremd → keine Datei; Daten unverändert', () => {
  const pin = (platform, filename, x) => ({ id: filename, platform, filename, file: 'platforms/' + filename, sha256: filename, status: 'NEEDS_REVIEW', items: [], ...x });
  const lf = [['368570932', '2026-11-29', '2026-12-05'], ['367661752', '2026-11-22', '2026-11-28'], ['366761372', '2026-11-15', '2026-11-21'], ['365864032', '2026-11-08', '2026-11-14'], ['364967282', '2026-11-01', '2026-11-07']];
  const s = (id, platform, invoiceNumber) => st(id, platform, '2026-11-01', '2026-11-15', { invoiceNumber });
  const d = { platformStatements: [...lf.map(([no, a, b]) => st('lf' + no, 'LIEFERANDO', a, b, { invoiceNumber: no })), s('lg', 'LANCH', '67_26-11-1G'), s('lr', 'LANCH', '67_26-11-1R-A'),
    s('part', 'LIEFERANDO', '6857093'), s('other', 'JUST_VIRTUAL', '368570932'), s('two', 'LIEFERANDO', '111222333'), s('same', 'LIEFERANDO', '444555666'), s('rej', 'LIEFERANDO', '777888999'), s('none', 'UBER_EATS', null), s('l3', 'LANCH', '67_26-12-1G')],
  platformInbox: [...lf.map(([no, a, b]) => pin('LIEFERANDO', `Lieferando_Rechnung_${no}_${a}_${b}.pdf`)), pin('LANCH', 'LANCH_Gutschrift_26-11-1.pdf'), pin('LANCH', 'LANCH_Rechnung_26-11-1.pdf'), pin('LANCH', 'LANCH_Gutschrift_26-11-2.pdf'),
    pin('LIEFERANDO', 'a_111222333.pdf'), pin('LIEFERANDO', 'b_111222333.pdf'), pin('LIEFERANDO', 'c_444555666.pdf', { sha256: 'x' }), pin('LIEFERANDO', 'd_444555666.pdf', { sha256: 'x' }), pin('LIEFERANDO', 'e_777888999.pdf', { status: 'REJECTED' })] };
  const before = JSON.stringify(d), f = id => SO.filesOf(d, id);
  for (const [no, a, b] of lf) assert.deepEqual(f('lf' + no), [`platforms/Lieferando_Rechnung_${no}_${a}_${b}.pdf`]);
  assert.deepEqual(f('lg'), ['platforms/LANCH_Gutschrift_26-11-1.pdf']); assert.deepEqual(f('lr'), ['platforms/LANCH_Rechnung_26-11-1.pdf']);
  assert.equal(f('same').length, 1, 'zweimal dieselbe Datei ist eindeutig');
  for (const id of ['part', 'other', 'two', 'rej', 'none', 'l3']) assert.deepEqual(f(id), [], id);
  SO.build(d, { today: '2026-12-11' }); assert.equal(JSON.stringify(d), before);
  // Uber: keine Nummer im Dateinamen, aber beim Hochladen als genau diese Abrechnung erkannt
  const u = { platformStatements: [st('ub', 'UBER_EATS', '2026-11-01', '2026-11-30', { invoiceNumber: '#0E0A7C3F', documentKind: 'MONTHLY_SUMMARY' })], platformInbox: [pin('UBER_EATS', 'Nov 2026_IU GENE.pdf', { status: 'DUPLICATE', items: [{ statement: {}, duplicateOf: 'ub' }] }), pin('UBER_EATS', 'Okt 2026_IU GENE.pdf')] };
  assert.deepEqual(SO.filesOf(u, 'ub'), ['platforms/Nov 2026_IU GENE.pdf']);
  u.platformInbox[0].items[0].duplicateOf = 'anders'; assert.deepEqual(SO.filesOf(u, 'ub'), []);
});

test('Seite: freigegeben,dreisprachig, verlinkt aus Buchhaltung und Bank; Servermodul nicht öffentlich', () => {
  assert.deepEqual(A.PAGE_ROLES['statements.html'], A.ACCT); assert.deepEqual(A.policyFor('GET', '/api/accounting/statements'), A.ACCT);
  assert.equal(A.staticAllowed('statements-overview.js'), false);
  assert.ok((read('accounting-home.html').match(/statements\.html/g) || []).length >= 3); assert.match(read('banking.html'), /href="statements\.html"/);
});

// Route mit echtem Server: Übersicht für die Buchhaltung, Datei nur für den Inhaber
test('Route: Inhaber öffnet die Datei, Buchhalter sieht nur die Liste, ohne Anmeldung nichts', async t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nara-stm-')), port = require('./helpers/free-port.js').freePort(), base = `http://127.0.0.1:${port}`;
  const SKIP = new Set(['.git', 'data', 'node_modules', 'logs', '.env', 'dist', 'tse-sdk', 'nara-worker-deploy-archive-backup-20261007']);
  fs.cpSync(root, tmp, { recursive: true, filter: s => !SKIP.has(path.basename(s)) && !/\.(backup|mvp-backup)/.test(s) });
  fs.mkdirSync(path.join(tmp, 'data')); fs.writeFileSync(path.join(tmp, '.env'), '');
  const proc = spawn(process.execPath, ['server.js'], { cwd: tmp, env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', NARA_SERVICE_KEY: '', NARA_MANAGER_KEY: '', NARA_NO_MONITOR: '1', ANTHROPIC_API_KEY: '', GEMINI_API_KEY: '' }, stdio: 'ignore' });
  t.after(() => stopServer(proc, tmp));
  const call = async (method, url, body, cookie) => { const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined }); const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch { /* Datei */ } const sc = r.headers.get('set-cookie'); return { status: r.status, text, json, type: r.headers.get('content-type'), cookie: sc ? sc.split(';')[0] : null }; };
  for (let i = 0; i < 60; i++) { try { await fetch(base + '/api/auth/me'); break; } catch { await new Promise(r => setTimeout(r, 150)); } }
  const owner = (await call('POST', '/api/auth/bootstrap', { name: 'Chef', pin: '739402' })).cookie;
  const staff = await call('POST', '/api/auth/staff', { name: 'Buch', role: 'ACCOUNTANT', pin: '482916' }, owner); assert.equal(staff.status, 200);
  const acct = (await call('POST', '/api/auth/login', { employeeId: staff.json.id, pin: '482916' })).cookie; assert.ok(acct);
  const up = await call('POST', '/api/accounting/bank-pdf', { filename: 'wise.pdf', mime: 'application/pdf', data: Buffer.from('%PDF-1.4 test').toString('base64') }, owner); assert.equal(up.status, 201, up.text);
  const id = up.json.document.id, file = '/api/accounting/statements/file?id=' + id;

  const l = await call('GET', '/api/accounting/statements', null, owner);
  assert.equal(l.status, 200); assert.equal(l.json.canOpen, true); assert.equal(l.json.months[0].bank.statements[0].id, id); assert.equal(l.json.months[0].bank.statements[0].pages, 1);
  const f = await call('GET', file, null, owner); assert.equal(f.status, 200); assert.equal(f.type, 'application/pdf'); assert.equal(f.text, '%PDF-1.4 test');
  assert.equal((await call('GET', '/api/accounting/statements/file?id=nope', null, owner)).status, 404);
  const la = await call('GET', '/api/accounting/statements', null, acct); assert.equal(la.status, 200); assert.equal(la.json.canOpen, false);
  assert.equal((await call('GET', file, null, acct)).status, 403);
  assert.equal((await call('GET', file)).status, 401); assert.equal((await call('GET', '/api/accounting/statements')).status, 401);
});
