'use strict';
// dispatch-service.js — بيجهّز معطيات عقل التوزيع من بيانات NARA:
// الطلبات المفتوحة للتوصيل، السواقين الشغّالين ومواقعهم، والجولات اللي طالعة هلق.
// + تحويل العناوين لإحداثيات بخدمة مجانية (OpenStreetMap Nominatim) مع حفظها كي ما ننسأل مرتين.

const engine = require('./dispatch-engine.js');
const kitchen = require('./kitchen.js');
const learning = require('./dispatch-learning.js');
const prep = require('./prep-learning.js');
const roads = require('./road-router.js');
const { grossOf } = require('./payment-logic.js');

const duty = require('./driver-duty.js');

// Hausnummer-genau (OpenStreetMap). Der alte Näherungswert lag 370 m daneben: "zurück im Laden" (150 m) griff nie.
const DEFAULT_SHOP = { lat: 51.2524342, lng: 6.3953072, address: 'Gereonstraße 1, 41747 Viersen' };
const CLOSED = new Set(['COMPLETED', 'CANCELLED', 'STORNIERT', 'DONE']);
const MIN = 60000;
const str = v => (v == null ? '' : String(v)).trim();
const num = v => (v === '' || v == null ? NaN : Number(v));

// PLZ + Ort des Restaurants: Ersatz, wenn die Bestellung (z. B. Plattform) keine PLZ/keinen Ort mitliefert
const DEFAULT_CITY = '41747 Viersen';
const hasPlz = v => /\b\d{5}\b/.test(str(v));
function plzAssumed(o) {
  const d = o.delivery || {};
  const street = str(d.address) || [str(d.street), str(d.house || d.houseNumber)].filter(Boolean).join(' ');
  return !!street && !str(d.postal || d.postalCode) && !str(d.city) && !hasPlz(street);
}
function addressOf(o) {
  const d = o.delivery || {};
  const street = str(d.address) || [str(d.street), str(d.house || d.houseNumber)].filter(Boolean).join(' ');
  let city = [str(d.postal || d.postalCode), str(d.city)].filter(Boolean).join(' ');
  if (!street) return '';
  if (!city && !hasPlz(street)) city = DEFAULT_CITY;
  return [street, city, 'Deutschland'].filter(Boolean).join(', ');
}
const addressKey = a => str(a).toLowerCase().replace(/\s+/g, ' ').replace(/str\.?(\s|,)/g, 'straße$1');

const zoneOf = o => { const d = o.delivery || {}; return str(d.postal || d.postalCode || o.postalCode).slice(0, 5); };

function pointOf(o, cache) {
  const d = o.delivery || {};
  const lat = num(d.lat ?? o.lat), lng = num(d.lng ?? o.lng);
  if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng, zone: zoneOf(o) };
  const hit = cache && cache[addressKey(addressOf(o))];
  return hit && Number.isFinite(hit.lat) ? { lat: hit.lat, lng: hit.lng, zone: zoneOf(o) } : null;
}

const isDelivery = o => str(o.type || o.orderType).toLowerCase() === 'delivery';
const delivered = (o, now = Date.now()) => kitchen.isClosedForOps(o, now);

// طلب انلغى (وما انسلّم قبل): السائق لازم يشوفه "ملغي" وما بيوقّف الجولة. المصحّح (correctedBy) مو إلغاء: الأكل نفسه لسا لازم يوصل.
const isCancelled = o => !!o && !o.deliveredAt && (str(o.status).toUpperCase() === 'CANCELLED' || (str(o.status).toUpperCase() === 'STORNIERT' && !o.correctedBy));
// الجولة خلصت: كل طلب انسلّم أو انلغى (أو ما عاد موجود)
function routeDone(data, route) {
  const known = (route.orderIds || []).map(id => (data.orders || []).find(x => String(x.id) === String(id))).filter(Boolean);
  return known.length > 0 && known.every(o => !!o.deliveredAt || isCancelled(o));
}

function shopOf(data) {
  const s = (data.settings && data.settings.restaurantLocation) || {};
  return Number.isFinite(num(s.lat)) && Number.isFinite(num(s.lng)) ? { lat: num(s.lat), lng: num(s.lng) } : { lat: DEFAULT_SHOP.lat, lng: DEFAULT_SHOP.lng };
}

// سواق شغّال هلق: دوامه مفتوح (driver-duty.js، المنسي ما بينحسب). إذا ولا واحد مسجّل، الخطة بتعتبر كل السواقين الفعّالين،
// بس الإرسال الأوتوماتيك بيبعت حصراً للي بـ onDuty.
function activeDrivers(data, now = Date.now()) {
  const drivers = (data.employees || []).filter(e => e.active !== false && str(e.role).toUpperCase() === 'DRIVER');
  const working = drivers.filter(d => duty.onDuty(data, d.id, now));
  return { list: working.length ? working : drivers, assumed: !working.length && drivers.length > 0, onDuty: working.map(d => d.id) };
}

// جولات مو خالصة: مرسلة للسائق (ASSIGNED) أو طالعة (startedAt)
// جولة ما تحرّكت من أكتر من 24 ساعة = منسيّة: بتضل محفوظة، بس ما بتنحسب لا بالتوزيع ولا عند السواق
const ROUTE_MAX_MS = 24 * 60 * MIN;
const routeStale = (r, now) => { const t = Math.max(...[r.updatedAt, r.startedAt, r.createdAt].map(v => Date.parse(v)).filter(Number.isFinite)); return Number.isFinite(t) && now - t > ROUTE_MAX_MS; };
const openRoutes = (data, now = Date.now()) => (data.deliveryRoutes || []).filter(r => !r.completedAt && r.status !== 'CANCELLED' && !routeStale(r, now));

// تفضيلات التوزيع اليدوية: لكل طلب {pin,avoid,hold,urgent,solo} ولكل سائق {paused,maxStops}
const prefsOf = data => { data.dispatchPrefs ??= { orders: {}, drivers: {} }; data.dispatchPrefs.orders ??= {}; data.dispatchPrefs.drivers ??= {}; return data.dispatchPrefs; };
const orderPref = (data, id) => ((data.dispatchPrefs || {}).orders || {})[String(id)] || {};
const driverPref = (data, id) => ((data.dispatchPrefs || {}).drivers || {})[String(id)] || {};

