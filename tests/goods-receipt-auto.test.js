'use strict';
// 📦 Wareneingang automatisch (Teil-Buchung): Zeilen mit Karte → Lager, Rest offen; nie doppelt; Startdatum; Lieferschein ↔ Sammelrechnung.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { spawn } = require('node:child_process');
const { stopServer } = require('./helpers/stop-server.js');
const DR = require('../doc-router.js'), GA = require('../goods-receipt-auto.js'), IC = require('../item-cards.js'), PU = require('../price-unit.js');

// ───────── reine Logik ─────────
const L = o => ({ code: '', description: '', suggestedName: '', quantity: 1, packageUnit: '', packageContent: '', packageContentUnit: '', unitPrice: 1, lineTotal: 1, vatRate: 7, inventoryItemId: '', ...o });
const art = (supplierId, code, itemId, per, unit) => ({ id: 'art_' + code, supplierId, articleNumber: code, inventoryItemId: itemId, inventoryQuantityPerPackage: per, inventoryBaseUnit: unit });
const invoice = (id, supplierName, date, lineItems, o = {}) => ({ id, supplierName, supplierId: null, invoiceNumber: 'R-' + id, invoiceDate: date, status: 'APPROVED', currency: 'EUR', createdAt: date + 'T10:00:00.000Z', lineItems, ...o });
const MELKAA = 'MELKAA GmbH (ehem. Meledi Kaarst GmbH)';
function data(o = {}) {
  return {
    settings: { goodsReceipt: { enabled: true, startAt: '2026-12-01' } },
    suppliers: [{ id: 'sup_m', name: 'MELEDI' }, { id: 'sup_h', name: 'Handelshof' }, { id: 'sup_j', name: 'Jacob Brot' }],
    inventoryItems: [
      { id: 'i_burger', name: 'Crispy Burger', unit: 'g', baseUnit: 'g', currentStock: 0, active: true },
      { id: 'i_wings', name: 'Wings', unit: 'kg', baseUnit: 'kg', currentStock: 1, active: true },
      { id: 'i_cheese', name: 'Cheese Slice', unit: 'piece', baseUnit: 'piece', currentStock: 0, active: true },
      { id: 'i_bun', name: 'Brioche', unit: 'piece', baseUnit: 'piece', currentStock: 10, active: true },
      { id: 'i_pommes', name: 'Pommes', unit: 'g', baseUnit: 'g', currentStock: 0, active: true },
      { id: 'TEST_ITEM_VERIFY', name: 'TEST', unit: 'g', currentStock: 0, active: true },
    ],
    supplierArticles: [art('sup_m', '476592', 'i_burger', 2500, 'g'), art('sup_m', 'W1', 'i_wings', 2.5, 'kg'), art('sup_m', 'C88', 'i_cheese', 88, 'piece'),
      art('sup_j', '58', 'i_bun', 1, 'piece'), art('sup_h', '123456', 'i_pommes', 10000, 'g'), art('sup_h', '777', 'i_bun', 1, 'piece')],
    stockMovements: [], purchasePriceHistory: [], auditEvents: [], itemCardDecisions: [], invoices: [], ...o,
  };
}
let seq = 0;
const opts = (at = '2026-12-07T10:00:00.000Z') => ({ newId: p => p + '-' + (++seq), at });
const stock = (d, id) => d.inventoryItems.find(i => i.id === id).currentStock;
const burger = (o = {}) => L({ code: '476592', description: 'Crispy Chicken Burger 2,5Kg', quantity: 4, packageUnit: 'Beutel', packageContent: 2500, packageContentUnit: 'g', unitPrice: 17.95, lineTotal: 71.8, ...o });

