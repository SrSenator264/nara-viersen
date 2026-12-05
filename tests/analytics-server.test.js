'use strict';
// End-to-End: /api/reports/analytics على السيرفر الحقيقي (مجلد data فاضي) — الصلاحيات، الأرشيف، الفترات الجاهزة، الأخطاء.
const test = require('node:test'), assert = require('node:assert/strict');
const { stopServer } = require('./helpers/stop-server.js');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { spawn } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nara-analytics-'));
const port = require('./helpers/free-port.js').freePort(), base = `http://127.0.0.1:${port}`;
const SKIP = new Set(['.git', 'data', 'node_modules', 'logs', '.env', 'dist', 'tse-sdk', 'nara-worker-deploy-archive-backup-20261007']);
let proc; const S = {};
test.before(async () => {
  fs.cpSync(root, tmp, { recursive: true, filter: s => !SKIP.has(path.basename(s)) && !/\.(backup|mvp-backup)/.test(s) });
  fs.mkdirSync(path.join(tmp, 'data'));
  fs.writeFileSync(path.join(tmp, '.env'), 'X=1\n');
  proc = spawn(process.execPath, ['server.js'], { cwd: tmp, env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', NARA_SERVICE_KEY: '', NARA_MANAGER_KEY: '', NARA_NO_MONITOR: '1', ANTHROPIC_API_KEY: '', GEMINI_API_KEY: '' }, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { await fetch(base + '/api/auth/me'); return; } catch { await new Promise(r => setTimeout(r, 150)); } }
  throw new Error('server did not start');
});
test.after(() => { return stopServer(proc, tmp); });
async function call(method, url, body, cookie) {
  const r = await fetch(base + url, { method, redirect: 'manual', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch { /* html */ }
  const sc = r.headers.get('set-cookie');
  return { status: r.status, json, text, cookie: sc ? sc.split(';')[0] : null };
}
const order = (id, at, cents, extra = {}) => ({ id, status: 'COMPLETED', createdAt: at, type: 'pickup', cart: [{ id: 'x-1732000000000', name: 'Classic Burger', unitCents: cents, quantity: 1 }], ...extra });
const pay = (id, at, cents) => ({ id: 'pay-' + id, orderId: id, status: 'COMPLETED', amountCents: cents, createdAt: at, method: 'CASH' });

test('Setup: Inhaber + Buchhaltung + Kasse, Daten + Archiv', async () => {
  const b = await call('POST', '/api/auth/bootstrap', { name: 'Chef', pin: '739402' }); assert.equal(b.status, 200); S.owner = b.cookie;
  for (const [k, role, pin] of [['acct', 'ACCOUNTANT', '482916'], ['cashier', 'CASHIER', '4821']]) {
    const r = await call('POST', '/api/auth/staff', { name: k, role, pin }, S.owner); assert.equal(r.status, 200, r.text);
    const l = await call('POST', '/api/auth/login', { employeeId: r.json.id, pin }); assert.equal(l.status, 200); S[k] = l.cookie;
  }
  const f = path.join(tmp, 'data', 'nara-admin.json'), d = JSON.parse(fs.readFileSync(f, 'utf8'));
  const at = '2026-11-24T17:00:00.000Z';
  d.orders.push(order('live1', at, 1200), order('test1', at, 999, { isTest: true }));
  d.payments.push(pay('live1', at, 1200), pay('test1', at, 999));
  fs.writeFileSync(f, JSON.stringify(d));
  // archivierte Bestellung (Vorwoche) in data/archive/2026-11.json
  fs.mkdirSync(path.join(tmp, 'data', 'archive'), { recursive: true });
  const old = '2026-11-17T17:00:00.000Z';
  fs.writeFileSync(path.join(tmp, 'data', 'archive', '2026-11.json'), JSON.stringify({ orders: [order('arch1', old, 800)], payments: [pay('arch1', old, 800)], receipts: [], fiscalTransactions: [], auditEvents: [] }));
});

test('Rechte: ohne Login 401, Kasse 403, Buchhaltung/Inhaber 200; analytics.js wird nicht ausgeliefert', async () => {
  assert.equal((await call('GET', '/api/reports/analytics?from=2026-11-23&to=2026-11-29')).status, 401);
  assert.equal((await call('GET', '/api/reports/analytics?from=2026-11-23&to=2026-11-29', null, S.cashier)).status, 403);
  assert.equal((await call('GET', '/api/reports/analytics?from=2026-11-23&to=2026-11-29', null, S.acct)).status, 200);
  assert.equal((await call('GET', '/api/reports/analytics?from=2026-11-23&to=2026-11-29', null, S.owner)).status, 200);
  assert.notEqual((await call('GET', '/analytics.js', null, S.owner)).status, 200);
});

test('Zahlen: Test-Bestellung raus, Vorwoche aus dem Archiv', async () => {
  const r = await call('GET', '/api/reports/analytics?from=2026-11-23&to=2026-11-29', null, S.acct);
  assert.equal(r.json.ok, true);
  assert.equal(r.json.kpis.orders, 1);
  assert.equal(r.json.kpis.revenueCents, 1200);
  assert.equal(r.json.previous.revenueCents, 800);
  assert.equal(r.json.change.revenuePct, 50);
  assert.equal(r.json.products.topByQty[0].name, 'Classic Burger');
  assert.equal(r.json.period.prevFrom, '2026-11-16');
  // nichts geschrieben
  assert.equal(JSON.parse(fs.readFileSync(path.join(tmp, 'data', 'nara-admin.json'), 'utf8')).orders.length, 2);
});

test('Vorgabe-Zeitraum und Fehler', async () => {
  const w = await call('GET', '/api/reports/analytics?preset=week', null, S.owner);
  assert.equal(w.status, 200); assert.ok(w.json.period.from <= w.json.today); assert.equal(w.json.period.to, w.json.today);
  const bad = async (q, code) => { const r = await call('GET', '/api/reports/analytics?' + q, null, S.owner); assert.equal(r.status, 422, q); assert.equal(r.json.code, code); };
  await bad('from=2026-11-30&to=2026-11-01', 'BAD_RANGE');
  await bad('from=2024-01-01&to=2026-01-01', 'RANGE_TOO_LONG');
  await bad('from=morgen&to=2026-01-01', 'BAD_DATE');
  await bad('preset=jahr', 'BAD_PRESET');
});
