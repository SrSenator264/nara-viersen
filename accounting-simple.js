'use strict';
/* الحسابات ببساطة: 3 أرقام (بعنا · صرفنا · ضلّ معنا) + تنبيهات حمرا + ملف للمحاسب.
   قراءة بس — الأرقام من الحساب الموجود (/api/reports/profit-loss = نفس منطق EÜR) والتقفيلات (/api/day-closing/*).
   الشاشة بلغة الموظف (de/ar/en)، ملف المحاسب دايماً ألماني. */
(() => {
 // ───────── منطق بحت (بينفحص بـ node) ─────────
 const eur = c => { const v = Math.round(c || 0), a = Math.abs(v); return (v < 0 ? '-' : '') + String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + String(a % 100).padStart(2, '0') + ' €'; };
 const addDays = (day, n) => { const t = new Date(day + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
 function range(period, today) {
  if (period === 'week') return { from: addDays(today, -6), to: today };
  if (period === 'month') return { from: today.slice(0, 8) + '01', to: today };
  return { from: today, to: today };
 }
 const inRange = (day, r) => day >= r.from && day <= r.to;
 // فرق البطاقات من ملاحظة التقفيلة (معالج التقفيلة بيكتب "Kartenterminal … / Differenz …")
 function cardDiff(note) {
  const m = String(note || '').match(/Kartenterminal[^|]*?Differenz (-?[\d.]+,\d{2}) €/);
  return m ? Number(m[1].replace(/\./g, '').replace(',', '.')) * 100 : 0;
 }
 const STORNO_LIMIT = 3;
 // records: تقفيلات كاملة (من /api/day-closing/record). missed: أيام ما انقفلت.
 function alerts(records, missed = []) {
  const out = [];
  for (const r of records) {
   const R = r.report || {}, cash = R.cash || {}, note = (r.count && r.count.note) || '';
   if (cash.differenceCents) out.push({ kind: 'cash', day: r.day, number: r.number, cents: cash.differenceCents, note });
   const cd = Math.round(cardDiff(note)); if (cd) out.push({ kind: 'card', day: r.day, number: r.number, cents: cd, note });
   const st = ((R.storno && R.storno.count) || 0) + ((R.cancelled && R.cancelled.count) || 0);
   if (st >= STORNO_LIMIT) out.push({ kind: 'storno', day: r.day, number: r.number, n: st });
  }
  for (const d of missed) out.push({ kind: 'missed', day: d });
  return out.sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
 }
 function summary(pl) {
  const sold = (pl && pl.income && pl.income.totalCents) || 0, spent = (pl && pl.expenses && pl.expenses.totalCents) || 0;
  return { sold, spent, left: pl && pl.profitCents != null ? pl.profitCents : sold - spent };
 }
 // ملف للمحاسب: ; وفاصلة عشرية (Excel الألماني)، ألماني دايماً
 function csv({ from, to, pl, records }) {
  const num = c => ((c || 0) / 100).toFixed(2).replace('.', ',');
  const q = s => { s = String(s == null ? '' : s); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const dmy = d => d.slice(8) + '.' + d.slice(5, 7) + '.' + d.slice(0, 4);
  const s = summary(pl), L = [];
  L.push(['Zeitraum', dmy(from) + ' – ' + dmy(to)].join(';'), '');
  L.push(['Einnahmen netto (EÜR)', num(s.sold)].join(';'), ['Ausgaben netto (EÜR)', num(s.spent)].join(';'), ['Ergebnis', num(s.left)].join(';'), '');
  L.push(['Datum', 'Abschluss-Nr.', 'Umsatz brutto', 'Bar', 'Karte', 'Kassendifferenz', 'Stornos', 'Notiz'].join(';'));
  for (const r of [...records].sort((a, b) => (a.day < b.day ? -1 : 1))) {
   const R = r.report || {}, v = R.revenue || {};
   L.push([dmy(r.day), r.number, num(R.net && R.net.grossCents), num(v.cashCents), num(v.cardCents), num(R.cash && R.cash.differenceCents), ((R.storno && R.storno.count) || 0) + ((R.cancelled && R.cancelled.count) || 0), q((r.count && r.count.note) || '')].join(';'));
  }
  return '﻿' + L.join('\r\n') + '\r\n';
 }

 const T = {
  de: {
   title: 'Flamo · Zahlen auf einen Blick', h1: 'Zahlen auf einen Blick', back: 'Buchhaltung (Details)', loading: 'Lädt …',
   today: 'Heute', week: 'Letzte 7 Tage', month: 'Dieser Monat',
   sold: 'Verkauft', soldHint: 'netto, ohne MwSt., mit Plattformen', spent: 'Ausgegeben', spentHint: 'netto, aus Rechnungen & Kassenbuch', left: 'Bleibt übrig', leftHint: 'vor Einkommensteuer',
   alerts: 'Achtung', none: 'Alles in Ordnung 👍', days: 'Tagesabschlüsse', noDays: 'Noch kein Tagesabschluss in diesem Zeitraum.',
   aCash: (d, n) => `Kassendifferenz ${d} (${n})`, aCard: (d, n) => `Kartendifferenz ${d} (${n})`, aStorno: (k, n) => `${k} Stornos an einem Tag (${n})`, aMissed: 'Tag nicht abgeschlossen',
   closeNow: 'Jetzt abschließen', csv: '📥 Datei für Steuerberater (CSV)', ok: 'stimmt', diff: 'Differenz', err: 'Fehler – bitte nochmal versuchen.', forbidden: 'Keine Berechtigung.',
  },
  ar: {
   title: 'Flamo · الحسابات ببساطة', h1: 'الحسابات ببساطة', back: 'المحاسبة (تفاصيل)', loading: 'عم يحمّل …',
   today: 'اليوم', week: 'آخر 7 أيام', month: 'هالشهر',
   sold: 'بعنا', soldHint: 'صافي بدون ضريبة، مع المنصات', spent: 'صرفنا', spentHint: 'صافي، من الفواتير ودفتر الصندوق', left: 'ضلّ معنا', leftHint: 'قبل ضريبة الدخل',
   alerts: 'انتبه', none: 'كل شي تمام 👍', days: 'التقفيلات', noDays: 'ما في تقفيلة بهالفترة لسا.',
   aCash: (d, n) => `فرق بالصندوق ${d} (${n})`, aCard: (d, n) => `فرق بالبطاقات ${d} (${n})`, aStorno: (k, n) => `${k} إلغاءات بيوم واحد (${n})`, aMissed: 'يوم ما تسكّر',
   closeNow: 'سكّره هلّق', csv: '📥 ملف للمحاسب (CSV)', ok: 'مظبوط', diff: 'فرق', err: 'صار خطأ، جرّب كمان مرّة.', forbidden: 'ما عندك صلاحية.',
  },
  en: {
   title: 'Flamo · Numbers at a glance', h1: 'Numbers at a glance', back: 'Accounting (details)', loading: 'Loading …',
   today: 'Today', week: 'Last 7 days', month: 'This month',
   sold: 'Sold', soldHint: 'net, without VAT, incl. platforms', spent: 'Spent', spentHint: 'net, from invoices & cash book', left: 'Left over', leftHint: 'before income tax',
   alerts: 'Attention', none: 'All good 👍', days: 'Daily closings', noDays: 'No daily closing in this period yet.',
   aCash: (d, n) => `Till difference ${d} (${n})`, aCard: (d, n) => `Card difference ${d} (${n})`, aStorno: (k, n) => `${k} cancellations in one day (${n})`, aMissed: 'Day not closed',
   closeNow: 'Close it now', csv: '📥 File for the accountant (CSV)', ok: 'correct', diff: 'difference', err: 'Error – please try again.', forbidden: 'No permission.',
  },
 };
 const LOGIC = { eur, addDays, range, cardDiff, alerts, summary, csv, T, STORNO_LIMIT };
 if (typeof module !== 'undefined' && module.exports) module.exports = LOGIC;
 if (typeof document === 'undefined') return;
 window.FLAMO_ACCOUNTING_SIMPLE = LOGIC;

 // ───────── الواجهة ─────────
 const lang = () => { try { const l = window.NARA_LANG ? window.NARA_LANG.get() : 'de'; return T[l] ? l : 'de'; } catch (e) { return 'de'; } };
 const tr = k => { const v = T[lang()][k]; return v !== undefined ? v : T.de[k]; };
 const $ = s => document.querySelector(s);
 const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
 const dmy = d => d.slice(8) + '.' + d.slice(5, 7) + '.' + d.slice(0, 4);
 const ico = b => `<svg class="ico" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${b}</svg>`;
 const I = {
  sold: ico('<path d="M6 42h36"/><rect x="10" y="26" width="7" height="16"/><rect x="21" y="16" width="7" height="26"/><rect x="32" y="8" width="7" height="34"/>'),
  spent: ico('<rect x="4" y="20" width="32" height="20" rx="3"/><circle cx="20" cy="30" r="4"/><path d="M34 6h10v10M44 6L30 20"/>'),
  left: ico('<path d="M6 14h32a4 4 0 0 1 4 4v20a4 4 0 0 1-4 4H6z"/><path d="M6 14l26-8v8"/><circle cx="34" cy="28" r="2.5"/>'),
  warn: ico('<path d="M24 5L3 42h42z"/><path d="M24 19v11M24 36v0"/>'), ok: ico('<circle cx="24" cy="24" r="20"/><path d="M14 24l7 7 13-14"/>'),
 };
 const S = { period: 'today', today: '', pl: null, records: [], missed: [], err: '', busy: false, seq: 0 };

 async function api(url) {
  try { const r = await fetch(url, { cache: 'no-store' }); let j = null; try { j = await r.json(); } catch (e) { /* مو JSON */ } return { ok: r.ok, status: r.status, json: j || {} }; }
  catch (e) { return { ok: false, status: 0, json: {} }; }
 }
 async function load() {
  const my = ++S.seq; S.busy = true; S.err = ''; render();
  if (!S.today) { const p = await api('/api/day-closing/preview'); if (!p.ok) return fail(p, my); S.today = p.json.day; S.allMissed = (p.json.status && p.json.status.missedDays) || []; S.todayClosed = !!(p.json.status && p.json.status.closed); }
  const r = range(S.period, S.today);
  const [pl, ls] = await Promise.all([api('/api/reports/profit-loss?from=' + r.from + '&to=' + r.to), api('/api/day-closing/list?limit=500')]);
  if (my !== S.seq) return;
  if (!pl.ok) return fail(pl, my); if (!ls.ok) return fail(ls, my);
  const rows = (ls.json.rows || []).filter(x => x.type === 'CLOSING' && inRange(x.day, r));
  const recs = await Promise.all(rows.map(x => api('/api/day-closing/record?id=' + encodeURIComponent(x.id))));
  if (my !== S.seq) return;
  S.pl = pl.json.report; S.records = recs.filter(x => x.ok && x.json.record).map(x => x.json.record);
  S.missed = (S.allMissed || []).filter(d => inRange(d, r));
  S.range = r; S.busy = false; render();
 }
 function fail(res, my) { if (my !== S.seq) return; S.busy = false; S.err = res.status === 403 || res.status === 401 ? tr('forbidden') : tr('err'); render(); }

 function render() {
  document.title = tr('title'); $('#as-h1').textContent = tr('h1'); $('#as-back').textContent = tr('back');
  const tabs = ['today', 'week', 'month'].map(p => `<button type="button" class="as-tab${S.period === p ? ' on' : ''}" data-period="${p}" data-testid="as-period-${p}">${tr(p)}</button>`).join('');
  let b = `<div class="as-tabs">${tabs}</div>`;
  if (S.err) { $('#as-app').innerHTML = b + `<div class="as-bubble bad" data-testid="as-error">${I.warn}<b>${esc(S.err)}</b></div>`; return; }
  if (!S.pl) { $('#as-app').innerHTML = b + `<p class="as-hint">${tr('loading')}</p>`; return; }
  const s = summary(S.pl);
  const big = (k, cents, cls) => `<section class="as-big ${cls}" data-testid="as-${k}">${I[k]}<span>${tr(k)}</span><b>${eur(cents)}</b><small>${tr(k + 'Hint')}</small></section>`;
  b += `<div class="as-three">${big('sold', s.sold, 'green')}${big('spent', s.spent, 'orange')}${big('left', s.left, s.left < 0 ? 'red' : 'blue')}</div>`;
  const A = alerts(S.records, S.missed);
  b += `<h2>${tr('alerts')}</h2>`;
  if (!A.length) b += `<div class="as-bubble good" data-testid="as-alerts">${I.ok}<b>${tr('none')}</b></div>`;
  else b += `<ul class="as-alerts" data-testid="as-alerts">${A.map(a => {
   const txt = a.kind === 'cash' ? tr('aCash')(eur(a.cents), a.number) : a.kind === 'card' ? tr('aCard')(eur(a.cents), a.number) : a.kind === 'storno' ? tr('aStorno')(a.n, a.number) : tr('aMissed');
   const act = a.kind === 'missed' ? ` <a class="as-btn sm" href="kasse-closing-wizard.html?day=${esc(a.day)}">${tr('closeNow')}</a>` : '';
   return `<li class="as-alert ${a.kind}" data-kind="${a.kind}">${I.warn}<span><b>${esc(dmy(a.day))}</b> · ${esc(txt)}${a.note && a.kind !== 'storno' ? `<small>${esc(a.note)}</small>` : ''}</span>${act}</li>`;
  }).join('')}</ul>`;
  b += `<h2>${tr('days')}</h2>`;
  b += S.records.length ? `<ul class="as-days" data-testid="as-days">${[...S.records].sort((x, y) => (x.day < y.day ? 1 : -1)).map(r => { const df = (r.report && r.report.cash && r.report.cash.differenceCents) || 0; return `<li><span>${esc(dmy(r.day))} · ${esc(r.number)}</span><b>${eur(r.report && r.report.net && r.report.net.grossCents)}</b><i class="${df ? 'bad' : 'good'}">${df ? tr('diff') + ' ' + eur(df) : '✓ ' + tr('ok')}</i></li>`; }).join('')}</ul>` : `<p class="as-hint">${tr('noDays')}</p>`;
  b += `<div class="as-actions"><button type="button" class="as-btn" data-act="csv" data-testid="as-csv">${tr('csv')}</button></div>`;
  $('#as-app').innerHTML = b;
 }
 function download() {
  const r = S.range, a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv({ from: r.from, to: r.to, pl: S.pl, records: S.records })], { type: 'text/csv;charset=utf-8' }));
  a.download = 'flamo-zahlen-' + r.from + '-' + r.to + '.csv'; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
 }
 function boot() {
  const mountLang = () => { const el = $('#as-lang'); if (!el || !window.NARA_LANG) return; el.textContent = ''; window.NARA_LANG.mountSwitcher(el, { reload: false }); };
  mountLang();
  window.addEventListener('nara-lang', () => { render(); mountLang(); });
  $('#as-app').addEventListener('click', e => {
   const p = e.target.closest('[data-period]'); if (p) { S.period = p.dataset.period; S.pl = null; return load(); }
   const a = e.target.closest('[data-act="csv"]'); if (a && S.pl) download();
  });
  load();
 }
 document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', boot) : boot();
})();
