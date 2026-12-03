'use strict';
// Eine gescannte PDF mit MEHREREN Belegen (Scanner-Stapel) in einzelne PDFs schneiden.
// Die Originaldatei bleibt unverändert; es entstehen neue Dateien je Beleg.
// pdf-lib aus node_modules; fehlt es (npm install lief beim Update nicht), dann die mitgelieferte Kopie vendor/pdf-lib.min.js (MIT, siehe vendor/pdf-lib.LICENSE.md)
let lib;
const load = name => { try { return require(name); } catch (e) { return null; } };
const pdfLib = () => { if (lib === undefined) lib = load('pdf-lib') || load('./vendor/pdf-lib.min.js'); return lib; };
const available = () => !!pdfLib();

// echte Seitenzahl (auch bei komprimierten PDFs); null, wenn pdf-lib fehlt oder die Datei kaputt ist
async function pageCount(buf) {
  if (!pdfLib()) return null;
  try { return (await pdfLib().PDFDocument.load(buf, { ignoreEncryption: true, updateMetadata: false })).getPageCount(); } catch (e) { return null; }
}

// Seiten (1-basiert, in der gewünschten Reihenfolge) als neue PDF
async function extractPages(buf, pages) {
  const { PDFDocument } = pdfLib();
  const src = await PDFDocument.load(buf, { ignoreEncryption: true }), out = await PDFDocument.create();
  (await out.copyPages(src, pages.map(p => p - 1))).forEach(p => out.addPage(p));
  return Buffer.from(await out.save());
}

// Gruppen der KI prüfen: jede Seite 1..n genau einmal. Fehlende Seiten → eigene Gruppe (nichts geht verloren).
// Liefert null, wenn es nichts zu teilen gibt oder die Antwort unbrauchbar ist.
function validGroups(docs, n) {
  if (!Array.isArray(docs) || !(n > 1)) return null;
  const seen = new Set(), groups = [];
  for (const d of docs) {
    const pages = (Array.isArray(d && d.pages) ? d.pages : []).map(Number).filter(p => Number.isInteger(p) && p >= 1 && p <= n && !seen.has(p));
    pages.forEach(p => seen.add(p));
    if (pages.length) groups.push(pages);
  }
  if (!groups.length) return null;
  for (let p = 1; p <= n; p++) if (!seen.has(p)) groups.push([p]);
  return groups.length > 1 ? groups : null;
}

module.exports = { available, pageCount, extractPages, validGroups };
