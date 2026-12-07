'use strict';
// 📦 Lager-Startseite: Kacheln, Status, Einheiten, Gebinde, Lagerwert, Ausblenden; Route nur lesen.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { spawn } = require('node:child_process');
const { stopServer } = require('./helpers/stop-server.js');
const SS = require('../stock-screen.js');

function sample() {
  return {
    suppliers: [{ id: 'sup_m', name: 'MELEDI' }, { id: 'sup_j', name: 'Jacob Brot' }],
    inventoryItems: [
      { id: 'i_pommes', name: 'Pommes', unit: 'g', baseUnit: 'g', currentStock: 25000, minimumStock: 20000, stockCounted: true },
      { id: 'i_wings', name: 'Wings', unit: 'kg', baseUnit: 'kg', currentStock: 1.5, minimumStock: 5 },                 // alt (kg), gezählt über COUNT
      { id: 'i_bun', name: 'Brioche', unit: 'piece', baseUnit: 'piece', currentStock: -4, minimumStock: 50, stockCounted: true },
      { id: 'i_sauce', name: 'Joppie Soße', unit: 'g', baseUnit: 'g', currentStock: 5000, stockCounted: false },         // neu aus Karte, nicht gezählt
      { id: 'i_salt', name: 'Salz', unit: 'g', baseUnit: 'g', currentStock: 800, stockCounted: true },                    // kein Mindestbestand, kein Preis
      { id: 'i_old', name: 'Alt', unit: 'g', currentStock: 100, active: false },
      { id: 'TEST_ITEM_VERIFY', name: 'TEST', unit: 'g', currentStock: 1 },
    ],
    supplierArticles: [
      { id: 'a_p', supplierId: 'sup_m', inventoryItemId: 'i_pommes', packageUnit: 'Karton', inventoryQuantityPerPackage: 10000, inventoryBaseUnit: 'g' },
      { id: 'a_w', supplierId: 'sup_m', inventoryItemId: 'i_wings', packageUnit: 'Beutel', inventoryQuantityPerPackage: 2.5, inventoryBaseUnit: 'kg' },
      { id: 'a_b', supplierId: 'sup_j', inventoryItemId: 'i_bun', packageUnit: 'Stück', inventoryQuantityPerPackage: 1, inventoryBaseUnit: 'piece' },
    ],
    purchasePriceHistory: [
      { id: 'p1', inventoryItemId: 'i_pommes', supplierId: 'sup_m', unitPrice: 0.0016, baseUnit: 'g', createdAt: '2026-11-02T12:00:00.000Z' },
      { id: 'p2', inventoryItemId: 'i_pommes', supplierId: 'sup_m', unitPrice: 0.0014, baseUnit: 'g', createdAt: '2026-11-26T12:00:00.000Z' },
      { id: 'p3', inventoryItemId: 'i_wings', supplierId: 'sup_m', unitPrice: 0.008, baseUnit: 'g', createdAt: '2026-12-02T12:00:00.000Z' },
      { id: 'p4', inventoryItemId: 'i_sauce', supplierId: 'sup_m', unitPrice: 0.0044, baseUnit: 'g', createdAt: '2026-11-26T12:00:00.000Z' },
      { id: 'p5', inventoryItemId: 'i_bun', supplierId: 'sup_j', unitPrice: 0.7, invoiceId: 'nope', supplierArticleId: 'a_b', createdAt: '2026-11-22T12:00:00.000Z' }, // Rechnung weg → Inhalt vom Lieferantenartikel (1 Stk)
      { id: 'p6', inventoryItemId: 'i_salt', unitPrice: 3.5, invoiceId: 'nope', createdAt: '2026-11-22T12:00:00.000Z' },                  // Gebinde unbekannt → kein sicherer Preis
    ],
    stockMovements: [
      { id: 'm1', type: 'COUNT', inventoryItemId: 'i_wings', quantity: 1, createdAt: '2026-11-01T08:00:00.000Z' },
      { id: 'm2', type: 'GOODS_RECEIPT', inventoryItemId: 'i_wings', quantity: 2.5, supplierId: 'sup_m', createdAt: '2026-12-02T10:00:00.000Z' },
      { id: 'm3', type: 'SALE_CONSUMPTION', inventoryItemId: 'i_wings', quantity: -2, createdAt: '2026-12-03T19:00:00.000Z' },
    ],
    invoices: [],
  };
}

