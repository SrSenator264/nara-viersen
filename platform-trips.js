'use strict';
// platform-trips.js — NARA بيتعلّم الخريطة من سواقينّا وهني عم يشتغلوا بتطبيق Lieferando.
// Lieferando بيسجّل متى السواق استلم الطلب (pickup) ومتى سلّمه (delivered). نحنا منعرف موقع الزبون.
// فكل طلب = مشوار حقيقي بالدقايق. الطلبات اللي انستلمت سوا (نفس السواق، نفس الدقيقة) = جولة وحدة:
// أول زبون من المحل، والتاني من عند الأول، إلخ. وبنقارن الوقت الحقيقي مع تقديرنا ومنتعلّم لكل منطقة.
// منرمي العينات الغلط: سواق كبس "استلمت" و"سلّمت" سوا (أقل من دقيقة)، أو نسي يكبس (أكتر من 45 دقيقة).

const fs = require('fs');
const path = require('path');
const learning = require('./dispatch-learning.js');
const dispatch = require('./dispatch-service.js');
const engine = require('./dispatch-engine.js');
const roads = require('./road-router.js');

const MIN = 60000;
const LEG_MIN = 1, LEG_MAX = 45;          // دقايق: مشوار أقصر أو أطول = كبسة غلط
const SAME_TOUR_MS = 3 * MIN;             // استلام خلال 3 دقايق من نفس السواق = نفس الجولة
const SETTLE_MS = 3 * 3600000;            // جولة ما خلصت بعد 3 ساعات: منتعلّم من اللي خلص منها
const str = v => (v == null ? '' : String(v)).trim();
const iso = v => { const t = Date.parse(v); return Number.isFinite(t) ? new Date(t).toISOString() : null; };

// من JSON الخام تبع Lieferando: بس الأوقات الحقيقية (قبل التسليم، delivery_time هو تقدير مو حقيقة)
function timesFromLieferando(x) {
  const status = str(x && x.status).toLowerCase();
  const pickup = /in_delivery|delivered/.test(status) ? iso(x.delivery_service_pickup_time) : null;
  const delivered = status === 'delivered' ? iso(x.delivery_service_delivery_time) : null;
  const courier = Array.isArray(x && x.couriers) && x.couriers[0] ? str(x.couriers[0].full_name || x.couriers[0].name) : '';
  return { platformPickupAt: pickup, platformDeliveredAt: delivered, courierName: courier };
}

// تعبئة الطلبات القديمة من ملفات الجسر الخام (D:/NARA-Playwright/data/raw)
function backfillFromRaw(data, rawDir) {
  let files = [];
  try { files = fs.readdirSync(rawDir).filter(f => f.endsWith('.json')); } catch { return 0; }
  const byCode = new Map();
  for (const o of data.orders || []) if (str(o.source).toUpperCase() === 'LIEFERANDO') { byCode.set(str(o.externalOrderCode), o); if (o.displayCode) byCode.set('#' + str(o.displayCode), o); }
  let changed = 0;
  for (const f of files) {
    let x; try { x = JSON.parse(fs.readFileSync(path.join(rawDir, f), 'utf8')); } catch { continue; }
    const o = byCode.get(str(x.id)) || byCode.get('#' + str(x.public_reference));
    if (!o) continue;
    const t = timesFromLieferando(x);
    for (const k of ['platformPickupAt', 'platformDeliveredAt']) if (t[k] && o[k] !== t[k]) { o[k] = t[k]; changed++; }
    if (t.courierName && !o.courierName) { o.courierName = t.courierName; changed++; }
  }
  return changed;
}

// الطلبات اللي فيها أوقات حقيقية بس لسا ما إلها موقع على الخريطة (لحتى السيرفر يدوّر عليها)
function missingAddresses(data) {
  const cache = data.geocodeCache || {}, out = new Set();
  for (const o of data.orders || []) {
    if (!o.platformPickupAt || !o.platformDeliveredAt || dispatch.pointOf(o, cache)) continue;
    const a = dispatch.addressOf(o), hit = cache[dispatch.addressKey(a)];
    if (a && !(hit && hit.failedAt)) out.add(a);
  }
  return [...out];
}