// تقدير وقت المشوار، مضروب بما تعلّمه البرنامج لهالمنطقة بهالوقت (يوم + ساعة). قياسين (dispatchLearning.measure):
// - 'road': الشوارع الحقيقية (road-router.js). بيتفعّل بس إذا platform-trips.relearnOnce أثبت إنه أدق على المشاوير القديمة.
// - 'line' (الافتراضي): خط مستقيم × معامل طرق ÷ سرعة.
// base() = القياس الخام للتعلّم: null إذا العنوان برّا خريطة الشوارع (ما منخلط قياسين). travel() دايماً بترجع رقم.
function travelModel(data, at = Date.now()) {
  const cfg = { ...engine.DEFAULTS, ...((data.settings && data.settings.dispatch) || {}) };
  const m = learning.model(data), slot = learning.slotOf(at);
  const L = data.dispatchLearning || {}, measure = L.measure === 'road' ? 'road' : 'line';
  const line = (a, b) => engine.haversineKm(a, b) * cfg.roadFactor / cfg.speedKmh * 60;
  const onRoad = (a, b) => { const r = roads.get(), x = r && r.route(a, b); return x ? x.min : null; };
  const base = measure === 'road' ? onRoad : line;
  const guess = (a, b) => { const x = base(a, b); return x == null ? line(a, b) * (L.lineFactor || 1) : x * learning.factorFor(m, b && b.zone, slot); };
  // عقل التوزيع بيسأل عن نفس المشوار آلاف المرات: منحسبه مرة وحدة
  const memo = new Map();
  const travel = (a, b) => { let row = memo.get(a); if (!row) memo.set(a, row = new Map()); let x = row.get(b); if (x === undefined) row.set(b, x = guess(a, b)); return x; };
  const km = (a, b) => { const r = measure === 'road' && roads.get(), x = r && r.route(a, b); return x ? x.km : engine.haversineKm(a, b) * cfg.roadFactor; };
  return { cfg, model: m, measure, ready: measure === 'line' || !!roads.get(), base, travel, km };
}

// خط الشوارع لجولة (للعرض على الخريطة). مشوار برّا الخريطة = خط مستقيم. null = ما في خريطة شوارع
function roadPath(points) {
  const r = roads.get(); if (!r || points.length < 2) return null;
  const out = [[points[0].lat, points[0].lng]];
  for (let i = 1; i < points.length; i++) {
    const x = r.route(points[i - 1], points[i], true);
    for (const p of x ? x.path : []) { const q = out[out.length - 1]; if (Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) > 0.0001) out.push(p); }
    out.push([points[i].lat, points[i].lng]);
  }
  return out;
}

function buildInput(data, now = Date.now()) {
  const cache = data.geocodeCache || {};
  const routes = openRoutes(data, now);
  const ordersById = new Map((data.orders || []).map(o => [String(o.id), o]));
  const positions = data.driverPositions || {};
  const busy = new Set(routes.flatMap(r => (r.orderIds || []).map(String)));
  const { list, assumed, onDuty } = activeDrivers(data, now);
  const tm = travelModel(data, now);

  const pausedDrivers = list.filter(e => driverPref(data, e.id).paused).map(e => ({ id: e.id, name: e.name }));
  const drivers = list.filter(e => !driverPref(data, e.id).paused).map(e => {
    const pos = positions[e.id];
    const fresh = pos && Number.isFinite(pos.lat) && now - Date.parse(pos.at || 0) < 10 * MIN;
    const mine = routes.filter(r => r.employeeId === e.id);
    const out = mine.some(r => r.startedAt);
    const remaining = mine.flatMap(r => (r.orderIds || []).map(id => ordersById.get(String(id))).filter(o => o && !delivered(o, now)))
      .map(o => pointOf(o, cache)).filter(Boolean);
    // طالع: من موقعه (أو المحل إذا ما في GPS). مرسلة بس لسا ما طلع: من المحل
    const position = out && fresh ? { lat: pos.lat, lng: pos.lng } : (remaining.length || (fresh && out) ? shopOf(data) : (fresh ? { lat: pos.lat, lng: pos.lng } : null));
    return { id: e.id, name: e.name, position, remainingStops: remaining, out, lastSeenAt: pos ? pos.at : null, maxStops: driverPref(data, e.id).maxStops || 0 };
  });

  const fc = prep.forecast(data, now); // متى كل طلب رح يجهز فعلياً (متعلّم من المطبخ + الطابور)
  const held = [];
  const orders = (data.orders || [])
    .filter(o => isDelivery(o) && !delivered(o, now) && !kitchen.isStale(o, now) && !kitchen.isDraft(o) && !busy.has(String(o.id)))
    .filter(o => { if (orderPref(data, o.id).hold) { held.push(o); return false; } return true; })
    .map(o => {
      const pf = orderPref(data, o.id);
      const p = pointOf(o, cache);
      const kv = kitchen.kitchenView(o, now);
      // Loco (Sides): مطبخها لحالو، فوقت الجهوزية من Sides نفسه (expectedTourStart)
      const locoReady = (/loco/i.test(String(o.brand || o.brandName || '')) || /^SIDES/i.test(String(o.source || ''))) && o.readyAt ? o.readyAt : null;
      const readyAt = o.kitchenStatus === 'READY' || o.kitchenStatus === 'PICKED_UP' ? new Date(now).toISOString() : locoReady || (fc.orders[o.id] ? fc.orders[o.id].readyAt : kv.readyBy);
      return { id: o.id, code: kv.displayCode, lat: p ? p.lat : NaN, lng: p ? p.lng : NaN, zone: zoneOf(o), readyAt, dueAt: pf.urgent ? new Date(now).toISOString() : (o.promisedDueAt || o.dueAt || o.etaAt || null), createdAt: o.createdAt || o.placedAt, pin: pf.pin || '', avoid: pf.avoid || [], solo: !!pf.solo };
    });
  const config = { ...((data.settings && data.settings.dispatch) || {}) };
  if (tm.model.stopMin) config.stopMin = tm.model.stopMin;
  return { now, shop: shopOf(data), drivers, orders, config, travel: tm.travel, learning: { ...tm.model, kitchen: { samples: fc.model.samples, slots: fc.slots, queue: fc.queue } }, assumedDrivers: assumed, onDuty, held, pausedDrivers, allDrivers: list.map(e => ({ id: e.id, name: e.name, paused: !!driverPref(data, e.id).paused, maxStops: driverPref(data, e.id).maxStops || 0 })) };
}

