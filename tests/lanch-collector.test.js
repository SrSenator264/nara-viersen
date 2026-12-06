'use strict';
// LANCH-Sammler gegen eine nachgebaute api.lanch.com (kein echtes Konto): Liste → Datei-Link → PDF → /api/doc-router/ingest.
// Nur ab fromPeriod, nur gewählte Dateiarten, nichts doppelt, abgelaufene Sitzung → ruhig stoppen + Hinweis.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const { pathToFileURL } = require('node:url');

const pdfOf = s => Buffer.from('%PDF-1.4\n% ' + s + '\n');
let api, ingest, apiBase, ingestBase, browser, C, tmp, signedHits = 0;
const docs = [], alerts = [];
const LIST = [
  { id: 2680, period: '26-10-2', store_id: 1911, invoice_general: '26-10-2/67/invoice_general.pdf', credit_note: '26-10-2/67/credit_note.pdf', ingredient_delivery_attempts: '26-10-2/67/ingredient_delivery_attempts.pdf', overview: '26-10-2/67/overview.pdf', food_orders: '26-10-2/67/food_orders.pdf' },
  { id: 2998, period: '26-11-1', store_id: 1911, invoice_general: '26-11-1/67/invoice_general.pdf', credit_note: '26-11-1/67/credit_note.pdf', ingredient_delivery_attempts: '26-11-1/67/ingredient_delivery_attempts.pdf', overview: '26-11-1/67/overview.pdf', food_orders: '26-11-1/67/food_orders.pdf' },
  { id: 3301, period: '26-11-2', store_id: 1911, invoice_general: '26-11-2/67/invoice_general.pdf', credit_note: '26-11-2/67/credit_note.pdf', ingredient_delivery_attempts: null, overview: '26-11-2/67/overview.pdf', food_orders: null },
];
const cookieOf = req => (/lanch_session=(\w+)/.exec(req.headers.cookie || '') || [])[1];

