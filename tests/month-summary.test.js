'use strict';
// 📊 Monatsübersicht (month-summary.js): nur Umsortierung der GuV-Zahlen — Reihenfolge, «Sonstiges», Anteile, USt-Richtung, Gegenprobe.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const MS = require('../month-summary.js');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

// Zahlen wie im echten November-Bericht (Cent)
const november = () => ({
  from: '2026-11-01', to: '2026-11-30',
  income: { ownCents: 19955, platformCents: 3875293, byPlatform: { LIEFERANDO: 2670227, UBER_EATS: 681066, LANCH: 426664, JUST_VIRTUAL: 97336 }, manualCents: 0, creditNotesCents: 0, totalCents: 3895248 },
  vat: { salesRate: 7, outputCents: 272668, inputCents: 336004, payableCents: -63336 },
  expenses: { GOODS: 1421661, RENT: 162000, ENERGY: 71557, TELECOM: 599, INSURANCE: 0, PLATFORM_FEES: 1213365, WAGES: 118878, VEHICLE: 53766, MARKETING: 329048, EQUIPMENT_SMALL: 1512, BANK_FEES: 0, FEES: 1500, OTHER: 5232, AFA: 0, totalCents: 3379118 },
  profitCents: 516130, counts: { platformOrders: 1280, ownSales: 11 },
  warnings: ['VAT_SALES_RATE_ASSUMED', 'PLATFORM_STATEMENT_GAPS'],
});

test('Umsatz: Plattformen nach Betrag, Kasse zuletzt, 0-Kanäle weg, Bestellungen gezählt', () => {
  const r = november(); r.income.byPlatform.WOLT = 0;
  const s = MS.build(r);
  assert.deepEqual(s.income.map(x => x.key), ['LIEFERANDO', 'UBER_EATS', 'LANCH', 'JUST_VIRTUAL', 'OWN']);
  assert.equal(s.incomeTotal, 3895248);
  assert.equal(s.orders, 1291);
});

test('Ausgaben: größte zuerst, unter 100 € + OTHER → eine Zeile «SMALL» am Ende', () => {
  const s = MS.build(november());
  assert.deepEqual(s.expenses.map(x => x.key), ['GOODS', 'PLATFORM_FEES', 'MARKETING', 'RENT', 'WAGES', 'ENERGY', 'VEHICLE', 'SMALL']);
  assert.equal(s.expenses.at(-1).cents, 599 + 1512 + 1500 + 5232, 'Telefon + Kleingeräte + Gebühren + Sonstiges');
  assert.equal(s.expensesTotal, 3379118);
  assert.equal(s.ok, true, 'Zeilen ergeben die Summen des Berichts');
});

test('Gewinn + Anteile vom Umsatz (gerundet)', () => {
  const s = MS.build(november());
  assert.equal(s.profitCents, 516130);
  assert.equal(s.feesPct, 31); assert.equal(s.goodsPct, 36);
});

test('USt: negativ = Erstattung, positiv = zahlen, 0 = nichts; ohne USt-Teil → null', () => {
  assert.deepEqual(MS.build(november()).vat, { cents: 63336, direction: 'REFUND', outputCents: 272668, inputCents: 336004 });
  const pay = november(); pay.vat.payableCents = 12000;
  assert.equal(MS.build(pay).vat.direction, 'PAY'); assert.equal(MS.build(pay).vat.cents, 12000);
  const zero = november(); zero.vat.payableCents = 0;
  assert.equal(MS.build(zero).vat.direction, 'ZERO');
  const klein = november(); delete klein.vat;
  assert.equal(MS.build(klein).vat, null);
});

test('Grenzfälle: Monat ohne Umsatz → Anteile null (keine Division durch 0); Verlust bleibt negativ; kein Bericht → null', () => {
  const s = MS.build({ from: '2026-12-01', to: '2026-12-31', income: { totalCents: 0 }, expenses: { RENT: 162000, totalCents: 162000 }, profitCents: -162000 });
  assert.equal(s.feesPct, null); assert.equal(s.goodsPct, null);
  assert.equal(s.profitCents, -162000); assert.deepEqual(s.income, []); assert.equal(s.ok, true);
  assert.equal(MS.build(null), null);
});

test('reports.html lädt month-summary.js vor reports.js, Karte steht ganz oben, Skript ist freigegeben', () => {
  const html = read('reports.html');
  assert.ok(html.indexOf('month-summary.js') > 0 && html.indexOf('month-summary.js') < html.indexOf('reports.js?'), 'Reihenfolge der Skripte');
  assert.ok(html.indexOf('id="summary"') < html.indexOf('class="metric-grid"'), 'Übersicht vor den Kennzahlen');
  assert.match(read('auth.js'), /'month-summary\.js'/);
  const js = read('reports.js');
  assert.match(js, /function summaryView\(\)/); assert.match(js, /simpleView\(\);summaryView\(\);/);
  assert.doesNotMatch(read('month-summary.js'), /[؀-ۿ]/, 'kein arabischer Text im Modul (Texte im Wörterbuch)');
});

test('Druck/PDF: nur die Übersicht, A4, getönte Blöcke, nicht zerschnitten, Kopf + Fuß in der App-Sprache', () => {
  const css = read('reports.css'), print = css.slice(css.indexOf('/* 🖨️ Druck'));
  assert.ok(print.length > 200, 'eigener Druckteil vorhanden');
  assert.match(print, /@page\{size:A4/);
  assert.match(print, /main\.reports-page:not\(\[hidden\]\)>\*:not\(#summary\)\{display:none!important\}/, 'alles außer der Übersicht ausgeblendet');
  assert.match(print, />\*:not\(main\.reports-page\)\{display:none!important\}/, 'Seitenleiste / Knöpfe ausgeblendet');
  assert.match(print, /print-color-adjust:exact/, 'Tönung wird mitgedruckt');
  assert.match(print, /break-inside:avoid/, 'Blöcke werden nicht zwischen Seiten geteilt');
  for (const c of ['sum-income', 'sum-expenses', 'sum-vatbox', 'sum-notes', 'sum-print-head', 'sum-print-foot']) assert.ok(print.includes('.' + c), c);
  assert.match(css, /\.sum-print-head,\.sum-print-foot\{display:none\}/, 'Kopf/Fuß nur im Druck');
  const js = read('reports.js');
  assert.match(js, /sumPrintTitle:\{de:/); assert.match(js, /classList\.toggle\('has-summary',!!s\)/);
  assert.match(js, /l==='ar'\?'ar-SY-u-nu-latn'/, 'Arabisch: syrische Monatsnamen, westliche Ziffern');
});
