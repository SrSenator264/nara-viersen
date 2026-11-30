'use strict';
// catalog-import.js — alte Einkaufsrechnungen → Artikelstamm + Preisverlauf (nur Stammdaten).
// Schreibt NIE currentStock, stockMovements, invoices oder Buchungen. Preise bekommen source=HISTORICAL_IMPORT
// und zählen deshalb nicht in den Wareneinsatz (COGS) — nur für Preisverlauf, Rezeptkosten, Vergleich.
// unitPrice in purchasePriceHistory = Preis pro Basiseinheit (g / ml / piece), wie COGS und dish-cost es erwarten.
const SOURCE = 'HISTORICAL_IMPORT';
const MAX_FILES = 20;
const str = v => (v == null ? '' : String(v));
const norm = v => str(v).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, ' ').trim();
const LEGAL = new Set(['gmbh', 'co', 'kg', 'ug', 'ag', 'ohg', 'e', 'k', 'mbh', 'und', 'handels', 'handel', 'grosshandel']);
const coreName = v => norm(v).split(' ').filter(w => w && !LEGAL.has(w)).join(' ');
const round4 = n => Math.round(n * 10000) / 10000;
const NON_GOODS = /pfand|leergut|rabatt|skonto|gutschrift|fracht|liefergeb|lieferkost|versand|porto|maut|transport|mindermenge|zuschlag/i;

// Einheit → Basiseinheit; null wenn unbekannt
function baseOf(unit) {
  const u = norm(unit);
  if (['g', 'gr', 'gramm'].includes(u)) return { unit: 'g', factor: 1 };
  if (['kg', 'kilo', 'kilogramm'].includes(u)) return { unit: 'g', factor: 1000 };
  if (['ml'].includes(u)) return { unit: 'ml', factor: 1 };
  if (['cl'].includes(u)) return { unit: 'ml', factor: 10 };
  if (['l', 'lt', 'ltr', 'liter'].includes(u)) return { unit: 'ml', factor: 1000 };
  if (['stk', 'st', 'stuck', 'stueck', 'piece', 'pcs', 'pc', 'x'].includes(u)) return { unit: 'piece', factor: 1 };
  return null;
}
// Basiseinheit eines Lagerartikels (alte Daten: unit, neuere: baseUnit; 'Stück'/'Stk' = piece)
const unitOf = i => { const b = baseOf(i && (i.baseUnit || i.unit)); return b ? b.unit : null; };
const isPieceUnit = u => { const b = baseOf(u); return !!b && b.unit === 'piece'; };

// Preis pro Basiseinheit aus Gebindepreis + Inhalt; null wenn nicht sicher umrechenbar
function basePrice({ packagePrice, packageContent, packageContentUnit, packageUnit }) {
  const p = Number(packagePrice);
  if (!Number.isFinite(p) || p <= 0) return null;
  let content = Number(packageContent), b = baseOf(packageContentUnit);
  if ((!Number.isFinite(content) || content <= 0 || !b) && isPieceUnit(packageUnit)) { content = 1; b = { unit: 'piece', factor: 1 }; }
  if (!b || !Number.isFinite(content) || content <= 0) return null;
  return { baseUnit: b.unit, unitPrice: round4(p / (content * b.factor)) };
}

// Branchenwörter: «Getränke Müller» ≠ «Getränke Schmidt» — gleiche erste Silbe reicht hier nicht
const GENERIC = new Set(['getranke', 'getraenke', 'backerei', 'baeckerei', 'metzgerei', 'fleischerei', 'konditorei', 'obst', 'gemuse', 'gemuese', 'lebensmittel', 'feinkost', 'gastro', 'gastronomie',
  'frischdienst', 'frischemarkt', 'food', 'foods', 'import', 'export', 'vertrieb', 'service', 'international', 'bio', 'cash', 'markt', 'supermarkt', 'brauerei', 'kaffee', 'fisch', 'fischhandel', 'verpackung', 'reinigung']);
function matchSupplier(data, name) {
  const n = coreName(name); if (!n) return null;
  const list = data.suppliers || [];
  const first = n.split(' ')[0];
  return list.find(s => coreName(s.name) === n)
    || list.find(s => { const c = coreName(s.name); return c && !GENERIC.has(c) && !GENERIC.has(n) && (n.includes(c) || c.includes(n)); })
    || list.find(s => { const a = coreName(s.name).split(' ')[0]; return a && a.length >= 4 && !GENERIC.has(a) && first === a; })
    || null;
}
function matchItem(data, supplierId, code, names) {
  if (supplierId && code) {
    const art = (data.supplierArticles || []).find(a => str(a.supplierId) === str(supplierId) && str(a.articleNumber).trim() === str(code).trim());
    if (art && art.inventoryItemId) return { itemId: art.inventoryItemId, articleId: art.id, via: 'ARTICLE' };
  }
  const items = data.inventoryItems || [];
  for (const nm of names) {
    const n = norm(nm); if (!n) continue;
    const it = items.find(i => norm(i.name) === n); if (it) return { itemId: it.id, articleId: null, via: 'NAME' };
  }
  return null;
}
const importKey = (supplierName, invoiceNumber, invoiceDate, code, name) => [coreName(supplierName), norm(invoiceNumber) || str(invoiceDate).slice(0, 10), norm(code) || norm(name)].join('|');