test.before(async () => {
  C = await import(pathToFileURL(path.join(__dirname, '..', 'platform-statements-collector.mjs')).href);
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nara-lanch-'));
  api = http.createServer((req, res) => {
    const json = (s, b) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(b)); };
    // LANCH liefert manche Dateien als ZIP (Einkauf + Verkauf zusammen) — hier: die Bestellungen
    if (req.url.startsWith('/signed/') && /food_orders/.test(req.url)) { signedHits++; res.writeHead(200, { 'content-type': 'application/zip' }); return res.end(require('../zip-read.js').zip([{ name: 'Einkauf.pdf', data: pdfOf('einkauf') }, { name: 'Verkauf.pdf', data: pdfOf('verkauf') }])); }
    if (req.url.startsWith('/signed/')) { signedHits++; res.writeHead(200, { 'content-type': 'application/pdf' }); return res.end(pdfOf(decodeURIComponent(req.url.slice(8)))); }
    if (cookieOf(req) !== 'ok') return json(401, { detail: 'Not authenticated' });
    if (req.url.startsWith('/v1/store_invoices/?')) return json(200, { data: LIST, meta: { total: LIST.length }, sub_resources: [] });
    const m = /^\/v1\/store_invoices\/(\d+)\/files\/(\w+)$/.exec(req.url);
    if (m) return json(200, { data: { url: `${apiBase}/signed/${m[1]}-${m[2]}`, seconds_valid: 60 } });
    json(404, {});
  }).listen(0);
  ingest = http.createServer((req, res) => {
    let b = ''; req.on('data', c => { b += c; }); req.on('end', () => {
      const j = JSON.parse(b || '{}');
      if (req.url === '/api/doc-router/ingest') { docs.push({ ...j, key: req.headers['x-nara-service-key'] }); res.writeHead(202, { 'content-type': 'application/json' }); return res.end('{"ok":true,"items":[{"duplicate":false}]}'); }
      alerts.push(j); res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true}');
    });
  }).listen(0);
  apiBase = `http://127.0.0.1:${api.address().port}`; ingestBase = `http://127.0.0.1:${ingest.address().port}`;
  const { chromium } = require('playwright');
  try { browser = await chromium.launch({ headless: true, ...(process.env.FLAMO_PW_CHANNEL ? { channel: process.env.FLAMO_PW_CHANNEL } : {}) }); } catch { browser = null; }
});
test.after(async () => { if (browser) await browser.close(); api && api.close(); ingest && ingest.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

const session = (name, value) => { const f = path.join(tmp, name + '.json'); fs.writeFileSync(f, JSON.stringify({ cookies: value ? [{ name: 'lanch_session', value, domain: '127.0.0.1', path: '/', expires: -1, httpOnly: true, secure: false, sameSite: 'Lax' }] : [], origins: [] })); return f; };
const cfg = (sess, extra = {}) => ({ server: ingestBase, baseDir: tmp, stateFile: 'state.json', platforms: [{ id: 'LANCH', enabled: true, mode: 'LANCH_API', session: sess, apiBase, fromPeriod: '26-11-1', maxPerRun: 12, ...extra }] });

test('lanchJobs: ab fromPeriod, nur gewählte Dateiarten, nur Rechnung darf auto-buchen, sortiert', async () => {
  C = C || await import(pathToFileURL(path.join(__dirname, '..', 'platform-statements-collector.mjs')).href);
  const j = C.lanchJobs(LIST, { fromPeriod: '26-11-1' });
  assert.deepEqual(j.map(x => x.filename), ['LANCH_Rechnung_26-11-1.pdf', 'LANCH_Gutschrift_26-11-1.pdf', 'LANCH_Zutatenlieferungen_26-11-1.pdf', 'LANCH_Rechnung_26-11-2.pdf', 'LANCH_Gutschrift_26-11-2.pdf']);
  assert.deepEqual(j.filter(x => x.autoBook).map(x => x.period), ['26-11-1', '26-11-2']);
  assert.equal(C.lanchJobs(LIST).length, 8, 'ohne fromPeriod alles (ohne leere Felder)');
  assert.equal(C.lanchJobs([{ id: 1, period: 'kaputt', invoice_general: 'x.pdf' }]).length, 0);
});

test('gültige Sitzung: neue LANCH-Belege einmal an /api/doc-router/ingest; zweiter Lauf schickt nichts doppelt', async t => {
  if (!browser) return t.skip('kein Playwright-Browser (FLAMO_PW_CHANNEL=msedge setzen)');
  docs.length = 0; alerts.length = 0;
  const sessFile = session('ok', 'ok'), before = fs.readFileSync(sessFile, 'utf8');
  const r = await C.runCollector(cfg(sessFile), { browser, log: () => {}, serviceKey: 'svc' });
  assert.equal(r[0].status, 'OK'); assert.equal(r[0].sent, 5);
  const inv = docs.find(d => d.files[0].filename === 'LANCH_Rechnung_26-11-1.pdf');
  assert.deepEqual([inv.platform, inv.docType, inv.autoBook, inv.type, inv.key], ['LANCH', 'invoice_general', true, 'PURCHASE_INVOICE', 'svc']);
  assert.equal(Buffer.from(inv.files[0].data, 'base64').toString(), pdfOf('2998-invoice_general').toString());
  const credit = docs.find(d => d.docType === 'credit_note');
  assert.equal(credit.autoBook, false); assert.equal(credit.type, undefined, 'Gutschrift: KI sortiert selbst, nie auto-gebucht');
  assert.ok(!docs.some(d => /26-10-2/.test(d.files[0].filename)), 'nichts vor fromPeriod');
  const again = await C.runCollector(cfg(sessFile), { browser, log: () => {}, serviceKey: 'svc' });
  assert.equal(again[0].sent, 0); assert.equal(docs.length, 5); assert.equal(alerts.length, 0);
  assert.equal(fs.readFileSync(sessFile, 'utf8'), before, 'Sitzungsdatei wird nie überschrieben');
});

test('autoBook:false in der Konfiguration → nichts wird zur Auto-Buchung geschickt', async t => {
  if (!browser) return t.skip('kein Playwright-Browser');
  docs.length = 0;
  await C.runCollector({ ...cfg(session('ok2', 'ok'), { autoBook: false }), stateFile: 'state-nb.json' }, { browser, log: () => {} });
  assert.ok(docs.length > 0); assert.ok(docs.every(d => d.autoBook === false));
});

test('LANCH-ZIP (Einkauf + Verkauf) → als .zip geschickt, ohne vorgegebene Art, nie auto-gebucht', async t => {
  if (!browser) return t.skip('kein Playwright-Browser');
  docs.length = 0;
  const r = await C.runCollector({ ...cfg(session('okz', 'ok'), { files: ['invoice_general', 'food_orders'], autoBookFiles: ['invoice_general', 'food_orders'] }), stateFile: 'state-zip.json' }, { browser, log: () => {} });
  assert.equal(r[0].status, 'OK');
  const z = docs.find(d => d.docType === 'food_orders');
  assert.equal(z.files[0].filename, 'LANCH_Bestellungen_26-11-1.zip');
  assert.deepEqual([z.autoBook, z.type], [false, undefined]);
  const inside = require('../zip-read.js').unzip(Buffer.from(z.files[0].data, 'base64')).map(x => x.name);
  assert.deepEqual(inside, ['Einkauf.pdf', 'Verkauf.pdf']);
  assert.equal(docs.find(d => d.files[0].filename === 'LANCH_Rechnung_26-11-1.pdf').autoBook, true, 'PDF-Rechnung bleibt wie bisher');
});

test('maxPerRun begrenzt; dry-run schickt nichts und merkt sich nichts', async t => {
  if (!browser) return t.skip('kein Playwright-Browser');
  docs.length = 0;
  const r = await C.runCollector({ ...cfg(session('ok3', 'ok'), { maxPerRun: 2 }), stateFile: 'state-max.json' }, { browser, log: () => {} });
  assert.equal(r[0].sent, 2); assert.equal(docs.length, 2);
  const d = await C.runCollector({ ...cfg(session('ok4', 'ok')), stateFile: 'state-dry.json' }, { browser, log: () => {}, dryRun: true });
  assert.equal(d[0].sent, 5); assert.equal(docs.length, 2); assert.ok(!fs.existsSync(path.join(tmp, 'state-dry.json')));
});

test('abgelaufene Sitzung (401) → SESSION_EXPIRED + Hinweis, nichts geladen; keine Sitzungsdatei → NO_SESSION', async t => {
  if (!browser) return t.skip('kein Playwright-Browser');
  docs.length = 0; alerts.length = 0; const hits = signedHits;
  const r = await C.runCollector({ ...cfg(session('old', 'expired')), stateFile: 'state-x.json' }, { browser, log: () => {} });
  assert.equal(r[0].status, 'SESSION_EXPIRED'); assert.equal(docs.length, 0); assert.equal(signedHits, hits);
  const n = await C.runCollector({ ...cfg(path.join(tmp, 'fehlt.json')), stateFile: 'state-y.json' }, { browser, log: () => {} });
  assert.equal(n[0].status, 'NO_SESSION');
  assert.deepEqual(alerts, [{ platform: 'LANCH', type: 'SESSION_EXPIRED' }, { platform: 'LANCH', type: 'NO_SESSION' }]);
});

test('Route /api/doc-router/ingest = Service (Schlüssel/loopback); Freigabe & «Selbst geprüft» bleiben beim Inhaber', () => {
  const A = require('../auth.js');
  assert.equal(A.policyFor('POST', '/api/doc-router/ingest'), 'service');
  assert.notEqual(A.policyFor('POST', '/api/doc-router/din-1/approve'), 'service');
  assert.notEqual(A.policyFor('POST', '/api/doc-router/din-1/reviewed'), 'service');
  const src = fs.readFileSync(path.join(__dirname, '..', 'platform-statements-collector.mjs'), 'utf8');
  assert.doesNotMatch(src, /\.fill\(|password/i, 'nie selbst einloggen');
  const saver = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'save-collector-session.mjs'), 'utf8');
  assert.doesNotMatch(saver, /\.fill\(|\.type\(/, 'Sitzung speichern: der Inhaber tippt selbst');
});
