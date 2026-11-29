'use strict';
// bank-match.js — اقتراحات مطابقة البنك (قراءة بس). عمر بيضغط ✅ والمطابقة بتنحفظ عن طريق /api/accounting/bank-transactions/match.
//   حركة طالعة (−)  ↔ فاتورة مورّد بنفس المبلغ (±1 سنت)، قريبة بالتاريخ، واسم المورّد/رقم الفاتورة بالوصف بيرفع الثقة
//   حركة داخلة (+) ↔ دفعة منصة (Lieferando/Takeaway/Uber/Sides…) أو فاتورة بيع A4 بنفس المبلغ
// ومنع التكرار عند الاستيراد: نفس التاريخ + نفس المبلغ + نفس الوصف = مكرر.

const str = v => (v == null ? '' : String(v));
const low = v => str(v).toLowerCase();
const DAY = 86400000;
const days = (a, b) => Math.abs(Date.parse(a + 'T12:00:00Z') - Date.parse(b + 'T12:00:00Z')) / DAY;
const invCents = i => { for (const k of ['totalAmountCents', 'totalCents', 'grossAmountCents']) if (i[k] != null && Number.isFinite(Number(i[k]))) return Math.round(Number(i[k])); for (const k of ['totalAmount', 'grossAmount']) if (i[k] != null && Number.isFinite(Number(i[k]))) return Math.round(Number(i[k]) * 100); return null; };
const tokens = s => low(s).normalize('NFKD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9äöüß]+/).filter(w => w.length >= 4 && !['gmbh', 'gbr', 'und', 'ohg', 'rechnung', 'invoice', 'kundennummer', 'lastschrift', 'ueberweisung', 'sepa'].includes(w));

const PLATFORMS = [
  { id: 'LIEFERANDO', re: /lieferando|takeaway|just eat|yd\.? ?yourdelivery|scoober/i },
  { id: 'UBER_EATS', re: /uber/i },
  { id: 'WOLT', re: /wolt/i },
  { id: 'SIDES', re: /sides|loco chicken/i },
  { id: 'LANCH', re: /lanch/i },
];
const PAYROLL = /minijob|knappschaft|lohn|gehalt/i;
// اسم المنصة بالكشف → نفس رموز PLATFORMS (Takeaway = Lieferando، Uber = UBER_EATS، Loco = Sides)
const platformOf = v => { const s = str(v).toUpperCase(); if (/LIEFERANDO|TAKEAWAY|JUST/.test(s)) return 'LIEFERANDO'; if (/UBER/.test(s)) return 'UBER_EATS'; if (/WOLT/.test(s)) return 'WOLT'; if (/SIDES|LOCO/.test(s)) return 'SIDES'; return s; };

//   حركة طالعة كمان: Skonto (لحد 3 %)، تحويل واحد لكذا فاتورة لنفس المورّد، وسحب من المنصة (عمولة/دفعة سالبة)
// Bekannte Schreibweisen im Kontoauszug (Rechnung sagt «Meledi», Bank sagt «MELKAA GmbH»); dazu supplier.aliases / supplier.bankName
const ALIASES = { meledi: ['melkaa'], takeaway: ['lieferando', 'just eat'], metro: ['metro deutschland', 'metro cash'] };
function nameHit(name, supplier, text) {
  const t = low(text).normalize('NFKD').replace(/[̀-ͯ]/g, '');
  const words = [...tokens(name), ...[].concat((supplier && supplier.aliases) || [], (supplier && supplier.bankName) || []).flatMap(tokens)];
  for (const w of [...words]) for (const [k, al] of Object.entries(ALIASES)) if (w.includes(k)) words.push(...al);
  return words.some(w => w && t.includes(w));
}
// 2–3 offene Rechnungen desselben Lieferanten in einer Überweisung (Summe ±1 Cent)
function groups(list, target) {
  const out = [], n = Math.min(list.length, 12);
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
    const s2 = list[a].c + list[b].c; if (Math.abs(s2 - target) <= 1) out.push([list[a], list[b]]);
    for (let c = b + 1; c < n; c++) if (Math.abs(s2 + list[c].c - target) <= 1) out.push([list[a], list[b], list[c]]);
  }
  return out.slice(0, 3);
}

