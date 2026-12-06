'use strict';
// Artikel-Karten aus freigegebenen Rechnungen: Gruppierung, Ausschlüsse, Preise, Freigabe (ohne Bestand/Buchung), Route.
const test = require('node:test'), assert = require('node:assert/strict');
const { stopServer } = require('./helpers/stop-server.js');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { spawn } = require('node:child_process');
const IC = require('../item-cards.js');
const PU = require('../price-unit.js');

const line = o => ({ code: '', description: '', suggestedName: '', quantity: 1, packageUnit: '', packageContent: '', packageContentUnit: '', unitPrice: 1, lineTotal: 1, vatRate: 7, inventoryItemId: '', ...o });
const burger = (o = {}) => line({ code: '476592', description: 'Real American Crispy Chicken Burger 100G p/st. Halal, Tiefgefroren 2,5Kg', suggestedName: 'Crispy Chicken Burger', quantity: 4, packageUnit: 'Beutel', packageContent: 2500, packageContentUnit: 'g', unitPrice: 17.95, lineTotal: 71.8, ...o });
const inv = (id, supplierName, date, lineItems, o = {}) => ({ id, supplierName, supplierId: null, invoiceNumber: 'R-' + id, invoiceDate: date, status: 'APPROVED', currency: 'EUR', createdAt: date + 'T10:00:00.000Z', lineItems, ...o });

function sample() {
  return {
    suppliers: [{ id: 'sup_muhdeflz', name: 'MELEDI' }, { id: 'TEST_SUPPLIER_VERIFY', name: 'TEST Supplier' }],
    inventoryItems: [
      { id: 'inv_sauce', name: 'Joppie Sauce', unit: 'g', baseUnit: 'g', currentStock: 1000, active: true },
      { id: 'inv_beef', name: 'Burger Beef', unit: 'kg', baseUnit: 'kg', currentStock: 4.88, active: true },
      { id: 'TEST_ITEM_VERIFY', name: 'TEST Sauce', unit: 'g', currentStock: 0, active: true },
    ],
    supplierArticles: [{ id: 'article_joppie', supplierId: 'sup_muhdeflz', articleNumber: '404989', inventoryItemId: 'inv_sauce', name: 'Elite Joppie-Soße 2,5Kg' }],
    purchasePriceHistory: [], stockMovements: [{ id: 'm1', type: 'COUNT', inventoryItemId: 'inv_sauce', quantity: 1000 }], auditEvents: [],
    invoices: [
      inv('a', 'MELKAA GmbH', '2026-11-02', [burger({ packageContent: 2.5, packageContentUnit: 'kg' }), line({ code: 'PfandFlaschen03', description: 'DPG Pfand', unitPrice: 0.25, lineTotal: 6 }),
        line({ code: '423833', description: 'Roots Premium Pommes 9/9, vorgesalzen 4x2,5Kg', suggestedName: 'Premium Pommes', packageUnit: 'Karton', packageContent: 10, packageContentUnit: 'kg', unitPrice: 15.95, quantity: 3, lineTotal: 47.85 })]),
      inv('b', 'MELEDI', '2026-11-26', [burger({ packageContent: '', packageContentUnit: '', unitPrice: 17.77 }),
        line({ code: '423833', description: 'Roots Premium Pommes 9/9, vorgesalzen 4x2,5Kg', packageUnit: 'Karton', packageContent: 10000, packageContentUnit: 'g', unitPrice: 13.99, quantity: 6, lineTotal: 83.94 }),
        line({ code: '404989', description: 'Elite Joppie-Soße 2,5Kg', suggestedName: 'Joppie Soße', packageUnit: 'Eimer', packageContent: 2500, packageContentUnit: 'g', unitPrice: 10.95, lineTotal: 10.95 })], { supplierId: 'sup_muhdeflz' }),
      inv('c', 'Meledi', '2026-11-30', [burger()]),
      inv('d', 'ALDI SÜD', '2026-11-06', [line({ description: '415545 Naturjoghurt 1kg', unitPrice: 1.79, lineTotal: 1.79 }), line({ description: 'K Card XTRA Rabatt', unitPrice: -0.4, lineTotal: -0.4 }),
        line({ description: '653890 Spülmittel Ultra', unitPrice: 1.25, lineTotal: 1.25 })]),
      inv('e', 'ALDI Süd Viersen', '2026-11-23', [line({ code: '415545', description: 'Naturjoghurt', packageUnit: '', packageContent: 1, packageContentUnit: 'kg', unitPrice: 1.59, lineTotal: 1.59 })]),
      inv('f', 'Erciyes Markt', '2026-11-07', [line({ description: 'Fleisch Theke', unitPrice: 87.4, lineTotal: 87.4 })]),
      inv('g', 'KARAN Handels GmbH', '2026-11-25', [line({ code: '001518', description: 'Rind und Kalb Hackfleisch', packageUnit: 'KG', quantity: 20, unitPrice: 8.29, lineTotal: 165.8 })]),
      inv('h', 'Jacob Brot Großbäckerei GmbH & Co.KG', '2026-11-22', [line({ code: '58', description: 'Brioche', packageUnit: 'Stck.', quantity: 120, unitPrice: 0.7, lineTotal: 84 })], { supplierId: 'sup_jacob_brot' }),
      inv('x', 'MELEDI', '2026-11-28', [burger({ unitPrice: 99 })], { status: 'DRAFT' }),
      inv('y', 'MELEDI', '2026-11-28', [burger({ unitPrice: 99 })], { status: 'CANCELLED' }),
      inv('TEST_INVOICE_VERIFY', 'TEST', '2026-09-23', [line({ code: 'TEST-001', inventoryItemId: 'TEST_ITEM_VERIFY' })]),
    ],
  };
}
const card = (r, name) => r.cards.find(c => c.name.includes(name));

