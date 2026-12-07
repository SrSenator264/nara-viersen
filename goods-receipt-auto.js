'use strict';
// goods-receipt-auto.js — 📦 Wareneingang automatisch beim Freigeben einer Einkaufsrechnung.
// Regeln vom Inhaber (6.12.2026):
// - Nur wenn der Inhaber den Schalter einschaltet (settings.goodsReceipt.enabled) — mit Startdatum: ältere Rechnungen nie.
// - Teilweise: jede Zeile mit Karte (Lagerartikel) wird gebucht, der Rest bleibt offen («ohne Karte → 🃏»).
//   Wird die Karte später freigegeben, bucht receiveOpen() die offenen Zeilen genau einmal nach.
// - Lieferant über Name + aliases (MELKAA = MELEDI), auch wenn die Rechnung keine supplierId hat.
// - Pfand/Rabatt/negative Zeilen, 🚫/🏠-Karten und «Diverses» (Erciyes) werden nie gebucht.
// - Lieferschein + Sammelrechnung: dieselbe Ware wird nur einmal gebucht.
// - Rechnung bleibt «APPROVED» (kein POSTED mehr). Jede Zeile merkt sich receivedAt → nie doppelt.
const CI = require('./catalog-import.js');
const IC = require('./item-cards.js');

const str = v => (v == null ? '' : String(v));
const num = v => { const n = Number(v); return Number.isFinite(n) ? n : NaN; };
const round6 = n => Math.round(n * 1e6) / 1e6;
const isTestId = v => /^(TEST|UI_TEST)/i.test(str(v));
const normNo = v => str(v).toUpperCase().replace(/[^0-9A-Z]/g, '');
const DAY = /^\d{4}-\d{2}-\d{2}$/;

// ───────── Schalter ─────────
function settingsOf(d) {
  const s = (d && d.settings) || {}, g = s.goodsReceipt || {};
  return { enabled: g.enabled === true || s.autoGoodsReceipt === true, startAt: DAY.test(str(g.startAt)) ? str(g.startAt) : null };
}
function setSettings(d, { enabled, startAt }, { at, by = 'OWNER', newId } = {}) {
  if (typeof enabled !== 'boolean') throw Object.assign(new Error('BAD_ENABLED'), { code: 'BAD_ENABLED' });
  const day = startAt == null || startAt === '' ? str(at).slice(0, 10) : str(startAt);
  if (enabled && !DAY.test(day)) throw Object.assign(new Error('BAD_START'), { code: 'BAD_START' });
  d.settings ??= {};
  d.settings.goodsReceipt = { enabled, startAt: enabled ? day : (d.settings.goodsReceipt && d.settings.goodsReceipt.startAt) || null, updatedAt: at, updatedBy: by };
  if (d.settings.autoGoodsReceipt === true) delete d.settings.autoGoodsReceipt; // alter Schalter → neuer
  (d.auditEvents ??= []).push({ id: newId ? newId('audit') : 'audit_' + Date.now(), type: 'GOODS_RECEIPT_SETTINGS', createdAt: at, details: { by, enabled, startAt: d.settings.goodsReceipt.startAt } });
  return settingsOf(d);
}

// ───────── Kontext (einmal pro Aufruf aufgebaut) ─────────
function makeCtx(d) {
  const items = new Map((d.inventoryItems || []).filter(i => i && !isTestId(i.id) && i.active !== false).map(i => [i.id, i]));
  const decisions = new Map((d.itemCardDecisions || []).map(x => [x.key, x]));
  const suppliers = (d.suppliers || []).filter(s => s && !isTestId(s.id));
  const famOf = new Map(suppliers.map(s => [str(s.id), new Set([IC.familyOf(s.name), ...(s.aliases || []).map(IC.familyOf)])]));
  const moves = new Map(); // referenceId → GOODS_RECEIPT-Bewegungen
  for (const m of d.stockMovements || []) if (m && m.type === 'GOODS_RECEIPT' && m.referenceId) { if (!moves.has(m.referenceId)) moves.set(m.referenceId, []); moves.get(m.referenceId).push(m); }
  const priceKeys = new Set((d.purchasePriceHistory || []).map(x => x.importKey).filter(Boolean));
  return { items, decisions, suppliers, famOf, moves, priceKeys };
}

// Lieferant der Rechnung: supplierId, sonst Familie aus Name/aliases
function supplierOf(ctx, inv, family) {
  return ctx.suppliers.find(s => inv.supplierId && str(s.id) === str(inv.supplierId)) || ctx.suppliers.find(s => ctx.famOf.get(str(s.id)).has(family)) || null;
}