test('Teil-Buchung: MELKAA ohne supplierId, Pfand raus, Zeile ohne Karte bleibt offen, Rechnung bleibt APPROVED', () => {
  const inv = invoice('r1', MELKAA, '2026-12-02', [
    burger(),
    L({ code: 'PfandFlaschen03', description: 'DPG Pfand', quantity: 24, unitPrice: 0.25, lineTotal: 6 }),
    L({ code: '999', description: 'Neue Sauce 1kg', quantity: 1, packageContent: 1, packageContentUnit: 'kg' }),
    L({ code: 'W1', description: 'Wings Karton', quantity: 2, packageUnit: 'Karton', unitPrice: 20, lineTotal: 40 }),
  ]);
  const d = data({ invoices: [inv] });
  const r = GA.receive(d, inv, opts());
  assert.deepEqual([r.booked, r.skipped, r.open, r.items], [2, 1, 1, 2]);
  assert.deepEqual(r.sample, [{ index: 2, text: 'Neue Sauce 1kg', why: 'NO_CARD' }]);
  assert.equal(stock(d, 'i_burger'), 4 * 2500, '4 Beutel × 2,5 kg = 10 kg (in g)');
  assert.equal(stock(d, 'i_wings'), 1 + 2 * 2.5, 'ohne Inhalt auf der Rechnung → Lieferantenartikel');
  assert.equal(inv.status, 'APPROVED'); assert.equal(inv.postedAt, undefined);
  assert.deepEqual(d.stockMovements.map(m => [m.inventoryItemId, m.quantity, m.lineIndex, m.supplierId, m.referenceId]), [['i_burger', 10000, 0, 'sup_m', 'r1'], ['i_wings', 5, 3, 'sup_m', 'r1']]);
  assert.deepEqual(inv.goodsReceipt, { at: '2026-12-07T10:00:00.000Z', booked: 2, dup: 0, open: 1, skipped: 1 });
  // Einkaufspreis → Preisverlauf pro g; price-unit rechnet in die Einheit des Artikels
  const pw = d.purchasePriceHistory.find(x => x.inventoryItemId === 'i_wings');
  assert.deepEqual([pw.unitPrice, pw.baseUnit, pw.source, pw.createdAt], [0.008, 'g', 'INVOICE', '2026-12-02T12:00:00.000Z']);
  assert.equal(PU.itemUnitPrice(d, pw).price, 8, '20 € / 2,5 kg = 8 €/kg');
  assert.equal(d.purchasePriceHistory.find(x => x.inventoryItemId === 'i_burger').unitPrice, 0.00718);
  assert.ok(d.auditEvents.some(e => e.type === 'GOODS_RECEIPT_AUTO'));
  // zweimal → nichts doppelt
  const again = GA.receive(d, inv, opts());
  assert.deepEqual([again.booked, again.already], [0, 2]);
  assert.equal(stock(d, 'i_burger'), 10000); assert.equal(d.stockMovements.length, 2); assert.equal(d.purchasePriceHistory.length, 2);
});

test('Startdatum und Schalter: ältere Rechnung nie, AUS = nichts, Testdaten unberührt', () => {
  const old = invoice('r0', 'MELEDI', '2026-11-28', [burger()]);
  const d = data({ invoices: [old] });
  assert.equal(GA.receive(d, old, opts()).reason, 'BEFORE_START');
  assert.equal(GA.receiveOpen(d, opts()).booked, 0);
  const now = invoice('r2', 'MELEDI', '2026-12-03', [burger()]);
  const off = data({ invoices: [now], settings: {} });
  assert.equal(GA.receive(off, now, opts()).reason, 'OFF');
  assert.equal(stock(off, 'i_burger'), 0); assert.equal(stock(d, 'i_burger'), 0);
  const t = invoice('TEST_INVOICE_VERIFY', 'MELEDI', '2026-12-03', [burger(), L({ code: 'X', inventoryItemId: 'TEST_ITEM_VERIFY', quantity: 1, packageContent: 1, packageContentUnit: 'kg' })]);
  const d2 = data({ invoices: [t] });
  assert.equal(GA.receive(d2, t, opts()).reason, 'NOT_PURCHASE');
  assert.equal(GA.receiveOpen(d2, opts()).booked, 0); assert.equal(d2.stockMovements.length, 0);
  // Entwurf / Ausgabe → nicht
  assert.equal(GA.receive(d, invoice('dr', 'MELEDI', '2026-12-03', [burger()], { status: 'DRAFT' }), opts()).reason, 'NOT_APPROVED');
  assert.equal(GA.receive(d, invoice('ex', 'Stadtwerke', '2026-12-03', [burger()], { category: 'UTILITIES' }), opts()).reason, 'NOT_PURCHASE');
  // alter Schalter autoGoodsReceipt zählt weiter
  assert.equal(GA.settingsOf({ settings: { autoGoodsReceipt: true } }).enabled, true);
});

