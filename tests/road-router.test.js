'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), zlib = require('node:zlib');
const R = require('../road-router.js'), S = require('../dispatch-service.js'), T = require('../platform-trips.js'), E = require('../dispatch-engine.js'), Q = require('../delivery-quote.js');

const SHOP = S.shopOf({});
const realGet = R.get;
const withRoads = (get, fn) => { R.get = get; try { return fn(); } finally { R.get = realGet; } };
const near = (a, b, d) => assert.ok(Math.abs(a - b) <= d, a + ' ≈ ' + b);

// خريطة صغيرة: A(غرب) ─ B(شرق) شارع رئيسي اتجاه واحد لـ B، والرجعة بس عن طريق C بالشمال
const at = (x, y) => ({ lat: 51.25 + y * 0.01, lng: 6.39 + x * 0.01 });
async function tiny(ways, shop = at(0, 0)) {
  const { buildRoadMap } = await import('../scripts/build-road-map.mjs');
  const P = { A: at(0, 0), B: at(1, 0), C: at(0.5, 1), D: at(0.5, 0) };
  const ids = { A: 1, B: 2, C: 3, D: 4 };
  const elements = [...Object.entries(P).map(([k, p]) => ({ type: 'node', id: ids[k], lat: p.lat, lon: p.lng })), ...ways.map((w, i) => ({ type: 'way', id: 100 + i, nodes: [...w.n].map(k => ids[k]), tags: { highway: 'residential', ...w.t } }))];
  return R.createRouter(buildRoadMap({ elements }, { shop }));
}

test('one-way street: there directly, back around the block', async () => {
  const r = await tiny([{ n: 'ADB', t: { oneway: 'yes' } }, { n: 'BC' }, { n: 'CA' }]);
  const go = r.route(at(0, 0), at(1, 0)), back = r.route(at(1, 0), at(0, 0), true);
  near(go.km, 0.696, 0.02);
  assert.ok(back.km > 2, 'detour ' + back.km);
  assert.ok(back.path.some(p => p[0] > 51.258), 'path really goes over C');
  // على نفس الشارع، بعكس الاتجاه: لازم يلف
  assert.ok(r.route(at(0.8, 0), at(0.2, 0)).km > 2);
  near(r.route(at(0.2, 0), at(0.8, 0)).km, 0.418, 0.02);
});

test('fastest is not shortest, forbidden roads are out, Anlieger only as destination', async () => {
  const slow = await tiny([{ n: 'ADB', t: { highway: 'living_street' } }, { n: 'AC', t: { highway: 'primary', maxspeed: '100' } }, { n: 'CB', t: { highway: 'primary', maxspeed: '100' } }]);
  assert.ok(slow.route(at(0, 0), at(1, 0)).km > 2, 'fast road although longer');
  const priv = await tiny([{ n: 'ADB', t: { access: 'private' } }, { n: 'AC' }, { n: 'CB' }]);
  assert.ok(priv.route(at(0, 0), at(1, 0)).km > 2);
  const dest = await tiny([{ n: 'ADB', t: { motor_vehicle: 'destination' } }, { n: 'AC', t: { highway: 'primary' } }, { n: 'CB', t: { highway: 'primary' } }]);
  assert.ok(dest.route(at(0, 0), at(1, 0)).km > 2, 'no shortcut');
  near(dest.route(at(0, 0), at(0.4, 0)).km, 0.278, 0.02);
});

