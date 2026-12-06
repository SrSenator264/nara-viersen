'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const PS = require('../platform-statement.js');
const SL = require('../sales-ledger.js');
const EU = require('../euer-draft.js');

const base = (o = {}) => ({ settings: { accounting: { vatRegime: 'KLEIN' } }, orders: [], payments: [], invoices: [], suppliers: [], fiscalTransactions: [], receipts: [], platformStatements: [], ...o });
const order = (id, platform, source, total, at = '2026-10-10T12:00:00Z') => ({ id, platform, source, status: 'DELIVERED', totalCents: total, placedAt: at, brand: 'IU GENE' });

test('normalize: LANCH bleibt LANCH, unbekannt → OTHER, Waren getrennt', () => {
  const s = PS.normalize({ platform: 'LANCH', documentKind: 'COMMISSION_INVOICE', commissionNet: 605.6, commissionVat: 115.06, goods: 547.72 });
  assert.equal(s.platform, 'LANCH');
  assert.equal(s.commissionGrossCents, 72066);
  assert.equal(s.goodsCents, 54772);
  assert.equal(PS.normalize({ platform: 'FOO' }).platform, 'OTHER');
  assert.equal(PS.normalize({}).goodsCents, null);
  assert.ok(PS.SCHEMA.properties.platform.enum.includes('LANCH'));
});

test('Lanch-Rechnung: USt der Ware (goodsVat) wird gelesen; ohne Ware, zu groß oder fehlend → null; bleibt beim Eingang erhalten', async () => {
  let prompt = '';
  // echte Werte von Rechnung 67_26-11-1R-A (Zutaten & Verpackung 1.260,24 netto, USt 7 % 88,22)
  const fake = async o => { prompt = o.prompt; return { platform: 'LANCH', documentKind: 'COMMISSION_INVOICE', invoiceNumber: '67_26-11-1R-A', documentDate: '2026-11-19', periodFrom: '2026-11-01', periodTo: '2026-11-15',
    commissionNet: 347.94, commissionVat: 66.11, commissionGross: 414.05, goods: 1348.46, goodsVat: 88.22 }; };
  const st = await PS.read({ files: ['x'], mimeTypes: ['application/pdf'] }, { env: { GEMINI_API_KEY: 'test' }, gemini: fake });
  assert.ok(prompt.includes('goodsVat'), 'Prompt nennt goodsVat');
  assert.ok(PS.SCHEMA.properties.goodsVat && PS.GEMINI_SCHEMA.properties.goodsVat.nullable);
  assert.equal(st.goodsCents, 134846); assert.equal(st.goodsVatCents, 8822);
  assert.equal(PS.normalize({ goods: 1348.46, goodsVat: 154.33 }).goodsVatCents, 15433, 'gemischt 7 %/19 % (11,4 %) → glaubwürdig');
  assert.equal(PS.normalize({ goods: 1348.46, goodsVat: 300 }).goodsVatCents, null, 'mehr als 20 % → USt der ganzen Rechnung gelesen');
  assert.equal(PS.normalize({ goods: null, goodsVat: 88.22 }).goodsVatCents, null, 'ohne Ware keine Waren-USt');
  assert.equal(PS.normalize({ goods: 1348.46 }).goodsVatCents, null, 'fehlt → null (EÜR rechnet 7 %)');
  // Eingang (platform-ingest) übernimmt das Feld
  const PI = require('../platform-ingest.js');
  assert.equal(PI.pick(st).goodsVatCents, 8822);
});