test('Einheiten: kg-Artikel, Stück-Artikel (Gebinde der Rechnung passt nicht → Lieferantenartikel), lose Ware, Menge fehlt/negativ', () => {
  const inv = invoice('r3', 'Meledi', '2026-12-04', [
    L({ code: 'W1', description: 'Wings 10kg', quantity: 1, packageContent: 10, packageContentUnit: 'kg', unitPrice: 60 }),   // Rechnung: 10 kg (anders als Artikel 2,5) → 10
    L({ code: 'C88', description: 'Cheddar 1kg', quantity: 3, packageContent: 1, packageContentUnit: 'kg', unitPrice: 9 }),   // Artikel in Stück → 3 × 88
    L({ code: 'W1', description: 'Wings lose', quantity: 2.5, packageUnit: 'KG', unitPrice: 6 }),                             // lose kg → 2,5 kg
    L({ code: '476592', description: 'Burger', quantity: '', packageContent: 2500, packageContentUnit: 'g' }),               // Menge fehlt
    L({ code: '476592', description: 'Burger Retoure', quantity: -1, packageContent: 2500, packageContentUnit: 'g', lineTotal: -17.95 }),
  ]);
  const d = data({ invoices: [inv] });
  const r = GA.receive(d, inv, opts());
  assert.deepEqual([r.booked, r.noQty, r.skipped, r.open], [3, 1, 1, 0]);
  assert.equal(stock(d, 'i_wings'), 1 + 10 + 2.5);
  assert.equal(stock(d, 'i_cheese'), 3 * 88);
  assert.equal(stock(d, 'i_burger'), 0);
  assert.ok(r.sample.some(s => s.why === 'NO_QUANTITY'));
  const bun = invoice('r4', 'Jacob Brot Großbäckerei GmbH & Co.KG', '2026-12-04', [L({ code: '58', description: 'Brioche', packageUnit: 'Stck.', quantity: 120, unitPrice: 0.7 })]);
  d.invoices.push(bun);
  assert.equal(GA.receive(d, bun, opts()).booked, 1);
  assert.equal(stock(d, 'i_bun'), 10 + 120);
});

test('Karte später freigegeben → offene Zeile genau einmal nachgebucht; 🚫-Karte nie', () => {
  const inv = invoice('r5', MELKAA, '2026-12-02', [
    L({ code: '999', description: 'Neue Sauce 1kg', suggestedName: 'Neue Sauce', quantity: 2, packageUnit: 'Eimer', packageContent: 1, packageContentUnit: 'kg', unitPrice: 5 }),
    L({ code: '888', description: 'Spülmittel', quantity: 1, packageUnit: 'Flasche', packageContent: 1, packageContentUnit: 'l', unitPrice: 2 }),
  ]);
  const d = data({ invoices: [inv] });
  assert.equal(GA.receive(d, inv, opts()).open, 2);
  const key = IC.lineKey(inv.supplierName, inv.lineItems[0]), key2 = IC.lineKey(inv.supplierName, inv.lineItems[1]);
  const ap = IC.approve(d, [{ key, action: 'NEW' }, { key: key2, action: 'IGNORE' }], { now: new Date('2026-12-07T11:00:00Z') });
  assert.equal(ap.newItems, 1);
  const r = GA.receiveOpen(d, opts('2026-12-07T11:00:01.000Z'));
  assert.deepEqual([r.booked, r.invoices], [1, 1]);
  const item = d.inventoryItems.find(i => i.cardKey === key);
  assert.equal(item.currentStock, 2000);
  assert.equal(d.purchasePriceHistory.filter(x => x.invoiceId === 'r5').length, 1, 'Preis schon über die Karte drin → nicht doppelt');
  assert.equal(GA.receiveOpen(d, opts()).booked, 0);
  assert.equal(item.currentStock, 2000);
  assert.equal(d.stockMovements.length, 1);
  assert.equal(GA.receive(d, inv, opts()).skipped, 1, '🚫 wird nie gebucht');
});

