'use strict';
// LANCH-Brücke (lanch-bridge.mjs) wie die Bestell-Brücken: dauerhaftes Profil statt Sitzungsdatei, Auto-Login mit
// DPAPI-Zugangsdaten (hier: gefälschte Entschlüsselung), Server-Adresse + Service-Schlüssel aus der Umgebung (Laptop → kasse.flamo.co.de).
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const { pathToFileURL } = require('node:url');

const pdfOf = s => Buffer.from('%PDF-1.4\n% ' + s + '\n');
const LIST = [
  { id: 2998, period: '26-11-1', invoice_general: 'a/invoice_general.pdf', credit_note: 'a/credit_note.pdf', ingredient_delivery_attempts: 'a/ida.pdf' },
  { id: 3301, period: '26-11-2', invoice_general: 'b/invoice_general.pdf', credit_note: null, ingredient_delivery_attempts: null },
];
let B, api, ingest, apiBase, ingestBase, tmp, chromium, launchOpts, logins = 0;
const docs = [], alerts = [];
const cookieOf = req => (/lanch_session=(\w+)/.exec(req.headers.cookie || '') || [])[1];

test.before(async () => {
  B = await import(pathToFileURL(path.join(__dirname, '..', 'lanch-bridge.mjs')).href);
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nara-lanch-br-'));
  api = http.createServer((req, res) => {
    const json = (s, b) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(b)); };
    if (req.url === '/login' && req.method === 'GET') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<form method="post" action="/login"><input type="email" name="email"><input type="password" name="password"><button>Login</button></form>'); }
    if (req.url === '/login' && req.method === 'POST') {
      let b = ''; req.on('data', c => { b += c; }); return req.on('end', () => {
        const q = new URLSearchParams(b); logins++;
        if (q.get('email') === 'chef@loco.de' && q.get('password') === 'geheim') { res.writeHead(302, { 'set-cookie': 'lanch_session=ok; Path=/', location: '/invoices' }); return res.end(); }
        res.writeHead(200, { 'content-type': 'text/html' }); res.end('<p>Falsches Passwort</p><form method="post" action="/login"><input type="email" name="email"><input type="password" name="password"></form>');
      });
    }
    if (req.url === '/invoices') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<h1>Rechnungen</h1>'); }
    if (req.url.startsWith('/signed/')) { res.writeHead(200, { 'content-type': 'application/pdf' }); return res.end(pdfOf(req.url.slice(8))); }
    if (cookieOf(req) !== 'ok') return json(401, { detail: 'Not authenticated' });
    if (req.url.startsWith('/v1/store_invoices/?')) return json(200, { data: LIST });
    const m = /^\/v1\/store_invoices\/(\d+)\/files\/(\w+)$/.exec(req.url);
    if (m) return json(200, { data: { url: `${apiBase}/signed/${m[1]}-${m[2]}`, seconds_valid: 60 } });
    json(404, {});
  }).listen(0);
  ingest = http.createServer((req, res) => {
    let b = ''; req.on('data', c => { b += c; }); req.on('end', () => {
      const j = JSON.parse(b || '{}');
      if (req.headers['x-nara-service-key'] !== 'laptop-key') { res.writeHead(401); return res.end('{}'); }
      if (req.url === '/api/doc-router/ingest') { docs.push(j); res.writeHead(202, { 'content-type': 'application/json' }); return res.end('{"ok":true}'); }
      alerts.push(j); res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true}');
    });
  }).listen(0);
  apiBase = `http://127.0.0.1:${api.address().port}`; ingestBase = `http://127.0.0.1:${ingest.address().port}`;
  try { ({ chromium } = require('playwright')); launchOpts = { headless: true, ...(process.env.FLAMO_PW_CHANNEL ? { channel: process.env.FLAMO_PW_CHANNEL } : {}) }; } catch { chromium = null; }
});
test.after(() => { api && api.close(); ingest && ingest.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

const cfgFor = name => ({ ...B.bridgeConfig({ NARA_BASE_URL: ingestBase, NARA_SERVICE_KEY: 'laptop-key', LANCH_API_BASE: apiBase, LANCH_PORTAL_URL: apiBase + '/login', NARA_LANCH_PROFILE: path.join(tmp, name + '-profile'), NARA_LANCH_DATA: path.join(tmp, name + '-data'), NARA_LANCH_STATE: path.join(tmp, name + '-state.json') }) });
async function withProfile(cfg, fn) {
  let ctx;
  try { ctx = await chromium.launchPersistentContext(cfg.profile, launchOpts); } catch { return 'skip'; }
  try { return await fn(ctx); } finally { await ctx.close(); }
}
const writeLogin = (cfg, user, enc) => { fs.mkdirSync(cfg.dataDir, { recursive: true }); fs.writeFileSync(path.join(cfg.dataDir, 'login.dat'), '\uFEFF' + JSON.stringify({ user, pass: enc })); };
const fakeDecrypt = enc => ({ 'ENC-GOOD': 'geheim', 'ENC-BAD': 'falsch' }[enc] || '');

test('bridgeConfig: Standard = Ladenrechner (127.0.0.1:PORT), Profil D:/NARA-Playwright/lanch-profile; Laptop über NARA_BASE_URL', () => {
  const d = B.bridgeConfig({ PORT: '4185' });
  assert.equal(d.server, 'http://127.0.0.1:4185'); assert.equal(d.profile, 'D:/NARA-Playwright/lanch-profile'); assert.equal(d.dataDir, 'D:/NARA-Playwright/lanch-data');
  assert.equal(d.fromPeriod, '26-11-1'); assert.deepEqual(d.autoBookFiles, ['invoice_general']); assert.equal(d.serviceKey, '');
  const l = B.bridgeConfig({ NARA_BASE_URL: 'https://kasse.flamo.co.de/', NARA_SERVICE_KEY: 'k' });
  assert.equal(l.server, 'https://kasse.flamo.co.de'); assert.equal(l.serviceKey, 'k');
  const env = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'lanch-env.cmd'), 'utf8');
  assert.match(env, /LANCH_SERVER_URL" set "NARA_BASE_URL/, 'Laptop-Adresse kommt aus .env');
});

