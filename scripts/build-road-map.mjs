// build-road-map.mjs — بيحوّل شوارع OpenStreetMap (JSON من Overpass) لملف صغير لـ road-router.js: maps/viersen-roads.json.gz
// الاستعمال: node scripts/build-road-map.mjs raw.json
// raw.json = نتيجة هالاستعلام على https://overpass-api.de/api/interpreter (منطقة Viersen + Mönchengladbach):
//   [out:json][timeout:180];way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link)$"](51.14,6.24,51.36,6.54);out body;>;out skel qt;
// البيانات © OpenStreetMap contributors, ODbL.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const SHOP = { lat: 51.2524342, lng: 6.3953072 };
const SPEED = { motorway: 110, trunk: 80, primary: 50, secondary: 50, tertiary: 50, unclassified: 40, residential: 30, living_street: 10, service: 15, motorway_link: 50, trunk_link: 50, primary_link: 40, secondary_link: 40, tertiary_link: 40 };
const CAP = { residential: 30, living_street: 10, service: 15 };
const SKIP_SERVICE = new Set(['parking_aisle', 'driveway', 'emergency_access', 'drive-through', 'construction', 'bus']);
const E = 1e5;

// مين بيقدر يسوق: الوسم الأدق أولاً. null = ممنوع، true = بس للي رايح لهنيك (Anlieger frei)
function access(t) {
  const v = t.motorcar ?? t.motor_vehicle ?? t.vehicle ?? t.access;
  if (!v || /^(yes|permissive|designated)/.test(v)) return false;
  if (/destination|customers|delivery/.test(v)) return true;
  return null;
}
function meters(a, b) {
  const r = Math.PI / 180, x = (b[1] - a[1]) * r * Math.cos((a[0] + b[0]) / 2 * r), y = (b[0] - a[0]) * r;
  return Math.hypot(x, y) * 6371000;
}

export function buildRoadMap(raw, { shop = SHOP } = {}) {
  const pos = new Map(), ways = [];
  for (const e of raw.elements) if (e.type === 'node') pos.set(e.id, [e.lat, e.lon]);
  for (const e of raw.elements) {
    if (e.type !== 'way' || !SPEED[e.tags.highway] || SKIP_SERVICE.has(e.tags.service)) continue;
    const dest = access(e.tags); if (dest === null) continue;
    let ids = e.nodes.filter(id => pos.has(id)); if (ids.length < 2) continue;
    const t = e.tags, hw = t.highway, one = t.oneway;
    if (one === '-1') ids = ids.slice().reverse();
    const oneway = ['yes', '1', 'true', '-1'].includes(one) || (one !== 'no' && (/roundabout|circular/.test(t.junction || '') || hw === 'motorway'));
    const max = /^\d+$/.test(t.maxspeed || '') ? Number(t.maxspeed) : SPEED[hw];
    ways.push({ ids, oneway, dest, kmh: Math.max(5, Math.min(max, CAP[hw] || 110)) });
  }
  const uses = new Map();
  for (const w of ways) w.ids.forEach((id, i) => uses.set(id, (uses.get(id) || 0) + (i === 0 || i === w.ids.length - 1 ? 2 : 1)));
  let edges = [];
  for (const w of ways) {
    let cur = [w.ids[0]];
    for (let i = 1; i < w.ids.length; i++) {
      cur.push(w.ids[i]);
      if (uses.get(w.ids[i]) > 1) { edges.push({ ...w, ids: cur }); cur = [w.ids[i]]; }
    }
  }
  // بس الشبكة المتصلة: كل نقطة لازم منقدر نوصلها من المحل ونرجع منها
  const out = new Map(), inn = new Map(), add = (m, a, b) => { (m.get(a) || m.set(a, []).get(a)).push(b); };
  for (const e of edges) { const a = e.ids[0], b = e.ids.at(-1); add(out, a, b); add(inn, b, a); if (!e.oneway) { add(out, b, a); add(inn, a, b); } }
  const reach = (m, s) => { const seen = new Set([s]), q = [s]; while (q.length) for (const n of m.get(q.pop()) || []) if (!seen.has(n)) { seen.add(n); q.push(n); } return seen; };
  let main = null;
  const near = [...out.keys()].map(id => [meters([shop.lat, shop.lng], pos.get(id)), id]).sort((a, b) => a[0] - b[0]).slice(0, 10);
  for (const [, id] of near) { const f = reach(out, id), b = reach(inn, id), both = new Set([...f].filter(x => b.has(x))); if (!main || both.size > main.size) main = both; }
  edges = edges.filter(e => main.has(e.ids[0]) && main.has(e.ids.at(-1)));

  const index = new Map(), nodes = []; let pa = 0, po = 0;
  for (const e of edges) for (const id of [e.ids[0], e.ids.at(-1)]) if (!index.has(id)) {
    const p = pos.get(id), la = Math.round(p[0] * E), lo = Math.round(p[1] * E);
    index.set(id, index.size); nodes.push(la - pa, lo - po); pa = la; po = lo;
  }
  // لكل شارع: من، لـ، متر، كم/س، علامات (1 = اتجاه واحد، 2 = Anlieger)، عدد نقاط الشكل، وبعدين فروقاتها
  const flat = [];
  for (const e of edges) {
    const pts = e.ids.map(id => pos.get(id)); let m = 0;
    for (let i = 1; i < pts.length; i++) m += meters(pts[i - 1], pts[i]);
    flat.push(index.get(e.ids[0]), index.get(e.ids.at(-1)), Math.max(1, Math.round(m)), e.kmh, (e.oneway ? 1 : 0) | (e.dest ? 2 : 0), pts.length - 2);
    let la = Math.round(pts[0][0] * E), lo = Math.round(pts[0][1] * E);
    for (const p of pts.slice(1, -1)) { const x = Math.round(p[0] * E), y = Math.round(p[1] * E); flat.push(x - la, y - lo); la = x; lo = y; }
  }
  const date = String((raw.osm3s || {}).timestamp_osm_base || '').slice(0, 10);
  return { version: 'osm-' + (date || 'unknown') + '-1', license: '© OpenStreetMap contributors, ODbL 1.0', nodes, edges: flat };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const map = buildRoadMap(JSON.parse(fs.readFileSync(process.argv[2], 'utf8')));
  const target = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'maps', 'viersen-roads.json.gz');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, zlib.gzipSync(JSON.stringify(map), { level: 9 }));
  console.log(map.version, 'Kreuzungen:', map.nodes.length / 2, 'Größe:', fs.statSync(target).size);
}