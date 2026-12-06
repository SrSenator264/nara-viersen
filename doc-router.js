'use strict';
// doc-router.js — Ein Eingang für alle Belege (Web-Upload + Telegram): erkennen → an die richtige Stelle als Entwurf.
//   Einkaufsrechnung → Entwurf (DRAFT) + Beleg in «Rechnungen prüfen» (Lieferant/Artikel-Abgleich dort)
//   Betriebsausgabe (Miete, Energie, Telefon, Versicherung, Wartung …) → Entwurf (DRAFT) mit Kategorie
//   Plattform-Abrechnung → platform-ingest (Eingang mit ✅/✖)
//   Kontoauszug → Vorschau; Buchungen erst nach Freigabe (UNMATCHED)
// Nichts wird ohne Klick des Inhabers freigegeben, gebucht oder in den Bestand übernommen.
const crypto = require('node:crypto'), fs = require('node:fs'), path = require('node:path');
const EU = require('./euer-draft.js'), PSPLIT = require('./pdf-split.js'), ZIP = require('./zip-read.js');

const TYPES = ['PURCHASE_INVOICE', 'EXPENSE', 'PLATFORM_STATEMENT', 'BANK_STATEMENT'];
const EXPENSE_CATS = ['RENT', 'ENERGY', 'TELECOM', 'INSURANCE', 'VEHICLE', 'MARKETING', 'EQUIPMENT_SMALL', 'BANK_FEES', 'FEES', 'OTHER'];
const PLATFORMS = ['LIEFERANDO', 'UBER_EATS', 'WOLT', 'SIDES', 'LANCH', 'JUST_VIRTUAL'];
const MAX_FILES = 10, MAX_ZIP_FILES = 40, MAX_BYTES = 20 * 1024 * 1024, MIN_CONFIDENCE = 0.6, KEEP = 300;
const FILE_TYPES = { '.pdf': 'application/pdf', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.csv': 'text/csv' };
const str = v => (v == null ? '' : String(v));
const low = v => str(v).toLowerCase();
const sha256 = b => crypto.createHash('sha256').update(b).digest('hex');

const PLATFORM_RE = [
  ['LIEFERANDO', /lieferando|takeaway|just ?eat/], ['UBER_EATS', /uber/], ['WOLT', /\bwolt/], ['SIDES', /\bsides\b|\bloco\b/],
  ['LANCH', /\blanch\b/], ['JUST_VIRTUAL', /just ?virtual|just ?smashed/],
];
const platformOf = text => { const t = low(text); for (const [p, re] of PLATFORM_RE) if (re.test(t)) return p; return null; };
const EXPENSE_RE = [
  ['RENT', /miete|mietvertrag|vermiet|hausverwalt|nebenkosten/], ['ENERGY', /strom|energie|\bgas\b|erdgas|stadtwerke|\bewe\b|wasser(werk|versorg)|abschlag/],
  ['TELECOM', /telekom|vodafone|\bo2\b|1&1|internet|mobilfunk|dsl/], ['INSURANCE', /versicherung|berufsgenossenschaft|\bbgn\b|\bihk\b|rundfunk|\bgez\b/],
  ['FEES', /geb(u|ü)hrenbescheid|\bbescheid\b|finanzamt|ordnungsamt|gewerbeamt|\bgemeinde\b|\bstadt\b|kreisverwaltung|amtsgericht/], ['EQUIPMENT_SMALL', /wartung|reparatur|service ?rechnung|kundendienst|techniker|instandhalt/], ['VEHICLE', /tankstelle|\bkfz\b|werkstatt|\bjet\b|\bshell\b|\baral\b|\besso\b|circle ?k|totalenergies|\bavia\b|kraftstoff|diesel|super ?e10/],
];
const expenseOf = text => { const t = low(text); for (const [c, re] of EXPENSE_RE) if (re.test(t)) return c; return null; };
const BANK_NAME_RE = /kontoauszug|account ?statement|bank ?statement|\bqonto\b|\bwise\b|sparkasse|volksbank|commerzbank|deutsche ?bank|\bn26\b|umsatzliste|umsätze|umsaetze/;
const BANK_CSV_RE = /buchungstag|valuta|verwendungszweck|iban|settlement|saldo|counterparty|gegenkonto|empf[aä]nger/;

// Schnelle Regeln ohne KI. csvText = erste Zeilen einer CSV (falls CSV).
function classifyByRules({ filename, csvText, parsePlatformCsv }) {
  const name = low(filename);
  if (csvText != null) {
    const head = low(str(csvText).split(/\r?\n/).slice(0, 3).join('\n'));
    if (parsePlatformCsv) { try { const s = parsePlatformCsv(str(csvText)); if (Array.isArray(s) && s.length) return { type: 'PLATFORM_STATEMENT', platform: (s[0] && s[0].platform) || platformOf(name) || 'UBER_EATS', confidence: 0.95, by: 'RULES', reason: 'PLATFORM_CSV' }; } catch (e) { /* keine Plattform-CSV */ } }
    if (BANK_CSV_RE.test(head) || BANK_NAME_RE.test(name)) return { type: 'BANK_STATEMENT', confidence: 0.9, by: 'RULES', reason: 'BANK_CSV' };
    const p = platformOf(name); if (p) return { type: 'PLATFORM_STATEMENT', platform: p, confidence: 0.75, by: 'RULES', reason: 'FILENAME' };
    if (/datum|date/.test(head) && /betrag|amount/.test(head)) return { type: 'BANK_STATEMENT', confidence: 0.7, by: 'RULES', reason: 'CSV_COLUMNS' };
    return null;
  }
  // «Kontoauszug/Umsatzliste» im Namen ist eindeutig; nur ein Bankname (Qonto, Wise …) nicht — da darf die KI widersprechen
  if (/kontoauszug|account ?statement|bank ?statement|umsatzliste/.test(name)) return { type: 'BANK_STATEMENT', confidence: 0.9, by: 'RULES', reason: 'FILENAME' };
  if (BANK_NAME_RE.test(name)) return { type: 'BANK_STATEMENT', confidence: 0.7, by: 'RULES', reason: 'FILENAME' };
  const p = platformOf(name); if (p && /abrechnung|statement|auszahlung|payout|settlement|rechnung|invoice|report/.test(name)) return { type: 'PLATFORM_STATEMENT', platform: p, confidence: 0.8, by: 'RULES', reason: 'FILENAME' };
  const c = expenseOf(name); if (c) return { type: 'EXPENSE', category: c, confidence: 0.65, by: 'RULES', reason: 'FILENAME' };
  // «Rechnung_…», «Invoice…», «Lieferschein…»: schwacher Hinweis auf Wareneinkauf. Greift, wenn die KI ausfällt oder eine
  // Folgeseite ohne Kopf als «OTHER» einstuft — die Auslesung danach hängt Folgeseiten an die passende Rechnung.
  if (/rechnung|invoice|faktura|lieferschein/.test(name)) return { type: 'PURCHASE_INVOICE', confidence: MIN_CONFIDENCE, by: 'RULES', reason: 'FILENAME_INVOICE' };
  return null;
}

// KI-Ergebnis säubern
function normalizeAi(a) {
  if (!a || typeof a !== 'object') return null;
  const type = TYPES.includes(str(a.docType).toUpperCase()) ? str(a.docType).toUpperCase() : null;
  const conf = Math.max(0, Math.min(1, Number(a.confidence)));
  return { type, platform: PLATFORMS.includes(str(a.platform).toUpperCase()) ? str(a.platform).toUpperCase() : null,
    category: EXPENSE_CATS.includes(str(a.expenseCategory).toUpperCase()) ? str(a.expenseCategory).toUpperCase() : null,
    supplierName: str(a.supplierName).slice(0, 120) || null, confidence: Number.isFinite(conf) ? conf : 0, by: 'AI', reason: str(a.reason).slice(0, 160) || null,
    ...(Number(a.receiptCount) >= 2 ? { receiptCount: Math.min(20, Math.round(Number(a.receiptCount))) } : {}) };
}
// Mehrere Kassenbons auf einer Seite? (KI-Zählung, sonst Name wie «Kaufland / Erciyes Markt» oder «Multiple (…)»)
const multiReceipt = cls => !!cls && (Number(cls.receiptCount) >= 2 || /\s\/\s|\bmultiple\b|\bmehrere\b/i.test(str(cls.supplierName)));

// Regeln + KI zusammenführen; unter MIN_CONFIDENCE → UNKNOWN (Inhaber wählt)
function decide(rules, ai) {
  let c = null;
  // «Rechnung_…» im Dateinamen zählt nur, wenn die KI NICHT geantwortet hat (Ausfall). Sagt die KI «anderes Dokument»
  // (z. B. Brief der Krankenkasse, Bescheid), darf der Dateiname des Scanners das nicht überstimmen.
  if (ai && rules && rules.reason === 'FILENAME_INVOICE') rules = null;
  if (rules && rules.confidence >= 0.85) c = rules;
  else if (ai && ai.type && (!rules || ai.confidence >= rules.confidence)) c = ai;
  else c = rules || ai;
  if (!c || !c.type || c.confidence < MIN_CONFIDENCE) return { type: 'UNKNOWN', confidence: c ? c.confidence || 0 : 0, by: c ? c.by : 'NONE', reason: 'LOW_CONFIDENCE', hint: c && c.type ? c.type : null };
  const out = { type: c.type, confidence: Math.round(c.confidence * 100) / 100, by: c.by, reason: c.reason || null };
  if (c.type === 'PLATFORM_STATEMENT') out.platform = c.platform || (ai && ai.platform) || null;
  if (c.type === 'EXPENSE') out.category = c.category || (ai && ai.category) || expenseOf(ai && ai.supplierName) || 'OTHER';
  if (ai && ai.supplierName) out.supplierName = ai.supplierName;
  if (ai && ai.receiptCount) out.receiptCount = ai.receiptCount;
  return out;
}

// Rechnungsleser-Ergebnis → Ausgabe oder Ware? (wenn die KI unsicher war, entscheidet der Lieferantenname / die Positionen)
function refineInvoiceType(cls, ex) {
  if (!ex || cls.by === 'OWNER') return cls;
  const name = str(ex.supplierName), plat = platformOf(name);
  if (plat && cls.type !== 'PLATFORM_STATEMENT' && /provision|kommission|commission|gebühr|gebuehr|abrechnung/i.test((ex.lines || []).map(l => l.originalDescription).join(' ') + ' ' + name)) return { ...cls, type: 'PLATFORM_STATEMENT', platform: plat, reason: 'PLATFORM_INVOICE' };
  const exp = expenseOf(name + ' ' + (ex.lines || []).map(l => l.originalDescription).join(' '));
  // Lebensmittel-Großhändler bleiben Einkauf, auch wenn eine Position «Gas» o. ä. heißt; kurze Rechnungen von Versorgern = Ausgabe
  const goodsSupplier = EU.categorize(name, {}, {}).cat === 'GOODS' && !!name;
  if (cls.type === 'PURCHASE_INVOICE' && exp && !goodsSupplier && (ex.lines || []).length <= 5) return { ...cls, type: 'EXPENSE', category: exp, reason: 'SUPPLIER_IS_EXPENSE' };
  if (cls.type === 'EXPENSE' && !cls.category) return { ...cls, category: exp || 'OTHER' };
  return cls;
}

// CSV-Kontoauszug (Spalten über Kopfzeile erkannt; sonst Datum;Betrag;Text;Referenz;Saldo)
function parseBankCsv(text) {
  const rows = str(text).replace(/^﻿/, '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (rows.length < 2) return [];
  const sep = (rows[0].match(/;/g) || []).length >= (rows[0].match(/,/g) || []).length ? ';' : ',';
  const split = l => { const out = []; let cur = '', q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === sep && !q) { out.push(cur.trim()); cur = ''; } else cur += ch; } out.push(cur.trim()); return out; };
  const head = split(rows[0]).map(low);
  const col = re => head.findIndex(h => re.test(h));
  let iDate = col(/buchungstag|^datum|date|settlement|valuta/), iAmt = col(/betrag|amount/), iDesc = col(/verwendungszweck|beschreibung|description|label|counterparty|empf|auftraggeber|name/), iRef = col(/referenz|reference|zweck/), iBal = col(/saldo|balance/);
  if (iDate < 0 || iAmt < 0) { iDate = 0; iAmt = 1; iDesc = 2; iRef = 3; iBal = 4; }
  const num = v => { let s = str(v).replace(/[€\s]/g, ''); if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.'); const n = Number(s); return Number.isFinite(n) ? Math.round(n * 100) : NaN; };
  const day = v => { const s = str(v); let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return m[0]; m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2,4})/); if (m) return (m[3].length === 2 ? '20' + m[3] : m[3]) + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0'); return ''; };
  return rows.slice(1).map(split).map(c => ({ date: day(c[iDate]), amountCents: num(c[iAmt]), description: iDesc >= 0 ? str(c[iDesc]) : '', reference: iRef >= 0 && iRef !== iDesc ? str(c[iRef]) : '', balanceCents: iBal >= 0 && c[iBal] ? num(c[iBal]) : null }))
    .filter(x => /^\d{4}-\d{2}-\d{2}$/.test(x.date) && Number.isFinite(x.amountCents) && x.amountCents !== 0);
}

// Lieferant aus Stammdaten (Name ohne GmbH/KG …)
function matchSupplier(data, name) { return require('./catalog-import.js').matchSupplier(data, name); }
const toEuro = v => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 100) / 100);

