'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const DR = require('../daily-report.js');

const DAY = '2026-11-20', LAST = '2026-11-13';
const mk = () => ({ orders: [], payments: [], receipts: [], fiscalTransactions: [], auditEvents: [], cashbooks: [], dayClosings: [], categories: [], settings: {},
  products: [{ id: 'p1', name: 'Burger', category: 'Burger' }] });
const at = (day, hhmm = '12:00') => new Date(`${day}T${hhmm}:00+01:00`).toISOString();
let n = 0;
function sale(d, day, cents, method = 'CASH', extra = {}, when) {
  const id = 'o' + (++n), t = when || at(day);
  d.orders.push({ id, displayCode: '#' + id, status: 'COMPLETED', createdAt: t, cart: [{ id: 'p1-1', name: 'Burger', unitCents: cents, quantity: 1 }], ...extra });
  d.payments.push({ id: 'pay-' + id, orderId: id, method, paymentLines: [{ method, amountCents: cents }], amountCents: cents, grossAmountCents: cents, tipCents: 0, status: 'COMPLETED', createdAt: t });
}
function platform(d, day, key, cents, status = 'COMPLETED') {
  const id = 'pl' + (++n);
  d.orders.push({ id, platform: key, status, createdAt: at(day), placedAt: at(day), totalCents: cents, grossCents: cents, cart: [{ id: 'p1-1', name: 'Burger', unitCents: cents, quantity: 1 }] });
}

test('يوم عادي: أرقام المحل مطابقة للتقفيلة، والموقع معدود', () => {
  const d = mk(); sale(d, DAY, 1000, 'CASH'); sale(d, DAY, 500, 'CARD'); sale(d, DAY, 700, 'CARD', { source: 'WEB' });
  const r = DR.compose(d, DAY);
  assert.equal(r.today.ownCount, 3); assert.equal(r.today.ownGrossCents, 2200);
  assert.equal(r.today.cashCents, 1000); assert.equal(r.today.cardCents, 1200); assert.equal(r.today.webCount, 1);
  assert.match(r.text, /📊 تقرير اليوم 20\.11\.2026/); assert.match(r.text, /22,00 €/); assert.match(r.text, /منها الموقع 1/);
});

test('يوم فاضي: جملة واضحة وبدون تنبيهات', () => {
  const r = DR.compose(mk(), DAY);
  assert.match(r.text, /ما في طلبات اليوم/); assert.deepEqual(r.warnings, []);
});

test('طلب بعد نص الليل بينحسب لليوم التجاري اللي قبلو', () => {
  const d = mk(); sale(d, DAY, 900, 'CASH', {}, new Date('2026-11-21T00:40:00+01:00').toISOString());
  assert.equal(DR.compose(d, DAY).today.ownCount, 1);
  assert.equal(DR.compose(d, '2026-11-21').today.ownCount, 0);
});

test('تنبيهات: مبيعات نص الأسبوع الماضي + منصة غايبة + إلغاءات كتيرة', () => {
  const d = mk();
  for (let i = 0; i < 4; i++) sale(d, LAST, 2000);
  for (let i = 0; i < 3; i++) platform(d, LAST, 'LIEFERANDO', 1500);
  sale(d, DAY, 1000);
  for (let i = 0; i < 3; i++) d.orders.push({ id: 'c' + i, status: 'CANCELLED', createdAt: at(DAY), cancelledAt: at(DAY), cart: [] });
  const w = DR.compose(d, DAY).warnings.join('\n');
  assert.match(w, /أقل من نص/); assert.match(w, /3 طلبات ملغاة/);
  assert.match(w, /ولا طلب من Lieferando/);
  assert.equal(DR.summarize(d, LAST).platformGrossCents, 4500);
});

const T = x => Date.parse(x);
test('وقت التقرير: 03:00 برلين، يوم مبارح، بما فيه ما بعد نص الليل', () => {
  assert.equal(DR.SEND_AT, '03:00');
  assert.equal(DR.dueDay(T('2026-11-20T23:45:00+01:00')), '2026-11-19');  // 23:45 ما في تقرير جديد
  assert.equal(DR.dueDay(T('2026-11-21T02:59:00+01:00')), '2026-11-19');
  assert.equal(DR.dueDay(T('2026-11-21T03:00:00+01:00')), '2026-11-20');
  assert.equal(DR.dueDay(T('2026-11-21T14:00:00+01:00')), '2026-11-20');
});

