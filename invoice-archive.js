'use strict';
// invoice-archive.js — «Rechnungs-Archiv»: freigegebene Rechnungen je Lieferant (mit Logo), darin nach Monat.
// Nur Lesen. Die PDFs liegen in documents/ (Kopie nach Datum in documents/archiv/JJJJ/MM/, siehe doc-archive.js).
const fs = require('node:fs'), path = require('node:path');

const APPROVED = ['APPROVED', 'POSTED', 'PAID', 'COMPLETED', 'RECEIVED', 'ARCHIVED'];
const str = v => (v == null ? '' : String(v));
const low = v => str(v).toLowerCase();

// Lieferanten, für die ein Logo in supplier-logos/ liegt (Reihenfolge: erste Übereinstimmung gewinnt)
const BRANDS = [
  { key: 'meledi', label: 'Meledi', re: /meledi|melkaa/, logo: 'supplier-logos/meledi.jpg' },
  { key: 'metro', label: 'METRO', re: /\bmetro\b/, logo: 'supplier-logos/metro.webp' },
  { key: 'karan', label: 'Karan Handels', re: /karan/, logo: 'supplier-logos/karan.webp' },
  { key: 'handelshof', label: 'Handelshof', re: /handelshof/, logo: 'supplier-logos/handelshof.webp' },
  { key: 'jacob', label: 'Jacob Brot', re: /jacob/, logo: 'supplier-logos/jacob-brot.jpg' },
  { key: 'loco', label: 'Loco Chicken', re: /loco ?chicken|\bloco\b/, logo: 'supplier-logos/loco-chicken.webp' },
  { key: 'just-smashed', label: 'Just Smashed', re: /just ?smashed/, logo: 'supplier-logos/just-smashed.png' },
  { key: 'lieferando', label: 'Lieferando', re: /lieferando|takeaway|just ?eat/, logo: 'supplier-logos/lieferando.webp' },
  { key: 'kaufland', label: 'Kaufland', re: /kaufland/, logo: 'supplier-logos/kaufland.webp' },
  { key: 'lidl', label: 'Lidl', re: /\blidl\b/, logo: 'supplier-logos/lidl.png' },
  { key: 'aldi', label: 'ALDI', re: /\baldi\b/, logo: 'supplier-logos/aldi.png' },
  { key: 'netto', label: 'Netto', re: /netto|marken-?discount/, logo: 'supplier-logos/netto.svg' },
  { key: 'obi', label: 'OBI', re: /\bobi\b/, logo: 'supplier-logos/obi.png' },
  { key: 'hornbach', label: 'Hornbach', re: /hornbach/, logo: 'supplier-logos/hornbach.png' },
  { key: 'bauhaus', label: 'Bauhaus', re: /bauhaus/, logo: 'supplier-logos/bauhaus.jpg' },
  { key: 'jet', label: 'JET', re: /\bjet\b/, logo: 'supplier-logos/jet.jpg' },
  { key: 'tedi', label: 'TEDi', re: /\btedi\b/, logo: 'supplier-logos/tedi.png' },
  { key: 'rausch', label: 'RAUSCH Packaging', re: /\brausch\b/, logo: 'supplier-logos/rausch.png' },
  { key: 'gastro-love', label: 'Gastro Love NRW', re: /gastro ?love/, logo: 'supplier-logos/gastro-love.jpg' },
  { key: 'deutsche-post', label: 'Deutsche Post', re: /deutsche post|\bdhl\b/, logo: 'supplier-logos/deutsche-post.jpg' },
  { key: 'action', label: 'Action', re: /\baction\b/, logo: 'supplier-logos/action.jpg' },
  { key: 'telekom', label: 'Telekom Deutschland', re: /telekom/, logo: 'supplier-logos/telekom.png' },
  { key: 'dm', label: 'dm', re: /^dm\b|dm-?drogerie/, logo: 'supplier-logos/dm.png' },
];
const brandOf = name => { const t = low(name); return BRANDS.find(b => b.re.test(t)) || null; };
// «MELKAA GmbH (ehem. …)» ohne Rechtsform/Klammer, für Lieferanten ohne Logo (Gruppierung + Anzeige)
const plainName = n => str(n).replace(/\(.*?\)/g, ' ').replace(/\b(gmbh|mbh|co|kg|ag|ug|ohg|se|e\.?\s?k\.?)\b/gi, ' ').replace(/[&]/g, ' ').replace(/\s+/g, ' ').trim();
const slug = s => low(s).replace(/[^a-z0-9äöüß]+/g, '') || 'unbekannt';

