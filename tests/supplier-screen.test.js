'use strict';
// 🚚 Lieferanten-Seite (supplier-screen.js): Karten aus gespeicherten Lieferanten + Namen auf Rechnungen, Bearbeiten, Rechte.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { spawn } = require('node:child_process');
const { stopServer } = require('./helpers/stop-server.js');
const SC = require('../supplier-screen.js');
const A = require('../auth.js');

const inv = (id, supplierName, totalAmount, invoiceDate, extra = {}) => ({ id, supplierName, totalAmount, invoiceDate, invoiceNumber: 'R-' + id, status: 'APPROVED', createdAt: invoiceDate + 'T09:00:00.000Z', ...extra });
function sample() {
  return {
    suppliers: [
      { id: 'sup_m', name: 'MELEDI', customerNumber: '4711', active: true },
      { id: 'sup_l', name: 'Loco Chicken GmbH', active: true },
      { id: 'sup_old', name: 'Alte Firma', active: false },
      { id: 'sup_empty', name: 'Neuer Bäcker', active: true },
      { id: 'TEST_SUP', name: 'TEST', active: true },
    ],
    invoices: [
      inv('i1', 'MELKAA GmbH (ehem. Meledi)', 100, '2026-11-03'),
      inv('i2', 'Meledi Food', 50.5, '2026-12-01'),
      inv('i3', 'Meledi', 20, '2025-06-01'),
      inv('i4', 'TEDi Viersen', 6, '2026-10-10'),
      inv('i5', 'Haus der Gewürze', 30, '2026-09-09'),
      inv('i6', 'Haus der Gewürze GmbH', 12, '2026-12-05'),
      inv('i7', 'Alte Firma', 99, '2026-01-01'),
      inv('i8', 'Haus der Gewürze', 500, '2026-12-06', { status: 'DRAFT' }), // nicht freigegeben → zählt nicht
    ],
    inventoryItems: [{ id: 'it_s', name: 'Loco Buffalo Sauce', unit: 'piece', baseUnit: 'piece', currentStock: 4, stockCounted: true, supplierId: 'sup_l' }],
    supplierArticles: [], purchasePriceHistory: [], stockMovements: [], auditEvents: [], documents: [],
  };
}
let seq = 0;
const o = (role = 'OWNER') => ({ at: '2026-12-08T10:00:00.000Z', by: 'Chef', role, newId: p => p + '-' + (++seq) });
const code = fn => { try { fn(); } catch (e) { return e.code; } return null; };
const byName = (s, n) => s.cards.find(c => c.name === n);

test('Karten: gespeicherte + nur-Name-Lieferanten, Schreibweisen zusammen, nur freigegebene Rechnungen', () => {
  const s = SC.build(sample(), { year: '2026' });
  const m = s.cards.find(c => c.id === 'sup_m');
  assert.deepEqual([m.saved, m.count, m.total, m.totalYear, m.lastDate, m.customerNumber], [true, 3, 170.5, 150.5, '2026-12-01', '4711']);
  assert.equal(m.logo, 'supplier-logos/meledi.jpg');
  assert.equal(m.last[0].archiveKey, 'meledi');
  const h = s.cards.find(c => c.name === 'Haus der Gewürze');
  assert.deepEqual([h.saved, h.count, h.total, h.id.startsWith('name:')], [false, 2, 42, true]);
  const tedi = byName(s, 'TEDi'); assert.equal(tedi.logo, 'supplier-logos/tedi.png');
  const e = s.cards.find(c => c.id === 'sup_empty'); assert.deepEqual([e.count, e.total, e.lastDate], [0, 0, '']);
  assert.deepEqual(s.cards.find(c => c.id === 'sup_l').items.map(i => i.id), ['it_s']);
  // ausgeblendet: keine Karte, und seine Rechnungen tauchen auch nicht als «nur Name» auf; TEST nie
  assert.equal(s.cards.some(c => c.id === 'sup_old' || c.name === 'Alte Firma' || c.id === 'TEST_SUP'), false);
  assert.equal(s.totals.year, 150.5 + 6 + 42);
  assert.equal(s.cards[0].id, 'sup_m', 'sortiert nach Einkauf im Jahr');
});