// ---------- Belegart & Doppelte (Lieferschein ≠ Rechnung; Sammelrechnung enthält Lieferscheine) ----------
const DOC_KINDS = ['INVOICE', 'COLLECTIVE_INVOICE', 'DELIVERY_NOTE', 'ORDER_CONFIRMATION', 'CREDIT_NOTE', 'PAYMENT_SLIP'];
// nur ablegen: kein Entwurf, keine Ausgabe, keine Vorsteuer. PAYMENT_SLIP = Kartenzahlungsbeleg («Kundenbeleg», EC/Kreditkarte, ohne Artikel):
// der Kassenbon daneben ist der eigentliche Beleg — sonst zählt derselbe Einkauf doppelt (Handelshof 76,91 im November).
const REFERENCE_KINDS = ['DELIVERY_NOTE', 'ORDER_CONFIRMATION', 'PAYMENT_SLIP'];
// «Kartenbeleg» mit Artikeln ist ein Kassenbon: der Tankbon JET 96,91 (Nov.) trug den Kartenzahlungsteil mit und wurde als PAYMENT_SLIP abgelegt → fehlte
const PAY_LINE = /zahlung|betrag|summe|gesamt|girocard|visa|master|maestro|kundenbeleg|kartenzahl|\bec\b|terminal|genehmigung/i;
const hasArticles = ex => (ex.lines || []).some(l => l && str(l.originalDescription).trim() && !PAY_LINE.test(str(l.originalDescription)) && Number(l.lineTotal) > 0);
const docKindOf = ex => {
  const k = str(ex && ex.documentKind).toUpperCase().replace(/[\s-]+/g, '_'), kind = DOC_KINDS.includes(k) ? k : 'INVOICE';
  return kind === 'PAYMENT_SLIP' && (ex.receiptKind === 'FUEL' || hasArticles(ex)) ? 'INVOICE' : kind;
};
// Abholmarkt (Handelshof, Metro, Selgros …): der Lieferschein IST der Einkauf, an der Kasse bezahlt — es kommt keine Rechnung hinterher.
// Im November fehlten so 6 Handelshof-Einkäufe (976 €), weil sie nur als Nachweis abgelegt wurden. → Entwurf mit Warnung (USt prüfen, Rechnung anfordern).
// Enthält schon eine Sammelrechnung diese Lieferschein-Nummer, bleibt es beim Ablegen (sonst doppelt).
const CASH_CARRY = /handelshof|metro\b|selgros|transgourmet|cash\s*(&|and|\+)?\s*carry|\bc\s*\+\s*c\b/i;
const paidDeliveryNote = (kind, ex) => kind === 'DELIVERY_NOTE' && CASH_CARRY.test(str(ex && ex.supplierName)) && toEuro(ex.grossAmount) > 0;
const DN_WARNING = 'Nur Lieferschein (Abholmarkt) – USt prüfen, Rechnung anfordern';
const normNo = v => str(v).toUpperCase().replace(/[^0-9A-Z]/g, '');
// «RE-500311819» und «500311819» sind dieselbe Nummer: Buchstaben-Präfix vor mind. 4 Ziffern zählt nicht
const coreNo = v => { const m = /^[A-Z]{1,4}(\d{4,})$/.exec(v); return m ? m[1] : (/^\d{4,}$/.test(v) ? v : ''); };
const relatedOf = ex => [...new Set((Array.isArray(ex && ex.relatedDocumentNumbers) ? ex.relatedDocumentNumbers : []).map(normNo).filter(Boolean))];
const normSupplier = v => low(v).replace(/\b(gmbh|mbh|co|kg|ag|ug|ohg|se|e\.?\s?k\.?|haftungsbeschränkt)\b/g, ' ').replace(/[^a-z0-9äöüß]+/g, '');
// gleicher Lieferant? (ID, sonst Name; ohne Angaben → nicht ausschließen)
function sameSupplier(a, b) {
  if (a.supplierId && b.supplierId) return a.supplierId === b.supplierId;
  const x = normSupplier(a.supplierName), y = normSupplier(b.supplierName);
  return !x || !y || x === y || x.includes(y) || y.includes(x);
}
// Kartenbeleg, den der Leser nicht als solchen erkannt hat: gleicher Laden (beide Namen bekannt), gleicher Tag, gleicher Betrag,
// und einer der beiden hat KEINE Artikel → nur Hinweis «mögliche Doppelte» (Freigabe mit Bestätigung), nichts wird storniert
const centsOf = v => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 100));
function sameSlip(a, b) {
  if (!normSupplier(a.supplierName) || !normSupplier(b.supplierName) || !a.invoiceDate || a.invoiceDate !== b.invoiceDate) return false;
  const ca = centsOf(a.totalAmount); if (!ca || ca !== centsOf(b.totalAmount)) return false;
  const items = x => [...(x.lineItems || []), ...(x.expenseLines || [])].length;
  return !items(a) || !items(b);
}
// mögliche Doppelbuchung: gleiche Nummer, oder Sammelrechnung ↔ darin enthaltener Lieferschein (stornierte zählen nicht)
function findDuplicates(invoices, inv) {
  const no = normNo(inv.invoiceNumber), rel = inv.includedDeliveryNotes || [], out = [];
  for (const o of invoices || []) {
    if (o.id === inv.id || str(o.status).toUpperCase() === 'CANCELLED' || !sameSupplier(o, inv)) continue;
    const ono = normNo(o.invoiceNumber), orel = o.includedDeliveryNotes || [];
    const reason = no && (ono === no || (coreNo(no) && coreNo(no) === coreNo(ono))) ? 'SAME_NUMBER' : ono && rel.includes(ono) ? 'CONTAINS_DELIVERY_NOTE' : no && orel.includes(no) ? 'IN_COLLECTIVE_INVOICE' : sameSlip(o, inv) ? 'SAME_AMOUNT_DAY' : null;
    if (reason) out.push({ id: o.id, invoiceNumber: o.invoiceNumber || null, status: str(o.status).toUpperCase() || 'DRAFT', totalAmount: o.totalAmount ?? null, reason });
  }
  return out;
}
const linesOf = ex => (ex.lines || []).map(l => ({ code: str(l.supplierArticleCode), description: str(l.originalDescription), suggestedName: str(l.suggestedInventoryName), quantity: l.quantity ?? '', packageUnit: str(l.packageUnit), packageContent: l.packageContent ?? '', packageContentUnit: str(l.packageContentUnit), unitPrice: l.unitPrice ?? '', lineTotal: l.lineTotal ?? '', vatRate: l.vatRate ?? '', inventoryItemId: '' }));
// Datum → JJJJ-MM-TT. Der Leser liefert oft deutsche Schreibweise (02.11.2026, 02-11-2026, 2/11/26) — vorher wurde die verworfen,
// der Entwurf hatte dann kein Datum und die Freigabe scheiterte mit «invoiceDate fehlt».
function isoDay(v) {
  const s = str(v).trim(); let y, m, d, k;
  if ((k = s.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/))) [y, m, d] = [k[1], k[2], k[3]];
  else if ((k = s.match(/^(\d{1,2})[-./](\d{1,2})[-./](\d{2}|\d{4})(?!\d)/))) [d, m, y] = [k[1], k[2], k[3].length === 2 ? '20' + k[3] : k[3]];
  else return '';
  const dt = new Date(Date.UTC(+y, +m - 1, +d));
  if (dt.getUTCFullYear() !== +y || dt.getUTCMonth() !== +m - 1 || dt.getUTCDate() !== +d) return '';
  return dt.toISOString().slice(0, 10);
}
// Lesefehler beim Jahr (z. B. 2025 statt 2026, 2021 statt 2026): mehr als 1 Jahr vor dem Eingang oder >60 Tage in der Zukunft → kein Datum, Inhaber trägt es in «Rechnung prüfen» ein
function plausibleDay(iso, refIso) {
  if (!iso) return '';
  const ref = Date.parse(str(refIso).slice(0, 10) + 'T00:00:00Z'); if (!Number.isFinite(ref)) return iso;
  const diff = (Date.parse(iso + 'T00:00:00Z') - ref) / 864e5;
  if (diff < -365 || diff > 60) return '';
  // Jahr verlesen (Meledi 25.11.2025 statt 2026, eingegangen Ende Nov 2026): mit dem Jahr des Eingangs läge das Datum
  // nah am Eingang, so wie es steht aber fast ein Jahr davor → kein Datum, Inhaber prüft (Freigabe verlangt ein Datum)
  if (diff < -300 && yearFix(iso, refIso)) return '';
  return iso;
}
// Jahr verlesen, Tag+Monat stimmen: mit dem Jahr des Eingangs liegt das Datum ≤ 60 Tage vom Eingang → dieses Datum vorschlagen
// (vorher: leer → Beleg fehlte im Monat, bis der Inhaber das Datum eintrug). Der Entwurf trägt eine Warnung, der Inhaber bestätigt.
function yearFix(iso, refIso) {
  const ref = Date.parse(str(refIso).slice(0, 10) + 'T00:00:00Z'); if (!iso || !Number.isFinite(ref)) return '';
  const refY = new Date(ref).getUTCFullYear(), y = +iso.slice(0, 4);
  if (y === refY || Math.abs(y - refY) > 9) return '';
  for (const yy of [refY, refY - 1]) {
    const cand = yy + iso.slice(4), moved = Date.parse(cand + 'T00:00:00Z');
    if (cand !== iso && Number.isFinite(moved) && isoDay(cand) === cand && (moved - ref) / 864e5 <= 60 && (moved - ref) / 864e5 >= -60) return cand;
  }
  return '';
}

// ---------- Mehrseitige Rechnungen: Seite 1 von 2 + Seite 2 von 2 sind EINE Rechnung ----------
// Die zweite Datei wird nicht als Doppelte behandelt, sondern als weitere Seite an den bestehenden Entwurf gehängt.
// Dateien bleiben unverändert (pageFiles der Beleg-Mappe); nichts wird gelöscht.
const pageNo = v => { const n = Math.round(Number(v)); return Number.isFinite(n) && n > 0 ? n : null; };
const sameNo = (a, b) => !!a && !!b && (a === b || (!!coreNo(a) && coreNo(a) === coreNo(b)));
const docOf = (d, inv) => (d.documents || []).find(x => (inv.documentId && x.id === inv.documentId) || x.invoiceId === inv.id);
// Seiten in EINER Datei: Scanner legen oft alle Seiten einer Rechnung in ein PDF (sonst Fehlalarm «1 von 2 Seiten»)
function pdfPageCount(buf) {
  if (!buf || buf.length < 5 || buf.toString('latin1', 0, 5) !== '%PDF-') return 1;
  const s = buf.toString('latin1'), pages = (s.match(/\/Type\s*\/Page(?![s\w])/g) || []).length;
  const counts = (s.match(/\/Count\s+(\d+)/g) || []).map(x => Number(x.replace(/\D+/g, ''))).filter(n => n > 0 && n < 500);
  return Math.max(1, pages || (counts.length ? Math.max(...counts) : 1));
}
// wie viele Seiten liegen schon da (Seiten in den Dateien, nicht Anzahl Dateien), wie viele sollten es sein
function pageInfoFor(d, inv) {
  const doc = docOf(d, inv), count = pageNo(inv.pageCount);
  const files = doc ? (doc.pageMeta ? doc.pageMeta.reduce((s, m) => s + (pageNo(m.pages) || 1), 0) : (doc.pageFiles || []).length) || 1 : 1;
  return { files, count: count > 1 ? count : null, missing: !!(count > 1 && files < count), numbers: doc && doc.pageMeta ? doc.pageMeta.map(m => m.n).filter(Boolean) : [] };
}
// bestehender, noch nicht freigegebener Entwurf derselben Rechnung (gleicher Lieferant + Nummer), zu dem diese Seite passt
function findPageMate(d, ex, selfId) {
  const no = normNo(ex && ex.invoiceNumber); if (!no) return null;
  const sup = matchSupplier(d, ex.supplierName), me = { supplierId: sup ? sup.id : null, supplierName: str(ex.supplierName) }, myPage = pageNo(ex.pageNumber);
  for (const rec of d.documentInbox || []) {
    if (rec.id === selfId || rec.status !== 'ROUTED' || !rec.target || rec.target.kind !== 'INVOICE') continue;
    const inv = (d.invoices || []).find(q => q.id === rec.target.id);
    if (!inv || str(inv.status).toUpperCase() !== 'DRAFT' || !sameNo(no, normNo(inv.invoiceNumber)) || !sameSupplier(inv, me)) continue;
    const info = pageInfoFor(d, inv);
    if (!(pageNo(ex.pageCount) > 1 || (myPage && myPage > 1) || info.count)) continue; // nichts deutet auf «mehrere Seiten» hin → echte Doppelte, nicht mergen
    if (myPage && info.numbers.includes(myPage)) continue; // dieselbe Seite nochmal = doppelt
    const doc = docOf(d, inv); if (!doc) continue;
    return { rec, inv, doc };
  }
  return null;
}
// Seite in den Entwurf einarbeiten: Positionen anhängen, fehlende Beträge/Datum ergänzen, Seitenreihenfolge nach «Seite X»
function mergePage(d, mate, ex, rec, pageFile, at) {
  const { inv, doc } = mate, lines = linesOf(ex);
  if (lines.length) { const key = inv.category ? 'expenseLines' : 'lineItems'; inv[key] = [...(inv[key] || []), ...lines]; }
  if (!(Number(inv.totalAmount) > 0) && toEuro(ex.grossAmount)) { inv.totalAmount = toEuro(ex.grossAmount); if (toEuro(ex.netAmount) != null) inv.netAmount = toEuro(ex.netAmount); if (toEuro(ex.vatAmount) != null) inv.vatAmount = toEuro(ex.vatAmount); }
  if (!inv.invoiceDate && isoDay(ex.invoiceDate)) inv.invoiceDate = isoDay(ex.invoiceDate);
  if (!inv.deliveryDate && isoDay(ex.deliveryDate)) inv.deliveryDate = isoDay(ex.deliveryDate);
  if (pageNo(ex.pageCount) > (pageNo(inv.pageCount) || 0)) inv.pageCount = pageNo(ex.pageCount);
  const meta = doc.pageMeta || (doc.pageFiles || []).map((f, i) => ({ file: f, n: i === 0 ? pageNo(mate.rec.summary && mate.rec.summary.pageNumber) : null, name: (doc.originalFilenames || [])[i] || '' }));
  meta.push({ file: pageFile, n: pageNo(ex.pageNumber), name: rec.filename, pages: rec.pdfPages > 1 ? rec.pdfPages : undefined });
  meta.sort((a, b) => (a.n || 99) - (b.n || 99));
  doc.pageMeta = meta; doc.pageFiles = meta.map(m => m.file); doc.originalFilenames = meta.map(m => m.name);
  inv.updatedAt = at;
  const info = pageInfoFor(d, inv);
  mate.rec.summary = { ...(mate.rec.summary || {}), totalAmount: inv.totalAmount || null, pages: { files: info.files, count: info.count }, mergedFiles: [...((mate.rec.summary && mate.rec.summary.mergedFiles) || []), rec.filename] };
  return info;
}

