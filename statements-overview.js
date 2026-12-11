'use strict';
// statements-overview.js — «Alle Abrechnungen» (statements.html): Plattform-Abrechnungen + Kontoauszüge nach Monat, mit Originaldatei.
// Zeigt auch fehlende Zeiträume je Plattform. Nur Lesen — hier wird nichts gespeichert oder gebucht.
const fs = require('node:fs'), path = require('node:path');
const { sameStatement } = require('./platform-ingest.js');

const DAY = 86400000;
const COVERS = ['SETTLEMENT', 'COMMISSION_INVOICE', 'MONTHLY_SUMMARY']; // wie euer-draft.js: nur diese Arten decken Tage ab
const STALE_DAYS = 60; // so lange nichts mehr gekommen → Plattform ruht (Hinweis statt rote Wochen ohne Ende)
const GRACE = { JUST_VIRTUAL: 10 }; // kommt montags, 9 Tage nach Wochenende (E-Mails KW 46-48/2026)
const TYPES = { '.pdf': 'application/pdf', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.csv': 'text/plain; charset=utf-8' };

const str = v => (v == null ? '' : String(v));
const num = d => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str(d)); if (!m) return null; const t = Date.UTC(+m[1], +m[2] - 1, +m[3]); return new Date(t).toISOString().slice(0, 10) === d ? t / DAY : null; };
const iso = n => new Date(n * DAY).toISOString().slice(0, 10);
const span = x => { const a = num(x.periodFrom) ?? num(x.periodTo), b = num(x.periodTo); return a != null && b != null && a <= b && b - a < 400 ? [a, b] : null; };
// alle Monate, die ein Zeitraum berührt (eine Woche 29.11.–05.12. steht in beiden)
function monthsOf(a, b) { const out = []; for (let n = a; n <= b; n++) { const m = iso(n).slice(0, 7); if (out[out.length - 1] !== m) out.push(m); } return out; }
const monthOfStamp = s => { const m = /^\d{4}-\d{2}/.exec(str(s)); return m ? m[0] : null; };

// ---------- Dateien ----------
// Von Hand gespeicherte Abrechnung ohne Datei-Verweis: das Original liegt oft noch im Plattform-Eingang (KI konnte es nicht lesen).
// Zuordnung nur über die Rechnungsnummer im Dateinamen (LANCH: Periode + Art) und nur, wenn genau EINE Datei passt — sonst lieber keine.
const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function nameTest(st) {
  const no = str(st.invoiceNumber).trim();
  if (st.platform === 'LANCH') { const m = /^67_(\d{2}-\d{2}-\d)(G|R)(?:-|$)/.exec(no); return m ? new RegExp('^LANCH_' + (m[2] === 'G' ? 'Gutschrift' : 'Rechnung') + '_' + m[1] + '\\.', 'i') : null; }
  return /^\d{6,}$/.test(no) ? new RegExp('(?:^|\\D)' + escRe(no) + '(?:\\D|$)') : null;
}
function inboxFileFor(st, inbox) {
  const usable = inbox.filter(x => x.file && x.status !== 'REJECTED' && x.platform === st.platform);
  // Beim Hochladen gelesen und als genau diese Abrechnung erkannt (DUPLICATE) → sicherster Treffer, auch ohne Nummer im Dateinamen (Uber)
  const known = usable.filter(x => st.id && (x.items || []).some(i => i.duplicateOf === st.id)), re = nameTest(st);
  const hits = known.length ? known : re ? usable.filter(x => re.test(str(x.filename))) : [];
  return new Set(hits.map(x => x.sha256 || x.id)).size === 1 ? hits[0].file : null;
}
// Uber-Woche ohne eigene Datei: sie steht als Seite im Monatsbericht des Monats, in dem ausgezahlt wurde (Tag nach Wochenende, 26.10.-01.11. -> November)
function uberMonthOf(data, st) {
  const end = num(st.periodTo); if (st.platform !== 'UBER_EATS' || st.documentKind !== 'SETTLEMENT' || end == null) return null;
  const m = iso(end + 1).slice(0, 7);
  return (data.platformStatements || []).find(x => x.platform === 'UBER_EATS' && x.documentKind === 'MONTHLY_SUMMARY' && x.periodFrom === m + '-01' && str(x.periodTo).slice(0, 7) === m && filesOf(data, x.id).length) || null;
}
function filesOf(data, id) {
  const inbox = data.platformInbox || [], docs = data.documents || [];
  const st = (data.platformStatements || []).find(x => x.id === id);
  if (st) {
    if (st.documentFile) return [st.documentFile];
    const rec = st.documentId && inbox.find(x => x.id === st.documentId); if (rec && rec.file) return [rec.file];
    const doc = st.documentId && docs.find(x => x.id === st.documentId && x.type === 'PLATFORM_STATEMENT'); if (doc && (doc.pageFiles || []).length) return doc.pageFiles;
    const found = st.documentId ? null : inboxFileFor(st, inbox); if (found) return [found];
    const month = uberMonthOf(data, st); return month ? filesOf(data, month.id) : [];
  }
  const pin = inbox.find(x => x.id === id); if (pin) return pin.file ? [pin.file] : [];
  const bank = docs.find(x => x.id === id && x.type === 'BANK_STATEMENT'); return (bank && bank.pageFiles) || [];
}
function resolve(rel, docsDir) {
  const base = path.resolve(docsDir), abs = path.resolve(base, str(rel));
  if (!rel || !abs.startsWith(base + path.sep) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) return null;
  const type = TYPES[path.extname(abs).toLowerCase()]; return type ? { abs, type, name: path.basename(abs) } : null;
}
// Originaldatei einer Abrechnung / eines Kontoauszugs — nie andere Belege, nie außerhalb von documents/
const fileFor = (data, id, docsDir, page = 1) => resolve(filesOf(data, str(id))[Math.max(1, Math.floor(Number(page)) || 1) - 1], docsDir);