test('real map: Süchteln by road, path from door to door; outside or damaged map = null', () => {
  const r = R.get(); assert.ok(r, 'map file is part of the repo');
  const suechteln = { lat: 51.2846, lng: 6.3818 }, x = r.route(SHOP, suechteln, true);
  assert.ok(x.km > E.haversineKm(SHOP, suechteln) && x.km < 8, 'km ' + x.km);
  assert.ok(x.min > 6 && x.min < 15, 'min ' + x.min);
  assert.ok(E.haversineKm(SHOP, { lat: x.path[0][0], lng: x.path[0][1] }) < 0.1);
  assert.ok(E.haversineKm(suechteln, { lat: x.path.at(-1)[0], lng: x.path.at(-1)[1] }) < 0.1);
  let len = 0; for (let i = 1; i < x.path.length; i++) len += E.haversineKm({ lat: x.path[i - 1][0], lng: x.path[i - 1][1] }, { lat: x.path[i][0], lng: x.path[i][1] });
  near(len, x.km, 0.1); // الخط المرسوم = المسافة المحسوبة
  assert.equal(r.route(SHOP, { lat: 51.2277, lng: 6.7735 }), null, 'Düsseldorf');
  assert.equal(r.route(SHOP, { lat: NaN, lng: 6 }), null);
  const f = path.join(os.tmpdir(), 'roads-' + process.pid + '.gz'), warn = console.warn; console.warn = () => {};
  try {
    assert.equal(R.load(f), null, 'missing');
    fs.writeFileSync(f, 'kaputt'); assert.equal(R.load(f), null, 'broken');
    fs.writeFileSync(f, zlib.gzipSync('{"nodes":[],"edges":[]}')); assert.equal(R.load(f), null, 'empty');
  } finally { console.warn = warn; fs.rmSync(f, { force: true }); }
});

// عناوين عشوائية ثابتة (مو زباين) موزّعة على Viersen
let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
const points = n => { const out = []; while (out.length < n) { const p = { lat: 51.235 + rnd() * 0.055, lng: 6.345 + rnd() * 0.07 }, x = R.get().route(SHOP, p); if (x && x.min > 2.5) out.push(p); } return out; };
const PTS = points(60);
const base = Date.parse('2026-11-02T11:00:00Z'), iso = ms => new Date(ms).toISOString();
// مشوار كل ساعتين، وقته الحقيقي من minutes()
const trips = (n, minutes) => Array.from({ length: n }, (_, i) => { const p = PTS[i % PTS.length], t = base + i * 7200000; return { id: 't' + i, source: 'LIEFERANDO', type: 'delivery', courierName: 'A', platformPickupAt: iso(t), platformDeliveredAt: iso(t + minutes(p) * 60000), delivery: { ...p, postal: '41747' } }; });
const LATER = base + 400 * 7200000;

test('roads are switched on only when they predict our own trips better', () => {
  const roadTrips = { orders: trips(200, p => R.get().route(SHOP, p).min * 1.4) };
  const a = T.relearnOnce(roadTrips, roadTrips.orders, LATER);
  assert.equal(a.measure, 'road');
  assert.ok(a.test.roadErrorMin < 0.2 && a.test.roadErrorMin < a.test.lineErrorMin, JSON.stringify(a.test));
  assert.equal(S.travelModel(roadTrips, base).measure, 'road');
  near(S.travelModel(roadTrips, base).travel(SHOP, { ...PTS[0], zone: '41747' }), R.get().route(SHOP, PTS[0]).min * 1.4, 0.3);
  assert.equal(T.relearnOnce(roadTrips, roadTrips.orders, LATER), null, 'only once per map');
  assert.equal(T.learn(roadTrips, LATER).learned, 0, 'nothing twice');

  const lineModel = S.travelModel({}), lineTrips = { orders: trips(200, p => lineModel.base(SHOP, p) * 1.4 + 1) };
  const b = T.relearnOnce(lineTrips, lineTrips.orders, LATER);
  assert.equal(b.measure, 'line', JSON.stringify(b.test));
  assert.equal(S.travelModel(lineTrips).measure, 'line');

  const few = { orders: trips(40, p => R.get().route(SHOP, p).min) };
  assert.equal(T.relearnOnce(few, few.orders, LATER).measure, 'line', 'too few trips to decide');
  assert.equal(T.relearnOnce(few, few.orders, LATER), null);
});

