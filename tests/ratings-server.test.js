'use strict';
// End-to-End: /api/ratings على السيرفر الحقيقي (مجلد data فاضي) — الصلاحيات، الحفظ بملف لحالو، والأخطاء.
const test = require('node:test'), assert = require('node:assert/strict');
const { stopServer } = require('./helpers/stop-server.js');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { spawn } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nara-ratings-'));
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

test('Setup: Inhaber + Manager + Kasse', async () => {
  const b = await call('POST', '/api/auth/bootstrap', { name: 'Chef', pin: '739402' }); assert.equal(b.status, 200); S.owner = b.cookie;
  for (const [k, role, pin] of [['manager', 'MANAGER', '582913'], ['cashier', 'CASHIER', '4821']]) {
    const r = await call('POST', '/api/auth/staff', { name: k, role, pin }, S.owner); assert.equal(r.status, 200, r.text);
    const l = await call('POST', '/api/auth/login', { employeeId: r.json.id, pin }); assert.equal(l.status, 200); S[k] = l.cookie;
  }
});

test('Rechte: ohne Login 401, Kasse 403, Manager/Inhaber 200; ratings.js wird nicht ausgeliefert', async () => {
  assert.equal((await call('GET', '/api/ratings')).status, 401);
  assert.equal((await call('GET', '/api/ratings', null, S.cashier)).status, 403);
  assert.equal((await call('POST', '/api/ratings/snapshot', { platform: 'uber', rating: 5, count: 1 }, S.cashier)).status, 403);
  const m = await call('GET', '/api/ratings', null, S.manager); assert.equal(m.status, 200);
  assert.equal(m.json.platforms.length, 4);
  assert.equal((await call('GET', '/api/ratings', null, S.owner)).status, 200);
  assert.notEqual((await call('GET', '/ratings.js', null, S.owner)).status, 200);
});

test('Ablauf: Zahl eintragen, Ziel, Beschwerde → beantwortet → geschlossen, Problem der Woche erledigt', async () => {
  let r = await call('POST', '/api/ratings/snapshot', { platform: 'lieferando', rating: 4.3, count: 812 }, S.manager);
  assert.equal(r.status, 200, r.text);
  const lf = r.json.platforms.find(p => p.platform === 'lieferando');
  assert.equal(lf.latest.rating, 4.3); assert.equal(lf.latest.by, 'manager'); assert.equal(lf.needed, 325);

  r = await call('POST', '/api/ratings/target', { platform: 'lieferando', target: 4.6 }, S.manager);
  assert.equal(r.json.platforms.find(p => p.platform === 'lieferando').needed, 609);

  r = await call('POST', '/api/ratings/complaint', { platform: 'uber', reason: 'cold', text: 'Pommes kalt' }, S.owner);
  assert.equal(r.status, 200); assert.equal(r.json.openCount, 1); assert.equal(r.json.problem.reason, 'cold');
  const id = r.json.complaints[0].id;
  r = await call('POST', `/api/ratings/complaint/${id}/replied`, {}, S.owner); assert.ok(r.json.complaints[0].repliedAt);
  r = await call('POST', `/api/ratings/complaint/${id}/close`, {}, S.owner); assert.equal(r.json.openCount, 0);
  r = await call('POST', '/api/ratings/fix', { reason: 'cold' }, S.owner); assert.equal(r.json.problem.done, true);
  r = await call('POST', '/api/ratings/settings', { googleReviewUrl: 'https://g.page/r/abc/review' }, S.owner);
  assert.equal(r.json.settings.googleReviewUrl, 'https://g.page/r/abc/review');

  const file = JSON.parse(fs.readFileSync(path.join(tmp, 'data', 'ratings.json'), 'utf8'));
  assert.equal(file.snapshots.length, 1); assert.equal(file.complaints.length, 1); assert.equal(file.targets.lieferando, 4.6);
  // nara-admin.json bleibt unberührt von den Bewertungen
  const adminFile = path.join(tmp, 'data', 'nara-admin.json');
  if (fs.existsSync(adminFile)) assert.equal(/lieferando.*812|Pommes kalt/.test(fs.readFileSync(adminFile, 'utf8')), false);
});

test('Fehler: falsche Werte 400, unbekannte Beschwerde 404, nichts gespeichert', async () => {
  const before = fs.readFileSync(path.join(tmp, 'data', 'ratings.json'), 'utf8');
  const bad = async (url, body, code, err) => { const r = await call('POST', url, body, S.owner); assert.equal(r.status, code, url); assert.equal(r.json.error, err); };
  await bad('/api/ratings/snapshot', { platform: 'google', rating: 6, count: 1 }, 400, 'bad-rating');
  await bad('/api/ratings/snapshot', { platform: 'google', rating: 4, count: -3 }, 400, 'bad-count');
  await bad('/api/ratings/target', { platform: 'google', target: 5 }, 400, 'bad-target');
  await bad('/api/ratings/complaint', { platform: 'google', reason: 'rude' }, 400, 'bad-reason');
  await bad('/api/ratings/complaint/zzz999/close', {}, 404, 'not-found');
  await bad('/api/ratings/settings', { googleReviewUrl: 'javascript:alert(1)' }, 400, 'bad-url');
  assert.equal(fs.readFileSync(path.join(tmp, 'data', 'ratings.json'), 'utf8'), before);
});