test('Familie: MELEDI = Meledi = MELKAA, Rest nach erstem echten Wort', () => {
  assert.equal(IC.familyOf('MELKAA GmbH (ehem. Meledi Kaarst GmbH)'), 'meledi');
  assert.equal(IC.familyOf('Meledi'), 'meledi');
  assert.equal(IC.familyOf('ALDI Süd Viersen'), IC.familyOf('ALDI SÜD'));
  assert.equal(IC.familyOf('Jacob Brot Großbäckerei GmbH & Co.KG'), 'jacob');
  assert.equal(IC.familyOf('dm-drogerie markt'), 'dm');
});

test('Vorschläge: gruppiert, Ausschlüsse, Preise, Gebinde, Gruppen', () => {
  const d = sample(), before = JSON.stringify(d);
  const r = IC.proposals(d);
  assert.equal(JSON.stringify(d), before, 'proposals schreibt nichts');

  const b = card(r, 'Crispy Chicken Burger');
  assert.equal(b.timesBought, 3); assert.equal(b.group, 'REGULAR'); assert.equal(b.supplierName, 'MELEDI');
  assert.deepEqual([b.baseUnit, b.packSize], ['g', 2500]);               // 2,5 kg und 2500 g = gleich; fehlender Inhalt vom Rest
  assert.equal(b.firstPrice, 17.95); assert.equal(b.lastPrice, 17.95); assert.equal(b.changePct, 0);
  assert.equal(b.lastDate, '2026-11-30'); assert.equal(b.emoji, '🍗');
  assert.ok(!r.cards.some(c => c.lastPrice === 99), 'DRAFT/CANCELLED zählen nicht');

  const p = card(r, 'Pommes');
  assert.equal(p.changePct, -12.29); assert.equal(p.emoji, '🍟'); assert.equal(p.packSize, 10000);

  assert.ok(!r.cards.some(c => /pfand|rabatt/i.test(c.name)), 'Pfand/Rabatt raus');
  assert.equal(r.stats.skippedLines, 2);
  assert.ok(!r.cards.some(c => /TEST/.test(c.name)), 'Testrechnung raus');

  const j = card(r, 'Naturjoghurt');
  assert.equal(j.timesBought, 2, 'Nummer vorne in der Beschreibung = Artikelnummer');
  assert.equal(j.code, '415545');
  const s = card(r, 'Spülmittel');
  assert.equal(s.group, 'ONCE'); assert.equal(s.suggestion.action, 'NEW', 'Supermarkt wird nicht automatisch aussortiert');

  const e = card(r, 'Fleisch Theke');
  assert.equal(e.group, 'MISC'); assert.equal(e.suggestion.action, 'IGNORE');

  const k = card(r, 'Hackfleisch');
  assert.deepEqual([k.baseUnit, k.packSize, k.loose], ['g', 1000, true]);
  const br = card(r, 'Brioche');
  assert.deepEqual([br.baseUnit, br.packSize], ['piece', 1]);

  const jo = card(r, 'Joppie');
  assert.deepEqual([jo.suggestion.action, jo.suggestion.itemId], ['LINK', 'inv_sauce'], 'vorhandener Artikel über Lieferantenartikel');
  assert.equal(jo.emoji, '🥫');
});

