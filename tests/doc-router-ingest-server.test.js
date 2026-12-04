'use strict';
// Sammler-Eingang mit echtem Server + gefälschtem Claude: /api/doc-router/ingest nur mit Service-Schlüssel,
// Auto-Buchung nach 3 Prüfungen, «Selbst geprüft» nur durch den Inhaber.
const test = require('node:test'), assert = require('node:assert/strict');
const { stopServer } = require('./helpers/stop-server.js');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http'), { spawn } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const SKIP = new Set(['.git', 'data', 'node_modules', 'logs', '.env', 'dist', 'tse-sdk', 'nara-worker-deploy-archive-backup-20261007']);
const INV = { supplierName: 'LANCH GmbH', customerNumber: null, invoiceNumber: 'LA-26-11-1', invoiceDate: '2026-11-16', deliveryDate: null, netAmount: 200, vatAmount: 14, grossAmount: 214, currency: 'EUR',
  lines: [{ supplierArticleCode: '60159129', originalDescription: 'LANCH Wings', suggestedInventoryName: 'Wings', quantity: 2, packageUnit: 'KT', packageContent: null, packageContentUnit: null, unitPrice: 100, lineTotal: 200, vatRate: 7 }] };

test('Sammler → /api/doc-router/ingest → automatisch gebucht mit KI-Markierung; Inhaber hakt «Selbst geprüft» ab', async t => {
  let reads = 0;
  const ai = http.createServer((req, res) => {
    let b = ''; req.on('data', c => { b += c; }); req.on('end', () => {
      const body = JSON.parse(b || '{}'), tool = body.tool_choice && body.tool_choice.name;
      let input = { docType: 'OTHER', confidence: 0.1 };
      if (tool === 'save_invoice') { reads++; input = INV; }
      res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ content: [{ type: 'tool_use', name: tool, input }] }));
    });
  });
  await new Promise(r => ai.listen(0, '127.0.0.1', r));
  t.after(() => new Promise(r => ai.close(r)));

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nara-dr-ing-'));
  fs.cpSync(root, tmp, { recursive: true, filter: s => !SKIP.has(path.basename(s)) && !/\.(backup|mvp-backup)/.test(s) });
  fs.mkdirSync(path.join(tmp, 'data'));
  fs.writeFileSync(path.join(tmp, '.env'), 'SECRET_KEY=topsecret\n');
  const fakeLanch = path.join(tmp, 'fake-lanch.js');
  fs.writeFileSync(fakeLanch, "setTimeout(()=>{console.log('Server '+process.env.NARA_BASE_URL);console.log('[LANCH] OK · gesendet 0 · gefunden 0')},600)");
  // gefälschtes schtasks: Aufgabe gibt es nur, wenn task-exists da ist; /run schreibt (wie NARA-LANCH-Jetzt.cmd /quiet) Marken ins Protokoll
  const fakeTasks = path.join(tmp, 'fake-schtasks.js');
  fs.writeFileSync(fakeTasks, `const fs=require('fs'),p=require('path'),a=process.argv.slice(2),flag=p.join(${JSON.stringify(tmp)},'task-exists');
if(!fs.existsSync(flag))process.exit(1);
fs.appendFileSync(p.join(${JSON.stringify(tmp)},'calls.txt'),a.join(' ')+'\\n');
if(a[0]==='/run'){fs.mkdirSync(p.join(${JSON.stringify(tmp)},'logs'),{recursive:true});const L=p.join(${JSON.stringify(tmp)},'logs','lanch.log');fs.appendFileSync(L,'### LANCH Start\\n');
 setTimeout(()=>{},0);require('child_process').spawn(process.execPath,['-e',"setTimeout(()=>require('fs').appendFileSync(process.argv[1],'2026-12-04 10:00:00 Profil belegt oder Browser fehlt: x\\\\n### LANCH Ende code=3\\\\n'),800)",L],{detached:true,stdio:'ignore'}).unref()}
process.exit(0);`);
  const port = 6700 + Math.floor(Math.random() * 250), base = `http://127.0.0.1:${port}`;
  const proc = spawn(process.execPath, ['server.js'], { cwd: tmp, env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', NARA_SERVICE_KEY: 'svc-test-key', NARA_MANAGER_KEY: '', GEMINI_API_KEY: '', QONTO_LOGIN: '', QONTO_SECRET: '', NARA_INVOICE_PROVIDER: '', NARA_NO_MONITOR: '1', NARA_LANCH_SCRIPT: fakeLanch, NARA_LANCH_SCHTASKS: fakeTasks,
    TELEGRAM_BOT_TOKEN: '', ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_BASE_URL: 'http://127.0.0.1:' + ai.address().port }, stdio: 'ignore' });
  t.after(() => stopServer(proc, tmp));
  for (let i = 0; i < 60; i++) { try { await fetch(base + '/api/auth/me'); break; } catch { await new Promise(r => setTimeout(r, 150)); } }
  const call = async (method, url, body, headers = {}) => {
    const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch { /* html */ }
    const sc = r.headers.get('set-cookie'); return { status: r.status, json, cookie: sc ? sc.split(';')[0] : null };
  };
  const owner = { cookie: (await call('POST', '/api/auth/bootstrap', { name: 'Chef', pin: '739402' })).cookie };
  const svc = { 'x-nara-service-key': 'svc-test-key' };
  const body = { platform: 'LANCH', docType: 'invoice_general', autoBook: true, type: 'PURCHASE_INVOICE', files: [{ filename: 'LANCH_Rechnung_26-11-1.pdf', data: Buffer.from('%PDF-1.4 lanch').toString('base64') }] };

  assert.equal((await call('POST', '/api/doc-router/ingest', body)).status, 401, 'ohne Schlüssel');
  assert.equal((await call('POST', '/api/doc-router/ingest', body, { 'x-nara-service-key': 'falsch' })).status, 401);
  assert.equal((await call('POST', '/api/doc-router/ingest', { ...body, platform: '' }, svc)).status, 422);
  const up = await call('POST', '/api/doc-router/ingest', body, svc);
  assert.equal(up.status, 202, JSON.stringify(up.json));
  const id = up.json.items[0].id;
  assert.equal((await call('POST', '/api/doc-router/ingest', body, svc)).json.items[0].duplicate, true, 'gleiche Datei = doppelt');

  let item;
  for (let i = 0; i < 80; i++) { item = (await call('GET', '/api/doc-router/inbox', null, owner)).json.items.find(x => x.id === id); if (item && !['QUEUED', 'ROUTING'].includes(item.status) && item.autoBook) break; await new Promise(r => setTimeout(r, 150)); }
  assert.equal(item.status, 'APPROVED', JSON.stringify(item)); assert.equal(item.autoBook.ok, true); assert.equal(item.source, 'COLLECTOR');
  assert.equal(reads, 2, 'zwei Lesungen');

  // Service darf weder freigeben noch abhaken
  assert.equal((await call('POST', `/api/doc-router/${id}/reviewed`, {}, svc)).status, 401);
  const rv = await call('POST', `/api/doc-router/${id}/reviewed`, {}, owner);
  assert.equal(rv.status, 200, JSON.stringify(rv.json));
  item = (await call('GET', '/api/doc-router/inbox', null, owner)).json.items.find(x => x.id === id);
  assert.equal(item.autoBook.reviewedBy, 'Chef');

  // Knopf «LANCH jetzt holen»: nur Inhaber, nur ein Lauf gleichzeitig, Ergebnis + Protokoll
  assert.equal((await call('POST', '/api/doc-router/collect-lanch', {}, svc)).status, 401, 'Service darf nicht starten');
  const st = await call('POST', '/api/doc-router/collect-lanch', {}, owner);
  assert.equal(st.status, 202, JSON.stringify(st.json)); assert.equal(st.json.running, true);
  assert.equal((await call('POST', '/api/doc-router/collect-lanch', {}, owner)).status, 409, 'läuft schon');
  let run;
  for (let i = 0; i < 60; i++) { run = (await call('GET', '/api/doc-router/collect-lanch', null, owner)).json; if (!run.running) break; await new Promise(r => setTimeout(r, 150)); }
  assert.equal(run.code, 0); assert.equal(run.mode, 'DIRECT', 'ohne Aufgabe direkt'); assert.match(run.last, /\[LANCH\] OK · gesendet 0/); assert.match(run.last, /127\.0\.0\.1:\d+/, 'Ladenrechner schickt an sich selbst');
  assert.match(fs.readFileSync(path.join(tmp, 'logs', 'lanch.log'), 'utf8'), /Knopf Chef/);

  // mit Aufgabe «Flamo LANCH»: Knopf startet die Aufgabe (Konto des Inhabers) und liest Ende/Code aus dem Protokoll
  fs.writeFileSync(path.join(tmp, 'task-exists'), '1');
  const st2 = await call('POST', '/api/doc-router/collect-lanch', {}, owner);
  assert.equal(st2.status, 202); assert.equal(st2.json.mode, 'TASK');
  for (let i = 0; i < 60; i++) { run = (await call('GET', '/api/doc-router/collect-lanch', null, owner)).json; if (!run.running) break; await new Promise(r => setTimeout(r, 200)); }
  assert.equal(run.code, 3); assert.match(run.last, /Profil belegt/); assert.doesNotMatch(run.last, /Knopf Chef/, 'nur der neue Lauf');
  assert.match(fs.readFileSync(path.join(tmp, 'calls.txt'), 'utf8'), /\/query \/tn Flamo LANCH\n\/run \/tn Flamo LANCH/);
});