test('Lieferschein ↔ Sammelrechnung: gleiche Ware nur einmal (beide Reihenfolgen)', () => {
  const pommes = () => L({ code: '123456', description: 'Pommes 10kg', quantity: 2, packageContent: 10, packageContentUnit: 'kg', unitPrice: 14 });
  const bun = () => L({ code: '777', description: 'Burger Bun', quantity: 30, packageUnit: 'Stck.', unitPrice: 0.3 });
  const dn = () => invoice('dn1', 'Handelshof Mönchengladbach', '2026-12-02', [pommes()], { invoiceNumber: 'LS-4711', invoiceType: 'DELIVERY_NOTE' });
  const si = () => invoice('si1', 'Handelshof GmbH & Co. KG', '2026-12-05', [pommes(), bun()], { invoiceNumber: 'SR-9', includedDeliveryNotes: ['LS4711'] });
  // Lieferschein zuerst
  let d = data(); const a = dn(), b = si(); d.invoices.push(a, b);
  assert.equal(GA.receive(d, a, opts()).booked, 1);
  const r = GA.receive(d, b, opts());
  assert.deepEqual([r.booked, r.dup], [1, 1]);
  assert.equal(stock(d, 'i_pommes'), 20000); assert.equal(stock(d, 'i_bun'), 40);
  assert.equal(GA.receive(d, b, opts()).booked, 0);
  // Sammelrechnung zuerst
  d = data(); const a2 = dn(), b2 = si(); d.invoices.push(a2, b2);
  assert.equal(GA.receive(d, b2, opts()).booked, 2);
  const r2 = GA.receive(d, a2, opts());
  assert.deepEqual([r2.booked, r2.dup], [0, 1]);
  assert.equal(stock(d, 'i_pommes'), 20000);
});

test('Schalter setzen: Startdatum Pflicht beim Einschalten, Protokoll', () => {
  const d = data({ settings: { autoGoodsReceipt: true } });
  assert.throws(() => GA.setSettings(d, { enabled: true, startAt: '7.12.' }, opts()), /BAD_START/);
  assert.throws(() => GA.setSettings(d, { enabled: 'yes' }, opts()), /BAD_ENABLED/);
  assert.deepEqual(GA.setSettings(d, { enabled: true }, opts()), { enabled: true, startAt: '2026-12-07' });
  assert.equal(d.settings.autoGoodsReceipt, undefined);
  assert.deepEqual(GA.setSettings(d, { enabled: false }, opts()), { enabled: false, startAt: '2026-12-07' });
  assert.equal(d.auditEvents.filter(e => e.type === 'GOODS_RECEIPT_SETTINGS').length, 2);
});

