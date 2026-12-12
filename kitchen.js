'use strict';
// kitchen.js — منطق شاشة المطبخ: شكل الطلب للمطبخ (بدون أي مبلغ) وتغيير حالته.
// معلومات الزبون (اسم، عنوان، هاتف) ظاهرة: المطبخ بيرد على التلفون وبيعرف الطلب منها.
// طلبات Loco Chicken (برنامج Sides منفصل) ما بتظهر هون.
// بيستعمله السيرفر (/api/kitchen/orders) والاختبارات.

const STATES = ['NEW', 'PREPARING', 'READY', 'PICKED_UP'];
const CLOSED = new Set(['COMPLETED', 'CANCELLED', 'STORNIERT', 'DONE']);
const FEE_KINDS = new Set(['DELIVERY_FEE', 'FEE', 'SERVICE_FEE', 'TIP']);
const KEEP_PICKED_UP_MIN = 10; // بعد "تم الاستلام" بيضل الطلب ظاهر 10 دقائق ثم بيختفي

const str = v => (v == null ? '' : String(v)).trim();
const ms = v => { const t = Date.parse(v); return Number.isFinite(t) ? t : null; };

function sourceOf(o) {
  const p = str(o.platform || o.source).toUpperCase();
  if (/LIEFERANDO/.test(p)) return 'LIEFERANDO';
  if (/UBER/.test(p)) return 'UBER_EATS';
  if (/WOLT/.test(p)) return 'WOLT';
  if (/LANCH/.test(p)) return 'LANCH';
  if (/^WEB/.test(p)) return 'WEB';
  return 'NARA';
}

// نوع الطلب — نفس القاعدة بالمطبخ وبالطلبات الحية (live-orders.html kindOf): النوع الصريح أول،
// وإذا مش معروف: في عنوان توصيل = توصيل، ما في = استلام. (TAKEAWAY = استلام، مش توصيل)
function typeOf(o) {
  const t = str(o.type || o.orderType).toLowerCase();
  if (/^(deliv|lieferung)/.test(t)) return 'delivery';
  if (/^(pickup|pick-up|takeaway|take-away|take_away|collection|abholung)/.test(t)) return 'pickup';
  if (/^(local|dine[_-]?in|table|tisch)/.test(t)) return 'local';
  const d = (o && o.delivery) || {};
  return str(d.address || d.street) ? 'delivery' : 'pickup';
}

// اسم الخيار بدون الترجمة العربية الملحقة ("Einzel / بدون منيو" → "Einzel")
function optionName(x) { return str(x && x.name).split(' / ')[0].trim(); }

function kitchenItems(cart, catalog) {
  return (Array.isArray(cart) ? cart : [])
    .filter(i => i && !FEE_KINDS.has(str(i.kind).toUpperCase()))
    .map(i => ({
      name: str(i.name) || 'Artikel',
      quantity: Math.max(1, Number(i.quantity) || 1),
      options: (Array.isArray(i.options) ? i.options : [])
        .map(x => ({ name: optionName(x), quantity: Math.max(1, Number(x && x.quantity) || 1) }))
        .filter(x => x.name && !/^einzel$/i.test(x.name) && !/^__/.test(x.name)),
      note: str(i.note || i.notes),
      category: str(i.category) || (catalog ? catalog(str(i.name)) : ''),
    }));
}

// حالة المطبخ: إذا المنصة قالت إنو الطلب طلع (جاهز / مع السواق) والمطبخ لسا ما كبس شي → جاهز
function kitchenStatusOf(o) {
  const k = STATES.includes(str(o.kitchenStatus).toUpperCase()) ? str(o.kitchenStatus).toUpperCase() : 'NEW';
  if ((k === 'NEW' || k === 'PREPARING') && sourceOf(o) !== 'NARA' && str(o.liveStage).toUpperCase() === 'HANDOVER' && str(o.liveStageSource).toUpperCase() !== 'NARA') return 'READY';
  return k;
}