function suggest(data, { maxPerTx = 3, windowDays = 45 } = {}) {
  const sup = new Map((data.suppliers || []).map(s => [str(s.id), s.name]));
  const supObj = new Map((data.suppliers || []).map(s => [str(s.id), s]));
  const invoices = (data.invoices || []).filter(i => !['CANCELLED', 'ARCHIVED_DUPLICATE'].includes(str(i.status).toUpperCase()));
  const used = new Set((data.bankTransactions || []).filter(x => x.status === 'MATCHED' && x.matchedEntityId).flatMap(x => str(x.matchedEntityType) === 'INVOICES' ? str(x.matchedEntityId).split('+').map(id => 'INVOICE:' + id) : [str(x.matchedEntityType) + ':' + str(x.matchedEntityId)]));
  const sales = data.salesInvoices || [];
  const statements = data.platformStatements || [];
  const out = [];
  for (const tx of data.bankTransactions || []) {
    if (tx.status !== 'UNMATCHED') continue;
    const amt = Number(tx.amountCents || 0), text = str(tx.description) + ' ' + str(tx.reference), cands = [];
    if (amt < 0) {
      const pay = -amt, sameSupplier = [];
      for (const i of invoices) {
        const c = invCents(i); if (c == null || c <= 0 || used.has('INVOICE:' + i.id)) continue;
        const d = str(i.invoiceDate || i.createdAt).slice(0, 10), gap = d ? days(d, tx.date) : 999;
        if (gap > windowDays) continue;
        const name = str(i.supplierName || sup.get(str(i.supplierId))), hit = nameHit(name, supObj.get(str(i.supplierId)), text);
        const numHit = !!(i.invoiceNumber && low(text).includes(low(i.invoiceNumber)));
        const draft = str(i.status).toUpperCase() === 'DRAFT', label = [name, i.invoiceNumber].filter(Boolean).join(' · ') + (draft ? ' (Entwurf)' : '');
        if (hit) sameSupplier.push({ i, c, d, numHit });
        if (Math.abs(c - pay) <= 1) {
          let score = 50 - Math.min(30, gap) + (numHit ? 40 : 0) + (hit ? 25 : 0) - (draft ? 10 : 0);
          cands.push({ entityType: 'INVOICE', entityId: i.id, label, date: d, amountCents: c, score });
        } else if ((hit || numHit) && pay < c && pay >= Math.round(c * 0.97)) {
          // Skonto (bis 3 % weniger bezahlt) — nur wenn Lieferant oder Rechnungsnummer im Text steht
          const pct = Math.round((1 - pay / c) * 1000) / 10;
          cands.push({ entityType: 'INVOICE', entityId: i.id, label: label + ' · Skonto ' + pct + ' %', date: d, amountCents: c, score: 40 - Math.min(20, gap) + (numHit ? 30 : 0) + (hit ? 15 : 0) - (draft ? 10 : 0), note: 'SKONTO' });
        }
      }
      // eine Überweisung für mehrere Rechnungen desselben Lieferanten
      if (!cands.some(c => c.score >= 80)) for (const g of groups(sameSupplier, pay)) {
        const ids = g.map(x => x.i.id), name = str(g[0].i.supplierName || sup.get(str(g[0].i.supplierId)));
        cands.push({ entityType: 'INVOICES', entityId: ids.join('+'), label: name + ' · ' + g.length + ' Rechnungen (' + g.map(x => x.i.invoiceNumber || x.i.id).join(', ') + ')', date: g[0].d, amountCents: pay, score: 62 + g.filter(x => x.numHit).length * 10 });
      }
      // Abbuchung durch eine Plattform: negative Auszahlung oder Gebühren laut gespeichertem Kontoauszug
      const pf = PLATFORMS.find(x => x.re.test(text));
      if (pf) {
        let hitStmt = false;
        for (const s of statements) {
          if (platformOf(s.platform) !== pf.id || used.has('PLATFORM_STATEMENT:' + s.id)) continue;
          const fees = Number(s.commissionGrossCents || 0) + Number(s.otherFeesCents || 0), payout = Number(s.payoutCents);
          if (!(Math.abs(payout + pay) <= 1 || (fees > 0 && Math.abs(fees - pay) <= 1))) continue;
          const d = str(s.periodTo || s.periodFrom || s.createdAt).slice(0, 10), gap = d ? days(d, tx.date) : 999; if (gap > windowDays) continue;
          hitStmt = true;
          cands.push({ entityType: 'PLATFORM_STATEMENT', entityId: s.id, label: pf.id + ' Abrechnung ' + [str(s.periodFrom).slice(0, 10), str(s.periodTo).slice(0, 10)].filter(Boolean).join(' – ') + ' · Abbuchung', date: d, amountCents: pay, score: 90 - Math.min(20, Math.floor(gap / 2)) });
        }
        cands.push({ entityType: 'PLATFORM_FEES', entityId: pf.id + ':' + tx.date, label: pf.id + ' Gebühren / Abbuchung', date: tx.date, amountCents: pay, score: hitStmt ? 45 : 60 });
      }
      if (PAYROLL.test(text)) cands.push({ entityType: 'PAYROLL', entityId: 'PAYROLL:' + str(tx.date).slice(0, 7), label: 'Minijob / Lohn ' + str(tx.date).slice(0, 7), date: tx.date, amountCents: -amt, score: 45 });
    } else if (amt > 0) {
      const p = PLATFORMS.find(x => x.re.test(text));
      // دفعة منصة: أول شي منطابقها مع الكشف المحفوظ (نفس مبلغ الـ payout ±1 سنت، قريب من نهاية فترة الكشف) — هيك الثقة عالية
      let stmtHit = false;
      if (p) for (const s of statements) {
        if (platformOf(s.platform) !== p.id || s.payoutCents == null || Math.abs(Number(s.payoutCents) - amt) > 1 || used.has('PLATFORM_STATEMENT:' + s.id)) continue;
        const d = str(s.periodTo || s.periodFrom || s.createdAt).slice(0, 10), gap = d ? days(d, tx.date) : 999;
        if (gap > windowDays) continue;
        stmtHit = true;
        const period = [str(s.periodFrom).slice(0, 10), str(s.periodTo).slice(0, 10)].filter(Boolean).join(' – ');
        cands.push({ entityType: 'PLATFORM_STATEMENT', entityId: s.id, label: p.id + ' Abrechnung' + (period ? ' ' + period : '') + ' · Auszahlung', date: d, amountCents: Number(s.payoutCents), score: 92 - Math.min(20, Math.floor(gap / 2)) });
      }
      if (p) cands.push({ entityType: 'PLATFORM_PAYOUT', entityId: p.id + ':' + tx.date, label: p.id + ' Auszahlung', date: tx.date, amountCents: amt, score: stmtHit ? 50 : 70 });
      for (const s of sales) {
        const c = Number(s.totalCents ?? s.grossCents ?? 0); if (!c || Math.abs(c - amt) > 1 || used.has('SALES_INVOICE:' + s.id)) continue;
        const d = str(s.issuedAt || s.createdAt).slice(0, 10), gap = d ? days(d, tx.date) : 999; if (gap > windowDays) continue;
        let score = 45 - Math.min(30, gap); if (s.number && low(text).includes(low(s.number))) score += 40;
        cands.push({ entityType: 'SALES_INVOICE', entityId: s.id, label: 'Rechnung ' + str(s.number || s.id), date: d, amountCents: c, score });
      }
    }
    if (cands.length) {
      const sorted = cands.sort((a, b) => b.score - a.score).slice(0, maxPerTx).map(c => ({ ...c, confidence: c.score >= 80 ? 'high' : c.score >= 55 ? 'medium' : 'low' }));
      // «أكيد» بس إذا في فائز واضح: اقتراحين قريبين من بعض (فرق < 10) = مش أكيد، بيضل للمراجعة
      if (sorted[1] && sorted[0].confidence === 'high' && sorted[0].score - sorted[1].score < 10) sorted[0].confidence = 'medium';
      out.push({ transactionId: tx.id, date: tx.date, amountCents: amt, description: tx.description || '', candidates: sorted });
    }
  }
  return out;
}

const txKey = x => [str(x.date).slice(0, 10), Math.round(Number(x.amountCents || 0)), low(x.description).replace(/\s+/g, ' ').trim()].join('|');
function markDuplicates(existing, incoming) {
  const have = new Set((existing || []).map(txKey)), seen = new Set();
  return (incoming || []).map(x => { const k = txKey(x), dup = have.has(k) || seen.has(k); seen.add(k); return { ...x, duplicate: dup }; });
}

module.exports = { suggest, markDuplicates, txKey };
