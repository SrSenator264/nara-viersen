'use strict';
// purchase-lines.js — Beim Freigeben einer Einkaufsrechnung die Positionen als «Einkauf» festhalten
// (Artikelname + Menge als Gebinde / Liter / Stück), OHNE den Lagerbestand zu verändern (solange es noch keine Inventur gibt).
// Wiederholtes Freigeben ersetzt die Zeilen derselben Rechnung, nichts wird doppelt gespeichert.
const str = v => (v == null ? '' : String(v).trim());
const num = v => { const n = Number(String(v).replace(',', '.')); return v === '' || v == null || !Number.isFinite(n) ? null : n; };

// «Karton» + 5 kg  →  { unit:'Karton', content:'5 kg' }; Liter/Stück/kg ohne Gebinde → Menge direkt in dieser Einheit
function unitOf(l) {
  const pu = str(l.packageUnit), cu = str(l.packageContentUnit).toLowerCase(), pc = num(l.packageContent);
  const base = { l: 'L', ltr: 'L', liter: 'L', ml: 'ml', kg: 'kg', g: 'g', st: 'Stück', 'stück': 'Stück', piece: 'Stück', stk: 'Stück' }[cu] || str(l.packageContentUnit);
  return { unit: pu || base || '', content: pc != null && base ? pc + ' ' + base : '' };
}

function recordLines(d, inv, { newId, at }) {
  const lines = Array.isArray(inv.lineItems) ? inv.lineItems : [];
  d.purchaseLines = (d.purchaseLines || []).filter(x => x.invoiceId !== inv.id);
  if (!lines.length) return { recorded: false, reason: 'NO_LINES', positions: 0 };
  for (const l of lines) {
    const u = unitOf(l);
    d.purchaseLines.push({ id: newId('pl'), invoiceId: inv.id, documentId: inv.documentId || null, supplierId: inv.supplierId || null, supplierName: str(inv.supplierName), invoiceNumber: str(inv.invoiceNumber), date: str(inv.invoiceDate),
      name: str(l.suggestedName) || str(l.description), description: str(l.description), code: str(l.code), quantity: num(l.quantity), unit: u.unit, content: u.content, unitPrice: num(l.unitPrice), lineTotal: num(l.lineTotal), createdAt: at });
  }
  (d.auditEvents ??= []).push({ id: newId('audit'), type: 'PURCHASE_LINES_RECORDED', entityId: inv.id, createdAt: at, details: { invoiceNumber: inv.invoiceNumber || null, positions: lines.length, via: 'DOC_ROUTER' } });
  return { recorded: true, positions: lines.length };
}

module.exports = { recordLines, unitOf };