// ---------- Beträge prüfen/korrigieren (Fehler aus dem November-Abgleich) ----------
const round2 = v => Math.round(v * 100) / 100;
const lineSum = lines => { let s = 0; for (const l of lines || []) { const t = Number(l && l.lineTotal); if (!l || l.lineTotal == null || l.lineTotal === '' || !Number.isFinite(t)) return null; s += t; } return (lines || []).length ? round2(s) : null; };
// Netto-Positionen × MwSt-Satz, je Satz summiert und gerundet (so rechnen Handelshof/Meledi)
function vatFromLines(lines) {
  if (!Array.isArray(lines) || !lines.length) return null;
  const by = {};
  for (const l of lines) {
    const t = Number(l && l.lineTotal), r = Number(l && l.vatRate);
    if (!l || l.lineTotal == null || l.lineTotal === '' || l.vatRate == null || l.vatRate === '' || !Number.isFinite(t) || !Number.isFinite(r) || r < 0 || r > 25) return null;
    by[r] = (by[r] || 0) + t;
  }
  let net = 0, vat = 0; for (const [r, t] of Object.entries(by)) { net += t; vat += round2(t * Number(r) / 100); }
  return { net: round2(net), vat: round2(vat) };
}
// Steuer-Aufstellung [{rate, net, vat}] → {net, vat}; gedruckte Steuer je Satz zählt, sonst Netto × Satz. Unbrauchbar → null
function vatFromBreakdown(rows) {
  if (!Array.isArray(rows) || !rows.length) return null;
  let net = 0, vat = 0;
  for (const r of rows) {
    const rate = Number(r && r.rate), n = Number(r && r.net);
    if (!r || r.rate == null || r.net == null || !Number.isFinite(rate) || !Number.isFinite(n) || rate < 0 || rate > 25) return null;
    const v = r.vat != null && Number.isFinite(Number(r.vat)) && Math.abs(Number(r.vat) - n * rate / 100) <= 0.05 ? Number(r.vat) : round2(n * rate / 100);
    net += n; vat += v;
  }
  return { net: round2(net), vat: round2(vat) };
}
// → { netAmount, vatAmount, grossAmount, fixes[], warning, foreignVatAmount?, supplierCountry? }
//   TOTAL_NOT_TENDERED  Bon: «Gegeben/Bar» als Summe gelesen (Erciyes 185,00 statt 184,34) → Summe der Positionen
//   TOTAL_FROM_VAT_BLOCK Bon: Netto+MwSt passen zu den Positionen, nur die Summe nicht → Netto+MwSt
//   VAT_FROM_LINES      Rechnung: MwSt aus Netto-Positionen × Satz, wenn Netto+MwSt dann genau Brutto ergibt (Handelshof-Lieferscheine)
//   FOREIGN_VAT         Beleg aus dem Ausland (NL-BTW): keine deutsche Vorsteuer, ausländische MwSt getrennt gemerkt
function checkAmounts(ex) {
  const out = { netAmount: toEuro(ex.netAmount), vatAmount: toEuro(ex.vatAmount), grossAmount: toEuro(ex.grossAmount), fixes: [], warning: null };
  const lines = ex.lines || [], sum = lineSum(lines), isBon = !!ex.receiptKind;
  if (isBon && out.grossAmount != null) {
    const tendered = toEuro(ex.tenderedAmount);
    if (tendered != null && Math.abs(tendered - out.grossAmount) < 0.005 && sum != null && sum > 0 && sum < out.grossAmount - 0.005 && out.grossAmount - sum < 50) { out.grossAmount = sum; out.fixes.push('TOTAL_NOT_TENDERED'); }
    else if (out.netAmount != null && out.vatAmount != null && sum != null && Math.abs(out.netAmount + out.vatAmount - out.grossAmount) > 0.05 && Math.abs(out.netAmount + out.vatAmount - sum) <= 0.05) { out.grossAmount = round2(out.netAmount + out.vatAmount); out.fixes.push('TOTAL_FROM_VAT_BLOCK'); }
  }
  // Steuer-Aufstellung im Summenblock (Netto je Satz): Σ Netto × (1 + Satz) = Brutto → Steuer daraus (Handelshof-Lieferschein 30.11.: gelesen 1,77 statt 6,50)
  const bd = vatFromBreakdown(ex.vatBreakdown);
  if (!isBon && out.grossAmount > 0 && bd && Math.abs(bd.net + bd.vat - out.grossAmount) <= 0.05) {
    if (out.vatAmount == null || Math.abs(bd.vat - out.vatAmount) > 0.05) { out.vatAmount = bd.vat; out.netAmount = round2(out.grossAmount - bd.vat); out.fixes.push('VAT_FROM_BREAKDOWN'); }
    else if (out.netAmount == null) out.netAmount = round2(out.grossAmount - out.vatAmount);
  } else if (!isBon && out.grossAmount > 0) {
    const c = vatFromLines(lines), tol = Math.min(0.5, Math.max(0.05, lines.length * 0.005));
    if (c && Math.abs(c.net + c.vat - out.grossAmount) <= tol) {
      if (out.vatAmount == null || Math.abs(c.vat - out.vatAmount) > 0.05) { out.vatAmount = c.vat; out.netAmount = round2(out.grossAmount - c.vat); out.fixes.push('VAT_FROM_LINES'); }
      else if (out.netAmount == null) out.netAmount = round2(out.grossAmount - out.vatAmount);
    } else if (c && out.netAmount != null && out.vatAmount != null && Math.abs(c.net - out.netAmount) <= tol && Math.abs(c.vat - out.vatAmount) > Math.max(0.1, tol)) {
      out.warning = `MwSt prüfen: Positionen ergeben ${c.vat.toFixed(2)} €, gelesen ${out.vatAmount.toFixed(2)} €`; // Positionen sind netto, Steuer passt nicht → Inhaber prüft
    }
  }
  // mehr als 19 % vom Brutto geht nicht (19/119 ≈ 16 %): Lesefehler (Handelshof LS 0760234: 87,26 € auf 274,26 €) → Inhaber prüft
  if (out.grossAmount > 0 && out.vatAmount != null && out.vatAmount > out.grossAmount * 19 / 119 + 0.05 && !out.warning) out.warning = `MwSt prüfen: ${out.vatAmount.toFixed(2)} € ist mehr als 19 % vom Brutto ${out.grossAmount.toFixed(2)} €`;
  const country = str(ex.supplierCountry).trim().toUpperCase();
  if (/^[A-Z]{2}$/.test(country) && country !== 'DE') {
    out.supplierCountry = country; out.foreignVatAmount = out.vatAmount || 0;
    if (out.vatAmount) out.fixes.push('FOREIGN_VAT');
    out.vatAmount = 0; out.netAmount = out.grossAmount;
  }
  return out;
}

// Entwurf aus Rechnungsleser-Ergebnis (DRAFT; Einkauf mit Positionen für «Rechnung prüfen», Ausgabe mit Kategorie)
function draftInvoice(ex, cls, { id, documentId, data, now }) {
  const sup = matchSupplier(data, ex.supplierName), am = checkAmounts(ex), kind = docKindOf(ex);
  // Gutschrift: der Leser liefert die Beträge manchmal negativ — gespeichert wird positiv, die Art sagt «Gutschrift» (zählt als Einnahme)
  const abs = v => (kind === 'CREDIT_NOTE' && v != null ? Math.abs(v) : v);
  const inv = { id, documentId, supplierId: sup ? sup.id : null, supplierName: str(ex.supplierName) || (sup && sup.name) || null, invoiceNumber: str(ex.invoiceNumber) || '', invoiceDate: plausibleDay(isoDay(ex.invoiceDate), now) || plausibleDay(isoDay(ex.deliveryDate), now),
    deliveryDate: plausibleDay(isoDay(ex.deliveryDate), now) || null, totalAmount: abs(am.grossAmount) || 0, netAmount: abs(am.netAmount), vatAmount: abs(am.vatAmount),
    currency: str(ex.currency) || 'EUR', status: 'DRAFT', source: 'DOC_ROUTER', documentKind: kind, createdAt: now, updatedAt: now, lineItems: [] };
  if (am.fixes.length) inv.amountFixes = { codes: am.fixes, read: { net: toEuro(ex.netAmount), vat: toEuro(ex.vatAmount), gross: toEuro(ex.grossAmount) } }; // gelesene Werte bleiben zum Nachprüfen
  if (am.supplierCountry) { inv.supplierCountry = am.supplierCountry; inv.foreignVatAmount = abs(am.foreignVatAmount); }
  if (am.warning) inv.amountWarning = am.warning;
  const fixedDay = !inv.invoiceDate ? yearFix(isoDay(ex.invoiceDate), now) || yearFix(isoDay(ex.deliveryDate), now) : '';
  if (fixedDay) { inv.invoiceDate = fixedDay; inv.dateFix = { read: isoDay(ex.invoiceDate) || isoDay(ex.deliveryDate), used: fixedDay }; inv.amountWarning = (inv.amountWarning ? inv.amountWarning + ' · ' : '') + `Datum prüfen: Jahr gelesen ${inv.dateFix.read}, angenommen ${fixedDay}`; }
  if (kind === 'DELIVERY_NOTE') inv.amountWarning = inv.amountWarning ? inv.amountWarning + ' · ' + DN_WARNING : DN_WARNING;
  const rel = relatedOf(ex); if (rel.length) inv.includedDeliveryNotes = rel;
  const lines = linesOf(ex);
  if (cls.type === 'EXPENSE') { inv.category = cls.category || 'OTHER'; inv.expenseLines = lines; } else inv.lineItems = lines;
  return inv;
}

// gleiche Prüfungen wie /api/accounting/invoices/approve (DRAFT → APPROVED, ohne Lagerbewegung)
function approveInvoiceDraft(d, invoiceId, by, now, newId) {
  const inv = (d.invoices || []).find(x => x.id === invoiceId);
  if (!inv) return { status: 404, body: { error: 'NOT_FOUND' } };
  const st = str(inv.status || 'DRAFT').toUpperCase();
  if (st === 'APPROVED' || st === 'POSTED' || inv.postedAt) return { status: 409, body: { error: 'ALREADY_APPROVED', status: st } };
  if (st !== 'DRAFT') return { status: 422, body: { error: 'BAD_STATUS', status: st } };
  const gross = Number(inv.totalAmount), net = inv.netAmount == null || inv.netAmount === '' ? null : Number(inv.netAmount), vat = inv.vatAmount == null || inv.vatAmount === '' ? null : Number(inv.vatAmount);
  const missing = [!inv.supplierId && !inv.supplierName && 'supplier', !/^\d{4}-\d{2}-\d{2}$/.test(str(inv.invoiceDate)) && 'invoiceDate', !(Number.isFinite(gross) && gross > 0) && 'totalAmount'].filter(Boolean);
  if (missing.length) return { status: 422, body: { error: 'MISSING_FIELDS', fields: missing } };
  // bis 5 Cent: Rundung des Lieferanten je Position (z. B. Meledi 712,59 + 72,21 ≠ 784,84 auf dem Beleg)
  if (net != null && vat != null && Math.abs(Math.round((net + vat) * 100) - Math.round(gross * 100)) > 5) return { status: 422, body: { error: 'NET_VAT_MISMATCH', netAmount: net, vatAmount: vat, totalAmount: gross } };
  Object.assign(inv, { status: 'APPROVED', approvedAt: now, approvedBy: by, updatedAt: now });
  (d.auditEvents ??= []).push({ id: newId('audit'), type: 'INVOICE_APPROVED', entityId: inv.id, createdAt: now, details: { by, invoiceNumber: inv.invoiceNumber || null, supplierId: inv.supplierId || null, totalAmount: gross, via: 'DOC_ROUTER' } });
  return { status: 200, body: { ok: true, invoiceId: inv.id } };
}

