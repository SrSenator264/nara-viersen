'use strict';
// reports-analytics.js — تاب «📊 تحليل المبيعات» بصفحة reports.html (قراءة بس، من /api/reports/analytics).
// رسوم بسيطة بـ HTML/CSS: سلسلة وحدة بلون Flamo (بلا legend)، والخريطة الحرارية بدرجات لون واحد (فاتح → غامق).
(function () {
  const L = (de, ar, en) => ({ de, ar, en });
  FT.init({
    an_tabPl: L('Gewinn & Verlust', 'الربح والخسارة', 'Profit & loss'),
    an_tab: L('Umsatz-Analyse', 'تحليل المبيعات', 'Sales analysis'),
    an_week: L('Diese Woche', 'هالأسبوع', 'This week'),
    an_lastweek: L('Letzte Woche', 'الأسبوع الماضي', 'Last week'),
    an_month: L('Dieser Monat', 'هالشهر', 'This month'),
    an_30d: L('Letzte 30 Tage', 'آخر 30 يوم', 'Last 30 days'),
    an_from: L('Von', 'من', 'From'), an_to: L('Bis', 'لـ', 'To'), an_show: L('Anzeigen', 'اعرض', 'Show'),
    an_period: L('{f} – {t} · verglichen mit {pf} – {pt}', '{f} – {t} · مقارنة مع {pf} – {pt}', '{f} – {t} · compared with {pf} – {pt}'),
    an_revenue: L('Umsatz', 'المبيعات', 'Revenue'),
    an_orders: L('Bestellungen', 'الطلبات', 'Orders'),
    an_avg: L('Ø Bestellung', 'متوسط الطلب', 'Avg order'),
    an_items: L('Verkaufte Artikel', 'الأصناف المبيوعة', 'Items sold'),
    an_vsPrev: L('zur Vorperiode', 'عن الفترة اللي قبل', 'vs previous period'),
    an_noPrev: L('kein Vergleich', 'ما في مقارنة', 'no comparison'),
    an_peak: L('Meiste Bestellungen um {h} Uhr', 'أكتر طلبات الساعة {h}', 'Most orders at {h}:00'),
    an_bestDay: L('Stärkster Tag: {d}', 'أقوى يوم: {d}', 'Strongest day: {d}'),
    an_empty: L('Keine Verkäufe in diesem Zeitraum.', 'ما في مبيعات بهالفترة.', 'No sales in this period.'),
    an_topQty: L('Meistverkauft (Stück)', 'الأكتر مبيعاً (بالعدد)', 'Best sellers (units)'),
    an_topRev: L('Meister Umsatz', 'الأكتر مبيعاً (بالمبلغ)', 'Top revenue'),
    an_bottom: L('Am wenigsten verkauft', 'الأقل مبيعاً', 'Least sold'),
    an_product: L('Artikel', 'الصنف', 'Item'), an_qty: L('Stück', 'العدد', 'Units'), an_rev: L('Umsatz', 'المبلغ', 'Revenue'),
    an_margin: L('Marge/Stück', 'الربح/قطعة', 'Margin/unit'),
    an_noRecipe: L('ohne Rezept', 'بلا وصفة', 'no recipe'),
    an_matrix: L('Menü-Matrix', 'مصفوفة المنيو', 'Menu matrix'),
    an_matrixHelp: L('Beliebtheit × Marge (nur Artikel mit vollständigem Rezept).', 'الشعبية × الربح (بس الأصناف اللي إلها وصفة كاملة).', 'Popularity × margin (only items with a complete recipe).'),
    an_matrixNeed: L('Für die Matrix braucht es mindestens 2 verkaufte Artikel mit vollständigem Rezept (jetzt: {n}). Rezepte unter „Verbrauch & Bestand“ anlegen.', 'المصفوفة بدها أقل شي صنفين مبيوعين إلهن وصفة كاملة (هلق: {n}). ضيف الوصفات من «الاستهلاك والمخزون».', 'The matrix needs at least 2 sold items with a complete recipe (now: {n}). Add recipes under "Usage & stock".'),
    an_star: L('⭐ Sterne', '⭐ نجوم', '⭐ Stars'),
    an_plowhorse: L('🐴 Arbeitspferde', '🐴 أحصنة شغل', '🐴 Plowhorses'),
    an_puzzle: L('🧩 Rätsel', '🧩 ألغاز', '🧩 Puzzles'),
    an_dog: L('🪨 Verlierer', '🪨 خاسرين', '🪨 Dogs'),
    an_star_h: L('Beliebt + gute Marge: so lassen, gut sichtbar halten.', 'بتبيع منيح وبتربّح: خلّيها متل ما هي وبمكان واضح.', 'Popular + good margin: keep as is, keep visible.'),
    an_plowhorse_h: L('Beliebt, aber schwache Marge: Preis leicht erhöhen oder Kosten senken.', 'بتبيع منيح بس ربحها قليل: زيد السعر شوي أو خفّف التكلفة.', 'Popular but low margin: raise the price slightly or cut cost.'),
    an_puzzle_h: L('Gute Marge, aber selten bestellt: besser platzieren, empfehlen, Foto.', 'بتربّح بس قليل ما بتنطلب: حطها بمكان أوضح، اقترحها، وصورة حلوة.', 'Good margin but rarely ordered: better placement, recommend it, photo.'),
    an_dog_h: L('Selten + schwache Marge: überarbeiten oder von der Karte nehmen.', 'قليل ما بتنطلب وربحها قليل: عدّلها أو شيلها من المنيو.', 'Rare + low margin: rework or remove from the menu.'),
    an_hours: L('Bestellungen nach Uhrzeit', 'الطلبات حسب الساعة', 'Orders by hour'),
    an_weekdays: L('Ø Umsatz je Wochentag', 'متوسط المبيعات حسب اليوم', 'Avg revenue by weekday'),
    an_heat: L('Stoßzeiten (Bestellungen: Tag × Uhrzeit)', 'أوقات الضغط (الطلبات: اليوم × الساعة)', 'Rush hours (orders: day × hour)'),
    an_channels: L('Kanäle', 'القنوات', 'Channels'),
    an_types: L('Bestellart', 'نوع الطلب', 'Order type'),
    an_share: L('Anteil', 'الحصة', 'Share'),
    an_t_delivery: L('Lieferung', 'توصيل', 'Delivery'), an_t_pickup: L('Abholung', 'استلام', 'Pickup'), an_t_local: L('Vor Ort', 'بالمحل', 'Dine-in'), an_t_other: L('Sonstige', 'غيره', 'Other'),
    an_c_KASSE: L('Kasse', 'الكاشير', 'Till'), an_c_WEBSITE: L('Website', 'الموقع', 'Website'),
    an_excluded: L('Nicht gezählt: {s} stornierte, {c} abgebrochene Plattform-Bestellungen. {n} Bestellungen ohne Artikeldetails zählen nur beim Umsatz. Test- und Trainingsbestellungen zählen nie.', 'ما انحسبوا: {s} مستورنو، و{c} طلب منصة ملغى. {n} طلب بلا تفاصيل أصناف انحسبوا بالمبلغ بس. طلبات التجربة والتدريب ما بتنحسب أبداً.', 'Not counted: {s} cancelled (storno), {c} cancelled platform orders. {n} orders without item details count for revenue only. Test and training orders never count.'),
    an_err: L('Fehler oder kein Zugriff.', 'صار خطأ أو ما عندك صلاحية.', 'Error or no access.'),
    an_loading: L('Lädt …', 'عم يحمّل …', 'Loading …'),
    an_tipH: L('{h}:00 · {n} Bestellungen · {e}', 'الساعة {h} · {n} طلب · {e}', '{h}:00 · {n} orders · {e}'),
    an_tipD: L('{d} · Ø {e} je Tag · {n} Bestellungen', '{d} · متوسط {e} باليوم · {n} طلب', '{d} · avg {e} per day · {n} orders'),
    an_tipC: L('{d} {h}:00 · {n} Bestellungen', '{d} الساعة {h} · {n} طلب', '{d} {h}:00 · {n} orders'),
  }, { onChange() { if (window.__anData) draw(window.__anData); paintTabs(); } });
  const t = (k, v) => FT.t(k, v);
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const eur = c => (Number(c || 0) / 100).toLocaleString(FT.locale() === 'ar' ? 'en-GB' : FT.locale(), { style: 'currency', currency: 'EUR' });
  const num = n => Number(n || 0).toLocaleString(FT.locale() === 'ar' ? 'en-GB' : FT.locale());
  const dayName = d => new Date(Date.UTC(2026, 10, 23 + d)).toLocaleDateString(FT.locale(), { weekday: 'long', timeZone: 'UTC' });
  const dayShort = d => new Date(Date.UTC(2026, 10, 23 + d)).toLocaleDateString(FT.locale(), { weekday: 'short', timeZone: 'UTC' });
  const fmtDay = s => new Date(s + 'T12:00:00Z').toLocaleDateString(FT.locale(), { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });
  const HOURS = [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 0, 1, 2, 3, 4]; // Geschäftstag-Reihenfolge
  const chName = k => (FT.dict()['an_c_' + k] ? t('an_c_' + k) : ({ LIEFERANDO: 'Lieferando', UBER_EATS: 'Uber Eats', WOLT: 'Wolt', LANCH: 'Lanch', LOCO: 'Loco Chicken', JUST_VIRTUAL: 'Just Smashed' }[k] || k));

  // ── Tabs ──
  const root = document.querySelector('.reports-page');
  const tabs = document.createElement('nav'); tabs.className = 'an-tabs'; tabs.setAttribute('role', 'tablist');
  tabs.innerHTML = '<button type="button" role="tab" data-tab="pl"></button><button type="button" role="tab" data-tab="an"></button>';
  root.parentNode.insertBefore(tabs, root);
  const pane = document.createElement('div'); pane.className = 'reports-page an-page'; pane.id = 'analytics'; pane.hidden = true;
  pane.innerHTML = '<header class="an-head"><div class="an-presets" id="anPresets"></div><div class="an-range"><label><span data-t="an_from"></span><input type="date" id="anFrom"></label><label><span data-t="an_to"></span><input type="date" id="anTo"></label><button class="primary" type="button" id="anShow" data-t="an_show"></button></div></header>'
    + '<p class="mute" id="anPeriod"></p><div id="anBody" class="mute"></div>';
  root.parentNode.insertBefore(pane, root.nextSibling);
  FT.apply(pane);
  let current = 'pl', preset = 'week';
  function paintTabs() {
    tabs.querySelector('[data-tab="pl"]').textContent = '💶 ' + t('an_tabPl');
    tabs.querySelector('[data-tab="an"]').textContent = '📊 ' + t('an_tab');
    tabs.querySelectorAll('button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === current)));
    $('anPresets').innerHTML = ['week', 'lastweek', 'month', '30d'].map(p => '<button type="button" class="chip' + (p === preset ? ' on' : '') + '" data-preset="' + p + '">' + esc(t('an_' + p)) + '</button>').join('');
  }
  function show(tab) {
    current = tab; root.hidden = tab !== 'pl'; pane.hidden = tab !== 'an'; paintTabs();
    try { history.replaceState(null, '', tab === 'an' ? '#analytics' : location.pathname + location.search); } catch (e) { /* ignore */ }
    if (tab === 'an' && !window.__anData) load();
  }
  tabs.addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) show(b.dataset.tab); });
  pane.addEventListener('click', e => { const b = e.target.closest('[data-preset]'); if (b) { preset = b.dataset.preset; paintTabs(); load(); } });
  $('anShow').onclick = () => { if ($('anFrom').value && $('anTo').value) { preset = ''; paintTabs(); load(); } };

  async function load() {
    const q = preset ? 'preset=' + preset : 'from=' + $('anFrom').value + '&to=' + $('anTo').value;
    $('anBody').className = 'mute'; $('anBody').textContent = t('an_loading');
    try {
      const r = await fetch('/api/reports/analytics?' + q, { cache: 'no-store' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || r.status);
      window.__anData = j; $('anFrom').value = j.period.from; $('anTo').value = j.period.to; draw(j);
    } catch (e) { $('anBody').className = 'bad'; $('anBody').textContent = t('an_err') + (e && e.message && !/^\d+$/.test(e.message) ? ' ' + e.message : ''); }
  }

  // ── Zeichnen ──
  function delta(p) {
    if (p == null) return '<small class="mute">' + esc(t('an_noPrev')) + '</small>';
    const cls = p > 0 ? 'up' : p < 0 ? 'down' : 'mute', ar = p > 0 ? '▲' : p < 0 ? '▼' : '＝';
    return '<small><bdi dir="ltr" class="' + cls + '">' + ar + ' ' + (p > 0 ? '+' : '') + num(p) + '%</bdi> <span class="mute">' + esc(t('an_vsPrev')) + '</span></small>';
  }
  function kpi(label, value, p) { return '<article><span>' + esc(label) + '</span><strong>' + value + '</strong>' + (p === undefined ? '' : delta(p)) + '</article>'; }
  function prodTable(rows, mode) {
    if (!rows.length) return '<p class="mute">—</p>';
    return '<div class="an-scroll"><table class="an-table"><thead><tr><th>' + esc(t('an_product')) + '</th><th>' + esc(t('an_qty')) + '</th><th>' + esc(t('an_rev')) + '</th><th>' + esc(t('an_margin')) + '</th></tr></thead><tbody>'
      + rows.map(r => '<tr><td>' + esc(r.name) + '</td><td class="n">' + num(r.qty) + '</td><td class="n">' + eur(r.revenueCents) + '</td><td class="n">' + (r.hasRecipe ? eur(r.unitMarginCents) : '<span class="mute">' + esc(t('an_noRecipe')) + '</span>') + '</td></tr>').join('')
      + '</tbody></table></div>';
  }
  function matrix(m) {
    if (!m.available) return '<p class="mute">' + esc(t('an_matrixNeed', { n: m.withRecipe })) + '</p>';
    return '<p class="mute">' + esc(t('an_matrixHelp')) + '</p><div class="an-quad">' + ['star', 'plowhorse', 'puzzle', 'dog'].map(c => {
      const rows = m.rows.filter(r => r.class === c);
      return '<div class="q q-' + c + '"><b>' + esc(t('an_' + c)) + ' (' + rows.length + ')</b><small>' + esc(t('an_' + c + '_h')) + '</small><ul>'
        + rows.slice(0, 8).map(r => '<li>' + esc(r.name) + ' <span class="mute">· ' + num(r.qty) + '× · ' + eur(r.unitMarginCents) + '</span></li>').join('') + '</ul></div>';
    }).join('') + '</div>';
  }
  function bars(items, valueOf, labelOf, tipOf) {
    const max = Math.max(1, ...items.map(valueOf));
    return '<div class="an-bars" role="img">' + items.map(x => {
      const v = valueOf(x), h = v ? Math.max(3, Math.round((v / max) * 100)) : 0;
      return '<div class="bar" title="' + esc(tipOf(x)) + '" aria-label="' + esc(tipOf(x)) + '"><i style="height:' + h + '%"></i><span>' + esc(labelOf(x)) + '</span></div>';
    }).join('') + '</div>';
  }
  function heat(time) {
    const max = Math.max(1, ...time.heat.flat());
    const step = n => (n ? Math.min(5, Math.ceil((n / max) * 5)) : 0);
    return '<div class="an-heat-wrap"><table class="an-heat"><thead><tr><th></th>' + HOURS.map(h => '<th>' + h + '</th>').join('') + '</tr></thead><tbody>'
      + time.heat.map((row, d) => '<tr><th>' + esc(dayShort(d)) + '</th>' + HOURS.map(h => { const n = row[h]; return '<td class="s' + step(n) + '" title="' + esc(t('an_tipC', { d: dayName(d), h, n })) + '">' + (n || '') + '</td>'; }).join('') + '</tr>').join('')
      + '</tbody></table></div>';
  }
  function shareTable(rows, nameOf) {
    if (!rows.length) return '<p class="mute">—</p>';
    return '<div class="an-scroll"><table class="an-table"><thead><tr><th></th><th>' + esc(t('an_orders')) + '</th><th>' + esc(t('an_revenue')) + '</th><th>' + esc(t('an_avg')) + '</th><th>' + esc(t('an_share')) + '</th></tr></thead><tbody>'
      + rows.map(r => '<tr><td>' + esc(nameOf(r.key)) + '</td><td class="n">' + num(r.orders) + '</td><td class="n">' + eur(r.revenueCents) + '</td><td class="n">' + eur(r.avgCents) + '</td><td class="share"><span class="sb"><i style="width:' + Math.min(100, r.sharePct) + '%"></i></span><bdi dir="ltr">' + num(r.sharePct) + '%</bdi></td></tr>').join('')
      + '</tbody></table></div>';
  }
  function draw(j) {
    const p = j.period;
    $('anPeriod').textContent = t('an_period', { f: fmtDay(p.from), t: fmtDay(p.to), pf: fmtDay(p.prevFrom), pt: fmtDay(p.prevTo) });
    const body = $('anBody'); body.className = '';
    const k = j.kpis;
    let html = '<section class="metric-grid an-kpis">' + kpi(t('an_revenue'), eur(k.revenueCents), j.change.revenuePct) + kpi(t('an_orders'), num(k.orders), j.change.ordersPct) + kpi(t('an_avg'), eur(k.avgCents), j.change.avgPct) + kpi(t('an_items'), num(k.items)) + '</section>';
    if (!k.orders) { body.innerHTML = html + '<section class="panel"><p class="mute">' + esc(t('an_empty')) + '</p></section>'; return; }
    const ins = [];
    if (j.time.peakHour != null) ins.push('⏰ ' + t('an_peak', { h: j.time.peakHour }));
    if (j.time.bestWeekday != null) ins.push('📅 ' + t('an_bestDay', { d: dayName(j.time.bestWeekday) }));
    if (ins.length) html += '<p class="an-insights">' + ins.map(esc).join(' · ') + '</p>';
    html += '<section class="an-two"><div class="panel"><h2>🏆 ' + esc(t('an_topQty')) + '</h2>' + prodTable(j.products.topByQty) + '</div><div class="panel"><h2>💶 ' + esc(t('an_topRev')) + '</h2>' + prodTable(j.products.topByRevenue) + '</div></section>';
    if (j.products.bottomByQty.length) html += '<section class="panel"><details><summary><b>🐢 ' + esc(t('an_bottom')) + '</b></summary>' + prodTable(j.products.bottomByQty) + '</details></section>';
    html += '<section class="panel"><h2>🧭 ' + esc(t('an_matrix')) + '</h2>' + matrix(j.matrix) + '</section>';
    html += '<section class="an-two"><div class="panel"><h2>⏰ ' + esc(t('an_hours')) + '</h2>' + bars(HOURS.map(h => j.time.hours[h]), x => x.orders, x => x.hour, x => t('an_tipH', { h: x.hour, n: x.orders, e: eur(x.revenueCents) })) + '</div>'
      + '<div class="panel"><h2>📅 ' + esc(t('an_weekdays')) + '</h2>' + bars(j.time.weekdays, x => x.avgRevenueCents, x => dayShort(x.weekday), x => t('an_tipD', { d: dayName(x.weekday), e: eur(x.avgRevenueCents), n: x.orders })) + '</div></section>';
    html += '<section class="panel"><h2>🔥 ' + esc(t('an_heat')) + '</h2>' + heat(j.time) + '</section>';
    html += '<section class="an-two"><div class="panel"><h2>🛵 ' + esc(t('an_channels')) + '</h2>' + shareTable(j.channels, chName) + '</div><div class="panel"><h2>🥡 ' + esc(t('an_types')) + '</h2>' + shareTable(j.types, k2 => t('an_t_' + k2)) + '</div></section>';
    const ex = j.excluded || {};
    html += '<p class="mute an-note">' + esc(t('an_excluded', { s: ex.stornoOrders || 0, c: ex.platformCancelled || 0, n: ex.noItems || 0 })) + '</p>';
    body.innerHTML = html;
  }

  paintTabs();
  if (location.hash === '#analytics') show('an');
})();