// Inhalt je Gebinde in der Einheit des Lagerartikels: zuerst das Gebinde der Rechnung (wenn umrechenbar), sonst der Lieferantenartikel
function perPackageFor(item, line, article) {
  const iu = CI.baseOf(item.baseUnit || item.unit); if (!iu) return { why: 'UNIT_MISMATCH' };
  const p = IC.packOf(line);
  if (p && p.baseUnit === iu.unit) return { per: round6(p.size / iu.factor), base: iu.unit, factor: iu.factor };
  if (article) {
    const au = CI.baseOf(article.inventoryBaseUnit || article.normalizedUnit), q = num(article.inventoryQuantityPerPackage || article.packageQuantity);
    if (au && q > 0 && au.unit === iu.unit) return { per: round6(q * au.factor / iu.factor), base: iu.unit, factor: iu.factor };
  }
  return { why: p ? 'UNIT_MISMATCH' : 'NO_PACK' };
}

// Zeile → Lagerartikel (+ Lieferantenartikel)
function resolveLine(d, ctx, inv, line, family, sup) {
  const key = IC.lineKey(inv.supplierName || (sup && sup.name), line);
  const dec = ctx.decisions.get(key);
  if (dec && (dec.action === 'IGNORE' || dec.action === 'PRIVATE')) return { skip: 'DECIDED_' + dec.action, key };
  if (IC.MISC_FAMILIES.has(family)) return { skip: 'MISC', key };
  const supIds = new Set(ctx.suppliers.filter(s => ctx.famOf.get(str(s.id)).has(family)).map(s => str(s.id)));
  if (sup) supIds.add(str(sup.id));
  const code = IC.codeOf(line);
  const arts = (d.supplierArticles || []).filter(a => a && !isTestId(a.id) && supIds.has(str(a.supplierId)));
  let article = (code && arts.find(a => str(a.articleNumber).trim().toUpperCase() === code && ctx.items.has(a.inventoryItemId)))
    || arts.find(a => a.cardKey === key && ctx.items.has(a.inventoryItemId))
    || (dec && dec.articleId && arts.find(a => a.id === dec.articleId)) || null;
  const itemId = (ctx.items.has(str(line.inventoryItemId)) && str(line.inventoryItemId)) || (article && article.inventoryItemId) || (dec && dec.itemId) || '';
  const item = ctx.items.get(itemId);
  if (!item) return { open: 'NO_CARD', key };
  if (article && article.inventoryItemId !== item.id) article = null;
  return { item, article, key };
}