// ---------- Eingang ----------
function accept(files, meta, { updateData, readData, docsDir, newId, now = () => new Date().toISOString() }) {
  const list = Array.isArray(files) ? files : [];
  if (!list.length) return { status: 422, body: { error: 'Keine Dateien', code: 'NO_FILES' } };
  if (list.length > MAX_FILES) return { status: 422, body: { error: 'Max. ' + MAX_FILES + ' Dateien', code: 'TOO_MANY_FILES', max: MAX_FILES } };
  const prepared = [];
  for (const f of list) {
    const filename = path.basename(str(f && f.filename) || 'beleg').slice(0, 200), ext = path.extname(filename).toLowerCase();
    const buf = Buffer.isBuffer(f.buffer) ? f.buffer : Buffer.from(str(f.data).replace(/^data:[^;]*;base64,/, ''), 'base64');
    // ZIP (z. B. LANCH: Einkauf + Verkauf in einem Archiv) → jede PDF/CSV/Bild-Datei darin wird ein eigener Beleg
    if (ext === '.zip' || ZIP.isZip(buf)) {
      let entries;
      try { entries = ZIP.unzip(buf, { maxBytes: MAX_BYTES }); } catch (e) { return { status: 422, body: { error: 'ZIP nicht lesbar: ' + filename + ' (' + str(e && e.code) + ')', code: 'BAD_ZIP' } }; }
      const base = path.basename(filename, path.extname(filename));
      const inner = entries.filter(x => FILE_TYPES[path.extname(x.name).toLowerCase()] && x.data.length);
      if (!inner.length) return { status: 422, body: { error: 'Keine PDF/CSV im ZIP: ' + filename, code: 'EMPTY_ZIP' } };
      for (const x of inner) { const n = (base + '_' + x.name).slice(0, 200), e = path.extname(x.name).toLowerCase(); prepared.push({ filename: n, ext: e, mime: FILE_TYPES[e], buf: x.data, hash: sha256(x.data), fromZip: filename }); }
      continue;
    }
    if (!FILE_TYPES[ext]) return { status: 422, body: { error: 'Nur PDF, JPG, PNG, CSV oder ZIP: ' + filename, code: 'BAD_FILE' } };
    if (!buf.length) return { status: 422, body: { error: 'Leere Datei: ' + filename, code: 'EMPTY_FILE' } };
    if (buf.length > MAX_BYTES) return { status: 413, body: { error: 'Datei zu groß: ' + filename, code: 'FILE_TOO_LARGE' } };
    prepared.push({ filename, ext, mime: FILE_TYPES[ext], buf, hash: sha256(buf) });
  }
  if (prepared.length > MAX_ZIP_FILES) return { status: 422, body: { error: 'Max. ' + MAX_ZIP_FILES + ' Dateien (inkl. ZIP-Inhalt)', code: 'TOO_MANY_FILES', max: MAX_ZIP_FILES } };
  // schon da = gleiche Datei (Fingerabdruck). Ausnahme: ignorierte (DISMISSED) — nochmal hochladen heißt «bitte neu lesen».
  const at = now(), known = new Map((readData().documentInbox || []).filter(r => r.status !== 'DISMISSED').map(r => [r.sha256, r])), out = [];
  fs.mkdirSync(path.join(docsDir, 'inbox'), { recursive: true });
  const recs = [];
  for (const p of prepared) {
    const dup = known.get(p.hash);
    if (dup) { out.push({ id: dup.id, filename: p.filename, duplicate: true, status: dup.status }); continue; }
    const id = newId('din'), file = 'inbox/' + id + p.ext;
    fs.writeFileSync(path.join(docsDir, file), p.buf);
    const rec = { id, sha256: p.hash, filename: p.filename, mime: p.mime, file, source: meta.source || 'UPLOAD', uploadedBy: meta.uploadedBy || null, role: meta.role || 'OWNER', caption: str(meta.caption).slice(0, 300) || null, status: 'QUEUED', classification: null, target: null, error: null, createdAt: at };
    if (p.fromZip) rec.fromZip = p.fromZip;
    if (meta.forceType && TYPES.includes(meta.forceType)) rec.forced = { type: meta.forceType, category: meta.category || null, platform: meta.platform || null };
    // vom Sammler (z. B. LANCH-Portal): Herkunft + ob nach 3 Prüfungen automatisch gebucht werden darf
    if (meta.source === 'COLLECTOR') rec.collector = { platform: str(meta.platform).toUpperCase().replace(/[^A-Z_]/g, '').slice(0, 20) || null, docType: str(meta.docType).slice(0, 40) || null, autoBook: meta.autoBook === true };
    recs.push(rec); known.set(p.hash, rec); out.push({ id, filename: p.filename, duplicate: false, status: 'QUEUED' });
  }
  if (recs.length) updateData(d => {
    d.documentInbox = [...(d.documentInbox || []), ...recs].slice(-KEEP);
    (d.auditEvents ??= []).push({ id: newId('audit'), type: 'DOCUMENT_RECEIVED', createdAt: at, details: { ids: recs.map(r => r.id), source: meta.source || 'UPLOAD', by: meta.uploadedBy && meta.uploadedBy.name || null } });
  });
  return { status: 202, body: { ok: true, items: out } };
}

// ---------- Verarbeiten (ein Lauf gleichzeitig) ----------
let running = null;
// ROUTING ohne laufenden Lauf = hängen geblieben (Neustart mitten im Lesen) → wieder in die Schlange, sonst bleibt der Beleg für immer gesperrt
function requeueStuck(deps) {
  if ((deps.readData().documentInbox || []).some(r => r.status === 'ROUTING')) deps.updateData(d => { for (const r of d.documentInbox || []) if (r.status === 'ROUTING') r.status = 'QUEUED'; });
}
function kick(deps) {
  if (running) { running.again = true; return running.p; }
  requeueStuck(deps);
  const state = { again: false };
  state.p = (async () => { do { state.again = false; await drain(deps); } while (state.again); })().finally(() => { running = null; });
  running = state;
  return state.p;
}
async function drain(deps) {
  for (;;) {
    const rec = (deps.readData().documentInbox || []).find(r => r.status === 'QUEUED');
    if (!rec) return;
    await processOne(rec.id, deps);
  }
}
const patch = (deps, id, fn) => deps.updateData(d => { const r = (d.documentInbox || []).find(x => x.id === id); if (r) fn(r, d); });

async function processOne(id, deps) {
  const { readData, docsDir, classifyAI, now = () => new Date().toISOString() } = deps;
  const rec = (readData().documentInbox || []).find(r => r.id === id); if (!rec) return;
  patch(deps, id, r => { r.status = 'ROUTING'; });
  let cls = null;
  try {
    const buf = fs.readFileSync(path.join(docsDir, rec.file)), isCsv = rec.mime === 'text/csv';
    if (rec.forced) cls = { ...rec.forced, confidence: 1, by: rec.collector ? 'COLLECTOR' : 'OWNER', reason: 'CHOSEN' };
    else if (rec.presetCls) cls = { ...rec.presetCls }; // Bon aus einer geteilten Seite / «neu lesen»: Art steht schon fest, kein zweiter KI-Aufruf
    else {
      const rules = classifyByRules({ filename: rec.filename, csvText: isCsv ? buf.toString('utf8') : null, parsePlatformCsv: deps.parsePlatformCsv });
      let ai = null;
      let aiError = null;
      if (!isCsv && !(rules && rules.confidence >= 0.85) && classifyAI) {
        // KI kurz überlastet / Zeitlimit (mehrere Belege hintereinander) → bis zu 2× wiederholen, statt «0 %» zu zeigen
        const waits = Array.isArray(deps.retryDelays) ? deps.retryDelays : [3000, 10000];
        for (let k = 0; ; k++) {
          try { ai = normalizeAi(await classifyAI(buf.toString('base64'), rec.mime, rec.filename)); aiError = null; break; }
          catch (e) { ai = null; aiError = str(e && (e.code || e.name || e.message)).slice(0, 60) || 'AI_FAILED'; if (k >= waits.length || /_(400|401|403|404)$/.test(aiError) || /TIMEOUT/.test(aiError)) break; /* Zeitlimit: Budget ist schon verbraucht → nicht nochmal warten */ /* dauerhafte Fehler (z. B. kein Guthaben) nicht wiederholen */ await new Promise(r => setTimeout(r, waits[k])); }
        }
      }
      cls = decide(rules, ai);
      if (aiError) cls.aiError = aiError;
    }
    await routeTo(id, rec, buf, cls, deps);
  }
  catch (e) { patch(deps, id, r => { Object.assign(r, { status: 'FAILED', classification: cls, error: str(e && (e.code || e.message)).slice(0, 120) || 'ROUTE_FAILED', routedAt: now() }); }); }
  const routed = (readData().documentInbox || []).find(r => r.id === id);
  if (routed && routed.collector && routed.collector.autoBook) { try { await autoBook(id, deps); } catch (e) { patch(deps, id, r => { r.autoBook = { ok: false, reason: 'ERROR', at: now() }; }); } }
  const done = (readData().documentInbox || []).find(r => r.id === id);
  if (done && deps.onRouted) { try { await deps.onRouted(done); } catch (e) { /* Telegram optional */ } }
}

// ---------- Mehrere Belege in einer PDF ----------
// KI ordnet die Seiten den Belegen zu (inkl. richtiger Reihenfolge «Seite 1 von 2»); je Beleg entsteht ein neuer Eingang («…_Teil2von5.pdf»).
// Die Originaldatei bleibt; der Original-Eingang bekommt Status SPLIT. Ohne KI / ohne pdf-lib / bei Fehler: wie bisher als eine Datei lesen.
const MAX_SPLIT_PAGES = 40;
async function trySplit(id, rec, buf, cls, deps) {
  if (rec.splitFrom || rec.noSplit || rec.mime !== 'application/pdf' || typeof deps.segmentPages !== 'function') return false;
  // warum NICHT geteilt wurde, steht am Eingang (splitCheck) — sonst sieht man es nur am Ergebnis
  const why = reason => { patch(deps, id, r => { r.splitCheck = reason; }); return false; };
  const n = (await PSPLIT.pageCount(buf)) || pdfPageCount(buf); if (n < 2) return false;
  if (n > MAX_SPLIT_PAGES) return why('TOO_MANY_PAGES_' + n);
  if (!PSPLIT.available()) return why('NO_PDF_LIB');
  let docs = null;
  try { docs = await deps.segmentPages(buf.toString('base64'), rec.mime, n); } catch (e) { return why('SEGMENT_FAILED ' + str(e && (e.code || e.status || e.message)).slice(0, 60)); }
  if (!Array.isArray(docs)) return why('SEGMENT_NO_ANSWER');
  const groups = PSPLIT.validGroups(docs, n);
  if (!groups) return why('ONE_DOCUMENT (' + n + ' pages)');
  const parts = [];
  try { for (const g of groups) parts.push({ pages: g, buf: await PSPLIT.extractPages(buf, g) }); } catch (e) { return why('CUT_FAILED ' + str(e && e.message).slice(0, 60)); }
  const { updateData, newId, docsDir, now = () => new Date().toISOString() } = deps, at = now(), base = path.basename(rec.filename, path.extname(rec.filename));
  const kids = parts.map((p, i) => {
    const cid = newId('din'), file = 'inbox/' + cid + '.pdf';
    fs.writeFileSync(path.join(docsDir, file), p.buf);
    return { id: cid, sha256: sha256(p.buf), filename: `${base}_Teil${i + 1}von${parts.length}.pdf`, mime: rec.mime, file, source: rec.source, uploadedBy: rec.uploadedBy || null, role: rec.role, caption: rec.caption || null,
      status: 'QUEUED', classification: null, target: null, error: null, createdAt: at, splitFrom: id, splitPages: p.pages, ...(rec.forced ? { forced: rec.forced } : {}) };
  });
  updateData(d => {
    d.documentInbox = [...(d.documentInbox || []), ...kids].slice(-KEEP);
    const r = d.documentInbox.find(x => x.id === id);
    if (r) Object.assign(r, { status: 'SPLIT', classification: cls, routedAt: at, error: null, target: { kind: 'SPLIT', ids: kids.map(k => k.id) }, summary: { parts: kids.length, pageGroups: groups } });
    (d.auditEvents ??= []).push({ id: newId('audit'), type: 'DOCUMENT_SPLIT', entityId: id, createdAt: at, details: { filename: rec.filename, pages: n, parts: kids.map(k => ({ id: k.id, pages: k.splitPages })) } });
  });
  return true;
}
// ---------- Mehrere Kassenbons auf EINER Seite ----------
// Scanner legt oft 2–3 kleine Bons nebeneinander auf eine Seite. Der normale Leser sieht darin «eine Rechnung» und läuft
// ins Zeitlimit oder liest einen falschen Gesamtbetrag. Hier: ein Aufruf liest jeden Bon für sich; je Bon entsteht ein
// eigener Eingang (gleiche Datei, eigener Entwurf). Original-Eingang → SPLIT. Nichts wird gelöscht.
// Wann wird der Bon-Leser gefragt? Wenn die Einstufung mehrere Bons sah — UND (neu) bei jeder einseitigen Scan-Seite/jedem Foto:
// im November hat die Einstufung 21 Bons auf geteilten Seiten übersehen (receiptCount 1). Findet der Bon-Leser dort nur EINEN
// Beleg, liest wie bisher der volle Rechnungsleser (Artikelnummern, Packungsgrößen). Sammler-Belege (LANCH) nicht.
// NARA_RECEIPT_CHECK=off schaltet die Zusatzprüfung ab (dann nur noch bei erkannten Mehrfach-Bons).
const receiptCheckOn = env => str(env.NARA_RECEIPT_CHECK).toLowerCase() !== 'off';
async function readReceipts(id, rec, b64, cls, deps, pages = 1) {
  if (rec.receiptOf || rec.noSplit || typeof deps.extractReceipts !== 'function') return null;
  const multi = multiReceipt(cls);
  if (!multi && !(pages === 1 && !rec.collector && receiptCheckOn(deps.env || process.env))) return null;
  try {
    const list = await deps.extractReceipts({ files: [b64], mimeTypes: [rec.mime] });
    if (multi) return list;
    if (Array.isArray(list) && list.length >= 2) { patch(deps, id, r => { r.splitCheck = 'RECEIPTS_FOUND ' + list.length; }); return list; }
    return null; // ein Beleg → normaler Leser
  } catch (e) {
    const code = str(e && (e.code || e.status || e.message)).slice(0, 60);
    patch(deps, id, r => { r.splitCheck = 'RECEIPTS_FAILED ' + code; });
    return multi && /TIMEOUT/.test(code) ? { timeout: 'GEMINI_UNAVAILABLE (GEMINI_TIMEOUT)' } : null;
  }
}
function receiptCls(cls, ex) {
  if (ex.receiptKind === 'FUEL') return { type: 'EXPENSE', category: 'VEHICLE', confidence: cls.confidence || 0.9, by: 'AI', reason: 'RECEIPT_FUEL', supplierName: str(ex.supplierName) || null };
  // «Fahrzeug» nur für Tankbons: lag eine Tankstelle mit auf der Seite, war die ganze Seite «Fahrzeug» (Kafkas-Fleisch als Kfz im November)
  const expense = cls.type === 'EXPENSE' && ex.receiptKind !== 'GOODS', cat = cls.category && cls.category !== 'VEHICLE' ? cls.category : 'OTHER';
  return { type: expense ? 'EXPENSE' : 'PURCHASE_INVOICE', ...(expense ? { category: cat } : {}),
    confidence: cls.confidence || 0.9, by: 'AI', reason: 'RECEIPT_SPLIT', supplierName: str(ex.supplierName) || null };
}
function splitReceipts(id, rec, buf, cls, receipts, deps) {
  const { updateData, newId, docsDir, now = () => new Date().toISOString() } = deps, at = now(), base = path.basename(rec.filename, path.extname(rec.filename)), ext = path.extname(rec.file);
  const kids = receipts.map((ex, i) => {
    const cid = newId('din'), file = 'inbox/' + cid + ext;
    fs.writeFileSync(path.join(docsDir, file), buf);
    // eigener Fingerabdruck je Bon: sonst hielte der Eingang den zweiten Bon für «dieselbe Datei»
    return { id: cid, sha256: sha256(buf) + ':bon' + (i + 1), filename: `${base}_Bon${i + 1}von${receipts.length}${path.extname(rec.filename)}`, mime: rec.mime, file, source: rec.source, uploadedBy: rec.uploadedBy || null, role: rec.role, caption: rec.caption || null,
      status: 'QUEUED', classification: null, target: null, error: null, createdAt: at, receiptOf: id, receiptIndex: i + 1, preExtracted: ex, presetCls: receiptCls(cls, ex) };
  });
  updateData(d => {
    d.documentInbox = [...(d.documentInbox || []), ...kids].slice(-KEEP);
    const r = d.documentInbox.find(x => x.id === id);
    if (r) Object.assign(r, { status: 'SPLIT', classification: cls, routedAt: at, error: null, target: { kind: 'SPLIT', ids: kids.map(k => k.id) },
      summary: { parts: kids.length, receipts: receipts.map(x => ({ supplierName: str(x.supplierName) || null, invoiceDate: isoDay(x.invoiceDate) || null, totalAmount: toEuro(x.grossAmount) })) } });
    (d.auditEvents ??= []).push({ id: newId('audit'), type: 'DOCUMENT_RECEIPTS_SPLIT', entityId: id, createdAt: at, details: { filename: rec.filename, parts: kids.map(k => ({ id: k.id, supplierName: str(k.preExtracted.supplierName) || null, total: toEuro(k.preExtracted.grossAmount) })) } });
  });
}