test('Bearbeiten: Felder, Umbenennen merkt alten Namen, Rechnungen bleiben dran', () => {
  const d = sample();
  const r = SC.edit(d, { supplierId: 'sup_m', name: 'Meledi Großhandel', phone: '+49 2162 123-45', email: 'bestellung@meledi.de', contact: 'Herr M.', notes: 'Lieferung Di + Fr\nab 8 Uhr' }, o('MANAGER'));
  const m = d.suppliers.find(x => x.id === 'sup_m');
  assert.deepEqual([m.name, m.phone, m.email, m.contact, m.notes], ['Meledi Großhandel', '+49 2162 123-45', 'bestellung@meledi.de', 'Herr M.', 'Lieferung Di + Fr\nab 8 Uhr']);
  assert.deepEqual(r.created, false); assert.equal(d.auditEvents.at(-1).type, 'SUPPLIER_EDITED');
  assert.equal(SC.build(d, { year: '2026' }).cards.find(c => c.id === 'sup_m').count, 3, 'gleiche Marke → bleibt dran');
  // Umbenennen ohne Marke: alter Name in aliases
  SC.edit(d, { supplierId: 'sup_empty', name: 'Bäckerei Schmitz' }, o());
  assert.deepEqual(d.suppliers.find(x => x.id === 'sup_empty').aliases, ['Neuer Bäcker']);
  // leeres Feld löscht es
  SC.edit(d, { supplierId: 'sup_m', email: '' }, o());
  assert.equal('email' in m, false);
});

test('Nur-Name-Lieferant wird beim Speichern angelegt und übernimmt seine Rechnungen', () => {
  const d = sample();
  const r = SC.edit(d, { fromName: 'Haus der Gewürze', customerNumber: 'K-99' }, o('MANAGER'));
  assert.equal(r.created, true);
  const s = SC.build(d, { year: '2026' }), c = s.cards.find(x => x.id === r.supplierId);
  assert.deepEqual([c.saved, c.count, c.customerNumber], [true, 2, 'K-99']);
  assert.equal(s.cards.some(x => x.id === 'name:x-hausdergewürze' || (!x.saved && x.name === 'Haus der Gewürze')), false, 'keine doppelte Karte');
  assert.equal(d.auditEvents.at(-1).type, 'SUPPLIER_CREATED');
  // nochmal «nur Name» mit demselben Namen → kein zweiter Datensatz
  const r2 = SC.edit(d, { fromName: 'Haus der Gewürze GmbH', phone: '0123 4567' }, o());
  assert.deepEqual([r2.created, r2.supplierId], [false, r.supplierId]);
  // Marke: TEDi anlegen, umbenennen → bleibt bei der Marke
  const t = SC.edit(d, { fromName: 'TEDi', name: 'TEDi Filiale Viersen' }, o());
  const tc = SC.build(d, { year: '2026' }).cards.find(x => x.id === t.supplierId);
  assert.deepEqual([tc.count, tc.logo], [1, 'supplier-logos/tedi.png']);
});

test('Doppelter Name → gespeichert mit Warnung', () => {
  const d = sample();
  const r = SC.edit(d, { supplierId: 'sup_empty', name: 'Meledi' }, o());
  assert.deepEqual(r.warnings, ['DUPLICATE_NAME']);
});