// Rechnungsleser-Ergebnis → Vorschauzeilen
function buildRows(ex, file, data) {
  const supplierName = str(ex && ex.supplierName).trim();
  const sup = matchSupplier(data, supplierName);
  const invoiceDate = /^\d{4}-\d{2}-\d{2}/.test(str(ex && ex.invoiceDate)) ? str(ex.invoiceDate).slice(0, 10) : '';
  const invoiceNumber = str(ex && ex.invoiceNumber).trim();
  const done = new Set((data.purchasePriceHistory || []).filter(p => p.importKey).map(p => p.importKey));
  return (Array.isArray(ex && ex.lines) ? ex.lines : []).map((l, i) => {
    const originalName = str(l.originalDescription).trim(), suggestedName = str(l.suggestedInventoryName || originalName).trim();
    const code = str(l.supplierArticleCode).trim();
    let packagePrice = Number(l.unitPrice);
    const qty = Number(l.quantity), total = Number(l.lineTotal);
    if ((!Number.isFinite(packagePrice) || packagePrice <= 0) && Number.isFinite(total) && Number.isFinite(qty) && qty > 0) packagePrice = round4(total / qty);
    const bp = basePrice({ packagePrice, packageContent: l.packageContent, packageContentUnit: l.packageContentUnit, packageUnit: l.packageUnit });
    const m = matchItem(data, sup && sup.id, code, [suggestedName, originalName]);
    const key = importKey(supplierName, invoiceNumber, invoiceDate, code, originalName);
    const row = {
      rowId: file.id + ':' + i, fileId: file.id, filename: file.filename || '',
      supplierName, supplierId: sup ? sup.id : null, invoiceNumber, invoiceDate,
      code, originalName, suggestedName,
      packageUnit: str(l.packageUnit) || null, packageContent: Number.isFinite(Number(l.packageContent)) ? Number(l.packageContent) : null, packageContentUnit: str(l.packageContentUnit) || null,
      packagePrice: Number.isFinite(packagePrice) ? round4(packagePrice) : null,
      baseUnit: bp ? bp.baseUnit : null, unitPrice: bp ? bp.unitPrice : null,
      itemId: m ? m.itemId : null, articleId: m ? m.articleId : null, matchedBy: m ? m.via : null,
      importKey: key, alreadyImported: done.has(key),
      action: 'NEW', note: null,
    };
    if (m) row.action = 'LINK';
    if (NON_GOODS.test(originalName) || !(row.packagePrice > 0)) { row.action = 'SKIP'; row.note = 'NOT_GOODS'; }
    else if (row.alreadyImported) { row.action = 'SKIP'; row.note = 'ALREADY_IMPORTED'; }
    else if (!bp) row.note = 'UNIT_UNKNOWN';
    else if (!invoiceDate) row.note = 'NO_DATE';
    return row;
  });
}

// Zeile + Änderungen vom Inhaber → geprüfte Zeile oder Fehlergrund
function resolveRow(row, edit) {
  const r = { ...row, ...Object.fromEntries(Object.entries(edit || {}).filter(([k]) => ['action', 'itemId', 'name', 'invoiceDate', 'packageContent', 'packageContentUnit', 'packagePrice', 'supplierName'].includes(k))) };
  if (r.action === 'SKIP') return { skip: true };
  if (!['LINK', 'NEW'].includes(r.action)) return { error: 'BAD_ACTION' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str(r.invoiceDate))) return { error: 'NO_DATE' };
  if (!str(r.supplierName).trim()) return { error: 'NO_SUPPLIER' };
  const bp = basePrice(r);
  if (!bp) return { error: 'UNIT_UNKNOWN' };
  if (r.action === 'LINK' && !r.itemId) return { error: 'NO_ITEM' };
  if (r.action === 'NEW' && !str(r.name || r.suggestedName).trim()) return { error: 'NO_NAME' };
  return { row: { ...r, baseUnit: bp.baseUnit, unitPrice: bp.unitPrice } };
}

