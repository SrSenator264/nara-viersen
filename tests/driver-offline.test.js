'use strict';
// Fahrer-App: ohne Internet weiterarbeiten, stornierte Aufträge, Zahlart, Status + Adresse auf der Detailseite.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const S = require('../dispatch-service.js'), { finalize } = require('../payment-logic.js');
const page = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
const block = f => (/<script id="driver-queue">\n([\s\S]*?)<\/script>/.exec(page(f)) || [])[1];

const NOW = Math.floor(Date.now() / 1000) * 1000, iso = m => new Date(NOW + m * 60000).toISOString();
const me = { id: 'd1', role: 'DRIVER', name: 'Ali' };
const mk = (id, x) => ({ id, displayCode: id.toUpperCase(), source: 'NARA', type: 'DELIVERY', status: 'OPEN', kitchenStatus: 'READY', createdAt: iso(-20), cart: [{ name: 'Pizza', quantity: 1, unitCents: 1500 }], delivery: { name: 'Max', lat: 51.26, lng: 6.39, address: 'Teststr. 1', postal: '41747', city: 'Viersen' }, ...x });
const world = orders => ({ settings: {}, attendanceEvents: [], shifts: [], deliveryRoutes: [], payments: [], employees: [{ id: 'd1', name: 'Ali', role: 'DRIVER', active: true }], orders });
const pay = (data, id, lines, extra) => {
  const i = data.orders.findIndex(o => o.id === id);
  const r = finalize({ order: data.orders[i], payments: data.payments, payload: { paymentLines: lines, ...extra }, employees: [], now: iso(-5), newId: k => k + Math.random(), role: 'CASHIER' });
  data.orders[i] = r.order; data.payments.push(r.payment);
};
const stop = (data, id) => S.driverRoutes(data, 'd1')[0].stops.find(s => s.orderId === id);

// ───────── Warteschlange im Handy ─────────
function phone(answers, store = {}) {
  const sent = [];
  const w = { localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
    fetch: async (url, o) => { const b = JSON.parse(o.body); sent.push(b); const a = answers.shift(); if (!a || a === 'OFFLINE') throw new TypeError('Failed to fetch'); return { ok: a.status < 400, status: a.status, json: async () => { if (a.html) throw new SyntaxError('html'); return a.body; } }; } };
  vm.runInNewContext(block('driver.html'), { window: w, setTimeout, clearTimeout, Date, JSON, Promise, Array, String });
  return { Q: w.NARA_DRIVER_QUEUE, sent, store };
}
const OK = { status: 200, body: { ok: true } };
const item = (orderId, x) => ({ orderId, driverId: 'd1', at: iso(0), lat: 51.2, lng: 6.3, ...x });

test('both driver pages carry exactly the same queue code (a separate JS file would be blocked by the tunnel)', () => {
  assert.ok(block('driver.html')); assert.equal(block('driver.html'), block('delivery.html'));
});

test('"delivered" without internet is kept on the phone and sent later with the original time', async () => {
  const p = phone(['OFFLINE', 'OFFLINE', OK]);
  assert.equal((await p.Q.deliver(item('a'))).state, 'RETRY');
  assert.equal(p.Q.has('a'), true);
  // App neu geöffnet: noch da
  const again = phone(['OFFLINE', OK], p.store); assert.equal(again.Q.has('a'), true);
  assert.equal((await again.Q.flush('d1')).offline, true); assert.equal(again.Q.has('a'), true);
  const f = await again.Q.flush('d1');
  assert.equal(f.sent.length, 1); assert.equal(again.Q.list().length, 0);
  assert.equal(again.sent[1].at, iso(0)); assert.equal(again.sent[1].lat, 51.2);
});

test('queue: double tap = one entry; expired login, server error and captive portal keep the entry; refusal removes it', async () => {
  const p = phone(['OFFLINE', 'OFFLINE']);
  await p.Q.deliver(item('a')); await p.Q.deliver(item('a', { at: iso(9) }));
  assert.equal(p.Q.list().length, 1); assert.equal(p.Q.list()[0].at, iso(0));
  for (const a of [{ status: 401, body: { error: 'login' } }, { status: 502, html: true }, { status: 200, html: true }, { status: 500, body: { error: 'x' } }]) {
    const q = phone([a]); assert.equal((await q.Q.deliver(item('b'))).state, 'RETRY'); assert.equal(q.Q.has('b'), true);
  }
  const r = phone([{ status: 409, body: { error: 'x', code: 'ORDER_CANCELLED' } }]);
  const x = await r.Q.deliver(item('c')); assert.equal(x.state, 'REJECT'); assert.equal(x.code, 'ORDER_CANCELLED'); assert.equal(r.Q.has('c'), false);
});

