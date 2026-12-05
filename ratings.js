'use strict';
// ratings.js — التقييمات ⭐ + رفع التقييمات (Lieferando / Uber Eats / Google / TripAdvisor).
// ملف لحالو: data/ratings.json (بالنسخ الاحتياطي). كل المنطق دوال صافية → بيتجرّب بدون سيرفر.
//  • رقم أسبوعي لكل منصة (الأسبوع من الاثنين). نفس المنصة + نفس الأسبوع = بيستبدل القديم.
//  • الفرق عن آخر أسبوع متسجّل قبلو؛ أول أسبوع بلا مقارنة، والأسابيع الناقصة بتنعدّ.
//  • هدف لكل منصة + «كم تقييم 5 نجوم ناقصنا» (تقريبي لأنو المنصات بتدوّر المعدل).
//  • الشكاوى: سبب + «ردّينا؟» + علامة إذا مرق 48 ساعة بلا رد. ما في إرسال: الرد المقترح للنسخ بس.
//  • مشكلة الأسبوع: أكتر سبب شكوى بآخر 28 يوم.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PLATFORMS = ['lieferando', 'uber', 'google', 'tripadvisor'];
const PLATFORM_NAMES = { lieferando: 'Lieferando', uber: 'Uber Eats', google: 'Google', tripadvisor: 'TripAdvisor' };
const REASONS = ['late', 'cold', 'wrong', 'taste', 'packaging'];
const DEFAULT_TARGETS = { lieferando: 4.5, uber: 4.6, google: 4.6, tripadvisor: 4.5 };
const REPLY_HOURS = 48;
const PROBLEM_DAYS = 28;
const KEEP_SNAPSHOTS = 2000;
const KEEP_COMPLAINTS = 500;
const DAY = 86400000;

