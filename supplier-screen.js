'use strict';
// supplier-screen.js — 🚚 Lieferanten-Seite (Tab in inventory-foundation.html, DoD vom Inhaber 8.12.2026).
// Eine Karte je Lieferant: gespeicherte Lieferanten (data.suppliers) UND Firmen, die nur als Name auf freigegebenen
// Rechnungen stehen. Rechnungen kommen gruppiert aus invoice-archive.js (gleiche Logos / gleiche Zusammenfassung,
// z. B. MELKAA = Meledi). Eine Rechnungsgruppe gehört zu einem gespeicherten Lieferanten, wenn dessen Name oder ein
// früherer Name (aliases) dieselbe Marke bzw. denselben Kern-Namen hat (review-suppliers.js canon).
// Bearbeiten (edit): ändert genau EINEN Lieferanten (nie die ganze Liste). Umbenennen merkt sich den alten Namen in
// aliases, damit alte Rechnungen dranbleiben. Ein «nur Name»-Lieferant wird beim ersten Speichern angelegt.
// Ausblenden (active:false) nur Inhaber; gelöscht wird nichts.
const IA = require('./invoice-archive.js');
const RS = require('./review-suppliers.js');
const SS = require('./stock-screen.js');

const str = v => (v == null ? '' : String(v));
const round2 = n => Math.round(n * 100) / 100;
const isTestId = v => /^(TEST|UI_TEST)/i.test(str(v));
const fail = (code, status = 422) => { throw Object.assign(new Error(code), { code, status }); };
const namesOf = s => [str(s.name), ...(Array.isArray(s.aliases) ? s.aliases.map(str) : [])].map(n => n.trim()).filter(Boolean);
const brandKey = n => { const b = IA.brandOf(n); return b ? b.key : null; };
// gehört die Rechnungsgruppe g zum Namen n? gleiche Marke, sonst gleicher Kern-Name
const sameGroup = (g, n) => { const bk = brandKey(n); if (bk || g.logo) return bk === g.key; const c = RS.canon(n); return !!c && c === RS.canon(g.name); };
const records = data => (data.suppliers || []).filter(s => s && s.id && str(s.name).trim() && !isTestId(s.id));

function build(data, { year = String(new Date().getFullYear()) } = {}) {
  data = data || {};
  const groups = IA.build(data).suppliers, recs = records(data);
  const owner = new Map(); // archive key → supplier record
  for (const g of groups) { const r = recs.find(s => namesOf(s).some(n => sameGroup(g, n))); if (r) owner.set(g.key, r); }
  // Artikel je Lieferant: dieselbe Zuordnung wie auf der Lager-Seite
  const items = new Map();
  for (const c of SS.build(data).cards) if (c.supplierId) { if (!items.has(c.supplierId)) items.set(c.supplierId, []); items.get(c.supplierId).push({ id: c.id, name: c.name, emoji: c.emoji, status: c.status }); }

  const card = (base, gs) => {
    const inv = gs.flatMap(g => g.invoices.map(i => ({ ...i, archiveKey: g.key }))).sort((a, b) => str(b.date).localeCompare(str(a.date)) || str(b.number).localeCompare(str(a.number)));
    const total = inv.reduce((s, i) => s + i.totalAmount, 0), totalYear = inv.filter(i => i.date.slice(0, 4) === year).reduce((s, i) => s + i.totalAmount, 0);
    const main = [...gs].sort((a, b) => b.count - a.count)[0];
    return { ...base, logo: (main && main.logo) || (IA.brandOf(base.name) || {}).logo || null, archiveKey: main ? main.key : null,
      count: inv.length, total: round2(total), totalYear: round2(totalYear), lastDate: (inv[0] && inv[0].date) || '',
      last: inv.slice(0, 5).map(i => ({ id: i.id, date: i.date, number: i.number, totalAmount: i.totalAmount, archiveKey: i.archiveKey })) };
  };
  const cards = [];
  for (const s of recs) {
    if (s.active === false) continue;
    cards.push(card({ id: str(s.id), saved: true, name: str(s.name).trim(), customerNumber: str(s.customerNumber), phone: str(s.phone), email: str(s.email),
      contact: str(s.contact), notes: str(s.notes), aliases: namesOf(s).slice(1), items: items.get(str(s.id)) || [] }, groups.filter(g => owner.get(g.key) === s)));
  }
  for (const g of groups) if (!owner.has(g.key)) cards.push(card({ id: 'name:' + g.key, saved: false, name: g.name, customerNumber: '', phone: '', email: '', contact: '', notes: '', aliases: [], items: [] }, [g]));
  cards.sort((a, b) => b.totalYear - a.totalYear || b.total - a.total || a.name.localeCompare(b.name, 'de'));
  return { year, cards, totals: { suppliers: cards.length, saved: cards.filter(c => c.saved).length, year: round2(cards.reduce((s, c) => s + c.totalYear, 0)) } };
}

