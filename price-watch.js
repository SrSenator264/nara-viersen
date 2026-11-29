'use strict';
// price-watch.js — Preisanstieg erkennen: neuer Einkaufspreis vs. letzter Preis desselben Artikels (purchasePriceHistory,
// inkl. HISTORICAL_IMPORT). Nur Hinweis, ändert nichts. Vergleich nur «Gleiches mit Gleichem»:
//   Preisverlauf mit Basiseinheit (Import, baseUnit gesetzt) ↔ neuer Preis pro g/ml/Stück
//   Preis aus gebuchter Rechnung (Gebindepreis) ↔ neuer Gebindepreis, nur gleicher Lieferantenartikel
// Nur Preise der letzten 12 Monate vor dem Rechnungsdatum (sonst meldet die Inflation alles).
const CI = require('./catalog-import.js');
const THRESHOLD = 10, MONTHS = 12;
const str = v => (v == null ? '' : String(v));
const day = v => str(v).slice(0, 10);
const minus = (d, months) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCMonth(x.getUTCMonth() - months); return x.toISOString().slice(0, 10); };
const r4 = n => Math.round(n * 10000) / 10000;

function itemFor(data, inv, line) {
  const items = data.inventoryItems || [];
  let article = null;
  if (line.supplierArticleId) article = (data.supplierArticles || []).find(a => a.id === line.supplierArticleId) || null;
  if (!article && inv.supplierId && str(line.code).trim()) article = (data.supplierArticles || []).find(a => str(a.supplierId) === str(inv.supplierId) && str(a.articleNumber).trim() === str(line.code).trim()) || null;
  const itemId = str(line.inventoryItemId) || (article && article.inventoryItemId) || '';
  const item = itemId ? items.find(i => str(i.id) === itemId) : null;
  return { item, article };
}

// Preise einer Rechnungszeile: Gebindepreis + Preis pro Basiseinheit (falls umrechenbar)
function linePrices(line, article) {
  const pkg = Number(line.unitPrice);
  if (!Number.isFinite(pkg) || pkg <= 0) return null;
  const bp = CI.basePrice({ packagePrice: pkg, packageContent: line.packageContent !== '' && line.packageContent != null ? line.packageContent : article && article.inventoryQuantityPerPackage,
    packageContentUnit: line.packageContentUnit || (article && (article.inventoryBaseUnit || article.normalizedUnit)), packageUnit: line.packageUnit });
  return { pkg, base: bp ? bp.unitPrice : null, baseUnit: bp ? bp.baseUnit : null };
}

function previous(data, { itemId, articleId, before, excludeInvoiceId, prices }) {
  const from = minus(before, MONTHS);
  const hist = (data.purchasePriceHistory || []).filter(p => str(p.inventoryItemId) === itemId && (!excludeInvoiceId || str(p.invoiceId) !== excludeInvoiceId) && day(p.createdAt) <= before && day(p.createdAt) >= from && Number(p.unitPrice) > 0)
    .sort((a, b) => str(b.createdAt).localeCompare(str(a.createdAt)));
  for (const p of hist) {
    if (p.baseUnit || p.source === CI.SOURCE) { if (prices.base != null && (!p.baseUnit || p.baseUnit === prices.baseUnit)) return { old: Number(p.unitPrice), now: prices.base, kind: 'BASE', baseUnit: prices.baseUnit, date: day(p.createdAt), source: p.source || null }; continue; }
    if (articleId && str(p.supplierArticleId) === articleId) return { old: Number(p.unitPrice), now: prices.pkg, kind: 'PACKAGE', date: day(p.createdAt), source: p.source || null };
  }
  return null;
}

// Hinweise für eine Rechnung (Entwurf oder freigegeben); lines = lineItems
function checkInvoice(data, inv, { threshold = THRESHOLD } = {}) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(day(inv.invoiceDate)) ? day(inv.invoiceDate) : day(inv.createdAt) || new Date().toISOString().slice(0, 10);
  const out = [], seen = new Set();
  for (const line of inv.lineItems || inv.lines || []) {
    const { item, article } = itemFor(data, inv, line); if (!item || seen.has(item.id)) continue;
    const prices = linePrices(line, article); if (!prices) continue;
    const prev = previous(data, { itemId: str(item.id), articleId: article ? str(article.id) : '', before: date, excludeInvoiceId: inv.id ? str(inv.id) : '', prices });
    if (!prev || !(prev.old > 0)) continue;
    const pct = Math.round((prev.now - prev.old) / prev.old * 1000) / 10;
    if (pct < threshold) continue;
    seen.add(item.id);
    out.push({ invoiceId: inv.id || null, invoiceNumber: inv.invoiceNumber || null, invoiceDate: date, supplierName: inv.supplierName || ((data.suppliers || []).find(s => s.id === inv.supplierId) || {}).name || null,
      itemId: item.id, itemName: item.name, description: str(line.description) || null, kind: prev.kind, baseUnit: prev.baseUnit || null, oldPrice: r4(prev.old), oldDate: prev.date, newPrice: r4(prev.now), pct, oldSource: prev.source });
  }
  return out;
}

// alle Hinweise der letzten `days` Tage (für Übersicht / Agenten)
function recent(data, { today = new Date().toISOString().slice(0, 10), days = 60 } = {}) {
  const from = new Date(Date.parse(today + 'T00:00:00Z') - days * 864e5).toISOString().slice(0, 10);
  return (data.invoices || []).filter(i => !['CANCELLED', 'ARCHIVED_DUPLICATE'].includes(str(i.status).toUpperCase()) && day(i.invoiceDate || i.createdAt) >= from)
    .flatMap(i => checkInvoice(data, i)).sort((a, b) => b.pct - a.pct);
}

const unitLabel = a => (a.kind === 'BASE' ? (a.baseUnit === 'g' ? '/kg' : a.baseUnit === 'ml' ? '/l' : '/Stk') : '/Gebinde');
const shown = a => (a.kind === 'BASE' && a.baseUnit !== 'piece' ? [a.oldPrice * 1000, a.newPrice * 1000] : [a.oldPrice, a.newPrice]);
const eur = n => n.toFixed(2).replace('.', ',') + ' €';
function telegramText(alerts) {
  if (!alerts.length) return '';
  const a0 = alerts[0];
  const lines = [`📈 ارتفاع أسعار — ${a0.supplierName || '?'}${a0.invoiceNumber ? ' · ' + a0.invoiceNumber : ''}`];
  for (const a of alerts.slice(0, 8)) { const [o, n] = shown(a); lines.push(`• ${a.itemName}: ${eur(o)} → ${eur(n)}${unitLabel(a)} (+${a.pct}%) · آخر سعر ${a.oldDate}`); }
  if (alerts.length > 8) lines.push(`… و${alerts.length - 8} كمان`);
  return lines.join('\n');
}

module.exports = { THRESHOLD, MONTHS, checkInvoice, recent, linePrices, telegramText, shown, unitLabel };