test('Falsche Werte → Fehler, nichts geändert', () => {
  const d = sample(), before = JSON.stringify(d);
  assert.equal(code(() => SC.edit(d, { supplierId: 'sup_m', name: '  ' }, o())), 'BAD_NAME');
  assert.equal(code(() => SC.edit(d, { supplierId: 'sup_m', name: 'x'.repeat(81) }, o())), 'BAD_NAME');
  assert.equal(code(() => SC.edit(d, { supplierId: 'sup_m', phone: 'ruf an' }, o())), 'BAD_PHONE');
  assert.equal(code(() => SC.edit(d, { supplierId: 'sup_m', email: 'kein-at.de' }, o())), 'BAD_EMAIL');
  assert.equal(code(() => SC.edit(d, { supplierId: 'sup_m', notes: 'x'.repeat(501) }, o())), 'BAD_NOTES');
  assert.equal(code(() => SC.edit(d, { supplierId: 'sup_m' }, o())), 'NOTHING');
  assert.equal(code(() => SC.edit(d, { supplierId: 'nope', name: 'x' }, o())), 'NO_SUPPLIER');
  assert.equal(code(() => SC.edit(d, { supplierId: 'sup_old', name: 'x' }, o())), 'NO_SUPPLIER');
  assert.equal(code(() => SC.edit(d, { supplierId: 'TEST_SUP', name: 'x' }, o())), 'NO_SUPPLIER');
  assert.equal(code(() => SC.edit(d, { fromName: 'Alte Firma', phone: '123' }, o())), 'NO_SUPPLIER', 'ausgeblendet nicht neu anlegen');
  assert.equal(code(() => SC.edit(d, { name: 'x' }, o())), 'NO_SUPPLIER');
  assert.equal(JSON.stringify(d), before);
});

test('Ausblenden: nur Inhaber, nichts gelöscht', () => {
  const d = sample();
  let e = null; try { SC.edit(d, { supplierId: 'sup_l', active: false }, o('MANAGER')); } catch (x) { e = x; }
  assert.deepEqual([e.code, e.status], ['OWNER_ONLY', 403]);
  SC.edit(d, { supplierId: 'sup_l', active: false }, o());
  assert.equal(d.suppliers.find(x => x.id === 'sup_l').active, false);
  assert.equal(d.suppliers.length, 5);
  assert.equal(SC.build(d).cards.some(c => c.id === 'sup_l'), false);
});

test('Auslieferung: UI-Skript erlaubt, Server-Modul nicht', () => {
  assert.equal(A.staticAllowed('supplier-screen-ui.js'), true);
  assert.equal(A.staticAllowed('supplier-screen.js'), false);
});

test('Route: Manager bearbeitet, Kasse 403, ohne Anmeldung 401, Ausblenden nur Inhaber', async t => {
  const root = path.resolve(__dirname, '..');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nara-supplier-screen-'));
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
  const U = '/api/inventory/supplier-edit', S = '/api/inventory/suppliers-screen';
  assert.equal((await call('GET', S)).status, 401);
  assert.equal((await call('GET', S, null, cash)).status, 403);
  const list = await call('GET', S, null, mgr);
  assert.equal(list.status, 200); assert.ok(list.json.cards.some(c => c.id === 'sup_m'));
  assert.equal((await call('POST', U, { supplierId: 'sup_m', phone: '123' })).status, 401);
  assert.equal((await call('POST', U, { supplierId: 'sup_m', phone: '123' }, cash)).status, 403);
  let r = await call('POST', U, { supplierId: 'sup_m', phone: '02162 555', customerNumber: '4712' }, mgr);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  r = await call('POST', U, { fromName: 'Haus der Gewürze', email: 'info@hdg.de' }, mgr);
  assert.deepEqual([r.status, r.json.created], [200, true]);
  assert.deepEqual([(await call('POST', U, { supplierId: 'sup_l', active: false }, mgr)).json.code], ['OWNER_ONLY']);
  assert.equal((await call('POST', U, { supplierId: 'sup_m', email: 'falsch' }, mgr)).json.code, 'BAD_EMAIL');
  assert.equal((await call('POST', U, { supplierId: 'sup_l', active: false }, owner)).status, 200);
  const d = readData(), m = d.suppliers.find(x => x.id === 'sup_m');
  assert.deepEqual([m.phone, m.customerNumber], ['02162 555', '4712']);
  assert.equal(d.suppliers.find(x => x.id === 'sup_l').active, false);
  assert.equal(d.suppliers.find(x => x.name === 'Haus der Gewürze').email, 'info@hdg.de');
});