// ausgewählte Zeilen speichern. edits: [{rowId, action, itemId?, name?, invoiceDate?, packageContent?, packageContentUnit?, packagePrice?}]
function apply(data, job, edits, { now = new Date(), newId, by = 'OWNER' }) {
  for (const k of ['suppliers', 'inventoryItems', 'supplierArticles', 'purchasePriceHistory', 'auditEvents']) data[k] ??= [];
  const id = p => newId ? newId(p) : p + '_' + now.getTime().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  const byRow = new Map((job.rows || []).map(r => [r.rowId, r]));
  const done = new Set(data.purchasePriceHistory.filter(p => p.importKey).map(p => p.importKey));
  const ts = now.toISOString(), out = { prices: 0, newItems: 0, newSuppliers: 0, newArticles: 0, skipped: 0, errors: [] };
  const stockBefore = new Map(data.inventoryItems.map(i => [i.id, i.currentStock]));
  for (const e of edits || []) {
    const base = byRow.get(str(e.rowId)); if (!base) { out.errors.push({ rowId: e.rowId, error: 'NO_ROW' }); continue; }
    const res = resolveRow(base, e);
    if (res.skip) { out.skipped++; continue; }
    if (res.error) { out.errors.push({ rowId: base.rowId, error: res.error }); continue; }
    const r = res.row;
    if (done.has(r.importKey)) { out.errors.push({ rowId: r.rowId, error: 'ALREADY_IMPORTED' }); continue; }
    // erst prüfen, dann anlegen — sonst bleibt bei NO_ITEM / UNIT_MISMATCH ein neuer Lieferant ohne Preis zurück
    let item = r.action === 'LINK' ? data.inventoryItems.find(i => str(i.id) === str(r.itemId)) : null;
    if (r.action === 'LINK' && !item) { out.errors.push({ rowId: r.rowId, error: 'NO_ITEM' }); continue; }
    if (item && unitOf(item) && unitOf(item) !== r.baseUnit) { out.errors.push({ rowId: r.rowId, error: 'UNIT_MISMATCH' }); continue; }
    let sup = data.suppliers.find(s => str(s.id) === str(r.supplierId)) || matchSupplier(data, r.supplierName);
    if (!sup) { sup = { id: id('supplier'), name: r.supplierName.trim(), active: true, source: SOURCE, createdAt: ts, updatedAt: ts }; data.suppliers.push(sup); out.newSuppliers++; }
    if (!item) {
      const nm = str(r.name || r.suggestedName).trim();
      item = data.inventoryItems.find(i => norm(i.name) === norm(nm) && unitOf(i) === r.baseUnit);
      if (!item) { item = { id: id('item'), name: nm, unit: r.baseUnit, baseUnit: r.baseUnit, currentStock: 0, minimumStock: 0, active: true, source: SOURCE, createdAt: ts, updatedAt: ts }; data.inventoryItems.push(item); out.newItems++; }
    }
    if (unitOf(item) && unitOf(item) !== r.baseUnit) { out.errors.push({ rowId: r.rowId, error: 'UNIT_MISMATCH' }); continue; }
    let art = data.supplierArticles.find(a => str(a.supplierId) === str(sup.id) && (r.code ? str(a.articleNumber).trim() === r.code : norm(a.name) === norm(r.originalName)));
    const content = Number(r.packageContent) > 0 ? Number(r.packageContent) * (baseOf(r.packageContentUnit) || { factor: 1 }).factor : 1;
    if (!art) {
      art = { id: id('article'), supplierId: sup.id, inventoryItemId: item.id, name: r.originalName || item.name, articleNumber: r.code || '', packageUnit: r.packageUnit || '', packageQuantity: content, normalizedUnit: r.baseUnit,
        purchasePackageUnit: r.packageUnit || '', inventoryQuantityPerPackage: content, inventoryBaseUnit: r.baseUnit, lastPurchasePrice: r.packagePrice, lastPurchaseDate: r.invoiceDate, active: true, source: SOURCE, createdAt: ts, updatedAt: ts };
      data.supplierArticles.push(art); out.newArticles++;
    } else if (!art.lastPurchaseDate || str(art.lastPurchaseDate) <= r.invoiceDate) {
      // nur «letzter Preis» am Artikel nachziehen, wenn diese Rechnung neuer ist
      if (!art.lastPurchaseDate || art.source === SOURCE) Object.assign(art, { lastPurchasePrice: r.packagePrice, lastPurchaseDate: r.invoiceDate, updatedAt: ts });
      if (!art.inventoryItemId) art.inventoryItemId = item.id;
    }
    data.purchasePriceHistory.push({ id: id('price'), supplierId: sup.id, inventoryItemId: item.id, supplierArticleId: art.id, invoiceId: null,
      invoiceNumber: r.invoiceNumber || null, unitPrice: r.unitPrice, packagePrice: r.packagePrice, baseUnit: r.baseUnit, currency: 'EUR',
      createdAt: r.invoiceDate + 'T12:00:00.000Z', importedAt: ts, source: SOURCE, importKey: r.importKey, importJobId: job.id, sourceFileId: r.fileId });
    done.add(r.importKey); out.prices++;
  }
  // Sicherheitsnetz: Bestände bleiben unverändert
  for (const i of data.inventoryItems) if (stockBefore.has(i.id) && stockBefore.get(i.id) !== i.currentStock) throw new Error('STOCK_CHANGED');
  data.auditEvents.push({ id: id('audit'), type: 'CATALOG_HISTORICAL_IMPORT', createdAt: ts, details: { jobId: job.id, by, ...out, errors: out.errors.length } });
  return out;
}

// COGS-Filter: historische Preise zählen nicht in den Wareneinsatz
const countsForCogs = p => !p || p.source !== SOURCE;

module.exports = { SOURCE, MAX_FILES, NON_GOODS, baseOf, basePrice, matchSupplier, matchItem, importKey, buildRows, resolveRow, apply, countsForCogs, norm };
