'use strict';
// ✅ Inventur: Entwurf ändert nichts, Buchen nur Inhaber, Verkäufe zwischen Zählen und Buchen gehen nicht verloren.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { spawn } = require('node:child_process');
const { stopServer } = require('./helpers/stop-server.js');
const ST = require('../stocktake.js');

function sample() {
  return {
    suppliers: [{ id: 'sup_m', name: 'MELEDI' }, { id: 'sup_j', name: 'Jacob Brot' }],
    inventoryItems: [
      { id: 'i_pommes', name: 'Pommes', unit: 'g', baseUnit: 'g', currentStock: 25000, minimumStock: 20000, stockCounted: true },
      { id: 'i_wings', name: 'Wings', unit: 'kg', baseUnit: 'kg', currentStock: 4, minimumStock: 5 },
      { id: 'i_bun', name: 'Brioche', unit: 'piece', baseUnit: 'piece', currentStock: 100 },
      { id: 'i_sauce', name: 'Joppie Soße', unit: 'g', baseUnit: 'g', currentStock: 5000, stockCounted: false },
      { id: 'TEST_ITEM_VERIFY', name: 'TEST', unit: 'g', currentStock: 1 },
    ],
    supplierArticles: [
      { id: 'a_p', supplierId: 'sup_m', inventoryItemId: 'i_pommes', packageUnit: 'Karton', inventoryQuantityPerPackage: 10000, inventoryBaseUnit: 'g' },
      { id: 'a_w', supplierId: 'sup_m', inventoryItemId: 'i_wings', packageUnit: 'Beutel', inventoryQuantityPerPackage: 2.5, inventoryBaseUnit: 'kg' },
      { id: 'a_b', supplierId: 'sup_j', inventoryItemId: 'i_bun', packageUnit: 'Stück', inventoryQuantityPerPackage: 1, inventoryBaseUnit: 'piece' },
      { id: 'a_s', supplierId: 'sup_m', inventoryItemId: 'i_sauce', packageUnit: 'Eimer', inventoryQuantityPerPackage: 2500, inventoryBaseUnit: 'g' },
    ],
    purchasePriceHistory: [
      { inventoryItemId: 'i_pommes', supplierId: 'sup_m', unitPrice: 0.0014, baseUnit: 'g', createdAt: '2026-12-01T12:00:00Z' },
      { inventoryItemId: 'i_wings', supplierId: 'sup_m', unitPrice: 0.008, baseUnit: 'g', createdAt: '2026-12-01T12:00:00Z' },
    ],
    stockMovements: [{ id: 'm1', type: 'COUNT', inventoryItemId: 'i_wings', quantity: 4, createdAt: '2026-11-01T08:00:00Z' }],
    auditEvents: [], invoices: [],
  };
}
let seq = 0;
const o = (at = '2026-12-07T15:00:00.000Z', by = 'Chef') => ({ at, by, newId: p => p + '-' + (++seq) });
const item = (d, id) => d.inventoryItems.find(i => i.id === id);

test('Start: Auswahl alle / Lieferant / nur nicht gezählt; nur eine offene Inventur; Eingabe-Einheiten', () => {
  const d = sample();
  const st = ST.start(d, { kind: 'ALL' }, o());
  assert.deepEqual(st.itemIds, ['i_bun', 'i_sauce', 'i_pommes', 'i_wings'], 'Lieferant, dann Name; ohne TEST');
  assert.throws(() => ST.start(d, { kind: 'ALL' }, o()), /OPEN_EXISTS/);
  const v = ST.view(d);
  const by = id => v.items.find(x => x.id === id);
  assert.deepEqual(by('i_pommes').input, { unit: 'kg', factor: 1000 });
  assert.deepEqual(by('i_pommes').pack, { per: 10000, packageUnit: 'Karton' });
  assert.deepEqual(by('i_wings').input, { unit: 'kg', factor: 1 });
  assert.deepEqual(by('i_bun').input, { unit: 'piece', factor: 1 }); assert.equal(by('i_bun').pack, null, 'Stück à 1 → eine Eingabe');
  assert.ok(!JSON.stringify(v.items).includes('25000'), 'Systembestand wird beim Zählen nicht gezeigt');
  ST.cancel(d, o());
  assert.deepEqual(ST.start(d, { kind: 'SUPPLIER', supplierId: 'sup_j' }, o()).itemIds, ['i_bun']);
  ST.cancel(d, o());
  assert.deepEqual(ST.start(d, { kind: 'UNCOUNTED' }, o()).itemIds, ['i_bun', 'i_sauce']);
  ST.cancel(d, o());
  assert.throws(() => ST.start(d, { kind: 'SUPPLIER', supplierId: 'nope' }, o()), /NO_ITEMS/);
});