test('Kacheln + Status: leer/wenig nur gezählt, ❓ nicht gezählt, Wert ohne ❓ und ohne Preis', () => {
  const d = sample(), before = JSON.stringify(d);
  const r = SS.build(d);
  assert.equal(JSON.stringify(d), before, 'nur lesen');
  assert.deepEqual(r.cards.map(c => [c.id, c.status]), [['i_bun', 'OUT'], ['i_wings', 'LOW'], ['i_pommes', 'OK'], ['i_salt', 'OK'], ['i_sauce', 'UNCOUNTED']]);
  assert.deepEqual([r.tiles.out, r.tiles.low, r.tiles.uncounted, r.tiles.ok], [1, 1, 1, 2]);
  // Wert: Pommes 25 kg × 1,40 €/kg = 35; Wings 1,5 kg × 8 €/kg = 12; Brioche 0 Stk; Salz ohne Preis; Soße nicht gezählt
  assert.equal(r.tiles.value, 47);
  assert.equal(r.tiles.valueMissing, 1, 'Salz ohne Preis');
  assert.ok(!r.cards.some(c => /TEST|i_old/.test(c.id)), 'TEST + inaktiv ausgeblendet');
});

test('Karte: Einheiten (g → kg, alte kg-Artikel, Stück), Gebinde, Preis pro kg + Änderung, negativ, Bewegungen', () => {
  const r = SS.build(sample()), c = id => r.cards.find(x => x.id === id);
  const p = c('i_pommes');
  assert.deepEqual(p.stock, { value: 25, unit: 'kg' });
  assert.deepEqual(p.packs, { full: 2, packageUnit: 'Karton', per: { value: 10, unit: 'kg' }, rest: { value: 5, unit: 'kg' } });
  assert.deepEqual(p.price, { value: 1.4, unit: 'kg' }); assert.equal(p.changePct, -12.5);
  assert.deepEqual([p.supplierName, p.emoji, p.value], ['MELEDI', '🍟', 35]);
  const w = c('i_wings');
  assert.deepEqual(w.stock, { value: 1.5, unit: 'kg' }); assert.equal(w.packs, null, 'unter 1 Beutel → keine Gebinde-Zeile');
  assert.deepEqual(w.price, { value: 8, unit: 'kg' }); assert.equal(w.lastReceiptAt, '2026-12-02');
  assert.deepEqual(w.moves.map(m => [m.type, m.qty.value, m.qty.unit]), [['SALE_CONSUMPTION', -2, 'kg'], ['GOODS_RECEIPT', 2.5, 'kg'], ['COUNT', 1, 'kg']]);
  assert.deepEqual(w.min, { value: 5, unit: 'kg' });
  const b = c('i_bun');
  assert.deepEqual([b.stock.value, b.stock.unit, b.negative], [0, 'piece', true]);
  assert.deepEqual(b.price, { value: 0.7, unit: 'piece' });
  const s = c('i_sauce');
  assert.deepEqual([s.counted, s.value, s.status], [false, null, 'UNCOUNTED']);
  assert.equal(c('i_salt').min, null);
  // 0 bei kg-Artikel → «0 kg»; Stück-Gebinde à 1 → keine Gebinde-Zeile
  const d0 = sample(); d0.inventoryItems[1].currentStock = 0; d0.inventoryItems[2].currentStock = 140;
  const r0 = SS.build(d0);
  assert.deepEqual(r0.cards.find(x => x.id === 'i_wings').stock, { value: 0, unit: 'kg' });
  assert.equal(r0.cards.find(x => x.id === 'i_bun').packs, null);
  assert.deepEqual(r.suppliers, [{ id: 'sup_j', name: 'Jacob Brot', count: 1 }, { id: 'sup_m', name: 'MELEDI', count: 3 }]);
});