// ---------- Neu lesen (z. B. nach Zeitlimit): gleiche Art, alter Entwurf storniert (nie gelöscht) ----------
function reread(id, by, deps) {
  const { updateData, newId, now = () => new Date().toISOString() } = deps;
  let out = null;
  updateData(d => {
    const x = (d.documentInbox || []).find(q => q.id === id);
    if (!x) { out = { status: 404, body: { error: 'NOT_FOUND', code: 'NOT_FOUND' } }; return; }
    if (x.status === 'APPROVED') { out = { status: 409, body: { error: 'ALREADY_APPROVED', code: 'ALREADY_APPROVED' } }; return; }
    if (['QUEUED', 'ROUTING'].includes(x.status)) { out = { status: 409, body: { error: 'STILL_ROUTING', code: 'STILL_ROUTING' } }; return; }
    if (['SPLIT', 'MERGED', 'DISMISSED'].includes(x.status)) { out = { status: 409, body: { error: x.status, code: x.status } }; return; }
    if (x.preExtracted) { out = { status: 409, body: { error: 'RECEIPT_PART', code: 'RECEIPT_PART' } }; return; } // Teil einer Bon-Seite: Seite ist schon gelesen
    const t = x.target, at = now();
    if (t && !['INVOICE', 'DOCUMENT'].includes(t.kind)) { out = { status: 409, body: { error: 'NOT_AN_INVOICE', code: 'NOT_AN_INVOICE' } }; return; } // Kontoauszug / Plattform: «Art ändern» benutzen
    if (t && t.kind === 'INVOICE') {
      const inv = (d.invoices || []).find(q => q.id === t.id);
      if (inv && !['DRAFT', 'CANCELLED'].includes(str(inv.status).toUpperCase())) { out = { status: 409, body: { error: 'INVOICE_NOT_DRAFT', code: 'INVOICE_NOT_DRAFT' } }; return; }
      if (inv && str(inv.status).toUpperCase() === 'DRAFT') Object.assign(inv, { status: 'CANCELLED', cancelReason: 'REREAD', cancelledAt: at, updatedAt: at });
    }
    if (t) { const doc = (d.documents || []).find(q => q.id === (t.documentId || t.id)); if (doc) Object.assign(doc, { superseded: true, supersededAt: at }); }
    const c = x.classification;
    x.presetCls = c && (c.type === 'PURCHASE_INVOICE' || c.type === 'EXPENSE') ? (({ documentKind, ...rest }) => rest)(c) : undefined;
    Object.assign(x, { status: 'QUEUED', target: null, summary: null, error: null, splitCheck: undefined, rereadAt: at });
    (d.auditEvents ??= []).push({ id: newId('audit'), type: 'DOCUMENT_REREAD', entityId: id, createdAt: at, details: { by, filename: x.filename } });
    out = { status: 200, body: { ok: true, id } };
  });
  return out;
}
const SEGMENT_SCHEMA = { type: 'object', properties: { documents: { type: 'array', items: { type: 'object', properties: {
  pages: { type: 'array', items: { type: 'integer' } }, documentKind: { type: 'string', nullable: true }, supplierName: { type: 'string', nullable: true }, documentNumber: { type: 'string', nullable: true } }, required: ['pages'] } } }, required: ['documents'] };
const segmentPrompt = n => `Diese PDF enthält ${n} gescannte Seiten (Seite 1 = erste Seite der Datei). Oft liegen MEHRERE Belege in einer Datei (mehrere Rechnungen, Lieferscheine, Bescheide, Briefe).\n`
  + 'Gruppiere die Seiten nach Beleg: Seiten mit derselben Rechnungs-/Belegnummer gehören zusammen (z. B. «Seite 1 von 2» und «Seite 2 von 2»). Eine Seite ohne eigenen Kopf, die nur Positionen/Summen/Übertrag einer Rechnung fortsetzt, gehört zu dieser.\n'
  + 'Nenne die Seiten eines Belegs in der richtigen Reihenfolge (nach «Seite X von Y»), auch wenn sie in der Datei vertauscht sind. Beginnt ein Beleg in dieser Datei und fehlt die Fortsetzung, ist er trotzdem ein eigener Beleg.\n'
  + `Jede Seite 1..${n} genau einmal. Ist alles EIN Beleg, gib genau ein Element zurück. documentNumber = Rechnungs-/Lieferscheinnummer, falls lesbar. Antworte nur mit JSON gemäß Schema.`;
async function segmentWithGemini(b64, mime, n, { gemini = require('./invoice-extraction-provider.js').geminiJson, env = process.env } = {}) {
  if (!str(env.GEMINI_API_KEY).trim()) return null;
  const r = await gemini({ model: str(env.GEMINI_SPLIT_MODEL) || 'gemini-flash-latest', prompt: segmentPrompt(n), files: [b64], mimeTypes: [mime], schema: SEGMENT_SCHEMA });
  return r && Array.isArray(r.documents) ? r.documents : null;
}