const LIMITS = { name: 80, customerNumber: 40, phone: 40, email: 120, contact: 80, notes: 500 };
const TEXT = Object.keys(LIMITS);

// p: { supplierId } oder { fromName } (Karte «nur Name») + die Felder, die sich ändern sollen
function edit(d, p = {}, { at, by = 'OWNER', role = 'OWNER', newId }) {
  const has = k => Object.prototype.hasOwnProperty.call(p, k) && p[k] !== undefined && p[k] !== null;
  if (has('active') && role !== 'OWNER') fail('OWNER_ONLY', 403);
  if (has('active') && p.active !== false && p.active !== true) fail('BAD_ACTIVE');
  const val = {};
  for (const k of TEXT) if (has(k)) {
    const v = str(p[k]).replace(k === 'notes' ? /[ \t]+/g : /\s+/g, ' ').trim();
    if (v.length > LIMITS[k]) fail('BAD_' + k.toUpperCase());
    if (k === 'name' && !v) fail('BAD_NAME');
    if (k === 'phone' && v && !/^[0-9+()\/.\-\s]{3,40}$/.test(v)) fail('BAD_PHONE');
    if (k === 'email' && v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) fail('BAD_EMAIL');
    val[k] = v;
  }

  const all = d.suppliers ??= [];
  let s = null, created = false;
  if (has('supplierId')) {
    s = all.find(x => x && str(x.id) === str(p.supplierId) && !isTestId(x.id));
    if (!s || s.active === false) fail('NO_SUPPLIER', 404);
  } else if (has('fromName')) {
    const from = str(p.fromName).replace(/\s+/g, ' ').trim();
    if (!from || from.length > LIMITS.name) fail('BAD_NAME');
    // gibt es ihn schon (auch ausgeblendet)? dann den nehmen statt doppelt anlegen
    const g = { key: brandKey(from) || 'x', name: from, logo: brandKey(from) ? 'x' : null };
    s = records(d).find(x => namesOf(x).some(n => sameGroup(g, n)));
    if (s && s.active === false) fail('NO_SUPPLIER', 404);
    if (!s) { s = { id: newId('supplier'), name: from, active: true, createdAt: at, createdVia: 'SUPPLIER_SCREEN' }; all.push(s); created = true; }
  } else fail('NO_SUPPLIER', 404);
  if (!created && !TEXT.some(k => k in val) && !has('active')) fail('NOTHING');

  const before = {}, after = {}, warnings = [];
  for (const k of TEXT) if (k in val && val[k] !== str(s[k])) {
    before[k] = s[k] === undefined ? null : s[k];
    if (k === 'name') {
      const old = str(s.name).trim();
      if (old && RS.canon(old) !== RS.canon(val.name)) { const al = Array.isArray(s.aliases) ? s.aliases : []; if (!al.some(a => RS.canon(a) === RS.canon(old))) s.aliases = [...al, old]; after.aliases = s.aliases; }
      if (records(d).some(x => x !== s && x.active !== false && RS.canon(x.name) === RS.canon(val.name))) warnings.push('DUPLICATE_NAME');
    }
    if (val[k] || k === 'name') s[k] = val[k]; else delete s[k];
    after[k] = val[k];
  }
  if (has('active') && p.active === false && s.active !== false) { before.active = true; s.active = false; after.active = false; }

  const changed = Object.keys(after);
  if (changed.length || created) {
    s.updatedAt = at;
    (d.auditEvents ??= []).push({ id: newId('audit'), type: created ? 'SUPPLIER_CREATED' : 'SUPPLIER_EDITED', entityId: s.id, createdAt: at, details: { by, role, before, after } });
  }
  return { supplierId: s.id, created, changed, warnings };
}

module.exports = { build, edit, LIMITS };