function planFor(data, now = Date.now()) {
  const input = buildInput(data, now);
  const result = engine.plan(input);
  const cache = data.geocodeCache || {};
  const byId = new Map((data.orders || []).map(o => [String(o.id), o]));
  for (const d of result.drivers) for (const t of d.tours) {
    t.googleMapsUrl = engine.googleMapsLink(input.shop, t.stops);
    t.road = roadPath([input.shop, ...t.stops, input.shop]);
    for (const s of t.stops) { const o = byId.get(String(s.orderId)); if (o) { s.address = addressOf(o).replace(/, Deutschland$/, ''); s.name = str((o.delivery || {}).name || o.customerName); s.source = kitchen.kitchenView(o, now).source; } }
  }
  // الجولات المرسلة/الطالعة هلق (للعرض على الخريطة)
  const active = openRoutes(data, now).map(r => ({
    routeId: r.id, driverId: r.employeeId, driverName: r.employeeName || '', startedAt: r.startedAt || null, assignedAt: r.createdAt,
    canEdit: !r.startedAt,
    stops: (r.orderIds || []).map(id => byId.get(String(id))).filter(Boolean).map(o => ({ orderId: o.id, code: kitchen.kitchenView(o, now).displayCode, delivered: delivered(o), address: addressOf(o).replace(/, Deutschland$/, ''), ...(pointOf(o, cache) || {}) })),
  }));
  const positions = Object.entries(data.driverPositions || {}).filter(([id]) => duty.tracked(data, id, now)).map(([id, p]) => ({ driverId: id, ...p }));
  // الطلبات بدون موقع: منعرض رقم الطلب والعنوان، مو الـ id الداخلي
  result.unplaced = result.unplaced.map(u => { const o = byId.get(String(u.id)); return o ? { ...u, code: kitchen.kitchenView(o, now).displayCode, address: addressOf(o).replace(/, Deutschland$/, ''), ...(pointOf(o, cache) || {}) } : u; });
  const heldList = input.held.map(o => ({ orderId: o.id, code: kitchen.kitchenView(o, now).displayCode, name: str((o.delivery || {}).name || o.customerName), address: addressOf(o).replace(/, Deutschland$/, '') }));
  for (const r of active) r.road = roadPath([input.shop, ...r.stops.filter(s => Number.isFinite(s.lat))]);
  const openIds = new Set([...input.orders.map(o => String(o.id)), ...input.held.map(o => String(o.id)), ...active.flatMap(r => r.stops.map(x => String(x.orderId)))]);
  const prefs = { orders: Object.fromEntries(Object.entries((data.dispatchPrefs || {}).orders || {}).filter(([id]) => openIds.has(id))), drivers: (data.dispatchPrefs || {}).drivers || {} };
  return { ...result, shop: input.shop, assumedDrivers: input.assumedDrivers, onDuty: input.onDuty, learning: input.learning, active, positions, held: heldList, pausedDrivers: input.pausedDrivers, allDrivers: input.allDrivers, prefs };
}

const err = (status, message) => Object.assign(new Error(message), { status });

// إرسال جولة لسائق (من الخطة أو يدوي)
function assignRoute(data, { driverId, orderIds, etas }, user, now = new Date().toISOString()) {
  const driver = (data.employees || []).find(e => e.id === driverId && str(e.role).toUpperCase() === 'DRIVER');
  if (!driver) throw err(422, 'السائق غير موجود');
  const ids = (Array.isArray(orderIds) ? orderIds : []).map(String);
  if (!ids.length || ids.length > 8) throw err(422, 'اختر من 1 لـ 8 طلبات');
  const taken = new Set(openRoutes(data, Date.parse(now)).flatMap(r => (r.orderIds || []).map(String)));
  const orders = ids.map(id => (data.orders || []).find(o => String(o.id) === id));
  if (orders.some(o => !o)) throw err(404, 'طلب غير موجود');
  if (orders.some(o => taken.has(String(o.id)))) throw err(409, 'طلب مرسل لسائق تاني');
  if (orders.some(o => !isDelivery(o) || delivered(o))) throw err(409, 'طلب مو توصيل أو مسلّم');
  data.deliveryRoutes ??= [];
  const route = { id: 'route_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), employeeId: driver.id, employeeName: driver.name, orderIds: ids,
    plannedEtas: etas || null, status: 'ASSIGNED', source: 'AUTO_PLAN', createdAt: now, createdBy: user ? user.name : null, startedAt: null, completedAt: null, updatedAt: now };
  data.deliveryRoutes.push(route);
  for (const o of orders) {
    o.deliveryRouteId = route.id; o.assignmentStatus = 'ASSIGNED'; o.driverId = driver.id;
    o.assignment = { driverId: driver.id, driverName: driver.name, roundId: route.id.slice(-4).toUpperCase(), etaAt: etas && etas[String(o.id)] || null };
    o.updatedAt = now;
  }
  return route;
}