// record: وين بتروح العينة (الافتراضي: ذاكرة التعلّم نفسها؛ إعادة التعلّم بتجمعها بقائمة)
function learn(data, now = Date.now(), record = trip => learning.record(data, trip)) {
  const L = (data.dispatchLearning ??= { samples: [] });
  L.platformSeen ??= {};
  const cache = data.geocodeCache || {};
  const shop = dispatch.shopOf(data);
  const tm = dispatch.travelModel(data);
  if (!tm.ready) return { learned: 0, skipped: 0, waiting: 0, missingPos: 0 }; // خريطة الشوارع ناقصة: منستنى، وما منخلط قياسين
  const stopMin = tm.model.stopMin || tm.cfg.stopMin;
  const trips = (data.orders || []).filter(o => o.platformPickupAt && !L.platformSeen[o.id] && !o.isTest)
    .map(o => ({ o, pu: Date.parse(o.platformPickupAt), dl: Date.parse(o.platformDeliveredAt), who: str(o.courierName) || '?' }))
    .filter(t => Number.isFinite(t.pu)).sort((a, b) => a.pu - b.pu);
  // جولات: نفس السواق واستلام متقارب
  const tours = [];
  for (const t of trips) {
    const tour = tours.find(x => x.who === t.who && t.pu - x.last <= SAME_TOUR_MS);
    if (tour) { tour.items.push(t); tour.last = t.pu; } else tours.push({ who: t.who, start: t.pu, last: t.pu, items: [t] });
  }
  const res = { learned: 0, skipped: 0, waiting: 0, missingPos: 0 };
  for (const tour of tours) {
    const open = tour.items.some(t => !Number.isFinite(t.dl));
    if (open && now - tour.start < SETTLE_MS) { res.waiting += tour.items.length; continue; } // لسا عم يوزّع
    if (tour.items.some(t => Number.isFinite(t.dl) && !dispatch.pointOf(t.o, cache))) { res.missingPos++; continue; } // ناطرين الموقع
    const done = tour.items.filter(t => Number.isFinite(t.dl)).sort((a, b) => a.dl - b.dl);
    let from = shop, fromT = tour.start, prevDl = null;
    for (const t of done) {
      const to = dispatch.pointOf(t.o, cache);
      const startT = prevDl == null ? fromT : prevDl + stopMin * MIN;
      const actualMin = (t.dl - startT) / MIN;
      const tapTogether = prevDl != null ? t.dl - prevDl < 30000 : t.dl - t.pu < 30000;
      if (!tapTogether && actualMin >= LEG_MIN && actualMin <= LEG_MAX && record({ orderId: t.o.id, zone: str((t.o.delivery || {}).postal || (t.o.delivery || {}).postalCode).slice(0, 5), estMin: tm.base(from, to), actualMin, km: engine.haversineKm(from, to), driverId: 'LIEFERANDO:' + t.who, at: new Date(t.dl).toISOString() })) {
        L.platformSeen[t.o.id] = 'LEARNED'; res.learned++;
      } else { L.platformSeen[t.o.id] = 'SKIPPED'; res.skipped++; }
      from = to; prevDl = t.dl;
    }
    for (const t of tour.items) if (!L.platformSeen[t.o.id]) L.platformSeen[t.o.id] = 'NO_DELIVERY';
  }
  // ما منخلي القائمة تكبر للأبد
  const ids = Object.keys(L.platformSeen);
  if (ids.length > 5000) for (const id of ids.slice(0, ids.length - 5000)) delete L.platformSeen[id];
  L.platformLearned = (L.platformLearned || 0) + res.learned;
  return res;
}

// كل المشاوير القديمة بقياس واحد ('line' أو 'road')، بدون ما نلمس data
function collect(data, orders, now, measure) {
  const old = data.dispatchLearning || {}, samples = [], byOrder = new Map();
  const scratch = { settings: data.settings, geocodeCache: data.geocodeCache, orders, dispatchLearning: { samples: [], stopSamples: old.stopSamples || [], measure } };
  const res = learn(scratch, now, trip => { const s = learning.makeSample(trip); if (s) { samples.push(s); byOrder.set(String(trip.orderId), s); } return s; });
  return { res, samples, byOrder, seen: scratch.dispatchLearning.platformSeen };
}