test('Zählen = Entwurf: Bestand bleibt; leer/negativ/halbe Stück verboten; ungewöhnlich → nur mit Bestätigung; überspringen', () => {
  const d = sample(); ST.start(d, {}, o());
  const before = JSON.stringify([d.inventoryItems, d.stockMovements]);
  ST.count(d, { itemId: 'i_pommes', quantity: 22500 }, o());           // 2 Kartons + 2,5 kg
  ST.count(d, { itemId: 'i_wings', quantity: 3 }, o());
  assert.equal(JSON.stringify([d.inventoryItems, d.stockMovements]), before, 'Entwurf ändert nichts');
  for (const q of ['', null, -1, 'abc']) assert.throws(() => ST.count(d, { itemId: 'i_bun', quantity: q }, o()), /BAD_QTY/);
  assert.throws(() => ST.count(d, { itemId: 'i_bun', quantity: 10.5 }, o()), /BAD_QTY/);
  assert.equal(ST.count(d, { itemId: 'i_bun', quantity: 0 }, o()).qty, 0, '0 ist erlaubt');
  assert.throws(() => ST.count(d, { itemId: 'i_bun', quantity: 5000 }, o()), /UNUSUAL/);
  assert.equal(ST.count(d, { itemId: 'i_bun', quantity: 5000, confirm: true }, o()).qty, 5000);
  ST.count(d, { itemId: 'i_bun', quantity: 80 }, o());                  // letzte Zahl gewinnt
  assert.throws(() => ST.count(d, { itemId: 'TEST_ITEM_VERIFY', quantity: 1 }, o()), /NOT_IN_SESSION/);
  ST.skip(d, { itemId: 'i_sauce' }, o());
  const s = ST.view(d).summary;
  assert.deepEqual([s.totals.counted, s.totals.skipped, s.totals.open], [3, 1, 0]);
  const p = s.lines.find(l => l.id === 'i_pommes');
  assert.deepEqual([p.system, p.counted, p.diff, p.diffValue], [{ value: 25, unit: 'kg' }, { value: 22.5, unit: 'kg' }, { value: -2.5, unit: 'kg' }, -3.5]);
  assert.equal(s.lines.find(l => l.id === 'i_wings').diffValue, -8);
  assert.equal(s.totals.diffValue, -11.5);
  assert.equal(s.totals.missingPrice, 1, 'Brioche ohne Preis');
});

test('Buchen: gezählter Bestand + Verkäufe seit dem Zählen, COUNT-Bewegung, gezählt ✔️; Übersprungene unverändert; nicht doppelt', () => {
  const d = sample(); const st = ST.start(d, {}, o());
  ST.count(d, { itemId: 'i_pommes', quantity: 22500 }, o('2026-12-07T15:00:00.000Z'));
  ST.count(d, { itemId: 'i_bun', quantity: 80 }, o());
  ST.skip(d, { itemId: 'i_sauce' }, o());
  // nach dem Zählen verkauft: 300 g Pommes
  item(d, 'i_pommes').currentStock -= 300;
  d.stockMovements.push({ id: 'sale', type: 'SALE_CONSUMPTION', inventoryItemId: 'i_pommes', quantity: -300, createdAt: '2026-12-07T15:30:00.000Z' });
  const r = ST.book(d, o('2026-12-07T16:00:00.000Z', 'Chef'));
  assert.deepEqual([r.items, r.skipped, r.open], [2, 1, 1]);
  assert.equal(item(d, 'i_pommes').currentStock, 22200, 'gezählt 22,5 kg − 300 g Verkauf danach');
  assert.equal(item(d, 'i_bun').currentStock, 80);
  assert.deepEqual([item(d, 'i_bun').stockCounted, item(d, 'i_bun').countedAt], [true, '2026-12-07T15:00:00.000Z']);
  assert.equal(item(d, 'i_sauce').currentStock, 5000); assert.equal(item(d, 'i_sauce').stockCounted, false);
  assert.equal(item(d, 'i_wings').currentStock, 4, 'nicht gezählt → unverändert');
  const mv = d.stockMovements.filter(m => m.via === 'STOCKTAKE');
  assert.deepEqual(mv.map(m => [m.inventoryItemId, m.quantity, m.referenceId]), [['i_bun', -20, st.id], ['i_pommes', -2500, st.id]]);
  assert.equal(st.status, 'BOOKED');
  assert.ok(d.auditEvents.some(e => e.type === 'STOCKTAKE_BOOKED'));
  assert.throws(() => ST.book(d, o()), /NOT_OPEN/);
  assert.equal(d.stockMovements.filter(m => m.via === 'STOCKTAKE').length, 2);
});