// ===== تحكم يدوي: نقل / تبديل / ترتيب (بس للجولات المرسلة اللي لسا ما طلعت) =====
const findOrder = (data, id) => (data.orders || []).find(o => String(o.id) === String(id));
const routeOfOrder = (data, id, now = new Date().toISOString()) => openRoutes(data, Date.parse(now)).find(r => (r.orderIds || []).map(String).includes(String(id)));
function editableRoute(data, orderId, now) {
  const o = findOrder(data, orderId);
  if (!o) throw err(404, 'الطلب غير موجود');
  if (o.deliveredAt || delivered(o)) throw err(409, 'الطلب انسلّم');
  const r = routeOfOrder(data, orderId, now);
  if (!r) throw err(409, 'الطلب مو مرسل لسائق، استعمل التفضيلات');
  if (r.startedAt) throw err(409, 'الجولة طالعة، ما بتتغيّر');
  return { o, r };
}
function driverOf(data, id) {
  const d = (data.employees || []).find(e => e.id === String(id) && str(e.role).toUpperCase() === 'DRIVER' && e.active !== false);
  if (!d) throw err(422, 'السائق غير موجود');
  return d;
}
// ETA تقريبي بعد التعديل: من المحل، بالترتيب
function recomputeEtas(data, route, now) {
  const tm = travelModel(data, now), cache = data.geocodeCache || {}, shop = shopOf(data);
  let t = Date.parse(now) + tm.cfg.handoverMin * MIN, at = shop; const etas = {};
  for (const id of route.orderIds) {
    const o = findOrder(data, id), p = o && !isCancelled(o) && pointOf(o, cache);
    if (p) { t += tm.travel(at, p) * MIN; at = p; }
    etas[String(id)] = new Date(t).toISOString(); t += (tm.model.stopMin || tm.cfg.stopMin) * MIN;
  }
  route.plannedEtas = etas; route.updatedAt = now;
  for (const id of route.orderIds) { const o = findOrder(data, id); if (o) { o.assignment = { ...(o.assignment || {}), etaAt: etas[String(id)] }; o.updatedAt = now; } }
}
function bind(o, route, now) {
  o.deliveryRouteId = route.id; o.assignmentStatus = 'ASSIGNED'; o.driverId = route.employeeId;
  o.assignment = { driverId: route.employeeId, driverName: route.employeeName, roundId: route.id.slice(-4).toUpperCase(), etaAt: null };
  o.updatedAt = now;
}
function dropIfEmpty(route, now) { if (!route.orderIds.length) { route.status = 'CANCELLED'; route.completedAt = now; route.updatedAt = now; } }