// طلب → شكل المطبخ. ما في أي حقل فيه مبلغ.
function kitchenView(o, now = Date.now(), catalog = null) {
  const d = o.delivery || {};
  const created = orderTime(o) ?? now;
  const prep = Math.max(1, Number(o.preparationMinutes || d.preparationMinutes || o.prepMinutes) || 20);
  // وقت لازم يكون جاهز: من المنصة (dueAt - وقت التوصيل) أو من وقت الطلب + التحضير
  const platformStart = ms(o.kitchenStartAt);
  let readyBy = platformStart ? platformStart + prep * 60000 : created + prep * 60000;
  // الكاشير اختار وقت التسليم (مثلاً 60 د): المطبخ لازم يخلص قبل بوقت السواقة
  const promised = ms(o.promisedDueAt);
  if (promised) readyBy = promised - (typeOf(o) === 'delivery' ? (Math.max(5, Number(o.driveMinutes) || 15) + 2) * 60000 : 0);
  const notes = [str(d.notes), str(d.extra), str(o.remarks), str(o.note)].filter(Boolean);
  return {
    id: o.id,
    // نفس الرقم اللي بيطبعه الكاشير (kasse-print-lifecycle.js code()): FLAMO-xxxxxx
    displayCode: str(o.displayCode || o.externalOrderCode) || ('FLAMO-' + str(o.id).replace(/[^a-z0-9]/gi, '').slice(-6).toUpperCase()),
    source: sourceOf(o),
    type: typeOf(o),
    table: str(o.table),
    customerName: str(d.name || o.customerName),
    phone: str(d.phone || o.customerPhone),
    address: str(d.address) || [str(d.street), str(d.house || d.houseNumber)].filter(Boolean).join(' '),
    city: [str(d.postal || d.postalCode), str(d.city)].filter(Boolean).join(' '),
    floor: str(d.floor),
    notes: notes.join(' · '),
    // للمطبخ: ملاحظة الطلب نفسه (بتنعرض عالبطاقة دايماً) — وملاحظة التوصيل/الباب لحالها (للسواق والتغليف)
    kitchenNotes: [str(o.remarks), str(o.note)].filter(Boolean).join(' · '),
    deliveryNotes: [str(d.notes), str(d.extra)].filter(Boolean).join(' · '),
    items: kitchenItems(o.cart, catalog),
    createdAt: new Date(created).toISOString(),
    readyBy: new Date(readyBy).toISOString(),
    // وقت لازم نبلّش فيه (للملخص: منجمّع بس اللي وقتو هلق، مشان الأكل ما يبرد)
    startAt: new Date(readyBy - prep * 60000).toISOString(),
    // طلب الطاولة دايماً أولوية
    priority: typeOf(o) === 'local',
    scheduled: !!o.requestedAt,
    preparationMinutes: prep,
    kitchenStatus: kitchenStatusOf(o),
    kitchenStatusAt: o.kitchenStatusAt || null,
    employeeName: str(o.employeeName || o.createdByName),
  };
}

// Loco Chicken شغّالة ببرنامج Sides لحالها وبتطبع عندها، فطلباتها ما بتظهر على تابلت مطبخنا
function isOtherStation(o) {
  return /loco/i.test(str(o.brand || o.brandName || o.restaurantName || o.restaurant)) || /^SIDES/i.test(str(o.source || o.platform));
}

const MAX_AGE_H = 12; // طلب مفتوح أقدم من 12 ساعة = منسي من يوم قبل، مو شغل المطبخ هلق
// وقت الطلب: أول تاريخ صالح (acceptedAt أحياناً نص مكسور من الجسر القديم متل "22:27 - 4 Oct")،
// وإذا ما في، طلبات الكاشير رقمها هو وقت إنشائها بالميلي ثانية
function orderTime(o) {
  for (const k of ['acceptedAt', 'createdAt', 'placedAt']) {
    const v = o && o[k];
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) { const t = Date.parse(v); if (Number.isFinite(t)) return t; }
  }
  const id = String(o && o.id || '');
  if (/^1\d{12}$/.test(id)) return Number(id);
  return null;
}
function isStale(o, now = Date.now()) {
  const t = orderTime(o);
  return t != null && now - t > MAX_AGE_H * 3600000;
}

// "مدفوع" مو يعني "خلص": طلب الكاشير بيصير COMPLETED لما ينضرب Cash/Karte، بس لسا لازم ينطبخ ويتوصّل.
// منعتبره منتهي بس إذا: ملغي، أو انوصل، أو المنصة قالت DONE، أو طلب منصة مغلق، أو طلب كاشير مدفوع من أكتر من 90 دقيقة.
const PAID_GRACE_MS = 90 * 60000;
const PLATFORM_RE = /^(LIEFERANDO|UBER|WOLT|LANCH|SIDES|WEB)/i;
function isClosedForOps(o, now = Date.now()) {
  if (!o) return true;
  const st = str(o.status).toUpperCase();
  if (st === 'CANCELLED' || st === 'STORNIERT') return true;
  if (o.deliveredAt || str(o.liveStage).toUpperCase() === 'DONE') return true;
  if (st === 'COMPLETED' || st === 'DONE') {
    if (PLATFORM_RE.test(str(o.source || o.platform))) return true;
    const t = ms(o.completedAt) ?? orderTime(o);
    return t == null || now - t > PAID_GRACE_MS;
  }
  return false;
}

// طلب كاشير لسا عم ينكتب (ما انكبس "المطبخ")
const awaitingAccept = o => ['PENDING', 'ACCEPTING', 'FAILED'].includes(str(o && o.acceptState).toUpperCase());
function isDraft(o) { return awaitingAccept(o) || sourceOf(o) === 'NARA' && !isOtherStation(o) && !o.kitchenPrintedAt && !o.kitchenSentAt && !str(o.kitchenStatus); }