// ---------- Fehlende Zeiträume je Plattform ----------
function gaps(list, today) {
  const spans = list.filter(x => COVERS.includes(x.documentKind)).map(x => ({ s: span(x), kind: x.documentKind })).filter(x => x.s);
  if (!spans.length) return { missing: [], next: null, staleSince: null };
  const covered = new Set(); for (const { s } of spans) for (let n = s[0]; n <= s[1]; n++) covered.add(n);
  const first = Math.min(...spans.map(x => x.s[0])), last = Math.max(...spans.map(x => x.s[1])), now = num(today), missing = [];
  for (let n = first; n <= last; n++) if (!covered.has(n)) { let e = n; while (!covered.has(e + 1)) e++; missing.push({ from: iso(n), to: iso(e) }); n = e; }
  if (now - last > STALE_DAYS) return { missing, next: null, staleSince: iso(last) };
  // Nach der letzten Abrechnung: im üblichen Takt (Woche, halber Monat …) weiterzählen. Rot erst, wenn sie da sein müsste.
  const lens = spans.filter(x => x.kind !== 'MONTHLY_SUMMARY').map(x => x.s[1] - x.s[0] + 1).sort((a, b) => a - b);
  const len = Math.max(7, lens.length ? lens[Math.floor(lens.length / 2)] : 30), grace = GRACE[list[0].platform] || (len <= 7 ? 5 : 10);
  let next = null;
  for (let a = last + 1; a <= now; a += len) {
    const b = a + len - 1;
    if (b + grace <= now) missing.push({ from: iso(a), to: iso(b) }); else { next = { from: iso(a), to: iso(b), expectedBy: iso(b + grace) }; break; }
  }
  return { missing, next, staleSince: null };
}

