'use strict';
// الحسابات ببساطة (accounting-simple.js): الفترات، التنبيهات، الأرقام التلاتة، ملف المحاسب.
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../accounting-simple.js');

const rec = (day, o = {}) => ({ id: 'x' + day, number: 'Z-' + day, day, count: { note: o.note || '' }, report: { net: { grossCents: o.gross || 10000 }, revenue: { cashCents: 6000, cardCents: 4000 }, cash: { differenceCents: o.diff || 0 }, storno: { count: o.storno || 0 }, cancelled: { count: o.cancelled || 0 } } });

test('الفترات: اليوم / آخر 7 أيام / هالشهر', () => {
  assert.deepEqual(A.range('today', '2026-12-05'), { from: '2026-12-05', to: '2026-12-05' });
  assert.deepEqual(A.range('week', '2026-12-05'), { from: '2026-11-29', to: '2026-12-05' });
  assert.deepEqual(A.range('month', '2026-12-05'), { from: '2026-12-01', to: '2026-12-05' });
  assert.deepEqual(A.range('week', '2026-03-02'), { from: '2026-02-24', to: '2026-03-02' }, 'عبر الشهر');
});

test('الأرقام التلاتة من تقرير الربح والخسارة الموجود (بدون حساب جديد)', () => {
  assert.deepEqual(A.summary({ income: { totalCents: 500000 }, expenses: { totalCents: 320000 }, profitCents: 180000 }), { sold: 500000, spent: 320000, left: 180000 });
  assert.deepEqual(A.summary({ income: { totalCents: 0 }, expenses: { totalCents: 5000 }, profitCents: -5000 }), { sold: 0, spent: 5000, left: -5000 });
  assert.deepEqual(A.summary(null), { sold: 0, spent: 0, left: 0 }, 'يوم فاضي');
});

test('فرق البطاقات بينقرا من ملاحظة معالج التقفيلة', () => {
  assert.equal(A.cardDiff('Kartenterminal (Kassenschnitt): 1.200,00 € / Kasse: 1.240,00 € / Differenz -40,00 € – Fehler am Kartenterminal'), -4000);
  assert.equal(A.cardDiff('Kartenterminal (Kassenschnitt): 1.240,00 € / Kasse: 1.240,00 € – stimmt | Kassendifferenz -5,00 €'), 0, 'فرق الصندوق مش فرق بطاقات');
  assert.equal(A.cardDiff('Kartenterminal: 2.500,50 € / Kasse: 0,00 € / Differenz 2.500,50 €'), 250050);
  assert.equal(A.cardDiff(''), 0);
});

test('التنبيهات: صندوق، بطاقات، 3 إلغاءات، يوم ما تسكّر — والأحدث أول', () => {
  const list = A.alerts([
    rec('2026-12-01'),
    rec('2026-12-02', { diff: -500 }),
    rec('2026-12-03', { note: 'Kartenterminal (Kassenschnitt): 10,00 € / Kasse: 20,00 € / Differenz -10,00 € – Ursache unbekannt' }),
    rec('2026-12-04', { storno: 2, cancelled: 1 }),
    rec('2026-12-05', { storno: 2 }),
  ], ['2026-11-30']);
  assert.deepEqual(list.map(a => a.kind + '@' + a.day), ['storno@2026-12-04', 'card@2026-12-03', 'cash@2026-12-02', 'missed@2026-11-30']);
  assert.equal(list.find(a => a.kind === 'cash').cents, -500);
  assert.equal(list.find(a => a.kind === 'card').cents, -1000);
  assert.equal(list.find(a => a.kind === 'storno').n, 3);
  assert.deepEqual(A.alerts([rec('2026-12-01')]), [], 'كل شي تمام');
  assert.deepEqual(A.alerts([]), []);
});

test('ملف المحاسب: ألماني، ; وفاصلة عشرية، BOM، والنص بعلامات تنصيص', () => {
  const c = A.csv({ from: '2026-12-01', to: '2026-12-05', pl: { income: { totalCents: 123456 }, expenses: { totalCents: 23456 }, profitCents: 100000 }, records: [rec('2026-12-02', { diff: -500, note: 'a;b "c"' }), rec('2026-12-01')] });
  assert.ok(c.startsWith('﻿'));
  for (const s of ['Zeitraum;01.12.2026 – 05.12.2026', 'Einnahmen netto (EÜR);1234,56', 'Ausgaben netto (EÜR);234,56', 'Ergebnis;1000,00', 'Datum;Abschluss-Nr.;Umsatz brutto;Bar;Karte;Kassendifferenz;Stornos;Notiz', '02.12.2026;Z-2026-12-02;100,00;60,00;40,00;-5,00;0;"a;b ""c"""']) assert.ok(c.includes(s), s);
  assert.ok(c.indexOf('01.12.2026;') < c.indexOf('02.12.2026;'), 'مرتّب بالتاريخ');
  assert.ok(!/[؀-ۿ]/.test(c), 'ولا حرف عربي');
});

test('اللغات: نفس المفاتيح بـ de/ar/en وما في عربي بغير العربي', () => {
  const keys = o => Object.keys(o).sort();
  assert.deepEqual(keys(A.T), ['ar', 'de', 'en']);
  for (const l of ['ar', 'en']) assert.deepEqual(keys(A.T[l]), keys(A.T.de), l);
  const AR = /[؀-ۿ]/, all = o => JSON.stringify(o) + Object.values(o).filter(v => typeof v === 'function').map(f => f('1', '2')).join('');
  for (const l of ['de', 'en']) assert.ok(!AR.test(all(A.T[l])), l);
  assert.equal(A.T.ar.sold, 'بعنا'); assert.equal(A.T.ar.spent, 'صرفنا'); assert.equal(A.T.ar.left, 'ضلّ معنا');
});
