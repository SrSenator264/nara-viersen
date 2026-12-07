'use strict';
// item-cards.js — Artikel-Karten aus freigegebenen Einkaufsrechnungen (Vorschlag → Inhaber gibt frei).
// proposals(): NUR LESEN. Gleiche Positionen (Lieferant + Artikelnummer, sonst Name) → eine Karte mit
//   Emoji, Gebinde + Inhalt, erster/letzter Preis, wie oft gekauft, letztes Datum.
// approve(): legt Lagerartikel + Lieferantenartikel + Preisverlauf an (oder verknüpft mit einem bestehenden Artikel).
//   Ändert NIE Bestand, Bestandsbewegungen, Rechnungen oder Buchungen. Neue Artikel: currentStock 0, stockCounted:false
//   («noch nicht gezählt» bis zur ersten Inventur).
// Regeln vom Inhaber (6.12.2026): MELEDI = Meledi = MELKAA (gleiche Artikelnummern). Erciyes → «Diverses / Tageseinkauf».
//   Supermärkte (ALDI, Kaufland…) sind Einkäufe fürs Geschäft: kein automatisches Aussortieren nach Lieferant.
//   Automatisch raus nur: Pfand, Leergut, Rabatt, Retoure, negative Zeilen.
const CI = require('./catalog-import.js');

const SOURCE = 'ITEM_CARDS';
const str = v => (v == null ? '' : String(v));
const num = v => { const n = Number(v); return Number.isFinite(n) ? n : NaN; };
const round2 = n => Math.round(n * 100) / 100;
const round6 = n => Math.round(n * 1e6) / 1e6;
const norm = CI.norm;
const isTestId = v => /^(TEST|UI_TEST)/i.test(str(v));

// ───────── Lieferanten-Familie ─────────
const LEGAL = new Set(['gmbh', 'co', 'kg', 'ug', 'ag', 'ohg', 'e', 'k', 'mbh', 'und', 'bv', 'stiftung', 'gesellschaft', 'fur', 'der', 'die', 'das', 'ehem']);
const GENERIC = new Set(['gastro', 'markt', 'supermarkt', 'handels', 'handel', 'grosshandel', 'drogerie']);
// gleiche Firma unter anderem Namen → ein Schlüssel
const ALIAS = { melkaa: 'meledi' };
// Lieferanten, deren Positionen «Diverses / Tageseinkauf» sind (keine Lagerkarten)
const MISC_FAMILIES = new Set(['erciyes']);

function familyOf(name) {
  const words = norm(name).split(' ').filter(w => w && !LEGAL.has(w));
  const w = words.find(x => !GENERIC.has(x)) || words[0] || '';
  return ALIAS[w] || w;
}

// ───────── Zeilen, die keine Ware sind ─────────
const JUNK = /pfand|leergut|rabatt|skonto|retoure|gutschrift|mehrweg|k card|bonus|coupon/i;
const isJunk = l => JUNK.test(str(l.description) + ' ' + str(l.suggestedName) + ' ' + str(l.code)) || num(l.lineTotal) < 0 || num(l.quantity) < 0 || num(l.unitPrice) < 0;

// Artikelnummer: aus dem Feld, sonst vorne aus der Beschreibung («415545 Naturjoghurt 1kg»)
function codeOf(l) {
  const c = str(l.code).trim();
  if (c) return c.toUpperCase();
  const m = /^\s*(\d{5,})\s+\S/.exec(str(l.description));
  return m ? m[1] : '';
}
const cleanName = s => str(s).replace(/^\s*\d{5,}\s+/, '').replace(/\s+/g, ' ').trim();
// Kartenschlüssel einer Zeile: Familie + Artikelnummer, sonst Familie + Name
const keyOf = r => { const code = codeOf(r.l); return r.family + '|' + (code ? 'c:' + code : 'n:' + norm(cleanName(r.l.suggestedName || r.l.description))); };

