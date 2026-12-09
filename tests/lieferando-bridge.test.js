'use strict';
// Lieferando-Brücke (lieferando-bridge.mjs) gegen einen nachgebauten Partner Hub (kein echtes Konto):
// Tabelle erscheint verzögert, PDF per Klick auf <pie-icon-button data-invoice-id>, Keycloak-Login (#username/#password),
// Auto-Login mit DPAPI-Zugangsdaten (hier gefälschte Entschlüsselung), nichts doppelt, nie automatisch gebucht.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const { pathToFileURL } = require('node:url');

const pdfOf = s => Buffer.from('%PDF-1.4\n% lieferando ' + s + '\n');
const ROWS = [ // [id, Datum, Von, Bis, Betrag, Hinweis]
  ['367661752', '2026-11-29', '2026-11-22', '2026-11-28', '€ 1542.19', ''],
  ['364967282', '2026-11-08', '2026-11-01', '2026-11-07', '€ 1722.48', ''],
  ['364990001', '2026-11-09', '-', '-', '€ -8.99', 'Credit invoice'],
  ['364054841', '2026-11-01', '2026-10-25', '2026-10-31', '€ 1652.52', ''], // Datum 01.11. → November, obwohl Zeitraum im Oktober
  ['363160121', '2026-10-25', '2026-10-18', '2026-10-24', '€ 1587.76', ''], // Oktober → nicht holen
];
let B, hub, ingest, hubBase, ingestBase, tmp, chromium, launchOpts, logins = 0, pdfHits = 0, showTable = true;
let popup = 'none', forbiddenHits = 0; // popup: 'none' | 'closable' | 'stuck' — Fenster wie Lieferandos «Unternehmensbestätigung fällig»
const docs = [], alerts = [];
const cookieOf = req => (/ph_session=(\w+)/.exec(req.headers.cookie || '') || [])[1];
const LOGIN_PATH = '/auth/realms/restaurant/protocol/openid-connect/auth';
const loginForm = msg => `<html><body>${msg || ''}<h1>Welcome to Partner Hub</h1><form id="kc-login-form" method="post" action="/auth/realms/restaurant/login-actions/authenticate"><input id="username" name="username" type="text"><input id="password" name="password" type="password"><button id="kc-login" type="submit">Log in</button></form></body></html>`;
const invoicesPage = () => `<html><body><h1>Rechnungen</h1><table id="t"><tr><th></th><th>#</th></tr></table>
<style>pie-icon-button{display:inline-block;width:24px;height:24px;background:#f60}</style>
<script>
  const rows = ${JSON.stringify(ROWS)};
  setTimeout(() => { if (!${showTable}) return; const t = document.getElementById('t');
    for (const r of rows) { const tr = document.createElement('tr');
      tr.innerHTML = '<td><pie-icon-button data-invoice-id="' + r[0] + '"></pie-icon-button></td>' + r.slice(0, 5).map(x => '<td>' + x + '</td>').join('') + '<td>' + r[4] + '</td><td>-</td><td>' + r[5] + '</td>';
      t.appendChild(tr); }
    document.querySelectorAll('pie-icon-button').forEach(b => b.addEventListener('click', async () => {
      const blob = await (await fetch('/pdf/' + b.dataset.invoiceId)).blob();
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = b.dataset.invoiceId + '.pdf'; document.body.appendChild(a); a.click(); }));
    if (${JSON.stringify(popup)} !== 'none') showPopup(${JSON.stringify(popup)} === 'stuck');
  }, 1500);
  // nachgebautes <pie-modal>: Schließen-Knopf im Shadow DOM, Häkchen + Bestätigen im Inhalt (dürfen nie gedrückt werden)
  function showPopup(stuck) {
    customElements.define('pie-modal', class extends HTMLElement { connectedCallback() {
      const s = this.attachShadow({ mode: 'open' });
      s.innerHTML = '<style>:host{position:fixed;inset:0;display:block;background:rgba(0,0,0,.4)}</style><div style="background:#fff;margin:80px auto;width:320px;padding:10px"><button class="c-modal-closeBtn" data-test-id="modal-close-button">x</button><slot></slot></div>';
      s.querySelector('button').addEventListener('click', () => { if (stuck) return; const next = this.dataset.next; this.remove(); if (next) setTimeout(() => addModal(next, ''), 200); });
    } });
    // wie im echten Partner Hub: nach dem ersten Fenster kommt gleich das nächste (Werbung)
    addModal('<p>Ihre Unternehmensbestätigung ist fällig</p>', '<p>Neue Ausrüstung gratis!</p>');
  }
  function addModal(text, next) {
    const m = document.createElement('pie-modal'); m.className = 'appglobal-modal'; if (next) m.dataset.next = next;
    m.innerHTML = text + '<label><input type="checkbox" id="ack"> Ich verstehe die Folgen.</label><button id="confirm">Bestätigen</button>';
    m.querySelector('#ack').addEventListener('click', () => fetch('/forbidden/ack')); m.querySelector('#confirm').addEventListener('click', () => fetch('/forbidden/confirm'));
    document.body.appendChild(m);
  }
</script></body></html>`;

