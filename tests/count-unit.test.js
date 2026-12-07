'use strict';
// 📏 Zähleinheit: nur Anzeige/Eingabe, Bestand bleibt in der Lagereinheit.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { spawn } = require('node:child_process');
const { stopServer } = require('./helpers/stop-server.js');
const CU = require('../count-unit.js');
const ST = require('../stocktake.js');
const SS = require('../stock-screen.js');

function sample() {
  return {
    suppliers: [{ id: 'sup_m', name: 'MELEDI' }],
    inventoryItems: [
      { id: 'i_pommes', name: 'Pommes', unit: 'g', baseUnit: 'g', currentStock: 25000, stockCounted: true },
      { id: 'i_wings', name: 'Wings', unit: 'piece', baseUnit: 'piece', currentStock: 150, stockCounted: true },
      { id: 'i_hack', name: 'Hackfleisch', unit: 'kg', baseUnit: 'kg', currentStock: 4.5, stockCounted: true },
      { id: 'i_cola', name: 'Cola', unit: 'l', baseUnit: 'l', currentStock: 12 },
      { id: 'i_cheese', name: 'Cheddar', unit: 'g', baseUnit: 'g', currentStock: 500 },
      { id: 'i_odd', name: 'Komisch', unit: 'Bund', currentStock: 3 },
      { id: 'TEST_ITEM_VERIFY', name: 'TEST', unit: 'g', currentStock: 1 },
    ],
    supplierArticles: [
      { id: 'a_p', supplierId: 'sup_m', inventoryItemId: 'i_pommes', packageUnit: 'Karton', inventoryQuantityPerPackage: 10000, inventoryBaseUnit: 'g' },
      { id: 'a_w', supplierId: 'sup_m', inventoryItemId: 'i_wings', packageUnit: 'Beutel', inventoryQuantityPerPackage: 60, inventoryBaseUnit: 'piece' },
      { id: 'a_c', supplierId: 'sup_m', inventoryItemId: 'i_cola', packageUnit: 'Flasche', inventoryQuantityPerPackage: 1.5, inventoryBaseUnit: 'l' },
    ],
    purchasePriceHistory: [], stockMovements: [], auditEvents: [], invoices: [],
  };
}
let seq = 0;
const o = (by = 'Chef') => ({ at: '2026-12-07T15:00:00.000Z', by, newId: p => p + '-' + (++seq) });
const item = (d, id) => d.inventoryItems.find(i => i.id === id);

test('Umrechnung: Beutel → Stück, Karton → g, kg ↔ g, l ↔ ml, Stück bei Gewicht', () => {
  const d = sample();
  CU.setUnit(d, { itemId: 'i_wings', kind: 'bag', contentQty: 60 }, o());
  assert.deepEqual(item(d, 'i_wings').countUnit, { kind: 'bag', contentQty: 60, contentUnit: 'piece' });
  assert.equal(CU.resolve(item(d, 'i_wings')).per, 60);
  assert.deepEqual(CU.show(150, item(d, 'i_wings')), { value: 2.5, kind: 'bag' });
  CU.setUnit(d, { itemId: 'i_pommes', kind: 'box', contentQty: '2,5', contentUnit: 'kg' }, o());
  assert.equal(CU.resolve(item(d, 'i_pommes')).per, 2500);
  CU.setUnit(d, { itemId: 'i_hack', kind: 'g' }, o());
  assert.equal(CU.resolve(item(d, 'i_hack')).per, 0.001, '1 g = 0,001 kg');
  assert.deepEqual(CU.show(4.5, item(d, 'i_hack')), { value: 4500, kind: 'g' });
  CU.setUnit(d, { itemId: 'i_cola', kind: 'ml' }, o());
  assert.equal(CU.resolve(item(d, 'i_cola')).per, 0.001);
  CU.setUnit(d, { itemId: 'i_cola', kind: 'bottle', contentQty: 1500, contentUnit: 'ml' }, o());
  assert.equal(CU.resolve(item(d, 'i_cola')).per, 1.5);
  const r = CU.setUnit(d, { itemId: 'i_cheese', kind: 'piece', contentQty: 25, contentUnit: 'g' }, o());
  assert.deepEqual(r, { kind: 'piece', contentQty: 25, contentUnit: 'g' });
  assert.deepEqual([CU.resolve(item(d, 'i_cheese')).per, CU.resolve(item(d, 'i_cheese')).whole, CU.resolve(item(d, 'i_cheese')).loose], [25, true, true]);
  assert.equal(d.auditEvents.filter(e => e.type === 'COUNT_UNIT_SET').length, 6);
});

