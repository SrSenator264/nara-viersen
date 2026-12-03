'use strict';
// Verbrauch nach Regeln: «3 für 2»-Angebote → 3 Loco-Brötchen, Loco-Soßen als Position oder Option, einmal je Bestellung.
const test = require('node:test'), assert = require('node:assert/strict');
const SR = require('../stock-rules.js');

const RULES = [
  { id: 'r_bun', label: 'Loco Bun', target: 'item', match: '3 für 2', exclude: 'hot dog', perUnit: 3, inventoryItemId: 'i_bun' },
  { id: 'r_cheese', label: 'Loco Cheese Sauce', target: 'both', match: 'cheese sauce|cheesesauce', exclude: 'chilli|chili|garlic|knoblauch', perUnit: 1, inventoryItemId: 'i_cheese' },
  { id: 'r_truffle', label: 'Loco Truffle Mayo', target: 'both', match: 'truffle mayo|truffel mayo', perUnit: 1, inventoryItemId: 'i_truffle' },
];
const base = () => { let n = 0; return { newId: p => p + '-' + (++n), at: '2026-12-02T12:00:00.000Z' }; };
const mk = (orders, over = {}) => ({ settings: { stockRules: { enabled: true, startAt: '2026-12-01T00:00:00.000Z' } }, consumptionRules: RULES, stockMovements: [], auditEvents: [],
  inventoryItems: [{ id: 'i_bun', name: 'Loco Bun', unit: 'piece', currentStock: 100 }, { id: 'i_cheese', name: 'Loco Cheese', unit: 'piece', currentStock: 50 }, { id: 'i_truffle', name: 'Loco Truffle', unit: 'piece', currentStock: 2 }], orders, ...over });
const ord = (id, cart, o = {}) => ({ id, status: 'COMPLETED', completedAt: '2026-12-02T10:00:00.000Z', cart, ...o });
const stock = (d, id) => d.inventoryItems.find(i => i.id === id).currentStock;