test('Lieferando-Wochenrechnung = EIN Dokument (Rechnung + Einzelauflistung): Prompt nennt alle Felder; Werte KW 08.–14.11. gehen auf', async () => {
  let prompt = '';
  // echte Werte von Rechnung 365864032 (gelesen mit Gemini am 06.12.2026)
  const fake = async o => { prompt = o.prompt; return { platform: 'LIEFERANDO', documentKind: 'SETTLEMENT', invoiceNumber: '365864032', documentDate: '2026-11-15', periodFrom: '2026-11-08', periodTo: '2026-11-14',
    ordersCount: 198, grossSales: 6129.84, cashCollected: 1289.69, onlinePaid: 4840.15, extraRevenue: 18, refunds: 6.75, commissionNet: 1271.13, commissionVat: 241.51, commissionGross: 1512.64, otherFees: null, payout: 3338.76 }; };
  const st = await PS.read({ files: ['x'], mimeTypes: ['application/pdf'] }, { env: { GEMINI_API_KEY: 'test' }, gemini: fake });
  for (const w of ['Lieferando-Wochenrechnung', 'Einzelauflistung', 'Auszahlung auf das Bankkonto', 'Bei Auslieferung bezahlt', 'Online bezahlt', 'Trinkgelder', 'Rückbuchung', 'Zwischensumme', 'Gesamtbetrag dieser Rechnung', 'otherFees = null']) assert.ok(prompt.includes(w), w);
  assert.equal(st.documentKind, 'SETTLEMENT');
  assert.equal(st.cashCollectedCents + st.onlinePaidCents, st.grossCents, 'bar + online = Gesamt');
  assert.equal(st.onlinePaidCents + st.extraRevenueCents - st.refundsCents - st.commissionGrossCents, st.payoutCents, 'online + Trinkgeld − Rückbuchung − Rechnung = Auszahlung');
  assert.equal(st.commissionNetCents + st.commissionVatCents, st.commissionGrossCents);
});

test('EÜR: Lieferando-Gebühren nach Rechnungsdatum (Entscheidung Inhaber), Umsatz nach Verkaufstagen — echte November-Rechnungen', () => {
  // [Nr, Datum, von, bis, Umsatz, Netto, MwSt, Brutto-Rechnung] — gelesen mit Gemini am 06.12.2026
  const real = [['364054841', '2026-11-01', '2026-10-25', '2026-10-31', 670564, 138867, 26385, 165252], ['364967282', '2026-11-08', '2026-11-01', '2026-11-07', 694910, 144746, 27502, 172248],
    ['365864032', '2026-11-15', '2026-11-08', '2026-11-14', 612984, 127113, 24151, 151264], ['366761372', '2026-11-22', '2026-11-15', '2026-11-21', 733842, 151435, 28773, 180208],
    ['367661752', '2026-11-29', '2026-11-22', '2026-11-28', 629041, 129596, 24623, 154219], ['368560001', '2026-12-06', '2026-11-29', '2026-12-05', 700000, 140000, 26600, 166600]];
  const sts = real.map(([no, d, f, t, g, n, v, c]) => ({ platform: 'LIEFERANDO', documentKind: 'SETTLEMENT', invoiceNumber: no, documentDate: d, periodFrom: f, periodTo: t, grossCents: g, commissionNetCents: n, commissionVatCents: v, commissionGrossCents: c }));
  const nov = EU.buildPeriod(base({ settings: { accounting: { vatRegime: 'REGEL' } }, platformStatements: sts }), '2026-11-01', '2026-11-30');
  assert.equal(nov.expenses.PLATFORM_FEES, 823191 - 131434, 'netto der Rechnungen vom 01., 08., 15., 22., 29.11. (brutto 8231,91 €)');
  assert.equal(nov.vat.inputCents, 26385 + 27502 + 24151 + 28773 + 24623);
  const oct = EU.buildPeriod(base({ settings: { accounting: { vatRegime: 'REGEL' } }, platformStatements: sts }), '2026-10-01', '2026-10-31');
  assert.equal(oct.vat.inputCents, 0, 'Oktober bekommt nichts von der Rechnung vom 01.11.');
  // Umsatz: nach Tagen (4 volle Wochen + 2 Tage der Rechnung vom 06.12.)
  assert.equal(nov.income.incomeSource.LIEFERANDO.statementCents, 694910 + 612984 + 733842 + 629041 + Math.round(700000 * 2 / 7));
  // ohne Rechnungsdatum → wie bisher nach Tagen
  const noDate = EU.buildPeriod(base({ settings: { accounting: { vatRegime: 'REGEL' } }, platformStatements: [{ ...sts[0], documentDate: null }] }), '2026-11-01', '2026-11-30');
  assert.equal(noDate.vat.inputCents, 0);
  // Monatsbericht derselben Plattform deckt die Tage → Wochenrechnung zählt nicht doppelt
  const withMonth = EU.buildPeriod(base({ settings: { accounting: { vatRegime: 'REGEL' } }, platformStatements: [sts[1], { platform: 'LIEFERANDO', documentKind: 'MONTHLY_SUMMARY', documentDate: '2026-12-02', periodFrom: '2026-11-01', periodTo: '2026-11-30', grossCents: 2000000, commissionGrossCents: 500000, commissionNetCents: 420168, commissionVatCents: 79832 }] }), '2026-11-01', '2026-11-30');
  assert.equal(withMonth.vat.inputCents, 79832);
});