async function routeTo(id, rec, buf, cls0, deps) {
  const { updateData, readData, newId, docsDir, now = () => new Date().toISOString() } = deps;
  const at = now(), b64 = buf.toString('base64');
  let cls = cls0;
  if (cls.type === 'UNKNOWN') { patch(deps, id, r => Object.assign(r, { status: 'NEEDS_TYPE', classification: cls, routedAt: at })); return; }

  if (cls.type === 'PURCHASE_INVOICE' || cls.type === 'EXPENSE') {
    // Scanner-Stapel: mehrere Rechnungen in EINER PDF → in einzelne Dateien schneiden, jede wird für sich gelesen
    let ex = rec.preExtracted || null, err = null;
    const pdfPages = (rec.mime === 'application/pdf' && await PSPLIT.pageCount(buf)) || pdfPageCount(buf);
    if (!ex) {
      if (await trySplit(id, rec, buf, cls, deps)) return;
      // mehrere Kassenbons auf einer gescannten Seite → je Bon ein eigener Eingang; ein einzelner Bon wird direkt übernommen
      const receipts = await readReceipts(id, rec, b64, cls, deps, pdfPages);
      if (receipts && receipts.timeout) err = receipts.timeout; // Zeit für diese Seite verbraucht → nicht noch den langsamen Voll-Leser hinterher
      else if (receipts && receipts.length >= 2) { splitReceipts(id, rec, buf, cls, receipts, deps); return; }
      else if (receipts && receipts.length === 1) ex = receipts[0];
    }
    if (!ex && !err) {
      // Wiederholung nach Zeitlimit nur, wenn ausdrücklich eingestellt: der Leser probiert schon den bezahlten Schlüssel (Zeitbudget je Beleg)
      const waits = Array.isArray(deps.timeoutRetryDelays) ? deps.timeoutRetryDelays : (Number(process.env.NARA_TIMEOUT_RETRY_MS) > 0 ? [Number(process.env.NARA_TIMEOUT_RETRY_MS)] : []);
      for (let k = 0; ; k++) {
        try { ex = await deps.extractInvoice({ files: [b64], mimeTypes: [rec.mime] }); err = null; break; }
        catch (e) {
          err = (str(e && (e.code || e.message)) + (e && e.detail ? ' (' + str(e.detail) + ')' : '')).slice(0, 120);
          // Leser hat etwas erkannt, aber Summen passen nicht / Gegenprüfung fiel aus → Daten behalten, Warnung bleibt sichtbar (Inhaber prüft)
          if (e && e.candidate && typeof e.candidate === 'object') { ex = e.candidate; break; }
          // Zeitlimit: einmal nach kurzer Pause nochmal (Gemini ist oft nur kurz langsam)
          if (k >= waits.length || !/TIMEOUT/.test(err)) break;
          await new Promise(r => setTimeout(r, waits[k]));
        }
      }
    }
    if (ex && ex.receiptKind === 'FUEL' && cls.by !== 'OWNER') cls = { ...cls, type: 'EXPENSE', category: 'VEHICLE', reason: 'RECEIPT_FUEL' };
    cls = refineInvoiceType(cls, ex);
    if (cls.type === 'PLATFORM_STATEMENT') return routeTo(id, rec, buf, cls, deps);
    const kind = ex ? docKindOf(ex) : null;
    const docId = newId('doc'), pageFile = docId + '_001' + path.extname(rec.file);
    rec = { ...rec, pdfPages };
    fs.copyFileSync(path.join(docsDir, rec.file), path.join(docsDir, pageFile));
    const base = { id: docId, originalFilenames: [rec.filename], pageFiles: [pageFile], createdAt: at, capturedAt: at, source: rec.source === 'TELEGRAM' ? 'TELEGRAM' : 'UPLOAD', routedFrom: id, notes: rec.caption || '' };
    // Lieferschein / Bestellnachweis: nur als Nachweis ablegen (keine Rechnung). Wählt der Inhaber selbst «Einkauf», wird trotzdem ein Entwurf angelegt.
    const inCollective = d => { const sup = matchSupplier(d, ex.supplierName), no = normNo(ex.invoiceNumber), me = { supplierId: sup ? sup.id : null, supplierName: str(ex.supplierName) }; return !!no && (d.invoices || []).some(o => str(o.status).toUpperCase() !== 'CANCELLED' && (o.includedDeliveryNotes || []).includes(no) && sameSupplier(o, me)); };
    if (kind && REFERENCE_KINDS.includes(kind) && cls.by !== 'OWNER' && !(paidDeliveryNote(kind, ex) && !inCollective(readData()))) {
      updateData(d => {
        const sup = matchSupplier(d, ex.supplierName), no = str(ex.invoiceNumber), me = { supplierId: sup ? sup.id : null, supplierName: str(ex.supplierName) };
        const coll = normNo(no) ? (d.invoices || []).find(o => str(o.status).toUpperCase() !== 'CANCELLED' && (o.includedDeliveryNotes || []).includes(normNo(no)) && sameSupplier(o, me)) : null;
        (d.documents ??= []).push({ ...base, type: kind, accountingType: 'NONE', supplierId: me.supplierId, supplierName: me.supplierName || (sup && sup.name) || null, invoiceId: null, documentNumber: no || null, documentDate: isoDay(ex.invoiceDate) || isoDay(ex.deliveryDate) || null,
          netAmount: toEuro(ex.netAmount), totalAmount: toEuro(ex.grossAmount), lineItems: linesOf(ex), linkedInvoiceId: coll ? coll.id : null, extractionStatus: 'EXTRACTED' });
        const r = d.documentInbox.find(x => x.id === id);
        Object.assign(r, { status: 'FILED', classification: { ...cls, documentKind: kind }, routedAt: at, error: null, target: { kind: 'REFERENCE', id: docId },
          summary: { supplierName: me.supplierName || null, invoiceNumber: no || null, invoiceDate: isoDay(ex.invoiceDate) || isoDay(ex.deliveryDate) || null, totalAmount: toEuro(ex.grossAmount), documentKind: kind, linkedInvoiceNumber: coll ? coll.invoiceNumber || null : null } });
        (d.auditEvents ??= []).push({ id: newId('audit'), type: 'DOCUMENT_FILED', entityId: id, createdAt: at, details: { documentKind: kind, documentId: docId, documentNumber: no || null, linkedInvoiceId: coll ? coll.id : null } });
      });
      return;
    }
    let invoiceId = null;
    updateData(d => {
      // weitere Seite einer schon eingegangenen Rechnung → dazulegen statt neue Rechnung/Doppelte
      const mate = ex && kind !== null && !REFERENCE_KINDS.includes(kind) ? findPageMate(d, ex, id) : null;
      if (mate) {
        const info = mergePage(d, mate, ex, rec, pageFile, at), r = d.documentInbox.find(x => x.id === id);
        Object.assign(r, { status: 'MERGED', classification: kind ? { ...cls, documentKind: kind } : cls, routedAt: at, error: null, mergedInto: mate.rec.id, target: { kind: 'INVOICE', id: mate.inv.id, documentId: mate.doc.id },
          summary: { supplierName: str(ex.supplierName) || null, invoiceNumber: str(ex.invoiceNumber) || null, pageNumber: pageNo(ex.pageNumber), mergedInto: mate.rec.filename, pages: { files: info.files, count: info.count } } });
        (d.auditEvents ??= []).push({ id: newId('audit'), type: 'DOCUMENT_PAGE_MERGED', entityId: id, createdAt: at, details: { into: mate.rec.id, invoiceId: mate.inv.id, documentId: mate.doc.id, pageNumber: pageNo(ex.pageNumber), pages: info.files, of: info.count } });
        return;
      }
      const doc = { ...base, type: cls.type === 'EXPENSE' ? 'EXPENSE_INVOICE' : 'SUPPLIER_INVOICE', accountingType: cls.type === 'EXPENSE' ? 'EXPENSE' : 'PURCHASE', supplierId: null, invoiceId: null, extractionStatus: ex ? 'EXTRACTED' : 'NOT_RUN', pageMeta: [{ file: pageFile, n: ex ? pageNo(ex.pageNumber) : null, name: rec.filename, pages: pdfPages > 1 ? pdfPages : undefined }] };
      (d.documents ??= []).push(doc);
      let dups = [], linked = 0, dupOf = null;
      if (ex) {
        const inv = draftInvoice(ex, cls, { id: newId('invoice'), documentId: docId, data: d, now: at }); (d.invoices ??= []).push(inv); doc.invoiceId = inv.id; doc.supplierId = inv.supplierId; invoiceId = inv.id; if (pageNo(ex.pageCount) > 1) inv.pageCount = pageNo(ex.pageCount);
        dups = findDuplicates(d.invoices, inv); if (dups.length) inv.possibleDuplicates = dups;
        // gleiche Nummer + gleicher Lieferant = dieselbe Rechnung nochmal → Entwurf ruht (storniert, nie gelöscht), Eingang «doppelt»; Freigabe nur mit Bestätigung
        const same = dups.find(q => q.reason === 'SAME_NUMBER');
        if (same) {
          Object.assign(inv, { status: 'CANCELLED', cancelReason: 'DUPLICATE', cancelledAt: at, duplicateOfInvoiceId: same.id });
          const orig = (d.documentInbox || []).find(q => q.target && q.target.kind === 'INVOICE' && q.target.id === same.id);
          dupOf = { invoiceId: same.id, invoiceNumber: same.invoiceNumber, filename: orig ? orig.filename : null };
        }
        // schon abgelegte Lieferscheine dieser Sammelrechnung verknüpfen
        for (const ref of d.documents) if (REFERENCE_KINDS.includes(ref.type) && !ref.superseded && normNo(ref.documentNumber) && (inv.includedDeliveryNotes || []).includes(normNo(ref.documentNumber)) && sameSupplier(ref, inv)) { ref.linkedInvoiceId = inv.id; linked++; }
      }
      const r = d.documentInbox.find(x => x.id === id), invNow = invoiceId ? d.invoices.find(q => q.id === invoiceId) : null;
      // Betrags-Warnung (MwSt passt nicht zu den Positionen) = Lesewarnung: sichtbar im Eingang, keine Auto-Buchung
      const warn = invNow && invNow.amountWarning ? invNow.amountWarning : null;
      Object.assign(r, { status: dupOf ? 'DUPLICATE' : 'ROUTED', classification: kind ? { ...cls, documentKind: kind } : cls, routedAt: at, error: ex && !err ? warn : (err || 'READ_FAILED'), target: invoiceId ? { kind: 'INVOICE', id: invoiceId, documentId: docId } : { kind: 'DOCUMENT', id: docId },
        summary: ex ? { supplierName: str(ex.supplierName) || null, invoiceNumber: str(ex.invoiceNumber) || null, invoiceDate: isoDay(ex.invoiceDate) || str(ex.invoiceDate).slice(0, 10) || null, totalAmount: invNow ? invNow.totalAmount : toEuro(ex.grossAmount), documentKind: kind,
          amountFixes: invNow && invNow.amountFixes ? invNow.amountFixes.codes : null, supplierCountry: invNow && invNow.supplierCountry ? invNow.supplierCountry : null,
          includedDeliveryNotes: relatedOf(ex).length || null, linkedDeliveryNotes: linked || null, duplicates: dups.length ? dups : null, duplicateOf: dupOf,
          pageNumber: pageNo(ex.pageNumber), pages: pageNo(ex.pageCount) > 1 ? { files: pdfPages, count: pageNo(ex.pageCount) } : null } : null });
      (d.auditEvents ??= []).push({ id: newId('audit'), type: 'DOCUMENT_ROUTED', entityId: id, createdAt: at, details: { type: cls.type, category: cls.category || null, by: cls.by, confidence: cls.confidence, invoiceId, documentId: docId, documentKind: kind, possibleDuplicates: dups.length, duplicateOf: dupOf ? dupOf.invoiceId : undefined } });
    });
    return;
  }

  if (cls.type === 'PLATFORM_STATEMENT') {
    const r = await deps.ingestPlatform({ filename: rec.filename, mime: rec.mime, data: b64, platform: cls.platform || undefined, source: 'UPLOAD' });
    if (!r || r.status >= 300) throw Object.assign(new Error('INGEST_FAILED'), { code: (r && r.body && r.body.code) || 'INGEST_FAILED' });
    updateData(d => {
      const x = d.documentInbox.find(q => q.id === id);
      const pin = (d.platformInbox || []).find(q => q.id === r.body.id);
      Object.assign(x, { status: r.body.duplicate ? 'DUPLICATE' : 'ROUTED', classification: cls, routedAt: at, target: { kind: 'PLATFORM_INBOX', id: r.body.id }, error: (pin && pin.error) || null,
        summary: pin && pin.items && pin.items[0] ? { platform: pin.items[0].statement.platform, periodFrom: pin.items[0].statement.periodFrom, periodTo: pin.items[0].statement.periodTo, payoutCents: pin.items[0].statement.payoutCents } : null });
      (d.auditEvents ??= []).push({ id: newId('audit'), type: 'DOCUMENT_ROUTED', entityId: id, createdAt: at, details: { type: cls.type, platform: cls.platform || null, by: cls.by, confidence: cls.confidence, platformInboxId: r.body.id } });
    });
    return;
  }

  if (cls.type === 'BANK_STATEMENT') {
    let st;
    if (rec.mime === 'text/csv') st = { bankName: null, periodFrom: null, periodTo: null, balanceCheck: 'UNKNOWN', transactions: parseBankCsv(buf.toString('utf8')) };
    else st = await deps.readBankStatement({ files: [b64], mimeTypes: [rec.mime] });
    const txs = (st && st.transactions) || [];
    if (!txs.length) throw Object.assign(new Error('NOTHING_FOUND'), { code: 'NOTHING_FOUND' });
    const marked = require('./bank-match.js').markDuplicates(readData().bankTransactions || [], txs.map(t => ({ date: t.date, amountCents: t.amountCents, description: t.description || '', reference: t.reference || '', balanceCents: t.balanceCents ?? null })));
    const docId = newId('bank-doc'), pageFile = docId + path.extname(rec.file);
    fs.copyFileSync(path.join(docsDir, rec.file), path.join(docsDir, pageFile));
    updateData(d => {
      (d.documents ??= []).push({ id: docId, type: 'BANK_STATEMENT', accountingType: 'BANK_STATEMENT', originalFilenames: [rec.filename], pageFiles: [pageFile], extractionStatus: 'EXTRACTED', source: 'DOC_ROUTER', bankName: st.bankName || null, periodFrom: st.periodFrom || null, periodTo: st.periodTo || null, createdAt: at, routedFrom: id });
      const x = d.documentInbox.find(q => q.id === id);
      Object.assign(x, { status: 'ROUTED', classification: cls, routedAt: at, target: { kind: 'BANK_PREVIEW', id: docId }, error: null,
        bank: { bankName: st.bankName || null, periodFrom: st.periodFrom || null, periodTo: st.periodTo || null, balanceCheck: st.balanceCheck || 'UNKNOWN', transactions: marked },
        summary: { count: marked.length, newCount: marked.filter(t => !t.duplicate).length } });
      (d.auditEvents ??= []).push({ id: newId('audit'), type: 'DOCUMENT_ROUTED', entityId: id, createdAt: at, details: { type: cls.type, by: cls.by, confidence: cls.confidence, transactions: marked.length } });
    });
  }
}

// Entwürfe, die vor der Datums-Korrektur gelesen wurden: Datum aus dem gelesenen Text nachtragen (nur leere Felder, nur DRAFT)
function repairDraftDates(d) {
  let n = 0;
  for (const r of d.documentInbox || []) {
    if (!r.target || r.target.kind !== 'INVOICE' || !r.summary) continue;
    const inv = (d.invoices || []).find(q => q.id === r.target.id);
    if (!inv || str(inv.status).toUpperCase() !== 'DRAFT' || inv.invoiceDate) continue;
    const day = plausibleDay(isoDay(r.summary.invoiceDate), r.createdAt);
    if (day) { inv.invoiceDate = day; inv.updatedAt = inv.updatedAt || r.createdAt; n++; }
  }
  return n;
}