// ───────── Emoji ─────────
const EMOJI = [
  [/tasche|tuete|tute|box|becher|\bcups?\b|deckel|folie|schutte|schuette|behalter|behaelter|serviette|strohhalm|besteck/, '📦'],
  [/handschuh/, '🧤'], [/spul|reinig|putz/, '🧽'], [/mull|muell/, '🗑️'],
  [/souffl|schoko|brownie/, '🍫'], [/tiramisu|kuchen|torte|waffel/, '🍰'], [/donut/, '🍩'], [/\beis\b|gelato|eisflip/, '🍨'],
  [/sosse|soße|sauce|dressing|mayo|ketchup|\bdip\b|aioli|bearnaise|senf/, '🥫'],
  [/cola|fanta|sprite|mezzo|\bup\b|fuze|tea\b|durstloscher|limo|saft|ayran/, '🥤'], [/wasser/, '💧'],
  [/milch|sahne|joghurt|pflanzencreme/, '🥛'], [/eier\b|\bei\b/, '🥚'],
  [/kase|cheddar|mozzarella|camembert|feta/, '🧀'],
  [/garnele|shrimp/, '🦐'], [/wing|nugget|hahnchen|haehnchen|chicken|pute|huhn|crispy/, '🍗'],
  [/doner|doener|kebab|schawarma|shawarma/, '🥙'], [/wurst|hot dog|hotdog/, '🌭'],
  [/hack|rind|kalb|lamm|fleisch|abschnitt|beef/, '🥩'], [/burger|patty/, '🍔'],
  [/pommes|fries|potato|kartoffel|wedges/, '🍟'], [/onion ring|zwiebel/, '🧅'], [/ol\b|oel\b|fett\b|frittier/, '🛢️'],
  [/brioche|brotchen|broetchen|brot|bun|toast|baguette/, '🍞'], [/tortilla|durum|dueruem|wrap/, '🌯'], [/falafel/, '🧆'],
  [/salat|eisberg/, '🥬'], [/gurke/, '🥒'], [/tomate/, '🍅'], [/champignon|pilz/, '🍄'], [/mais/, '🌽'], [/knoblauch/, '🧄'],
  [/chili|jalapeno/, '🌶️'], [/zitrone|lime|limette/, '🍋'], [/banane/, '🍌'], [/olive/, '🫒'],
  [/mehl|reis|zucker|backpulver|vanill/, '🌾'], [/gewurz|pfeffer|salz|pulver/, '🧂'], [/fruhlingsroll|spiraltort|filo/, '🥟'],
];
const emojiOf = (...names) => { const s = names.map(norm).join(' '); for (const [re, e] of EMOJI) if (re.test(s)) return e; return '📦'; };

