'use strict';
// analytics.js — تحليل المبيعات 📊 (قراءة بس، بلا AI، ما بيغيّر أي بيانات).
// المصدر نفس سجل المبيعات (sales-ledger): الكاشير والموقع من الدفعات المكتملة، والمنصات من طلباتها.
//  • طلبات التجربة/التدريب ما بتدخل أبداً. الطلب الملغى ما بيدخل. الـStorno بينطرح من الطلب (إذا كلو → الطلب برّا).
//  • اليوم = يوم الشغل (business-day: قبل 05:00 = اليوم اللي قبل). الساعة بتوقيت برلين.
//  • المقارنة مع الفترة اللي قبلها بنفس الطول.
//  • الهامش من الوصفة (dish-cost) إذا موجودة: سعر البيع الفعلي للقطعة − تكلفة الوصفة. بلا وصفة = «بلا وصفة».
//  • مصفوفة المنيو (Kasavana-Smith): الشعبية ≥ 70% من الحصة المتوقعة، والهامش ≥ متوسط الهامش الموزون.
const bizDay = require('./business-day.js');
const SL = require('./sales-ledger.js');
const DCOST = require('./dish-cost.js');

class AnalyticsError extends Error { constructor(status, message, code) { super(message); this.status = status; this.code = code; } }

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 366;
const DAY = 86400000;
const up = v => String(v == null ? '' : v).toUpperCase();
const str = v => (v == null ? '' : String(v));
const int = v => { const n = Math.round(Number(v)); return Number.isFinite(n) ? n : 0; };
const dnum = s => Math.round(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / DAY);
const dstr = n => new Date(n * DAY).toISOString().slice(0, 10);
const validDay = s => ISO.test(str(s)) && dstr(dnum(s)) === s;
const hourFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', hourCycle: 'h23' });
const berlinHour = ms => { const h = Number(hourFmt.format(new Date(ms))); return Number.isFinite(h) ? h % 24 : 0; };
const weekdayOf = day => (new Date(dnum(day) * DAY).getUTCDay() + 6) % 7; // 0 = الاثنين
const pct = (a, b) => (b ? Math.round(((a - b) / b) * 1000) / 10 : null);
const normName = s => str(s).toLowerCase().replace(/\s+/g, ' ').trim();
const FEE = it => up(it && it.kind) === 'DELIVERY_FEE' || /liefergeb|delivery fee|servicegeb/i.test(str(it && it.name));

function typeOf(o) {
  const t = up(o.type || o.orderType);
  if (/DELIVER|LIEFER/.test(t)) return 'delivery';
  if (/PICK|TAKE|ABHOL/.test(t)) return 'pickup';
  if (/LOCAL|DINE|TABLE|HOUSE|VOR_ORT/.test(t)) return 'local';
  return 'other';
}

// كل الأصناف بطلب، مع مفتاح ثابت (منتج المنيو إذا معروف، وإلا الاسم)
function itemsOf(o, products) {
  const list = Array.isArray(o.cart) && o.cart.length ? o.cart : Array.isArray(o.items) ? o.items : [];
  const out = [];
  for (const it of list) {
    if (!it || FEE(it)) continue;
    const qty = Math.max(1, int(it.quantity ?? it.qty ?? 1));
    const cents = it.totalCents != null && Number.isFinite(Number(it.totalCents)) ? int(it.totalCents) : int(it.unitCents ?? it.priceCents ?? it.cents) * qty;
    let pid = str(it.productId || it.menuId);
    if (!pid) { const m = /^(.+)-\d{10,}$/.exec(str(it.id)); if (m && products.has(m[1])) pid = m[1]; }
    const p = pid ? products.get(pid) : null;
    const name = str((p && p.name) || it.name || it.title).trim() || 'Artikel';
    out.push({ key: p ? 'p:' + pid : 'n:' + normName(name), name, qty, cents });
  }
  return out;
}