test('readLogin: BOM, fehlende Datei, leeres Passwort', () => {
  const cfg = cfgFor('rl');
  assert.equal(B.readLogin(cfg.dataDir, { decrypt: fakeDecrypt }), null);
  writeLogin(cfg, 'chef@loco.de', 'ENC-GOOD');
  assert.deepEqual(B.readLogin(cfg.dataDir, { decrypt: fakeDecrypt }), { user: 'chef@loco.de', pass: 'geheim' });
  writeLogin(cfg, 'chef@loco.de', 'ENC-NIX');
  assert.equal(B.readLogin(cfg.dataDir, { decrypt: fakeDecrypt }), null);
});

test('angemeldetes Profil: holt neue Belege, schickt mit Service-Schlüssel an den entfernten Server; zweiter Lauf nichts doppelt', async t => {
  if (!chromium) return t.skip('kein Playwright');
  docs.length = 0; alerts.length = 0;
  const cfg = cfgFor('ok');
  const r = await withProfile(cfg, async ctx => { await ctx.addCookies([{ name: 'lanch_session', value: 'ok', url: apiBase, expires: Math.floor(Date.now() / 1000) + 86400 }]); return B.runBridge({ context: ctx, cfg, log: () => {} }); });
  if (r === 'skip') return t.skip('Browser startet nicht (FLAMO_PW_CHANNEL=msedge setzen)');
  assert.equal(r.status, 'OK'); assert.equal(r.sent, 4); assert.equal(docs.length, 4);
  assert.deepEqual(docs.filter(d => d.autoBook).map(d => d.files[0].filename), ['LANCH_Rechnung_26-11-1.pdf', 'LANCH_Rechnung_26-11-2.pdf']);
  // Profil bleibt angemeldet: neuer Start ohne addCookies
  const again = await withProfile(cfg, ctx => B.runBridge({ context: ctx, cfg, log: () => {} }));
  assert.equal(again.status, 'OK'); assert.equal(again.sent, 0); assert.equal(docs.length, 4); assert.equal(alerts.length, 0);
});

