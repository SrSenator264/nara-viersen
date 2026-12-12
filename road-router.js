'use strict';
// road-router.js — محرك طرق صغير جوّا Flamo: أسرع طريق على الشوارع الحقيقية (Viersen + Mönchengladbach).
// بيشتغل بدون إنترنت وبدون أي خدمة خارجية: مواقع الزباين ما بتطلع من السيرفر.
// الملف maps/viersen-roads.json.gz بينعمل بـ scripts/build-road-map.mjs. البيانات © OpenStreetMap contributors (ODbL).
// إذا الملف ناقص أو خربان، أو العنوان برّا الخريطة: route() بترجع null، واللي بينادي بيرجع للخط المستقيم.

const fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib');

const FILE = path.join(__dirname, 'maps', 'viersen-roads.json.gz');
const E = 1e5;
const REAL = 0.8;            // السرعة الفعلية من السرعة المسموحة
const CROSS_SEC = 2;         // تبطئة عند كل تقاطع
const DEST_COST = 3;         // Anlieger frei: منفوتو بس إذا رايحين لهنيك
const SNAP_MAX_M = 400;      // أبعد من هيك عن أي شارع = برّا الخريطة
const CELL = 400;            // خلية البحث عن أقرب شارع (بوحدة 1e-5 درجة)
const TREE_CACHE = 60;       // كل شجرة ~0.5 MB
const rad = Math.PI / 180;