// مين أدق؟ منتعلّم من أول 80% من المشاوير ومنتوقع آخر 20%، بنفس المشاوير للقياسين. النتيجة: معدل الغلط بالدقايق. null = مشاوير قليلة
const TEST_MIN_TRIPS = 150;
function compareMeasures(line, road) {
  const ids = [...line.byOrder.keys()].filter(id => road.byOrder.has(id)).sort((a, b) => Date.parse(line.byOrder.get(a).at) - Date.parse(line.byOrder.get(b).at));
  if (ids.length < TEST_MIN_TRIPS) return null;
  const cut = Math.floor(ids.length * 0.8);
  const error = by => {
    const scratch = {}; learning.rebuild(scratch, ids.slice(0, cut).map(id => by.get(id)));
    const m = learning.model(scratch), test = ids.slice(cut).map(id => by.get(id));
    return Math.round(test.reduce((sum, s) => sum + Math.abs(s.estMin * learning.factorFor(m, s.zone, learning.slotOf(s.at)) - s.actualMin), 0) / test.length * 100) / 100;
  };
  return { trips: ids.length, tested: ids.length - cut, lineErrorMin: error(line.byOrder), roadErrorMin: error(road.byOrder) };
}

// إعادة التعلّم من كل طلبات Lieferando القديمة (مع الأرشيف): أول مرة، وكل ما تتغيّر خريطة الشوارع أو موقع المحل.
// هون كمان بينقرر القياس: الشوارع الحقيقية بتتفعّل بس إذا طلع توقّعها أدق من الخط المستقيم على مشاويرنا نحنا.
// allOrders = طلبات الملف الأساسي + الأرشيف بدون تكرار (order-archive.withArchive)، قائمة أو دالة. null = ما في شي جديد.
function relearnOnce(data, allOrders, now = Date.now()) {
  const old = data.dispatchLearning || {}, router = roads.get(), first = !old.relearnedAt, shop = dispatch.shopOf(data);
  const roadMap = router && router.version + '@' + shop.lat + ',' + shop.lng; // موقع المحل جزء من القياس: إذا تصحّح، منقيس من جديد
  if (!first && (!router || old.roadMap === roadMap)) return null;
  const orders = typeof allOrders === 'function' ? allOrders() : allOrders;
  const line = collect(data, orders, now, 'line');
  if (!line.samples.length) return null;
  const road = router ? collect(data, orders, now, 'road') : null, test = road && compareMeasures(line, road);
  if (!first && !test) return null;
  const measure = test && test.roadErrorMin < test.lineErrorMin ? 'road' : 'line';
  const { samples, res, seen } = measure === 'road' ? road : line;
  // العينات القديمة بتضل بس إذا بنفس القياس وما رجعنا تعلّمناها (نفس وقت التسليم = نفس المشوار)
  const times = new Set(samples.map(s => s.at)), same = (old.measure || 'line') === measure;
  const kept = same ? (old.samples || []).filter(s => !(/^LIEFERANDO:/.test(str(s.driverId)) && times.has(s.at))) : [];
  const L = learning.rebuild(data, [...samples, ...kept]);
  // منعلّم بس على طلبات الملف الأساسي: المؤرشف ما بيمرّ على learn() مرة تانية
  const current = new Set((data.orders || []).map(o => String(o.id)));
  L.platformSeen ??= {};
  for (const [id, v] of Object.entries(seen)) if (current.has(id)) L.platformSeen[id] = v;
  L.platformLearned = samples.length;
  L.relearnedAt = new Date(now).toISOString();
  L.measure = measure;
  L.lineFactor = learning.median(line.samples.map(s => s.ratio)); // للعناوين برّا خريطة الشوارع
  if (test) { L.roadMap = roadMap; L.roadTest = { ...test, at: L.relearnedAt }; }
  return { ...res, total: L.total, measure, test };
}

module.exports = { timesFromLieferando, backfillFromRaw, missingAddresses, learn, relearnOnce, compareMeasures, LEG_MIN, LEG_MAX };