test('abgemeldet + Zugangsdaten gespeichert → meldet sich selbst an und holt die Belege', async t => {
  if (!chromium) return t.skip('kein Playwright');
  docs.length = 0; alerts.length = 0; logins = 0;
  const cfg = cfgFor('relog'); writeLogin(cfg, 'chef@loco.de', 'ENC-GOOD');
  const r = await withProfile(cfg, ctx => B.runBridge({ context: ctx, cfg, log: () => {}, decrypt: fakeDecrypt }));
  if (r === 'skip') return t.skip('Browser startet nicht');
  assert.equal(r.status, 'OK', JSON.stringify(r)); assert.equal(logins, 1); assert.equal(docs.length, 4); assert.equal(alerts.length, 0);
});

test('abgemeldet + falsches Passwort → ein Versuch, dann Telegram-Hinweis; ohne Zugangsdaten → gleich Hinweis', async t => {
  if (!chromium) return t.skip('kein Playwright');
  docs.length = 0; alerts.length = 0; logins = 0;
  const bad = cfgFor('bad'); writeLogin(bad, 'chef@loco.de', 'ENC-BAD');
  const r = await withProfile(bad, ctx => B.runBridge({ context: ctx, cfg: bad, log: () => {}, decrypt: fakeDecrypt }));
  if (r === 'skip') return t.skip('Browser startet nicht');
  assert.equal(r.status, 'SESSION_EXPIRED'); assert.equal(logins, 1, 'nur ein Versuch (Konto nicht sperren)');
  const none = cfgFor('none');
  const n = await withProfile(none, ctx => B.runBridge({ context: ctx, cfg: none, log: () => {}, decrypt: fakeDecrypt }));
  assert.equal(n.status, 'SESSION_EXPIRED'); assert.equal(logins, 1);
  assert.deepEqual(alerts, [{ platform: 'LANCH', type: 'SESSION_EXPIRED' }, { platform: 'LANCH', type: 'SESSION_EXPIRED' }]); assert.equal(docs.length, 0);
});

test('Passwort nie im Code/Repo: nur DPAPI-Datei außerhalb, Speicher-Skript liest geheim ein', () => {
  const root = path.join(__dirname, '..');
  const ps = fs.readFileSync(path.join(root, 'lanch-login-save.ps1'), 'utf8');
  assert.match(ps, /-AsSecureString/); assert.match(ps, /ConvertFrom-SecureString/);
  const br = fs.readFileSync(path.join(root, 'lanch-bridge.mjs'), 'utf8');
  assert.doesNotMatch(br, /console\.log\([^)]*pass/i, 'Passwort nie loggen');
  const setup = fs.readFileSync(path.join(root, 'Flamo-Sammler-Einrichten.cmd'), 'utf8');
  assert.match(setup, /Flamo LANCH/); assert.match(setup, /NARA-LANCH-Jetzt\.cmd/); assert.match(setup, /LANCH Rechnungen holen\.lnk/);
  // Knopf in Flamo liest diese Marken; Umleitung VOR echo, sonst wird «code=1>>» als Handle gelesen
  const jetzt = fs.readFileSync(path.join(root, 'NARA-LANCH-Jetzt.cmd'), 'utf8');
  assert.match(jetzt, /^>> logs\\lanch\.log echo ### LANCH Start/m); assert.match(jetzt, /^>> logs\\lanch\.log echo ### LANCH Ende code=%RC%/m);
});