// ---------- Freigabe (ein Klick) ----------
async function approve(id, by, deps, opts = {}) {
  const { updateData, readData, newId, docsDir, now = () => new Date().toISOString() } = deps;
  if (repairDraftDates(readData())) updateData(d => { repairDraftDates(d); });
  const rec = (readData().documentInbox || []).find(r => r.id === id);
  if (!rec) return { status: 404, body: { error: 'NOT_FOUND', code: 'NOT_FOUND' } };
  if (rec.status === 'APPROVED') return { status: 409, body: { error: 'ALREADY_APPROVED', code: 'ALREADY_APPROVED' } };
  const dupInvoice = rec.status === 'DUPLICATE' && rec.target && rec.target.kind === 'INVOICE'; // ruhender Doppel-Entwurf: nur mit ausdrücklicher Bestätigung
  if ((rec.status !== 'ROUTED' && !dupInvoice) || !rec.target) return { status: 409, body: { error: 'NOT_READY', code: 'NOT_READY', status: rec.status } };
  const at = now(), t = rec.target;
  if (t.kind === 'DOCUMENT') return { status: 409, body: { error: 'NEEDS_REVIEW', code: 'NEEDS_REVIEW' } };
  // mehrseitige Rechnung, aber nicht alle Seiten da (z. B. «Seite 1 von 2» ohne die Summenseite) → nur mit ausdrücklicher Bestätigung
  if (t.kind === 'INVOICE' && !opts.confirmIncomplete) {
    const d0 = readData(), inv0 = (d0.invoices || []).find(q => q.id === t.id), pi = inv0 ? pageInfoFor(d0, inv0) : null;
    if (pi && pi.missing) return { status: 409, body: { error: 'PAGES_MISSING', code: 'PAGES_MISSING', have: pi.files, count: pi.count } };
  }
  // mögliche Doppelbuchung (jetzt geprüft, nicht nur beim Einlesen) → nur mit ausdrücklicher Bestätigung des Inhabers
  if (t.kind === 'INVOICE' && !opts.confirmDuplicate) {
    const d0 = readData(), inv = (d0.invoices || []).find(q => q.id === t.id), dups = inv ? findDuplicates(d0.invoices, inv) : [];
    if (dups.length) return { status: 409, body: { error: 'POSSIBLE_DUPLICATE', code: 'POSSIBLE_DUPLICATE', duplicates: dups } };
  }
  if (t.kind === 'PLATFORM_INBOX') {
    const r = deps.decidePlatform(t.id, 'approve', by);
    if (!r || !r.ok) return { status: 409, body: { error: (r && r.code) || 'PLATFORM_FAILED', code: (r && r.code) || 'PLATFORM_FAILED' } };
    patch(deps, id, x => Object.assign(x, { status: 'APPROVED', approvedAt: at, approvedBy: by }));
    updateData(d => (d.auditEvents ??= []).push({ id: newId('audit'), type: 'DOCUMENT_ROUTE_APPROVED', entityId: id, createdAt: at, details: { kind: t.kind, by } }));
    return { status: 200, body: { ok: true, kind: t.kind, saved: r.saved || 0 } };
  }
  let out = null, stock = null;
  updateData(d => {
    const x = d.documentInbox.find(q => q.id === id);
    if (t.kind === 'INVOICE') {
      const inv = (d.invoices || []).find(q => q.id === t.id);
      if (dupInvoice && inv && inv.status === 'CANCELLED' && inv.cancelReason === 'DUPLICATE') Object.assign(inv, { status: 'DRAFT', cancelReason: undefined, cancelledAt: undefined });
      out = approveInvoiceDraft(d, t.id, by, at, newId); if (out.status !== 200) return;
      // Einkaufsrechnung (keine Ausgabe): Standard = Positionen (Name + Menge) festhalten, Lager bleibt unberührt (noch keine Inventur).
      // Wareneingang automatisch nur, wenn der Inhaber es einschaltet (settings.autoGoodsReceipt) und alle Positionen zugeordnet sind.
      if (inv && !inv.category) {
        if (d.settings && d.settings.autoGoodsReceipt === true) { try { stock = require('./goods-receipt-auto.js').tryAutoReceipt(d, inv, { newId, at }); } catch (e) { stock = { booked: false, reason: 'ERROR', total: 0, open: 0, sample: [] }; } out.body.stock = stock; x.summary = { ...(x.summary || {}), stock }; }
        else { let purchase; try { purchase = require('./purchase-lines.js').recordLines(d, inv, { newId, at }); } catch (e) { purchase = { recorded: false, reason: 'ERROR', positions: 0 }; } out.body.purchase = purchase; x.summary = { ...(x.summary || {}), purchase }; } } }
    else if (t.kind === 'BANK_PREVIEW') {
      const fresh = require('./bank-match.js').markDuplicates(d.bankTransactions || [], (x.bank && x.bank.transactions || []).filter(q => !q.duplicate));
      const added = fresh.filter(q => !q.duplicate).map(q => ({ id: newId('bank'), date: q.date, amountCents: q.amountCents, description: q.description, reference: q.reference, balanceCents: q.balanceCents ?? null, sourceDocumentId: t.id, status: 'UNMATCHED', createdAt: at }));
      (d.bankTransactions ??= []).push(...added);
      (d.auditEvents ??= []).push({ id: newId('audit'), type: 'BANK_STATEMENT_IMPORTED', createdAt: at, details: { count: added.length, sourceDocumentId: t.id, via: 'DOC_ROUTER' } });
      out = { status: 200, body: { ok: true, imported: added.length } };
    } else { out = { status: 409, body: { error: 'BAD_TARGET', code: 'BAD_TARGET' } }; return; }
    Object.assign(x, { status: 'APPROVED', approvedAt: at, approvedBy: by });
    (d.auditEvents ??= []).push({ id: newId('audit'), type: 'DOCUMENT_ROUTE_APPROVED', entityId: id, createdAt: at, details: { kind: t.kind, by, duplicateConfirmed: !!opts.confirmDuplicate || undefined } });
    out.body = { ...out.body, kind: t.kind };
    // Kopie nach Rechnungsdatum ablegen (archiv/JJJJ/MM/…); Fehler dabei stoppen die Freigabe nicht
    if (t.kind === 'INVOICE' && docsDir) { try { require('./doc-archive.js').archiveApproved(d, docsDir); } catch (e) { /* nur Zusatz */ } }
  });
  return out;
}

// ---------- Automatisch buchen (nur Sammler-Belege, Wunsch des Inhabers 2026-12-03) ----------
// Gebucht wird nur, wenn ALLE drei Prüfungen bestehen:
//   1) Rechnungsleser (2 Modelle + eigene Plausibilität) ohne Warnung,
//   2) zweite, unabhängige Lesung derselben Datei: Rechnungsnummer, Datum und Brutto gleich,
//   3) dieselben Regeln wie beim Klick «Freigeben» (Pflichtfelder, Netto+MwSt=Brutto, keine Doppelte, keine fehlende Seite).
// Sonst bleibt der Beleg wie immer im Eingang (mit Grund). Gebuchte Rechnungen tragen «KI-geprüft, persönliche Prüfung offen».
const AUTO_CHECKS = ['READER_TWO_MODELS', 'SECOND_READ_MATCH', 'APPROVAL_RULES'];
async function autoBook(id, deps) {
  const { readData, updateData, newId, docsDir, now = () => new Date().toISOString() } = deps;
  const rec = (readData().documentInbox || []).find(r => r.id === id); if (!rec) return { ok: false, reason: 'NOT_FOUND' };
  const fail = reason => { patch(deps, id, r => { r.autoBook = { ok: false, reason, at: now() }; }); return { ok: false, reason }; };
  if (rec.status !== 'ROUTED' || !rec.target || rec.target.kind !== 'INVOICE') return fail('NOT_AN_INVOICE');
  if (rec.error) return fail('READ_WARNING');
  const inv = (readData().invoices || []).find(q => q.id === rec.target.id);
  if (!inv || str(inv.status).toUpperCase() !== 'DRAFT') return fail('NO_DRAFT');
  if (!(Number(inv.totalAmount) > 0)) return fail('NO_POSITIVE_TOTAL');
  if (inv.amountFixes || inv.amountWarning) return fail('AMOUNTS_CORRECTED'); // Beträge vom Programm korrigiert → Inhaber schaut selbst
  if (str(inv.documentKind).toUpperCase() === 'CREDIT_NOTE') return fail('CREDIT_NOTE');
  let ex2 = null;
  try { ex2 = await deps.extractInvoice({ files: [fs.readFileSync(path.join(docsDir, rec.file)).toString('base64')], mimeTypes: [rec.mime] }); }
  catch (e) { return fail('SECOND_READ_FAILED'); }
  const ref = rec.routedAt || rec.createdAt, day2 = ex2 ? plausibleDay(isoDay(ex2.invoiceDate), ref) || plausibleDay(isoDay(ex2.deliveryDate), ref) : null;
  const diff = !ex2 ? ['all'] : [
    normNo(ex2.invoiceNumber) !== normNo(inv.invoiceNumber) && 'invoiceNumber',
    day2 !== (inv.invoiceDate || null) && 'invoiceDate',
    Math.round(Number(toEuro(ex2.grossAmount)) * 100) !== Math.round(Number(inv.totalAmount) * 100) && 'totalAmount'].filter(Boolean);
  if (diff.length) return fail('SECOND_READ_MISMATCH:' + diff.join(','));
  const by = 'KI · Sammler ' + ((rec.collector && rec.collector.platform) || '?');
  const r = await approve(id, by, deps);
  if (!r || r.status !== 200) return fail('RULES:' + ((r && r.body && (r.body.code || r.body.error)) || 'FAILED'));
  const at = now();
  updateData(d => {
    const i = (d.invoices || []).find(q => q.id === rec.target.id);
    if (i) i.aiReview = { status: 'AI_CHECKED', personalReview: false, checks: AUTO_CHECKS, checkedAt: at, by };
    const x = (d.documentInbox || []).find(q => q.id === id);
    if (x) x.autoBook = { ok: true, at, invoiceId: rec.target.id, checks: AUTO_CHECKS };
    (d.auditEvents ??= []).push({ id: newId('audit'), type: 'INVOICE_AUTO_BOOKED', entityId: rec.target.id, createdAt: at, details: { by, inboxId: id, checks: AUTO_CHECKS, invoiceNumber: inv.invoiceNumber || null, totalAmount: Number(inv.totalAmount) } });
  });
  return { ok: true };
}

// Inhaber hat eine automatisch gebuchte Rechnung selbst angeschaut → Hinweis «persönliche Prüfung offen» weg
function markReviewed(invoiceId, by, deps) {
  const { updateData, newId, now = () => new Date().toISOString() } = deps;
  let out = { status: 404, body: { error: 'NOT_FOUND', code: 'NOT_FOUND' } };
  updateData(d => {
    const inv = (d.invoices || []).find(q => q.id === invoiceId); if (!inv) return;
    if (!inv.aiReview) { out = { status: 409, body: { error: 'NOT_AUTO_BOOKED', code: 'NOT_AUTO_BOOKED' } }; return; }
    if (inv.aiReview.personalReview) { out = { status: 200, body: { ok: true, already: true } }; return; }
    const at = now();
    Object.assign(inv.aiReview, { personalReview: true, reviewedAt: at, reviewedBy: by });
    for (const x of d.documentInbox || []) if (x.autoBook && x.autoBook.invoiceId === invoiceId) Object.assign(x.autoBook, { reviewedAt: at, reviewedBy: by });
    (d.auditEvents ??= []).push({ id: newId('audit'), type: 'INVOICE_PERSONALLY_REVIEWED', entityId: invoiceId, createdAt: at, details: { by } });
    out = { status: 200, body: { ok: true } };
  });
  return out;
}

// ---------- Typ ändern (vorheriger Entwurf wird storniert, nie gelöscht) ----------
function retype(id, choice, by, deps) {
  const { updateData, newId, now = () => new Date().toISOString() } = deps;
  const type = str(choice && choice.type).toUpperCase();
  if (!TYPES.includes(type)) return { status: 422, body: { error: 'BAD_TYPE', code: 'BAD_TYPE' } };
  const category = type === 'EXPENSE' ? (EXPENSE_CATS.includes(str(choice.category).toUpperCase()) ? str(choice.category).toUpperCase() : 'OTHER') : null;
  const platform = type === 'PLATFORM_STATEMENT' && PLATFORMS.includes(str(choice.platform).toUpperCase()) ? str(choice.platform).toUpperCase() : null;
  let out = null, rejectPlatform = null;
  updateData(d => {
    const x = (d.documentInbox || []).find(q => q.id === id);
    if (!x) { out = { status: 404, body: { error: 'NOT_FOUND', code: 'NOT_FOUND' } }; return; }
    if (x.status === 'APPROVED') { out = { status: 409, body: { error: 'ALREADY_APPROVED', code: 'ALREADY_APPROVED' } }; return; }
    if (['QUEUED', 'ROUTING'].includes(x.status)) { out = { status: 409, body: { error: 'STILL_ROUTING', code: 'STILL_ROUTING' } }; return; }
    if (x.status === 'SPLIT') { out = { status: 409, body: { error: 'SPLIT', code: 'SPLIT' } }; return; } // die Teile einzeln ändern
    const at = now(), t = x.target;
    if (t && t.kind === 'INVOICE') {
      const inv = (d.invoices || []).find(q => q.id === t.id);
      if (inv && !['DRAFT', 'CANCELLED'].includes(str(inv.status).toUpperCase())) { out = { status: 409, body: { error: 'INVOICE_NOT_DRAFT', code: 'INVOICE_NOT_DRAFT' } }; return; }
      if (inv && str(inv.status).toUpperCase() === 'DRAFT') Object.assign(inv, { status: 'CANCELLED', cancelReason: 'RETYPED', cancelledAt: at, updatedAt: at });
    }
    if (t && (t.kind === 'INVOICE' || t.kind === 'DOCUMENT' || t.kind === 'REFERENCE')) { const doc = (d.documents || []).find(q => q.id === (t.documentId || t.id)); if (doc) Object.assign(doc, { superseded: true, supersededAt: at }); }
    if (t && t.kind === 'PLATFORM_INBOX') rejectPlatform = t.id;
    const prev = x.classification && x.classification.type;
    Object.assign(x, { status: 'QUEUED', forced: { type, category, platform }, target: null, bank: undefined, summary: null, error: null });
    (d.auditEvents ??= []).push({ id: newId('audit'), type: 'DOCUMENT_RETYPED', entityId: id, createdAt: at, details: { from: prev || null, to: type, category, platform, by } });
    out = { status: 200, body: { ok: true, id, type } };
  });
  if (rejectPlatform && deps.decidePlatform) { try { deps.decidePlatform(rejectPlatform, 'reject', by); } catch (e) { /* schon entschieden */ } }
  return out;
}

// ---------- Ignorieren (nur nicht freigegebene; Datei + Entwurf bleiben im Archiv, nichts wird gelöscht) ----------
function dismiss(id, by, deps) {
  const { updateData, newId, now = () => new Date().toISOString() } = deps;
  let out = null, rejectPlatform = null;
  updateData(d => {
    const x = (d.documentInbox || []).find(q => q.id === id);
    if (!x) { out = { status: 404, body: { error: 'NOT_FOUND', code: 'NOT_FOUND' } }; return; }
    if (x.status === 'APPROVED') { out = { status: 409, body: { error: 'ALREADY_APPROVED', code: 'ALREADY_APPROVED' } }; return; }
    if (x.status === 'DISMISSED') { out = { status: 200, body: { ok: true, id } }; return; }
    if (['QUEUED', 'ROUTING'].includes(x.status)) { out = { status: 409, body: { error: 'STILL_ROUTING', code: 'STILL_ROUTING' } }; return; }
    const at = now(), t = x.target;
    if (t && t.kind === 'INVOICE') {
      const inv = (d.invoices || []).find(q => q.id === t.id), st = inv ? str(inv.status).toUpperCase() : '';
      if (inv && !['DRAFT', 'CANCELLED'].includes(st)) { out = { status: 409, body: { error: 'INVOICE_NOT_DRAFT', code: 'INVOICE_NOT_DRAFT' } }; return; }
      if (inv && st === 'DRAFT') Object.assign(inv, { status: 'CANCELLED', cancelReason: 'DISMISSED', cancelledAt: at, updatedAt: at });
    }
    if (t && t.kind === 'PLATFORM_INBOX') rejectPlatform = t.id;
    Object.assign(x, { status: 'DISMISSED', dismissedAt: at, dismissedBy: by, statusBeforeDismiss: x.status });
    (d.auditEvents ??= []).push({ id: newId('audit'), type: 'DOCUMENT_DISMISSED', entityId: id, createdAt: at, details: { by, filename: x.filename, target: t ? t.kind : null } });
    out = { status: 200, body: { ok: true, id } };
  });
  if (rejectPlatform && deps.decidePlatform) { try { deps.decidePlatform(rejectPlatform, 'reject', by); } catch (e) { /* schon entschieden */ } }
  return out;
}

