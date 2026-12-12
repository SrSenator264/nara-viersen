'use strict';
// دوام السواق: الفتح بورقة الـ QR بالمحل، التسكير بزر من أي مكان، والموقع بس وقت الدوام.
const test = require('node:test'), assert = require('node:assert/strict');
const D = require('../driver-duty.js'), S = require('../dispatch-service.js');
const NOW = Date.parse('2026-12-12T17:00:00Z'), iso = h => new Date(NOW + h * 3600000).toISOString();
let n = 0; const id = p => p + '-' + (++n);
const me = { id: 'd1', name: 'Ali', role: 'DRIVER' };
const SHOP = S.shopOf({}), far = { lat: 51.30, lng: 6.45, accuracy: 10 }, here = { ...SHOP, accuracy: 10 };
const base = () => ({ employees: [{ id: 'd1', name: 'Ali', role: 'DRIVER' }, { id: 'd2', name: 'Omar', role: 'DRIVER' }], attendanceEvents: [], shifts: [], orders: [], deliveryRoutes: [], settings: {} });
const qr = d => 'https://app.flamo.co.de/driver.html?dienst=' + D.shopCode(d, p => p + '_abcdefghijklmnopqrstuvwxyz');
const code = (c, extra) => e => e.code === c && (!extra || extra(e));
const tour = (d, orders, extra = {}) => { d.orders.push(...orders.map(o => ({ type: 'DELIVERY', displayCode: o.id.toUpperCase(), ...o }))); const r = { id: 'r1', employeeId: 'd1', orderIds: orders.map(o => o.id), createdAt: iso(-1), startedAt: iso(-1), status: 'OUT', ...extra }; d.deliveryRoutes.push(r); return r; };