// ───────── Beleg-Eingang (doc-router) ─────────
const DR_MEL = 'MELKAA GmbH (ehem. Meledi Kaarst GmbH)';
const line = (code, o = {}) => ({ supplierArticleCode: code, originalDescription: 'Artikel ' + code, suggestedInventoryName: 'Artikel ' + code, quantity: 2, packageUnit: 'Beutel', packageContent: 1, packageContentUnit: 'kg', unitPrice: 5, lineTotal: 10, vatRate: 7, ...o });
const ex = (lines, o = {}) => ({ supplierName: DR_MEL, invoiceNumber: '500311816', invoiceDate: '2026-11-02', netAmount: 10, vatAmount: 0.7, grossAmount: 10.7, currency: 'EUR', documentKind: 'INVOICE', lines, ...o });
let pdfSeq = 0;
const pdf = name => ({ filename: name, data: Buffer.from('%PDF-1.4 ' + name + ' ' + (++pdfSeq)).toString('base64') });
function env(articles = [], { settings = { goodsReceipt: { enabled: true, startAt: '2026-11-01' } } } = {}) {
  const docs = fs.mkdtempSync(path.join(os.tmpdir(), 'nara-gr-'));
  let n = 0; const queue = [];
  const d = { settings, suppliers: [{ id: 'sup_m', name: 'Meledi' }], invoices: [], documents: [], auditEvents: [], stockMovements: [], purchasePriceHistory: [],
    inventoryItems: [{ id: 'i_wings', name: 'Wings', unit: 'kg', baseUnit: 'kg', currentStock: 1 }, { id: 'i_cola', name: 'Cola', unit: 'piece', baseUnit: 'piece', currentStock: 0 }],
    supplierArticles: articles };
  const deps = { readData: () => d, updateData: fn => fn(d), newId: p => p + '-' + (++n), docsDir: docs, now: () => '2026-12-01T10:00:00.000Z',
    classifyAI: async () => ({ docType: 'PURCHASE_INVOICE', confidence: 0.9 }), extractInvoice: async () => queue.shift() };
  const up = async (name, e) => { queue.push(e); DR.accept([pdf(name)], { source: 'UPLOAD', role: 'OWNER' }, deps); await DR.kick(deps); return d.documentInbox[d.documentInbox.length - 1]; };
  return { data: d, deps, up };
}
const dart = (code, itemId, per, unit) => art('sup_m', code, itemId, per, unit);

test('Beleg-Eingang: alle Zeilen mit Karte → Lager + Preise, Rechnung bleibt APPROVED, Einkauf festgehalten, nicht doppelt', async () => {
  const E = env([dart('W1', 'i_wings', 1, 'kg'), dart('C1', 'i_cola', 24, 'piece')]);
  const a = await E.up('r.pdf', ex([line('W1', { quantity: 3 }), line('C1', { quantity: 2, packageUnit: 'Tray', packageContent: 24, packageContentUnit: 'piece' })]));
  const r = await DR.approve(a.id, 'Chef', E.deps);
  assert.equal(r.status, 200);
  assert.deepEqual([r.body.stock.booked, r.body.stock.open, r.body.stock.items], [2, 0, 2]);
  assert.equal(r.body.purchase.recorded, true, 'Einkaufszeilen werden weiter festgehalten');
  const inv = E.data.invoices[0];
  assert.equal(inv.status, 'APPROVED');
  assert.equal(E.data.inventoryItems.find(i => i.id === 'i_wings').currentStock, 1 + 3);
  assert.equal(E.data.inventoryItems.find(i => i.id === 'i_cola').currentStock, 48);
  assert.equal(E.data.purchasePriceHistory.length, 2);
  assert.equal(a.summary.stock.booked, 2);
  assert.equal((await DR.approve(a.id, 'Chef', E.deps)).status, 409);
  assert.equal(E.data.stockMovements.length, 2);
});

test('Beleg-Eingang: Zeile ohne Karte / falsche Einheit / fremder Lieferant → Rest wird trotzdem gebucht', async () => {
  const E = env([dart('W1', 'i_wings', 1, 'kg'), { ...dart('U1', 'i_cola', 1, 'kg') }, { ...dart('F1', 'i_wings', 1, 'kg'), supplierId: 'other' }]);
  const a = await E.up('r.pdf', ex([line('W1'), line('X9'), line('U1'), line('F1')]));
  const r = await DR.approve(a.id, 'Chef', E.deps);
  assert.deepEqual([r.body.stock.booked, r.body.stock.open, r.body.stock.total], [1, 3, 4]);
  assert.deepEqual(r.body.stock.sample.map(s => s.why), ['NO_CARD', 'UNIT_MISMATCH', 'NO_CARD']);
  assert.equal(E.data.inventoryItems.find(i => i.id === 'i_wings').currentStock, 3);
  assert.equal(E.data.inventoryItems.find(i => i.id === 'i_cola').currentStock, 0);
});

