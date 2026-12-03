'use strict';
// stock-rules.js — Verbrauch nach Regeln: «Verkaufte Position oder gewählte Option enthält X» → Lagerartikel −Menge.
// Gedacht für Zutaten, die nur in wenigen Positionen stecken (z. B. Loco-Brötchen in «3 für 2»-Angeboten, Loco-Soßen).
// Läuft für ALLE Quellen (Kasse, Lieferando, Uber …), weil Plattform-Positionen nur Namen haben, keine Produkt-IDs.
// Idempotent: jede Bestellung wird genau einmal gebucht (order.stockRulesAt). Bestand wird NICHT auf 0 begrenzt (Fehlmengen sichtbar).
const str = v => (v == null ? '' : String(v));
// Namen vergleichbar machen: klein, ohne Umlaute, Bindestriche/Leerzeichen vereinheitlicht
const norm = s => str(s).toLowerCase().replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/ß/g, 'ss').replace(/[–—‑]/g, '-').replace(/\s+/g, ' ').trim();
const words = s => str(s).split('|').map(norm).filter(Boolean);
const hit = (list, name) => { const n = norm(name); return list.some(w => n.includes(w)); };

// Passt die Regel auf diesen Namen? (match = «a|b» mindestens eins; exclude = «c|d» keins davon)
function ruleMatches(rule, name) { const m = words(rule.match); if (!m.length || !hit(m, name)) return false; return !hit(words(rule.exclude), name); }

const optionNames = line => [].concat(line.options || [], line.selectedOptions || []).map(o => (typeof o === 'string' ? { name: o, quantity: 1 } : { name: str(o && (o.name || o.label)), quantity: Number(o && o.quantity) > 0 ? Number(o.quantity) : 1 })).filter(o => o.name);

// Menge je Regel für eine Bestellung (Summe über alle Positionen + Optionen)
// Nur für eine Marke? (brand = «loco|moco» → nur Bestellungen dieser Marken; leer = alle Marken, z. B. Loco-Brötchen in eigenen Burgern)
const brandOf = o => [o && o.brand, o && o.brandName, o && o.restaurantName].filter(Boolean).join(' ');
const brandOk = (rule, order) => { const b = words(rule.brand); return !b.length || hit(b, brandOf(order)); };

function consumptionOf(order, rules) {
  const out = new Map();
  rules = rules.filter(r => brandOk(r, order));
  const add = (rule, q) => { if (q > 0) out.set(rule.id, (out.get(rule.id) || 0) + q * (Number(rule.perUnit) || 0)); };
  for (const line of Array.isArray(order && order.cart) ? order.cart : []) {
    const qty = Number(line.quantity) > 0 ? Number(line.quantity) : 0; if (!qty) continue;
    for (const r of rules) {
      if (r.target !== 'option' && ruleMatches(r, line.name)) add(r, qty);
      if (r.target !== 'item') for (const o of optionNames(line)) if (ruleMatches(r, o.name)) add(r, qty * o.quantity);
    }
  }
  return out;
}

const when = o => str(o.completedAt || o.deliveredAt || o.updatedAt || o.createdAt);
const activeRules = d => (d.consumptionRules || []).filter(r => r && r.active !== false && r.inventoryItemId && Number(r.perUnit) > 0);
const DONE = ['COMPLETED', 'DELIVERED'], CANCELLED = ['CANCELLED', 'STORNIERT', 'REJECTED'];
const st = o => str(o && o.status).toUpperCase();
// Bestellungen, die noch gebucht werden müssen
function pendingOrders(d) {
  const cfg = (d.settings && d.settings.stockRules) || {}; if (!cfg.enabled || !cfg.startAt) return [];
  return (d.orders || []).filter(o => o && DONE.includes(st(o)) && !o.training && !o.isTest && !o.stockRulesAt && when(o) >= cfg.startAt);
}
// Schon gebuchte Bestellungen, die danach storniert wurden → Verbrauch zurückbuchen
const reversalOrders = d => (d.orders || []).filter(o => o && o.stockRulesAt && !o.stockRulesReversedAt && CANCELLED.includes(st(o)));

