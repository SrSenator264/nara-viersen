'use strict';
// نافذة جسر أوبر بتضل مصغّرة: عند التشغيل، وقت مزامنة التاريخ، ووقت إعادة التحميل. متصفح حقيقي (مو headless) مع سيرفر محلي.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');

let W, server, base, tmp, chromium;
const hits = [];
test.before(async () => {
  W = await import('../uber-window.mjs');
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nara-uber-win-'));
  server = http.createServer((req, res) => {
    hits.push(req.url);
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(req.url === '/orders' ? '<script>setInterval(()=>fetch("/poll"),200)</script>orders' : '<script>fetch("/history-data")</script>ok');
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  try { ({ chromium } = require('playwright')); } catch { chromium = null; }
});
test.after(() => { if (server) { server.closeAllConnections(); server.close(); } fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); });

async function launch(t, name, args = []) {
  if (!chromium) { t.skip('kein Playwright'); return null; }
  const channel = process.env.FLAMO_PW_CHANNEL;
  try { return await chromium.launchPersistentContext(path.join(tmp, name), { headless: false, viewport: null, args, ...(channel ? { channel } : {}) }); }
  catch { t.skip('Browser startet nicht (FLAMO_PW_CHANNEL=msedge setzen)'); return null; }
}

test('Fenster bleibt minimiert: Start, Reload, Verlauf-Abgleich; Bestellseite fragt weiter ab', async t => {
  const ctx = await launch(t, 'a'); if (!ctx) return;
  try {
    const { page, historyTab, minimized } = await W.openBridgeWindow(ctx);
    const state = () => W.windowState(ctx, page);
    assert.equal(minimized, true); assert.equal(await state(), 'minimized');
    await page.goto(base + '/orders'); await page.reload();
    assert.equal(await state(), 'minimized', 'nach Reload');

    hits.length = 0;
    for (let i = 0; i < 2; i++) {
      const visit = W.visitHistory(ctx, page, historyTab, base + '/history', 800);
      await page.waitForTimeout(400);
      assert.equal(await state(), 'minimized', 'während Verlauf-Abgleich');
      assert.equal(await visit, historyTab, 'gleicher Tab wird wiederverwendet');
      assert.equal(await state(), 'minimized', 'nach Verlauf-Abgleich');
    }
    assert.equal(hits.filter(u => u === '/history-data').length, 2, 'Verlauf lädt seine Daten auch minimiert');
    assert.ok(hits.filter(u => u === '/poll').length >= 5, 'Bestellseite läuft minimiert weiter');
    assert.equal(ctx.pages().length, 2); assert.equal(historyTab.url(), 'about:blank');

    // Tab von Hand geschlossen → neuer Tab, Fenster danach wieder minimiert
    await historyTab.close();
    const fresh = await W.visitHistory(ctx, page, historyTab, base + '/history', 300);
    assert.notEqual(fresh, historyTab); assert.equal(await state(), 'minimized', 'nach neuem Tab');

    // Login nötig: anzeigen, danach wieder minimieren
    await W.showWindow(ctx, page); assert.equal(await state(), 'normal');
    await W.visitHistory(ctx, page, fresh, base + '/history', 100);
    assert.equal(await state(), 'normal', 'offenes Fenster wird nicht einfach minimiert');
    await W.minimizeWindow(ctx, page); assert.equal(await state(), 'minimized');
  } finally { await ctx.close(); }
});

test('auch ein maximiertes Fenster wird minimiert', async t => {
  const ctx = await launch(t, 'b', ['--start-maximized']); if (!ctx) return;
  try {
    const { page } = await W.openBridgeWindow(ctx);
    assert.equal(await W.windowState(ctx, page), 'minimized');
  } finally { await ctx.close(); }
});

test('Minimieren schlägt fehl → kein Absturz der Brücke', async () => {
  const page = { bringToFront: async () => {} };
  const ctx = { pages: () => [page], newPage: async () => { throw new Error('x'); }, newCDPSession: async () => { throw new Error('x'); } };
  assert.deepEqual(await W.openBridgeWindow(ctx), { page, historyTab: null, minimized: false });
});

test('uber-bridge öffnet selbst keine Tabs mehr (newPage holt das Fenster nach vorne)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'uber-bridge.mjs'), 'utf8');
  assert.doesNotMatch(src, /\.newPage\(/);
  assert.match(src, /if \(!loginShown\)/, 'Login-Fenster nur einmal zeigen');
});
