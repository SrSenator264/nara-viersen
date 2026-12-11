// month-summary.js — «📊 Monatsübersicht» auf reports.html: ordnet die Zahlen des GuV-Berichts (/api/reports/profit-loss) nur um.
// Kein eigener Rechenweg: Einnahmen je Kanal (größte zuerst, Kasse zuletzt), Ausgaben je Kategorie (größte zuerst, kleine Posten
// unter SMALL_CENTS + «Sonstiges» zusammen), Gewinn, Anteil Plattform-Gebühren / Ware am Umsatz, USt (zahlen oder zurück).
// Browser: window.MonthSummary · Node (Tests): module.exports
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api; else root.MonthSummary = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const SMALL_CENTS = 10000; // unter 100 € → Zeile «Sonstiges»
  const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const pct = (part, whole) => (whole > 0 ? Math.round(part / whole * 100) : null);

  function build(r) {
    if (!r || typeof r !== 'object') return null;
    const inc = r.income || {}, ex = r.expenses || {}, counts = r.counts || {};
    // Einnahmen: Plattformen nach Betrag, dann manuell / Gutschriften, Kasse ganz unten
    const income = Object.entries(inc.byPlatform || {}).map(([key, c]) => ({ key, kind: 'PLATFORM', cents: num(c) }))
      .filter(x => x.cents !== 0).sort((a, b) => b.cents - a.cents);
    if (num(inc.manualCents)) income.push({ key: 'MANUAL', kind: 'MANUAL', cents: num(inc.manualCents) });
    if (num(inc.creditNotesCents)) income.push({ key: 'CREDITS', kind: 'CREDITS', cents: num(inc.creditNotesCents) });
    if (num(inc.ownCents)) income.push({ key: 'OWN', kind: 'OWN', cents: num(inc.ownCents) });
    const incomeTotal = num(inc.totalCents);
    // Ausgaben: jede Kategorie ab 100 €, größte zuerst; «OTHER» und kleine Posten → eine Zeile «Sonstiges» am Ende
    const cats = Object.keys(ex).filter(k => k !== 'totalCents');
    let smallCents = 0;
    const expenses = [];
    for (const k of cats) {
      const c = num(ex[k]); if (!c) continue;
      if (k === 'OTHER' || Math.abs(c) < SMALL_CENTS) smallCents += c; else expenses.push({ key: k, cents: c });
    }
    expenses.sort((a, b) => b.cents - a.cents);
    if (smallCents) expenses.push({ key: 'SMALL', cents: smallCents });
    const expensesTotal = num(ex.totalCents);
    const vat = r.vat ? { cents: Math.abs(num(r.vat.payableCents)), direction: num(r.vat.payableCents) < 0 ? 'REFUND' : num(r.vat.payableCents) > 0 ? 'PAY' : 'ZERO',
      outputCents: num(r.vat.outputCents), inputCents: num(r.vat.inputCents) } : null;
    const orders = num(counts.platformOrders) + num(counts.ownSales);
    return {
      from: r.from || null, to: r.to || null,
      income, incomeTotal, orders,
      expenses, expensesTotal,
      profitCents: num(r.profitCents),
      feesPct: pct(num(ex.PLATFORM_FEES), incomeTotal), goodsPct: pct(num(ex.GOODS), incomeTotal),
      vat, warnings: Array.isArray(r.warnings) ? r.warnings.slice() : [],
      // Gegenprobe: Zeilen = Summen des Berichts
      ok: Math.abs(income.reduce((s, x) => s + x.cents, 0) - incomeTotal) <= 1 && Math.abs(expenses.reduce((s, x) => s + x.cents, 0) - expensesTotal) <= 1,
    };
  }
  return { build, SMALL_CENTS };
});