// المبيعات بالفترة: طلب واحد = سطر واحد
function collect(data, from, to) {
  const orders = data.orders || [], byId = new Map(orders.map(o => [str(o.id), o]));
  const products = new Map((data.products || []).map(p => [str(p.id), p]));
  const inRange = iso => { const d = bizDay.dayOf(iso); return d >= from && d <= to; };
  const storno = new Map();
  for (const e of data.auditEvents || []) if (e && e.type === 'STORNO' && e.orderId) { const d = e.details || {}; storno.set(str(e.orderId), (storno.get(str(e.orderId)) || 0) + int(d.amountCents != null ? d.amountCents : e.amountCents)); }
  const excluded = { stornoOrders: 0, platformCancelled: 0, noItems: 0 };
  const own = new Map();
  for (const p of data.payments || []) {
    if (!p || p.isTest || p.status !== 'COMPLETED' || !inRange(p.createdAt)) continue;
    const o = byId.get(str(p.orderId)) || {};
    if (o.isTest || o.training || SL.platformOf(o)) continue;
    const id = str(p.orderId), x = own.get(id) || { id, order: o, at: p.createdAt, grossCents: 0 };
    x.grossCents += int(p.amountCents);
    if (Date.parse(p.createdAt) < Date.parse(x.at)) x.at = p.createdAt;
    own.set(id, x);
  }
  const sales = [];
  const push = (id, o, at, grossCents, channel) => {
    const ms = Date.parse(at), day = bizDay.dayOf(at);
    const items = itemsOf(o, products);
    if (!items.length) excluded.noItems++;
    sales.push({ id, at, day, hour: berlinHour(ms), weekday: weekdayOf(day), channel, type: typeOf(o), grossCents, items });
  };
  for (const x of own.values()) {
    const st = storno.get(x.id) || 0, gross = x.grossCents - st;
    if (st && gross <= 0) { excluded.stornoOrders++; continue; }
    const o = x.order, at = o.createdAt || o.placedAt || x.at;
    push(x.id, o, inRange(at) ? at : x.at, gross, /^WEB/.test(up(o.source)) || up(o.channel) === 'WEB' ? 'WEBSITE' : 'KASSE');
  }
  for (const o of orders) {
    const pf = SL.platformOf(o); if (!pf || o.isTest || o.training) continue;
    const at = o.placedAt || o.createdAt || o.acceptedAt; if (!at || !inRange(at)) continue;
    if (up(o.status) === 'CANCELLED') { excluded.platformCancelled++; continue; }
    const st = storno.get(str(o.id)) || 0, gross = int(o.totalCents) - st;
    if (st && gross <= 0) { excluded.stornoOrders++; continue; }
    push(str(o.id), o, at, gross, SL.brandOf(o) === 'Loco Chicken' ? 'LOCO' : pf);
  }
  return { sales, excluded };
}

function kpis(sales) {
  const revenueCents = sales.reduce((s, x) => s + x.grossCents, 0), orders = sales.length;
  return { revenueCents, orders, avgCents: orders ? Math.round(revenueCents / orders) : 0, items: sales.reduce((s, x) => s + x.items.reduce((a, i) => a + i.qty, 0), 0) };
}

function productStats(data, sales) {
  const m = new Map();
  for (const s of sales) for (const it of s.items) {
    const r = m.get(it.key) || { key: it.key, name: it.name, qty: 0, revenueCents: 0, orders: 0, _o: null };
    r.qty += it.qty; r.revenueCents += it.cents; if (r._o !== s.id) { r.orders++; r._o = s.id; }
    m.set(it.key, r);
  }
  let dishes = [];
  try { dishes = DCOST.build(data).dishes || []; } catch (e) { dishes = []; }
  const cost = new Map(dishes.filter(d => d.complete && Number.isFinite(d.costCents)).map(d => [normName(d.product), d.costCents]));
  return [...m.values()].map(({ _o, ...r }) => {
    const unitCents = r.qty ? Math.round(r.revenueCents / r.qty) : 0;
    const c = cost.get(normName(r.name));
    const hasRecipe = c != null;
    return { ...r, unitCents, costCents: hasRecipe ? c : null, unitMarginCents: hasRecipe ? unitCents - c : null, marginCents: hasRecipe ? (unitCents - c) * r.qty : null, hasRecipe };
  });
}

const ADVICE = { star: 'keep', plowhorse: 'price', puzzle: 'promote', dog: 'rethink' };
function menuMatrix(products) {
  const rows = products.filter(p => p.hasRecipe && p.qty > 0);
  if (rows.length < 2) return { available: false, reason: 'NEED_RECIPES', withRecipe: rows.length, rows: [] };
  const totalQty = rows.reduce((s, r) => s + r.qty, 0);
  const popLine = (1 / rows.length) * 0.7;
  const avgMargin = rows.reduce((s, r) => s + r.unitMarginCents * r.qty, 0) / totalQty;
  const out = rows.map(r => {
    const share = r.qty / totalQty, popular = share >= popLine, profitable = r.unitMarginCents >= avgMargin;
    const cls = popular && profitable ? 'star' : popular ? 'plowhorse' : profitable ? 'puzzle' : 'dog';
    return { key: r.key, name: r.name, qty: r.qty, sharePct: Math.round(share * 1000) / 10, unitMarginCents: r.unitMarginCents, class: cls, advice: ADVICE[cls] };
  }).sort((a, b) => b.qty - a.qty);
  const counts = { star: 0, plowhorse: 0, puzzle: 0, dog: 0 };
  for (const r of out) counts[r.class]++;
  return { available: true, withRecipe: rows.length, popularityLinePct: Math.round(popLine * 1000) / 10, avgMarginCents: Math.round(avgMargin), counts, rows: out };
}

