'use strict';
// End-to-end gegen einen echten Server (Kopie mit leerem data/-Ordner): Dienst per Laden-QR, Ende per Knopf, GPS nur im Dienst.
const test = require('node:test'), assert = require('node:assert/strict');
const { stopServer } = require('./helpers/stop-server.js');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { spawn } = require('node:child_process');
const root = path.resolve(__dirname, '..'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nara-duty-'));
const port = require('./helpers/free-port.js').freePort(), base = `http://127.0.0.1:${port}`;
const SKIP = new Set(['.git', 'data', 'node_modules', 'logs', '.env', 'dist', 'tse-sdk', 'nara-worker-deploy-archive-backup-20261007']);
const SHOP = require('../dispatch-service.js').shopOf({});
let proc;
async function call(method, url, body, ck) {
  const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json', ...(ck ? { cookie: ck } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch { /* html */ }
  const sc = r.headers.get('set-cookie');
  return { status: r.status, json, text, cookie: sc && /nara/i.test(sc) ? sc.split(';')[0] : null };
}
test.before(async () => {
  fs.cpSync(root, tmp, { recursive: true, filter: s => !SKIP.has(path.basename(s)) && !/\.(backup|mvp-backup)/.test(s) });
  fs.mkdirSync(path.join(tmp, 'data')); fs.writeFileSync(path.join(tmp, '.env'), 'X=1\n');
  proc = spawn(process.execPath, ['server.js'], { cwd: tmp, env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', NARA_SERVICE_KEY: '', NARA_MANAGER_KEY: '', NARA_PUBLIC_URL: '', NARA_GEOCODE: 'off', QONTO_LOGIN: '', QONTO_SECRET: '' }, stdio: 'ignore' });
  for (let i = 0; i < 80; i++) { try { await fetch(base + '/api/auth/me'); break; } catch { await new Promise(r => setTimeout(r, 150)); } }
});
test.after(() => stopServer(proc, tmp));

test('Dienst: QR nur Chef, Fahrer stempelt nur sich selbst, Position nur im Dienst, Ende per Knopf', async () => {
  const chef = (await call('POST', '/api/auth/bootstrap', { name: 'Chef', pin: '739402' })).cookie;
  const inv = await call('POST', '/api/auth/invite', {}, chef), t = new URL(inv.json.url).searchParams.get('t');
  const drv = (await call('POST', '/api/auth/join', { token: t, name: 'Ehab', pin: '5821' })).cookie;
  const me = (await call('GET', '/api/auth/me', null, drv)).json.user.id;

  assert.equal((await call('GET', '/api/attendance/shop-qr')).status, 401);
  for (const [m, u] of [['GET', '/api/attendance/shop-qr'], ['POST', '/api/attendance/shop-qr'], ['POST', '/api/attendance/fix'], ['POST', '/api/attendance/qr'], ['POST', '/api/shifts/open']]) assert.equal((await call(m, u, m === 'POST' ? {} : null, drv)).status, 403, u);
  const qr = (await call('GET', '/api/attendance/shop-qr', null, chef)).json.url; assert.match(qr, /^https:\/\/app\.flamo\.co\.de\/driver\.html\?dienst=dienst_/);
  assert.equal((await call('GET', '/api/attendance/shop-qr', null, chef)).json.url, qr); // bleibt gleich
  const list = await call('GET', '/api/admin-data', null, drv); assert.ok(!list.text.includes(new URL(qr).searchParams.get('dienst')));

  const pos = { lat: SHOP.lat, lng: SHOP.lng, accuracy: 12 }, home = { lat: 51.30, lng: 6.45, accuracy: 12 };
  assert.equal((await call('GET', '/api/driver/routes', null, drv)).json.duty, null);
  assert.equal((await call('POST', '/api/driver/position', home, drv)).json.tracked, false);
  assert.deepEqual((await call('GET', '/api/delivery/auto-plan', null, chef)).json.positions, []);

  // alte Anfrageform (ohne Code) oder fremde ID reicht nicht
  assert.equal((await call('POST', '/api/attendance', { employeeId: me, action: 'CLOCK_IN' }, drv)).status, 404);
  const tooFar = await call('POST', '/api/attendance', { action: 'CLOCK_IN', code: qr, ...home }, drv); assert.equal(tooFar.status, 403); assert.equal(tooFar.json.code, 'SHIFT_TOO_FAR'); assert.ok(tooFar.json.meters > 4000);
  const other = (await call('GET', '/api/auth/me', null, chef)).json.user.id;
  const inn = await call('POST', '/api/attendance', { action: 'CLOCK_IN', employeeId: other, code: qr, ...pos }, drv); assert.equal(inn.status, 200, inn.text); assert.equal(inn.json.already, false);
  const ev = (await call('GET', '/api/attendance', null, chef)).text; assert.ok(ev.includes(me)); assert.ok(!ev.includes(`"employeeId":"${other}"`));
  assert.equal((await call('POST', '/api/attendance', { action: 'CLOCK_IN', code: qr, ...pos }, drv)).json.already, true);

  assert.ok((await call('GET', '/api/driver/routes', null, drv)).json.duty.since);
  assert.equal((await call('POST', '/api/driver/position', home, drv)).json.tracked, true);
  const plan = (await call('GET', '/api/delivery/auto-plan', null, chef)).json; assert.equal(plan.positions.length, 1); assert.deepEqual(plan.onDuty, [me]); assert.equal(plan.assumedDrivers, false);

  // Ende von überall, ohne Code; danach ist die Position weg
  const out = await call('POST', '/api/attendance', { action: 'CLOCK_OUT', ageMs: 0, ...home }, drv); assert.equal(out.status, 200, out.text); assert.equal(out.json.already, false);
  assert.equal((await call('POST', '/api/attendance', { action: 'CLOCK_OUT' }, drv)).json.already, true);
  assert.equal((await call('GET', '/api/driver/routes', null, drv)).json.duty, null);
  assert.deepEqual((await call('GET', '/api/delivery/auto-plan', null, chef)).json.positions, []);

  // neuer Code: das alte Blatt gilt nicht mehr
  assert.notEqual((await call('POST', '/api/attendance/shop-qr', {}, chef)).json.url, qr);
  assert.equal((await call('POST', '/api/attendance', { action: 'CLOCK_IN', code: qr, ...pos }, drv)).json.code, 'SHIFT_BAD_CODE');
  // Chef stempelt weiter wie bisher
  assert.equal((await call('POST', '/api/attendance', { employeeId: me, action: 'CLOCK_IN' }, chef)).status, 201);
});