'use strict';
// review-suppliers.js — Lieferanten-Auswahl in «Rechnung prüfen» (Browser + Node-Tests).
// Liste = gespeicherte Lieferanten (ohne doppelte Namen) + Firmen, die nur als Name auf Rechnungen stehen
// (z. B. im Rechnungs-Archiv, aber nie als Lieferant angelegt). Namensvergleich wie catalog-import.js matchSupplier.
(function (root) {
  const str = v => (v == null ? '' : String(v));
  const norm = v => str(v).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, ' ').trim();
  const LEGAL = new Set(['gmbh', 'co', 'kg', 'ug', 'ag', 'ohg', 'e', 'k', 'mbh', 'und', 'handels', 'handel', 'grosshandel']);
  const GENERIC = new Set(['getranke', 'getraenke', 'backerei', 'baeckerei', 'metzgerei', 'fleischerei', 'konditorei', 'obst', 'gemuse', 'gemuese', 'lebensmittel', 'feinkost', 'gastro', 'gastronomie',
    'frischdienst', 'frischemarkt', 'food', 'foods', 'import', 'export', 'vertrieb', 'service', 'international', 'bio', 'cash', 'markt', 'supermarkt', 'brauerei', 'kaffee', 'fisch', 'fischhandel', 'verpackung', 'reinigung']);
  const coreName = v => norm(str(v).replace(/\(.*?\)/g, ' ')).split(' ').filter(w => w && !LEGAL.has(w)).join(' ');
  const ALIASES = { melkaa: 'meledi', melka: 'meledi', melidia: 'meledi' };
  const canon = v => { const c = coreName(v); return ALIASES[c] || ALIASES[c.split(' ')[0]] || c; };

  // gleicher Name? genau → enthält → gleiches erstes Wort (≥ 4 Buchstaben, keine Branchenwörter)
  function findByName(list, name) {
    const n = canon(name); if (!n) return null;
    const first = n.split(' ')[0];
    return list.find(x => canon(x.name) === n)
      || list.find(x => { const c = canon(x.name); return c && !GENERIC.has(c) && !GENERIC.has(n) && (n.includes(c) || c.includes(n)); })
      || list.find(x => { const a = canon(x.name).split(' ')[0]; return a && a.length >= 4 && !GENERIC.has(a) && first === a; })
      || null;
  }

  const byName = (a, b) => str(a.name).localeCompare(str(b.name), 'de', { sensitivity: 'base' });

  // keepIds: IDs, die sichtbar bleiben müssen (aktuelle Auswahl, Lieferant des Entwurfs), auch wenn doppelt
  function buildSupplierOptions(data, keepIds) {
    const keep = new Set((keepIds || []).filter(Boolean).map(str));
    const all = (Array.isArray(data && data.suppliers) ? data.suppliers : []).filter(s => s && s.id && str(s.name).trim());
    // aktive zuerst, damit bei doppelten Namen der aktive gewinnt
    const ordered = [...all.filter(s => s.active !== false), ...all.filter(s => s.active === false)];
    const seen = new Set(), suppliers = [];
    for (const s of ordered) {
      const key = canon(s.name);
      if (seen.has(key) && !keep.has(str(s.id))) continue;
      seen.add(key);
      suppliers.push({ id: str(s.id), name: str(s.name).trim(), inactive: s.active === false });
    }
    suppliers.sort((a, b) => (a.inactive - b.inactive) || byName(a, b));

    // Namen von Rechnungen ohne gültigen Lieferanten (häufigste Schreibweise gewinnt)
    const ids = new Set(all.map(s => str(s.id))), counts = new Map();
    for (const inv of Array.isArray(data && data.invoices) ? data.invoices : []) {
      const raw = str(inv && inv.supplierName).replace(/\s+/g, ' ').trim();
      if (!raw || raw.includes(' / ') || (inv.supplierId && ids.has(str(inv.supplierId)))) continue;
      if (String(inv.status || '').toUpperCase() === 'CANCELLED') continue;
      const key = canon(raw); if (!key) continue;
      const entry = counts.get(key) || { names: new Map() };
      entry.names.set(raw, (entry.names.get(raw) || 0) + 1);
      counts.set(key, entry);
    }
    const archive = [];
    for (const entry of counts.values()) {
      const name = [...entry.names.entries()].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0][0];
      if (findByName(all, name) || findByName(archive, name)) continue;
      archive.push({ name });
    }
    archive.sort(byName);
    return { suppliers, archive };
  }

  const api = { norm, coreName, canon, findByName, buildSupplierOptions, ARCHIVE_PREFIX: 'archive:' };
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.NaraReviewSuppliers = api;
})(typeof window !== 'undefined' ? window : null);
