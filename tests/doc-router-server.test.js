'use strict';
// Beleg-Router mit echtem Server + gefälschtem Claude (ANTHROPIC_BASE_URL): Einkauf, Ausgabe, Plattform, Bank, unklar → Typ wählen,
// Freigabe per Klick, Rechte (401/403), nichts wird ohne Freigabe gebucht.
const test = require('node:test'), assert = require('node:assert/strict');
const { stopServer } = require('./helpers/stop-server.js');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http'), { spawn } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const SKIP = new Set(['.git', 'data', 'node_modules', 'logs', '.env', 'dist', 'tse-sdk', 'nara-worker-deploy-archive-backup-20261007']);
const INV = { supplierName: 'Meledi GmbH', customerNumber: null, invoiceNumber: 'RE-7', invoiceDate: '2026-11-10', deliveryDate: null, netAmount: 100, vatAmount: 7, grossAmount: 107, currency: 'EUR',
  lines: [{ supplierArticleCode: 'T1', originalDescription: 'Tomaten', suggestedInventoryName: 'Tomaten', quantity: 2, packageUnit: 'Karton', packageContent: 5000, packageContentUnit: 'g', unitPrice: 50, lineTotal: 100, vatRate: 7 }] };
const EXP = { ...INV, supplierName: 'Telekom Deutschland GmbH', invoiceNumber: 'T-55', netAmount: 42.01, vatAmount: 7.98, grossAmount: 49.99, lines: [{ supplierArticleCode: null, originalDescription: 'MagentaZuhause Internet November', suggestedInventoryName: 'Internet', quantity: 1, packageUnit: null, packageContent: null, packageContentUnit: null, unitPrice: 42.01, lineTotal: 42.01, vatRate: 19 }] };
const CLASS = { 'scan-ware.pdf': { docType: 'PURCHASE_INVOICE', confidence: 0.93 }, 'scan-telekom.pdf': { docType: 'EXPENSE', expenseCategory: 'TELECOM', confidence: 0.9 }, 'wolt.pdf': { docType: 'PLATFORM_STATEMENT', platform: 'WOLT', confidence: 0.9 }, 'foto.jpg': { docType: 'OTHER', confidence: 0.2 } };