// نقل طلب لسائق تاني (لجولته المفتوحة، أو جولة جديدة) — position اختياري (1 = أول محطة)
function moveOrder(data, { orderId, toDriverId, position }, user, now = new Date().toISOString()) {
  const { o, r: from } = editableRoute(data, orderId, now);
  const to = driverOf(data, toDriverId);
  const id = String(o.id);
  let target = openRoutes(data, Date.parse(now)).find(r => r.employeeId === to.id && !r.startedAt);
  if (target && target.id === from.id) { // نفس السائق: بس تغيير ترتيب
    const list = from.orderIds.map(String).filter(x => x !== id), pos = Math.max(1, Math.min(Number(position) || list.length + 1, list.length + 1));
    if (!Number.isFinite(Number(position))) throw err(422, 'هالطلب أصلاً عند هالسائق');
    list.splice(pos - 1, 0, id); from.orderIds = list; recomputeEtas(data, from, now); return { from, to: from };
  }
  if (target && target.orderIds.length >= 8) throw err(409, 'جولة السائق ممتلئة');
  from.orderIds = from.orderIds.map(String).filter(x => x !== id);
  if (!target) {
    data.deliveryRoutes ??= [];
    target = { id: 'route_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), employeeId: to.id, employeeName: to.name, orderIds: [], plannedEtas: null, status: 'ASSIGNED', source: 'MANUAL', createdAt: now, createdBy: user ? user.name : null, startedAt: null, completedAt: null, updatedAt: now };
    data.deliveryRoutes.push(target);
  }
  const pos = Math.max(1, Math.min(Number(position) || target.orderIds.length + 1, target.orderIds.length + 1));
  target.orderIds.splice(pos - 1, 0, id);
  bind(o, target, now);
  recomputeEtas(data, target, now);
  dropIfEmpty(from, now); if (from.orderIds.length) recomputeEtas(data, from, now);
  return { from, to: target };
}

// تبديل طلبين بين سائقين (كل واحد بياخد مكان التاني)
function swapOrders(data, { orderA, orderB }, user, now = new Date().toISOString()) {
  if (String(orderA) === String(orderB)) throw err(422, 'اختر طلبين مختلفين');
  const a = editableRoute(data, orderA, now), b = editableRoute(data, orderB, now);
  if (a.r.id === b.r.id) throw err(422, 'الطلبين عند نفس السائق، استعمل الترتيب');
  const ia = a.r.orderIds.map(String).indexOf(String(a.o.id)), ib = b.r.orderIds.map(String).indexOf(String(b.o.id));
  a.r.orderIds = a.r.orderIds.map(String); b.r.orderIds = b.r.orderIds.map(String);
  a.r.orderIds[ia] = String(b.o.id); b.r.orderIds[ib] = String(a.o.id);
  bind(b.o, a.r, now); bind(a.o, b.r, now);
  recomputeEtas(data, a.r, now); recomputeEtas(data, b.r, now);
  return { a: a.r, b: b.r };
}

// ترتيب محطات جولة بنفسك
function reorderStops(data, { routeId, orderIds }, user, now = new Date().toISOString()) {
  const r = (data.deliveryRoutes || []).find(x => x.id === String(routeId));
  if (!r || r.completedAt || r.status === 'CANCELLED') throw err(404, 'الجولة غير موجودة');
  if (r.startedAt) throw err(409, 'الجولة طالعة، ما بتتغيّر');
  const ids = (Array.isArray(orderIds) ? orderIds : []).map(String), cur = (r.orderIds || []).map(String);
  if (ids.length !== cur.length || new Set(ids).size !== ids.length || !ids.every(x => cur.includes(x))) throw err(422, 'الترتيب لازم يحتوي نفس الطلبات بالضبط');
  r.orderIds = ids; recomputeEtas(data, r, now);
  return r;
}

// تفضيلات طلب: pin (سائق محدد) / avoid (سائقين ممنوعين) / hold (استنى) / urgent (مستعجل) / solo (لحاله)
function setOrderPref(data, { orderId, pin, avoid, hold, urgent, solo, clear }, user, now = new Date().toISOString()) {
  const o = findOrder(data, orderId);
  if (!o || !isDelivery(o)) throw err(404, 'الطلب غير موجود');
  if (o.deliveredAt || delivered(o)) throw err(409, 'الطلب انسلّم');
  const prefs = prefsOf(data), id = String(o.id);
  const cur = { ...(prefs.orders[id] || {}) };
  if (clear) { delete prefs.orders[id]; return {}; }
  if (pin !== undefined) { if (pin) driverOf(data, pin); cur.pin = pin ? String(pin) : ''; }
  if (avoid !== undefined) { if (!Array.isArray(avoid)) throw err(422, 'avoid لازم يكون قائمة'); avoid.forEach(a => driverOf(data, a)); cur.avoid = [...new Set(avoid.map(String))]; }
  if (hold !== undefined) cur.hold = !!hold;
  if (urgent !== undefined) cur.urgent = !!urgent;
  if (solo !== undefined) cur.solo = !!solo;
  if (cur.pin && (cur.avoid || []).includes(cur.pin)) throw err(422, 'ما بينفع تثبّت وتستبعد نفس السائق');
  if (cur.hold && routeOfOrder(data, id, now)) throw err(409, 'الطلب مرسل لسائق. ألغِ الجولة أو انقله أولاً');
  for (const k of ['pin', 'avoid', 'hold', 'urgent', 'solo']) if (!cur[k] || (Array.isArray(cur[k]) && !cur[k].length)) delete cur[k];
  if (Object.keys(cur).length) prefs.orders[id] = cur; else delete prefs.orders[id];
  return prefs.orders[id] || {};
}

// تفضيلات سائق: paused (استراحة، ما ياخد طلبات جديدة) / maxStops (أقصى طلبات بالجولة)
function setDriverPref(data, { driverId, paused, maxStops }, user, now = new Date().toISOString()) {
  const d = driverOf(data, driverId);
  const prefs = prefsOf(data), cur = { ...(prefs.drivers[d.id] || {}) };
  if (paused !== undefined) cur.paused = !!paused;
  if (maxStops !== undefined) {
    if (maxStops === null || maxStops === '' || Number(maxStops) === 0) delete cur.maxStops;
    else { const m = Number(maxStops); if (!Number.isInteger(m) || m < 1 || m > 8) throw err(422, 'الحد الأقصى بين 1 و 8'); cur.maxStops = m; }
  }
  if (!cur.paused) delete cur.paused;
  if (Object.keys(cur).length) prefs.drivers[d.id] = cur; else delete prefs.drivers[d.id];
  return prefs.drivers[d.id] || {};
}

// مين لازم يوصله إشعار بعد عملية توزيع: [{driverId, codes}] (الرقم بس، بدون بيانات الزبون)
function pushTargets(data, type, result, p = {}) {
  const code = id => { const o = findOrder(data, id); return o ? kitchen.kitchenView(o).displayCode : String(id); };
  const out = [];
  if (type === 'DELIVERY_ROUTE_ASSIGNED' && result) out.push({ driverId: result.employeeId, codes: (result.orderIds || []).map(code) });
  else if (type === 'DELIVERY_ORDER_MOVED' && result && result.to && result.from && result.to.id !== result.from.id) out.push({ driverId: result.to.employeeId, codes: [code(p.orderId)] });
  else if (type === 'DELIVERY_ORDERS_SWAPPED' && result) { out.push({ driverId: result.a.employeeId, codes: [code(p.orderB)] }); out.push({ driverId: result.b.employeeId, codes: [code(p.orderA)] }); }
  return out.filter(x => x.driverId && x.codes.length);
}

function routeFor(data, routeId, user) {
  const r = (data.deliveryRoutes || []).find(x => x.id === routeId);
  if (!r) throw err(404, 'الجولة غير موجودة');
  const boss = user && ['OWNER', 'MANAGER', 'CASHIER'].includes(str(user.role).toUpperCase());
  if (!boss && (!user || r.employeeId !== user.id)) throw err(403, 'هالجولة مو إلك');
  return r;
}

function cancelRoute(data, routeId, user, now = new Date().toISOString()) {
  const r = routeFor(data, routeId, user);
  if (r.startedAt) throw err(409, 'الجولة طالعة، ما بتنلغى');
  r.status = 'CANCELLED'; r.completedAt = now; r.updatedAt = now;
  for (const o of data.orders || []) if (o.deliveryRouteId === r.id) { delete o.deliveryRouteId; delete o.driverId; delete o.assignment; o.assignmentStatus = 'UNASSIGNED'; o.updatedAt = now; }
  return r;
}

function startRoute(data, routeId, user, now = new Date().toISOString()) {
  const r = routeFor(data, routeId, user);
  if (r.completedAt) throw err(409, 'الجولة خالصة');
  if (!r.startedAt) { r.startedAt = now; r.status = 'STARTED'; r.updatedAt = now; }
  for (const o of data.orders || []) if (o.deliveryRouteId === r.id && !isCancelled(o)) { o.outAt ??= now; o.liveStage = 'HANDOVER'; o.updatedAt = now; }
  return r;
}

// وقت التسليم الحقيقي لكبسة انحفظت بالموبايل بدون نت: مو بالمستقبل، مو أقدم من 12 ساعة، ومو قبل ما تطلع الجولة
const LATE_MAX_MS = 12 * 60 * MIN;
function deliveredTime(data, orderId, at, now = new Date().toISOString()) {
  const t = Date.parse(str(at)), n = Date.parse(now);
  if (!Number.isFinite(t) || t >= n || n - t > LATE_MAX_MS) return now;
  const o = findOrder(data, orderId), r = o && (data.deliveryRoutes || []).find(x => x.id === o.deliveryRouteId);
  const from = r ? Date.parse(r.startedAt || r.createdAt) : NaN;
  return new Date(Number.isFinite(from) ? Math.max(t, Math.min(from, n)) : t).toISOString();
}

// تسليم طلب: بيتسجّل الوقت والمكان، والبرنامج بيتعلّم من المشوار
function deliverStop(data, orderId, user, pos, now = new Date().toISOString()) {
  const o = (data.orders || []).find(x => String(x.id) === String(orderId));
  if (!o || !o.deliveryRouteId) throw err(404, 'الطلب مو بجولة');
  const r = routeFor(data, o.deliveryRouteId, user);
  if (isCancelled(o)) throw Object.assign(err(409, 'الطلب ملغي'), { code: 'ORDER_CANCELLED' });
  if (!r.startedAt) startRoute(data, r.id, user, now);
  if (o.deliveredAt) return { route: r, order: o, learned: null };
  o.deliveredAt = now; o.liveStage = 'DONE'; o.assignmentStatus = 'DELIVERED'; o.updatedAt = now;
  if (pos && Number.isFinite(pos.lat)) o.deliveredAt_pos = { lat: pos.lat, lng: pos.lng };
  // المشوار: من آخر تسليم بهالجولة (أو من المحل وقت الطلوع) لهون
  const tm = travelModel(data), cache = data.geocodeCache || {};
  const done = (r.orderIds || []).map(id => (data.orders || []).find(x => String(x.id) === String(id))).filter(x => x && x.deliveredAt && x !== o).sort((a, b) => Date.parse(a.deliveredAt) - Date.parse(b.deliveredAt));
  const prev = done[done.length - 1];
  const from = prev ? pointOf(prev, cache) : shopOf(data), to = pointOf(o, cache);
  let learned = null;
  if (from && to) {
    const startT = prev ? Date.parse(prev.deliveredAt) + (tm.model.stopMin || tm.cfg.stopMin) * MIN : Date.parse(r.startedAt) + tm.cfg.handoverMin * MIN;
    const actualMin = (Date.parse(now) - startT) / MIN;
    learned = learning.record(data, { zone: zoneOf(o), estMin: tm.base(from, to), actualMin, km: engine.haversineKm(from, to), driverId: r.employeeId, at: now });
  }
  if (routeDone(data, r)) { r.allDeliveredAt = now; r.updatedAt = now; }
  return { route: r, order: o, learned };
}

// السائق رجع للمحل: بتخلص الجولة وبيتعلّم مشوار الرجعة
function finishRoute(data, routeId, user, now = new Date().toISOString()) {
  const r = routeFor(data, routeId, user);
  if (r.completedAt) return r;
  r.completedAt = now; r.status = 'COMPLETED'; r.updatedAt = now;
  const cache = data.geocodeCache || {};
  const last = (r.orderIds || []).map(id => (data.orders || []).find(x => String(x.id) === String(id))).filter(x => x && x.deliveredAt).sort((a, b) => Date.parse(b.deliveredAt) - Date.parse(a.deliveredAt))[0];
  if (last && pointOf(last, cache)) {
    const tm = travelModel(data);
    learning.record(data, { zone: 'RETURN', estMin: tm.base(pointOf(last, cache), shopOf(data)), actualMin: (Date.parse(now) - Date.parse(last.deliveredAt)) / MIN - (tm.model.stopMin || tm.cfg.stopMin), driverId: r.employeeId, at: now });
  }
  return r;
}

// مدفوع أونلاين؟ (بس هالطلبات بيصير فيها إثبات بالصورة إذا ما حدا فتح)
function paidOnline(o) {
  const method = str((o.payment && o.payment.method) || o.paymentMethod).toUpperCase();
  if (method === 'CASH') return false;
  return method === 'ONLINE' || str(o.paymentStatus).toUpperCase() === 'PAID_ON_PLATFORM' || !!(o.payment && o.payment.paid === true);
}

// شو لازم ياخد السائق من الزبون: PAID (ولا شي) / CASH (dueCents) / UNKNOWN (المنصة ما قالت كيف اندفع)
// المدفوع بالبطاقة عالكاشير بينحسم. الكاش المسجّل عالكاشير ما بينحسم: ممكن يكون السائق هو اللي رح يقبضه.
function driverPayment(data, o) {
  const method = str((o.payment && o.payment.method) || o.paymentMethod).toUpperCase();
  const source = kitchen.sourceOf(o), own = source === 'NARA' && !o.externalOrderCode && !/^SIDES/i.test(str(o.source));
  const gross = own ? grossOf(o) || Number(o.totalCents) || Number(o.amountCents) || 0 : Number(o.cashDueCents) || Number(o.totalCents) || Number(o.amountCents) || grossOf(o);
  const total = Math.max(0, gross - Math.max(0, Number(o.billDiscount && o.billDiscount.amountCents) || 0));
  if (paidOnline(o) || str(o.paymentStatus).toUpperCase() === 'PAID' || (method !== 'CASH' && /^(PAID_ON_PLATFORM|TRANSFER_PAID)$/.test(str(o.externalPaymentStatus).toUpperCase()))) return { state: 'PAID', dueCents: 0, totalCents: total, partPaid: false };
  const card = (data.payments || []).filter(p => p && p.status === 'COMPLETED' && String(p.orderId) === String(o.id))
    .flatMap(p => (Array.isArray(p.paymentLines) && p.paymentLines.length ? p.paymentLines : [{ method: p.method, amountCents: p.amountCents }]))
    .reduce((s, l) => s + (str(l.method).toUpperCase() === 'CARD' ? Number(l.amountCents) || 0 : 0), 0);
  const due = Math.max(0, total - card);
  if (card > 0 && due === 0) return { state: 'PAID', dueCents: 0, totalCents: total, partPaid: false };
  const known = own || source === 'WEB' || method === 'CASH';
  return { state: known ? 'CASH' : 'UNKNOWN', dueCents: due, totalCents: total, partPaid: card > 0 };
}

// مرحلة الطلب من جهة السائق (status تبع الطلب بيحكي عن الدفع، مو عن التسليم)
function driverStage(data, o) {
  if (o.deliveredAt) return 'DELIVERED';
  if (isCancelled(o)) return 'CANCELLED';
  const r = o.deliveryRouteId && (data.deliveryRoutes || []).find(x => x.id === o.deliveryRouteId);
  return r && r.startedAt && r.status !== 'CANCELLED' ? 'OUT' : 'ACCEPTED';
}

// إثبات تسليم بالصورة: الطلب مدفوع أونلاين وما حدا فتح الباب
function proofDelivery(data, orderId, user, { file, pos }, now = new Date().toISOString()) {
  const o = (data.orders || []).find(x => String(x.id) === String(orderId));
  if (!o || !o.deliveryRouteId) throw err(404, 'الطلب مو بجولة');
  routeFor(data, o.deliveryRouteId, user);
  if (isCancelled(o)) throw Object.assign(err(409, 'الطلب ملغي'), { code: 'ORDER_CANCELLED' });
  if (!paidOnline(o)) throw err(409, 'الصورة بس للطلبات المدفوعة أونلاين. طلب الكاش لازم ينسلّم باليد.');
  o.deliveryProof = { file, at: now, by: user ? user.name : null, reason: 'NOT_HANDED_OVER', ...(pos && Number.isFinite(pos.lat) ? { lat: pos.lat, lng: pos.lng } : {}) };
  return deliverStop(data, orderId, user, pos, now);
}

// جولات السائق نفسه (بدون أي مبلغ)
function driverRoutes(data, driverId, now = Date.now()) {
  const cache = data.geocodeCache || {};
  return openRoutes(data, now).filter(r => r.employeeId === driverId).map(r => {
    const stops = (r.orderIds || []).map(id => (data.orders || []).find(o => String(o.id) === String(id))).filter(Boolean).map(o => {
      const d = o.delivery || {}, kv = kitchen.kitchenView(o);
      const pay = driverPayment(data, o), cancelled = isCancelled(o);
      return { orderId: o.id, code: kv.displayCode, source: kv.source, name: kv.customerName, phone: kv.phone, address: kv.address, city: kv.city || (plzAssumed(o) ? DEFAULT_CITY : ''), plzAssumed: plzAssumed(o), floor: kv.floor, canProof: paidOnline(o), proof: !!o.deliveryProof, doorState: o.doorPay ? o.doorPay.status : null,
        notes: kv.notes, notesI18n: require('./note-translate.js').view(o, kv.notes), itemsCount: kv.items.reduce((s, i) => s + i.quantity, 0), cash: pay.state === 'CASH', payCheck: pay.state === 'UNKNOWN', partPaid: pay.partPaid, cancelled, delivered: !!o.deliveredAt, etaAt: o.assignment && o.assignment.etaAt || null, ...(pointOf(o, cache) || {}) };
    });
    return { routeId: r.id, roundId: r.id.slice(-4).toUpperCase(), status: r.status, startedAt: r.startedAt, allDelivered: stops.every(s => s.delivered || s.cancelled), stops,
      // الجولة طالعة: الخريطة من مكان السائق الحالي (مو من المحل)
      googleMapsUrl: engine.googleMapsLink(shopOf(data), stops.filter(s => !s.delivered && !s.cancelled && Number.isFinite(s.lat)), { fromHere: !!r.startedAt }) };
  });
}

// العناوين اللي لسا ما إلها إحداثيات (للطلبات المفتوحة)
function missingAddresses(data, now = Date.now()) {
  const cache = data.geocodeCache || {}, out = new Set();
  for (const o of data.orders || []) {
    if (!isDelivery(o) || delivered(o, now) || kitchen.isStale(o, now) || pointOf(o, cache)) continue;
    const a = addressOf(o); if (a && !(cache[addressKey(a)] && cache[addressKey(a)].failedAt)) out.add(a);
  }
  return [...out];
}

// ===== مسح QR: السائق بيضيف الطلب لجولته بنفسه (حتى لو جولته طالعة: طوارئ) =====
const claimErr = (status, code, extra) => Object.assign(new Error(code), { status, code, ...(extra || {}) });
const normCode = v => str(v).replace(/[\s-]/g, '').toUpperCase();
const SCOOBER_RE = /mca\.scoober\.com\/qr\/?\?ref=([A-Za-z0-9]+)(?:&amp;|&|\\u0026)id=([a-f0-9]{16,64})/i;
const codesOf = o => [o.displayCode, o.externalOrderCode, o.publicReference, o.platformOrderId].map(normCode).filter(Boolean);
const pickOpen = list => list.find(o => !o.deliveredAt && !delivered(o)) || list[0];

// أي نص ممسوح -> الطلب. بنقبل: رابطنا (token=)، رابط Scoober/Lieferando، FLAMO|منصة|كود، أو نص مطابق تماماً لما محفوظ بالطلب
function findOrderByScan(data, text) {
  const t = str(text).slice(0, 600);
  if (!t) return null;
  const orders = data.orders || [];
  const tok = /[?&]token=([^&#\s]+)/.exec(t);
  if (tok) {
    let v = tok[1]; try { v = decodeURIComponent(v); } catch (e) { /* خليه متل ما هو */ }
    const hit = orders.find(o => o.deliveryQrToken && o.deliveryQrToken === v);
    if (hit) return hit;
  }
  const exact = orders.filter(o => t === str(o.deliveryQrUrl) || t === str(o.ownDeliveryQrUrl));
  if (exact.length) return pickOpen(exact);
  const sc = SCOOBER_RE.exec(t);
  if (sc) {
    const ref = sc[1].toUpperCase(), id = sc[2].toLowerCase();
    const byUrl = orders.filter(o => { const m = SCOOBER_RE.exec(str(o.deliveryQrUrl)); return m && m[1].toUpperCase() === ref && m[2].toLowerCase() === id; });
    if (byUrl.length) return pickOpen(byUrl);
    const byRef = orders.filter(o => codesOf(o).includes(normCode(ref)));
    if (byRef.length) return pickOpen(byRef);
  }
  const fl = /^FLAMO\|([^|]*)\|(.+)$/i.exec(t);
  if (fl) {
    const plat = fl[1].trim().toUpperCase(), code = normCode(fl[2]);
    const list = orders.filter(o => codesOf(o).includes(code) && (!plat || [o.platform, o.source].some(x => str(x).toUpperCase() === plat)));
    if (list.length) return pickOpen(list);
  }
  return null;
}

function permutationsOf(arr) {
  if (arr.length <= 1) return [arr.slice()];
  const out = [];
  arr.forEach((x, i) => { for (const p of permutationsOf([...arr.slice(0, i), ...arr.slice(i + 1)])) out.push([x, ...p]); });
  return out;
}

// ترتيب المحطات اللي لسا ما انسلّمت: أقل مجموع أوقات وصول من نقطة البداية (موقع السائق إذا طالع، وإلا المحل). المسلَّم بيضل أول القائمة.
function optimizeOpenStops(data, route, from, now) {
  const cache = data.geocodeCache || {}, tm = travelModel(data, now), shop = shopOf(data);
  const stopMin = tm.model.stopMin || tm.cfg.stopMin;
  const ids = (route.orderIds || []).map(String), ord = ids.map(id => findOrder(data, id));
  const closed = o => !o || !!o.deliveredAt || isCancelled(o);
  const done = ids.filter((id, i) => closed(ord[i])), open = ids.filter((id, i) => !closed(ord[i]));
  const pts = new Map(open.map(id => [id, pointOf(findOrder(data, id), cache)]));
  const known = open.filter(id => pts.get(id)), unknown = open.filter(id => !pts.get(id));
  const start = from && Number.isFinite(Number(from.lat)) && Number.isFinite(Number(from.lng)) ? { lat: Number(from.lat), lng: Number(from.lng) } : shop;
  let best = known;
  if (known.length > 1) {
    const cost = seq => { let at = start, t = 0, sum = 0; for (const id of seq) { t += tm.travel(at, pts.get(id)) + stopMin; sum += t; at = pts.get(id); } return sum; };
    if (known.length <= 6) {
      let bc = Infinity;
      for (const seq of permutationsOf(known)) { const c = cost(seq); if (c < bc) { bc = c; best = seq; } }
    } else { // أكتر من 6: الأقرب فالأقرب
      const left = known.slice(); best = []; let at = start;
      while (left.length) { let k = 0; for (let i = 1; i < left.length; i++) if (tm.travel(at, pts.get(left[i])) < tm.travel(at, pts.get(left[k]))) k = i; const id = left.splice(k, 1)[0]; best.push(id); at = pts.get(id); }
    }
  }
  route.orderIds = [...done, ...best, ...unknown];
  let t = Date.parse(now) + (route.startedAt ? 0 : tm.cfg.handoverMin * MIN), at = start;
  const etas = {};
  for (const id of best) { t += tm.travel(at, pts.get(id)) * MIN; etas[id] = new Date(t).toISOString(); t += stopMin * MIN; at = pts.get(id); }
  route.plannedEtas = { ...(route.plannedEtas || {}), ...etas }; route.updatedAt = now;
  for (const id of best) { const o = findOrder(data, id); if (o) { o.assignment = { ...(o.assignment || {}), etaAt: etas[id] }; o.updatedAt = now; } }
  return route;
}

// السائق مسح QR: الطلب بينضاف لجولته المفتوحة (أو جولة جديدة) وبتنرتّب المحطات الباقية من موقعه
function claimByScan(data, { code, pos }, user, now = new Date().toISOString()) {
  const me = user && (data.employees || []).find(e => e.id === user.id && str(e.role).toUpperCase() === 'DRIVER' && e.active !== false);
  if (!me) throw claimErr(403, 'DRIVERS_ONLY');
  const o = findOrderByScan(data, code);
  if (!o) throw claimErr(404, 'NOT_FOUND');
  const orderCode = kitchen.kitchenView(o).displayCode, id = String(o.id);
  if (!isDelivery(o)) throw claimErr(409, 'NOT_DELIVERY', { orderCode });
  if (o.deliveredAt || delivered(o, Date.parse(now))) throw claimErr(409, 'DELIVERED', { orderCode });
  const cur = routeOfOrder(data, id, now);
  if (cur && cur.employeeId === me.id) return { already: true, orderId: o.id, code: orderCode, routeId: cur.id, stops: cur.orderIds.length };
  if (cur) throw claimErr(409, 'TAKEN', { orderCode, driverName: cur.employeeName || '' });
  let route = openRoutes(data, Date.parse(now)).filter(r => r.employeeId === me.id && !routeDone(data, r)).pop();
  if (route && (route.orderIds || []).length >= 8) throw claimErr(409, 'FULL', { orderCode });
  if (!route) {
    data.deliveryRoutes ??= [];
    route = { id: 'route_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), employeeId: me.id, employeeName: me.name, orderIds: [], plannedEtas: null, status: 'ASSIGNED', source: 'SCAN', createdAt: now, createdBy: me.name, startedAt: null, completedAt: null, updatedAt: now };
    data.deliveryRoutes.push(route);
  }
  route.orderIds.push(id);
  bind(o, route, now);
  if (route.startedAt) { o.outAt ??= now; o.liveStage = 'HANDOVER'; } // الجولة طالعة: الطلب طالع معه
  const prefs = (data.dispatchPrefs || {}).orders; if (prefs) delete prefs[id];
  optimizeOpenStops(data, route, route.startedAt ? pos : null, now);
  return { already: false, orderId: o.id, code: orderCode, routeId: route.id, started: !!route.startedAt, stops: route.orderIds.length, order: route.orderIds.map(String).indexOf(id) + 1 };
}

// Nominatim: مجاني، طلب واحد بالثانية، ولازم اسم برنامج واضح
async function geocode(address, fetchImpl = fetch) {
  const url = 'https://nominatim.openstreetmap.org/search?' + new URLSearchParams({ q: address, format: 'json', limit: '1', countrycodes: 'de', viewbox: '6.05,51.55,6.75,50.95' });
  const r = await fetchImpl(url, { headers: { 'User-Agent': 'NARA-Viersen/1.0 (restaurant delivery planner)', 'Accept-Language': 'de' } });
  if (!r.ok) throw new Error('geocode ' + r.status);
  const j = await r.json();
  if (!Array.isArray(j) || !j.length) return null;
  return { lat: Number(j[0].lat), lng: Number(j[0].lon) };
}

module.exports = { openRoutes, isCancelled, routeDone, deliveredTime, driverPayment, driverStage, DEFAULT_CITY, plzAssumed, DEFAULT_SHOP, shopOf, addressOf, addressKey, pointOf, buildInput, planFor, missingAddresses, geocode, activeDrivers, assignRoute, pushTargets, moveOrder, swapOrders, reorderStops, setOrderPref, setDriverPref, cancelRoute, startRoute, deliverStop, finishRoute, driverRoutes, travelModel, paidOnline, proofDelivery, findOrderByScan, claimByScan };