test('Fehler: Inhalt leer/0/negativ, falsche Einheit, unbekannte Einheit; zurück auf Standard; Bestand bleibt', () => {
  const d = sample(), before = JSON.stringify(d.inventoryItems.map(i => i.currentStock));
  for (const q of [null, '', 0, -5, 'abc']) assert.throws(() => CU.setUnit(d, { itemId: 'i_wings', kind: 'bag', contentQty: q }, o()), /BAD_CONTENT/);
  assert.throws(() => CU.setUnit(d, { itemId: 'i_wings', kind: 'bag', contentQty: 2.5 }, o()), /BAD_CONTENT/, 'halbe Stück im Beutel');
  assert.throws(() => CU.setUnit(d, { itemId: 'i_cheese', kind: 'piece' }, o()), /BAD_CONTENT/, 'Stück bei Gewicht braucht das Gewicht');
  assert.throws(() => CU.setUnit(d, { itemId: 'i_wings', kind: 'l' }, o()), /WRONG_UNIT/, 'Liter bei Stück-Artikel');
  assert.throws(() => CU.setUnit(d, { itemId: 'i_pommes', kind: 'ml' }, o()), /WRONG_UNIT/);
  assert.throws(() => CU.setUnit(d, { itemId: 'i_pommes', kind: 'box', contentQty: 5, contentUnit: 'l' }, o()), /WRONG_UNIT/);
  assert.throws(() => CU.setUnit(d, { itemId: 'i_pommes', kind: 'sack' }, o()), /BAD_KIND/);
  assert.throws(() => CU.setUnit(d, { itemId: 'i_odd', kind: 'kg' }, o()), /BAD_ITEM_UNIT/);
  assert.throws(() => CU.setUnit(d, { itemId: 'TEST_ITEM_VERIFY', kind: 'kg' }, o()), /NO_ITEM/);
  CU.setUnit(d, { itemId: 'i_pommes', kind: 'kg' }, o());
  assert.equal(CU.setUnit(d, { itemId: 'i_pommes', kind: null }, o()), null);
  assert.equal(item(d, 'i_pommes').countUnit, undefined);
  assert.equal(JSON.stringify(d.inventoryItems.map(i => i.currentStock)), before, 'Bestand unverändert');
  assert.equal(CU.resolve({ unit: 'g', countUnit: { kind: 'bag', contentQty: 0, contentUnit: 'g' } }), null, 'kaputte Daten → Standard');
});

test('Vorschlag aus der Rechnung; Lager-Karte zeigt die Zähleinheit', () => {
  const d = sample();
  assert.deepEqual(CU.info(d, item(d, 'i_wings')).suggest, { kind: 'bag', contentQty: 60, contentUnit: 'piece', packageUnit: 'Beutel' });
  assert.deepEqual(CU.info(d, item(d, 'i_pommes')).suggest, { kind: 'box', contentQty: 10, contentUnit: 'kg', packageUnit: 'Karton' });
  assert.deepEqual(CU.info(d, item(d, 'i_cola')).suggest, { kind: 'bottle', contentQty: 1.5, contentUnit: 'l', packageUnit: 'Flasche' });
  assert.equal(CU.info(d, item(d, 'i_cheese')).suggest, null);
  CU.setUnit(d, { itemId: 'i_wings', kind: 'bag', contentQty: 60 }, o());
  const card = SS.build(d).cards.find(c => c.id === 'i_wings');
  assert.deepEqual(card.countAs, { value: 2.5, kind: 'bag' });
  assert.deepEqual(card.stock, { value: 150, unit: 'piece' });
  assert.equal(card.cu.current.per, 60);
  assert.equal(SS.build(d).cards.find(c => c.id === 'i_pommes').countAs, null, 'ohne Wahl wie bisher');
});