// ---------- Übersicht ----------
function build(data, { today, docsDir = null } = {}) {
  const months = new Map();
  const month = m => { if (!months.has(m)) months.set(m, { month: m, platforms: new Map(), bank: { statements: [], auto: new Map() } }); return months.get(m); };
  const plat = (m, p) => { const M = month(m); if (!M.platforms.has(p)) M.platforms.set(p, { platform: p, statements: [], missing: [], next: null }); return M.platforms.get(p); };
  const pages = id => filesOf(data, id).filter(f => !docsDir || resolve(f, docsDir)).length;

  // Plattformen: gespeicherte + noch auf Freigabe wartende
  const saved = (data.platformStatements || []).slice().sort((a, b) => str(a.createdAt).localeCompare(str(b.createdAt)));
  const row = (s, extra) => {
    const sp = span(s), fees = s.commissionGrossCents == null && s.otherFeesCents == null ? null : (s.commissionGrossCents || 0) + (s.otherFeesCents || 0);
    const ms = sp ? monthsOf(...sp) : [monthOfStamp(s.documentDate) || monthOfStamp(extra.createdAt)].filter(Boolean);
    const r = { id: extra.id, kind: s.documentKind || 'OTHER', number: s.invoiceNumber || null, from: s.periodFrom || null, to: s.periodTo || null, date: s.documentDate || null,
      grossCents: s.grossCents ?? null, feesCents: fees, payoutCents: s.payoutCents ?? null, pages: pages(extra.id), twoMonths: ms.length > 1, duplicate: !!extra.duplicate, pending: !!extra.pending };
    for (const m of ms) plat(m, s.platform || 'OTHER').statements.push(r);
  };
  saved.forEach((s, i) => row(s, { id: s.id, createdAt: s.createdAt, duplicate: saved.slice(0, i).some(x => sameStatement(x, s)) }));
  const waiting = [];
  for (const rec of data.platformInbox || []) if (rec.status === 'PENDING_APPROVAL') for (const it of rec.items || []) if (it.statement && !it.duplicateOf) { waiting.push(it.statement); row(it.statement, { id: rec.id, createdAt: rec.createdAt, pending: true }); }

  // Fehlende Wochen: was schon im Eingang wartet, gilt nicht als fehlend
  const missing = [], stale = [];
  for (const p of [...new Set([...saved, ...waiting].map(s => s.platform || 'OTHER'))].filter(x => x !== 'OTHER')) {
    const g = gaps([...saved, ...waiting].filter(s => s.platform === p), today);
    for (const x of g.missing) { missing.push({ platform: p, ...x }); for (const m of monthsOf(num(x.from), num(x.to))) plat(m, p).missing.push(x); }
    if (g.next) for (const m of monthsOf(num(g.next.from), num(g.next.to))) if (m <= str(today).slice(0, 7)) plat(m, p).next = g.next;
    if (g.staleSince) stale.push({ platform: p, since: g.staleSince });
  }

  // Bank: hochgeladene Auszüge (mit Datei) + automatisch geholte Buchungen (ohne Datei)
  const txs = (data.bankTransactions || []).filter(x => num(x.date) != null), byDoc = new Map();
  for (const x of txs) if (x.sourceDocumentId) { if (!byDoc.has(x.sourceDocumentId)) byDoc.set(x.sourceDocumentId, []); byDoc.get(x.sourceDocumentId).push(x); }
  const inbox = new Map((data.documentInbox || []).map(x => [x.id, x])), seen = new Set();
  const live = d => { if (d.type !== 'BANK_STATEMENT' || d.superseded) return false; const r = d.routedFrom && inbox.get(d.routedFrom); return !r || (r.status !== 'DISMISSED' && !!r.target && r.target.id === d.id); };
  // Derselbe Auszug zweimal hochgeladen: die leere Kopie (ohne Buchungen) weglassen, wenn die andere Buchungen hat
  const bankKey = d => d.periodFrom && d.periodTo ? [str(d.bankName).toLowerCase(), d.periodFrom, d.periodTo].join('|') : null, nameOf = d => str((d.originalFilenames || [])[0]);
  const liveDocs = (data.documents || []).filter(live), emptyCopy = d => !byDoc.has(d.id) && !!bankKey(d) && !!nameOf(d) && liveDocs.some(o => byDoc.has(o.id) && bankKey(o) === bankKey(d) && nameOf(o) === nameOf(d));
  const bankIds = new Set();
  for (const d of liveDocs.filter(x => !emptyCopy(x)).sort((a, b) => str(a.createdAt).localeCompare(str(b.createdAt)))) {
    const t = byDoc.get(d.id) || [], days = t.map(x => num(x.date)), sp = span(d) || (days.length ? [Math.min(...days), Math.max(...days)] : null);
    const ms = sp ? monthsOf(...sp) : [monthOfStamp(d.createdAt)].filter(Boolean), key = bankKey(d);
    const r = { id: d.id, bankName: d.bankName || null, filename: nameOf(d) || null, from: sp ? iso(sp[0]) : null, to: sp ? iso(sp[1]) : null, count: t.length, pages: pages(d.id), twoMonths: ms.length > 1, duplicate: !!key && seen.has(key) };
    if (key) seen.add(key); bankIds.add(d.id);
    for (const m of ms) month(m).bank.statements.push(r);
  }
  for (const x of txs) {
    if (x.sourceDocumentId && bankIds.has(x.sourceDocumentId)) continue;
    const src = x.source === 'QONTO' ? 'QONTO' : 'OTHER', a = month(x.date.slice(0, 7)).bank.auto;
    if (!a.has(src)) a.set(src, { source: src, count: 0, inCents: 0, outCents: 0 });
    const g = a.get(src), c = Number(x.amountCents) || 0; g.count++; if (c > 0) g.inCents += c; else g.outCents -= c;
  }

  const newest = (a, b) => str(b.to || b.date).localeCompare(str(a.to || a.date)) || str(a.kind).localeCompare(str(b.kind));
  return {
    months: [...months.values()].sort((a, b) => b.month.localeCompare(a.month)).map(m => ({
      month: m.month,
      platforms: [...m.platforms.values()].map(p => ({ ...p, statements: p.statements.slice().sort(newest) })).sort((a, b) => a.platform.localeCompare(b.platform)),
      bank: { statements: m.bank.statements.slice().sort(newest), auto: [...m.bank.auto.values()] },
    })),
    missing: missing.sort((a, b) => b.from.localeCompare(a.from)), stale,
  };
}

module.exports = { build, fileFor, filesOf, gaps, STALE_DAYS };