test('Beleg-Router: hochladen → sortiert → Entwurf; Freigabe per Klick; Rechte', async t => {
  const ai = http.createServer((req, res) => {
    let b = ''; req.on('data', c => { b += c; }); req.on('end', () => {
      const body = JSON.parse(b || '{}'), tool = body.tool_choice && body.tool_choice.name, text = JSON.stringify(body.messages || []);
      let input = {};
      if (tool === 'classify_document') { const f = Object.keys(CLASS).find(k => text.includes('Dateiname: ' + k)); input = f ? CLASS[f] : { docType: 'OTHER', confidence: 0.1 }; }
      else if (tool === 'save_invoice') { // Dateiinhalt dekodieren (base64 hängt von der Position ab) — sonst bekäme Telekom die Ware-Rechnung RE-7 (= echte Doppelte)
        const raw = (body.messages || []).flatMap(m => m.content || []).map(c => c.source && c.source.data ? Buffer.from(c.source.data, 'base64').toString('latin1') : '').join(' ');
        input = raw.includes('TELEKOM') ? EXP : raw.includes('jpgdata') ? { ...INV, invoiceNumber: 'FOTO-1' } : INV; // Foto = eigene Rechnung (sonst echte Doppelte zu RE-7)
      }
      else if (tool === 'save_statement') input = { bankName: 'Qonto', periodFrom: '2026-11-01', periodTo: '2026-11-30', transactions: [{ date: '2026-11-05', amount: -900, description: 'Miete Dezember' }, { date: '2026-11-06', amount: 346.56, description: 'LANCH GmbH' }] };
      else if (tool === 'save_platform_statement') input = { platform: 'WOLT', documentKind: 'SETTLEMENT', periodFrom: '2026-11-01', periodTo: '2026-11-07', grossSales: 500, payout: 380 };
      res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ content: [{ type: 'tool_use', name: tool, input }] }));
    });
  });
  await new Promise(r => ai.listen(0, '127.0.0.1', r));
  t.after(() => new Promise(r => ai.close(r)));

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nara-dr-srv-'));
  fs.cpSync(root, tmp, { recursive: true, filter: s => !SKIP.has(path.basename(s)) && !/\.(backup|mvp-backup)/.test(s) });
  fs.mkdirSync(path.join(tmp, 'data'));
  fs.writeFileSync(path.join(tmp, '.env'), 'SECRET_KEY=topsecret\n');
  const port = 6400 + Math.floor(Math.random() * 300), base = `http://127.0.0.1:${port}`;
  const proc = spawn(process.execPath, ['server.js'], { cwd: tmp, env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', NARA_SERVICE_KEY: '', NARA_MANAGER_KEY: '', GEMINI_API_KEY: '', QONTO_LOGIN: '', QONTO_SECRET: '', NARA_INVOICE_PROVIDER: '', NARA_NO_MONITOR: '1',
    TELEGRAM_BOT_TOKEN: '', ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_BASE_URL: 'http://127.0.0.1:' + ai.address().port }, stdio: 'ignore' });
  t.after(() => stopServer(proc, tmp));
  for (let i = 0; i < 60; i++) { try { await fetch(base + '/api/auth/me'); break; } catch { await new Promise(r => setTimeout(r, 150)); } }
  const call = async (method, url, body, cookie) => {
    const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch { /* html */ }
    const sc = r.headers.get('set-cookie'); return { status: r.status, json, cookie: sc ? sc.split(';')[0] : null };
  };
  const owner = (await call('POST', '/api/auth/bootstrap', { name: 'Chef', pin: '739402' })).cookie;
  const f = (name, txt) => ({ filename: name, data: Buffer.from(txt).toString('base64') });
  const files = [f('scan-ware.pdf', '%PDF ware'), f('scan-telekom.pdf', '%PDF TELEKOM'), f('wolt.pdf', '%PDF wolt'), f('Kontoauszug November.pdf', '%PDF bank'), f('foto.jpg', 'jpgdata')];

  assert.equal((await call('POST', '/api/doc-router/upload', { files })).status, 401);
  assert.equal((await call('POST', '/api/auth/staff', { name: 'acct', role: 'ACCOUNTANT', pin: '482916' }, owner)).status, 200);
  const emp = (await call('GET', '/api/auth/employees')).json.employees.find(e => e.name === 'acct');
  const acct = (await call('POST', '/api/auth/login', { employeeId: emp.id, pin: '482916' })).cookie;
  assert.equal((await call('POST', '/api/doc-router/upload', { files }, acct)).status, 403);
  assert.equal((await call('GET', '/api/doc-router/inbox', null, acct)).status, 403);

  const up = await call('POST', '/api/doc-router/upload', { files }, owner);
  assert.equal(up.status, 202, JSON.stringify(up.json)); assert.equal(up.json.items.length, 5);
  let inbox;
  for (let i = 0; i < 100; i++) { inbox = (await call('GET', '/api/doc-router/inbox', null, owner)).json; if (!inbox.busy) break; await new Promise(r => setTimeout(r, 150)); }
  const by = n => inbox.items.find(x => x.filename === n);
  assert.deepEqual([by('scan-ware.pdf').classification.type, by('scan-ware.pdf').target.kind], ['PURCHASE_INVOICE', 'INVOICE']);
  assert.deepEqual([by('scan-telekom.pdf').classification.type, by('scan-telekom.pdf').classification.category], ['EXPENSE', 'TELECOM']);
  assert.deepEqual([by('wolt.pdf').classification.type, by('wolt.pdf').target.kind], ['PLATFORM_STATEMENT', 'PLATFORM_INBOX']);
  assert.deepEqual([by('Kontoauszug November.pdf').target.kind, by('Kontoauszug November.pdf').summary.newCount], ['BANK_PREVIEW', 2]);
  assert.equal(by('foto.jpg').status, 'NEEDS_TYPE');

  // vor der Freigabe: alles nur Entwurf
  let data = JSON.parse(fs.readFileSync(path.join(tmp, 'data', 'nara-admin.json'), 'utf8'));
  assert.ok(data.invoices.every(i => i.status === 'DRAFT')); assert.equal(data.invoices.length, 2);
  assert.equal((data.platformStatements || []).length, 0); assert.equal((data.bankTransactions || []).length, 0); assert.equal(data.stockMovements.length, 0);
  assert.equal(data.invoices.find(i => i.category === 'TELECOM').lineItems.length, 0);

  // Freigaben
  for (const n of ['scan-ware.pdf', 'scan-telekom.pdf', 'wolt.pdf', 'Kontoauszug November.pdf']) {
    const a = await call('POST', '/api/doc-router/' + by(n).id + '/approve', {}, owner); assert.equal(a.status, 200, n + ' ' + JSON.stringify(a.json));
  }
  assert.equal((await call('POST', '/api/doc-router/' + by('foto.jpg').id + '/approve', {}, owner)).status, 409);
  data = JSON.parse(fs.readFileSync(path.join(tmp, 'data', 'nara-admin.json'), 'utf8'));
  assert.ok(data.invoices.every(i => i.status === 'APPROVED')); assert.equal(data.stockMovements.length, 0);
  assert.equal(data.platformStatements.length, 1); assert.equal(data.bankTransactions.length, 2);
  assert.ok(data.bankTransactions.every(x => x.status === 'UNMATCHED'));

  // unklar → Inhaber wählt «Ausgabe / Versicherung»
  assert.equal((await call('POST', '/api/doc-router/' + by('foto.jpg').id + '/retype', { type: 'EXPENSE', category: 'INSURANCE' }, owner)).status, 200);
  for (let i = 0; i < 60; i++) { inbox = (await call('GET', '/api/doc-router/inbox', null, owner)).json; if (!inbox.busy) break; await new Promise(r => setTimeout(r, 150)); }
  assert.deepEqual([by('foto.jpg').status, by('foto.jpg').classification.category, by('foto.jpg').classification.by], ['ROUTED', 'INSURANCE', 'OWNER']);
  // gleicher Upload nochmal = Duplikat
  assert.equal((await call('POST', '/api/doc-router/upload', { files: [files[0]] }, owner)).json.items[0].duplicate, true);
  assert.ok(data.auditEvents.filter(e => e.type === 'DOCUMENT_ROUTED').length >= 4);
  // Preis-Hinweise: Endpunkte antworten (Inhalt in tests/price-watch.test.js)
  const pc = await call('POST', '/api/accounting/price-check', { invoice: { supplierId: null, invoiceDate: '2026-11-20', lineItems: [{ code: 'T1', unitPrice: 5 }] } }, owner);
  assert.equal(pc.status, 200); assert.deepEqual(pc.json.alerts, []); assert.equal(pc.json.threshold, 10);
  assert.equal((await call('GET', '/api/accounting/price-alerts', null, owner)).status, 200);
  assert.equal((await call('GET', '/api/accounting/price-alerts')).status, 401);
  // Grenzfälle über die echte Route: > 20 MB → 413, > 10 Dateien → 422; Eingang wächst nicht
  const before = (await call('GET', '/api/doc-router/inbox', null, owner)).json.items.length;
  const huge = await call('POST', '/api/doc-router/upload', { files: [{ filename: 'gross.pdf', data: Buffer.alloc(20 * 1024 * 1024 + 1, 0x41).toString('base64') }] }, owner);
  assert.deepEqual([huge.status, huge.json && huge.json.code], [413, 'FILE_TOO_LARGE']);
  const many = await call('POST', '/api/doc-router/upload', { files: Array.from({ length: 11 }, (_, i) => f('n' + i + '.pdf', '%PDF n' + i)) }, owner);
  assert.deepEqual([many.status, many.json.code], [422, 'TOO_MANY_FILES']);
  assert.equal((await call('GET', '/api/doc-router/inbox', null, owner)).json.items.length, before);
  // Ignorieren: nur der Inhaber; danach nicht mehr im Eingang, Freigegebenes nie
  const fid = by('foto.jpg').id;
  assert.equal((await call('POST', '/api/doc-router/' + fid + '/dismiss', {}, acct)).status, 403);
  assert.equal((await call('POST', '/api/doc-router/' + fid + '/dismiss', {}, owner)).status, 200);
  assert.equal((await call('GET', '/api/doc-router/inbox', null, owner)).json.items.some(x => x.id === fid), false);
  const approvedOne = (await call('GET', '/api/doc-router/inbox', null, owner)).json.items.find(x => x.status === 'APPROVED');
  assert.equal((await call('POST', '/api/doc-router/' + approvedOne.id + '/dismiss', {}, owner)).status, 409);
});