// ───────── Gebinde: Inhalt in g / ml / Stück ─────────
const WEIGHT_PACK = /^(kg|kilo)$/i, PIECE_PACK = /^(st|stk|stck|stuck|stueck|stück|st\.|stck\.|stuks|piece|pcs)$/i;
function packOf(l) {
  const b = CI.baseOf(l.packageContentUnit), c = num(l.packageContent);
  if (b && c > 0) return { baseUnit: b.unit, size: round6(c * b.factor) };
  const pu = str(l.packageUnit).trim().replace(/\.$/, '');
  if (WEIGHT_PACK.test(pu)) return { baseUnit: 'g', size: 1000, loose: true };
  if (PIECE_PACK.test(pu) || PIECE_PACK.test(pu + '.')) return { baseUnit: 'piece', size: 1 };
  return null;
}
// häufigstes Gebinde der Gruppe (Zeilen ohne Inhalt nehmen es von den anderen)
function commonPack(lines) {
  const count = new Map();
  for (const l of lines) { const p = packOf(l); if (!p) continue; const k = p.baseUnit + ':' + p.size; const e = count.get(k) || { p, n: 0 }; e.n++; count.set(k, e); }
  return [...count.values()].sort((a, b) => b.n - a.n)[0]?.p || null;
}
const modeOf = arr => { const m = new Map(); for (const x of arr) if (x) m.set(x, (m.get(x) || 0) + 1); return [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || ''; };

// ───────── Rohzeilen aus freigegebenen Rechnungen ─────────
function sourceLines(data) {
  const out = [];
  for (const inv of data.invoices || []) {
    if (!['APPROVED', 'POSTED'].includes(str(inv.status).toUpperCase()) || isTestId(inv.id)) continue;
    (inv.lineItems || []).forEach((l, index) => {
      if (!l || isTestId(l.inventoryItemId)) return;
      out.push({ l, index, inv, family: familyOf(inv.supplierName), date: str(inv.invoiceDate).slice(0, 10) });
    });
  }
  return out;
}

const decisionsOf = data => new Map((data.itemCardDecisions || []).map(d => [d.key, d]));
const realSuppliers = data => (data.suppliers || []).filter(s => s && !isTestId(s.id));
const realItems = data => (data.inventoryItems || []).filter(i => i && !isTestId(i.id) && i.active !== false);

// vorhandener Artikel: über Lieferantenartikel (gleiche Familie + Nummer), sonst gleicher Name
function existingItem(data, family, code, names) {
  if (code) {
    const sups = new Set(realSuppliers(data).filter(s => familyOf(s.name) === family || (s.aliases || []).some(a => familyOf(a) === family)).map(s => str(s.id)));
    const art = (data.supplierArticles || []).find(a => !isTestId(a.id) && sups.has(str(a.supplierId)) && str(a.articleNumber).trim().toUpperCase() === code && a.inventoryItemId);
    const it = art && realItems(data).find(i => i.id === art.inventoryItemId);
    if (it) return { item: it, via: 'ARTICLE', article: art };
  }
  for (const n of names) { const it = realItems(data).find(i => norm(i.name) === norm(n)); if (it) return { item: it, via: 'NAME' }; }
  return null;
}

// ───────── Vorschläge (nur lesen) ─────────
function proposals(data) {
  const rows = sourceLines(data), groups = new Map();
  let skipped = 0;
  for (const r of rows) {
    if (isJunk(r.l)) { skipped++; continue; }
    const key = keyOf(r);
    if (!groups.has(key)) groups.set(key, { key, family: r.family, code: codeOf(r.l), rows: [] });
    groups.get(key).rows.push(r);
  }
  const dec = decisionsOf(data);
  const cards = [...groups.values()].map(g => {
    g.rows.sort((a, b) => a.date.localeCompare(b.date) || a.index - b.index);
    const first = g.rows[0], last = g.rows[g.rows.length - 1];
    const name = cleanName(last.l.suggestedName || last.l.description) || cleanName(last.l.description);
    const pack = commonPack(g.rows.map(x => x.l));
    const prices = g.rows.map(x => num(x.l.unitPrice)).filter(p => p > 0);
    const firstPrice = prices[0] ?? null, lastPrice = prices[prices.length - 1] ?? null;
    let changePct = firstPrice && lastPrice ? round2((lastPrice - firstPrice) / firstPrice * 100) : null;
    if (changePct != null && Math.abs(changePct) < 2) changePct = 0; // ±1 % (Rabatt auf einer Rechnung) ist keine Preisänderung
    const warn = [];
    if (prices.length && Math.max(...prices) / Math.min(...prices) > 3) warn.push('PRICE_UNIT'); // Stück vs. Karton
    if (!pack) warn.push('PACK_UNKNOWN');
    const invoices = new Set(g.rows.map(x => x.inv.id));
    const ex = existingItem(data, g.family, g.code, [name, ...g.rows.map(x => x.l.suggestedName)]);
    const d = dec.get(g.key);
    const group = MISC_FAMILIES.has(g.family) ? 'MISC' : invoices.size > 1 ? 'REGULAR' : 'ONCE';
    // Anzeigename: vorhandener Lieferant der Familie (MELEDI), sonst die neueste Schreibweise
    const known = realSuppliers(data).find(s => familyOf(s.name) === g.family);
    return {
      key: g.key, emoji: emojiOf(name, last.l.description), name, code: g.code || null,
      family: g.family, supplierName: known ? known.name : str(last.inv.supplierName).trim(), supplierNames: [...new Set(g.rows.map(x => str(x.inv.supplierName).trim()))],
      packageUnit: modeOf(g.rows.map(x => str(x.l.packageUnit).trim())) || null,
      baseUnit: pack ? pack.baseUnit : null, packSize: pack ? pack.size : null, loose: !!(pack && pack.loose),
      firstPrice, lastPrice, changePct,
      lastBasePrice: pack && lastPrice ? round6(lastPrice / pack.size) : null,
      timesBought: invoices.size, lines: g.rows.length, firstDate: first.date, lastDate: last.date,
      totalSpend: round2(g.rows.reduce((s, x) => s + (num(x.l.lineTotal) || 0), 0)),
      samples: [...new Set(g.rows.map(x => str(x.l.description).trim()))].slice(0, 3),
      group, warn,
      suggestion: ex ? { action: 'LINK', itemId: ex.item.id, itemName: ex.item.name, itemUnit: ex.item.baseUnit || ex.item.unit || null, via: ex.via } : { action: group === 'MISC' ? 'IGNORE' : 'NEW' },
      decision: d ? { action: d.action, itemId: d.itemId || null, at: d.at } : null,
    };
  });
  const order = { REGULAR: 0, ONCE: 1, MISC: 2 };
  cards.sort((a, b) => order[a.group] - order[b.group] || b.totalSpend - a.totalSpend);
  const count = gr => cards.filter(c => c.group === gr).length;
  return {
    stats: { invoices: new Set(rows.map(r => r.inv.id)).size, lines: rows.length, skippedLines: skipped, cards: cards.length, regular: count('REGULAR'), once: count('ONCE'), misc: count('MISC'), decided: cards.filter(c => c.decision).length },
    cards,
  };
}

// ───────── Freigeben ─────────
const ACTIONS = new Set(['NEW', 'LINK', 'IGNORE', 'PRIVATE']);
const BASE_UNITS = new Set(['g', 'ml', 'piece']);
// picks: [{ key, action, name?, emoji?, itemId?, packageUnit?, packSize?, baseUnit? }]
function approve(data, picks, { now = new Date(), newId, by = 'OWNER' } = {}) {
  for (const k of ['suppliers', 'inventoryItems', 'supplierArticles', 'purchasePriceHistory', 'auditEvents', 'itemCardDecisions']) data[k] ??= [];
  const id = p => newId ? newId(p) : p + '_' + now.getTime().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  const ts = now.toISOString();
  const { cards } = proposals(data), byKey = new Map(cards.map(c => [c.key, c]));
  const lines = sourceLines(data);
  const stockBefore = new Map(data.inventoryItems.map(i => [i.id, i.currentStock]));
  const movesBefore = (data.stockMovements || []).length;
  const out = { newItems: 0, linked: 0, ignored: 0, prices: 0, newSuppliers: 0, newArticles: 0, already: 0, errors: [] };
  const fail = (key, error) => out.errors.push({ key, error });

  for (const p of Array.isArray(picks) ? picks : []) {
    const key = str(p && p.key), card = byKey.get(key);
    if (!card) { fail(key, 'NO_CARD'); continue; }
    const action = str(p.action || card.suggestion.action).toUpperCase();
    if (!ACTIONS.has(action)) { fail(key, 'BAD_ACTION'); continue; }
    if (data.itemCardDecisions.some(d => d.key === key)) { out.already++; continue; }
    if (action === 'IGNORE' || action === 'PRIVATE') {
      data.itemCardDecisions.push({ key, action, at: ts, by }); out.ignored++; continue;
    }
    const baseUnit = p.baseUnit != null ? str(p.baseUnit) : card.baseUnit;
    const packSize = p.packSize != null ? num(p.packSize) : card.packSize;
    if (!BASE_UNITS.has(baseUnit) || !(packSize > 0)) { fail(key, 'PACK_UNKNOWN'); continue; }
    const name = str(p.name != null ? p.name : card.name).trim().slice(0, 120);
    const emoji = str(p.emoji != null ? p.emoji : card.emoji).trim().slice(0, 8) || '📦';
    const packageUnit = str(p.packageUnit != null ? p.packageUnit : card.packageUnit || '').trim().slice(0, 30);

    // Inhalt je Gebinde in der Einheit des Lagerartikels (alte kg-/l-Artikel: 2500 g → 2,5)
    let item = null, invUnit = baseUnit, invPerPack = packSize;
    if (action === 'LINK') {
      item = data.inventoryItems.find(i => i.id === str(p.itemId || card.suggestion.itemId) && !isTestId(i.id));
      if (!item) { fail(key, 'NO_ITEM'); continue; }
      const iu = CI.baseOf(item.baseUnit || item.unit);
      if (!iu || iu.unit !== baseUnit) { fail(key, 'UNIT_MISMATCH'); continue; }
      invUnit = str(item.baseUnit || item.unit); invPerPack = round6(packSize / iu.factor);
      if (!item.emoji) item.emoji = emoji;
      if (!item.packageUnit && packageUnit) Object.assign(item, { packageUnit, packageSize: invPerPack });
      item.updatedAt = ts;
      out.linked++;
    } else {
      if (!name) { fail(key, 'NO_NAME'); continue; }
      if (data.inventoryItems.some(i => i.cardKey === key)) { out.already++; continue; }
      item = { id: id('item'), name, emoji, unit: baseUnit, baseUnit, packageUnit, packageSize: packSize, currentStock: 0, minimumStock: 0, stockCounted: false, active: true, source: SOURCE, cardKey: key, createdAt: ts, updatedAt: ts };
      data.inventoryItems.push(item); out.newItems++;
    }

    // Lieferant: vorhandener der Familie, sonst neu; alle Schreibweisen als aliases (für den Wareneingang)
    let sup = realSuppliers(data).find(s => familyOf(s.name) === card.family || (s.aliases || []).some(a => familyOf(a) === card.family));
    if (!sup) { sup = { id: id('supplier'), name: card.supplierName, aliases: [], active: true, source: SOURCE, createdAt: ts, updatedAt: ts }; data.suppliers.push(sup); out.newSuppliers++; }
    sup.aliases = [...new Set([...(sup.aliases || []), ...card.supplierNames.filter(n => n && n !== sup.name)])];

    let art = data.supplierArticles.find(a => str(a.supplierId) === str(sup.id) && (card.code ? str(a.articleNumber).trim().toUpperCase() === card.code : a.cardKey === key));
    const last = lines.filter(r => !isJunk(r.l) && keyOf(r) === key).sort((a, b) => a.date.localeCompare(b.date));
    const lastLine = last[last.length - 1];
    if (!art) {
      art = { id: id('article'), supplierId: sup.id, inventoryItemId: item.id, name: lastLine ? str(lastLine.l.description).trim() : name, articleNumber: card.code || '', packageUnit, packageQuantity: invPerPack, normalizedUnit: invUnit,
        purchasePackageUnit: packageUnit, inventoryQuantityPerPackage: invPerPack, inventoryBaseUnit: invUnit, lastPurchasePrice: card.lastPrice, lastPurchaseDate: card.lastDate, active: true, source: SOURCE, cardKey: key, createdAt: ts, updatedAt: ts };
      data.supplierArticles.push(art); out.newArticles++;
    } else {
      if (!art.inventoryItemId) art.inventoryItemId = item.id;
      Object.assign(art, { cardKey: key, inventoryQuantityPerPackage: art.inventoryQuantityPerPackage || invPerPack, inventoryBaseUnit: art.inventoryBaseUnit || invUnit, updatedAt: ts });
      if (!art.lastPurchaseDate || str(art.lastPurchaseDate) <= card.lastDate) Object.assign(art, { lastPurchasePrice: card.lastPrice, lastPurchaseDate: card.lastDate });
    }

    // Preisverlauf: je Rechnungszeile ein Eintrag, Preis pro g/ml/Stück (baseUnit gesetzt → price-unit.js rechnet richtig)
    const done = new Set(data.purchasePriceHistory.map(x => x.importKey).filter(Boolean));
    for (const r of last) {
      const pk = 'card:' + r.inv.id + ':' + r.index, price = num(r.l.unitPrice);
      if (done.has(pk) || !(price > 0) || !r.date) continue;
      data.purchasePriceHistory.push({ id: id('price'), supplierId: sup.id, inventoryItemId: item.id, supplierArticleId: art.id, invoiceId: r.inv.id, invoiceNumber: r.inv.invoiceNumber || null,
        unitPrice: round6(price / packSize), packagePrice: price, baseUnit, currency: r.inv.currency || 'EUR', createdAt: r.date + 'T12:00:00.000Z', importedAt: ts, source: SOURCE, importKey: pk });
      done.add(pk); out.prices++;
    }
    data.itemCardDecisions.push({ key, action, itemId: item.id, articleId: art.id, at: ts, by });
  }

  // Sicherheitsnetz: Bestand und Bewegungen bleiben unverändert
  for (const i of data.inventoryItems) if (stockBefore.has(i.id) && stockBefore.get(i.id) !== i.currentStock) throw new Error('STOCK_CHANGED');
  if ((data.stockMovements || []).length !== movesBefore) throw new Error('MOVEMENTS_CHANGED');
  data.auditEvents.push({ id: id('audit'), type: 'ITEM_CARDS_APPROVED', createdAt: ts, details: { by, ...out, errors: out.errors.length } });
  return out;
}

// Kartenschlüssel einer einzelnen Rechnungszeile (für den Wareneingang)
const lineKey = (supplierName, l) => keyOf({ family: familyOf(supplierName), l });

module.exports = { SOURCE, MISC_FAMILIES, familyOf, isJunk, codeOf, emojiOf, packOf, lineKey, proposals, approve };