function build(data) {
  const docs = new Map((data.documents || []).map(d => [d.id, d]));
  const groups = new Map();
  for (const inv of data.invoices || []) {
    if (!APPROVED.includes(str(inv.status).toUpperCase())) continue;
    const brand = brandOf(inv.supplierName), name = brand ? brand.label : (plainName(inv.supplierName) || str(inv.supplierName) || '—');
    const key = brand ? brand.key : 'x-' + slug(name);
    let g = groups.get(key); if (!g) groups.set(key, g = { key, name, logo: brand ? brand.logo : null, invoices: [] });
    const doc = docs.get(inv.documentId) || (data.documents || []).find(d => d.invoiceId === inv.id);
    const day = /^\d{4}-\d{2}-\d{2}$/.test(str(inv.invoiceDate)) ? str(inv.invoiceDate) : '';
    g.invoices.push({ id: inv.id, date: day, number: str(inv.invoiceNumber), totalAmount: Number(inv.totalAmount) || 0, netAmount: inv.netAmount == null ? null : Number(inv.netAmount),
      kind: str(inv.documentKind) || 'INVOICE', expense: !!inv.category, category: inv.category || null, hasFile: !!(doc && (doc.archiveFile || (doc.pageFiles || []).length)), pages: doc ? Math.max(1, (doc.pageFiles || []).length) : 1, approvedAt: inv.approvedAt || null,
      lines: inv.category ? [] : (Array.isArray(inv.lineItems) ? inv.lineItems : []).filter(l => l && typeof l === 'object').map(l => { const u = require('./purchase-lines.js').unitOf(l), q = Number(String(l.quantity).replace(',', '.')); return { name: str(l.suggestedName) || str(l.description), quantity: Number.isFinite(q) && l.quantity !== '' ? q : null, unit: u.unit, content: u.content }; }) });
  }
  const suppliers = [...groups.values()].map(g => {
    g.invoices.sort((a, b) => str(b.date).localeCompare(str(a.date)) || str(b.number).localeCompare(str(a.number)));
    const years = {}; for (const i of g.invoices) { const y = i.date.slice(0, 4) || '—'; years[y] = (years[y] || 0) + i.totalAmount; }
    return { ...g, count: g.invoices.length, totalAmount: Math.round(g.invoices.reduce((s, i) => s + i.totalAmount, 0) * 100) / 100, years, lastDate: (g.invoices[0] && g.invoices[0].date) || '' };
  }).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const years = [...new Set(suppliers.flatMap(s => s.invoices.map(i => i.date.slice(0, 4) || '—')))].sort((a, b) => (a === '—') - (b === '—') || b.localeCompare(a)); // neueste Jahre zuerst, «ohne Datum» zuletzt
  return { suppliers, years };
}

// Datei einer Rechnung (nur innerhalb von docsDir). Bevorzugt die Kopie in archiv/, sonst die Originaldatei.
const TYPES = { '.pdf': 'application/pdf', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png' };
function fileFor(data, invoiceId, docsDir, page = 0) {
  const inv = (data.invoices || []).find(i => i.id === invoiceId); if (!inv) return null;
  const doc = (data.documents || []).find(d => (inv.documentId && d.id === inv.documentId) || d.invoiceId === inv.id); if (!doc) return null;
  const base = path.resolve(docsDir), n = Math.floor(Number(page)) || 0;
  // Mehrseitige Rechnung: ?page=2 → zweite Seite (Archiv-Kopie bevorzugt)
  const wanted = n > 0 ? [(doc.archiveFiles || [])[n - 1], (doc.pageFiles || [])[n - 1]] : [doc.archiveFile, ...(doc.pageFiles || [])];
  for (const rel of wanted.filter(Boolean)) {
    const abs = path.resolve(base, rel);
    if (!abs.startsWith(base + path.sep) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) continue;
    const type = TYPES[path.extname(abs).toLowerCase()]; if (type) return { abs, type, name: path.basename(abs) };
  }
  return null;
}

// Seite n (1-basiert) einer Beleg-Mappe für die Prüf-Seite (PDF/Bild ansehen) — nur innerhalb von documents/
function docFileFor(data, docId, docsDir, page = 1) {
  const doc = (data.documents || []).find(d => d.id === docId); if (!doc) return null;
  const rel = (doc.pageFiles || [])[Math.max(1, Math.floor(Number(page)) || 1) - 1]; if (!rel) return null;
  const base = path.resolve(docsDir), abs = path.resolve(base, rel);
  if (!abs.startsWith(base + path.sep) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) return null;
  const type = TYPES[path.extname(abs).toLowerCase()]; return type ? { abs, type, name: path.basename(abs) } : null;
}

module.exports = { docFileFor, BRANDS, brandOf, plainName, build, fileFor, APPROVED };