function timeStats(sales) {
  const hours = Array.from({ length: 24 }, (_, h) => ({ hour: h, orders: 0, revenueCents: 0 }));
  const weekdays = Array.from({ length: 7 }, (_, d) => ({ weekday: d, orders: 0, revenueCents: 0, days: 0 }));
  const heat = Array.from({ length: 7 }, () => Array(24).fill(0));
  const seenDays = new Set();
  for (const s of sales) {
    hours[s.hour].orders++; hours[s.hour].revenueCents += s.grossCents;
    weekdays[s.weekday].orders++; weekdays[s.weekday].revenueCents += s.grossCents;
    heat[s.weekday][s.hour]++;
    if (!seenDays.has(s.day)) { seenDays.add(s.day); weekdays[s.weekday].days++; }
  }
  for (const w of weekdays) w.avgRevenueCents = w.days ? Math.round(w.revenueCents / w.days) : 0;
  const peak = hours.reduce((a, b) => (b.orders > a.orders ? b : a), hours[0]);
  const bestDay = weekdays.reduce((a, b) => (b.avgRevenueCents > a.avgRevenueCents ? b : a), weekdays[0]);
  return { hours, weekdays, heat, peakHour: peak.orders ? peak.hour : null, bestWeekday: bestDay.days ? bestDay.weekday : null, activeDays: seenDays.size };
}

function groupBy(sales, key, total) {
  const m = new Map();
  for (const s of sales) { const k = s[key], r = m.get(k) || { key: k, orders: 0, revenueCents: 0 }; r.orders++; r.revenueCents += s.grossCents; m.set(k, r); }
  return [...m.values()].map(r => ({ ...r, avgCents: r.orders ? Math.round(r.revenueCents / r.orders) : 0, sharePct: total ? Math.round((r.revenueCents / total) * 1000) / 10 : 0 })).sort((a, b) => b.revenueCents - a.revenueCents);
}

// الفترة: من–لـ (أيام الشغل). بيرجّع الفترة اللي قبلها بنفس الطول.
function period(from, to) {
  if (!validDay(from) || !validDay(to)) throw new AnalyticsError(422, 'Ungültiges Datum (YYYY-MM-DD).', 'BAD_DATE');
  if (from > to) throw new AnalyticsError(422, '„Von“ liegt nach „Bis“.', 'BAD_RANGE');
  const len = dnum(to) - dnum(from) + 1;
  if (len > MAX_DAYS) throw new AnalyticsError(422, 'Zeitraum höchstens 366 Tage.', 'RANGE_TOO_LONG');
  return { from, to, days: len, prevFrom: dstr(dnum(from) - len), prevTo: dstr(dnum(from) - 1) };
}

// فترات جاهزة للواجهة، حسب يوم الشغل الحالي
function preset(name, today = bizDay.today()) {
  if (!validDay(today)) throw new AnalyticsError(422, 'Ungültiges Datum.', 'BAD_DATE');
  const t = dnum(today), wd = weekdayOf(today);
  if (name === 'week') return { from: dstr(t - wd), to: today };
  if (name === 'lastweek') return { from: dstr(t - wd - 7), to: dstr(t - wd - 1) };
  if (name === 'month') return { from: today.slice(0, 8) + '01', to: today };
  if (name === '30d') return { from: dstr(t - 29), to: today };
  throw new AnalyticsError(422, 'Unbekannter Zeitraum.', 'BAD_PRESET');
}

function build(data, from, to) {
  const per = period(from, to);
  const cur = collect(data, per.from, per.to), prev = collect(data, per.prevFrom, per.prevTo);
  const k = kpis(cur.sales), pk = kpis(prev.sales);
  const products = productStats(data, cur.sales);
  const byQty = products.slice().sort((a, b) => b.qty - a.qty || b.revenueCents - a.revenueCents);
  const byRev = products.slice().sort((a, b) => b.revenueCents - a.revenueCents || b.qty - a.qty);
  return {
    version: 1, period: per,
    kpis: k, previous: pk,
    change: { revenuePct: pct(k.revenueCents, pk.revenueCents), ordersPct: pct(k.orders, pk.orders), avgPct: pct(k.avgCents, pk.avgCents) },
    products: {
      count: products.length,
      withRecipe: products.filter(p => p.hasRecipe).length,
      topByQty: byQty.slice(0, 10),
      topByRevenue: byRev.slice(0, 10),
      bottomByQty: products.length > 10 ? byQty.slice(-10).reverse() : [],
    },
    matrix: menuMatrix(products),
    time: timeStats(cur.sales),
    channels: groupBy(cur.sales, 'channel', k.revenueCents),
    types: groupBy(cur.sales, 'type', k.revenueCents),
    excluded: cur.excluded,
  };
}

module.exports = { build, period, preset, collect, itemsOf, typeOf, menuMatrix, AnalyticsError, MAX_DAYS };