const pad = n => String(n).padStart(2, '0');
const str = v => (v == null ? '' : String(v));
const ymd = ms => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const weekStart = ms => { const d = new Date(ms); const back = (d.getDay() + 6) % 7; return ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate() - back).getTime()); };
const dayNum = s => { const [y, m, d] = s.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / DAY); };
const isYmd = s => /^\d{4}-\d{2}-\d{2}$/.test(str(s)) && Number.isFinite(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
const isMonday = s => isYmd(s) && new Date(s + 'T00:00:00Z').getUTCDay() === 1;
const round2 = n => Math.round(n * 100) / 100;
const iso = v => { const t = Date.parse(v); return Number.isFinite(t) ? new Date(t).toISOString() : null; };

function emptyState() {
  return { version: 1, targets: { ...DEFAULT_TARGETS }, snapshots: [], complaints: [], fixes: {}, settings: { googleReviewUrl: '' } };
}

function validTarget(v) { const n = Number(v); return Number.isFinite(n) && n >= 1 && n < 5 ? round2(n) : null; }
function validUrl(v) { const s = str(v).trim(); return /^https:\/\/[^\s<>"']{4,300}$/.test(s) ? s : ''; }

function normalize(st) {
  const o = st && typeof st === 'object' ? st : {};
  const t = o.targets && typeof o.targets === 'object' ? o.targets : {};
  const targets = {};
  for (const p of PLATFORMS) targets[p] = validTarget(t[p]) ?? DEFAULT_TARGETS[p];
  const snapshots = (Array.isArray(o.snapshots) ? o.snapshots : [])
    .filter(s => s && PLATFORMS.includes(s.platform) && isMonday(s.week) && Number(s.rating) >= 1 && Number(s.rating) <= 5 && Number.isInteger(Number(s.count)) && Number(s.count) >= 0)
    .map(s => ({ platform: s.platform, week: s.week, rating: round2(Number(s.rating)), count: Number(s.count), at: iso(s.at) || new Date(0).toISOString(), by: str(s.by).slice(0, 60) }))
    .slice(-KEEP_SNAPSHOTS);
  const complaints = (Array.isArray(o.complaints) ? o.complaints : [])
    .filter(c => c && str(c.id) && PLATFORMS.includes(c.platform) && REASONS.includes(c.reason) && iso(c.createdAt))
    .map(c => ({
      id: str(c.id).slice(0, 40), platform: c.platform, reason: c.reason, text: str(c.text).slice(0, 1000),
      createdAt: iso(c.createdAt), by: str(c.by).slice(0, 60),
      repliedAt: iso(c.repliedAt), repliedBy: str(c.repliedBy).slice(0, 60),
      status: c.status === 'closed' ? 'closed' : 'open', closedAt: iso(c.closedAt), closedBy: str(c.closedBy).slice(0, 60),
    }))
    .slice(-KEEP_COMPLAINTS);
  const fixes = {};
  const f = o.fixes && typeof o.fixes === 'object' ? o.fixes : {};
  for (const [wk, v] of Object.entries(f)) if (isMonday(wk) && v && REASONS.includes(v.reason) && iso(v.at)) fixes[wk] = { reason: v.reason, at: iso(v.at), by: str(v.by).slice(0, 60) };
  const s = o.settings && typeof o.settings === 'object' ? o.settings : {};
  return { version: 1, targets, snapshots, complaints, fixes, settings: { googleReviewUrl: validUrl(s.googleReviewUrl) } };
}

function load(file) { try { return normalize(JSON.parse(fs.readFileSync(file, 'utf8'))); } catch (e) { return emptyState(); } }
function write(file, st) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + '.tmp', JSON.stringify(st));
  fs.renameSync(file + '.tmp', file);
}

// كم تقييم 5 نجوم لازم يجي لحتى المعدل يوصل للهدف. 0 = وصلنا. null = ما فينا نحسب.
function neededFiveStars(rating, count, target) {
  const r = Number(rating), c = Number(count), t = Number(target);
  if (!Number.isFinite(r) || !Number.isFinite(c) || c < 0 || !Number.isFinite(t) || t < 1 || t >= 5) return null;
  if (r >= t) return 0;
  return Math.max(1, Math.ceil(((t - r) * c) / (5 - t) - 1e-9));
}

// ── الأرقام الأسبوعية ──
function addSnapshot(state, input, user = '', now = Date.now()) {
  const p = input && typeof input === 'object' ? input : {};
  if (!PLATFORMS.includes(p.platform)) return { ok: false, error: 'bad-platform' };
  const rating = Number(p.rating);
  if (str(p.rating).trim() === '' || !Number.isFinite(rating) || rating < 1 || rating > 5) return { ok: false, error: 'bad-rating' };
  const count = Number(p.count);
  if (str(p.count).trim() === '' || !Number.isInteger(count) || count < 0) return { ok: false, error: 'bad-count' };
  let week = weekStart(now);
  if (p.week != null && str(p.week) !== '') {
    if (!isYmd(p.week)) return { ok: false, error: 'bad-week' };
    week = weekStart(Date.parse(p.week + 'T12:00:00'));
    if (week > weekStart(now)) return { ok: false, error: 'future-week' };
  }
  const st = normalize(state);
  st.snapshots = st.snapshots.filter(s => !(s.platform === p.platform && s.week === week));
  st.snapshots.push({ platform: p.platform, week, rating: round2(rating), count, at: new Date(now).toISOString(), by: str(user).slice(0, 60) });
  st.snapshots.sort((a, b) => (a.week < b.week ? -1 : a.week > b.week ? 1 : 0));
  st.snapshots = st.snapshots.slice(-KEEP_SNAPSHOTS);
  return { ok: true, state: st };
}

function setTarget(state, platform, value) {
  if (!PLATFORMS.includes(platform)) return { ok: false, error: 'bad-platform' };
  const t = validTarget(value);
  if (t == null) return { ok: false, error: 'bad-target' };
  const st = normalize(state);
  st.targets[platform] = t;
  return { ok: true, state: st };
}

function setSettings(state, patch) {
  const p = patch && typeof patch === 'object' ? patch : {};
  const st = normalize(state);
  if ('googleReviewUrl' in p) {
    const raw = str(p.googleReviewUrl).trim();
    const url = validUrl(raw);
    if (raw && !url) return { ok: false, error: 'bad-url' };
    st.settings.googleReviewUrl = url;
  }
  return { ok: true, state: st };
}

function platformSummary(st, platform, now) {
  const list = st.snapshots.filter(s => s.platform === platform).sort((a, b) => (a.week < b.week ? -1 : 1));
  const latest = list[list.length - 1] || null;
  const prev = list[list.length - 2] || null;
  const thisWeek = weekStart(now);
  const target = st.targets[platform];
  const out = { platform, name: PLATFORM_NAMES[platform], target, latest, previous: prev, firstWeek: !!latest && !prev, deltaRating: null, deltaCount: null, missingWeeks: 0, enteredThisWeek: !!latest && latest.week === thisWeek, needed: null, reached: false };
  if (latest && prev) {
    out.deltaRating = round2(latest.rating - prev.rating);
    out.deltaCount = latest.count - prev.count;
    out.missingWeeks = Math.max(0, Math.round((dayNum(latest.week) - dayNum(prev.week)) / 7) - 1);
  }
  if (latest) {
    out.needed = neededFiveStars(latest.rating, latest.count, target);
    out.reached = out.needed === 0;
  }
  return out;
}

// ── الشكاوى ──
function addComplaint(state, input, user = '', now = Date.now()) {
  const p = input && typeof input === 'object' ? input : {};
  if (!PLATFORMS.includes(p.platform)) return { ok: false, error: 'bad-platform' };
  if (!REASONS.includes(p.reason)) return { ok: false, error: 'bad-reason' };
  let createdAt = new Date(now).toISOString();
  if (p.date != null && str(p.date) !== '' && isYmd(p.date)) {
    // تاريخ بلا ساعة: اليوم = هلق، يوم قديم = الضهر، يوم جاي = غلط
    if (p.date > ymd(now)) return { ok: false, error: 'future-date' };
    if (p.date < ymd(now)) createdAt = new Date(Date.parse(p.date + 'T12:00:00')).toISOString();
  } else if (p.date != null && str(p.date) !== '') {
    const t = Date.parse(str(p.date));
    if (!Number.isFinite(t)) return { ok: false, error: 'bad-date' };
    if (t > now + 60000) return { ok: false, error: 'future-date' };
    createdAt = new Date(t).toISOString();
  }
  const st = normalize(state);
  const c = { id: 'r' + crypto.randomBytes(6).toString('hex'), platform: p.platform, reason: p.reason, text: str(p.text).trim().slice(0, 1000), createdAt, by: str(user).slice(0, 60), repliedAt: null, repliedBy: '', status: 'open', closedAt: null, closedBy: '' };
  st.complaints.push(c);
  st.complaints = st.complaints.slice(-KEEP_COMPLAINTS);
  return { ok: true, state: st, complaint: c };
}

function updateComplaint(state, id, action, user = '', now = Date.now()) {
  const st = normalize(state);
  const c = st.complaints.find(x => x.id === str(id));
  if (!c) return { ok: false, error: 'not-found' };
  const at = new Date(now).toISOString(), by = str(user).slice(0, 60);
  if (action === 'replied') { if (!c.repliedAt) { c.repliedAt = at; c.repliedBy = by; } }
  else if (action === 'close') { if (c.status !== 'closed') { c.status = 'closed'; c.closedAt = at; c.closedBy = by; } }
  else if (action === 'reopen') { c.status = 'open'; c.closedAt = null; c.closedBy = ''; }
  else return { ok: false, error: 'bad-action' };
  return { ok: true, state: st, complaint: c };
}

function complaintView(c, now) {
  const ageHours = Math.max(0, Math.floor((now - Date.parse(c.createdAt)) / 3600000));
  return { ...c, ageHours, overdue: !c.repliedAt && c.status === 'open' && ageHours >= REPLY_HOURS, reply: replyTemplate(c.reason) };
}

// ── مشكلة الأسبوع ──
function weekProblem(st, now) {
  const from = now - PROBLEM_DAYS * DAY;
  const counts = Object.fromEntries(REASONS.map(r => [r, 0]));
  const lastAt = {};
  for (const c of st.complaints) {
    const t = Date.parse(c.createdAt);
    if (t < from || t > now) continue;
    counts[c.reason]++;
    lastAt[c.reason] = Math.max(lastAt[c.reason] || 0, t);
  }
  const total = REASONS.reduce((s, r) => s + counts[r], 0);
  if (!total) return null;
  // الأكتر عدداً؛ وإذا تعادلوا: الأحدث
  const reason = REASONS.slice().sort((a, b) => counts[b] - counts[a] || (lastAt[b] || 0) - (lastAt[a] || 0))[0];
  const week = weekStart(now);
  const fix = st.fixes[week];
  return { reason, count: counts[reason], total, counts, days: PROBLEM_DAYS, week, done: !!fix && fix.reason === reason, doneAt: fix && fix.reason === reason ? fix.at : null, doneBy: fix && fix.reason === reason ? fix.by : '' };
}

function markFixDone(state, reason, user = '', now = Date.now()) {
  if (!REASONS.includes(reason)) return { ok: false, error: 'bad-reason' };
  const st = normalize(state);
  st.fixes[weekStart(now)] = { reason, at: new Date(now).toISOString(), by: str(user).slice(0, 60) };
  return { ok: true, state: st };
}

// ── رد مقترح بالألماني (للنسخ بس) ──
const REPLIES = {
  late: 'Hallo, vielen Dank für Ihr Feedback und entschuldigen Sie bitte die lange Wartezeit. Das entspricht nicht unserem Anspruch – wir haben unsere Abläufe in Küche und Lieferung überprüft, damit Ihr Essen künftig schneller bei Ihnen ist. Wir würden uns freuen, Sie bald wieder bei Flamo begrüßen zu dürfen. Ihr Flamo-Team',
  cold: 'Hallo, danke für Ihre ehrliche Rückmeldung und entschuldigen Sie bitte, dass Ihr Essen nicht warm angekommen ist. Wir haben unsere Verpackung und die Übergabe an die Lieferung überprüft, damit das nicht wieder passiert. Wir hoffen, Sie geben uns noch eine Chance. Ihr Flamo-Team',
  wrong: 'Hallo, vielen Dank für Ihren Hinweis und entschuldigen Sie bitte den Fehler bei Ihrer Bestellung. Wir kontrollieren jede Bestellung vor der Übergabe und haben diesen Fall mit dem Team besprochen. Melden Sie sich gerne direkt bei uns unter +49 2162 5013538 – wir finden eine Lösung. Ihr Flamo-Team',
  taste: 'Hallo, danke, dass Sie sich die Zeit für Ihr Feedback genommen haben. Schade, dass es Ihnen diesmal nicht geschmeckt hat – wir geben Ihre Rückmeldung direkt an unsere Küche weiter. Wir würden uns freuen, Sie beim nächsten Mal zu überzeugen. Ihr Flamo-Team',
  packaging: 'Hallo, vielen Dank für Ihre Rückmeldung und entschuldigen Sie bitte, dass die Verpackung nicht in Ordnung war. Wir haben unsere Verpackung überprüft und achten künftig noch genauer darauf. Wir hoffen, Sie bald wieder bei Flamo begrüßen zu dürfen. Ihr Flamo-Team',
};
function replyTemplate(reason) { return REPLIES[reason] || ''; }

// ── الحالة كاملة للصفحة ──
function status(state, now = Date.now()) {
  const st = normalize(state);
  const complaints = st.complaints.map(c => complaintView(c, now)).sort((a, b) => (a.status !== b.status ? (a.status === 'open' ? -1 : 1) : Date.parse(b.createdAt) - Date.parse(a.createdAt)));
  const open = complaints.filter(c => c.status === 'open');
  return {
    week: weekStart(now),
    platforms: PLATFORMS.map(p => platformSummary(st, p, now)),
    complaints,
    openCount: open.length,
    overdueCount: open.filter(c => c.overdue).length,
    unrepliedCount: open.filter(c => !c.repliedAt).length,
    problem: weekProblem(st, now),
    settings: st.settings,
    reasons: REASONS,
    replyHours: REPLY_HOURS,
  };
}

module.exports = { PLATFORMS, PLATFORM_NAMES, REASONS, DEFAULT_TARGETS, REPLY_HOURS, PROBLEM_DAYS, emptyState, normalize, load, write, neededFiveStars, addSnapshot, setTarget, setSettings, addComplaint, updateComplaint, markFixDone, weekProblem, replyTemplate, status, weekStart, ymd };