test('queue: one broken entry does not block the next; another driver on the same phone does not send it', async () => {
  const p = phone(['OFFLINE', 'OFFLINE', { status: 500, body: {} }, OK]);
  await p.Q.deliver(item('a')); await p.Q.deliver(item('b'));
  const other = await p.Q.flush('d2'); assert.equal(other.sent.length, 0); assert.equal(p.sent.length, 2);
  const f = await p.Q.flush('d1'); assert.deepEqual([...f.sent].map(s => s.orderId), ['b']); assert.equal(p.Q.has('a'), true);
});

// ───────── Server: späte Zustellung ─────────
test('late delivery: real time is used, but never in the future, before the tour started or older than 12 h', () => {
  const d = world([mk('a')]); const r = S.assignRoute(d, { driverId: 'd1', orderIds: ['a'] }, null, iso(0)); S.startRoute(d, r.id, me, iso(2));
  assert.equal(S.deliveredTime(d, 'a', iso(10), iso(30)), iso(10));
  assert.equal(S.deliveredTime(d, 'a', iso(40), iso(30)), iso(30));
  assert.equal(S.deliveredTime(d, 'a', iso(-5), iso(30)), iso(2));
  assert.equal(S.deliveredTime(d, 'a', iso(3), iso(13 * 60)), iso(13 * 60));
  assert.equal(S.deliveredTime(d, 'a', 'kaputt', iso(30)), iso(30));
});

test('delivered twice (tap + resend): first time wins, nothing is learned twice; works after the tour was closed', () => {
  const d = world([mk('a')]); const r = S.assignRoute(d, { driverId: 'd1', orderIds: ['a'] }, null, iso(0)); S.startRoute(d, r.id, me, iso(1));
  S.finishRoute(d, r.id, me, iso(20));
  S.deliverStop(d, 'a', me, null, iso(12)); const n = d.dispatchLearning ? d.dispatchLearning.samples.length : 0;
  S.deliverStop(d, 'a', me, null, iso(25));
  assert.equal(d.orders[0].deliveredAt, iso(12)); assert.equal(d.dispatchLearning ? d.dispatchLearning.samples.length : 0, n);
});

// ───────── Storno während der Tour ─────────
test('order cancelled while the tour is out: shown as cancelled, cannot be delivered, does not block the tour', () => {
  const d = world([mk('a'), mk('b')]); const r = S.assignRoute(d, { driverId: 'd1', orderIds: ['a', 'b'] }, null, iso(0)); S.startRoute(d, r.id, me, iso(1));
  d.orders[1].status = 'CANCELLED';
  assert.equal(stop(d, 'b').cancelled, true); assert.equal(stop(d, 'a').cancelled, false);
  assert.equal(S.driverStage(d, d.orders[1]), 'CANCELLED');
  assert.throws(() => S.deliverStop(d, 'b', me, null, iso(5)), e => e.status === 409 && e.code === 'ORDER_CANCELLED');
  assert.equal(d.orders[1].deliveredAt, undefined);
  assert.equal(S.routeDone(d, r), false);
  S.deliverStop(d, 'a', me, null, iso(9));
  assert.ok(r.allDeliveredAt); assert.equal(S.routeDone(d, r), true); assert.equal(S.driverRoutes(d, 'd1')[0].allDelivered, true);
});

test('last open order cancelled AFTER the others were delivered: tour counts as done; a new scan opens a new tour', () => {
  const d = world([mk('a'), mk('b'), mk('c', { deliveryQrToken: 'tok' })]); const r = S.assignRoute(d, { driverId: 'd1', orderIds: ['a', 'b'] }, null, iso(0)); S.startRoute(d, r.id, me, iso(1));
  S.deliverStop(d, 'a', me, null, iso(9)); assert.equal(S.routeDone(d, r), false);
  d.orders[1].status = 'STORNIERT'; assert.equal(S.routeDone(d, r), true);
  assert.notEqual(S.claimByScan(d, { code: 'https://x/delivery.html?token=tok' }, me, iso(12)).routeId, r.id);
});

test('not treated as cancelled: delivered before the storno, and a corrected order (the food still has to go out)', () => {
  assert.equal(S.isCancelled(mk('a', { status: 'STORNIERT', deliveredAt: iso(1) })), false);
  assert.equal(S.isCancelled(mk('a', { status: 'STORNIERT', correctedBy: 'n' })), false);
});

