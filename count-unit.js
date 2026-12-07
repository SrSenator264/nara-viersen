'use strict';
// count-unit.js — 📏 Zähleinheit pro Artikel: 🔢 Stück · 🛍️ Beutel · 📦 Karton · 🥫 Dose · 🍾 Flasche · 🪣 Eimer · kg · g · l · ml
// (DoD vom Inhaber, 7.12.2026). Ändert NUR Anzeige und Eingabe (Inventur, Lager-Karte).
// Der Bestand bleibt in der Lagereinheit des Artikels (g / ml / Stück bzw. kg / l) — keine alte Zahl ändert sich.
//   item.countUnit = { kind }                                    (kg / g / l / ml, oder Stück bei Stück-Artikeln)
//   item.countUnit = { kind, contentQty, contentUnit }           (Gebinde: «1 Beutel = 60 Stück», «1 Karton = 10 kg»;
//                                                                  Stück bei Gewichts-Artikeln: «1 Stück = 25 g»)
const IH = require('./inventory-home.js');

const str = v => (v == null ? '' : String(v));
const num = v => { const n = Number(v); return Number.isFinite(n) ? n : NaN; };
const round = (n, d) => { const f = Math.pow(10, d); return Math.round(n * f) / f; };
const fail = code => { throw Object.assign(new Error(code), { code }); };
const isTestId = v => /^(TEST|UI_TEST)/i.test(str(v));

const PACKS = ['bag', 'box', 'can', 'bottle', 'bucket'];
const MEASURES = ['kg', 'g', 'l', 'ml'];
const KINDS = ['piece', ...PACKS, ...MEASURES];
const CONTENT = ['piece', 'g', 'kg', 'ml', 'l'];

const unitOf = item => IH.unitInfo(item && (item.baseUnit || item.unit));
const dimOf = item => { const u = unitOf(item); return u ? u.unit : null; }; // 'g' | 'ml' | 'piece' | null
const needsContent = (kind, dim) => PACKS.includes(kind) || (kind === 'piece' && dim !== 'piece');

// → { kind, per (Lagereinheiten je 1 Zähleinheit), loose (Feld «+ lose»), whole (nur ganze Zahlen), content? } oder null
function resolve(item, cu = item && item.countUnit) {
  if (!cu || !KINDS.includes(cu.kind)) return null;
  const u = unitOf(item); if (!u) return null;
  if (MEASURES.includes(cu.kind)) {
    const m = IH.unitInfo(cu.kind);
    return m.unit === u.unit ? { kind: cu.kind, per: round(m.factor / u.factor, 9), loose: false, whole: false } : null;
  }
  if (cu.kind === 'piece' && u.unit === 'piece') return { kind: 'piece', per: round(1 / u.factor, 9), loose: false, whole: true };
  const q = num(cu.contentQty), c = IH.unitInfo(cu.contentUnit);
  if (!(q > 0) || !c || c.unit !== u.unit) return null;
  return { kind: cu.kind, per: round(q * c.factor / u.factor, 9), loose: true, whole: cu.kind === 'piece', content: { qty: q, unit: str(cu.contentUnit) } };
}

// Gebinde-Name aus der Rechnung → Zähleinheit
function kindFromPackage(name) {
  const s = str(name).toLowerCase();
  if (/beut|btl|sack|tüte|tuete|bag/.test(s)) return 'bag';
  if (/dose|ds\b|can/.test(s)) return 'can';
  if (/flasch|fl\b|bottle/.test(s)) return 'bottle';
  if (/eimer|kübel|kuebel|bucket/.test(s)) return 'bucket';
  if (/st(ü|ue|u)?ck|stk|^st$|piece/.test(s)) return 'piece';
  return 'box';
}

// Vorschlag aus dem letzten Gebinde (Rechnung / Lieferanten-Artikel)
function suggest(data, item) {
  const u = unitOf(item); if (!u) return null;
  const pack = IH.packFor(data || {}, item); if (!pack || !(pack.perPackage > 0)) return null;
  const base = pack.perPackage * u.factor; // in g / ml / Stück
  let kind = kindFromPackage(pack.packageUnit);
  if (kind === 'piece' && u.unit === 'piece' && base === 1) return null; // «1 Stück = 1 Stück» bringt nichts
  if (kind === 'piece' && u.unit === 'piece') kind = 'box';
  const content = u.unit === 'piece' ? { qty: round(base, 3), unit: 'piece' }
    : base >= 1000 ? { qty: round(base / 1000, 3), unit: u.unit === 'g' ? 'kg' : 'l' } : { qty: round(base, 3), unit: u.unit };
  return { kind, contentQty: content.qty, contentUnit: content.unit, packageUnit: str(pack.packageUnit) };
}

// für die Bildschirme: was darf gewählt werden, was ist gewählt, was wird vorgeschlagen
function info(data, item) {
  const dim = dimOf(item), cur = resolve(item);
  return { dim, current: cur ? { kind: cur.kind, per: cur.per, loose: cur.loose, whole: cur.whole, contentQty: cur.content ? cur.content.qty : null, contentUnit: cur.content ? cur.content.unit : null } : null,
    suggest: dim ? suggest(data, item) : null };
}

// Bestand (Lagereinheit) → in Zähleinheiten, oder null
function show(qty, item) {
  const r = resolve(item); if (!r) return null;
  return { value: round(num(qty) / r.per, 2), kind: r.kind };
}

function setUnit(d, { itemId, kind, contentQty, contentUnit } = {}, { at, by = 'OWNER', newId }) {
  const item = (d.inventoryItems || []).find(i => i && i.id === itemId && i.active !== false && !isTestId(i.id));
  if (!item) fail('NO_ITEM');
  const before = item.countUnit || null;
  if (kind == null || kind === '' || kind === 'DEFAULT') {
    delete item.countUnit;
  } else {
    if (!KINDS.includes(kind)) fail('BAD_KIND');
    const dim = dimOf(item); if (!dim) fail('BAD_ITEM_UNIT');
    let cu;
    if (needsContent(kind, dim)) {
      const q = num(typeof contentQty === 'string' ? contentQty.replace(',', '.') : contentQty);
      if (!(q > 0) || q > 1e6) fail('BAD_CONTENT');
      const cuUnit = dim === 'piece' ? 'piece' : str(contentUnit);
      if (!CONTENT.includes(cuUnit) || IH.unitInfo(cuUnit).unit !== dim) fail('WRONG_UNIT');
      if (cuUnit === 'piece' && Math.abs(q - Math.round(q)) > 1e-9) fail('BAD_CONTENT');
      cu = { kind, contentQty: round(q, 6), contentUnit: cuUnit };
    } else cu = { kind };
    if (!resolve(item, cu)) fail('WRONG_UNIT');
    item.countUnit = cu;
  }
  item.updatedAt = at;
  (d.auditEvents ??= []).push({ id: newId('audit'), type: 'COUNT_UNIT_SET', entityId: item.id, createdAt: at, details: { by, before, after: item.countUnit || null } });
  return item.countUnit || null;
}

module.exports = { KINDS, PACKS, MEASURES, dimOf, resolve, suggest, info, show, setUnit, kindFromPackage };
