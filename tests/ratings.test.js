'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const R = require('../ratings.js');
// محلي: السبت 05.12.2026 (الأسبوع من الاثنين 30.11)
const at = (m, d, h = 12) => new Date(2026, m - 1, d, h, 0).getTime();
const NOW = at(12, 5);
const add = (s, p, rating, count, week, now = NOW) => { const r = R.addSnapshot(s, { platform: p, rating, count, week }, 'Omar', now); assert.equal(r.ok, true, r.error); return r.state; };
const pf = (st, p, now = NOW) => R.status(st, now).platforms.find(x => x.platform === p);

test('المنصات الأربعة موجودة بالترتيب، وبلا بيانات ما في أرقام', () => {
  const s = R.status(R.emptyState(), NOW);
  assert.deepEqual(s.platforms.map(p => p.platform), ['lieferando', 'uber', 'google', 'tripadvisor']);
  assert.equal(s.week, '2026-11-30');
  for (const p of s.platforms) { assert.equal(p.latest, null); assert.equal(p.needed, null); assert.equal(p.enteredThisWeek, false); }
  assert.equal(s.problem, null);
  assert.equal(s.complaints.length, 0);
});

test('أول أسبوع: بلا مقارنة', () => {
  const s = add(R.emptyState(), 'lieferando', 4.3, 812);
  const p = pf(s, 'lieferando');
  assert.equal(p.firstWeek, true);
  assert.equal(p.deltaRating, null);
  assert.equal(p.deltaCount, null);
  assert.equal(p.enteredThisWeek, true);
  assert.equal(p.latest.week, '2026-11-30');
});

test('الفرق الأسبوعي: التقييم والعدد', () => {
  let s = add(R.emptyState(), 'uber', 4.5, 300, '2026-11-23');
  s = add(s, 'uber', 4.6, 312, '2026-12-02'); // أي يوم بالأسبوع → اثنين الأسبوع
  const p = pf(s, 'uber');
  assert.equal(p.firstWeek, false);
  assert.equal(p.deltaRating, 0.1);
  assert.equal(p.deltaCount, 12);
  assert.equal(p.missingWeeks, 0);
  assert.equal(p.latest.week, '2026-11-30');
});

test('أسبوع ناقص: المقارنة مع آخر أسبوع متسجّل وعدد الأسابيع الناقصة', () => {
  let s = add(R.emptyState(), 'google', 4.4, 150, '2026-11-09');
  s = add(s, 'google', 4.3, 160, '2026-11-30');
  const p = pf(s, 'google');
  assert.equal(p.deltaRating, -0.1);
  assert.equal(p.missingWeeks, 2); // 16.11 و 23.11
});

test('نفس المنصة ونفس الأسبوع: بيستبدل القديم', () => {
  let s = add(R.emptyState(), 'lieferando', 4.2, 800);
  s = add(s, 'lieferando', 4.3, 805);
  assert.equal(s.snapshots.length, 1);
  assert.equal(pf(s, 'lieferando').latest.rating, 4.3);
});

test('أسبوع ما انسجّل: enteredThisWeek = false', () => {
  const s = add(R.emptyState(), 'lieferando', 4.2, 800, '2026-11-23');
  assert.equal(pf(s, 'lieferando').enteredThisWeek, false);
});

test('قيم غلط بتنرفض: تقييم برّا 1–5، عدد سالب أو كسر، منصة غلط، أسبوع بالمستقبل', () => {
  const s = R.emptyState();
  const bad = (p, err) => assert.equal(R.addSnapshot(s, p, '', NOW).error, err);
  bad({ platform: 'lieferando', rating: 5.1, count: 1 }, 'bad-rating');
  bad({ platform: 'lieferando', rating: 0.9, count: 1 }, 'bad-rating');
  bad({ platform: 'lieferando', rating: '', count: 1 }, 'bad-rating');
  bad({ platform: 'lieferando', rating: 'abc', count: 1 }, 'bad-rating');
  bad({ platform: 'lieferando', rating: 4, count: -1 }, 'bad-count');
  bad({ platform: 'lieferando', rating: 4, count: 2.5 }, 'bad-count');
  bad({ platform: 'lieferando', rating: 4, count: '' }, 'bad-count');
  bad({ platform: 'yelp', rating: 4, count: 1 }, 'bad-platform');
  bad({ platform: 'lieferando', rating: 4, count: 1, week: '2026-12-07' }, 'future-week');
  bad({ platform: 'lieferando', rating: 4, count: 1, week: '2026-13-01' }, 'bad-week');
  assert.equal(R.addSnapshot(s, { platform: 'lieferando', rating: 1, count: 0 }, '', NOW).ok, true);
  assert.equal(R.addSnapshot(s, { platform: 'lieferando', rating: 5, count: 0 }, '', NOW).ok, true);
});