function isKitchenOrder(o, now = Date.now()) {
  if (!o || isClosedForOps(o, now)) return false;
  if (isStale(o, now)) return false;
  if (isOtherStation(o)) return false;
  if (!Array.isArray(o.cart) || !kitchenItems(o.cart).length) return false;
  // طلب الكاشير بيطلع عالمطبخ بس بعد ما ينكبس "المطبخ" (مو وإنت عم تكتبو)
  if (isDraft(o)) return false;
  if (str(o.kitchenStatus).toUpperCase() === 'PICKED_UP') {
    const at = ms(o.kitchenStatusAt);
    return at != null && now - at < KEEP_PICKED_UP_MIN * 60000;
  }
  return true;
}

// اسم الصنف → اسم الفئة من المنيو (لطلبات الكاشير اللي ما فيها فئة)
function catalogFrom(data) {
  const cats = new Map((data && data.categories || []).map(c => [c.id, str(c.name)]));
  const byName = new Map();
  for (const p of (data && data.products) || []) if (p && p.name) byName.set(str(p.name).toLowerCase(), cats.get(p.categoryId) || '');
  return name => byName.get(str(name).toLowerCase()) || '';
}

function listKitchenOrders(orders, now = Date.now(), catalog = null) {
  const rank = { NEW: 0, PREPARING: 1, READY: 2, PICKED_UP: 3 };
  return (Array.isArray(orders) ? orders : [])
    .filter(o => isKitchenOrder(o, now))
    .map(o => kitchenView(o, now, catalog))
    .sort((a, b) => (rank[a.kitchenStatus] - rank[b.kitchenStatus])
      || (a.kitchenStatus !== 'READY' ? (b.priority - a.priority) : 0)
      || (Date.parse(a.readyBy) - Date.parse(b.readyBy)));
}

// ملخّص المطبخ هلق (للمدير الذكي — قراءة بس): كم طلب بكل حالة، كم متأخر، أطول انتظار، وشو لازم ينعمل هلق
function kitchenSummary(orders, now = Date.now(), catalog = null) {
  const list = listKitchenOrders(orders, now, catalog);
  const counts = { NEW: 0, PREPARING: 0, READY: 0 }, byType = { delivery: 0, pickup: 0, local: 0 }, items = new Map();
  let late = 0, oldest = 0;
  for (const o of list) {
    if (counts[o.kitchenStatus] == null) continue;
    counts[o.kitchenStatus]++;
    if (o.kitchenStatus === 'READY') continue;
    byType[o.type] = (byType[o.type] || 0) + 1;
    if (Date.parse(o.readyBy) < now) late++;
    oldest = Math.max(oldest, Math.round((now - Date.parse(o.createdAt)) / 60000));
    for (const i of o.items) items.set(i.name, (items.get(i.name) || 0) + i.quantity);
  }
  return { counts, open: counts.NEW + counts.PREPARING, late, oldestWaitingMin: oldest, byType,
    toPrepare: [...items].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([name, qty]) => ({ name, qty })) };
}

// تغيير حالة المطبخ + مزامنة مرحلة صفحة الطلبات الحية (PREPARE/HANDOVER)
function applyKitchenStatus(order, next, user, now = new Date().toISOString()) {
  const to = str(next).toUpperCase();
  if (!STATES.includes(to)) { const e = new Error('حالة المطبخ غير صالحة'); e.status = 422; throw e; }
  if (isClosedForOps(order, Date.parse(now) || Date.now())) { const e = new Error('الطلب مغلق'); e.status = 409; throw e; }
  const from = STATES.includes(str(order.kitchenStatus).toUpperCase()) ? str(order.kitchenStatus).toUpperCase() : 'NEW';
  order.kitchenStatus = to;
  order.kitchenStatusAt = now;
  order.kitchenStatusBy = user ? str(user.name) : '';
  if (to === 'PREPARING' && !order.preparingAt) order.preparingAt = now;
  if (to === 'READY') order.readyAt = now;
  if (to === 'PICKED_UP') order.pickedUpAt = now;
  const live = str(order.liveStage).toUpperCase() || 'PREPARE';
  if ((to === 'READY' || to === 'PICKED_UP') && live === 'PREPARE') { order.liveStage = 'HANDOVER'; order.liveStageSource = 'NARA'; order.liveStageUpdatedAt = now; }
  if ((to === 'NEW' || to === 'PREPARING') && live === 'HANDOVER') { order.liveStage = 'PREPARE'; order.liveStageSource = 'NARA'; order.liveStageUpdatedAt = now; }
  order.updatedAt = now;
  return { from, to };
}

module.exports = { sourceOf, awaitingAccept, isDraft, kitchenStatusOf, isClosedForOps, STATES, MAX_AGE_H, isStale, orderTime, kitchenItems, kitchenView, isKitchenOrder, isOtherStation, catalogFrom, listKitchenOrders, kitchenSummary, applyKitchenStatus };