test('فتح الدوام: كود المحل + السواق واقف بالمحل', () => {
  const d = base(), c = qr(d), r = D.clockIn(d, me, { code: c, pos: here }, id, iso(0));
  assert.equal(r.already, false); assert.equal(D.onDuty(d, 'd1', NOW).since, iso(0));
  assert.equal(d.attendanceEvents[0].method, 'SHOP_QR'); assert.equal(D.onDuty(d, 'd2', NOW), null);
});
test('فتح الدوام: الأخطاء واضحة (كود غلط، بلا موقع، موقع ضعيف، من البيت)', () => {
  const d = base(), c = qr(d), go = (code_, pos) => () => D.clockIn(d, me, { code: code_, pos }, id, iso(0));
  assert.throws(go('https://example.com', here), code('SHIFT_BAD_CODE'));
  assert.throws(go('https://app.flamo.co.de/driver.html?dienst=dienst_falschfalschfalsch', here), code('SHIFT_BAD_CODE'));
  assert.throws(go(c, null), code('SHIFT_NO_POS')); assert.throws(go(c, { lat: null, lng: null }), code('SHIFT_NO_POS'));
  assert.throws(go(c, { ...here, accuracy: 900 }), code('SHIFT_GPS_WEAK'));
  assert.throws(go(c, far), code('SHIFT_TOO_FAR', e => e.meters > 4000));
  assert.throws(go(c, { ...far, accuracy: 499 }), code('SHIFT_TOO_FAR')); // عدم الدقة ما بتفتح الباب من البيت
  assert.equal(d.attendanceEvents.length, 0);
});
test('كود جديد بيبطّل القديم، وما في كود قبل ما المدير يعمله', () => {
  const d = base(); assert.throws(() => D.clockIn(d, me, { code: 'x?dienst=undefinedundefined', pos: here }, id, iso(0)), code('SHIFT_BAD_CODE'));
  const old = qr(d); D.shopCode(d, p => p + '_zzzzzzzzzzzzzzzzzzzzzzzz', { regenerate: true });
  assert.throws(() => D.clockIn(d, me, { code: old, pos: here }, id, iso(0)), code('SHIFT_BAD_CODE'));
});
test('المسح مرتين ما بيسكّر الدوام ولا بيفتح تاني', () => {
  const d = base(), c = qr(d); D.clockIn(d, me, { code: c, pos: here }, id, iso(0));
  assert.deepEqual(D.clockIn(d, me, { code: c, pos: far }, id, iso(1)), { already: true, since: iso(0) }); assert.equal(d.attendanceEvents.length, 1);
});
test('تسكير بزر من جنب البيت: الساعات لحد الكبسة، الموقع محفوظ، والجولة الخالصة بتسكّر معه', () => {
  const d = base(); D.clockIn(d, me, { code: qr(d), pos: here }, id, iso(-5));
  const r = tour(d, [{ id: 'a', deliveredAt: iso(-0.1) }, { id: 'b', status: 'CANCELLED' }]);
  const out = D.clockOut(d, me, { pos: far }, id, iso(0));
  assert.equal(out.event.durationMinutes, 300); assert.equal(out.event.lat, far.lat); assert.deepEqual(out.finished, ['r1']);
  assert.equal(r.status, 'COMPLETED'); assert.equal(r.finishedBy, 'CLOCK_OUT');
  assert.equal(D.onDuty(d, 'd1', NOW), null); assert.equal(D.tracked(d, 'd1', NOW), false);
  assert.equal(D.clockOut(d, me, { pos: far }, id, iso(0)).already, true); // كبسة مرتين
  assert.equal(d.attendanceEvents.filter(x => x.action === 'CLOCK_OUT').length, 1);
});
test('لسا معه طلب: ما بيسكّر، وبيقول أي طلب', () => {
  const d = base(); D.clockIn(d, me, { code: qr(d), pos: here }, id, iso(-2)); const r = tour(d, [{ id: 'a', deliveredAt: iso(-1) }, { id: 'b' }]);
  assert.throws(() => D.clockOut(d, me, { pos: far }, id, iso(0)), code('SHIFT_ORDERS_LEFT', e => e.status === 409 && e.orders.length === 1 && /B/.test(e.orders[0])));
  assert.ok(D.onDuty(d, 'd1', NOW)); assert.equal(r.completedAt, undefined);
});
test('تسكير بدون نت: بينحسب وقت الكبسة الحقيقي، ووقت مستحيل ما بينقبل', () => {
  let d = base(); D.clockIn(d, me, { code: qr(d), pos: here }, id, iso(-5));
  assert.equal(D.clockOut(d, me, { at: iso(-1) }, id, iso(0)).event.durationMinutes, 240);
  d = base(); D.clockIn(d, me, { code: qr(d), pos: here }, id, iso(-5));
  assert.equal(D.clockOut(d, me, { at: iso(3) }, id, iso(0)).event.durationMinutes, 300);
  // وصلت تاني يوم الصبح (بعد أكتر من 16 ساعة): وقت الكبسة هو الصح
  d = base(); D.clockIn(d, me, { code: qr(d), pos: here }, id, iso(-20));
  assert.equal(D.clockOut(d, me, { at: iso(-14) }, id, iso(0)).event.durationMinutes, 360);
  // كبسة قديمة ما بتسكّر دوام جديد
  d = base(); D.clockIn(d, me, { code: qr(d), pos: here }, id, iso(-1));
  assert.equal(D.clockOut(d, me, { at: iso(-9) }, id, iso(0)).already, true); assert.ok(D.onDuty(d, 'd1', NOW));
});
test('دوام منسي: ما بينحسب بالتوزيع، ما منخترع ساعات، والمدير بيصحّحه', () => {
  const d = base(); D.clockIn(d, me, { code: qr(d), pos: here }, id, iso(-30));
  assert.equal(D.onDuty(d, 'd1', NOW), null);
  D.clockIn(d, me, { code: qr(d), pos: here }, id, iso(0)); const old = d.attendanceEvents[0];
  assert.equal(old.forgotten, true); assert.equal(d.attendanceEvents.filter(x => x.action === 'CLOCK_OUT').length, 0);
  assert.throws(() => D.fixForgotten(d, { clockInId: old.id, at: iso(-31) }, id, iso(0)), e => e.status === 422);
  assert.throws(() => D.fixForgotten(d, { clockInId: 'x', at: iso(-24) }, id, iso(0)), e => e.status === 404);
  assert.equal(D.fixForgotten(d, { clockInId: old.id, at: iso(-24) }, id, iso(0)).durationMinutes, 360);
  assert.throws(() => D.fixForgotten(d, { clockInId: old.id, at: iso(-24) }, id, iso(0)), e => e.status === 404);
  assert.equal(D.onDuty(d, 'd1', NOW).since, iso(0));
});
test('التوزيع: بس اللي بدوامه بـ onDuty، وجولة أقدم من 24 ساعة ما بتنحسب وما بتنمسح', () => {
  const d = base(); let a = S.activeDrivers(d, NOW); assert.deepEqual(a.onDuty, []); assert.equal(a.assumed, true);
  D.clockIn(d, me, { code: qr(d), pos: here }, id, iso(-1)); a = S.activeDrivers(d, NOW);
  assert.deepEqual(a.onDuty, ['d1']); assert.deepEqual(a.list.map(x => x.id), ['d1']);
  d.shifts.push({ id: 's', employeeId: 'd2', status: 'OPEN', startAt: iso(-24 * 40) }); assert.deepEqual(S.activeDrivers(d, NOW).onDuty, ['d1']);
  const r = tour(d, [{ id: 'x' }], { createdAt: iso(-60), startedAt: iso(-60) });
  assert.equal(S.openRoutes(d, NOW).length, 0); assert.equal(S.driverRoutes(d, 'd1', NOW).length, 0);
  assert.equal(d.deliveryRoutes[0], r); assert.equal(r.status, 'OUT');
  assert.ok(D.clockOut(d, me, { pos: far }, id, iso(0)).event); // الجولة المنسية ما بتمنع التسكير
});
test('الموقع: بدوامه أو الجولة طالعة، غير هيك لأ', () => {
  const d = base(); assert.equal(D.tracked(d, 'd1', NOW), false);
  const r = tour(d, [{ id: 'a' }], { startedAt: null }); assert.equal(D.tracked(d, 'd1', NOW), false);
  r.startedAt = iso(-0.5); assert.equal(D.tracked(d, 'd1', NOW), true);
});
test('نقطة المحل: البيت الصح (Gereonstraße 1)، مو 370 متر بعيد', () => {
  assert.ok(Math.abs(SHOP.lat - 51.25243) < 0.0002 && Math.abs(SHOP.lng - 6.39531) < 0.0002);
});