test('الهدف: كم تقييم 5 نجوم ناقصنا', () => {
  // (4.6−4.3)×812 / (5−4.6) = 609
  assert.equal(R.neededFiveStars(4.3, 812, 4.6), 609);
  assert.equal(R.neededFiveStars(4.0, 10, 4.5), 10);
  assert.equal(R.neededFiveStars(4.49, 1, 4.5), 1); // أقل شي 1
  assert.equal(R.neededFiveStars(4.6, 100, 4.5), 0); // وصلنا
  assert.equal(R.neededFiveStars(4.5, 100, 4.5), 0);
  assert.equal(R.neededFiveStars(4.0, 0, 4.5), 1);
  assert.equal(R.neededFiveStars(4, 10, 5), null); // مستحيل
  assert.equal(R.neededFiveStars(4, 10, 5.5), null);
  const s = add(R.emptyState(), 'lieferando', 4.3, 812);
  const p = pf(s, 'lieferando');
  assert.equal(p.target, 4.5);
  assert.equal(p.needed, 325); // (4.5−4.3)×812 / 0.5 = 324.8
  assert.equal(p.reached, false);
});

test('تعديل الهدف: 1 ≤ الهدف < 5، والهدف أقل من الحالي = وصلنا', () => {
  let s = add(R.emptyState(), 'google', 4.7, 90);
  assert.equal(R.setTarget(s, 'google', 5).error, 'bad-target');
  assert.equal(R.setTarget(s, 'google', 5.2).error, 'bad-target');
  assert.equal(R.setTarget(s, 'google', 0.5).error, 'bad-target');
  assert.equal(R.setTarget(s, 'google', 'x').error, 'bad-target');
  assert.equal(R.setTarget(s, 'nope', 4).error, 'bad-platform');
  s = R.setTarget(s, 'google', 4.5).state;
  const p = pf(s, 'google');
  assert.equal(p.target, 4.5);
  assert.equal(p.reached, true);
  assert.equal(p.needed, 0);
});

test('الشكاوى: إضافة، ردّينا، إقفال، فتح من جديد', () => {
  let r = R.addComplaint(R.emptyState(), { platform: 'lieferando', reason: 'cold', text: 'Pommes kalt' }, 'Omar', NOW);
  assert.equal(r.ok, true);
  const id = r.complaint.id;
  let s = r.state;
  let c = R.status(s, NOW).complaints[0];
  assert.equal(c.status, 'open');
  assert.equal(c.repliedAt, null);
  assert.match(c.reply, /Flamo-Team$/);
  s = R.updateComplaint(s, id, 'replied', 'Ali', NOW + 1000).state;
  assert.equal(R.status(s, NOW).complaints[0].repliedBy, 'Ali');
  s = R.updateComplaint(s, id, 'close', 'Ali', NOW + 2000).state;
  let st = R.status(s, NOW);
  assert.equal(st.complaints[0].status, 'closed');
  assert.equal(st.openCount, 0);
  s = R.updateComplaint(s, id, 'reopen', 'Ali', NOW + 3000).state;
  assert.equal(R.status(s, NOW).openCount, 1);
  assert.equal(R.updateComplaint(s, 'nope', 'close').error, 'not-found');
  assert.equal(R.updateComplaint(s, id, 'delete').error, 'bad-action');
  assert.equal(R.addComplaint(s, { platform: 'lieferando', reason: 'rude' }).error, 'bad-reason');
  assert.equal(R.addComplaint(s, { platform: 'x', reason: 'cold' }).error, 'bad-platform');
  assert.equal(R.addComplaint(s, { platform: 'google', reason: 'cold', date: '2026-12-09' }, '', NOW).error, 'future-date');
});

test('تاريخ اليوم قبل الضهر مقبول (مو «بالمستقبل»)، ووقتو = هلق', () => {
  const morning = at(12, 5, 9);
  const r = R.addComplaint(R.emptyState(), { platform: 'google', reason: 'late', date: '2026-12-05' }, '', morning);
  assert.equal(r.ok, true, r.error);
  assert.equal(Date.parse(r.complaint.createdAt), morning);
  assert.equal(R.addComplaint(R.emptyState(), { platform: 'google', reason: 'late', date: '2026-12-06' }, '', morning).error, 'future-date');
  assert.equal(R.addComplaint(R.emptyState(), { platform: 'google', reason: 'late', date: 'gestern' }, '', morning).error, 'bad-date');
});

