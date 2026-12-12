'use strict';
// driver-duty.js — دوام السواق من التطبيق:
// - الفتح: بس بمسح ورقة الـ QR المعلّقة بالمحل، والسواق واقف بالمحل (GPS).
// - التسكير: بزر من أي مكان، بس ما يكون لسا معه طلب ما انسلّم.
// - الموقع بينحفظ بس إذا الدوام مفتوح أو في جولة طالعة.
// الساعات بتنحسب بالأجور من attendanceEvents متل ما كانت (durationMinutes على حدث الطلعة).

const { haversineKm } = require('./dispatch-engine.js');

const HOUR = 3600000;
const DUTY_MAX_MS = 16 * HOUR;  // دوام مفتوح من أكتر من هيك = السواق نسي يسكّره
const SHOP_RADIUS_M = 150;      // داخل المحل أو قدّامه
const GPS_SLACK_M = 200;        // أقصى سماح لعدم دقة الموبايل
const GPS_WEAK_M = 500;         // أقل دقة من هيك ما بتثبت شي
const CODE_RE = /[?&]dienst=([\w-]{16,})/;

const ms = v => { const t = Date.parse(v); return Number.isFinite(t) ? t : NaN; };
const fail = (status, code, extra = {}) => Object.assign(new Error(code), { status, code }, extra);
const fresh = (since, now) => { const t = ms(since); return Number.isFinite(t) && now - t < DUTY_MAX_MS; };

// آخر دخول ما إلو طلعة
const openClockIn = (data, id) => (data.attendanceEvents || []).filter(x => x.employeeId === id && x.action === 'CLOCK_IN' && !x.closedAt).pop() || null;
const openShifts = (data, id, now) => (data.shifts || []).filter(x => x.employeeId === id && x.status === 'OPEN' && fresh(x.startAt || x.createdAt, now));

// بدوامه هلق؟ (دخول من التطبيق أو من المدير، أو وردية فتحها المدير). المنسي من أكتر من 16 ساعة ما بينحسب.
function onDuty(data, id, now = Date.now()) {
  const e = openClockIn(data, id);
  if (e && fresh(e.at, now)) return { since: e.at };
  const s = openShifts(data, id, now)[0];
  return s ? { since: s.startAt || s.createdAt } : null;
}

// منحفظ موقعه؟ بدوامه، أو الجولة طالعة (حتى لو نسي يفتح دوامه)
function tracked(data, id, now = Date.now()) {
  return !!onDuty(data, id, now) || require('./dispatch-service.js').openRoutes(data, now).some(r => r.employeeId === id && r.startedAt);
}

// الورقة المعلّقة بالمحل: رابط فيه رمز سري. "كود جديد" بيبطّل القديم.
function shopCode(data, makeToken, { regenerate = false, now = new Date().toISOString() } = {}) {
  if (!data.shiftQr || !data.shiftQr.token || regenerate) data.shiftQr = { token: makeToken('dienst'), createdAt: now };
  return data.shiftQr.token;
}

function validPos(p) {
  if (!p || p.lat == null || p.lng == null) return null;
  const lat = Number(p.lat), lng = Number(p.lng), accuracy = Number(p.accuracy);
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng, accuracy: Number.isFinite(accuracy) && accuracy >= 0 ? Math.round(accuracy) : null } : null;
}

// دوام منسي: ما منخترع ساعات. بينحط عليه علامة، والمدير بيكتب وقت الطلعة الحقيقي.
function retireForgotten(data, id, now = new Date().toISOString()) {
  const e = openClockIn(data, id);
  if (!e || fresh(e.at, ms(now))) return null;
  e.closedAt = now; e.forgotten = true;
  return e;
}