// ───────── Buchen ─────────
// Rückgabe: { on, booked, already, open, skipped, noQty, dup, total, items, sample, reason? }
function receive(d, inv, { newId, at, by = 'OWNER' }, ctx) {
  const cfg = settingsOf(d);
  const lines = Array.isArray(inv && inv.lineItems) ? inv.lineItems : [];
  const res = { on: cfg.enabled, booked: 0, already: 0, open: 0, skipped: 0, noQty: 0, dup: 0, total: lines.length, items: 0, sample: [] };
  if (!cfg.enabled) return { ...res, reason: 'OFF' };
  if (!inv || isTestId(inv.id) || inv.category) return { ...res, reason: 'NOT_PURCHASE' };
  if (!['APPROVED', 'POSTED'].includes(str(inv.status).toUpperCase())) return { ...res, reason: 'NOT_APPROVED' };
  if (cfg.startAt && DAY.test(str(inv.invoiceDate)) && str(inv.invoiceDate) < cfg.startAt) return { ...res, reason: 'BEFORE_START' };
  if (!lines.length) return { ...res, reason: 'NO_LINES' };
  ctx ||= makeCtx(d);
  const own = ctx.moves.get(inv.id) || [];
  // alte Komplettbuchung (vor dem Teil-Wareneingang) → nichts mehr anfassen
  if (inv.postedAt || own.some(m => m.lineIndex == null)) return { ...res, already: lines.length, reason: 'ALREADY_POSTED' };

  const family = IC.familyOf(inv.supplierName || '');
  const sup = supplierOf(ctx, inv, family);
  // Lieferschein ↔ Sammelrechnung: schon gebuchte Ware der Gegenstücke (gleicher Artikel + gleiche Menge) wird nicht nochmal gebucht
  const no = normNo(inv.invoiceNumber), mine = (inv.includedDeliveryNotes || []).map(normNo);
  const pool = [];
  for (const o of d.invoices || []) {
    if (!o || o.id === inv.id || str(o.status).toUpperCase() === 'CANCELLED' || IC.familyOf(o.supplierName || '') !== family) continue;
    const ono = normNo(o.invoiceNumber);
    if ((ono && mine.includes(ono)) || (no && (o.includedDeliveryNotes || []).map(normNo).includes(no))) pool.push(...(ctx.moves.get(o.id) || []));
  }
  const used = new Set();
  const touched = new Set();

  lines.forEach((l, index) => {
    if (!l) return;
    if (l.receivedAt || own.some(m => m.lineIndex === index)) { res.already++; return; }
    if (isTestId(l.inventoryItemId)) { res.skipped++; return; }
    if (IC.isJunk(l)) { res.skipped++; return; }
    const r = resolveLine(d, ctx, inv, l, family, sup);
    if (r.skip) { res.skipped++; return; }
    const note = why => { res.open++; if (res.sample.length < 5) res.sample.push({ index, text: str(l.description || l.suggestedName || l.code || '?').slice(0, 60), why }); };
    if (r.open) return note(r.open);
    const qty = num(l.quantity);
    if (!(qty > 0)) { res.noQty++; if (res.sample.length < 5) res.sample.push({ index, text: str(l.description || '?').slice(0, 60), why: 'NO_QUANTITY' }); return; }
    const pk = perPackageFor(r.item, l, r.article);
    if (!pk.per) return note(pk.why);
    const delta = round6(qty * pk.per);
    const twin = pool.find(m => !used.has(m.id) && m.inventoryItemId === r.item.id && Math.abs(num(m.quantity) - delta) < 1e-6);
    if (twin) { used.add(twin.id); res.dup++; Object.assign(l, { receivedAt: at, receivedVia: 'DELIVERY_NOTE', receivedMovementId: twin.id }); return; }

    r.item.currentStock = round6((Number(r.item.currentStock) || 0) + delta);
    r.item.updatedAt = at;
    const unit = r.item.baseUnit || r.item.unit;
    const mov = { id: newId('mov'), type: 'GOODS_RECEIPT', inventoryItemId: r.item.id, quantity: delta, unit, referenceId: inv.id, lineIndex: index, lineKey: r.key,
      documentId: inv.documentId || null, supplierId: (sup && sup.id) || inv.supplierId || null, createdAt: at, notes: 'Wareneingang ' + str(inv.invoiceNumber), via: 'AUTO_RECEIPT', by };
    (d.stockMovements ??= []).push(mov);
    if (!ctx.moves.has(inv.id)) ctx.moves.set(inv.id, []);
    ctx.moves.get(inv.id).push(mov);
    Object.assign(l, { receivedAt: at, receivedQty: delta, inventoryItemId: r.item.id, supplierArticleId: (r.article && r.article.id) || l.supplierArticleId || null, inventoryQuantityPerPackage: pk.per, inventoryBaseUnit: unit });
    // Einkaufspreis → Preisverlauf (pro g/ml/Stück; gleiche Zeile schon über die Karte drin → nicht doppelt)
    const price = num(l.unitPrice), key = 'inv:' + inv.id + ':' + index;
    if (price > 0 && !ctx.priceKeys.has(key) && !ctx.priceKeys.has('card:' + inv.id + ':' + index)) {
      (d.purchasePriceHistory ??= []).push({ id: newId('price'), supplierId: (sup && sup.id) || inv.supplierId || null, inventoryItemId: r.item.id, supplierArticleId: (r.article && r.article.id) || null,
        invoiceId: inv.id, invoiceNumber: inv.invoiceNumber || null, unitPrice: round6(price / (pk.per * pk.factor)), packagePrice: price, baseUnit: pk.base, currency: inv.currency || 'EUR',
        createdAt: DAY.test(str(inv.invoiceDate)) ? inv.invoiceDate + 'T12:00:00.000Z' : at, importedAt: at, source: 'INVOICE', importKey: key });
      ctx.priceKeys.add(key);
    }
    touched.add(r.item.id); res.booked++;
  });

  res.items = touched.size;
  const prev = inv.goodsReceipt || {};
  inv.goodsReceipt = { at, booked: (prev.booked || 0) + res.booked, dup: (prev.dup || 0) + res.dup, open: res.open + res.noQty, skipped: res.skipped };
  if (res.booked || res.dup) (d.auditEvents ??= []).push({ id: newId('audit'), type: 'GOODS_RECEIPT_AUTO', entityId: inv.id, createdAt: at, details: { by, invoiceNumber: inv.invoiceNumber || null, booked: res.booked, dup: res.dup, open: res.open, items: res.items } });
  return res;
}

// Offene Zeilen aller freigegebenen Rechnungen ab Startdatum nachbuchen (nach Kartenfreigabe / Einschalten)
function receiveOpen(d, { newId, at, by = 'OWNER' }) {
  const out = { on: settingsOf(d).enabled, invoices: 0, booked: 0, dup: 0, open: 0 };
  if (!out.on) return out;
  const ctx = makeCtx(d);
  for (const inv of d.invoices || []) {
    if (!inv || inv.category || !Array.isArray(inv.lineItems) || !inv.lineItems.length) continue;
    if (inv.lineItems.every(l => !l || l.receivedAt)) continue;
    const r = receive(d, inv, { newId, at, by }, ctx);
    if (r.reason) continue;
    if (r.booked || r.dup) out.invoices++;
    out.booked += r.booked; out.dup += r.dup; out.open += r.open;
  }
  return out;
}

module.exports = { settingsOf, setSettings, receive, receiveOpen, perPackageFor };
