'use strict';
// item-edit.js — ✏️ Lager-Karte bearbeiten (DoD vom Inhaber, 7.12.2026).
// Eingaben in der Anzeige-Einheit: g-/kg-Artikel → kg, ml-/l-Artikel → l, Stück → Stück (unbekannte Einheit: wie gespeichert).
//   • Name, Emoji, Mindestbestand, Lieferant → Inhaber + Manager
//   • Bestand, Preis, Ausblenden → nur Inhaber
// Bestand wird nie still überschrieben: Änderung = COUNT-Bewegung (sichtbar unter «Letzte Bewegungen»).
// Preis = neuer Eintrag in purchasePriceHistory (source MANUAL), alte Preise bleiben; ein neuerer Rechnungspreis gewinnt.
// Ausblenden = active:false (nichts wird gelöscht). Basiseinheit (kg ↔ Stück) und alte Bewegungen sind hier NICHT änderbar.
const IH = require('./inventory-home.js');

const str = v => (v == null ? '' : String(v));
const fail = (code, status = 422) => { throw Object.assign(new Error(code), { code, status }); };
const isTestId = v => /^(TEST|UI_TEST)/i.test(str(v));
const round = (n, d) => { const f = Math.pow(10, d); return Math.round(n * f) / f; };
const numIn = v => { if (v == null || v === '') return NaN; const n = Number(typeof v === 'string' ? v.replace(',', '.').trim() : v); return Number.isFinite(n) ? n : NaN; };

const OWNER_ONLY = ['stock', 'price', 'active'];
const FIELDS = ['name', 'emoji', 'minimum', 'supplierId', ...OWNER_ONLY];

// Anzeige-Einheit eines Artikels: { unit: 'kg'|'l'|'piece'|<roh>, toStored: Anzeige → gespeicherte Einheit }
function displayUnit(item) {
  const raw = str(item && (item.baseUnit || item.unit)), u = IH.unitInfo(raw);
  if (!u) return { unit: raw || 'piece', mult: 1 };
  const disp = u.unit === 'g' ? 'kg' : u.unit === 'ml' ? 'l' : 'piece', dispFactor = u.unit === 'piece' ? 1 : 1000;
  return { unit: disp, mult: dispFactor / u.factor }; // gespeichert = Anzeige × mult
}
const toDisp = (stored, item) => round(Number(stored) / displayUnit(item).mult, 4);

// Werte für das Formular (in Anzeige-Einheit)
function formValues(item, lastPrice) {
  const du = displayUnit(item);
  return {
    unit: du.unit, name: str(item.name), emoji: str(item.emoji), supplierId: str(item.supplierId) || null,
    stock: toDisp(Math.max(0, Number(item.currentStock) || 0), item), minimum: toDisp(Number(item.minimumStock) || 0, item),
    price: lastPrice != null ? round(lastPrice * du.mult, 2) : null, // Preis pro gespeicherter Einheit → pro Anzeige-Einheit
  };
}

// p: nur die Felder, die sich ändern sollen. role: 'OWNER' | 'MANAGER' | …
function edit(d, p = {}, { at, by = 'OWNER', role = 'OWNER', newId }) {
  const item = (d.inventoryItems || []).find(i => i && i.id === str(p.itemId) && i.active !== false && !isTestId(i.id));
  if (!item) fail('NO_ITEM', 404);
  const has = k => Object.prototype.hasOwnProperty.call(p, k) && p[k] !== undefined;
  if (!FIELDS.some(has)) fail('NOTHING');
  if (role !== 'OWNER' && OWNER_ONLY.some(has)) fail('OWNER_ONLY', 403);
  const du = displayUnit(item), before = {}, after = {}, warnings = [];
  const set = (field, value) => { before[field] = item[field] === undefined ? null : item[field]; item[field] = value; after[field] = value; };

  // erst alles prüfen, dann schreiben (keine halben Änderungen)
  let name, emoji, minimum, supplierId, stock, price;
  if (has('name')) {
    name = str(p.name).replace(/\s+/g, ' ').trim();
    if (!name || name.length > 80) fail('BAD_NAME');
    if ((d.inventoryItems || []).some(i => i && i.id !== item.id && i.active !== false && str(i.name).trim().toLowerCase() === name.toLowerCase())) warnings.push('DUPLICATE_NAME');
  }
  if (has('emoji')) { emoji = str(p.emoji).trim(); if ([...emoji].length > 8) fail('BAD_EMOJI'); }
  if (has('minimum')) { minimum = numIn(p.minimum); if (!(minimum >= 0) || minimum > 1e6) fail('BAD_MINIMUM'); }
  if (has('supplierId')) {
    supplierId = str(p.supplierId).trim();
    if (supplierId && !(d.suppliers || []).some(s => s && str(s.id) === supplierId)) fail('NO_SUPPLIER');
  }
  if (has('stock')) { stock = numIn(p.stock); if (!(stock >= 0) || stock > 1e7) fail('BAD_STOCK'); }
  if (has('price')) { price = numIn(p.price); if (!(price > 0) || price > 1e5) fail('BAD_PRICE'); }
  if (has('active') && p.active !== false && p.active !== true) fail('BAD_ACTIVE');

  if (name !== undefined && name !== str(item.name)) set('name', name);
  if (emoji !== undefined && emoji !== str(item.emoji)) { if (emoji) set('emoji', emoji); else { before.emoji = item.emoji; delete item.emoji; after.emoji = null; } }
  if (minimum !== undefined) { const v = round(minimum * du.mult, 6); if (v !== (Number(item.minimumStock) || 0)) set('minimumStock', v); }
  if (supplierId !== undefined && supplierId !== str(item.supplierId)) { if (supplierId) set('supplierId', supplierId); else { before.supplierId = item.supplierId; delete item.supplierId; after.supplierId = null; } }
  if (stock !== undefined) {
    const old = Number(item.currentStock) || 0, v = round(stock * du.mult, 6);
    if (v !== old) {
      set('currentStock', v); item.stockCounted = true;
      (d.stockMovements ??= []).push({ id: newId('mov'), type: 'COUNT', inventoryItemId: item.id, quantity: round(v - old, 6), unit: item.baseUnit || item.unit,
        createdAt: at, notes: 'Karte: ' + old + ' → ' + v, via: 'ITEM_EDIT', by });
    }
  }
  if (price !== undefined) {
    const v = round(price / du.mult, 6); // pro Anzeige-Einheit → pro gespeicherter Einheit (AS_STORED)
    (d.purchasePriceHistory ??= []).push({ id: newId('price'), inventoryItemId: item.id, unitPrice: v, source: 'MANUAL', supplierId: item.supplierId || null, createdAt: at, by });
    after.price = v;
  }
  if (has('active') && p.active === false) set('active', false);

  const changed = Object.keys(after);
  if (changed.length) {
    item.updatedAt = at;
    (d.auditEvents ??= []).push({ id: newId('audit'), type: 'INVENTORY_ITEM_EDITED', entityId: item.id, createdAt: at, details: { by, role, before, after } });
  }
  return { changed, warnings };
}

module.exports = { edit, displayUnit, formValues, OWNER_ONLY };
