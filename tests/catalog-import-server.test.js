'use strict';
// Route alte Rechnungen: echter Server + gefälschtes Claude (ANTHROPIC_BASE_URL) — hochladen → lesen → freigeben,
// danach: Bestand unverändert, keine Rechnung, Wareneinsatz (GuV) ignoriert die historischen Preise.
const test = require('node:test'), assert = require('node:assert/strict');
const { stopServer } = require('./helpers/stop-server.js');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http'), { spawn } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const SKIP = new Set(['.git', 'data', 'node_modules', 'logs', '.env', 'dist', 'tse-sdk', 'nara-worker-deploy-archive-backup-20261007']);
const invoice = { supplierName: 'Meledi GmbH', customerNumber: null, invoiceNumber: 'RE-55', invoiceDate: '2025-02-03', deliveryDate: null, netAmount: 30, vatAmount: 2.1, grossAmount: 32.1, currency: 'EUR',
  lines: [{ supplierArticleCode: 'T1', originalDescription: 'Tomaten passiert 2,5kg', suggestedInventoryName: 'Tomaten passiert', quantity: 4, packageUnit: 'Dose', packageContent: 2500, packageContentUnit: 'g', unitPrice: 5, lineTotal: 20, vatRate: 7 },
    { supplierArticleCode: null, originalDescription: 'Pfand', suggestedInventoryName: 'Pfand', quantity: 1, packageUnit: null, packageContent: null, packageContentUnit: null, unitPrice: 10, lineTotal: 10, vatRate: 7 }] };

test('alte Rechnungen: nur Inhaber, Stapel lesen, freigeben, Bestand/Rechnungen/GuV unverändert', async t => {
  let aiCalls = 0;
  const ai = http.createServer((req, res) => {
    let b = ''; req.on('data', c => { b += c; }); req.on('end', () => {
      aiCalls++; res.setHeader('content-type', 'application/json');
      // zweite Datei: dauerhafter Fehler (400). Ein kurzes 529 würde inzwischen wiederholt und gelingen.
      if (aiCalls === 2) { res.statusCode = 400; return res.end(JSON.stringify({ error: { message: 'unreadable' } })); }
      res.end(JSON.stringify({ content: [{ type: 'tool_use', name: 'save_invoice', input: invoice }] }));
    });
  });
  await new Promise(r => ai.listen(0, '127.0.0.1', r));
  t.after(() => new Promise(r => ai.close(r)));

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nara-catimp-srv-'));
  fs.cpSync(root, tmp, { recursive: true, filter: s => !SKIP.has(path.basename(s)) && !/\.(backup|mvp-backup)/.test(s) });
  fs.mkdirSync(path.join(tmp, 'data'));
  fs.writeFileSync(path.join(tmp, '.env'), 'SECRET_KEY=topsecret\n');
  const port = require('./helpers/free-port.js').freePort(), base = `http://127.0.0.1:${port}`;
  const proc = spawn(process.execPath, ['server.js'], { cwd: tmp, env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', NARA_SERVICE_KEY: '', NARA_MANAGER_KEY: '', GEMINI_API_KEY: '', QONTO_LOGIN: '', QONTO_SECRET: '', NARA_INVOICE_PROVIDER: '',
    ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_BASE_URL: 'http://127.0.0.1:' + ai.address().port }, stdio: 'ignore' });
  t.after(() => stopServer(proc, tmp));
  for (let i = 0; i < 60; i++) { try { await fetch(base + '/api/auth/me'); break; } catch { await new Promise(r => setTimeout(r, 150)); } }
  const call = async (method, url, body, cookie) => {
    const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch { /* html */ }
    const sc = r.headers.get('set-cookie'); return { status: r.status, json, cookie: sc ? sc.split(';')[0] : null };
  };
  const owner = (await call('POST', '/api/auth/bootstrap', { name: 'Chef', pin: '739402' })).cookie;
  const files = [{ filename: 'alt1.pdf', mime: 'application/pdf', data: 'JVBERi0xLjQK' }, { filename: 'alt2.png', mime: 'image/png', data: 'iVBORw0KGgo=' }];

  assert.equal((await call('POST', '/api/inventory/historical-import', { files })).status, 401);
  assert.equal((await call('POST', '/api/auth/staff', { name: 'acct', role: 'ACCOUNTANT', pin: '482916' }, owner)).status, 200);
  const emp = (await call('GET', '/api/auth/employees')).json.employees.find(e => e.name === 'acct');
  const acct = (await call('POST', '/api/auth/login', { employeeId: emp.id, pin: '482916' })).cookie;
  assert.equal((await call('POST', '/api/inventory/historical-import', { files }, acct)).status, 403);

  const meta = await call('GET', '/api/inventory/historical-import', null, owner);
  assert.equal(meta.json.aiReady, true); assert.equal(meta.json.maxFiles, 20);
  const up = await call('POST', '/api/inventory/historical-import', { files }, owner);
  assert.equal(up.status, 202, JSON.stringify(up.json));
  let job;
  for (let i = 0; i < 80; i++) { job = (await call('GET', '/api/inventory/historical-import/' + up.json.id, null, owner)).json.job; if (job.status !== 'READING') break; await new Promise(r => setTimeout(r, 150)); }
  assert.equal(job.status, 'READY');
  assert.deepEqual(job.files.map(f => f.status), ['READ', 'FAILED']);
  assert.deepEqual(job.rows.map(r => r.action), ['NEW', 'SKIP']);
  assert.equal(job.rows[0].unitPrice, 0.002);

  const ap = await call('POST', '/api/inventory/historical-import/' + job.id + '/approve', { rows: [{ rowId: job.rows[0].rowId, action: 'NEW', name: 'Tomaten passiert' }] }, owner);
  assert.equal(ap.status, 200, JSON.stringify(ap.json)); assert.equal(ap.json.prices, 1); assert.equal(ap.json.newSuppliers, 1);

  const data = JSON.parse(fs.readFileSync(path.join(tmp, 'data', 'nara-admin.json'), 'utf8'));
  const item = data.inventoryItems.find(i => i.name === 'Tomaten passiert');
  assert.equal(item.currentStock, 0);
  assert.equal(data.stockMovements.length, 0); assert.equal(data.invoices.length, 0); assert.equal((data.journalEntries || []).length, 0);
  assert.ok(!(data.documents || []).length);
  assert.ok(data.auditEvents.some(e => e.type === 'CATALOG_HISTORICAL_IMPORT'));

  // Verbrauch mit nur historischem Preis → Wareneinsatz bleibt 0
  const mv = await call('POST', '/api/admin-data', { collection: 'stockMovements', items: [{ id: 'mv1', type: 'SALE_CONSUMPTION', inventoryItemId: item.id, quantity: -1000, createdAt: '2026-11-20T12:00:00.000Z' }] }, owner);
  assert.ok(mv.status < 300, JSON.stringify(mv.json));
  const pl = await call('GET', '/api/reports/profit-loss?from=2026-11-01&to=2026-11-30', null, owner);
  assert.equal(pl.status, 200); assert.equal(pl.json.report.cogsCents, 0);
});
