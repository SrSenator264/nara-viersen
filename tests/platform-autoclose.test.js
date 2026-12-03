'use strict';
// 03:30 Uhr (Berlin): alles, was von davor noch offen ist, wird automatisch «fertig» (DONE).
const test = require('node:test'), assert = require('node:assert/strict');
const PA = require('../platform-accept.js');
const o = (id, source, placedAt, x = {}) => ({ id, displayCode: id, source, placedAt, status: 'OPEN', cart: [], ...x });

test('nach 03:30 Berlin: offene Plattform-Bestellungen von davor → DONE; Lieferando bekommt «delivered»; vorher nichts', () => {
  PA.reset();
  const mk = () => ({ orders: [
    o('lief', 'LIEFERANDO', '2026-12-02T21:00:00Z'),
    o('uberWait', 'UBER_EATS', '2026-12-02T22:10:00Z', { acceptState: 'PENDING' }),
    o('liefWait', 'LIEFERANDO', '2026-12-02T22:20:00Z', { acceptState: 'PENDING' }),
    o('sides', 'SIDES', '2026-12-02T21:45:00Z', { liveStage: 'HANDOVER' }),
    o('done', 'SIDES', '2026-12-02T20:00:00Z', { status: 'COMPLETED' }),
    o('cancel', 'UBER_EATS', '2026-12-02T20:00:00Z', { status: 'CANCELLED' }),
    o('kasse', 'POS', '2026-12-02T20:00:00Z'),
    o('neu', 'LIEFERANDO', '2026-12-03T02:40:00Z'),   // 03:40 Berlin, nach dem Schnitt
  ] });
  const before = mk();
  assert.deepEqual(PA.autoClose(before, Date.parse('2026-12-03T02:20:00Z')), [], '03:20 Berlin → noch nichts');
  const d = mk(), now = Date.parse('2026-12-03T02:45:00Z'); // 03:45 Berlin
  assert.deepEqual(PA.autoCloseDue(d, now).map(x => x.id), ['lief', 'uberWait', 'sides']);
  assert.deepEqual(PA.autoClose(d, now), ['lief', 'uberWait', 'sides']);
  const by = id => d.orders.find(x => x.id === id);
  for (const id of ['lief', 'uberWait', 'sides']) { assert.equal(by(id).status, 'COMPLETED'); assert.equal(PA.stageOf(by(id)), 'DONE'); assert.ok(by(id).autoClosedAt); }
  assert.equal(PA.stageOf(by('liefWait')), 'WAIT', 'Lieferando ohne Annahme bleibt');
  assert.deepEqual(['cancel', 'kasse', 'neu'].map(id => by(id).status), ['CANCELLED', 'OPEN', 'OPEN']);
  assert.deepEqual(PA.claim('LIEFERANDO', '', now).map(c => [c.orderId, c.status]), [['lief', 'delivered']]);
  assert.deepEqual(PA.autoClose(d, now + 60000), [], 'nur einmal');
});