test('Freigabe: NEW + LINK + IGNORE, kein Bestand, keine Bewegung, doppelt = nichts', () => {
  const d = sample(), r = IC.proposals(d);
  const b = card(r, 'Crispy Chicken Burger'), jo = card(r, 'Joppie'), e = card(r, 'Fleisch Theke'), k = card(r, 'Hackfleisch');
  const invBefore = JSON.stringify(d.invoices);
  const out = IC.approve(d, [{ key: b.key, action: 'NEW' }, { key: jo.key, action: 'LINK', itemId: 'inv_sauce' }, { key: e.key, action: 'IGNORE' }, { key: 'nope', action: 'NEW' }], { now: new Date('2026-12-06T20:00:00Z') });
  assert.deepEqual([out.newItems, out.linked, out.ignored], [1, 1, 1]);
  assert.deepEqual(out.errors, [{ key: 'nope', error: 'NO_CARD' }]);
  assert.equal(JSON.stringify(d.invoices), invBefore, 'Rechnungen unverändert');
  assert.equal(d.stockMovements.length, 1);
  assert.equal(d.inventoryItems.find(i => i.id === 'inv_sauce').currentStock, 1000);

  const item = d.inventoryItems.find(i => i.cardKey === b.key);
  assert.deepEqual([item.baseUnit, item.packageSize, item.packageUnit, item.currentStock, item.stockCounted, item.emoji], ['g', 2500, 'Beutel', 0, false, '🍗']);
  const sup = d.suppliers.find(s => s.id === 'sup_muhdeflz');
  assert.ok(sup.aliases.includes('MELKAA GmbH') && sup.aliases.includes('Meledi'), 'Schreibweisen als aliases');
  assert.equal(d.suppliers.length, 2, 'kein neuer MELEDI-Lieferant');
  const art = d.supplierArticles.find(a => a.articleNumber === '476592');
  assert.deepEqual([art.supplierId, art.inventoryItemId, art.inventoryQuantityPerPackage, art.inventoryBaseUnit, art.lastPurchasePrice], ['sup_muhdeflz', item.id, 2500, 'g', 17.95]);
  assert.equal(d.supplierArticles.filter(a => a.articleNumber === '404989').length, 1, 'vorhandener Lieferantenartikel wiederverwendet');

  const prices = d.purchasePriceHistory.filter(x => x.inventoryItemId === item.id);
  assert.equal(prices.length, 3);
  assert.equal(prices[0].unitPrice, 0.00718); assert.equal(prices[0].baseUnit, 'g');
  assert.equal(PU.itemUnitPrice(d, prices[0]).price, 0.00718, 'price-unit liest den Preis pro g');

  const again = IC.approve(d, [{ key: b.key, action: 'NEW' }, { key: e.key, action: 'IGNORE' }]);
  assert.equal(again.already, 2); assert.equal(again.newItems, 0);
  assert.equal(d.inventoryItems.filter(i => i.cardKey === b.key).length, 1);
  assert.equal(d.purchasePriceHistory.filter(x => x.inventoryItemId === item.id).length, 3);

  const r2 = IC.proposals(d);
  assert.equal(card(r2, 'Crispy Chicken Burger').decision.action, 'NEW');
  assert.equal(r2.stats.decided, 3);

  // kg-Artikel verknüpfen: Inhalt in kg, nicht in g
  const lk = IC.approve(d, [{ key: k.key, action: 'LINK', itemId: 'inv_beef' }]);
  assert.equal(lk.linked, 1);
  const ka = d.supplierArticles.find(a => a.articleNumber === '001518');
  assert.deepEqual([ka.inventoryQuantityPerPackage, ka.inventoryBaseUnit], [1, 'kg']);
  assert.equal(PU.itemUnitPrice(d, d.purchasePriceHistory.find(x => x.inventoryItemId === 'inv_beef')).price, 8.29);
  assert.ok(d.auditEvents.some(x => x.type === 'ITEM_CARDS_APPROVED'));
});

