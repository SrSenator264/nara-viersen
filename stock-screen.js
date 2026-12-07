'use strict';
// stock-screen.js — 📦 Lager-Startseite (Tab «Lager» in inventory-foundation.html). NUR LESEN, ändert nichts.
// Oben 4 Kacheln: 🔴 leer · 🟠 wenig (unter Mindestbestand) · ❓ noch nicht gezählt · 💶 Lagerwert.
// Darunter je Artikel eine große Karte: Emoji, Bestand (kg / l / Stück, mit Gebinden), Status, Lieferant, letzter Wareneingang,
// letzter Preis + Änderung, letzte 5 Bewegungen.
// Regeln:
//   • «gezählt» = stockCounted === true oder es gibt eine COUNT-Bewegung. Sonst ❓ (grau), zählt nicht als leer/wenig
//     und nicht im Lagerwert.
//   • Leer/wenig nur mit Mindestbestand > 0 (wie «Start»). Negativer Bestand → 0 anzeigen + ⚠️.
//   • Lagerwert = Bestand × letzter Einkaufspreis pro Lagereinheit (price-unit.js); ohne sicheren Preis → «–», nicht im Wert.
//   • TEST-/inaktive Artikel ausgeblendet.
const IH = require('./inventory-home.js');
const PU = require('./price-unit.js');
const IC = require('./item-cards.js');
const CU = require('./count-unit.js');
const IE = require('./item-edit.js');

const str = v => (v == null ? '' : String(v));
const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const round = (n, d) => { const f = Math.pow(10, d); return Math.round(n * f) / f; };
const isTestId = v => /^(TEST|UI_TEST)/i.test(str(v));
const SAFE_PRICE = new Set(['BASE', 'INVOICE_LINE', 'SUPPLIER_ARTICLE', 'AS_STORED']);
const RANK = { OUT: 0, LOW: 1, OK: 2, UNCOUNTED: 3 };

// Preis pro Lagereinheit → Anzeige pro kg / l / Stück
function displayPrice(price, item) {
  const u = IH.unitInfo(item.baseUnit || item.unit);
  if (price == null || !u) return null;
  const perBase = price / u.factor;
  if (u.unit === 'g') return { value: round(perBase * 1000, 2), unit: 'kg' };
  if (u.unit === 'ml') return { value: round(perBase * 1000, 2), unit: 'l' };
  return { value: round(perBase, 2), unit: 'piece' };
}

// Bestand zum Anzeigen; 0 bei kg-/l-Artikeln als «0 kg» / «0 l» (nicht «0 g»)
function showQty(qty, item) {
  const f = IH.formatBase(qty, item), raw = str(item.baseUnit || item.unit).trim().toLowerCase();
  if (f.value === 0 && (raw === 'kg' || raw === 'l')) return { value: 0, unit: raw };
  return f;
}

