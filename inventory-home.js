'use strict';
// inventory-home.js — «Start» im Lager (inventory-foundation.html): was fehlt, was bestellen, je Lieferant.
// Rein: nur Rechnen aus den Admin-Daten, kein I/O, ändert nichts. Läuft im Browser (window.InventoryHome) und in Node (Tests).
//   • Status je Artikel: OUT (≤ 0), LOW (< Mindestbestand), OK. Ohne Mindestbestand (0/leer) nie «fehlt».
//   • Gebinde: Lieferantenartikel des Artikels, zuletzt gekauft gewinnt (Rechnung → Preisverlauf → Artikel-Datum).
//     Inhalt pro Gebinde wie beim Buchen (inventoryQuantityPerPackage → normalizedQuantityPerPackage → packageQuantity),
//     in der Lagereinheit; passt die Einheit nicht zum Artikel → kein Gebinde, Anzeige in kg / l / Stk.
//   • Bestellvorschlag: bis 2 × Mindestbestand auffüllen, auf ganze Gebinde aufrunden, mindestens 1 Gebinde.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.InventoryHome = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const str = v => (v == null ? '' : String(v));
  const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const pos = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : null; };
  const EPS = 1e-9;

  // Einheit → Basiseinheit (wie catalog-import.js baseOf); null wenn unbekannt
  function unitInfo(unit) {
    const u = str(unit).trim().toLowerCase().replace('ü', 'u').replace(/\.$/, '');
    if (['g', 'gr', 'gramm'].includes(u)) return { unit: 'g', factor: 1 };
    if (['kg', 'kilo', 'kilogramm'].includes(u)) return { unit: 'g', factor: 1000 };
    if (u === 'ml') return { unit: 'ml', factor: 1 };
    if (u === 'cl') return { unit: 'ml', factor: 10 };
    if (['l', 'lt', 'ltr', 'liter'].includes(u)) return { unit: 'ml', factor: 1000 };
    if (['stk', 'st', 'stuck', 'stueck', 'piece', 'pcs', 'pc', 'x'].includes(u)) return { unit: 'piece', factor: 1 };
    return null;
  }
  const itemUnit = item => item && (item.baseUnit || item.unit);

  function itemStatus(item) {
    const stock = num(item && item.currentStock), min = num(item && item.minimumStock);
    if (!(min > 0)) return 'OK';
    if (stock <= 0) return 'OUT';
    if (stock < min) return 'LOW';
    return 'OK';
  }

  // Inhalt pro Gebinde in der Lagereinheit DES ARTIKELS; null wenn unbekannt oder Einheit passt nicht
  function perPackageInItemUnit(item, article) {
    const per = pos(article && (article.inventoryQuantityPerPackage || article.normalizedQuantityPerPackage || article.packageQuantity));
    if (!per) return null;
    const artRaw = article.inventoryBaseUnit || article.normalizedUnit;
    if (!artRaw) return per; // ohne Angabe gilt: schon in der Lagereinheit (wie beim Buchen)
    const a = unitInfo(artRaw), i = unitInfo(itemUnit(item));
    if (!a || !i) return str(artRaw).trim().toLowerCase() === str(itemUnit(item)).trim().toLowerCase() ? per : null;
    if (a.unit !== i.unit) return null;
    return per * a.factor / i.factor;
  }

  // Wann zuletzt bei diesem Lieferantenartikel gekauft (ISO-Text, leer wenn nie)
  function lastBought(data, article) {
    const id = str(article.id);
    let best = '';
    for (const inv of data.invoices || []) {
      const lines = inv.lineItems || inv.lines || [];
      if (lines.some(l => str(l.supplierArticleId) === id)) {
        const d = str(inv.invoiceDate || inv.deliveryDate || inv.createdAt);
        if (d > best) best = d;
      }
    }
    for (const p of data.purchasePriceHistory || []) {
      if (str(p.supplierArticleId) === id && str(p.createdAt) > best) best = str(p.createdAt);
    }
    return best;
  }

  // Gebinde eines Artikels → { article, perPackage, packageUnit, supplierId } oder null
  function packFor(data, item) {
    const cands = (data.supplierArticles || [])
      .filter(a => a && a.active !== false && str(a.inventoryItemId) === str(item.id))
      .map(a => ({ a, per: perPackageInItemUnit(item, a), bought: lastBought(data, a), touched: str(a.updatedAt || a.createdAt) }))
      .filter(c => c.per);
    if (!cands.length) return null;
    cands.sort((x, y) => y.bought.localeCompare(x.bought) || y.touched.localeCompare(x.touched));
    const c = cands[0];
    return { article: c.a, perPackage: c.per, packageUnit: str(c.a.packageUnit) || 'Stück', supplierId: str(c.a.supplierId) || null };
  }

  // Menge in Lagereinheit → { value, unit } für die Anzeige (g ≥ 1000 → kg, ml ≥ 1000 → l)
  function formatBase(qty, item) {
    const raw = itemUnit(item), u = unitInfo(raw), q = num(qty);
    if (!u) return { value: round(q, 2), unit: str(raw) };
    const base = q * u.factor;
    if (u.unit === 'piece') return { value: round(base, 1), unit: 'piece' };
    const big = u.unit === 'g' ? 'kg' : 'l';
    if (Math.abs(base) >= 1000) return { value: round(base / 1000, 2), unit: big };
    return { value: round(base, 1), unit: u.unit };
  }
  function round(n, d) { const f = Math.pow(10, d); return Math.round(n * f) / f; }

  // Gebinde-Anzahl auf ½ gerundet; tiny=true wenn > 0 aber unter ¼ Gebinde
  function packCount(qty, per) {
    const n = num(qty) / per, r = Math.round(n * 2) / 2;
    return { packs: r, tiny: n > 0 && r === 0 };
  }

  function orderSuggestion(item, pack) {
    const stock = Math.max(0, num(item.currentStock)), min = num(item.minimumStock);
    const need = Math.max(0, 2 * min - stock);
    if (pack) {
      const packs = Math.max(1, Math.ceil(need / pack.perPackage - EPS));
      return { packs, qty: packs * pack.perPackage };
    }
    const u = unitInfo(itemUnit(item));
    const qty = u && u.unit === 'piece' ? Math.max(1, Math.ceil(need - EPS)) : Math.max(need, EPS);
    return { packs: null, qty: round(qty, 3) };
  }

  const RANK = { OUT: 0, LOW: 1, OK: 2 };

  function buildHome(data) {
    data = data || {};
    const suppliers = new Map((data.suppliers || []).map(s => [str(s.id), s]));
    const active = (data.inventoryItems || []).filter(i => i && i.active !== false);
    const missing = active.map(item => ({ item, status: itemStatus(item) })).filter(x => x.status !== 'OK');
    const groups = new Map();
    for (const { item, status } of missing) {
      const pack = packFor(data, item);
      const sup = pack && pack.supplierId && suppliers.get(pack.supplierId);
      const key = sup ? str(sup.id) : '';
      const have = pack ? packCount(item.currentStock, pack.perPackage) : null;
      const order = orderSuggestion(item, pack);
      if (!groups.has(key)) groups.set(key, { supplierId: sup ? str(sup.id) : null, supplierName: sup ? str(sup.name) : null, customerNumber: sup ? str(sup.customerNumber) : '', lines: [] });
      groups.get(key).lines.push({
        itemId: str(item.id), name: str(item.name), status,
        have: { packs: have ? have.packs : null, tiny: have ? have.tiny : false, base: formatBase(Math.max(0, num(item.currentStock)), item) },
        order: { packs: order.packs, base: formatBase(order.qty, item) },
        packageUnit: pack ? pack.packageUnit : null,
        articleName: pack ? str(pack.article.name) : '',
        articleNumber: pack ? str(pack.article.articleNumber) : '',
      });
    }
    const list = [...groups.values()];
    list.forEach(g => g.lines.sort((a, b) => RANK[a.status] - RANK[b.status] || a.name.localeCompare(b.name, 'de')));
    list.sort((a, b) => (a.supplierId ? 0 : 1) - (b.supplierId ? 0 : 1) || str(a.supplierName).localeCompare(str(b.supplierName), 'de'));
    return {
      empty: active.length === 0,
      itemCount: active.length,
      lowCount: missing.length,
      outCount: missing.filter(x => x.status === 'OUT').length,
      groups: list,
    };
  }

  const deNum = n => String(n).replace('.', ',');
  const deBase = b => deNum(b.value) + ' ' + (b.unit === 'piece' ? 'Stk' : b.unit);

  // Text zum Kopieren für den Lieferanten (immer Deutsch)
  function orderText(group) {
    const head = ['Bestellung Flamo'];
    if (group.customerNumber) head.push('Kundennummer: ' + group.customerNumber);
    const lines = group.lines.map(l => {
      const name = l.articleName || l.name;
      const nr = l.articleNumber ? ' (Art.-Nr. ' + l.articleNumber + ')' : '';
      return l.order.packs != null ? '- ' + l.order.packs + ' × ' + l.packageUnit + ' ' + name + nr : '- ' + deBase(l.order.base) + ' ' + name + nr;
    });
    return head.concat('', lines, '', 'Danke!').join('\n');
  }

  return { unitInfo, itemStatus, perPackageInItemUnit, packFor, formatBase, packCount, orderSuggestion, buildHome, orderText };
});