test('sales-ledger: source LANCH zählt als LANCH, auch mit platform NARA', () => {
  const d = base({ orders: [order('a', 'NARA', 'LANCH', 1000), order('b', 'Lanch', 'LANCH', 2000), order('c', 'LIEFERANDO', 'LIEFERANDO', 3000)] });
  const r = SL.build(d, '2026-10-01', '2026-10-31').platform;
  assert.deepEqual(r.rows.map(x => x.platform).sort(), ['LANCH', 'LANCH', 'LIEFERANDO']);
  assert.equal(r.totals.grossCents, 6000);
});

test('compare: LANCH-Kasse vergleicht nur mit Lanch-Bestellungen, Lieferando nur mit Lieferando', () => {
  const d = base({ orders: [order('a', 'NARA', 'LANCH', 1000), order('c', 'LIEFERANDO', 'LIEFERANDO', 3000)] });
  const st = { platform: 'LANCH', periodFrom: '2026-10-01', periodTo: '2026-10-15', ordersCount: 1, grossCents: 1000 };
  const c = PS.compare(d, st);
  assert.equal(c.flamoCount, 1); assert.equal(c.flamoGrossCents, 1000); assert.equal(c.ok, true);
  assert.equal(PS.compare(d, { ...st, platform: 'LIEFERANDO', grossCents: 3000 }).flamoGrossCents, 3000);
});

test('EÜR: Waren aus Plattform-Rechnung → GOODS, Gebühren einmal → PLATFORM_FEES', () => {
  const d = base({ platformStatements: [
    { platform: 'LANCH', documentKind: 'SETTLEMENT', periodTo: '2026-10-15', commissionGrossCents: 38896, otherFeesCents: 3840 },
    { platform: 'LANCH', documentKind: 'COMMISSION_INVOICE', periodTo: '2026-10-15', commissionGrossCents: 50739 },
    { platform: 'LANCH', documentKind: 'COMMISSION_INVOICE', periodTo: '2026-10-31', commissionGrossCents: 72066, goodsCents: 54772 },
  ] });
  const r = EU.build(d, 2026);
  assert.equal(r.expenses.PLATFORM_FEES, 38896 + 3840 + 50739 + 72066);
  assert.equal(r.expenses.GOODS, 54772);
});

test('Loco Chicken über Lieferando/Uber/Sides zählt als LANCH, Loco an der Kasse nicht', () => {
  const SL = require('../sales-ledger.js');
  assert.equal(SL.platformOf({ platform: 'LIEFERANDO', brand: 'Loco Chicken' }), 'LANCH');
  assert.equal(SL.platformOf({ platform: 'UBER_EATS', station: 'LOCO' }), 'LANCH');
  assert.equal(SL.platformOf({ platform: 'SIDES', channel: 'LIEFERANDO', brandName: 'Loco Chicken' }), 'LANCH');
  assert.equal(SL.platformOf({ platform: 'NARA', brand: 'Loco Chicken' }), null);
  assert.equal(SL.platformOf({ platform: 'LIEFERANDO', brand: 'IU GENE' }), 'LIEFERANDO');
});