test('system that already relearned (step 1) is measured again, old and new samples are never mixed', () => {
  const data = { orders: trips(200, p => R.get().route(SHOP, p).min * 1.4) };
  withRoads(() => null, () => assert.equal(T.relearnOnce(data, data.orders, LATER).measure, 'line'));
  data.dispatchLearning.samples.push({ zone: '41747', ratio: 2.9, estMin: 1, actualMin: 2.9, driverId: 'd1', at: iso(base) });
  let asked = 0; const r = T.relearnOnce(data, () => { asked++; return data.orders; }, LATER);
  assert.equal(r.measure, 'road'); assert.equal(r.total, 200); assert.equal(asked, 1);
  assert.ok(!data.dispatchLearning.samples.some(s => s.ratio === 2.9));
  T.relearnOnce(data, () => { asked++; return []; }, LATER); assert.equal(asked, 1, 'archive is not read again');
  data.settings = { restaurantLocation: { lat: 51.2530, lng: 6.3950 } };
  assert.equal(T.relearnOnce(data, data.orders, LATER).total, 200, 'shop position corrected: measured again');
  assert.equal(T.relearnOnce(data, data.orders, LATER), null);
});

test('address outside the map or map file gone: planning goes on, nothing wrong is learned', () => {
  const data = { orders: trips(200, p => R.get().route(SHOP, p).min * 1.4) };
  T.relearnOnce(data, data.orders, LATER);
  const far = { lat: 51.2277, lng: 6.7735, zone: '40213' }, tm = S.travelModel(data);
  assert.equal(tm.base(SHOP, far), null);
  assert.ok(tm.travel(SHOP, far) > 30 && Number.isFinite(tm.km(SHOP, far)));
  const fresh = { ...trips(1, () => 9)[0], id: 'new', platformPickupAt: iso(LATER), platformDeliveredAt: iso(LATER + 9 * 60000) };
  data.orders.push(fresh);
  withRoads(() => null, () => {
    assert.ok(S.travelModel(data).travel(SHOP, PTS[0]) > 1);
    assert.equal(T.learn(data, LATER + 4 * 3600000).learned, 0);
    assert.equal(data.dispatchLearning.platformSeen.new, undefined, 'kept for later');
    assert.equal(S.planFor({ ...data, settings: {}, employees: [{ id: 'd1', role: 'DRIVER', active: true }], orders: [] }).ok, true);
  });
  assert.equal(T.learn(data, LATER + 4 * 3600000).learned, 1);
});

test('plan with 15 orders and 3 drivers stays under a second and brings the street line for the map', () => {
  const data = { orders: trips(200, p => R.get().route(SHOP, p).min * 1.4), settings: {}, employees: ['a', 'b', 'c'].map(id => ({ id, name: id, role: 'DRIVER', active: true })) };
  T.relearnOnce(data, data.orders, LATER);
  const now = LATER;
  data.orders = points(15).map((p, i) => ({ id: 'o' + i, type: 'delivery', status: 'OPEN', kitchenStatus: 'READY', createdAt: iso(now - i * 60000), delivery: { ...p, postal: '41747' }, cart: [{ name: 'Burger', quantity: 1 }] }));
  // وقت المعالج، مو الساعة: كمبيوتر مضغوط ما لازم يسقّط الاختبار
  const c0 = process.cpuUsage(), plan = S.planFor(data, now), cpu = process.cpuUsage(c0), ms = (cpu.user + cpu.system) / 1000;
  assert.equal(plan.assignments.length, 15);
  assert.ok(ms < 1000, 'took ' + Math.round(ms) + ' ms');
  const tour = plan.drivers.find(d => d.tours.length).tours[0];
  assert.ok(tour.road.length > tour.stops.length + 2);
  assert.deepEqual(tour.road[0], [SHOP.lat, SHOP.lng]);
  assert.ok(Q.quote(data, data.orders[0], now).km > 0);
});

test('the map page no longer sends customer positions to an outside routing server', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'dispatch.html'), 'utf8');
  assert.ok(!/project-osrm/.test(html));
  assert.ok(/road:tt\.road/.test(html) && /road:r\.road/.test(html));
  assert.ok(/OpenStreetMap/.test(html), 'attribution');
});