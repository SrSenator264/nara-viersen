'use strict';
// Rechnungs-Archiv (invoice-archive.html): Firmen mit Logo → Rechnungen je Monat → PDF öffnen. Nur Lesen.
(function () {
  const L = {
    de: { title: '🗂️ Rechnungs-Archiv', home: '← Buchhaltung', all: 'Alle Jahre', inv: n => n + (n === 1 ? ' Rechnung' : ' Rechnungen'), back: '← Alle Firmen', pdf: 'PDF ansehen', none: 'Noch keine freigegebenen Rechnungen.', nodate: 'Ohne Datum', nofile: 'keine Datei', items: n => n + ' Positionen', sum: 'Summe', err: 'Archiv konnte nicht geladen werden.' },
    ar: { title: '🗂️ أرشيف الفواتير', home: '← المحاسبة', all: 'كل السنين', inv: n => n + ' فاتورة', back: '← كل الشركات', pdf: 'افتح الملف', none: 'ما في فواتير معتمدة لسا.', nodate: 'بدون تاريخ', nofile: 'ما في ملف', items: n => n + ' بند', sum: 'المجموع', err: 'ما قدرت أحمّل الأرشيف.' },
    en: { title: '🗂️ Invoice archive', home: '← Accounting', all: 'All years', inv: n => n + (n === 1 ? ' invoice' : ' invoices'), back: '← All companies', pdf: 'Open file', none: 'No approved invoices yet.', nodate: 'No date', nofile: 'no file', items: n => n + ' lines', sum: 'Total', err: 'Could not load the archive.' },
  };
  const lang = () => { const l = String(document.documentElement.lang || 'de').slice(0, 2); return L[l] ? l : 'de'; };
  const t = () => L[lang()], loc = () => ({ de: 'de-DE', ar: 'ar', en: 'en-GB' })[lang()];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const eur = n => new Intl.NumberFormat(loc(), { style: 'currency', currency: 'EUR' }).format(Number(n) || 0);
  // Feste Form TT.MM.JJJJ — die arabische Intl-Ausgabe enthält Richtungszeichen und wird in dir=ltr verdreht («232026/09/»)
  const day = d => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d || '')); return m ? m[3] + '.' + m[2] + '.' + m[1] : t().nodate; };
  const month = m => { try { return /^\d{4}-\d{2}$/.test(m) ? new Intl.DateTimeFormat(loc(), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(m + '-01T00:00:00Z')) : t().nodate; } catch (e) { return m; } };
  const COLORS = ['#ef491d', '#16884a', '#2b6cb0', '#8a4fff', '#c2410c', '#0f766e', '#b45309', '#be185d'];
  const color = s => COLORS[[...String(s)].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
  const $ = id => document.getElementById(id), main = $('ia-main');
  let S = { suppliers: [], years: [] }, year = '', current = null;

  const logo = s => s.logo ? `<div class="logo"><img src="${esc(s.logo)}" alt="${esc(s.name)}" loading="lazy"></div>` : `<div class="logo"><div class="ini" style="background:${color(s.name)}">${esc((s.name || '?').trim().charAt(0).toUpperCase())}</div></div>`;
  // Rechnungen des gewählten Jahres einer Firma
  const invs = s => s.invoices.filter(i => !year || (i.date.slice(0, 4) || '—') === year);

  function list() {
    const rows = S.suppliers.map(s => ({ s, l: invs(s) })).filter(x => x.l.length);
    const chips = `<div class="bar"><button class="chip${year ? '' : ' on'}" data-y="">${esc(t().all)}</button>${S.years.map(y => `<button class="chip${year === y ? ' on' : ''}" data-y="${esc(y)}">${esc(y)}</button>`).join('')}</div>`;
    main.innerHTML = chips + (rows.length ? `<div class="grid">${rows.map(({ s, l }) => `<button class="co" data-k="${esc(s.key)}">${logo(s)}<div class="t"><b>${esc(s.name)}</b><span class="mute">${esc(t().inv(l.length))}</span><span class="tot" dir="ltr">${esc(eur(l.reduce((a, i) => a + i.totalAmount, 0)))}</span></div></button>`).join('')}</div>` : `<div class="empty">${esc(t().none)}</div>`);
    main.querySelectorAll('[data-y]').forEach(b => b.onclick = () => { year = b.dataset.y; list(); });
    main.querySelectorAll('[data-k]').forEach(b => b.onclick = () => { current = b.dataset.k; detail(); window.scrollTo(0, 0); });
  }

  // Positionen einer Rechnung: Name + Menge (Gebinde / Liter / Stück), aufklappbar
  const lines = i => !(i.lines && i.lines.length) ? '' : `<details class="pl" style="margin:0 0 8px;padding:0 12px;font-size:.9em"><summary style="cursor:pointer;color:#666">📋 ${esc(t().items(i.lines.length))}</summary><table style="width:100%;border-collapse:collapse;margin:6px 0">${i.lines.map(l => `<tr><td style="padding:3px 6px">${esc(l.name || '—')}</td><td dir="ltr" style="padding:3px 6px;white-space:nowrap;text-align:end">${esc((l.quantity == null ? '' : l.quantity + ' ') + (l.unit || ''))}${l.content ? ` <span class="mute">(${esc(l.content)})</span>` : ''}</td></tr>`).join('')}</table></details>`;

  function detail() {
    const s = S.suppliers.find(x => x.key === current); if (!s) { current = null; return list(); }
    const l = invs(s), by = {};
    for (const i of l) (by[i.date.slice(0, 7)] ||= []).push(i);
    const months = Object.keys(by).sort().reverse();
    main.innerHTML = `<div><button class="back" id="ia-back">${esc(t().back)}</button></div>
      <div class="head">${logo(s)}<div><h2>${esc(s.name)}</h2><span class="mute">${esc(t().inv(l.length))} · <span dir="ltr">${esc(eur(l.reduce((a, i) => a + i.totalAmount, 0)))}</span></span></div></div>`
      + (S.years.length > 1 ? `<div class="bar"><button class="chip${year ? '' : ' on'}" data-y="">${esc(t().all)}</button>${S.years.map(y => `<button class="chip${year === y ? ' on' : ''}" data-y="${esc(y)}">${esc(y)}</button>`).join('')}</div>` : '')
      + months.map(m => `<div class="month"><h3><b>${esc(month(m))}</b><span dir="ltr">${esc(eur(by[m].reduce((a, i) => a + i.totalAmount, 0)))}</span></h3>${by[m].map(i => `<div class="inv"><span class="d" dir="ltr">${esc(day(i.date))}</span><span class="n">${esc(i.number || '—')}</span><span class="a" dir="ltr">${esc(eur(i.totalAmount))}</span>${i.hasFile ? (i.pages > 1 ? Array.from({ length: i.pages }, (_, k) => `<a href="/api/accounting/archive/file?id=${encodeURIComponent(i.id)}&page=${k + 1}" target="_blank" rel="noopener">📄 ${k + 1}/${i.pages}</a>`).join('') : `<a href="/api/accounting/archive/file?id=${encodeURIComponent(i.id)}" target="_blank" rel="noopener">📄 ${esc(t().pdf)}</a>`) : `<i>${esc(t().nofile)}</i>`}</div>${lines(i)}`).join('')}</div>`).join('');
    $('ia-back').onclick = () => { current = null; list(); };
    main.querySelectorAll('[data-y]').forEach(b => b.onclick = () => { year = b.dataset.y; detail(); });
  }

  async function load() {
    $('ia-title').textContent = t().title; $('ia-home').textContent = t().home;
    // Nie endlos auf «…» hängen: Zeitlimit, Server-Fehlertext anzeigen, Zeichenfehler abfangen
    const fail = why => { main.innerHTML = `<div class="empty">${esc(t().err)}<br><small class="mute" dir="ltr">${esc(why)}</small><br><br><button class="back" id="ia-retry">↻</button></div>`; $('ia-retry').onclick = () => { main.innerHTML = '<div class="empty">…</div>'; load(); }; };
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 20000);
    try {
      const r = await fetch('/api/accounting/archive?ts=' + Date.now(), { signal: ctl.signal, credentials: 'same-origin' });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j) return fail('HTTP ' + r.status + (j && (j.code || j.error) ? ' · ' + (j.code || j.error) : '') + (j && j.detail ? ' · ' + j.detail : ''));
      S = { suppliers: Array.isArray(j.suppliers) ? j.suppliers : [], years: Array.isArray(j.years) ? j.years : [] };
    } catch (e) { return fail(e && e.name === 'AbortError' ? 'Timeout' : String(e && e.message || e)); }
    finally { clearTimeout(timer); }
    // aktuelles Jahr vorauswählen, wenn es Rechnungen gibt
    const y = String(new Date().getFullYear()); if (!year && S.years.includes(y) && S.years.length > 1) year = y;
    // Direkt-Link von der Lieferanten-Seite: invoice-archive.html#s=<key> → diese Firma öffnen, alle Jahre
    const hs = /^#s=(.+)$/.exec(location.hash); if (hs && !current) { const k = decodeURIComponent(hs[1]); if (S.suppliers.some(s => s.key === k)) { current = k; year = ''; } }
    try { current ? detail() : list(); } catch (e) { fail(String(e && e.message || e)); }
  }
  load();
})();