const view = r => ({ id: r.id, filename: r.filename, source: r.source, role: r.role, uploadedBy: r.uploadedBy ? r.uploadedBy.name || null : null, status: r.status, classification: r.classification, target: r.target, error: r.error, summary: r.summary || null, splitCheck: r.splitCheck || undefined, createdAt: r.createdAt, routedAt: r.routedAt || null, approvedAt: r.approvedAt || null, collector: r.collector || undefined, autoBook: r.autoBook || undefined, receiptIndex: r.receiptIndex || undefined,
  bank: r.bank ? { bankName: r.bank.bankName, periodFrom: r.bank.periodFrom, periodTo: r.bank.periodTo, balanceCheck: r.bank.balanceCheck, transactions: (r.bank.transactions || []).slice(0, 200) } : undefined });

// Telegram-Texte: Partner bekommt NIE Details (nur «angekommen»), Inhaber bekommt Typ/Ziel
const TYPE_AR = { PURCHASE_INVOICE: 'فاتورة شراء', EXPENSE: 'مصروف', PLATFORM_STATEMENT: 'كشف منصة', BANK_STATEMENT: 'كشف بنك', UNKNOWN: 'نوع مو واضح' };
const CAT_AR = { RENT: 'إيجار', ENERGY: 'كهربا/غاز/مي', TELECOM: 'تلفون/إنترنت', INSURANCE: 'تأمين', VEHICLE: 'سيارة', MARKETING: 'تسويق', EQUIPMENT_SMALL: 'صيانة/معدات', BANK_FEES: 'بنك', FEES: 'رسوم ودوائر رسمية', OTHER: 'متفرقات' };
function receivedText(role, ids) {
  if (role !== 'OWNER') return '📥 وصل للمراجعة ✅';
  return `📥 وصل الملف (${ids.map(x => x.slice(-6)).join(', ')}). عم صنّفو — رح قلّك لوين راح.`;
}
function ownerRoutedText(rec) {
  const c = rec.classification || {}, who = rec.uploadedBy && rec.uploadedBy.name ? ' من ' + rec.uploadedBy.name : '';
  const head = `🧾 مستند${who}: ${rec.filename}`;
  if (rec.autoBook && rec.autoBook.ok) { const s = rec.summary || {}; return `${head}\n🤖 انحجزت أوتوماتيك بعد 3 فحوصات (${[s.supplierName, s.invoiceNumber, s.totalAmount != null ? s.totalAmount + ' €' : ''].filter(Boolean).join(' · ')}).\n👀 لسا بدها فحص شخصي منك — بتلاقيها بالمحاسبة عليها إشارة 🤖.`; }
  if (rec.autoBook && !rec.autoBook.ok) return `${head}\n⚠️ ما انحجزت أوتوماتيك (${rec.autoBook.reason}) — بانتظارك بـ «المستندات الواردة».`;
  if (rec.status === 'NEEDS_TYPE') return `${head}\n❓ ما عرفت نوعو — افتح «المستندات الواردة» بالمحاسبة واختار النوع.`;
  if (rec.status === 'FAILED') return `${head}\n⚠️ ما زبطت القراءة (${rec.error || '?'}) — الملف محفوظ بـ «المستندات الواردة».`;
  if (rec.status === 'DUPLICATE') return `${head}\n↩️ هالكشف محفوظ من قبل.`;
  if (rec.status === 'SPLIT' && rec.summary && Array.isArray(rec.summary.receipts)) return `${head}\n✂️ عالورقة ${rec.summary.receipts.length} إيصالات: ${rec.summary.receipts.map(x => [x.supplierName, x.totalAmount != null ? x.totalAmount + ' €' : ''].filter(Boolean).join(' ')).join(' · ')} — كل واحد صار مسودة لحالو.`;
  if (rec.status === 'SPLIT') return `${head}\n✂️ فيه ${(rec.summary && rec.summary.parts) || 'كذا'} مستندات بنفس الملف — انقسم لملفات منفصلة، وكل وحدة عم تنقرا لحالها.`;
  if (rec.status === 'MERGED') { const p = (rec.summary && rec.summary.pages) || {}; return `${head}\n🔗 صفحة تابعة لفاتورة موجودة — انضمّت إلها${p.count ? ` (${p.files} من ${p.count} صفحات)` : ''}.`; }
  if (rec.status === 'FILED') { const s = rec.summary || {}; return `${head}\n📎 ${s.documentKind === 'ORDER_CONFIRMATION' ? 'إشعار طلب' : s.documentKind === 'PAYMENT_SLIP' ? 'إيصال دفع بالكرت (Kundenbeleg)' : 'ورقة توصيل (Lieferschein)'} — انحفظت كمرجع بس، مش فاتورة، فما بتدخل بالمصاريف${s.linkedInvoiceNumber ? `\n🔗 تابعة للفاتورة المجمّعة ${s.linkedInvoiceNumber}` : ''}.`; }
  const dupWarn = rec.summary && rec.summary.duplicates ? `\n⚠️ ممكن تكون مكررة مع: ${rec.summary.duplicates.map(x => x.invoiceNumber || '?').join(', ')}` : '';
  const what = TYPE_AR[c.type] + (c.type === 'EXPENSE' && c.category ? ' · ' + (CAT_AR[c.category] || c.category) : '') + (c.platform ? ' · ' + c.platform : '');
  return `${head}\n➡️ ${what} (${Math.round((c.confidence || 0) * 100)}%)${rec.error ? '\n⚠️ القراءة ناقصة — راجعها' : ''}${dupWarn}\nبانتظار موافقتك بـ «المستندات الواردة».`;
}

// KI-Erkennung (kurz, günstiges Modell): nur Art des Belegs, keine Zahlen
const CLASSIFY_SCHEMA = { type: 'object', properties: {
  docType: { type: 'string', enum: [...TYPES, 'OTHER'] }, platform: { type: ['string', 'null'], enum: [...PLATFORMS, null] },
  expenseCategory: { type: ['string', 'null'], enum: [...EXPENSE_CATS, null] }, supplierName: { type: ['string', 'null'] },
  confidence: { type: 'number' }, reason: { type: ['string', 'null'] }, receiptCount: { type: ['integer', 'null'] } }, required: ['docType', 'confidence'] };
const CLASSIFY_PROMPT = 'Du sortierst Belege eines Restaurants in Deutschland. Bestimme NUR die Art des Dokuments:\n'
  + 'PURCHASE_INVOICE = Einkaufsrechnung für Waren (Lebensmittel, Getränke, Verpackung, Reinigung) von einem Lieferanten — auch Sammelrechnung, Lieferschein oder Bestellnachweis eines Großhändlers. Artikel mit Markennamen (z. B. «LANCH», «Loco Chicken») auf einem Großhändler-Beleg (z. B. The Pool / Chefs Culinar) sind Wareneinkauf, KEINE Plattform-Abrechnung.\n'
  + 'EXPENSE = Rechnung für Betriebskosten: Miete, Strom, Gas, Wasser, Internet/Telefon, Versicherung, Wartung/Reparatur, Werbung, Fahrzeug, Bankgebühren — auch Gebühren-/Abgabenbescheide von Behörden (Stadt, Gemeinde, Finanzamt, Gewerbeamt, Ordnungsamt): dann expenseCategory = FEES.\n'
  + 'PLATFORM_STATEMENT = Abrechnung/Auszahlung/Provisionsrechnung eines Lieferportals (Lieferando/Takeaway, Uber Eats, Wolt, Sides/Loco, Lanch, Just Virtual).\n'
  + 'Gutschriften an das Restaurant (z. B. Altfett-Abholung mit Vergütung, Gutschrift eines Lieferanten) = PURCHASE_INVOICE (die Art «Gutschrift» erkennt das Lesen).\n'
  + 'BANK_STATEMENT = Kontoauszug / Umsatzliste einer Bank.\nOTHER = etwas anderes, z. B. private Briefe, Genehmigungen/Bescheide ohne Zahlungsaufforderung, Werbung, Verträge.\n'
  + 'receiptCount = Anzahl getrennter Belege/Kassenbons auf dem Dokument (z. B. 3, wenn drei Kassenzettel nebeneinander gescannt sind — auch zwei Bons desselben Geschäfts oder Bon + Kartenzahlungsbeleg zählen einzeln; sonst 1). Zähle jeden Zettel mit eigenem Kopf/eigener Summe. Bei mehreren Bons supplierName = alle Geschäfte mit « / » getrennt.\n'
  + 'confidence 0..1 ehrlich angeben. Erfinde nichts. Rufe das Tool classify_document genau einmal auf.';
// Belegart mit Gemini (gleiche Schlüssel-Reihenfolge wie beim Lesen: gratis zuerst, bezahlt zuletzt). Gemini-Schema kennt kein «null» im enum → nullable.
const GEMINI_CLASSIFY_SCHEMA = { type: 'object', properties: {
  docType: { type: 'string', enum: [...TYPES, 'OTHER'] }, platform: { type: 'string', nullable: true, enum: [...PLATFORMS] },
  expenseCategory: { type: 'string', nullable: true, enum: [...EXPENSE_CATS] }, supplierName: { type: 'string', nullable: true },
  confidence: { type: 'number' }, reason: { type: 'string', nullable: true }, receiptCount: { type: 'integer', nullable: true } }, required: ['docType', 'confidence'] };
async function classifyWithGemini(b64, mime, filename, { gemini = require('./invoice-extraction-provider.js').geminiJson } = {}) {
  try {
    return await gemini({ prompt: CLASSIFY_PROMPT.replace('Rufe das Tool classify_document genau einmal auf.', 'Antworte nur mit JSON gemäß Schema.') + '\nDateiname: ' + str(filename).slice(0, 120),
      files: [b64], mimeTypes: [mime], schema: GEMINI_CLASSIFY_SCHEMA });
  } catch (e) { throw Object.assign(new Error('Gemini: ' + str(e && e.message).slice(0, 120)), { code: e && e.status ? 'CLASSIFY_GEMINI_' + e.status : (e && e.code) || 'CLASSIFY_GEMINI_FAILED' }); }
}
// Wer erkennt die Belegart? Gemini, sobald ein Gemini-Schlüssel da ist (Wunsch: kein Claude bei Belegen); sonst Claude.
const classifyAuto = (b64, mime, filename, env = process.env) => (str(env.GEMINI_API_KEY).trim() && str(env.NARA_INVOICE_PROVIDER).toLowerCase() !== 'claude') ? classifyWithGemini(b64, mime, filename) : classifyWithClaude(b64, mime, filename, { env });
async function classifyWithClaude(b64, mime, filename, { env = process.env, fetchImpl = fetch } = {}) {
  const key = str(env.ANTHROPIC_API_KEY).trim(); if (!key) return null;
  const model = str(env.NARA_ROUTER_MODEL) || 'claude-haiku-5-5';
  const file = mime === 'application/pdf' ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: b64 } } : { type: 'image', source: { type: 'base64', media_type: mime, data: b64 } };
  const body = { model, max_tokens: 400, tools: [{ name: 'classify_document', description: 'Art des Belegs.', input_schema: CLASSIFY_SCHEMA }], tool_choice: { type: 'tool', name: 'classify_document' },
    messages: [{ role: 'user', content: [file, { type: 'text', text: CLASSIFY_PROMPT + '\nDateiname: ' + str(filename).slice(0, 120) }] }] };
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 60000);
  try {
    const r = await fetchImpl(str(env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com').replace(/\/+$/, '') + '/v1/messages', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' }, body: JSON.stringify(body), signal: ctl.signal });
    const j = await r.json().catch(() => null);
    if (!r.ok) throw Object.assign(new Error('Claude HTTP ' + r.status), { code: 'CLASSIFY_HTTP_' + r.status });
    const block = ((j && j.content) || []).find(b => b.type === 'tool_use' && b.name === 'classify_document');
    return block ? block.input : null;
  } finally { clearTimeout(timer); }
}

module.exports = { checkAmounts, vatFromLines, vatFromBreakdown, isoDay, plausibleDay, yearFix, repairDraftDates, pdfPageCount,segmentWithGemini, pageInfoFor,findPageMate, classifyWithClaude, classifyWithGemini, classifyAuto, TYPES, EXPENSE_CATS, PLATFORMS, MAX_FILES, MIN_CONFIDENCE, classifyByRules, normalizeAi, decide, refineInvoiceType, parseBankCsv, draftInvoice, approveInvoiceDraft, accept, kick, processOne, approve, autoBook, markReviewed, AUTO_CHECKS, retype, reread, multiReceipt, receiptCls, dismiss, view, receivedText, ownerRoutedText, platformOf, expenseOf, DOC_KINDS, docKindOf, findDuplicates, sameSupplier };