test('viele Artikel bleiben schnell (300 Artikel, 5000 Bewegungen)', () => {
  const d = { suppliers: [], supplierArticles: [], purchasePriceHistory: [], stockMovements: [], inventoryItems: [], invoices: [] };
  for (let i = 0; i < 300; i++) {
    d.inventoryItems.push({ id: 'i' + i, name: 'Artikel ' + i, unit: 'g', currentStock: i * 10, minimumStock: 500, stockCounted: true });
    d.purchasePriceHistory.push({ inventoryItemId: 'i' + i, unitPrice: 0.01, baseUnit: 'g', createdAt: '2026-12-01' });
  }
  for (let i = 0; i < 5000; i++) d.stockMovements.push({ id: 'm' + i, type: 'SALE_CONSUMPTION', inventoryItemId: 'i' + (i % 300), quantity: -1, createdAt: '2026-12-0' + (1 + i % 7) });
  const t0 = Date.now(), r = SS.build(d);
  assert.equal(r.cards.length, 300);
  assert.ok(Date.now() - t0 < 1000, 'dauert ' + (Date.now() - t0) + ' ms');
});

test('Route: ohne Anmeldung 401, mit Anmeldung Karten, Datei unverändert', async t => {
  const root = path.resolve(__dirname, '..');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nara-stock-'));
  const SKIP = new Set(['.git', 'data', 'node_modules', 'logs', '.env', 'dist', 'tse-sdk', 'nara-worker-deploy-archive-backup-20261007']);
  fs.cpSync(root, tmp, { recursive: true, filter: s => !SKIP.has(path.basename(s)) && !/\.(backup|mvp-backup)/.test(s) });
  fs.mkdirSync(path.join(tmp, 'data'));
  fs.writeFileSync(path.join(tmp, '.env'), 'SECRET_KEY=topsecret\n');
  fs.writeFileSync(path.join(tmp, 'data', 'nara-admin.json'), JSON.stringify(sample()));
  const port = require('./helpers/free-port.js').freePort(), base = `http://127.0.0.1:${port}`;
  const proc = spawn(process.execPath, ['server.js'], { cwd: tmp, env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', NARA_SERVICE_KEY: '', NARA_MANAGER_KEY: '', ANTHROPIC_API_KEY: '', GEMINI_API_KEY: '', NARA_NO_MONITOR: '1' }, stdio: 'ignore' });
  t.after(() => stopServer(proc, tmp));
  for (let i = 0; i < 80; i++) { try { await fetch(base + '/api/auth/me'); break; } catch { await new Promise(r => setTimeout(r, 150)); } }
  const file = path.join(tmp, 'data', 'nara-admin.json');
  assert.equal((await fetch(base + '/api/inventory/stock-screen')).status, 401);
  const bs = await fetch(base + '/api/auth/bootstrap', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Chef', pin: '739402' }) });
  assert.equal(bs.status, 200);
  const cookie = bs.headers.get('set-cookie').split(';')[0];
  const before = fs.readFileSync(file, 'utf8');
  const r = await fetch(base + '/api/inventory/stock-screen', { headers: { cookie } });
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.cards.length, 5); assert.equal(j.tiles.out, 1);
  assert.equal(fs.readFileSync(file, 'utf8'), before, 'GET schreibt nichts');
  const js = await fetch(base + '/stock-screen-ui.js', { headers: { cookie } });
  assert.equal(js.status, 200, 'Frontend-Skript wird ausgeliefert');
  assert.notEqual((await fetch(base + '/stock-screen.js', { headers: { cookie } })).status, 200, 'Server-Datei wird nicht ausgeliefert');
});