test.before(async () => {
  B = await import(pathToFileURL(path.join(__dirname, '..', 'lieferando-bridge.mjs')).href);
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nara-lf-br-'));
  hub = http.createServer((req, res) => {
    const html = (s, b, h = {}) => { res.writeHead(s, { 'content-type': 'text/html', ...h }); res.end(b); };
    if (req.url.startsWith(LOGIN_PATH)) return html(200, loginForm());
    if (req.url.startsWith('/auth/realms/restaurant/login-actions/authenticate') && req.method === 'POST') {
      let b = ''; req.on('data', c => { b += c; }); return req.on('end', () => {
        const q = new URLSearchParams(b); logins++;
        if (q.get('username') === 'chef@iugene.de' && q.get('password') === 'geheim') { res.writeHead(302, { 'set-cookie': 'ph_session=ok; Path=/', location: '/reporting/invoices' }); return res.end(); }
        html(200, loginForm('<p>Invalid username or password.</p>'));
      });
    }
    if (req.url.startsWith('/reporting/invoices')) { if (cookieOf(req) !== 'ok') { res.writeHead(302, { location: LOGIN_PATH + '?client_id=restaurant-portal' }); return res.end(); } return html(200, invoicesPage()); }
    if (req.url.startsWith('/forbidden/')) { forbiddenHits++; res.writeHead(204); return res.end(); }
    if (req.url.startsWith('/pdf/')) { if (cookieOf(req) !== 'ok') { res.writeHead(401); return res.end(); } pdfHits++; res.writeHead(200, { 'content-type': 'application/pdf' }); return res.end(pdfOf(req.url.slice(5))); }
    res.writeHead(404); res.end();
  }).listen(0);
  ingest = http.createServer((req, res) => {
    let b = ''; req.on('data', c => { b += c; }); req.on('end', () => {
      const j = JSON.parse(b || '{}');
      if (req.headers['x-nara-service-key'] !== 'k') { res.writeHead(401); return res.end('{}'); }
      if (req.url === '/api/doc-router/ingest') { docs.push(j); res.writeHead(202, { 'content-type': 'application/json' }); return res.end('{"ok":true}'); }
      alerts.push(j); res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true}');
    });
  }).listen(0);
  hubBase = `http://127.0.0.1:${hub.address().port}`; ingestBase = `http://127.0.0.1:${ingest.address().port}`;
  try { ({ chromium } = require('playwright')); launchOpts = { headless: true, acceptDownloads: true, ...(process.env.FLAMO_PW_CHANNEL ? { channel: process.env.FLAMO_PW_CHANNEL } : {}) }; } catch { chromium = null; }
});
test.after(() => { hub && hub.close(); ingest && ingest.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

const cfgFor = (name, extra = {}) => B.bridgeConfig({ NARA_BASE_URL: ingestBase, NARA_SERVICE_KEY: 'k', LIEFERANDO_PORTAL_URL: hubBase + '/reporting/invoices', LIEFERANDO_WAIT_MS: '15000',
  NARA_LIEFERANDO_PROFILE: path.join(tmp, name + '-profile'), NARA_LIEFERANDO_DATA: path.join(tmp, name + '-data'), NARA_LIEFERANDO_STATE: path.join(tmp, name + '-state.json'), ...extra });
async function withProfile(cfg, fn) {
  let ctx;
  try { ctx = await chromium.launchPersistentContext(cfg.profile, launchOpts); } catch { return 'skip'; }
  try { return await fn(ctx); } finally { await ctx.close(); }
}
const writeLogin = (cfg, user, enc) => { fs.mkdirSync(cfg.dataDir, { recursive: true }); fs.writeFileSync(path.join(cfg.dataDir, 'login.dat'), '\uFEFF' + JSON.stringify({ user, pass: enc })); };
const fakeDecrypt = enc => ({ 'ENC-GOOD': 'geheim', 'ENC-BAD': 'falsch' }[enc] || '');

test('bridgeConfig + lieferandoJobs: ab 01.11. nach Rechnungsdatum (nicht Zeitraum), älteste zuerst, Dateinamen', () => {
  const d = B.bridgeConfig({ PORT: '4185' });
  assert.deepEqual([d.server, d.profile, d.dataDir, d.fromDate, d.waitMs], ['http://127.0.0.1:4185', 'D:/NARA-Playwright/lieferando-hub-profile', 'D:/NARA-Playwright/lieferando-data', '2026-11-01', 90000]);
  const rows = ROWS.map(r => ({ id: r[0], date: r[1], from: r[2], to: r[3], amount: r[4], note: r[5] }));
  const j = B.lieferandoJobs(rows, { fromDate: '2026-11-01' });
  assert.deepEqual(j.map(x => [x.filename, x.amount, x.credit]), [
    ['Lieferando_Rechnung_364054841_2026-10-25_2026-10-31.pdf', 1652.52, false],
    ['Lieferando_Rechnung_364967282_2026-11-01_2026-11-07.pdf', 1722.48, false],
    ['Lieferando_Gutschrift_364990001_2026-11-09.pdf', -8.99, true],
    ['Lieferando_Rechnung_367661752_2026-11-22_2026-11-28.pdf', 1542.19, false]]);
  assert.equal(B.lieferandoJobs(rows).length, 5);
  assert.deepEqual(B.lieferandoJobs(rows, { fromDate: '2026-11-02' }).map(x => x.id), ['364967282', '364990001', '367661752']);
  assert.equal(B.lieferandoJobs([{ id: '1234', date: '-', from: '2026-11-03', to: '2026-11-09' }], { fromDate: '2026-11-01' }).length, 1, 'ohne Datum zählt «Von»');
  assert.equal(B.lieferandoJobs([{ id: 'kopf', date: 'Datum' }]).length, 0);
});

test('angemeldet: wartet auf die verzögerte Tabelle, klickt je Rechnung, schickt PDF als Plattform-Abrechnung (nie Auto-Buchung); 2. Lauf nichts doppelt', async t => {
  if (!chromium) return t.skip('kein Playwright');
  docs.length = 0; alerts.length = 0;
  const cfg = cfgFor('ok');
  const r = await withProfile(cfg, async ctx => { await ctx.addCookies([{ name: 'ph_session', value: 'ok', url: hubBase, expires: Math.floor(Date.now() / 1000) + 86400 }]); return B.runBridge({ context: ctx, cfg, log: () => {} }); });
  if (r === 'skip') return t.skip('Browser startet nicht (FLAMO_PW_CHANNEL=msedge setzen)');
  assert.equal(r.status, 'OK', JSON.stringify(r)); assert.equal(r.sent, 4);
  assert.deepEqual(docs.map(d => [d.files[0].filename, d.platform, d.type, d.autoBook, d.docType]), [
    ['Lieferando_Rechnung_364054841_2026-10-25_2026-10-31.pdf', 'LIEFERANDO', 'PLATFORM_STATEMENT', false, 'invoice'],
    ['Lieferando_Rechnung_364967282_2026-11-01_2026-11-07.pdf', 'LIEFERANDO', 'PLATFORM_STATEMENT', false, 'invoice'],
    ['Lieferando_Gutschrift_364990001_2026-11-09.pdf', 'LIEFERANDO', 'PLATFORM_STATEMENT', false, 'credit_invoice'],
    ['Lieferando_Rechnung_367661752_2026-11-22_2026-11-28.pdf', 'LIEFERANDO', 'PLATFORM_STATEMENT', false, 'invoice']]);
  assert.equal(Buffer.from(docs[1].files[0].data, 'base64').toString(), pdfOf('364967282').toString());
  const again = await withProfile(cfg, ctx => B.runBridge({ context: ctx, cfg, log: () => {} }));
  assert.deepEqual([again.status, again.sent, again.skipped, docs.length, alerts.length], ['OK', 0, 4, 4, 0]);
});

test('abgemeldet + Zugangsdaten → Keycloak-Login selbst ausgefüllt, dann Rechnungen geholt', async t => {
  if (!chromium) return t.skip('kein Playwright');
  docs.length = 0; alerts.length = 0; logins = 0;
  const cfg = cfgFor('relog'); writeLogin(cfg, 'chef@iugene.de', 'ENC-GOOD');
  const r = await withProfile(cfg, ctx => B.runBridge({ context: ctx, cfg, log: () => {}, decrypt: fakeDecrypt }));
  if (r === 'skip') return t.skip('Browser startet nicht');
  assert.equal(r.status, 'OK', JSON.stringify(r)); assert.equal(logins, 1); assert.equal(docs.length, 4); assert.equal(alerts.length, 0);
});

test('falsches Passwort → genau ein Versuch, dann Telegram-Hinweis; ohne Zugangsdaten → gleich Hinweis', async t => {
  if (!chromium) return t.skip('kein Playwright');
  docs.length = 0; alerts.length = 0; logins = 0;
  const bad = cfgFor('bad'); writeLogin(bad, 'chef@iugene.de', 'ENC-BAD');
  const r = await withProfile(bad, ctx => B.runBridge({ context: ctx, cfg: bad, log: () => {}, decrypt: fakeDecrypt }));
  if (r === 'skip') return t.skip('Browser startet nicht');
  assert.equal(r.status, 'SESSION_EXPIRED'); assert.equal(logins, 1, 'nur ein Versuch (Konto nicht sperren)');
  const none = cfgFor('none');
  const n = await withProfile(none, ctx => B.runBridge({ context: ctx, cfg: none, log: () => {}, decrypt: fakeDecrypt }));
  assert.equal(n.status, 'SESSION_EXPIRED'); assert.equal(logins, 1);
  assert.deepEqual(alerts, [{ platform: 'LIEFERANDO', type: 'SESSION_EXPIRED' }, { platform: 'LIEFERANDO', type: 'SESSION_EXPIRED' }]); assert.equal(docs.length, 0);
});

test('Tabelle kommt nie → nach der Wartezeit ERROR + Hinweis, nichts gesendet', async t => {
  if (!chromium) return t.skip('kein Playwright');
  docs.length = 0; alerts.length = 0; showTable = false;
  try {
    const cfg = cfgFor('empty', { LIEFERANDO_WAIT_MS: '4000' });
    const r = await withProfile(cfg, async ctx => { await ctx.addCookies([{ name: 'ph_session', value: 'ok', url: hubBase, expires: Math.floor(Date.now() / 1000) + 86400 }]); return B.runBridge({ context: ctx, cfg, log: () => {} }); });
    if (r === 'skip') return t.skip('Browser startet nicht');
    assert.equal(r.status, 'ERROR'); assert.match(r.error, /Keine Rechnungstabelle nach 4 s/);
    assert.deepEqual(alerts, [{ platform: 'LIEFERANDO', type: 'ERROR' }]); assert.equal(docs.length, 0);
  } finally { showTable = true; }
});

const loggedIn = ctx => ctx.addCookies([{ name: 'ph_session', value: 'ok', url: hubBase, expires: Math.floor(Date.now() / 1000) + 86400 }]);

test('Fenster über der Tabelle → nur mit ✕ geschlossen (nie Häkchen/Bestätigen), danach alle Rechnungen geholt', async t => {
  if (!chromium) return t.skip('kein Playwright');
  docs.length = 0; alerts.length = 0; forbiddenHits = 0; popup = 'closable';
  try {
    const cfg = cfgFor('popup'), lines = [];
    const r = await withProfile(cfg, async ctx => { await loggedIn(ctx); return B.runBridge({ context: ctx, cfg, log: s => lines.push(s) }); });
    if (r === 'skip') return t.skip('Browser startet nicht');
    assert.equal(r.status, 'OK', JSON.stringify(r)); assert.equal(r.sent, 4); assert.equal(docs.length, 4);
    assert.equal(lines.filter(s => /Fenster .* mit ✕ geschlossen/.test(s)).length, 2, 'beide Fenster nacheinander: ' + lines.join('\n'));
    assert.equal(forbiddenHits, 0, 'Häkchen/Bestätigen nie gedrückt'); assert.equal(alerts.length, 0);
  } finally { popup = 'none'; }
});

test('Fenster lässt sich nicht schließen → ERROR + Hinweis, nichts gesendet, nichts als erledigt gemerkt, kein Absturz', async t => {
  if (!chromium) return t.skip('kein Playwright');
  docs.length = 0; alerts.length = 0; forbiddenHits = 0; popup = 'stuck';
  const crashes = []; const onRej = e => crashes.push(e); process.on('unhandledRejection', onRej);
  try {
    const cfg = cfgFor('stuck');
    const r = await withProfile(cfg, async ctx => { await loggedIn(ctx); return B.runBridge({ context: ctx, cfg, log: () => {} }); });
    if (r === 'skip') return t.skip('Browser startet nicht');
    assert.equal(r.status, 'ERROR'); assert.equal(r.sent, 0); assert.match(r.error, /Fenster verdeckt/);
    assert.deepEqual(alerts, [{ platform: 'LIEFERANDO', type: 'ERROR' }]); assert.equal(docs.length, 0); assert.equal(forbiddenHits, 0);
    assert.deepEqual(JSON.parse(fs.readFileSync(cfg.stateFile, 'utf8')).links, {}, 'beim nächsten Lauf wird alles neu versucht');
    await new Promise(res => setTimeout(res, 300));
    assert.deepEqual(crashes, []);
  } finally { popup = 'none'; process.off('unhandledRejection', onRej); }
});

test('Skripte: Lieferando läuft mit der LANCH-Aufgabe (Knopf + montags), Passwort nur DPAPI, nie geloggt', () => {
  const root = path.join(__dirname, '..');
  const jetzt = fs.readFileSync(path.join(root, 'NARA-LANCH-Jetzt.cmd'), 'utf8');
  assert.match(jetzt, /node lieferando-bridge\.mjs >> logs\\lanch\.log/);
  assert.ok(jetzt.indexOf('lieferando-bridge') < jetzt.indexOf('### LANCH Ende'), 'vor der Ende-Marke (Knopf wartet darauf)');
  const login = fs.readFileSync(path.join(root, 'NARA-Lieferando-Login.cmd'), 'utf8');
  assert.match(login, /lanch-login-save\.ps1" -Name Lieferando/); assert.match(login, /lieferando-bridge\.mjs --login/);
  const ps = fs.readFileSync(path.join(root, 'lanch-login-save.ps1'), 'utf8');
  assert.match(ps, /-AsSecureString/); assert.match(ps, /\$Name -ne 'LANCH' -and \$env:NARA_LIEFERANDO_DATA/);
  const br = fs.readFileSync(path.join(root, 'lieferando-bridge.mjs'), 'utf8');
  assert.doesNotMatch(br, /(log|say|console\.log)\([^)]*\bpass\b/i, 'Passwort nie loggen');
  assert.doesNotMatch(br, /localStorage|Authorization|Bearer/, 'kein Zugriff auf Tokens');
  const env = fs.readFileSync(path.join(root, 'scripts', 'lanch-env.cmd'), 'utf8');
  assert.match(env, /NARA_LIEFERANDO_PROFILE=D:\\NARA-Playwright\\lieferando-hub-profile/);
});