test('Beleg-Eingang: Schalter AUS → nur Einkauf festgehalten, Lager unverändert; Ausgabe ohne Lager', async () => {
  const E = env([dart('W1', 'i_wings', 1, 'kg')], { settings: {} });
  const a = await E.up('r.pdf', ex([line('W1')]));
  const r = await DR.approve(a.id, 'Chef', E.deps);
  assert.equal(r.body.stock, undefined); assert.equal(r.body.purchase.recorded, true);
  assert.equal(E.data.stockMovements.length, 0);
  const E2 = env([]);
  const b = await E2.up('stadtwerke.pdf', { ...ex([line('S1')]), supplierName: 'Stadtwerke Viersen', invoiceNumber: 'S-1' });
  assert.equal(b.classification.type, 'EXPENSE');
  assert.equal((await DR.approve(b.id, 'Chef', E2.deps)).body.stock, undefined);
  const E3 = env([]);
  const c = await E3.up('leer.pdf', ex([]));
  assert.equal((await DR.approve(c.id, 'Chef', E3.deps)).body.stock.reason, 'NO_LINES');
});

test('Beleg-Eingang mehrseitig: Positionen Seite 1 + Summen Seite 2 → gebucht', async () => {
  const E = env([dart('W1', 'i_wings', 1, 'kg')]);
  const p1 = await E.up('p1.pdf', { ...ex([line('W1')], { netAmount: null, vatAmount: null, grossAmount: null }), pageNumber: 1, pageCount: 2 });
  await E.up('p2.pdf', { ...ex([], { netAmount: 10, vatAmount: 0.7, grossAmount: 10.7 }), pageNumber: 2, pageCount: 2 });
  const r = await DR.approve(p1.id, 'Chef', E.deps);
  assert.deepEqual([r.status, r.body.stock.booked], [200, 1]);
  assert.equal(E.data.inventoryItems[0].currentStock, 3);
});