test('Inventur: Zählen in Beuteln + lose ergibt die richtige Menge; Einheit mitten in der Inventur ändern', () => {
  const d = sample();
  CU.setUnit(d, { itemId: 'i_wings', kind: 'bag', contentQty: 60 }, o());
  ST.start(d, {}, o());
  const it = ST.view(d).items.find(x => x.id === 'i_wings');
  assert.equal(it.cu.current.per, 60);
  // UI rechnet: 2 Beutel + 15 lose = 2 × 60 + 15
  const q = 2 * it.cu.current.per + 15 * it.input.factor;
  ST.count(d, { itemId: 'i_wings', quantity: q }, o());
  // Pommes: 1,5 Karton à 10 kg (halber Karton erlaubt) + 0,3 kg lose
  CU.setUnit(d, { itemId: 'i_pommes', kind: 'box', contentQty: 10, contentUnit: 'kg' }, o());
  const p = ST.view(d).items.find(x => x.id === 'i_pommes');
  ST.count(d, { itemId: 'i_pommes', quantity: 1.5 * p.cu.current.per + 0.3 * p.input.factor }, o());
  // Einheit danach ändern: Entwurf bleibt (in der Lagereinheit gespeichert)
  CU.setUnit(d, { itemId: 'i_wings', kind: 'piece' }, o());
  const v = ST.view(d);
  assert.equal(v.items.find(x => x.id === 'i_wings').count.qty, 135);
  assert.equal(v.items.find(x => x.id === 'i_pommes').count.qty, 15300);
  ST.book(d, o());
  assert.deepEqual([item(d, 'i_wings').currentStock, item(d, 'i_pommes').currentStock], [135, 15300]);
});

test('Route: Manager darf die Einheit ändern, Kasse nicht, ohne Anmeldung 401', async t => {
  const root = path.resolve(__dirname, '..');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nara-count-unit-'));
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
  const login = async (name, role, pin) => {
    assert.equal((await call('POST', '/api/auth/staff', { name, role, pin }, owner)).status, 200);
    const emp = (await call('GET', '/api/auth/employees')).json.employees.find(e => e.name === name);
    return (await call('POST', '/api/auth/login', { employeeId: emp.id, pin })).cookie;
  };
  const mgr = await login('mgr', 'MANAGER', '482916'), cash = await login('kasse', 'CASHIER', '593017');
  const body = { itemId: 'i_wings', kind: 'bag', contentQty: 60 };
  assert.equal((await call('POST', '/api/inventory/count-unit', body)).status, 401);
  assert.equal((await call('POST', '/api/inventory/count-unit', body, cash)).status, 403);
  const r = await call('POST', '/api/inventory/count-unit', body, mgr);
  assert.equal(r.status, 200, JSON.stringify(r.json)); assert.deepEqual(r.json.countUnit, { kind: 'bag', contentQty: 60, contentUnit: 'piece' });
  assert.equal((await call('POST', '/api/inventory/count-unit', { itemId: 'i_wings', kind: 'bag', contentQty: 0 }, mgr)).json.code, 'BAD_CONTENT');
  const w = readData().inventoryItems.find(i => i.id === 'i_wings');
  assert.deepEqual([w.currentStock, w.countUnit.kind], [150, 'bag']);
  const s = await call('GET', '/api/inventory/stock-screen', null, owner);
  assert.deepEqual(s.json.cards.find(c => c.id === 'i_wings').countAs, { value: 2.5, kind: 'bag' });
});
