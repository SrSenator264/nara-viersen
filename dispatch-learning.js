'use strict';
// dispatch-learning.js — البرنامج بيتعلّم من التوصيلات الحقيقية.
// كل ما سائق يسلّم طلب، منقارن الوقت الحقيقي للمشوار مع تقديرنا، ومنحفظ النسبة.
// بعدين التقدير لكل منطقة (رمز بريدي) بينضرب بالنسبة المتعلّمة: إذا Süchteln دايماً أبطأ بـ 30%، النظام بيعرف.
// وكمان حسب الوقت: كل خانة (منطقة + نوع اليوم + فترة) إلها ذاكرتها، فزحمة الجمعة ما بتنمسح بطلبات التلاتاء.

const MAX_SAMPLES = 400;     // آخر 400 مشوار بالتفصيل (للمناطق والمعامل العام)
const SLOT_KEEP = 60;        // كل خانة بتحفظ آخر 60 مشوار إلها
const SLOT_MIN = 8;          // أقل عدد لنثق بخانة لحالها، وإلا منرجع لمعامل المنطقة
const ZONE_MIN = 5;          // أقل عدد عينات لنثق بمنطقة لحالها
const RECENT = 40;           // منحسب من آخر 40 عينة
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

function median(xs) {
  if (!xs.length) return null;
  const s = xs.slice().sort((a, b) => a - b), m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// الخانة الزمنية بتوقيت ألمانيا: WD = الإثنين-الخميس، WE = الجمعة-الأحد؛ DAY قبل 17، EVE من 17 لـ 20، LATE بعد 20.
// بعد نص الليل (قبل 5 الصبح) بينحسب لليلة اللي قبلها، متل يوم الشغل.
const berlin = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', weekday: 'short', hour: '2-digit', hourCycle: 'h23' });
const berlinParts = ms => Object.fromEntries(berlin.formatToParts(new Date(ms)).map(p => [p.type, p.value]));
function slotOf(at) {
  const t = typeof at === 'number' ? at : Date.parse(at);
  const ms = Number.isFinite(t) ? t : Date.now();
  const hour = Number(berlinParts(ms).hour);
  const weekday = berlinParts(hour < 5 ? ms - 5 * 3600000 : ms).weekday;
  return (/Fri|Sat|Sun/.test(weekday) ? 'WE' : 'WD') + '-' + (hour < 5 || hour >= 20 ? 'LATE' : hour >= 17 ? 'EVE' : 'DAY');
}

function addToSlot(slots, s) {
  if (!s.zone || s.zone === 'RETURN') return;
  const xs = (slots[s.zone + '|' + slotOf(s.at)] ??= []);
  xs.push(s.ratio);
  if (xs.length > SLOT_KEEP) xs.splice(0, xs.length - SLOT_KEEP);
}
function slotsFrom(samples) { const slots = {}; for (const s of samples) addToSlot(slots, s); return slots; }

function store(data) {
  const L = (data.dispatchLearning ??= { samples: [] });
  L.samples ??= [];
  L.slots ??= slotsFrom(L.samples); // داتا قديمة بدون خانات: منبنيها من الموجود
  L.total ??= L.samples.length;
  return L;
}

// عينة: مشوار من نقطة لنقطة، تقديرنا estMin، والحقيقي actualMin
function makeSample({ zone, estMin, actualMin, km, driverId, at }) {
  if (!(estMin > 0.5) || !(actualMin > 0)) return null;
  const ratio = clamp(actualMin / estMin, 0.4, 3);
  // مشوار غريب جداً (السائق وقف بالطريق مثلاً): منسجّله بس ما منخليه يأثّر كتير
  return { zone: String(zone || ''), ratio: Math.round(ratio * 1000) / 1000, estMin: Math.round(estMin * 10) / 10, actualMin: Math.round(actualMin * 10) / 10, km: km != null ? Math.round(km * 100) / 100 : null, driverId: driverId || null, at: at || new Date().toISOString() };
}

function record(data, trip) {
  const sample = makeSample(trip);
  if (!sample) return null;
  const L = store(data);
  L.samples.push(sample);
  addToSlot(L.slots, sample);
  L.total++;
  if (L.samples.length > MAX_SAMPLES) L.samples.splice(0, L.samples.length - MAX_SAMPLES);
  return sample;
}

// بناء الذاكرة من جديد من قائمة كاملة (إعادة التعلّم من الطلبات القديمة)، مرتبة حسب الوقت
function rebuild(data, samples) {
  const all = samples.slice().sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const L = store(data);
  L.samples = all.slice(-MAX_SAMPLES);
  L.slots = slotsFrom(all);
  L.total = all.length;
  return L;
}

function recordStop(data, { minutes, at }) {
  if (!(minutes > 0) || minutes > 30) return;
  const L = store(data);
  L.stopSamples ??= [];
  L.stopSamples.push({ minutes: Math.round(minutes * 10) / 10, at: at || new Date().toISOString() });
  if (L.stopSamples.length > 200) L.stopSamples.splice(0, L.stopSamples.length - 200);
}

// معامل التصحيح لكل خانة (منطقة + وقت) + لكل منطقة + العام + وقت التسليم المتعلّم (للقراءة بس، ما بيغيّر data)
function model(data) {
  const L = data.dispatchLearning || {}, S = L.samples || [];
  const global = median(S.slice(-RECENT).map(s => s.ratio));
  const byZone = {};
  for (const s of S) (byZone[s.zone] ??= []).push(s.ratio);
  const zones = {};
  for (const [z, xs] of Object.entries(byZone)) if (z && xs.length >= ZONE_MIN) zones[z] = Math.round(median(xs.slice(-RECENT)) * 1000) / 1000;
  const times = {};
  for (const [k, xs] of Object.entries(L.slots || slotsFrom(S))) if (xs.length >= SLOT_MIN) times[k] = Math.round(median(xs) * 1000) / 1000;
  const stops = (L.stopSamples || []).slice(-RECENT).map(x => x.minutes);
  return {
    samples: L.total ?? S.length,
    global: global == null ? 1 : Math.round(global * 1000) / 1000,
    zones,
    times,
    stopMin: stops.length >= ZONE_MIN ? Math.round(median(stops) * 10) / 10 : null,
  };
}

// slot من slotOf() (اختياري): الأدق أولاً، وبعدين المنطقة، وبعدين العام
function factorFor(m, zone, slot) {
  const exact = zone && slot && m.times ? m.times[zone + '|' + slot] : null;
  if (exact != null) return exact;
  if (zone && m.zones[zone] != null) return m.zones[zone];
  return m.global || 1;
}

module.exports = { record, recordStop, makeSample, rebuild, slotOf, model, factorFor, median };