function build(data) {
  data = data || {};
  const idx = PU.makeIndex(data);
  const suppliers = new Map((data.suppliers || []).map(s => [str(s.id), s]));
  const items = (data.inventoryItems || []).filter(i => i && i.active !== false && !isTestId(i.id));
  // Bewegungen und Preise je Artikel (einmal sortiert, neueste zuerst)
  const moves = new Map(), prices = new Map();
  for (const m of data.stockMovements || []) { if (!m || !m.inventoryItemId) continue; if (!moves.has(m.inventoryItemId)) moves.set(m.inventoryItemId, []); moves.get(m.inventoryItemId).push(m); }
  for (const p of data.purchasePriceHistory || []) { if (!p || !p.inventoryItemId) continue; if (!prices.has(p.inventoryItemId)) prices.set(p.inventoryItemId, []); prices.get(p.inventoryItemId).push(p); }
  const newest = (a, b) => str(b.createdAt).localeCompare(str(a.createdAt));
  for (const l of moves.values()) l.sort(newest);
  for (const l of prices.values()) l.sort(newest);

  const tiles = { out: 0, low: 0, uncounted: 0, ok: 0, value: 0, valueItems: 0, valueMissing: 0 };
  const supCount = new Map();
  const cards = items.map(item => {
    const mv = moves.get(item.id) || [];
    const counted = item.stockCounted === true || (item.stockCounted !== false && mv.some(m => m.type === 'COUNT')) || mv.some(m => m.type === 'COUNT' && str(m.createdAt) >= str(item.createdAt));
    const raw = num(item.currentStock), stock = Math.max(0, raw);
    const status = !counted ? 'UNCOUNTED' : IH.itemStatus(item);
    const pack = IH.packFor(data, item);
    let packs = null;
    const single = IH.unitInfo(item.baseUnit || item.unit)?.unit === 'piece' && pack && pack.perPackage === 1; // «140 × Stück» bringt nichts
    if (pack && pack.perPackage > 0 && stock > 0 && !single) {
      const full = Math.floor(stock / pack.perPackage + 1e-9), rest = round(stock - full * pack.perPackage, 6);
      if (full >= 1) packs = { full, packageUnit: pack.packageUnit, per: IH.formatBase(pack.perPackage, item), rest: rest > 1e-9 ? IH.formatBase(rest, item) : null };
    }
    // Preis: neuester sicherer Preis, Änderung zum vorherigen
    const ps = (prices.get(item.id) || []).map(p => ({ p, r: PU.itemUnitPrice(data, p, idx) })).filter(x => x.r.price != null && x.r.price > 0 && SAFE_PRICE.has(x.r.basis));
    const last = ps[0] || null, prev = ps.find(x => last && x.r.price !== last.r.price) || null;
    const lastPrice = last ? last.r.price : null;
    const changePct = last && prev ? round((last.r.price - prev.r.price) / prev.r.price * 100, 1) : null;
    const value = counted && lastPrice != null ? round(stock * lastPrice, 2) : null;
    // Lieferant: auf der Karte gewählt (✏️) → Gebinde → letzter Preis → letzter Wareneingang
    const receipt = mv.find(m => m.type === 'GOODS_RECEIPT' || m.type === 'PURCHASE') || null;
    const supId = (item.supplierId && suppliers.has(str(item.supplierId)) && str(item.supplierId)) || (pack && pack.supplierId) || (last && str(last.p.supplierId)) || (receipt && str(receipt.supplierId)) || '';
    const sup = supId ? suppliers.get(supId) : null;
    if (sup) supCount.set(supId, (supCount.get(supId) || 0) + 1);

    if (status === 'OUT') tiles.out++; else if (status === 'LOW') tiles.low++; else if (status === 'UNCOUNTED') tiles.uncounted++; else tiles.ok++;
    if (counted) { if (value != null) { tiles.value += value; tiles.valueItems++; } else tiles.valueMissing++; }
    return {
      id: item.id, name: str(item.name), emoji: str(item.emoji) || IC.emojiOf(item.name), status, counted, negative: raw < 0,
      unit: str(item.baseUnit || item.unit), stock: showQty(stock, item), packs,
      countAs: CU.show(stock, item), cu: CU.info(data, item),   // 📏 Bestand in der gewählten Zähleinheit
      min: num(item.minimumStock) > 0 ? IH.formatBase(num(item.minimumStock), item) : null,
      supplierId: sup ? str(sup.id) : null, supplierName: sup ? str(sup.name) : null,
      lastReceiptAt: receipt ? str(receipt.createdAt).slice(0, 10) : null,
      price: displayPrice(lastPrice, item), priceAt: last ? str(last.p.createdAt).slice(0, 10) : null, changePct, value,
      moves: mv.slice(0, 5).map(m => ({ type: str(m.type), qty: IH.formatBase(num(m.quantity), item), at: str(m.createdAt).slice(0, 16), note: str(m.notes).slice(0, 60) })),
      edit: IE.formValues(item, lastPrice),   // ✏️ Werte fürs Bearbeiten (Anzeige-Einheit)
    };
  });
  cards.sort((a, b) => RANK[a.status] - RANK[b.status] || a.name.localeCompare(b.name, 'de'));
  tiles.value = round(tiles.value, 2);
  const supplierList = [...supCount.entries()].map(([id, count]) => ({ id, name: str(suppliers.get(id).name), count })).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const allSuppliers = [...suppliers.values()].filter(s => s && s.id && s.active !== false).map(s => ({ id: str(s.id), name: str(s.name) })).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  return { tiles, suppliers: supplierList, allSuppliers, cards };
}

// letzter sicherer Einkaufspreis pro Lagereinheit (oder null) — auch für die Inventur
function lastSafePrice(data, itemId, idx = PU.makeIndex(data)) {
  const ps = (data.purchasePriceHistory || []).filter(p => p && p.inventoryItemId === itemId).sort((a, b) => str(b.createdAt).localeCompare(str(a.createdAt)));
  for (const p of ps) { const r = PU.itemUnitPrice(data, p, idx); if (r.price != null && r.price > 0 && SAFE_PRICE.has(r.basis)) return r.price; }
  return null;
}

module.exports = { build, displayPrice, showQty, lastSafePrice };