test('Freigabe: Fehler ohne Änderung (Einheit passt nicht, Inhalt fehlt, Testartikel)', () => {
  const d = sample(), r = IC.proposals(d);
  const b = card(r, 'Crispy Chicken Burger'), e = card(r, 'Fleisch Theke'), br = card(r, 'Brioche');
  const out = IC.approve(d, [
    { key: b.key, action: 'LINK', itemId: 'TEST_ITEM_VERIFY' },
    { key: br.key, action: 'LINK', itemId: 'inv_sauce' },
    { key: e.key, action: 'NEW' },
  ]);
  assert.deepEqual(out.errors.map(x => x.error), ['NO_ITEM', 'UNIT_MISMATCH', 'PACK_UNKNOWN']);
  assert.equal(d.itemCardDecisions.length, 0);
  // mit Inhalt vom Inhaber geht es
  const ok = IC.approve(d, [{ key: e.key, action: 'NEW', name: 'Fleisch Theke', packSize: 1000, baseUnit: 'g', packageUnit: 'kg' }]);
  assert.equal(ok.newItems, 1);
});

test('Route: GET liest nur, POST nur Inhaber, doppelt = nichts', async t => {
  const root = path.resolve(__dirname, '..');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nara-itemcards-'));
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
  const bs = await call('POST', '/api/auth/bootstrap', { name: 'Chef', pin: '739402' });
  assert.equal(bs.status, 200, JSON.stringify(bs.json)); const owner = bs.cookie;

  assert.equal((await call('GET', '/api/inventory/card-proposals')).status, 401);
  const before = fs.readFileSync(path.join(tmp, 'data', 'nara-admin.json'), 'utf8');
  const g = await call('GET', '/api/inventory/card-proposals', null, owner);
  assert.equal(g.status, 200);
  assert.ok(g.json.cards.length > 5); assert.ok(g.json.items.every(i => !/TEST/.test(i.id)));
  const itemsBefore = JSON.parse(before).inventoryItems.length;
  assert.equal(readData().inventoryItems.length, itemsBefore, 'GET legt nichts an');

  assert.equal((await call('POST', '/api/auth/staff', { name: 'mgr', role: 'MANAGER', pin: '482916' }, owner)).status, 200);
  const emp = (await call('GET', '/api/auth/employees')).json.employees.find(e => e.name === 'mgr');
  const mgr = (await call('POST', '/api/auth/login', { employeeId: emp.id, pin: '482916' })).cookie;
  const b = g.json.cards.find(c => c.name.includes('Crispy Chicken Burger'));
  assert.equal((await call('POST', '/api/inventory/card-proposals/approve', { picks: [{ key: b.key, action: 'NEW' }] }, mgr)).status, 403);
  assert.equal((await call('POST', '/api/inventory/card-proposals/approve', { picks: [] }, owner)).status, 422);

  const ap = await call('POST', '/api/inventory/card-proposals/approve', { picks: [{ key: b.key, action: 'NEW' }] }, owner);
  assert.equal(ap.status, 200, JSON.stringify(ap.json)); assert.equal(ap.json.newItems, 1);
  const ap2 = await call('POST', '/api/inventory/card-proposals/approve', { picks: [{ key: b.key, action: 'NEW' }] }, owner);
  assert.equal(ap2.json.already, 1);
  const d = readData();
  assert.equal(d.inventoryItems.filter(i => i.cardKey === b.key).length, 1);
  assert.equal(d.stockMovements.length, 1);
  assert.equal((d.journalEntries || []).length, 0);
});