test('Verwerfen ändert nichts; nichts gezählt → nicht buchen; Artikel inzwischen inaktiv → übersprungen', () => {
  const d = sample(); ST.start(d, {}, o());
  assert.throws(() => ST.book(d, o()), /NOTHING_COUNTED/);
  ST.count(d, { itemId: 'i_bun', quantity: 50 }, o());
  const before = JSON.stringify([d.inventoryItems, d.stockMovements]);
  ST.cancel(d, o());
  assert.equal(JSON.stringify([d.inventoryItems, d.stockMovements]), before);
  assert.equal(ST.current(d), null);
  ST.start(d, {}, o());
  ST.count(d, { itemId: 'i_bun', quantity: 50 }, o()); ST.count(d, { itemId: 'i_wings', quantity: 2 }, o());
  item(d, 'i_bun').active = false;
  assert.equal(ST.book(d, o()).items, 1);
  assert.equal(item(d, 'i_bun').currentStock, 100);
  assert.equal(item(d, 'i_wings').currentStock, 2);
});

test('Route: ohne Anmeldung 401, Manager zählt aber bucht nicht (403), Inhaber bucht, zweites Buchen 409', async t => {
  const root = path.resolve(__dirname, '..');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nara-stocktake-'));
  const SKIP = new Set(['.git', 'data', 'node_modules', 'logs', '.env', 'dist', 'tse-sdk', 'nara-worker-deploy-archive-backup-20261007']);
  fs.cpSync(root, tmp, { recursive: true, filter: s => !SKIP.has(path.basename(s)) && !/\.(backup|mvp-backup)/.test(s) });
  fs.mkdirSync(path.join(tmp, 'data'));
  fs.writeFileSync(path.join(tmp, '.env'), 'SECRET_KEY=topsecret\n');
  fs.writeFileSync(path.join(tmp, 'data', 'nara-admin.json'), JSON.stringify(sample()));
  const port = require('./helpers/free-port.js').freePort(), base = `http://127.0.0.1:${port}`;
  const proc = spawn(process.execPath, ['server.js'], { cwd: tmp, env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', NARA_SERVICE_KEY: '', NARA_MANAGER_KEY: '', ANTHROPIC_API_KEY: '', GEMINI_API_KEY: '', NARA_NO_MONITOR: '1' }, stdio: 'ignore' });
  t.after(() => stopServer(proc, tmp));
  for (let i = 0; i < 80; i++) { try { await fetch(base + '/api/auth/me'); break; } catch { await new Promise(r => setTimeout(r, 150)); } }
  const call = async (method, url, body, cookie) => {
    const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch { /* html */ }
    const sc = r.headers.get('set-cookie'); return { status: r.status, json, cookie: sc ? sc.split(';')[0] : null };
  };
  const readData = () => JSON.parse(fs.readFileSync(path.join(tmp, 'data', 'nara-admin.json'), 'utf8'));
  const owner = (await call('POST', '/api/auth/bootstrap', { name: 'Chef', pin: '739402' })).cookie;
  assert.equal((await call('POST', '/api/auth/staff', { name: 'mgr', role: 'MANAGER', pin: '482916' }, owner)).status, 200);
  const emp = (await call('GET', '/api/auth/employees')).json.employees.find(e => e.name === 'mgr');
  const mgr = (await call('POST', '/api/auth/login', { employeeId: emp.id, pin: '482916' })).cookie;

  assert.equal((await call('GET', '/api/inventory/stocktake')).status, 401);
  assert.equal((await call('GET', '/api/inventory/stocktake', null, mgr)).json.open, null);
  const s = await call('POST', '/api/inventory/stocktake', { action: 'start', kind: 'ALL' }, mgr);
  assert.equal(s.status, 200, JSON.stringify(s.json)); assert.equal(s.json.open.items.length, 4);
  assert.equal((await call('POST', '/api/inventory/stocktake', { action: 'start' }, owner)).status, 409);
  assert.equal((await call('POST', '/api/inventory/stocktake', { action: 'count', itemId: 'i_bun', quantity: 5000 }, mgr)).json.code, 'UNUSUAL');
  assert.equal((await call('POST', '/api/inventory/stocktake', { action: 'count', itemId: 'i_bun', quantity: 1.5 }, mgr)).status, 422);
  const c = await call('POST', '/api/inventory/stocktake', { action: 'count', itemId: 'i_bun', quantity: 90 }, mgr);
  assert.equal(c.status, 200); assert.equal(c.json.open.summary.totals.counted, 1);
  assert.equal(readData().inventoryItems.find(i => i.id === 'i_bun').currentStock, 100, 'Entwurf ändert den Bestand nicht');
  assert.equal((await call('POST', '/api/inventory/stocktake', { action: 'book' }, mgr)).status, 403);
  const b = await call('POST', '/api/inventory/stocktake', { action: 'book' }, owner);
  assert.equal(b.status, 200, JSON.stringify(b.json)); assert.equal(b.json.result.items, 1); assert.equal(b.json.open, null);
  assert.equal((await call('POST', '/api/inventory/stocktake', { action: 'book' }, owner)).status, 409);
  const d = readData();
  assert.equal(d.inventoryItems.find(i => i.id === 'i_bun').currentStock, 90);
  assert.equal(d.stockMovements.filter(m => m.via === 'STOCKTAKE').length, 1);
  assert.equal((await call('POST', '/api/inventory/stocktake', { action: 'nope' }, owner)).status, 422);
});