// ───────── Server: beide Freigabe-Wege, Schalter, Kartenfreigabe ─────────
test('Server: Schalter (nur Inhaber), Freigabe über Buchhaltung + Beleg-Eingang, Karte bucht offene Zeile nach', async t => {
  const root = path.resolve(__dirname, '..');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nara-gr-srv-'));
  const SKIP = new Set(['.git', 'data', 'node_modules', 'logs', '.env', 'dist', 'tse-sdk', 'nara-worker-deploy-archive-backup-20261007']);
  fs.cpSync(root, tmp, { recursive: true, filter: s => !SKIP.has(path.basename(s)) && !/\.(backup|mvp-backup)/.test(s) });
  fs.mkdirSync(path.join(tmp, 'data'));
  fs.writeFileSync(path.join(tmp, '.env'), 'SECRET_KEY=topsecret\n');
  const draft = (id, date, lineItems, o = {}) => invoice(id, 'MELEDI', date, lineItems, { status: 'DRAFT', totalAmount: 50, invoiceNumber: 'N-' + id, ...o });
  const seed = data({
    settings: {},
    invoices: [
      invoice('done1', MELKAA, '2026-12-02', [burger({ quantity: 1 }), L({ code: '999', description: 'Neue Sauce 1kg', suggestedName: 'Neue Sauce', quantity: 3, packageContent: 1, packageContentUnit: 'kg', unitPrice: 4 })], { totalAmount: 30 }),
      draft('acc1', '2026-12-04', [burger({ quantity: 2 })]),
      draft('old1', '2026-11-20', [burger({ quantity: 2 })]),
      draft('dr1', '2026-12-05', [burger({ quantity: 1 })]),
    ],
    documentInbox: [{ id: 'doc_dr1', status: 'ROUTED', filename: 'dr1.pdf', createdAt: '2026-12-05T09:00:00.000Z', target: { kind: 'INVOICE', id: 'dr1' }, summary: {} }],
  });
  fs.writeFileSync(path.join(tmp, 'data', 'nara-admin.json'), JSON.stringify(seed));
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
  assert.equal((await call('POST', '/api/auth/staff', { name: 'mgr', role: 'MANAGER', pin: '482916' }, owner)).status, 200);
  const emp = (await call('GET', '/api/auth/employees')).json.employees.find(e => e.name === 'mgr');
  const mgr = (await call('POST', '/api/auth/login', { employeeId: emp.id, pin: '482916' })).cookie;

  assert.equal((await call('GET', '/api/inventory/goods-receipt-settings')).status, 401);
  assert.equal((await call('GET', '/api/inventory/goods-receipt-settings', null, owner)).json.enabled, false);
  // AUS: Freigabe ändert den Bestand nicht
  assert.equal((await call('POST', '/api/inventory/goods-receipt-settings', { enabled: true, startAt: '2026-12-01' }, mgr)).status, 403);
  assert.equal((await call('POST', '/api/inventory/goods-receipt-settings', { enabled: true, startAt: 'morgen' }, owner)).status, 422);
  // EIN ab 1.12.: schon freigegebene Rechnung ab Startdatum → Zeilen mit Karte nachgebucht
  const on = await call('POST', '/api/inventory/goods-receipt-settings', { enabled: true, startAt: '2026-12-01' }, owner);
  assert.equal(on.status, 200, JSON.stringify(on.json));
  assert.deepEqual([on.json.enabled, on.json.startAt, on.json.receipt.booked], [true, '2026-12-01', 1]);
  assert.equal(readData().inventoryItems.find(i => i.id === 'i_burger').currentStock, 2500);

  // Weg 1: /api/accounting/invoices/approve
  const a1 = await call('POST', '/api/accounting/invoices/approve', { invoiceId: 'acc1' }, owner);
  assert.equal(a1.status, 200, JSON.stringify(a1.json));
  assert.equal(a1.json.stock.booked, 1);
  const o1 = await call('POST', '/api/accounting/invoices/approve', { invoiceId: 'old1' }, owner);
  assert.equal(o1.json.stock.reason, 'BEFORE_START');
  let d = readData();
  assert.equal(d.inventoryItems.find(i => i.id === 'i_burger').currentStock, 2500 + 5000);
  assert.equal(d.invoices.find(i => i.id === 'acc1').status, 'APPROVED');

  // Weg 2: Beleg-Eingang
  const a2 = await call('POST', '/api/doc-router/doc_dr1/approve', {}, owner);
  assert.equal(a2.status, 200, JSON.stringify(a2.json));
  assert.equal(a2.json.stock.booked, 1);
  d = readData();
  assert.equal(d.inventoryItems.find(i => i.id === 'i_burger').currentStock, 2500 + 5000 + 2500);

  // Karte für die offene Zeile freigeben → genau einmal nachgebucht
  const cards = (await call('GET', '/api/inventory/card-proposals', null, owner)).json.cards;
  const sauce = cards.find(c => c.name === 'Neue Sauce');
  const ap = await call('POST', '/api/inventory/card-proposals/approve', { picks: [{ key: sauce.key, action: 'NEW' }] }, owner);
  assert.equal(ap.status, 200, JSON.stringify(ap.json));
  assert.deepEqual([ap.json.newItems, ap.json.receipt.booked], [1, 1]);
  const ap2 = await call('POST', '/api/inventory/card-proposals/approve', { picks: [{ key: sauce.key, action: 'NEW' }] }, owner);
  assert.equal(ap2.json.receipt.booked, 0);
  d = readData();
  assert.equal(d.inventoryItems.find(i => i.cardKey === sauce.key).currentStock, 3000);
  assert.equal(d.stockMovements.filter(m => m.type === 'GOODS_RECEIPT').length, 4);
  assert.equal(d.invoices.find(i => i.id === 'old1').goodsReceipt, undefined);
});
