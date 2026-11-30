'use strict';
// price-unit.js — purchasePriceHistory.unitPrice beim LESEN auf «Preis pro Lagereinheit des Artikels» bringen.
// Warum: die Buchung einer Rechnung (server.js, Wareneingang) speichert line.unitPrice = Gebindepreis
// (z. B. 37,50 € für einen Karton à 10 kg), der Bestand wächst aber um Menge × Inhalt in der Einheit des Artikels.
// COGS (Menge × Preis) und Rezeptkosten brauchen den Preis pro Lagereinheit → hier umrechnen, Daten bleiben unverändert.
//   • HISTORICAL_IMPORT / Einträge mit baseUnit: Preis pro g/ml/Stück → in die Einheit des Artikels (kg-Artikel ×1000).
//   • aus gebuchter Rechnung (invoiceId): Gebindepreis ÷ Inhalt der Rechnungszeile (gleiche Felder wie beim Buchen);
//     ohne Zeile: Inhalt vom Lieferantenartikel. Unbekannt → Preis unverändert, normalized:false.
const CI = require('./catalog-import.js');
const str = v => (v == null ? '' : String(v));
const pos = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : null; };
const r6 = n => Math.round(n * 1e6) / 1e6;

// Inhalt pro Gebinde in der Lagereinheit — exakt wie beim Buchen in server.js
const perPackageOf = line => pos(line && (line.inventoryQuantityPerPackage || line.normalizedQuantityPerPackage || line.packageQuantity));

const cache = new WeakMap();
function makeIndex(data) {
  if (cache.has(data)) return cache.get(data);
  const idx = {
    invoices: new Map((data.invoices || []).map(i => [str(i.id), i])),
    articles: new Map((data.supplierArticles || []).map(a => [str(a.id), a])),
    items: new Map((data.inventoryItems || []).map(i => [str(i.id), i])),
  };
  cache.set(data, idx);
  return idx;
}

// → { price, normalized, basis } ; price null wenn unitPrice keine Zahl ist
function itemUnitPrice(data, p, idx = makeIndex(data)) {
  const raw = Number(p && p.unitPrice);
  if (!Number.isFinite(raw)) return { price: null, normalized: false, basis: 'INVALID' };
  if (p.baseUnit || p.source === CI.SOURCE) {
    const item = idx.items.get(str(p.inventoryItemId)), iu = CI.baseOf(item && (item.baseUnit || item.unit)), pu = p.baseUnit || (iu && iu.unit);
    if (!iu || !pu) return { price: raw, normalized: false, basis: 'BASE_UNKNOWN_ITEM_UNIT' };
    if (iu.unit !== pu) return { price: raw, normalized: false, basis: 'BASE_UNIT_MISMATCH' };
    return { price: r6(raw * iu.factor), normalized: true, basis: 'BASE' };
  }
  if (p.invoiceId) {
    const inv = idx.invoices.get(str(p.invoiceId)), lines = (inv && (inv.lineItems || inv.lines)) || [];
    const same = l => str(l.inventoryItemId) === str(p.inventoryItemId);
    const line = lines.find(l => same(l) && (!p.supplierArticleId || str(l.supplierArticleId) === str(p.supplierArticleId)) && Number(l.unitPrice) === raw) || lines.find(l => same(l) && Number(l.unitPrice) === raw);
    const per = perPackageOf(line);
    if (per) return { price: r6(raw / per), normalized: true, basis: 'INVOICE_LINE' };
  }
  const art = p.supplierArticleId ? idx.articles.get(str(p.supplierArticleId)) : null, per = perPackageOf(art);
  if (p.invoiceId && per) return { price: r6(raw / per), normalized: true, basis: 'SUPPLIER_ARTICLE' };
  return { price: raw, normalized: false, basis: p.invoiceId ? 'PACKAGE_SIZE_UNKNOWN' : 'AS_STORED' };
}

// letzter Preis je Artikel (optional nur bis `day`, optional ohne HISTORICAL_IMPORT) in Lagereinheit
function lastPrice(data, itemId, { untilDay = null, dayOf = v => str(v).slice(0, 10), excludeHistorical = false, idx = makeIndex(data) } = {}) {
  const p = (data.purchasePriceHistory || []).filter(x => (!excludeHistorical || x.source !== CI.SOURCE) && str(x.inventoryItemId) === str(itemId) && (untilDay == null || dayOf(x.createdAt || '') <= untilDay))
    .sort((a, b) => str(b.createdAt).localeCompare(str(a.createdAt)))[0];
  return p ? { ...itemUnitPrice(data, p, idx), entry: p } : null;
}

module.exports = { perPackageOf, makeIndex, itemUnitPrice, lastPrice };
