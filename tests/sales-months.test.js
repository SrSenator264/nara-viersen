'use strict';
// sales.html: Verkäufe sind nach Monat (Geschäftstag) gruppiert; nur offene Monate werden gezeichnet.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.join(__dirname, '..'), bizDay = require('../business-day.js');
const html = fs.readFileSync(path.join(root, 'sales.html'), 'utf8');
const code = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).join('\n');

function load(orders, lang = 'de-DE') {
  const els = new Map();
  const el = s => { if (!els.has(s)) els.set(s, { style: {}, dataset: {}, value: '', textContent: '', innerHTML: '', addEventListener() {}, close() {}, showModal() {}, focus() {} }); return els.get(s); };
  const FT = { t: (k, p) => k + (p ? JSON.stringify(p) : ''), init() {}, locale: () => lang };
  const ctx = { console, FT, window: { NARA_DAY: bizDay }, NARA_DAY: bizDay, fetch: () => new Promise(() => {}), location: {}, document: { querySelector: el, querySelectorAll: () => [] } };
  vm.createContext(ctx);
  vm.runInContext(code + '\n;globalThis.__api={state,buildRows,filtered,groupByMonth,monthOf,monthName,toggleMonth,render};', ctx);
  const api = ctx.__api;
  const setOrders = list => { api.state.data = { orders: list }; api.state.rows = api.buildRows(api.state.data); api.render(); };
  setOrders(orders);
  const list = () => el('#sales-list').innerHTML;
  return { api, el, setOrders, list, months: () => [...list().matchAll(/data-month="([^"]*)" aria-expanded="(\w+)"/g)].map(m => [m[1], m[2] === 'true']), rowCount: () => (list().match(/class="sale-row"/g) || []).length };
}
const sale = (id, at, cents = 1000, extra = {}) => ({ id, displayCode: id, status: 'COMPLETED', source: 'LIEFERANDO', completedAt: at, totalCents: cents, ...extra });
const BASE = [
  sale('D1', '2026-12-10T18:00:00Z', 1500), sale('D2', '2026-12-02T18:00:00Z', 2500),
  sale('N1', '2026-12-01T00:30:00Z', 700),                                   // 01.12. 01:30 Uhr → Geschäftstag 30.11.
  sale('N2', '2026-11-15T18:00:00Z', 900), sale('N3', '2026-11-14T18:00:00Z', 5000, { status: 'STORNIERT' }),
  sale('O1', '2025-12-20T18:00:00Z', 300),
];

test('Summen der Monate = Gesamtsumme; Storno zählt nicht mit, bleibt aber in der Liste', () => {
  const { api, el } = load(BASE), g = api.groupByMonth(api.filtered());
  assert.deepEqual([...g].map(x => [x.key, x.count, x.cents, x.voided]), [['2026-12', 2, 4000, 0], ['2026-11', 2, 1600, 1], ['2025-12', 1, 300, 0]]);
  assert.equal(g.reduce((s, x) => s + x.cents, 0), 5900);
  assert.equal(el('#total').textContent, '59.00 €'); assert.equal(g.reduce((s, x) => s + x.rows.length, 0), BASE.length);
});

test('Start: nur der neueste Monat ist offen, geschlossene Monate werden nicht gezeichnet; Klick klappt auf und zu', () => {
  const t = load(BASE);
  assert.deepEqual(t.months(), [['2026-12', true], ['2026-11', false], ['2025-12', false]]);
  assert.equal(t.rowCount(), 2); assert.ok(!t.list().includes('N2'));
  t.api.toggleMonth('2026-11'); assert.equal(t.rowCount(), 5); assert.ok(t.list().includes('N3'));
  t.api.toggleMonth('2026-12'); assert.deepEqual(t.months().map(m => m[1]), [false, true, false]);
  t.api.toggleMonth('2026-11'); assert.equal(t.rowCount(), 0);               // alles zu ist erlaubt
});

test('Aktualisieren behält die Auswahl; data-i zeigt auf den richtigen Verkauf', () => {
  const t = load(BASE); t.api.toggleMonth('2026-11');
  t.setOrders([sale('D3', '2026-12-11T18:00:00Z'), ...BASE]);
  assert.deepEqual(t.months().map(m => m[1]), [true, true, false]);
  for (const m of t.list().matchAll(/data-i="(\d+)"><td>.*?<\/td><td>(\w+)/g)) assert.equal(t.api.state.rows[Number(m[1])].id, m[2]);
});

test('Suche geht über alle Monate, Treffer sind offen; danach gilt wieder die alte Auswahl', () => {
  const t = load(BASE);
  t.el('#query').value = 'o1'; t.api.render();
  assert.deepEqual(t.months(), [['2025-12', true]]); assert.equal(t.rowCount(), 1);
  t.api.toggleMonth('2025-12'); assert.equal(t.rowCount(), 0);
  t.el('#query').value = ''; t.api.render(); assert.deepEqual(t.months().map(m => m[1]), [true, false, false]);
  t.api.state.applied = { from: '2026-11-30', to: '2026-11-30' }; t.api.render();
  assert.deepEqual(t.months(), [['2026-11', true]]); assert.ok(t.list().includes('N1'));
  t.el('#query').value = 'gibtsnicht'; t.api.render(); assert.ok(t.list().includes('none') && !t.list().includes('month-btn'));
});

test('Suche: bis 100 Treffer alles offen, ab 101 alles zu', () => {
  const many = n => Array.from({ length: n }, (_, i) => sale('X' + i, i % 2 ? '2026-12-05T18:00:00Z' : '2026-11-05T18:00:00Z'));
  for (const [n, rows] of [[100, 100], [101, 0]]) { const t = load(many(n)); t.el('#query').value = 'lieferando'; t.api.render(); assert.equal(t.rowCount(), rows, String(n)); assert.equal(t.months().length, 2); }
});

test('ohne gültiges Datum: eigene Gruppe am Ende, nichts geht verloren', () => {
  const t = load([sale('Z1', undefined), sale('Z2', 'kaputt'), ...BASE]);
  assert.deepEqual(t.months().map(m => m[0]), ['2026-12', '2026-11', '2025-12', '']);
  t.api.toggleMonth(''); assert.ok(t.list().includes('Z1') && t.list().includes('Z2') && t.list().includes('noDate'));
});

test('Monatsname folgt der Sprache', () => {
  assert.equal(load(BASE, 'de-DE').api.monthName('2026-12'), 'Dezember 2026');
  assert.equal(load(BASE, 'en-GB').api.monthName('2026-12'), 'December 2026');
  assert.match(load(BASE, 'ar').api.monthName('2026-12'), /ديسمبر/);
});
