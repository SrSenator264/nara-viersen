'use strict';
// goods-receipt-auto.js — Beim Freigeben einer Einkaufsrechnung (Beleg-Eingang) den Wareneingang automatisch buchen,
// aber NUR wenn jede Position schon einem Lagerartikel zugeordnet ist (über supplierArticles: Lieferant + Artikelnummer).
// Alles oder nichts, wie /api/goods-receipt: fehlt eine Zuordnung, bleibt der Bestand unverändert und die Rechnung nur «freigegeben».
const str = v => (v == null ? '' : String(v));
const num = v => { const n = Number(v); return Number.isFinite(n) ? n : NaN; };
// gleiche Regel wie /api/goods-receipt
const unitOk = (lineUnit, itemUnit) => { const a = str(lineUnit).toLowerCase(), b = str(itemUnit).toLowerCase(); return (a === 'st' && b === 'piece') || (a === 'stück' && b === 'piece') || (a === 'kg' && b === 'kg') || (a === 'l' && b === 'l') || (!!a && a === b); };

// Position → Lagerartikel + Menge je Gebinde (aus der Position selbst oder dem gespeicherten Lieferantenartikel)
function resolveLine(d, inv, line) {
  const code = str(line.code || line.supplierArticleCode).trim();
  const article = code ? (d.supplierArticles || []).find(x => x.supplierId && x.supplierId === inv.supplierId && str(x.articleNumber).trim() === code) : null;
  const itemId = str(line.inventoryItemId) || (article && article.inventoryItemId) || '';
  const item = itemId ? (d.inventoryItems || []).find(x => x.id === itemId) : null;
  if (!item) return { ok: false, why: 'NOT_ASSIGNED' };
  const qty = num(line.quantity);
  const perPackage = num(line.inventoryQuantityPerPackage || line.normalizedQuantityPerPackage || (article && (article.inventoryQuantityPerPackage || article.normalizedQuantityPerPackage || article.packageQuantity)));
  const lineUnit = str(line.inventoryBaseUnit || (article && (article.inventoryBaseUnit || article.normalizedUnit)) || line.packageContentUnit);
  const itemUnit = item.baseUnit || item.unit;
  if (!(qty > 0) || !(perPackage > 0)) return { ok: false, why: 'NO_QUANTITY' };
  if (!unitOk(lineUnit, itemUnit)) return { ok: false, why: 'UNIT_MISMATCH' };
  return { ok: true, item, article, delta: qty * perPackage, perPackage, lineUnit };
}

// Rückgabe: { booked:true, items, positions } | { booked:false, reason, total, open, sample:[Beschreibungen] }
function tryAutoReceipt(d, inv, { newId, at }) {
  const lines = Array.isArray(inv.lineItems) ? inv.lineItems : [];
  if (!lines.length) return { booked: false, reason: 'NO_LINES', total: 0, open: 0, sample: [] };
  const st = str(inv.status).toUpperCase();
  if (st === 'POSTED' || inv.postedAt) return { booked: false, reason: 'ALREADY_POSTED', total: lines.length, open: 0, sample: [] };
  const prepared = lines.map(l => ({ l, r: resolveLine(d, inv, l) })), bad = prepared.filter(x => !x.r.ok);
  if (bad.length) return { booked: false, reason: 'LINES_OPEN', total: lines.length, open: bad.length, sample: bad.slice(0, 5).map(x => str(x.l.description || x.l.code || '?').slice(0, 60)) };
  const touched = new Set();
  for (const { l, r } of prepared) {
    r.item.currentStock = (Number(r.item.currentStock) || 0) + r.delta; touched.add(r.item.id);
    (d.stockMovements ??= []).push({ id: newId('mov'), type: 'GOODS_RECEIPT', inventoryItemId: r.item.id, quantity: r.delta, unit: r.item.baseUnit || r.item.unit, referenceId: inv.id, documentId: inv.documentId || null, supplierId: inv.supplierId || null, createdAt: at, notes: 'Wareneingang ' + str(inv.invoiceNumber), via: 'DOC_ROUTER' });
    const price = Number(l.unitPrice); if (Number.isFinite(price) && price >= 0) (d.purchasePriceHistory ??= []).push({ id: newId('price'), supplierId: inv.supplierId || null, inventoryItemId: r.item.id, supplierArticleId: (r.article && r.article.id) || l.supplierArticleId || null, invoiceId: inv.id, unitPrice: price, currency: inv.currency || 'EUR', createdAt: at });
    Object.assign(l, { inventoryItemId: r.item.id, supplierArticleId: (r.article && r.article.id) || l.supplierArticleId || null, inventoryQuantityPerPackage: r.perPackage, inventoryBaseUnit: r.lineUnit });
  }
  Object.assign(inv, { status: 'POSTED', postedAt: at, updatedAt: at });
  (d.auditEvents ??= []).push({ id: newId('audit'), type: 'GOODS_RECEIPT_AUTO', entityId: inv.id, createdAt: at, details: { invoiceNumber: inv.invoiceNumber || null, positions: lines.length, items: touched.size, via: 'DOC_ROUTER' } });
  return { booked: true, items: touched.size, positions: lines.length };
}

module.exports = { tryAutoReceipt, resolveLine, unitOk };