test('Namen: Umlaute/Schreibweise egal; exclude schließt aus', () => {
  assert.ok(SR.ruleMatches(RULES[0], '3 fur 2 Angebot – Cheese Chicken Burger')); assert.ok(SR.ruleMatches(RULES[0], '3 FÜR 2 Angebot – Cheese Beef Burger'));
  assert.ok(!SR.ruleMatches(RULES[0], '3 für 2 Angebot – Hot Dogs Classic'), 'Hot Dog hat normales Brötchen');
  assert.ok(SR.ruleMatches(RULES[1], 'Mit Cheesesauce')); assert.ok(SR.ruleMatches(RULES[1], 'Cheese Sauce Extra'));
  assert.ok(!SR.ruleMatches(RULES[1], 'Chillicheese Sauce'), 'andere Soße'); assert.ok(!SR.ruleMatches(RULES[1], 'Garlic Cheese Sauce Extra'));
});
test('Angebot ×2 = 6 Brötchen; Lieferando-Position nur mit Namen; Soße als Option und als Position', () => {
  const d = mk([ord('o1', [{ name: '3 für 2 Angebot – Cheese Beef Burger', quantity: 2 }, { name: 'Pommes', quantity: 1, options: [{ name: 'Mit Cheesesauce' }] }, { name: 'Truffle Mayo', quantity: 3 }, { name: '3 für 2 Angebot – Hot Dogs Classic', quantity: 1 }])]);
  const b = SR.run(d, base());
  assert.deepEqual([stock(d, 'i_bun'), stock(d, 'i_cheese'), stock(d, 'i_truffle')], [94, 49, -1], 'Soße kann negativ werden (Fehlmenge sichtbar)');
  assert.equal(b.length, 3); assert.ok(b.every(m => m.type === 'SALE_CONSUMPTION' && m.via === 'STOCK_RULES' && m.orderId === 'o1'));
  assert.equal(d.orders[0].stockRulesAt, '2026-12-02T12:00:00.000Z');
});
test('einmal je Bestellung; nur COMPLETED, nicht Training/Storno, nicht vor Start, nur wenn aktiv', () => {
  const d = mk([ord('a', [{ name: '3 für 2 Angebot – X', quantity: 1 }]), ord('b', [{ name: '3 für 2 Angebot – X', quantity: 1 }], { status: 'CANCELLED' }), ord('c', [{ name: '3 für 2 Angebot – X', quantity: 1 }], { training: true }),
    ord('e', [{ name: '3 für 2 Angebot – X', quantity: 1 }], { completedAt: '2026-11-30T10:00:00.000Z' }), ord('f', [{ name: '3 für 2 Angebot – X', quantity: 1 }], { status: 'OPEN' })]);
  SR.run(d, base()); SR.run(d, base());
  assert.equal(stock(d, 'i_bun'), 97, 'nur Bestellung a, nur einmal');
  const off = mk([ord('a', [{ name: '3 für 2 Angebot – X', quantity: 1 }])], { settings: { stockRules: { enabled: false, startAt: '2026-12-01T00:00:00.000Z' } } });
  SR.run(off, base()); assert.equal(stock(off, 'i_bun'), 100);
});
test('Storno nach Buchung: Verbrauch wird genau einmal zurückgebucht; Lieferando DELIVERED zählt als fertig', () => {
  const d = mk([ord('s', [{ name: '3 für 2 Angebot – X', quantity: 2 }, { name: 'Pommes', quantity: 1, options: [{ name: 'Mit Cheesesauce' }] }]), ord('l', [{ name: '3 für 2 Angebot – Y', quantity: 1 }], { status: 'DELIVERED', completedAt: undefined, deliveredAt: '2026-12-02T11:00:00.000Z' })]);
  SR.run(d, base());
  assert.deepEqual([stock(d, 'i_bun'), stock(d, 'i_cheese')], [91, 49]);
  const s = d.orders[0]; s.status = 'STORNIERT'; assert.equal(SR.hasWork(d), true);
  SR.run(d, base()); SR.run(d, base());
  assert.deepEqual([stock(d, 'i_bun'), stock(d, 'i_cheese')], [97, 50], 'nur Bestellung s zurück, nur einmal');
  assert.equal(d.stockMovements.filter(m => m.type === 'SALE_REVERSAL').length, 2); assert.ok(s.stockRulesReversedAt); assert.equal(SR.hasWork(d), false);
  const never = mk([ord('n', [{ name: '3 für 2 Angebot – X', quantity: 1 }], { status: 'CANCELLED' })]); SR.run(never, base());
  assert.equal(stock(never, 'i_bun'), 100); assert.equal(never.stockMovements.length, 0, 'nie gebucht → nichts zurück');
});
test('Vorschau: zeigt passende Menü-Einträge und Optionen', () => {
  const d = mk([], { products: [{ id: 'p1', name: '3 für 2 Angebot – Cheese Chicken Burger' }, { id: 'p2', name: '3 für 2 Angebot – Hot Dogs Classic' }, { id: 'p3', name: 'Cola' }], optionCatalog: [{ name: 'Mit Cheesesauce' }, { name: 'Mit Chilli Cheese Sauce' }] });
  assert.deepEqual(SR.preview(d, RULES[0]), ['3 für 2 Angebot – Cheese Chicken Burger']); assert.deepEqual(SR.preview(d, RULES[1]), ['Mit Cheesesauce']);
});

test('Marke: Regel mit brand gilt nur für diese Marke (IU-Gene-«Ketchup»/«Wings» nicht vom Loco-Lager)', () => {
  const R = [{ id: 'r_k', label: 'Loco Ketchup', target: 'both', match: 'classic cheese|ketchup', perUnit: 0.01, inventoryItemId: 'i_cheese', brand: 'loco|moco|koco' }];
  const d = mk([ord('loco', [{ name: 'Best of Bundle', quantity: 1, options: [{ name: 'Classic Cheese Burger', quantity: 2 }] }], { brand: 'Loco Chicken', source: 'SIDES' }),
    ord('iu', [{ name: 'Ketchup', quantity: 5 }], { brand: 'IU GENE', source: 'UBER_EATS' }), ord('ohne', [{ name: 'Ketchup', quantity: 1 }], { source: 'LIEFERANDO' })], { consumptionRules: R });
  SR.run(d, base());
  assert.equal(stock(d, 'i_cheese'), 49.98, 'nur die Loco-Bestellung: 2 × 0,01');
  assert.ok(SR.brandOk({ brand: '' }, { brand: 'IU GENE' }), 'ohne brand = alle Marken');
});