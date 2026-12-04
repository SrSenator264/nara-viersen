'use strict';
// منطق معالج تقفيلة اليوم (kasse-closing-wizard.js) — بدون متصفح.
const test = require('node:test');
const assert = require('node:assert/strict');
const W = require('../kasse-closing-wizard.js');

test('evaluateCount: صح / أول غلط بدون كشف / تاني غلط بكشف', () => {
  assert.deepEqual(W.evaluateCount({ expected: 10000, counted: 10000, attempt: 1 }), { status: 'ok', diff: 0, revealExpected: false });
  assert.deepEqual(W.evaluateCount({ expected: 10000, counted: 9500, attempt: 1 }), { status: 'recount', diff: -500, revealExpected: false });
  assert.deepEqual(W.evaluateCount({ expected: 10000, counted: 9500, attempt: 2 }), { status: 'mismatch', diff: -500, revealExpected: true });
  assert.equal(W.evaluateCount({ expected: 10000, counted: 10000, attempt: 2 }).revealExpected, true);
  assert.equal(W.evaluateCount({ expected: 10000, counted: 10001, attempt: 1 }).status, 'recount', 'بدون سماح: سنت واحد فرق');
});

test('splitFloat: بالضبط وبأكتر فكّة، والباقي عالظرف', () => {
  const counts = { 5000: 4, 2000: 3, 1000: 2, 500: 3, 200: 10, 100: 10, 50: 10 };
  const r = W.splitFloat(counts, 15000);
  assert.equal(r.keepTotal, 15000); assert.equal(r.exact, true);
  assert.equal(r.keepTotal + r.depositTotal, W.total(counts));
  assert.equal(r.keep[50], 10); assert.equal(r.keep[100], 10); assert.equal(r.keep[200], 10, 'الفراطة كلها بتضل');
  for (const d of W.DEN) assert.ok(r.keep[d] >= 0 && r.deposit[d] >= 0 && r.keep[d] + r.deposit[d] === (counts[d] || 0), String(d));
});

test('splitFloat: حالات حدية', () => {
  assert.equal(W.splitFloat({ 5000: 1 }, 15000).keepTotal, 5000, 'أقل من المطلوب → كلو بيضل');
  assert.equal(W.splitFloat({ 5000: 1 }, 0).depositTotal, 5000);
  const n = W.splitFloat({ 5000: 4 }, 15000);
  assert.equal(n.keepTotal, 15000); assert.equal(n.deposit[5000], 1);
  const x = W.splitFloat({ 2000: 2, 5000: 1 }, 3000);
  assert.equal(x.exact, false); assert.equal(x.keepTotal, 2000, 'ما بيزبط بالضبط → أقرب أقل');
  assert.equal(W.splitFloat({}, 15000).keepTotal, 0);
});

test('المبالغ: تنسيق وقراءة', () => {
  assert.equal(W.eur(123456), '1.234,56 €'); assert.equal(W.eur(-50), '-0,50 €');
  assert.equal(W.toCents('842,5'), 84250); assert.equal(W.toCents('842.50 €'), 84250); assert.equal(W.toCents('1240'), 124000);
  assert.equal(W.toCents('abc'), null); assert.equal(W.toCents(''), null); assert.equal(W.toCents('-5'), null);
});

test('الملاحظة المحفوظة بالألماني دايماً، وبتختصر لـ500', () => {
  const n = W.buildNote({ cardTerminalCents: 120000, cardSystemCents: 124000, cardReason: 'terminal-error', cashReason: 'unknown', cashDiffCents: -500, attempts: 2, extra: 'hallo' });
  assert.match(n, /Kartenterminal \(Kassenschnitt\): 1\.200,00 € \/ Kasse: 1\.240,00 € \/ Differenz -40,00 € – Fehler am Kartenterminal/);
  assert.match(n, /Kassendifferenz -5,00 € – Ursache unbekannt \(2x gezählt\)/);
  assert.match(n, /hallo$/);
  assert.match(W.buildNote({ cardTerminalCents: 100, cardSystemCents: 100, cashDiffCents: 0 }), /stimmt$/);
  assert.ok(W.buildNote({ extra: 'x'.repeat(900) }).length <= 500);
  assert.ok(!/[؀-ۿ]/.test(n), 'ولا حرف عربي');
});

test('ورقة الصندوق: ألماني، فيها البداية والباقي وعدد الورق والفراطة', () => {
  const sp = W.splitFloat({ 5000: 3, 200: 5, 50: 2 }, 15000);
  const h = W.drawerSlipHtml({ day: '2026-12-04', number: 'Z-2026-0001', cashier: 'Anna', openingCents: 15000, countedCents: 16100, ...sp });
  for (const s of ['lang="de"', 'KASSENZETTEL', '04.12.2026', 'Z-2026-0001', 'Anfangsbestand heute', '150,00 €', 'Verbleibt in der Kasse', 'Verbleibt – Scheine', 'Verbleibt – Münzen', 'Abschöpfung', 'Unterschrift']) assert.ok(h.includes(s), s);
  assert.ok(h.includes('5 × 2 €') && h.includes('2 × 50 ct'), 'عدد الفراطة');
  assert.ok(!/[؀-ۿ]/.test(h), 'ولا حرف عربي بالورقة');
  assert.ok(W.drawerSlipHtml({ day: '2026-12-04', openingCents: 0, countedCents: 0, ...W.splitFloat({}, 0), cashier: '<b>', training: true }).includes('&lt;b&gt;'), 'escape');
});

test('قواميس اللغات: نفس المفاتيح بـ de/ar/en وما في عربي بغير العربي', () => {
  const keys = o => Object.keys(o).sort();
  assert.deepEqual(Object.keys(W.T).sort(), ['ar', 'de', 'en']);
  for (const l of ['ar', 'en']) {
    assert.deepEqual(keys(W.T[l]), keys(W.T.de), l);
    assert.deepEqual(keys(W.T[l].err), keys(W.T.de.err), l + '.err');
    assert.deepEqual(keys(W.T[l].why), keys(W.T.de.why), l + '.why');
    assert.equal(W.T[l].cardHow.length, W.T.de.cardHow.length);
  }
  const AR = /[؀-ۿ]/, flat = o => JSON.stringify(o) + Object.values(o).filter(v => typeof v === 'function').map(f => f(1, 2)).join('');
  for (const l of ['de', 'en']) assert.ok(!AR.test(flat(W.T[l])), l + ': ولا حرف عربي');
  assert.ok(AR.test(W.T.ar.who));
  for (const k of Object.keys(W.REASONS)) for (const [id] of W.REASONS[k]) for (const l of ['de', 'ar', 'en']) assert.ok(W.T[l].why[id], l + '.' + id);
});