test('starting a tour does not mark a cancelled order as out, and the map link skips it', () => {
  const d = world([mk('a'), mk('b', { delivery: { lat: 51.31, lng: 6.5, address: 'X 1' } })]); const r = S.assignRoute(d, { driverId: 'd1', orderIds: ['a', 'b'] }, null, iso(0));
  d.orders[1].status = 'CANCELLED'; S.startRoute(d, r.id, me, iso(1));
  assert.equal(d.orders[1].outAt, undefined); assert.ok(!S.driverRoutes(d, 'd1')[0].googleMapsUrl.includes('51.31'));
});

// ───────── Zahlart ─────────
test('paid by card at the till = paid for the driver; booked as cash stays cash', () => {
  const d = world([mk('card'), mk('cash'), mk('open')]);
  pay(d, 'card', [{ method: 'CARD', amountCents: 1500 }]); pay(d, 'cash', [{ method: 'CASH', amountCents: 1500 }]);
  S.assignRoute(d, { driverId: 'd1', orderIds: ['card', 'cash', 'open'] }, null, iso(0));
  assert.equal(stop(d, 'card').cash, false); assert.equal(stop(d, 'cash').cash, true); assert.equal(stop(d, 'open').cash, true);
  assert.equal(S.driverPayment(d, d.orders[0]).state, 'PAID'); assert.equal(S.driverPayment(d, d.orders[2]).dueCents, 1500);
});

test('mixed and split payment: driver only collects the rest; no amount in the order list', () => {
  const d = world([mk('mix'), mk('split')]);
  pay(d, 'mix', [{ method: 'CARD', amountCents: 1000 }, { method: 'CASH', amountCents: 500 }]);
  pay(d, 'split', [{ method: 'CARD', amountCents: 600 }], { partial: true });
  const m = S.driverPayment(d, d.orders[0]), s = S.driverPayment(d, d.orders[1]);
  assert.deepEqual([m.state, m.dueCents, m.partPaid], ['CASH', 500, true]);
  assert.deepEqual([s.state, s.dueCents, s.partPaid], ['CASH', 900, true]);
  S.assignRoute(d, { driverId: 'd1', orderIds: ['mix', 'split'] }, null, iso(0));
  assert.equal(stop(d, 'mix').partPaid, true); assert.ok(!/Cents|amount|total/i.test(JSON.stringify(S.driverRoutes(d, 'd1'))));
});

test('platform orders: online = paid, cash = cash, unknown = ask (never silently "cash")', () => {
  const d = world([]), p = x => S.driverPayment(d, mk('x', { source: 'LIEFERANDO', platform: 'Lieferando', externalOrderCode: 'X', totalCents: 2000, ...x }));
  assert.equal(p({ payment: { method: 'ONLINE', paid: true }, paymentMethod: 'ONLINE', externalPaymentStatus: 'PAID_ON_PLATFORM' }).state, 'PAID');
  assert.deepEqual([p({ payment: { method: 'CASH', paid: false }, externalPaymentStatus: 'UNKNOWN' }).state, p({ payment: { method: 'CASH' } }).dueCents], ['CASH', 2000]);
  assert.equal(p({ payment: { method: 'UNKNOWN', paid: false }, externalPaymentStatus: 'UNKNOWN' }).state, 'UNKNOWN');
  assert.equal(S.driverPayment(d, mk('w', { source: 'WEB', totalCents: 1500, paymentMethod: 'TRANSFER', paymentStatus: 'PAID', payment: { method: 'TRANSFER', paid: true } })).state, 'PAID');
});

// ───────── Status auf der Detailseite ─────────
test('stage follows the delivery, not the payment status', () => {
  const d = world([mk('a')]); pay(d, 'a', [{ method: 'CARD', amountCents: 1500 }]);
  assert.equal(d.orders[0].status, 'COMPLETED'); assert.equal(S.driverStage(d, d.orders[0]), 'ACCEPTED');
  const r = S.assignRoute(d, { driverId: 'd1', orderIds: ['a'] }, null, iso(0)); S.startRoute(d, r.id, me, iso(1)); assert.equal(S.driverStage(d, d.orders[0]), 'OUT');
  S.deliverStop(d, 'a', me, null, iso(9)); assert.equal(S.driverStage(d, d.orders[0]), 'DELIVERED');
});

test('pages: a lost connection no longer replaces the list, and the detail page uses stage', () => {
  const h = page('driver.html'), x = page('delivery.html');
  assert.match(h, /else if\(lastOk\)\{paintNet\(true\);render\(\)\}/);
  assert.ok(!h.includes("api('POST','/api/driver/delivered'") && !x.includes("api('POST','/api/driver/delivered'"), 'always through the queue');
  assert.ok(!/stepIdx\(o\.status\)/.test(x)); assert.match(x, /o\.stage==='DELIVERED'/);
});
