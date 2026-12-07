'use strict';
// ✏️ Lager-Karte bearbeiten (item-edit.js): Felder, Einheiten, Grenzen, Rechte.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { spawn } = require('node:child_process');
const { stopServer } = require('./helpers/stop-server.js');
const IE = require('../item-edit.js');
const SS = require('../stock-screen.js');

function sample() {
  return {
    suppliers: [{ id: 'sup_m', name: 'MELEDI' }, { id: 'sup_l', name: 'Loco Chicken' }],
    inventoryItems: [
      { id: 'i_pommes', name: 'Pommes', unit: 'g', baseUnit: 'g', currentStock: 25000, minimumStock: 5000, stockCounted: true },
      { id: 'i_sauce', name: 'Loco Buffalo Sauce', unit: 'piece', baseUnit: 'piece', currentStock: 4, stockCounted: true },
      { id: 'i_hack', name: 'Hackfleisch', unit: 'kg', baseUnit: 'kg', currentStock: 4.5, stockCounted: true },
      { id: 'i_odd', name: 'Petersilie', unit: 'Bund', currentStock: 3 },
      { id: 'TEST_ITEM_VERIFY', name: 'TEST', unit: 'g', currentStock: 1 },
    ],
    supplierArticles: [], purchasePriceHistory: [], stockMovements: [], auditEvents: [], invoices: [],
  };
}
let seq = 0;
const o = (role = 'OWNER') => ({ at: '2026-12-07T18:00:00.000Z', by: 'Chef', role, newId: p => p + '-' + (++seq) });
const item = (d, id) => d.inventoryItems.find(i => i.id === id);
const code = fn => { try { fn(); } catch (e) { return e.code; } return null; };

test('Name, Emoji, Mindestbestand (in kg), Lieferant werden gespeichert, mit Audit', () => {
  const d = sample();
  const r = IE.edit(d, { itemId: 'i_pommes', name: '  Pommes  Frites ', emoji: '🍟', minimum: '7,5', supplierId: 'sup_m' }, o('MANAGER'));
  const it = item(d, 'i_pommes');
  assert.deepEqual([it.name, it.emoji, it.minimumStock, it.supplierId], ['Pommes Frites', '🍟', 7500, 'sup_m']);
  assert.deepEqual(r.changed.sort(), ['emoji', 'minimumStock', 'name', 'supplierId']);
  assert.equal(d.auditEvents.at(-1).type, 'INVENTORY_ITEM_EDITED');
  assert.equal(d.stockMovements.length, 0, 'Bestand unverändert');
  // leeres Emoji / leerer Lieferant → zurück auf automatisch
  IE.edit(d, { itemId: 'i_pommes', emoji: '', supplierId: '' }, o());
  assert.equal('emoji' in it, false); assert.equal('supplierId' in it, false);
});

test('Bestand: als COUNT-Bewegung, nichts wenn gleich, kg-Anzeige → g gespeichert', () => {
  const d = sample();
  IE.edit(d, { itemId: 'i_pommes', stock: 25 }, o());
  assert.equal(d.stockMovements.length, 0, '25 kg = 25000 g → keine Änderung');
  IE.edit(d, { itemId: 'i_pommes', stock: '18,5' }, o());
  assert.equal(item(d, 'i_pommes').currentStock, 18500);
  const m = d.stockMovements[0];
  assert.deepEqual([m.type, m.quantity, m.via], ['COUNT', -6500, 'ITEM_EDIT']);
  IE.edit(d, { itemId: 'i_hack', stock: 6 }, o());
  assert.equal(item(d, 'i_hack').currentStock, 6, 'kg-Artikel bleibt in kg');
  IE.edit(d, { itemId: 'i_odd', stock: 5 }, o());
  assert.equal(item(d, 'i_odd').currentStock, 5, 'unbekannte Einheit: wie gespeichert');
  assert.equal(item(d, 'i_odd').stockCounted, true);
});

test('Preis: neuer MANUAL-Eintrag, alte bleiben, Karte zeigt ihn; neuere Rechnung gewinnt', () => {
  const d = sample();
  d.purchasePriceHistory.push({ id: 'old', inventoryItemId: 'i_pommes', unitPrice: 0.002, createdAt: '2026-11-01T10:00:00.000Z' });
  IE.edit(d, { itemId: 'i_pommes', price: '3,20' }, o()); // 3,20 €/kg
  assert.equal(d.purchasePriceHistory.length, 2);
  const p = d.purchasePriceHistory.at(-1);
  assert.deepEqual([p.unitPrice, p.source], [0.0032, 'MANUAL']);
  let card = SS.build(d).cards.find(c => c.id === 'i_pommes');
  assert.deepEqual(card.price, { value: 3.2, unit: 'kg' });
  assert.equal(card.edit.price, 3.2); assert.equal(card.edit.unit, 'kg'); assert.equal(card.edit.stock, 25);
  d.purchasePriceHistory.push({ id: 'newer', inventoryItemId: 'i_pommes', unitPrice: 0.004, createdAt: '2026-12-08T10:00:00.000Z' });
  card = SS.build(d).cards.find(c => c.id === 'i_pommes');
  assert.deepEqual(card.price, { value: 4, unit: 'kg' });
  IE.edit(d, { itemId: 'i_sauce', price: 6.5 }, o());
  assert.deepEqual(SS.build(d).cards.find(c => c.id === 'i_sauce').price, { value: 6.5, unit: 'piece' });
});

