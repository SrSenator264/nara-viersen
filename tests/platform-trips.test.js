'use strict';
const test = require('node:test');
const assert = require('node:assert');
const T = require('../platform-trips.js');

const base = Date.parse('2026-10-10T18:00:00Z');
const at = m => new Date(base + m * 60000).toISOString();
const ord = (id, lat, lng, pu, dl, who = 'Motaz F.') => ({ id, source: 'LIEFERANDO', type: 'delivery', courierName: who, platformPickupAt: at(pu), platformDeliveredAt: dl == null ? null : at(dl), delivery: { lat, lng, postal: '41749' } });

test('only real times are taken from Lieferando JSON', () => {
  assert.deepEqual(T.timesFromLieferando({ status: 'kitchen', delivery_service_pickup_time: '2026-10-10T18:00:00Z', delivery_service_delivery_time: '2026-10-10T18:30:00Z', couriers: [] }), { platformPickupAt: null, platformDeliveredAt: null, courierName: '' });
  const r = T.timesFromLieferando({ status: 'delivered', delivery_service_pickup_time: '2026-10-10T18:00:00Z', delivery_service_delivery_time: '2026-10-10T18:12:00Z', couriers: [{ full_name: 'M O.' }] });
  assert.equal(r.platformDeliveredAt, '2026-10-10T18:12:00.000Z');
  assert.equal(r.courierName, 'M O.');
});

test('a tour of two orders learns shop→first and first→second', () => {
  const data = { orders: [ord('a', 51.27, 6.39, 0, 8), ord('b', 51.28, 6.37, 1, 17)] };
  const r = T.learn(data, base + 3600000);
  assert.equal(r.learned, 2);
  const s = data.dispatchLearning.samples;
  assert.equal(s[0].actualMin, 8);
  assert.equal(s[1].actualMin, 6); // 17 - 8 - 3 Minuten Übergabe
  assert.equal(T.learn(data, base + 3600000).learned, 0, 'nothing learned twice');
});

test('taps pressed together or forgotten are skipped', () => {
  const data = { orders: [ord('x', 51.27, 6.39, 0, 0.1), ord('y', 51.27, 6.39, 20, 90, 'Guest')] };
  const r = T.learn(data, base + 4 * 3600000);
  assert.equal(r.learned, 0);
  assert.equal(r.skipped, 2);
});

test('an unfinished tour waits; orders without position wait for geocoding', () => {
  const data = { orders: [ord('w', 51.27, 6.39, 0, null)] };
  assert.equal(T.learn(data, base + 600000).waiting, 1);
  const d2 = { orders: [{ ...ord('n', null, null, 0, 9), delivery: { address: 'Hauptstraße 5', postal: '41747', city: 'Viersen' } }] };
  assert.equal(T.learn(d2, base + 3600000).missingPos, 1);
  assert.deepEqual(T.missingAddresses(d2), ['Hauptstraße 5, 41747 Viersen, Deutschland']);
});

test('relearn once from old orders + archive: nothing twice, own driver trips stay', () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), OA = require('../order-archive.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'trips-')), roads = require('../road-router.js'), get = roads.get; roads.get = () => null; // القياس القديم (الشوارع إلها road-router.test.js)
  try {
    const all = Array.from({ length: 500 }, (_, i) => ord('o' + i, 51.27, 6.39, i * 60, i * 60 + 10));
    // أول 100 بالأرشيف، وواحد منهم (o99) لسا بالمكانين
    fs.writeFileSync(path.join(dir, '2026-10.json'), JSON.stringify({ orders: all.slice(0, 100) }));
    const data = { orders: all.slice(0) };
    const later = base + 600 * 3600000;
    assert.equal(T.learn(data, later).learned, 500);
    data.orders = all.slice(99);
    // متل الداتا القديمة: آخر 400 بس، بدون خانات ولا عدد كلي، ومعها مشوار من تطبيقنا
    const L0 = data.dispatchLearning;
    const own = { zone: '41749', ratio: 1.2, estMin: 5, actualMin: 6, km: 1, driverId: 'd1', at: at(5) };
    data.dispatchLearning = { samples: [...L0.samples.slice(1), own], platformSeen: L0.platformSeen, platformLearned: 500 };
    const r = T.relearnOnce(data, OA.withArchive(data, dir).orders, later);
    assert.equal(r.learned, 500);
    assert.equal(r.total, 501);
    assert.equal(data.dispatchLearning.total, 501);
    assert.equal(data.dispatchLearning.samples.length, 400);
    assert.equal(T.relearnOnce(data, OA.withArchive(data, dir).orders, later), null, 'only once');
    assert.equal(T.learn(data, later).learned, 0, 'normal learning adds nothing again');
    assert.equal(data.dispatchLearning.total, 501);
  } finally { roads.get = get; fs.rmSync(dir, { recursive: true, force: true }); }
});

test('relearn keeps old trips whose order is gone, and does nothing on an empty system', () => {
  const gone = { zone: '41749', ratio: 1.1, driverId: 'LIEFERANDO:Motaz F.', at: at(-500) };
  const data = { orders: [ord('a', 51.27, 6.39, 0, 8)], dispatchLearning: { samples: [gone] } };
  assert.equal(T.relearnOnce(data, data.orders, base + 4 * 3600000).total, 2);
  assert.deepEqual(data.dispatchLearning.samples[0], gone);
  const empty = { orders: [] };
  assert.equal(T.relearnOnce(empty, [], base), null);
  assert.deepEqual(empty, { orders: [] });
});