test('التوقيت الصيفي: 03:00 برلين محلي قبل وبعد التغيير', () => {
  assert.equal(DR.dueDay(T('2026-10-25T03:00:00+01:00')), '2026-10-24');  // يوم رجوع الساعة (بعد الانتقال)
  assert.equal(DR.dueDay(T('2026-10-25T01:30:00Z')), '2026-10-23');       // 02:30 برلين = قبل 03:00
  assert.equal(DR.dueDay(T('2026-03-29T03:00:00+02:00')), '2026-03-28');  // بعد القفزة
  assert.equal(DR.dueDay(T('2026-03-29T00:59:00Z')), '2026-03-27');       // 01:59 برلين
  assert.equal(DR.dueDay(T('2026-03-29T01:00:00Z')), '2026-03-28');       // 03:00 برلين صيفي
});

function mkTick() {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dr-')), 'daily-report.json');
  const sent = []; let ok = true;
  const alerts = { send: async (k, t) => { sent.push({ k, t }); return ok ? { sent: true } : { sent: false, reason: 'network' }; } };
  return { file, sent, alerts, setOk: v => { ok = v; }, readData: () => mk() };
}

test('مرة وحدة: بعد 03:00 بيبعت، restart ما بيكرر، وفشل الإرسال بيعيد المحاولة', async () => {
  const c = mkTick(); c.setOk(false);
  const now = T('2026-11-21T03:05:00+01:00');
  assert.equal((await DR.tick({ ...c, now })).sent, false);          // فشل → الحالة ما انحفظت
  c.setOk(true);
  const r = await DR.tick({ ...c, now: now + 60000 });
  assert.equal(r.sent, true); assert.equal(r.day, '2026-11-20');
  assert.equal((await DR.tick({ ...c, now: now + 120000 })).reason, 'done');
  assert.equal((await DR.tick({ ...c, now: T('2026-11-21T20:00:00+01:00') })).reason, 'done');  // restart بعد النهار
  assert.equal((await DR.tick({ ...c, now: T('2026-11-21T23:45:00+01:00') })).reason, 'done');  // 23:30 ما بيبعت
  assert.equal(c.sent.length, 2); assert.match(c.sent[1].t, /20\.11\.2026/);
});

test('تقرير 23:30 القديم (صيغة lastSentDay) ما بيمنع تقرير 03:00 النهائي لنفس اليوم', async () => {
  const c = mkTick();
  fs.writeFileSync(c.file, JSON.stringify({ lastSentDay: '2026-11-20', at: '2026-11-20T22:31:00.000Z' }));
  assert.equal((await DR.tick({ ...c, now: T('2026-11-21T02:00:00+01:00') })).reason, 'done');  // ما في شي مستحق قبل 03:00 (19 انحسب)
  assert.equal(c.sent.length, 0);
  const r = await DR.tick({ ...c, now: T('2026-11-21T03:00:00+01:00') });
  assert.equal(r.sent, true); assert.equal(r.day, '2026-11-20');
  assert.equal((await DR.tick({ ...c, now: T('2026-11-21T03:01:00+01:00') })).reason, 'done');
});

test('السيرفر كان طافي 03:00: بيبعت لما يرجع، آخر يوم بس', async () => {
  const c = mkTick();
  const r = await DR.tick({ ...c, now: T('2026-11-21T11:00:00+01:00') });
  assert.equal(r.sent, true); assert.equal(r.day, '2026-11-20'); assert.equal(c.sent.length, 1);
});

test('تقرير 03:00 بيشمل طلب الساعة 01:00 ومقارنة مع نفس اليوم الأسبوع الماضي', async () => {
  const d = mk(); sale(d, DAY, 1000); sale(d, DAY, 800, 'CASH', {}, new Date('2026-11-21T01:00:00+01:00').toISOString()); sale(d, LAST, 1000);
  const c = mkTick(); c.readData = () => d;
  const r = await DR.tick({ ...c, now: T('2026-11-21T03:00:00+01:00') });
  assert.equal(r.sent, true);
  assert.match(c.sent[0].t, /20\.11\.2026/); assert.match(c.sent[0].t, /الطلبات: 2/); assert.match(c.sent[0].t, /18,00 €/); assert.match(c.sent[0].t, /مقارنة مع 13\.11\.2026/);
});

test('قراءة بس: البيانات ما بتتغيّر', () => {
  const d = mk(); sale(d, DAY, 1000); const before = JSON.stringify(d);
  DR.compose(d, DAY); assert.equal(JSON.stringify(d), before);
});