test('Lieferant auf der Karte gewinnt; Liste aller Lieferanten im Bildschirm', () => {
  const d = sample();
  IE.edit(d, { itemId: 'i_sauce', supplierId: 'sup_l' }, o('MANAGER'));
  const s = SS.build(d);
  assert.equal(s.cards.find(c => c.id === 'i_sauce').supplierName, 'Loco Chicken');
  assert.deepEqual(s.allSuppliers.map(x => x.id), ['sup_l', 'sup_m']);
});

test('Ausblenden: active false, nichts gelöscht, Karte weg', () => {
  const d = sample();
  IE.edit(d, { itemId: 'i_odd', active: false }, o());
  assert.equal(item(d, 'i_odd').active, false);
  assert.equal(d.inventoryItems.length, 5);
  assert.equal(SS.build(d).cards.some(c => c.id === 'i_odd'), false);
  assert.equal(code(() => IE.edit(d, { itemId: 'i_odd', name: 'x' }, o())), 'NO_ITEM');
});

test('Falsche Werte → Fehler, nichts halb gespeichert', () => {
  const d = sample(), before = JSON.stringify(d);
  assert.equal(code(() => IE.edit(d, { itemId: 'i_pommes', name: '   ' }, o())), 'BAD_NAME');
  assert.equal(code(() => IE.edit(d, { itemId: 'i_pommes', name: 'x'.repeat(81) }, o())), 'BAD_NAME');
  assert.equal(code(() => IE.edit(d, { itemId: 'i_pommes', name: 'Neu', stock: -1 }, o())), 'BAD_STOCK');
  assert.equal(code(() => IE.edit(d, { itemId: 'i_pommes', stock: 'abc' }, o())), 'BAD_STOCK');
  assert.equal(code(() => IE.edit(d, { itemId: 'i_pommes', price: 0 }, o())), 'BAD_PRICE');
  assert.equal(code(() => IE.edit(d, { itemId: 'i_pommes', price: -2 }, o())), 'BAD_PRICE');
  assert.equal(code(() => IE.edit(d, { itemId: 'i_pommes', minimum: -1 }, o())), 'BAD_MINIMUM');
  assert.equal(code(() => IE.edit(d, { itemId: 'i_pommes', supplierId: 'sup_x' }, o())), 'NO_SUPPLIER');
  assert.equal(code(() => IE.edit(d, { itemId: 'nope', name: 'x' }, o())), 'NO_ITEM');
  assert.equal(code(() => IE.edit(d, { itemId: 'TEST_ITEM_VERIFY', name: 'x' }, o())), 'NO_ITEM');
  assert.equal(code(() => IE.edit(d, { itemId: 'i_pommes' }, o())), 'NOTHING');
  assert.equal(JSON.stringify(d), before, 'Daten unverändert');
});

test('Doppelter Name: gespeichert, aber Warnung', () => {
  const d = sample();
  const r = IE.edit(d, { itemId: 'i_hack', name: 'pommes' }, o());
  assert.deepEqual(r.warnings, ['DUPLICATE_NAME']); assert.equal(item(d, 'i_hack').name, 'pommes');
});

test('Rechte im Modul: Manager darf Bestand/Preis/Ausblenden nicht', () => {
  const d = sample();
  for (const p of [{ stock: 1 }, { price: 1 }, { active: false }, { name: 'X', stock: 1 }]) {
    let e = null; try { IE.edit(d, { itemId: 'i_pommes', ...p }, o('MANAGER')); } catch (x) { e = x; }
    assert.deepEqual([e && e.code, e && e.status], ['OWNER_ONLY', 403], JSON.stringify(p));
  }
  assert.equal(item(d, 'i_pommes').name, 'Pommes');
});

test('Route: Inhaber alles, Manager nur Name/Emoji/Min/Lieferant, Kasse 403, ohne Anmeldung 401', async t => {
  const root = path.resolve(__dirname, '..');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nara-item-edit-'));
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
  const U = '/api/inventory/item-edit';
  assert.equal((await call('POST', U, { itemId: 'i_sauce', name: 'X' })).status, 401);
  assert.equal((await call('POST', U, { itemId: 'i_sauce', name: 'X' }, cash)).status, 403);
  let r = await call('POST', U, { itemId: 'i_sauce', name: 'Loco Buffalo Sauce 1 kg', minimum: 2, supplierId: 'sup_l' }, mgr);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  r = await call('POST', U, { itemId: 'i_sauce', stock: 9 }, mgr);
  assert.deepEqual([r.status, r.json.code], [403, 'OWNER_ONLY']);
  r = await call('POST', U, { itemId: 'i_sauce', stock: 6, price: '7,90' }, owner);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal((await call('POST', U, { itemId: 'i_sauce', price: -1 }, owner)).json.code, 'BAD_PRICE');
  const it = readData().inventoryItems.find(i => i.id === 'i_sauce');
  assert.deepEqual([it.name, it.minimumStock, it.supplierId, it.currentStock], ['Loco Buffalo Sauce 1 kg', 2, 'sup_l', 6]);
  const s = (await call('GET', '/api/inventory/stock-screen', null, owner)).json.cards.find(c => c.id === 'i_sauce');
  assert.deepEqual([s.supplierName, s.price.value, s.moves[0].type], ['Loco Chicken', 7.9, 'COUNT']);
});