test('الـ 48 ساعة: علامة إذا ما ردّينا، وبتروح بعد الرد أو الإقفال', () => {
  let r = R.addComplaint(R.emptyState(), { platform: 'uber', reason: 'late', date: '2026-12-03' }, '', NOW); // 03.12 12:00
  let s = r.state;
  const id = r.complaint.id;
  assert.equal(R.status(s, at(12, 5, 11)).complaints[0].overdue, false); // 47 ساعة
  const st = R.status(s, at(12, 5, 12));
  assert.equal(st.complaints[0].overdue, true); // 48 ساعة
  assert.equal(st.complaints[0].ageHours, 48);
  assert.equal(st.overdueCount, 1);
  assert.equal(R.status(R.updateComplaint(s, id, 'replied', '', NOW).state, NOW).complaints[0].overdue, false);
  assert.equal(R.status(R.updateComplaint(s, id, 'close', '', NOW).state, NOW).complaints[0].overdue, false);
});

test('مشكلة الأسبوع: أكتر سبب بآخر 28 يوم، والتعادل للأحدث، والقديم ما بينحسب', () => {
  let s = R.emptyState();
  const c = (reason, date) => { s = R.addComplaint(s, { platform: 'lieferando', reason, date }, '', NOW).state; };
  c('wrong', '2026-10-01'); c('wrong', '2026-10-02'); c('wrong', '2026-10-03'); // أقدم من 28 يوم
  c('late', '2026-11-20'); c('cold', '2026-11-25'); c('late', '2026-12-01'); c('cold', '2026-12-04');
  const p = R.status(s, NOW).problem;
  assert.equal(p.reason, 'cold'); // 2–2، والبرودة أحدث
  assert.equal(p.count, 2);
  assert.equal(p.total, 4);
  assert.equal(p.counts.wrong, 0);
  assert.equal(p.done, false);
});

test('مشكلة الأسبوع: «انعمل» لهالأسبوع بس، وسبب مختلف ما بيعلّمها', () => {
  let s = R.addComplaint(R.emptyState(), { platform: 'google', reason: 'taste' }, '', NOW).state;
  s = R.markFixDone(s, 'taste', 'Omar', NOW).state;
  assert.equal(R.status(s, NOW).problem.done, true);
  assert.equal(R.status(s, NOW).problem.doneBy, 'Omar');
  assert.equal(R.status(s, at(12, 8)).problem.done, false); // أسبوع جديد
  const s2 = R.markFixDone(s, 'late', 'Omar', NOW).state;
  assert.equal(R.status(s2, NOW).problem.done, false);
  assert.equal(R.markFixDone(s, 'x').error, 'bad-reason');
});

test('رابط تقييم Google: https بس', () => {
  const s = R.emptyState();
  assert.equal(R.setSettings(s, { googleReviewUrl: 'javascript:alert(1)' }).error, 'bad-url');
  assert.equal(R.setSettings(s, { googleReviewUrl: 'http://g.page/r/x' }).error, 'bad-url');
  const ok = R.setSettings(s, { googleReviewUrl: 'https://g.page/r/abc123/review' });
  assert.equal(ok.state.settings.googleReviewUrl, 'https://g.page/r/abc123/review');
  assert.equal(R.setSettings(ok.state, { googleReviewUrl: '' }).state.settings.googleReviewUrl, '');
});

test('الرد المقترح: ألماني لكل سبب', () => {
  for (const r of R.REASONS) assert.match(R.replyTemplate(r), /^Hallo,.*Flamo-Team$/);
  assert.equal(R.replyTemplate('x'), '');
});

test('الحفظ والقراءة: نفس البيانات، والملف الخربان = حالة فاضية، والقيم الغلط بالملف بتنشال', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ratings-'));
  try {
    const file = path.join(dir, 'sub', 'ratings.json');
    assert.deepEqual(R.load(file), R.emptyState());
    let s = add(R.emptyState(), 'lieferando', 4.3, 812);
    s = R.addComplaint(s, { platform: 'uber', reason: 'packaging', text: 'Tüte gerissen' }, 'Ali', NOW).state;
    s = R.setTarget(s, 'uber', 4.7).state;
    s = R.markFixDone(s, 'packaging', 'Ali', NOW).state;
    R.write(file, s);
    const back = R.load(file);
    assert.deepEqual(back, s);
    assert.deepEqual(R.status(back, NOW), R.status(s, NOW));
    fs.writeFileSync(file, '{kaputt');
    assert.deepEqual(R.load(file), R.emptyState());
    fs.writeFileSync(file, JSON.stringify({ targets: { google: 9 }, snapshots: [{ platform: 'google', week: '2026-11-30', rating: 7, count: 1 }, { platform: 'google', week: '2026-12-01', rating: 4, count: 1 }], complaints: [{ id: 'a', platform: 'google', reason: 'nope', createdAt: '2026-12-01' }] }));
    const cleaned = R.load(file);
    assert.equal(cleaned.targets.google, 4.6);
    assert.equal(cleaned.snapshots.length, 0); // تقييم 7 + أسبوع مو اثنين
    assert.equal(cleaned.complaints.length, 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
