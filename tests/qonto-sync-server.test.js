'use strict';
// Route «Jetzt von der Bank holen»: echter Server + gefälschtes Qonto (lokaler HTTP-Server über QONTO_BASE)
const test = require('node:test'), assert = require('node:assert/strict');
const { stopServer } = require('./helpers/stop-server.js');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http'), { spawn } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const SKIP = new Set(['.git', 'data', 'node_modules', 'logs', '.env', 'dist', 'tse-sdk', 'nara-worker-deploy-archive-backup-20261007']);
const tx = (id, side, cents, label) => ({ transaction_id: id, side, amount_cents: cents, label, reference: '', settled_at: '2026-11-20T10:00:00Z', status: 'completed' });

async function boot(t, env) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nara-qonto-'));
  fs.cpSync(root, tmp, { recursive: true, filter: s => !SKIP.has(path.basename(s)) && !/\.(backup|mvp-backup)/.test(s) });
  fs.mkdirSync(path.join(tmp, 'data'));
  fs.writeFileSync(path.join(tmp, '.env'), 'SECRET_KEY=topsecret\n');
  const port = require('./helpers/free-port.js').freePort(), base = `http://127.0.0.1:${port}`;
  const proc = spawn(process.execPath, ['server.js'], { cwd: tmp, env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', NARA_SERVICE_KEY: '', NARA_MANAGER_KEY: '', ANTHROPIC_API_KEY: '', GEMINI_API_KEY: '', QONTO_LOGIN: '', QONTO_SECRET: '', ...env }, stdio: 'ignore' });
  t.after(() => stopServer(proc, tmp));
  for (let i = 0; i < 60; i++) { try { await fetch(base + '/api/auth/me'); break; } catch { await new Promise(r => setTimeout(r, 150)); } }
  const call = async (method, url, body, cookie) => {
    const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch { /* html */ }
    const sc = r.headers.get('set-cookie'); return { status: r.status, json, cookie: sc ? sc.split(';')[0] : null };
  };
  const owner = (await call('POST', '/api/auth/bootstrap', { name: 'Chef', pin: '739402' })).cookie;
  return { tmp, call, owner };
}

test('ohne Qonto-Zugang: Status configured=false, Sync 409', async t => {
  const S = await boot(t, {});
  const st = await S.call('GET', '/api/accounting/bank/qonto-status', null, S.owner);
  assert.equal(st.status, 200); assert.equal(st.json.configured, false);
  const r = await S.call('POST', '/api/accounting/bank/qonto-sync', null, S.owner);
  assert.equal(r.status, 409); assert.equal(r.json.code, 'QONTO_NOT_CONFIGURED');
});

test('mit Qonto: nur Inhaber, Ein- und Ausgänge, keine Doppelten, alles UNMATCHED, Audit', async t => {
  let fail = false;
  const qonto = http.createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.headers.authorization !== 'l:s' || fail) { res.statusCode = fail ? 503 : 401; return res.end('{}'); }
    if (req.url.startsWith('/v2/organization')) return res.end(JSON.stringify({ organization: { bank_accounts: [{ id: 'acc1', main: true }] } }));
    res.end(JSON.stringify({ transactions: [tx('a', 'credit', 34650, 'Einzahlung von LANCH GmbH'), tx('b', 'debit', 90000, 'Keser Hüseyin Miete'), tx('c', 'debit', 4210, 'Telekom Deutschland GmbH')], meta: { next_page: null } }));
  });
  await new Promise(r => qonto.listen(0, '127.0.0.1', r));
  t.after(() => new Promise(r => qonto.close(r)));
  const S = await boot(t, { QONTO_LOGIN: 'l', QONTO_SECRET: 's', QONTO_BASE: 'http://127.0.0.1:' + qonto.address().port });

  assert.equal((await S.call('POST', '/api/accounting/bank/qonto-sync')).status, 401);
  assert.equal((await S.call('POST', '/api/auth/staff', { name: 'acct', role: 'ACCOUNTANT', pin: '482916' }, S.owner)).status, 200);
  const emp = (await S.call('GET', '/api/auth/employees')).json.employees.find(e => e.name === 'acct');
  const acct = (await S.call('POST', '/api/auth/login', { employeeId: emp.id, pin: '482916' })).cookie;
  assert.equal((await S.call('POST', '/api/accounting/bank/qonto-sync', null, acct)).status, 403);

  const r = await S.call('POST', '/api/accounting/bank/qonto-sync', null, S.owner);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual([r.json.added, r.json.incoming, r.json.outgoing], [3, 1, 2]);
  assert.equal((await S.call('POST', '/api/accounting/bank/qonto-sync', null, S.owner)).json.added, 0);

  const g = await S.call('GET', '/api/accounting/bank-transactions', null, S.owner);
  assert.equal(g.json.transactions.length, 3);
  assert.ok(g.json.transactions.every(x => x.status === 'UNMATCHED' && !x.category));
  assert.deepEqual(g.json.transactions.map(x => x.suggestedCategory), ['PLATFORM_PAYOUT', 'RENT', 'TELECOM']);
  const st = await S.call('GET', '/api/accounting/bank/qonto-status', null, S.owner);
  assert.equal(st.json.configured, true); assert.equal(st.json.lastSync.added, 0);
  const data = JSON.parse(fs.readFileSync(path.join(S.tmp, 'data', 'nara-admin.json'), 'utf8'));
  const audits = data.auditEvents.filter(e => e.type === 'BANK_SYNC_QONTO');
  assert.equal(audits.length, 2); assert.equal(audits[0].details.by, 'Chef');

  fail = true;
  const bad = await S.call('POST', '/api/accounting/bank/qonto-sync', null, S.owner);
  assert.equal(bad.status, 502); assert.equal(bad.json.code, 'QONTO_FAILED');
  assert.equal((await S.call('GET', '/api/auth/me', null, S.owner)).status, 200); // Server lebt weiter
});
