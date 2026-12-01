'use strict';
// doc-archive.js — Freigegebene Rechnungen zusätzlich nach Rechnungsdatum ablegen:
//   documents/archiv/2026/11/2026-11-02_MELKAA_500311819.pdf
// Nur KOPIEREN, nie verschieben oder löschen: die Originaldatei (doc_…_001.pdf) bleibt, alle Verweise bleiben gültig.
const fs = require('node:fs'), path = require('node:path');

const ARCHIVE_DIR = 'archiv';
const APPROVED = ['APPROVED', 'POSTED', 'PAID', 'COMPLETED', 'RECEIVED', 'ARCHIVED'];
const str = v => (v == null ? '' : String(v));

// «MELKAA GmbH (ehem. Meledi Kaarst GmbH)» → «MELKAA»
function supplierPart(name) {
  const s = str(name).replace(/\(.*?\)/g, ' ')
    .replace(/\b(gmbh|mbh|co|kg|ag|ug|ohg|se|e\.?\s?k\.?|haftungsbeschränkt|&)\b/gi, ' ')
    .replace(/[^0-9A-Za-zÄÖÜäöüß]+/g, '-').replace(/^-+|-+$/g, '');
  return s.slice(0, 40).replace(/-+$/, '') || 'Lieferant';
}
const numberPart = no => str(no).replace(/[^0-9A-Za-z-]+/g, '').slice(0, 30);

// Zielpfad (relativ zu docsDir) für eine Rechnung
function archivePath(inv, ext) {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(str(inv.invoiceDate)) ? str(inv.invoiceDate) : null;
  const dir = day ? path.posix.join(ARCHIVE_DIR, day.slice(0, 4), day.slice(5, 7)) : path.posix.join(ARCHIVE_DIR, 'ohne-datum');
  const base = [day, supplierPart(inv.supplierName), numberPart(inv.invoiceNumber)].filter(Boolean).join('_');
  return { dir, base, ext: str(ext).toLowerCase() || '.pdf' };
}

const sameBytes = (a, b) => { try { return fs.readFileSync(a).equals(fs.readFileSync(b)); } catch (e) { return false; } };

// Eine Rechnung ablegen. Gibt den relativen Pfad zurück oder null (keine Datei / schon abgelegt).
function archiveInvoice(d, inv, docsDir) {
  const doc = (d.documents || []).find(x => (inv.documentId && x.id === inv.documentId) || x.invoiceId === inv.id);
  if (!doc || doc.archiveFile) return null;
  const files = (doc.pageFiles || []).filter(f => f && fs.existsSync(path.join(docsDir, f)));
  if (!files.length) return null;
  const { dir, base, ext } = archivePath(inv, path.extname(files[0]));
  fs.mkdirSync(path.join(docsDir, dir), { recursive: true });
  const saved = [];
  files.forEach((f, i) => {
    const stem = files.length > 1 ? `${base}_S${i + 1}` : base, fExt = str(path.extname(f)).toLowerCase() || ext;
    let rel = path.posix.join(dir, stem + fExt), n = 2;
    // Name schon vergeben: gleiche Datei → wiederverwenden, sonst _2, _3 … (nie überschreiben)
    while (fs.existsSync(path.join(docsDir, rel)) && !sameBytes(path.join(docsDir, rel), path.join(docsDir, f))) rel = path.posix.join(dir, `${stem}_${n++}${fExt}`);
    if (!fs.existsSync(path.join(docsDir, rel))) fs.copyFileSync(path.join(docsDir, f), path.join(docsDir, rel));
    saved.push(rel);
  });
  doc.archiveFile = saved[0];
  if (saved.length > 1) doc.archiveFiles = saved;
  return saved[0];
}

// Alle freigegebenen Rechnungen, die noch nicht abgelegt sind (auch ältere). Innerhalb von updateData aufrufen.
function archiveApproved(d, docsDir) {
  let count = 0;
  for (const inv of d.invoices || []) {
    if (!APPROVED.includes(str(inv.status).toUpperCase())) continue;
    try { if (archiveInvoice(d, inv, docsDir)) count++; } catch (e) { /* Ablage ist Zusatz; Freigabe bleibt gültig */ }
  }
  return count;
}

// Sortierschlüssel für Listen: Rechnungs-/Belegdatum, sonst Eingangsdatum
const sortDay = r => str((r.summary && (r.summary.invoiceDate || r.summary.periodTo)) || (r.bank && r.bank.periodTo) || r.createdAt).slice(0, 10);

module.exports = { ARCHIVE_DIR, supplierPart, numberPart, archivePath, archiveInvoice, archiveApproved, sortDay };