test('GuV: Lanch-Umsatz aus Gutschrift (anteilig), Flamo-Bestellungen nur an ungedeckten Tagen', () => {
  const EU = require('../euer-draft.js');
  const o = (id, day, c, extra) => ({ id, platform: 'LIEFERANDO', brand: 'Loco Chicken', placedAt: day + 'T12:00:00Z', totalCents: c, status: 'DELIVERED', ...extra });
  const d = { settings: { accounting: { vatRegime: 'KLEIN' } }, payments: [], invoices: [], suppliers: [], payrollPayments: [], fixedAssets: [],
    orders: [o('a', '2026-10-05', 1000), o('b', '2026-10-20', 2000), { id: 'l', platform: 'LIEFERANDO', placedAt: '2026-10-06T12:00:00Z', totalCents: 500, status: 'DELIVERED' }],
    platformStatements: [
      { platform: 'LANCH', documentKind: 'SETTLEMENT', periodFrom: '2026-10-01', periodTo: '2026-10-15', grossCents: 150000, commissionGrossCents: 100 },
      { platform: 'LANCH', documentKind: 'COMMISSION_INVOICE', periodFrom: '2026-10-01', periodTo: '2026-10-15', commissionGrossCents: 200 },
    ] };
  const r = EU.buildPeriod(d, '2026-10-01', '2026-10-31');
  assert.equal(r.income.byPlatform.LANCH, 150000 + 2000); // Gutschrift + Bestellung am 20.10 (nicht gedeckt), 05.10 nicht doppelt
  assert.equal(r.income.byPlatform.LIEFERANDO, 500);
  assert.equal(r.income.platformCents, 152500); assert.equal(r.income.totalCents, 152500);
  assert.deepEqual(r.statementCoverage.LANCH, { days: 15, of: 31 });
  // Gutschrift über Monatsgrenze → anteilig
  d.platformStatements[0] = { ...d.platformStatements[0], periodFrom: '2026-10-25', periodTo: '2026-11-03' };
  const oct = EU.buildPeriod(d, '2026-10-01', '2026-10-31').income.byPlatform.LANCH, nov = EU.buildPeriod(d, '2026-11-01', '2026-11-30').income.byPlatform.LANCH;
  assert.equal(oct, 105000 + 1000 + 2000); assert.equal(nov, 45000);
});

test('Just Virtual (Just Smashed): Abrechnung KW46 → JUST_VIRTUAL, Umsatz aus Abrechnung, Gebühren voll, nicht bei Lieferando', () => {
  const PS = require('../platform-statement.js'), EU = require('../euer-draft.js'), SL = require('../sales-ledger.js');
  const st = PS.normalize({ platform: 'JUST_VIRTUAL', documentKind: 'SETTLEMENT', invoiceNumber: '750292170', periodFrom: '2026-11-08', periodTo: '2026-11-14',
    grossSales: 166.65, cashCollected: 55.32, onlinePaid: 111.33, commissionNet: 72.08, commissionVat: 13.70, commissionGross: 85.79, payout: 25.54 });
  assert.equal(st.platform, 'JUST_VIRTUAL'); assert.equal(st.grossCents, 16665); assert.equal(st.commissionGrossCents, 8579); assert.equal(st.cashCollectedCents, 5532); assert.equal(st.payoutCents, 2554);
  assert.equal(SL.platformOf({ platform: 'LIEFERANDO', brand: 'Just Smashed' }), 'JUST_VIRTUAL');
  const d = { settings: { accounting: { vatRegime: 'KLEIN' } }, payments: [], invoices: [], suppliers: [], payrollPayments: [], fixedAssets: [],
    orders: [{ id: 'l', platform: 'LIEFERANDO', placedAt: '2026-11-10T12:00:00Z', totalCents: 500, status: 'DELIVERED' }], platformStatements: [st] };
  const r = EU.buildPeriod(d, '2026-11-01', '2026-11-30');
  assert.equal(r.income.byPlatform.JUST_VIRTUAL, 16665); assert.equal(r.income.byPlatform.LIEFERANDO, 500);
  assert.equal(r.income.totalCents, 16665 + 500); assert.equal(r.expenses.PLATFORM_FEES, 8579);
  assert.deepEqual(r.statementCoverage.JUST_VIRTUAL, { days: 7, of: 30 });
});