function clockIn(data, user, { code, pos }, makeId, now = new Date().toISOString()) {
  const token = (CODE_RE.exec(String(code || '')) || [])[1];
  if (!token || !data.shiftQr || token !== data.shiftQr.token) throw fail(404, 'SHIFT_BAD_CODE');
  const cur = onDuty(data, user.id, ms(now));
  if (cur) return { already: true, since: cur.since };
  const p = validPos(pos);
  if (!p) throw fail(422, 'SHIFT_NO_POS');
  if (p.accuracy != null && p.accuracy > GPS_WEAK_M) throw fail(422, 'SHIFT_GPS_WEAK');
  const meters = Math.round(haversineKm(require('./dispatch-service.js').shopOf(data), p) * 1000);
  if (meters > SHOP_RADIUS_M + Math.min(p.accuracy || 0, GPS_SLACK_M)) throw fail(403, 'SHIFT_TOO_FAR', { meters });
  retireForgotten(data, user.id, now);
  const event = { id: makeId('attendance'), employeeId: user.id, action: 'CLOCK_IN', at: now, shiftId: null, source: 'DRIVER_APP', method: 'SHOP_QR', deviceId: null, ...p };
  (data.attendanceEvents ??= []).push(event);
  return { already: false, since: now, event };
}

// طلعة على دخول معيّن، بوقت الكبسة الحقيقي (بين الدخول وهلق)
function closeEvent(data, open, { at, pos, source, method }, makeId, now) {
  const t = ms(at), from = ms(open.at), end = Number.isFinite(t) && t >= from && t <= ms(now) ? new Date(t).toISOString() : now;
  const event = { id: makeId('attendance'), employeeId: open.employeeId, action: 'CLOCK_OUT', at: end, shiftId: open.shiftId || null, source, method, deviceId: null, clockInId: open.id, durationMinutes: Math.max(0, Math.round((ms(end) - from) / 60000)), ...(validPos(pos) || {}) };
  open.closedAt = end; open.clockOutId = event.id;
  data.attendanceEvents.push(event);
  return event;
}

function clockOut(data, user, { at, pos }, makeId, now = new Date().toISOString()) {
  const D = require('./dispatch-service.js'), kitchen = require('./kitchen.js'), n = ms(now);
  const open = openClockIn(data, user.id);
  // كبسة محفوظة بدون نت ممكن توصل بعد أكتر من 16 ساعة: وقتها الحقيقي هو اللي بيقرّر
  if (open && ms(at) < ms(open.at)) return { already: true, event: null, finished: [] }; // كبسة قديمة انبعتت مرتين، والدوام الجديد مفتوح: ما منسكّره
  const usable = open && (fresh(open.at, n) || (Number.isFinite(ms(at)) && ms(at) >= ms(open.at) && ms(at) <= n && ms(at) - ms(open.at) < DUTY_MAX_MS));
  const shifts = openShifts(data, user.id, n);
  if (!usable && !shifts.length) return { already: true, event: null, finished: [] };
  const mine = D.openRoutes(data, n).filter(r => r.employeeId === user.id);
  const left = mine.flatMap(r => r.orderIds || []).map(id => (data.orders || []).find(o => String(o.id) === String(id))).filter(o => o && !o.deliveredAt && !D.isCancelled(o));
  if (left.length) throw fail(409, 'SHIFT_ORDERS_LEFT', { orders: left.map(o => kitchen.kitchenView(o).displayCode) });
  const event = usable ? closeEvent(data, open, { at, pos, source: 'DRIVER_APP', method: 'BUTTON' }, makeId, now) : null;
  const end = event ? event.at : now;
  for (const s of shifts) { s.status = 'CLOSED'; s.endAt = end; s.updatedAt = now; }
  // ما رح يرجع عالمحل: الجولات الخالصة بتسكّر مع الدوام (بدون ما نتعلّم مشوار رجعة ما صار)
  for (const r of mine) { r.completedAt = end; r.status = 'COMPLETED'; r.finishedBy = 'CLOCK_OUT'; r.updatedAt = now; }
  return { already: false, event, finished: mine.map(r => r.id) };
}

// المدير بيكتب وقت الطلعة لدوام منسي
function fixForgotten(data, { clockInId, at }, makeId, now = new Date().toISOString()) {
  const open = (data.attendanceEvents || []).find(x => x.id === clockInId && x.action === 'CLOCK_IN' && !x.clockOutId);
  if (!open) throw fail(404, 'event not found');
  const t = ms(at);
  if (!(t > ms(open.at) && t <= ms(now))) throw fail(422, 'invalid time');
  return closeEvent(data, open, { at, source: 'MANAGER_FIX', method: 'MANUAL' }, makeId, now);
}

module.exports = { DUTY_MAX_MS, SHOP_RADIUS_M, onDuty, tracked, shopCode, clockIn, clockOut, fixForgotten, retireForgotten, validPos };