function reverse(d, { newId, at }) {
  const back = [];
  for (const o of reversalOrders(d)) {
    for (const m of (d.stockMovements || []).filter(x => x.via === 'STOCK_RULES' && x.type === 'SALE_CONSUMPTION' && x.orderId === o.id)) {
      const item = (d.inventoryItems || []).find(x => x.id === m.inventoryItemId), qty = -Number(m.quantity) || 0; if (!item || !(qty > 0)) continue;
      item.currentStock = Math.round(((Number(item.currentStock) || 0) + qty) * 1e6) / 1e6; item.updatedAt = at;
      const mov = { id: newId('mov'), type: 'SALE_REVERSAL', inventoryItemId: item.id, quantity: qty, unit: m.unit, referenceId: o.id, orderId: o.id, createdAt: at,
        notes: 'Storno ' + str(o.displayCode || o.id) + ' · zurück', via: 'STOCK_RULES', ruleId: m.ruleId, reversesId: m.id };
      (d.stockMovements ??= []).push(mov); back.push(mov);
    }
    o.stockRulesReversedAt = at;
  }
  if (back.length) (d.auditEvents ??= []).push({ id: newId('audit'), type: 'STOCK_RULES_REVERSED', createdAt: at, details: { movements: back.length } });
  return back;
}

// Arbeit vorhanden? (für den Minuten-Takt im Server)
const hasWork = d => (activeRules(d).length > 0 && pendingOrders(d).length > 0) || reversalOrders(d).length > 0;

function run(d, ctx) {
  const { newId, at } = ctx, booked = [];
  reverse(d, ctx);
  const rules = activeRules(d); if (!rules.length) return booked;
  for (const o of pendingOrders(d)) {
    const use = consumptionOf(o, rules);
    for (const [ruleId, qty] of use) {
      const rule = rules.find(r => r.id === ruleId), item = (d.inventoryItems || []).find(x => x.id === rule.inventoryItemId); if (!item || !(qty > 0)) continue;
      item.currentStock = Math.round(((Number(item.currentStock) || 0) - qty) * 1e6) / 1e6; item.updatedAt = at;
      const mov = { id: newId('mov'), type: 'SALE_CONSUMPTION', inventoryItemId: item.id, quantity: -qty, unit: item.baseUnit || item.unit, referenceId: o.id, orderId: o.id, createdAt: at, notes: 'Verbrauch ' + str(rule.label) + ' · ' + str(o.displayCode || o.id), via: 'STOCK_RULES', ruleId };
      (d.stockMovements ??= []).push(mov); booked.push(mov);
    }
    o.stockRulesAt = at; // auch ohne Treffer markieren → nicht erneut prüfen
  }
  if (booked.length) (d.auditEvents ??= []).push({ id: newId('audit'), type: 'STOCK_RULES_CONSUMED', createdAt: at, details: { movements: booked.length } });
  return booked;
}

// Welche Menü-Einträge/Optionen treffen die Regel? (Vorschau, damit der Inhaber prüfen kann)
function preview(d, rule) {
  const names = new Set();
  const take = n => { if (n && ruleMatches(rule, n)) names.add(str(n)); };
  if (rule.target !== 'option') for (const p of d.products || []) take(p.name);
  if (rule.target !== 'item') {
    for (const p of d.products || []) for (const g of (p.menuData && p.menuData.optionGroups) || []) for (const o of g.options || []) take(o.name);
    for (const o of d.optionCatalog || []) take(o.name);
    for (const g of d.optionGroups || []) for (const o of g.options || []) take(o.name);
  }
  return [...names].sort().slice(0, 40);
}

module.exports = { norm, ruleMatches, brandOk, consumptionOf, pendingOrders, reversalOrders, reverse, hasWork, run, preview, activeRules };