function createRouter(map) {
  if (!map || !Array.isArray(map.nodes) || !Array.isArray(map.edges) || !map.nodes.length || !map.edges.length) throw new Error('road map is empty');
  const N = map.nodes.length / 2, lat = new Int32Array(N), lng = new Int32Array(N);
  for (let i = 0, a = 0, o = 0; i < N; i++) { a += map.nodes[2 * i]; o += map.nodes[2 * i + 1]; lat[i] = a; lng[i] = o; }
  const cos = Math.cos(lat[0] / E * rad), M = rad * 6371000 / E; // متر لكل وحدة
  const edges = [];
  for (let i = 0, f = map.edges; i < f.length;) {
    const a = f[i], b = f[i + 1], m = f[i + 2], kmh = f[i + 3], flags = f[i + 4], n = f[i + 5]; i += 6;
    if (!(a < N && b < N && m > 0 && kmh > 0 && n >= 0)) throw new Error('road map is damaged');
    const pts = [lat[a], lng[a]];
    for (let k = 0, x = lat[a], y = lng[a]; k < n; k++, i += 2) { x += f[i]; y += f[i + 1]; pts.push(x, y); }
    pts.push(lat[b], lng[b]);
    const sec = m / (kmh * REAL / 3.6);
    edges.push({ a, b, m, sec, cost: (flags & 2) ? DEST_COST : 1, oneway: !!(flags & 1), pts });
  }
  // جيران كل تقاطع
  const adj = Array.from({ length: N }, () => []);
  edges.forEach((e, i) => { adj[e.a].push(i, e.b); if (!e.oneway) adj[e.b].push(i, e.a); });
  // شبكة لأقرب شارع
  const grid = new Map(), key = (x, y) => x * 100003 + y;
  edges.forEach((e, i) => {
    const seen = new Set();
    for (let k = 0; k < e.pts.length - 2; k += 2) {
      const x0 = Math.floor(Math.min(e.pts[k], e.pts[k + 2]) / CELL), x1 = Math.floor(Math.max(e.pts[k], e.pts[k + 2]) / CELL);
      const y0 = Math.floor(Math.min(e.pts[k + 1], e.pts[k + 3]) / CELL), y1 = Math.floor(Math.max(e.pts[k + 1], e.pts[k + 3]) / CELL);
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { const c = key(x, y); if (!seen.has(c)) { seen.add(c); (grid.get(c) || grid.set(c, []).get(c)).push(i); } }
    }
  });

  // أقرب نقطة على شارع: {edge, f = نسبة الطريق من a، gap = بعدها بالمتر، x, y, seg}
  function snap(p) {
    const px = p.lat * E, py = p.lng * E; let best = null;
    const cx = Math.floor(px / CELL), cy = Math.floor(py / CELL);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -2; dy <= 2; dy++) for (const i of grid.get(key(cx + dx, cy + dy)) || []) {
      const q = edges[i].pts;
      for (let k = 0; k < q.length - 2; k += 2) {
        const ax = q[k], ay = q[k + 1], bx = q[k + 2] - ax, by = (q[k + 3] - ay) * cos, vx = px - ax, vy = (py - ay) * cos, len = bx * bx + by * by;
        const t = len ? Math.min(1, Math.max(0, (vx * bx + vy * by) / len)) : 0, gap = Math.hypot(vx - t * bx, vy - t * by) * M;
        if (!best || gap < best.gap) best = { edge: i, seg: k, t, gap, x: ax + t * bx, y: ay + t * (q[k + 3] - ay) };
      }
    }
    if (!best || best.gap > SNAP_MAX_M) return null;
    const q = edges[best.edge].pts; let before = 0, total = 0;
    for (let k = 0; k < q.length - 2; k += 2) { const d = Math.hypot(q[k + 2] - q[k], (q[k + 3] - q[k + 1]) * cos); if (k < best.seg) before += d; else if (k === best.seg) before += d * best.t; total += d; }
    best.f = total ? before / total : 0;
    return best;
  }
  const snaps = new Map(), pkey = p => p.lat.toFixed(5) + ',' + p.lng.toFixed(5);
  const remember = (m, k, v, max) => { if (m.size >= max) m.delete(m.keys().next().value); m.set(k, v); return v; };
  const snapOf = p => { const k = pkey(p); return snaps.has(k) ? snaps.get(k) : remember(snaps, k, snap(p), 3000); };

  // أسرع طرق من نقطة لكل التقاطعات (Dijkstra)؛ بتنحفظ لأن نفس النقطة بتنسأل كتير
  const trees = new Map();
  function treeFrom(p) {
    const k = pkey(p); if (trees.has(k)) { const t = trees.get(k); trees.delete(k); trees.set(k, t); return t; }
    const s = snapOf(p), cost = new Float64Array(N).fill(Infinity), sec = new Float32Array(N), dist = new Float32Array(N), via = new Int32Array(N).fill(-1), done = new Uint8Array(N);
    const hc = [], hn = [];
    const push = (c, n) => { let i = hc.length; hc.push(c); hn.push(n); while (i) { const q = (i - 1) >> 1; if (hc[q] <= c) break; hc[i] = hc[q]; hn[i] = hn[q]; i = q; } hc[i] = c; hn[i] = n; };
    const pop = () => { const n = hn[0], c = hc.pop(), v = hn.pop(), L = hc.length; if (L) { let i = 0; for (;;) { let j = 2 * i + 1; if (j >= L) break; if (j + 1 < L && hc[j + 1] < hc[j]) j++; if (hc[j] >= c) break; hc[i] = hc[j]; hn[i] = hn[j]; i = j; } hc[i] = c; hn[i] = v; } return n; };
    const e0 = edges[s.edge], seed = (n, part) => { const c = part * e0.sec * e0.cost; if (c < cost[n]) { cost[n] = c; sec[n] = part * e0.sec; dist[n] = part * e0.m; push(c, n); } };
    seed(e0.b, 1 - s.f); if (!e0.oneway) seed(e0.a, s.f);
    while (hc.length) {
      const n = pop(); if (done[n]) continue; done[n] = 1;
      const list = adj[n];
      for (let i = 0; i < list.length; i += 2) {
        const e = edges[list[i]], v = list[i + 1], t = e.sec + CROSS_SEC, c = cost[n] + t * e.cost;
        if (c < cost[v]) { cost[v] = c; sec[v] = sec[n] + t; dist[v] = dist[n] + e.m; via[v] = list[i]; push(c, v); }
      }
    }
    return remember(trees, k, { cost, sec, dist, via }, TREE_CACHE);
  }

  // بترجع {min, km} أو null. withPath: كمان نقاط الطريق [[lat,lng],…]
  function route(from, to, withPath = false) {
    if (!from || !to || !Number.isFinite(from.lat) || !Number.isFinite(from.lng) || !Number.isFinite(to.lat) || !Number.isFinite(to.lng)) return null;
    const s = snapOf(from), d = snapOf(to); if (!s || !d) return null;
    const e = edges[d.edge], t = treeFrom(from); let best = null;
    const option = (cost, sec, m, end) => { if (Number.isFinite(cost) && (!best || cost < best.cost)) best = { cost, sec, m, end }; };
    // نفس الشارع: مباشرة
    if (s.edge === d.edge && (!e.oneway || d.f >= s.f)) { const part = Math.abs(d.f - s.f); option(part * e.sec * e.cost, part * e.sec, part * e.m, -1); }
    option(t.cost[e.a] + d.f * e.sec * e.cost, t.sec[e.a] + d.f * e.sec, t.dist[e.a] + d.f * e.m, e.a);
    if (!e.oneway) option(t.cost[e.b] + (1 - d.f) * e.sec * e.cost, t.sec[e.b] + (1 - d.f) * e.sec, t.dist[e.b] + (1 - d.f) * e.m, e.b);
    if (!best) return null;
    const out = { min: best.sec / 60, km: best.m / 1000 };
    if (withPath) out.path = pathOf(s, d, t, best.end);
    return out;
  }

  // جزء من شكل الشارع بين نسبتين، بالاتجاه المطلوب
  function slice(edge, f, t) {
    const q = edge.pts, at = []; let sum = 0;
    for (let k = 0; k < q.length; k += 2) { if (k) sum += Math.hypot(q[k] - q[k - 2], (q[k + 1] - q[k - 1]) * cos); at.push(sum); }
    const lo = Math.min(f, t) * sum, hi = Math.max(f, t) * sum, out = [];
    at.forEach((x, i) => { if (x > lo && x < hi) out.push([q[2 * i], q[2 * i + 1]]); });
    return f <= t ? out : out.reverse();
  }
  function pathOf(s, d, t, end) {
    const parts = [[d.x, d.y]], es = edges[s.edge], ed = edges[d.edge]; // من الآخر للأول
    if (end < 0) parts.push(...slice(ed, s.f, d.f).reverse());
    else {
      parts.push(...slice(ed, end === ed.a ? 0 : 1, d.f).reverse(), [lat[end], lng[end]]);
      let n = end;
      while (t.via[n] >= 0) { const e = edges[t.via[n]], back = e.b === n && !(e.a === n && e.b === n), p = back ? e.a : e.b; parts.push(...slice(e, back ? 0 : 1, back ? 1 : 0).reverse(), [lat[p], lng[p]]); n = p; }
      parts.push(...slice(es, s.f, n === es.b ? 1 : 0).reverse());
    }
    parts.push([s.x, s.y]);
    return parts.reverse().map(([x, y]) => [Math.round(x) / E, Math.round(y) / E]);
  }

  return { version: String(map.version || ''), nodes: N, edges: edges.length, route };
}

// نسخة وحدة للسيرفر، بتنقرا أول مرة منحتاجها. null = ما في خريطة (منضل على الخط المستقيم)
let shared;
function load(file = FILE) {
  try { return createRouter(JSON.parse(zlib.gunzipSync(fs.readFileSync(file)).toString('utf8'))); }
  catch (e) { console.warn('[NARA][ROADS] Straßenkarte nicht nutzbar, rechne mit Luftlinie:', e.message); return null; }
}
const get = () => (shared === undefined ? (shared = load()) : shared);

module.exports = { createRouter, load, get, FILE };