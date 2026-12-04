'use strict';
/* معالج تقفيلة اليوم خطوة بخطوة (Tagesabschluss-Assistent).
   واجهة بس: كل الحساب والحفظ والترقيم والـTSE والطباعة الرسمية من السيرفر (day-closing.js / day-closing-routes.js).
   الخطوات: مين أنا → فواتير مفتوحة → مصاري طلعت → جهاز البطاقات → عدّ → النتيجة → فراطة بكرا → تأكيد → طباعة.
   الشاشة بلغة الموظف (de/ar/en عبر nara-lang.js)، الورقة المطبوعة دايماً بالألماني. */
(() => {
 // ───────── منطق بحت (بينفحص بـ node بدون متصفح) ─────────
 const DEN = [50000, 20000, 10000, 5000, 2000, 1000, 500, 200, 100, 50, 20, 10, 5, 2, 1];
 const NOTES = DEN.filter(d => d >= 500), COINS = DEN.filter(d => d < 500);
 const norm = (counts = {}) => { const o = {}; for (const d of DEN) { const n = Math.floor(Number(counts[d] || 0)); o[d] = Number.isFinite(n) && n > 0 ? n : 0; } return o; };
 const total = (counts, list = DEN) => { const c = norm(counts); return list.reduce((s, d) => s + d * c[d], 0); };
 // أول محاولة غلط → "عِدّ كمان مرّة" بدون كشف المطلوب. التانية → نكشف ونطلب سبب.
 function evaluateCount({ expected, counted, attempt = 1, tolerance = 0 }) {
  const diff = counted - expected;
  if (Math.abs(diff) <= tolerance) return { status: 'ok', diff, revealExpected: attempt > 1 };
  if (attempt < 2) return { status: 'recount', diff, revealExpected: false };
  return { status: 'mismatch', diff, revealExpected: true };
 }
 // شو بيضل بالصندوق لبكرا: بالضبط target وبأكبر عدد فكّة (knapsack محدود)، وإلا أقرب مبلغ أقل.
 function splitFloat(counts, target) {
  const c = norm(counts), all = total(c), zero = () => Object.fromEntries(DEN.map(d => [d, 0]));
  target = Math.max(0, Math.floor(Number(target) || 0));
  if (target <= 0) return { keep: zero(), deposit: { ...c }, keepTotal: 0, depositTotal: all, exact: target === 0 };
  if (all <= target) return { keep: { ...c }, deposit: zero(), keepTotal: all, depositTotal: 0, exact: all === target };
  const items = [];
  for (const d of DEN) {
   if (d > target) continue;
   let n = c[d], k = 1; const pref = 1 + DEN.indexOf(d);
   while (n > 0) { const take = Math.min(k, n); items.push({ d, k: take, w: d * take, v: pref * take }); n -= take; k *= 2; }
  }
  const dp = new Float64Array(target + 1).fill(-1); dp[0] = 0;
  const choice = items.map(() => new Uint8Array(target + 1));
  items.forEach((it, i) => { for (let s = target; s >= it.w; s--) { const p = dp[s - it.w]; if (p !== -1 && p + it.v > dp[s]) { dp[s] = p + it.v; choice[i][s] = 1; } } });
  let s = target; while (s > 0 && dp[s] === -1) s--;
  const keepTotal = s, keep = zero();
  for (let i = items.length - 1; i >= 0 && s > 0; i--) if (choice[i][s]) { keep[items[i].d] += items[i].k; s -= items[i].w; }
  const deposit = zero(); for (const d of DEN) deposit[d] = c[d] - keep[d];
  return { keep, deposit, keepTotal, depositTotal: all - keepTotal, exact: keepTotal === target };
 }
 const eur = c => { const v = Math.round(c || 0), a = Math.abs(v); return (v < 0 ? '-' : '') + String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + String(a % 100).padStart(2, '0') + ' €'; };
 const toCents = v => { const s = String(v == null ? '' : v).replace(/[\s€]/g, ''); if (!s) return null; const m = s.match(/^(\d+)(?:[.,](\d{1,2}))?$/); return m ? Number(m[1]) * 100 + (m[2] ? Number(m[2].padEnd(2, '0')) : 0) : null; };
 const denLabel = d => d >= 100 ? (d / 100) + ' €' : d + ' ct';
 const REASONS = {
  cash: [['wrong-change', 'Falsches Wechselgeld herausgegeben'], ['unrecorded', 'Barauslage nicht erfasst'], ['cash-as-card', 'Barzahlung als Karte gebucht'], ['unknown', 'Ursache unbekannt']],
  card: [['card-as-cash', 'Kartenzahlung als bar gebucht'], ['terminal-error', 'Fehler am Kartenterminal'], ['unknown', 'Ursache unbekannt']],
 };
 const reasonDE = (kind, id) => { const r = (REASONS[kind] || []).find(x => x[0] === id); return r ? r[1] : ''; };
 // الملاحظة اللي بتنحفظ مع التقفيلة وبتنطبع → ألماني دايماً
 function buildNote({ cardTerminalCents, cardSystemCents, cardReason, cashReason, cashDiffCents, attempts, extra }) {
  const parts = [];
  if (cardTerminalCents != null) {
   const d = cardTerminalCents - cardSystemCents;
   parts.push('Kartenterminal (Kassenschnitt): ' + eur(cardTerminalCents) + ' / Kasse: ' + eur(cardSystemCents) + (d ? ' / Differenz ' + eur(d) + (cardReason ? ' – ' + reasonDE('card', cardReason) : '') : ' – stimmt'));
  }
  if (cashDiffCents) parts.push('Kassendifferenz ' + eur(cashDiffCents) + (cashReason ? ' – ' + reasonDE('cash', cashReason) : '') + (attempts > 1 ? ' (' + attempts + 'x gezählt)' : ''));
  if (extra) parts.push(String(extra).trim());
  return parts.filter(Boolean).join(' | ').slice(0, 500);
 }
 // ورقة الصندوق (بتضل بالدرج): ألماني، 80mm
 function drawerSlipHtml({ day, number, cashier, openingCents, countedCents, keep, keepTotal, deposit, depositTotal, training }) {
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const d = /^\d{4}-\d{2}-\d{2}$/.test(day || '') ? day.slice(8) + '.' + day.slice(5, 7) + '.' + day.slice(0, 4) : (day || '');
  const r = (a, b, cls) => '<tr' + (cls ? ' class="' + cls + '"' : '') + '><td>' + a + '</td><td>' + b + '</td></tr>';
  const list = (counts, from) => from.filter(x => counts[x]).map(x => r(counts[x] + ' × ' + esc(denLabel(x)), esc(eur(counts[x] * x)))).join('') || r('–', esc(eur(0)));
  return '<!doctype html><html lang="de" dir="ltr"><head><meta charset="utf-8"><title>Kassenzettel ' + esc(d) + '</title><style>@page{size:80mm auto;margin:3mm}body{margin:0;width:72mm;font:12px/1.35 Consolas,"Courier New",monospace;color:#000;direction:ltr}h1{font-size:16px;text-align:center;margin:0 0 2px}p{margin:0 0 6px;text-align:center}h2{font-size:12px;margin:8px 0 2px;border-bottom:1px dashed #000}table{width:100%;border-collapse:collapse}td:last-child{text-align:right}.b td{font-weight:700;border-top:1px solid #000}.sig{margin-top:18px;border-top:1px solid #000;padding-top:2px;font-size:10px}</style></head><body>' +
   '<h1>KASSENZETTEL</h1><p>Bleibt in der Kasse' + (training ? '<br><b>ÜBUNG – nicht gespeichert</b>' : '') + '</p><table>' +
   r('Geschäftstag', esc(d)) + (number ? r('Abschluss-Nr.', esc(number)) : '') + (cashier ? r('Kassierer/in', esc(cashier)) : '') + r('Gedruckt', esc(new Date().toLocaleString('de-DE'))) +
   '</table><h2>Bestand</h2><table>' + r('Anfangsbestand heute', esc(eur(openingCents))) + r('Gezählt (Ist)', esc(eur(countedCents))) + r('Verbleibt in der Kasse', esc(eur(keepTotal)), 'b') + r('Abschöpfung (Umschlag)', esc(eur(depositTotal))) +
   '</table><h2>Verbleibt – Scheine</h2><table>' + list(keep, NOTES) + r('Summe Scheine', esc(eur(total(keep, NOTES))), 'b') +
   '</table><h2>Verbleibt – Münzen</h2><table>' + list(keep, COINS) + r('Summe Münzen', esc(eur(total(keep, COINS))), 'b') +
   '</table><h2>Umschlag / Tresor</h2><table>' + list(deposit, DEN) + r('Summe Umschlag', esc(eur(depositTotal)), 'b') +
   '</table><div class="sig">Unterschrift Kassierer/in</div><div class="sig">Unterschrift Prüfer/in</div><p style="margin-top:8px;font-size:9px">Interner Kassenzettel – ersetzt nicht den Tagesabschluss (Z-Bon).</p></body></html>';
 }
 const LOGIC = { DEN, NOTES, COINS, norm, total, evaluateCount, splitFloat, eur, toCents, denLabel, buildNote, drawerSlipHtml, REASONS };

 // ───────── النصوص (لغة الموظف) ─────────
 const T = {
  de: {
   title: 'Flamo · Tagesabschluss Schritt für Schritt', h1: 'Tagesabschluss', back: 'Zur Kasse', classic: 'Detailansicht', loading: 'Lädt …', next: 'Weiter', prev: 'Zurück', step: (a, b) => `Schritt ${a} von ${b}`,
   who: 'Wer schließt heute ab?', whoHint: 'Wähle deine Sprache. Danach führt dich die App Schritt für Schritt.', day: 'Geschäftstag', start: "Los geht's",
   noRight: 'Nur Inhaber oder Schichtleitung darf den Tag abschließen. Bitte Chef/in holen.', training: 'Übungsmodus: nichts wird gespeichert.',
   closedT: 'Dieser Tag ist schon abgeschlossen', closedHint: n => `Abschluss ${n}. Du kannst die Belege nochmal drucken.`,
   openT: n => n === 1 ? 'Es ist noch 1 Rechnung offen' : `Es sind noch ${n} Rechnungen offen`, openHint: 'Kassiere oder storniere sie zuerst in der Kasse. Danach hier auf „Neu prüfen“.', openNone: 'Keine offenen Rechnungen 👍', toKasse: 'Zur Kasse', recheck: 'Neu prüfen',
   outT: 'Geld aus der Kasse genommen?', outHint: 'Das ist im Kassenbuch eingetragen:', outIn: 'Einlagen', outOut: 'Entnahmen', outNone: 'Heute wurde nichts entnommen.', outMissing: 'Fehlt etwas? Erst im Kassenbuch eintragen, dann „Neu prüfen“.', outOk: 'Ja, stimmt',
   cardT: 'Kartenterminal', cardHow: ['Am Kartenterminal „Kassenschnitt“ drücken.', 'Den Beleg abwarten.', 'Die Summe hier eintippen.'], cardIn: 'Summe vom Terminal', cardCheck: 'Prüfen', cardOk: 'Stimmt! Karte passt ✅', cardBad: (t, s) => `Passt nicht: Terminal ${t}, Kasse ${s}`, cardWhy: 'Warum?', noCard: 'Heute keine Kartenzahlungen.',
   countT: 'Zähl das Geld in der Kasse', countHint: 'Tippe auf einen Schein oder eine Münze (+1) oder schreib die Anzahl.', notes: 'Scheine', coins: 'Münzen', sum: 'Gezählt', countDone: 'Fertig gezählt',
   resOk: 'Super, die Kasse stimmt! ✅', resRecount: 'Hmm, das passt nicht ganz.', resRecountHint: 'Bitte zähl noch einmal ganz in Ruhe.', recount: 'Nochmal zählen',
   resBad: 'Die Kasse stimmt nicht', resExp: 'Soll', resCnt: 'Gezählt', resDiff: 'Differenz', over: 'zu viel', short: 'zu wenig', resWhy: 'Was ist passiert?', why: { 'wrong-change': 'Falsches Wechselgeld', unrecorded: 'Ausgabe nicht eingetragen', 'cash-as-card': 'Bar als Karte gebucht', 'card-as-cash': 'Karte als bar gebucht', 'terminal-error': 'Fehler am Terminal', unknown: 'Weiß ich nicht' },
   noteOpt: 'Notiz (optional)',
   flT: 'Wechselgeld für morgen', flHint: 'Lege dieses Geld zurück in die Kasse. Den Rest in den Umschlag.', flTarget: 'Betrag für morgen', flKeep: 'Bleibt in der Kasse', flDep: 'In den Umschlag', flNotExact: v => `Genau geht nicht – es bleiben ${v}.`,
   cfT: 'Alles prüfen und abschließen', cfWarn: 'Nach dem Abschluss kann nichts mehr geändert werden.', sales: 'Umsatz', cash: 'Bar', card: 'Karte', close: '🔒 Endgültig abschließen', closeDay: '✅ Übung abschließen',
   real: '⚠️ Das ist ein echter Abschluss. Danach kann er nicht mehr geändert oder gelöscht werden.',
   emptyWarn: '⚠️ An diesem Tag gibt es keine Umsätze. Wenn du nur testest: NICHT abschließen – schalte den Übungsmodus in der Kasse ein. Ein echter Abschluss kann nicht gelöscht werden.',
   emptyYes: 'Ja, der Tag hatte wirklich keine Umsätze', no: 'Nein, zurück',
   cfmT: 'Wirklich endgültig abschließen?', cfmBody: (d, s, c) => `Tag ${d} · Umsatz ${s} · Gezählt ${c}. Das kann nicht rückgängig gemacht werden.`, cfmYes: 'Ja, endgültig abschließen',
   doneT: 'Fertig! Der Tag ist abgeschlossen 🎉', doneTrain: 'Übung beendet – nichts gespeichert.', doneHint: 'Drucke beide Zettel: den Abschluss (Z-Bon) für die Ablage, den Kassenzettel lege in die Kasse.', prZ: '🧾 Tagesabschluss drucken', prDrawer: '🖨️ Kassenzettel drucken', printed: 'Gedruckt ✅', home: 'Zur Kasse',
   err: { ALREADY_CLOSED: 'Dieser Tag ist bereits abgeschlossen.', COUNT_REQUIRED: 'Gezählter Kassenbestand fehlt.', FUTURE_DAY: 'Der Tag liegt in der Zukunft.', FORBIDDEN: 'Keine Berechtigung.', DENOMINATIONS_MISMATCH: 'Stückelung passt nicht zum Betrag.', BAD_LEAVE: 'Ungültiger Betrag für morgen.', BAD_DENOMINATIONS: 'Ungültige Stückelung.', BAD_OPENING: 'Ungültiger Anfangsbestand.', TRAINING_NOT_SAVED: 'Übung wird nicht gespeichert.', PRINT_FAILED: 'Drucker antwortet nicht.', gen: 'Fehler – bitte nochmal versuchen.' },
  },
  ar: {
   title: 'Flamo · تقفيلة اليوم خطوة بخطوة', h1: 'تقفيلة اليوم', back: 'عالكاشير', classic: 'العرض المفصّل', loading: 'عم يحمّل …', next: 'التالي', prev: 'ارجع', step: (a, b) => `خطوة ${a} من ${b}`,
   who: 'مين عم يسكّر اليوم؟', whoHint: 'اختار لغتك. بعدين البرنامج بيمشي معك خطوة خطوة.', day: 'يوم العمل', start: 'يلّا نبلّش',
   noRight: 'بس صاحب المحل أو المسؤول بيقدر يسكّر اليوم. نادي المسؤول.', training: 'وضع التدريب: ولا شي بينحفظ.',
   closedT: 'هاليوم مسكّر من قبل', closedHint: n => `التقفيلة ${n}. فيك تطبع الأوراق مرّة تانية.`,
   openT: n => n === 1 ? 'في فاتورة وحدة لسا مفتوحة' : `في ${n} فواتير لسا مفتوحة`, openHint: 'ادفعها أو ألغيها بالكاشير أول. بعدين ارجع هون واكبس "افحص كمان مرّة".', openNone: 'ما في فواتير مفتوحة 👍', toKasse: 'روح عالكاشير', recheck: 'افحص كمان مرّة',
   outT: 'طلعت مصاري من الصندوق اليوم؟', outHint: 'هاد المسجّل بدفتر الصندوق:', outIn: 'انحطّ', outOut: 'طلع', outNone: 'ما طلع شي اليوم.', outMissing: 'في شي ناقص؟ سجّله بدفتر الصندوق أول، بعدين "افحص كمان مرّة".', outOk: 'إيه، مظبوط',
   cardT: 'جهاز البطاقات', cardHow: ['اكبس على الجهاز „Kassenschnitt“.', 'استنى لتطلع الورقة.', 'اكتب المجموع هون.'], cardIn: 'المجموع من الجهاز', cardCheck: 'افحص', cardOk: 'صح! البطاقات مظبوطة ✅', cardBad: (t, s) => `مو مظبوط: الجهاز ${t}، الكاشير ${s}`, cardWhy: 'ليش؟', noCard: 'ما في دفع بطاقات اليوم.',
   countT: 'عِدّ المصاري اللي بالصندوق', countHint: 'اكبس عالورقة أو القطعة (+1) أو اكتب العدد.', notes: 'ورق', coins: 'فراطة', sum: 'المعدود', countDone: 'خلصت العدّ',
   resOk: 'برافو، الصندوق مظبوط! ✅', resRecount: 'في شي مو راكب.', resRecountHint: 'عِدّ كمان مرّة على مهلك.', recount: 'عِدّ كمان مرّة',
   resBad: 'الصندوق مو مظبوط', resExp: 'المطلوب', resCnt: 'المعدود', resDiff: 'الفرق', over: 'زيادة', short: 'ناقص', resWhy: 'شو صار؟', why: { 'wrong-change': 'عطيت فراطة غلط', unrecorded: 'مصروف ما انسجّل', 'cash-as-card': 'كاش انحسب بطاقة', 'card-as-cash': 'بطاقة انحسبت كاش', 'terminal-error': 'الجهاز عمل خطأ', unknown: 'ما بعرف' },
   noteOpt: 'ملاحظة (اختياري)',
   flT: 'فراطة لبكرا', flHint: 'رجّع هالمصاري عالصندوق. والباقي عالظرف.', flTarget: 'المبلغ لبكرا', flKeep: 'بيضل بالصندوق', flDep: 'عالظرف', flNotExact: v => `ما بيزبط بالضبط – بيضل ${v}.`,
   cfT: 'راجع كل شي وسكّر', cfWarn: 'بعد التسكير ما في شي بيتعدّل.', sales: 'المبيعات', cash: 'كاش', card: 'بطاقة', close: '🔒 سكّر نهائياً', closeDay: '✅ خلّص التدريب',
   real: '⚠️ هاد تسكير حقيقي. بعد ما تسكّر ما بيتعدّل ولا بينمسح.',
   emptyWarn: '⚠️ هاليوم ما فيه مبيعات. إذا عم تجرّب: لا تسكّر – شغّل وضع التدريب بالكاشير. التسكير الحقيقي ما بينمسح.',
   emptyYes: 'إيه، اليوم فعلاً بلا مبيعات', no: 'لأ، ارجع',
   cfmT: 'أكيد بدك تسكّر نهائياً؟', cfmBody: (d, s, c) => `يوم ${d} · المبيعات ${s} · المعدود ${c}. ما في رجعة بعدها.`, cfmYes: 'إيه، سكّر نهائياً',
   doneT: 'خلصنا! اليوم تسكّر 🎉', doneTrain: 'خلص التدريب – ولا شي انحفظ.', doneHint: 'اطبع الورقتين: التقفيلة (Z-Bon) للملف، وورقة الصندوق حطها بالدرج.', prZ: '🧾 اطبع التقفيلة', prDrawer: '🖨️ اطبع ورقة الصندوق', printed: 'انطبعت ✅', home: 'عالكاشير',
   err: { ALREADY_CLOSED: 'هاليوم مسكّر من قبل.', COUNT_REQUIRED: 'لازم تعدّ الصندوق.', FUTURE_DAY: 'هاليوم لسا ما إجا.', FORBIDDEN: 'ما عندك صلاحية.', DENOMINATIONS_MISMATCH: 'العدّ ما بيطابق المبلغ.', BAD_LEAVE: 'مبلغ بكرا غلط.', BAD_DENOMINATIONS: 'العدّ غلط.', BAD_OPENING: 'رصيد البداية غلط.', TRAINING_NOT_SAVED: 'التدريب ما بينحفظ.', PRINT_FAILED: 'الطابعة ما عم تردّ.', gen: 'صار خطأ، جرّب كمان مرّة.' },
  },
  en: {
   title: 'Flamo · End of day step by step', h1: 'End of day', back: 'To the till', classic: 'Detailed view', loading: 'Loading …', next: 'Next', prev: 'Back', step: (a, b) => `Step ${a} of ${b}`,
   who: 'Who is closing today?', whoHint: 'Pick your language. The app will guide you step by step.', day: 'Business day', start: "Let's start",
   noRight: 'Only the owner or a manager can close the day. Please get your manager.', training: 'Practice mode: nothing is saved.',
   closedT: 'This day is already closed', closedHint: n => `Closing ${n}. You can print the slips again.`,
   openT: n => n === 1 ? 'There is 1 open bill' : `There are ${n} open bills`, openHint: 'Pay or cancel them in the till first. Then come back and tap “Check again”.', openNone: 'No open bills 👍', toKasse: 'Go to the till', recheck: 'Check again',
   outT: 'Was money taken out of the till?', outHint: 'This is recorded in the cash book:', outIn: 'Put in', outOut: 'Taken out', outNone: 'Nothing was taken out today.', outMissing: 'Something missing? Record it in the cash book first, then “Check again”.', outOk: 'Yes, correct',
   cardT: 'Card terminal', cardHow: ['Press “Kassenschnitt” on the card terminal.', 'Wait for the slip.', 'Type the total here.'], cardIn: 'Total from the terminal', cardCheck: 'Check', cardOk: 'Correct! Cards match ✅', cardBad: (t, s) => `Does not match: terminal ${t}, till ${s}`, cardWhy: 'Why?', noCard: 'No card payments today.',
   countT: 'Count the money in the till', countHint: 'Tap a note or coin (+1) or type the number.', notes: 'Notes', coins: 'Coins', sum: 'Counted', countDone: 'Done counting',
   resOk: 'Great, the till is correct! ✅', resRecount: 'Hmm, that doesn’t quite match.', resRecountHint: 'Please count once more, calmly.', recount: 'Count again',
   resBad: 'The till does not match', resExp: 'Expected', resCnt: 'Counted', resDiff: 'Difference', over: 'too much', short: 'too little', resWhy: 'What happened?', why: { 'wrong-change': 'Gave wrong change', unrecorded: 'Expense not recorded', 'cash-as-card': 'Cash booked as card', 'card-as-cash': 'Card booked as cash', 'terminal-error': 'Terminal error', unknown: 'I don’t know' },
   noteOpt: 'Note (optional)',
   flT: 'Change for tomorrow', flHint: 'Put this money back in the till. The rest goes in the envelope.', flTarget: 'Amount for tomorrow', flKeep: 'Stays in the till', flDep: 'Into the envelope', flNotExact: v => `Not possible exactly – ${v} stays.`,
   cfT: 'Check everything and close', cfWarn: 'After closing nothing can be changed.', sales: 'Sales', cash: 'Cash', card: 'Card', close: '🔒 Close for good', closeDay: '✅ Finish practice',
   real: '⚠️ This is a real closing. Afterwards it cannot be changed or deleted.',
   emptyWarn: '⚠️ This day has no sales. If you are only testing: do NOT close – switch on practice mode in the till. A real closing cannot be deleted.',
   emptyYes: 'Yes, the day really had no sales', no: 'No, go back',
   cfmT: 'Really close for good?', cfmBody: (d, s, c) => `Day ${d} · Sales ${s} · Counted ${c}. This cannot be undone.`, cfmYes: 'Yes, close for good',
   doneT: 'Done! The day is closed 🎉', doneTrain: 'Practice finished – nothing saved.', doneHint: 'Print both slips: the closing (Z-Bon) for the file, put the till slip in the drawer.', prZ: '🧾 Print closing', prDrawer: '🖨️ Print till slip', printed: 'Printed ✅', home: 'To the till',
   err: { ALREADY_CLOSED: 'This day is already closed.', COUNT_REQUIRED: 'Counted cash is missing.', FUTURE_DAY: 'The day is in the future.', FORBIDDEN: 'No permission.', DENOMINATIONS_MISMATCH: 'Counting does not match the amount.', BAD_LEAVE: 'Invalid amount for tomorrow.', BAD_DENOMINATIONS: 'Invalid counting.', BAD_OPENING: 'Invalid opening float.', TRAINING_NOT_SAVED: 'Practice is not saved.', PRINT_FAILED: 'Printer not responding.', gen: 'Error – please try again.' },
  },
 };
 LOGIC.T = T;
 if (typeof module !== 'undefined' && module.exports) module.exports = LOGIC;
 if (typeof document === 'undefined') return;
 window.FLAMO_CLOSING_WIZARD = LOGIC;
 const lang = () => { try { const l = window.NARA_LANG ? window.NARA_LANG.get() : localStorage.getItem('nara-kasse-language'); return T[l] ? l : 'de'; } catch (e) { return 'de'; } };
 const tr = k => { const v = T[lang()][k]; return v !== undefined ? v : T.de[k]; };
 const $ = s => document.querySelector(s);
 const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
 const dmy = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '') ? d.slice(8) + '.' + d.slice(5, 7) + '.' + d.slice(0, 4) : (d || '');
 const trainingOn = () => { try { return localStorage.getItem('nara-kasse-training') === '1'; } catch (e) { return false; } };

 // ───────── رسومات (SVG بدون مكتبات) ─────────
 const NOTE_COLORS = { 50000: ['#b28ab8', '#7a4f80'], 20000: ['#e8c25a', '#a8811e'], 10000: ['#7fbf7a', '#3d7a38'], 5000: ['#f0a35e', '#b8641c'], 2000: ['#6fa3d9', '#2f5f99'], 1000: ['#e57f7f', '#a33b3b'], 500: ['#a9b3bd', '#5f6b77'] };
 function moneySvg(c) {
  if (c >= 500) {
   const [l, d] = NOTE_COLORS[c], v = c / 100;
   return `<svg class="money note" viewBox="0 0 120 62" role="img" aria-label="${v} €"><defs><linearGradient id="cwg${c}" x1="0" x2="1"><stop offset="0" stop-color="${l}"/><stop offset="1" stop-color="${d}"/></linearGradient></defs><rect x="1" y="1" width="118" height="60" rx="5" fill="url(#cwg${c})" stroke="${d}" stroke-width="1.5"/><rect x="6" y="6" width="108" height="50" rx="3" fill="none" stroke="#fff" stroke-opacity=".45" stroke-dasharray="3 3"/><circle cx="88" cy="31" r="17" fill="#fff" fill-opacity=".25"/><text x="88" y="38" text-anchor="middle" font-size="20" font-weight="800" fill="#fff">€</text><text x="10" y="40" font-size="${v >= 100 ? 26 : 30}" font-weight="900" fill="#fff">${v}</text><text x="10" y="54" font-size="8" fill="#fff" letter-spacing="2">EURO</text></svg>`;
  }
  const bi = c === 200 || c === 100, face = bi ? (c === 200 ? '#d4d8dd' : '#e2c055') : c >= 10 ? '#e9c95a' : '#d08a5a', rim = bi ? (c === 200 ? '#e2c055' : '#d4d8dd') : c >= 10 ? '#c9a73a' : '#a8653a';
  const r = 30 * ({ 200: 1, 100: .94, 50: .98, 20: .88, 10: .8, 5: .86, 2: .76, 1: .68 }[c]), lb = c >= 100 ? c / 100 + '€' : String(c);
  return `<svg class="money coin" viewBox="0 0 64 64" role="img" aria-label="${esc(denLabel(c))}"><circle cx="32" cy="32" r="${r}" fill="${rim}" stroke="#0003"/><circle cx="32" cy="32" r="${r * .74}" fill="${face}"/><text x="32" y="${c >= 100 ? 38 : 34}" text-anchor="middle" font-size="${r * .55}" font-weight="900" fill="#3b2f12">${lb}</text>${c < 100 ? `<text x="32" y="${34 + r * .4}" text-anchor="middle" font-size="${r * .3}" font-weight="700" fill="#3b2f12">ct</text>` : ''}</svg>`;
 }
 const ILL = {
  terminal: `<svg class="illus" viewBox="0 0 220 260" aria-hidden="true"><rect x="40" y="10" width="140" height="240" rx="18" fill="#2b3440"/><rect x="55" y="28" width="110" height="70" rx="6" fill="#bfe3ff"/><text x="110" y="58" text-anchor="middle" font-size="13" font-weight="700" fill="#1d3a55">Kassenschnitt</text><text x="110" y="80" text-anchor="middle" font-size="12" fill="#1d3a55">Summe: ????</text>${[0, 1, 2, 3].map(r => [0, 1, 2].map(c => `<rect x="${62 + c * 34}" y="${112 + r * 30}" width="28" height="22" rx="5" fill="#495566"/>`).join('')).join('')}<rect x="62" y="202" width="28" height="22" rx="5" fill="#e74c3c"/><g class="pulse"><rect x="130" y="202" width="28" height="22" rx="5" fill="#2ecc71"/><text x="144" y="218" text-anchor="middle" font-size="12" font-weight="900" fill="#fff">OK</text></g></svg>`,
  drawer: `<svg class="illus" viewBox="0 0 260 170" aria-hidden="true"><rect x="20" y="70" width="220" height="90" rx="10" fill="#334155"/><rect x="30" y="80" width="200" height="50" rx="6" fill="#1e293b"/>${[0, 1, 2, 3, 4].map(i => `<rect x="${38 + i * 39}" y="86" width="33" height="38" rx="3" fill="#0f172a"/>`).join('')}<rect x="42" y="90" width="25" height="30" rx="2" fill="#7fbf7a"/><rect x="81" y="92" width="25" height="28" rx="2" fill="#6fa3d9"/><rect x="120" y="94" width="25" height="26" rx="2" fill="#e57f7f"/><circle cx="170" cy="112" r="8" fill="#e9c95a"/><circle cx="178" cy="106" r="7" fill="#e2c055"/><circle cx="210" cy="112" r="6" fill="#d08a5a"/><rect x="110" y="140" width="40" height="8" rx="4" fill="#94a3b8"/><path d="M60 60l18-40h104l18 40z" fill="#475569"/><rect x="95" y="28" width="70" height="22" rx="4" fill="#22c55e"/><text x="130" y="44" text-anchor="middle" font-size="13" font-weight="800" fill="#fff">KASSE</text></svg>`,
 };
 const ico = (body) => `<svg class="ico" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
 const I = {
  ok: ico('<circle cx="24" cy="24" r="20"/><path d="M14 24l7 7 13-14"/>'), bad: ico('<circle cx="24" cy="24" r="20"/><path d="M16 16l16 16M32 16L16 32"/>'), warn: ico('<path d="M24 5L3 42h42z"/><path d="M24 19v11M24 36v0"/>'),
  receipt: ico('<path d="M12 5h24v38l-4-3-4 3-4-3-4 3-4-3-4 3z"/><path d="M18 15h12M18 22h12M18 29h7"/>'), out: ico('<rect x="4" y="20" width="32" height="20" rx="3"/><circle cx="20" cy="30" r="4"/><path d="M34 6h10v10M44 6L30 20"/>'),
  card: ico('<rect x="4" y="10" width="40" height="28" rx="4"/><path d="M4 18h40M10 30h10"/>'), coins: ico('<ellipse cx="20" cy="14" rx="12" ry="5"/><path d="M8 14v8c0 2.8 5.4 5 12 5s12-2.2 12-5v-8"/><path d="M16 30v4c0 2.8 5.4 5 12 5s12-2.2 12-5v-8c0-2.8-5.4-5-12-5"/>'),
  envelope: ico('<rect x="4" y="10" width="40" height="28" rx="3"/><path d="M4 12l20 14 20-14"/>'), lock: ico('<rect x="9" y="21" width="30" height="21" rx="3"/><path d="M15 21v-6a9 9 0 0 1 18 0v6"/><circle cx="24" cy="31" r="3"/>'),
  person: ico('<circle cx="24" cy="15" r="8"/><path d="M8 43c0-9 7-15 16-15s16 6 16 15"/>'), print: ico('<path d="M13 18V5h22v13"/><rect x="5" y="18" width="38" height="16" rx="3"/><path d="M13 28h22v15H13z"/>'),
 };

 // ───────── الحالة ─────────
 const STEPS = ['who', 'open', 'out', 'card', 'count', 'result', 'float', 'confirm', 'done'];
 const S = { step: 'who', day: '', report: null, status: null, user: null, training: trainingOn(), counts: {}, attempt: 1, evalRes: null, cashReason: '', card: { input: '', checked: false, reason: '' }, target: null, note: '', busy: false, msg: null, record: null, printedZ: false, printedDrawer: false };
 const canClose = () => !!S.user && (S.user.role === 'OWNER' || S.user.role === 'MANAGER');
 const counted = () => total(S.counts);
 const expected = () => S.report ? S.report.cash.expectedCents : 0;
 const cardSystem = () => S.report ? (S.report.revenue.cardCents || 0) : 0;
 const cardTerminal = () => toCents(S.card.input);
 const targetNow = () => S.target != null ? S.target : (S.report && S.report.cash.openingCents > 0 ? S.report.cash.openingCents : 15000);
 const split = () => splitFloat(S.counts, Math.min(targetNow(), counted()));
 // يوم بلا مبيعات أو صندوق معدود صفر → تنبيه خاص (غالباً تجربة)
 const emptyDay = () => !!S.report && (!(S.report.counts && S.report.counts.orders) || (S.step !== 'who' && counted() === 0));

 async function api(method, url, body) {
  try {
   const r = await fetch(url, { method, cache: 'no-store', headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
   let j = null; try { j = await r.json(); } catch (e) { /* مو JSON */ }
   return { ok: r.ok, status: r.status, json: j || {} };
  } catch (e) { return { ok: false, status: 0, json: {} }; }
 }
 const errText = j => tr('err')[j && j.code] || tr('err').gen;

 async function load() {
  const qs = new URLSearchParams({ mode: S.training ? 'ALL' : 'REAL' });
  const want = new URLSearchParams(location.search).get('day'); if (want && /^\d{4}-\d{2}-\d{2}$/.test(want)) qs.set('day', want);
  let r = await api('GET', '/api/day-closing/preview?' + qs);
  if (!r.ok && S.training && r.status === 403) { S.training = false; qs.set('mode', 'REAL'); r = await api('GET', '/api/day-closing/preview?' + qs); }
  if (!r.ok) { S.msg = { err: errText(r.json) }; return render(); }
  S.day = r.json.day; S.report = r.json.report; S.status = r.json.status;
  if (S.status && S.status.closed && S.step !== 'done') {
   const rr = await api('GET', '/api/day-closing/record?id=' + encodeURIComponent(S.status.closing.id));
   if (rr.ok) S.record = rr.json.record;
   S.step = 'done';
  }
  render();
 }

 // ───────── الشاشات ─────────
 const btn = (act, label, cls = '', extra = '') => `<button type="button" class="cw-btn ${cls}" data-act="${act}" data-testid="cw-${act}"${extra}>${label}</button>`;
 const bubble = (kind, title, body = '') => `<div class="cw-bubble ${kind}" data-testid="cw-bubble-${kind}">${I[kind === 'good' ? 'ok' : kind === 'bad' ? 'bad' : 'warn']}<div><b>${title}</b>${body ? `<p>${body}</p>` : ''}</div></div>`;
 const row = (a, b, cls = '') => `<div class="cw-row ${cls}"><span>${a}</span><b>${b}</b></div>`;

 function viewWho() {
  const u = S.user;
  let b = `<div class="cw-hero">${ILL.drawer}</div><h2>${I.person} ${tr('who')}</h2>`;
  b += u ? `<p class="cw-name" data-testid="cw-user">${esc(u.name || u.username || u.role)}</p>` : '';
  b += `<p class="cw-hint">${tr('whoHint')}</p><div class="cw-langs" id="cw-lang"></div>`;
  b += row(tr('day'), esc(dmy(S.day)));
  if (S.training) b += bubble('warn', tr('training'));
  else { b += `<div data-testid="cw-real">${bubble('bad', tr('real'))}</div>`; if (emptyDay()) b += `<div data-testid="cw-empty">${bubble('warn', tr('emptyWarn'))}</div>`; }
  if (u && !canClose() && !S.training) return b + bubble('bad', tr('noRight'));
  return b;
 }
 function viewOpen() {
  const o = S.report.open;
  if (!o.count) return `<h2>${I.receipt} ${tr('openNone')}</h2>` + bubble('good', tr('openNone'));
  return `<h2>${I.receipt} ${tr('openT')(o.count)}</h2>${bubble('warn', tr('openT')(o.count), tr('openHint'))}<ul class="cw-list" data-testid="cw-open-list">${o.rows.map(x => `<li><span>${esc(x.code || x.id)}</span><b>${eur(x.totalCents)}</b></li>`).join('')}</ul><div class="cw-actions"><a class="cw-btn" href="kasse.html" data-testid="cw-to-kasse">${tr('toKasse')}</a>${btn('recheck', '↻ ' + tr('recheck'), 'ghost')}</div>`;
 }
 function viewOut() {
  const c = S.report.cash;
  let b = `<h2>${I.out} ${tr('outT')}</h2>`;
  if (!c.withdrawalsCents && !c.depositsCents) b += bubble('good', tr('outNone'));
  else b += `<p class="cw-hint">${tr('outHint')}</p>` + (c.depositsCents ? row('+ ' + tr('outIn'), eur(c.depositsCents)) : '') + (c.withdrawalsCents ? row('− ' + tr('outOut'), eur(c.withdrawalsCents), 'strong') : '');
  return b + `<p class="cw-hint">${tr('outMissing')}</p><div class="cw-actions">${btn('recheck', '↻ ' + tr('recheck'), 'ghost')}</div>`;
 }
 function reasonBtns(kind, sel) {
  return `<div class="cw-reasons">${REASONS[kind].map(([id]) => `<button type="button" class="cw-chip${sel === id ? ' on' : ''}" data-act="reason-${kind}" data-id="${id}" data-testid="cw-reason-${kind}-${id}">${esc(tr('why')[id])}</button>`).join('')}</div>`;
 }
 function viewCard() {
  let b = `<h2>${I.card} ${tr('cardT')}</h2>`;
  if (!cardSystem()) b += `<p class="cw-hint">${tr('noCard')}</p>`;
  b += `<div class="cw-split"><div class="cw-hero">${ILL.terminal}</div><div><ol class="cw-how">${tr('cardHow').map(x => `<li>${esc(x)}</li>`).join('')}</ol>`;
  b += `<label class="cw-field">${tr('cardIn')}<input id="cw-card" data-testid="cw-card-input" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${esc(S.card.input)}"></label>${btn('card-check', tr('cardCheck'))}</div></div>`;
  if (S.card.checked) {
   const t = cardTerminal();
   if (t === cardSystem()) b += bubble('good', tr('cardOk'));
   else b += bubble('bad', tr('cardBad')(eur(t), eur(cardSystem())), tr('cardWhy')) + reasonBtns('card', S.card.reason);
  }
  return b;
 }
 function denTile(d) {
  const n = S.counts[d] || 0;
  return `<div class="cw-den ${d >= 500 ? 'is-note' : 'is-coin'}"><button type="button" class="cw-den-pic" data-act="plus" data-d="${d}" data-testid="cw-plus-${d}" aria-label="+1 ${esc(denLabel(d))}">${moneySvg(d)}</button><div class="cw-den-ctl"><button type="button" class="cw-mini" data-act="minus" data-d="${d}" aria-label="−1">−</button><input class="cw-num" data-d="${d}" data-testid="cw-count-${d}" inputmode="numeric" value="${n || ''}" placeholder="0"><button type="button" class="cw-mini" data-act="plus" data-d="${d}" aria-label="+1">+</button></div><small data-sub="${d}">${n ? eur(n * d) : ''}</small></div>`;
 }
 function viewCount() {
  return `<h2>${I.coins} ${tr('countT')}</h2><p class="cw-hint">${tr('countHint')}</p><h3>${tr('notes')}</h3><div class="cw-grid notes">${NOTES.map(denTile).join('')}</div><h3>${tr('coins')}</h3><div class="cw-grid coins">${COINS.map(denTile).join('')}</div><div class="cw-total">${tr('sum')}: <b id="cw-total" data-testid="cw-total">${eur(counted())}</b></div>`;
 }
 function viewResult() {
  const e = S.evalRes;
  if (e.status === 'ok') return `<h2>${I.ok} ${tr('resOk')}</h2>` + bubble('good', tr('resOk')) + (e.revealExpected ? row(tr('resExp'), eur(expected())) : '') + row(tr('resCnt'), eur(counted()), 'strong');
  if (e.status === 'recount') return `<h2>${I.warn} ${tr('resRecount')}</h2>` + bubble('warn', tr('resRecount'), tr('resRecountHint')) + `<div class="cw-actions">${btn('recount', '↻ ' + tr('recount'), 'big')}</div>`;
  const d = e.diff;
  return `<h2>${I.bad} ${tr('resBad')}</h2>` + bubble('bad', tr('resBad')) + row(tr('resExp'), eur(expected())) + row(tr('resCnt'), eur(counted())) + row(tr('resDiff'), `${eur(Math.abs(d))} ${d > 0 ? tr('over') : tr('short')}`, 'strong ' + (d > 0 ? 'over' : 'short')) +
   `<h3>${tr('resWhy')}</h3>` + reasonBtns('cash', S.cashReason) + `<div class="cw-actions">${btn('recount', '↻ ' + tr('recount'), 'ghost')}</div>`;
 }
 function moneyList(counts) {
  const items = DEN.filter(d => counts[d]);
  return items.length ? `<div class="cw-money">${items.map(d => `<div class="cw-m">${moneySvg(d)}<b>× ${counts[d]}</b></div>`).join('')}</div>` : '<p class="cw-hint">–</p>';
 }
 function viewFloat() {
  const sp = split();
  return `<h2>${I.lock} ${tr('flT')}</h2><p class="cw-hint">${tr('flHint')}</p><label class="cw-field small">${tr('flTarget')}<input id="cw-target" data-testid="cw-target" inputmode="decimal" value="${(targetNow() / 100).toFixed(2).replace('.', ',')}"></label>` +
   (sp.exact ? '' : bubble('warn', tr('flNotExact')(eur(sp.keepTotal)))) +
   `<div class="cw-two"><section class="cw-box keep" data-testid="cw-keep"><h3>${I.lock} ${tr('flKeep')}: <b>${eur(sp.keepTotal)}</b></h3>${moneyList(sp.keep)}</section><section class="cw-box dep" data-testid="cw-deposit"><h3>${I.envelope} ${tr('flDep')}: <b>${eur(sp.depositTotal)}</b></h3>${moneyList(sp.deposit)}</section></div>`;
 }
 function viewConfirm() {
  const R = S.report, sp = split();
  let b = `<h2>${I.ok} ${tr('cfT')}</h2>` + row(tr('day'), esc(dmy(S.day))) + row(tr('sales'), eur(R.net.grossCents), 'strong') + row(tr('cash'), eur(R.revenue.cashCents)) + row(tr('card'), eur(R.revenue.cardCents));
  b += row(tr('resExp'), eur(expected())) + row(tr('resCnt'), eur(counted()), 'strong') + row(tr('resDiff'), eur(counted() - expected())) + row(tr('flKeep'), eur(sp.keepTotal)) + row(tr('flDep'), eur(sp.depositTotal));
  b += `<label class="cw-field">${tr('noteOpt')}<textarea id="cw-note" maxlength="200">${esc(S.note)}</textarea></label>`;
  if (S.training) return b + bubble('warn', tr('training')) + `<div class="cw-actions">${btn('close', tr('closeDay'), 'go big', S.busy ? ' disabled' : '')}</div>`;
  return b + bubble('bad', tr('real')) + (emptyDay() ? bubble('warn', tr('emptyWarn')) : '') + `<div class="cw-actions">${btn('close', tr('close'), 'stop big', S.busy ? ' disabled' : '')}</div>`;
 }
 function viewDone() {
  const already = S.record && !S.justClosed;
  let b = already ? `<h2>${I.lock} ${tr('closedT')}</h2><p class="cw-hint">${tr('closedHint')(esc(S.record.number))}</p>` : `<div class="cw-hero party">${ILL.drawer}</div><h2 data-testid="cw-done">${S.training ? tr('doneTrain') : tr('doneT')}</h2>`;
  b += `<p class="cw-hint">${tr('doneHint')}</p><div class="cw-actions col">`;
  if (S.record) b += btn('print-z', tr('prZ') + (S.printedZ ? ' · ' + tr('printed') : ''), 'big');
  b += btn('print-drawer', tr('prDrawer') + (S.printedDrawer ? ' · ' + tr('printed') : ''), 'big') + `<a class="cw-btn ghost" href="kasse.html">${tr('home')}</a></div>`;
  return b;
 }

 // متى مسموح "التالي"
 function canNext() {
  switch (S.step) {
   case 'who': return !!S.report && (S.training || canClose());
   case 'open': return S.report.open.count === 0;
   case 'card': { const t = cardTerminal(); return S.card.checked && t != null && (t === cardSystem() || !!S.card.reason); }
   case 'out': return true;
   case 'count': return true;
   case 'result': return S.evalRes && (S.evalRes.status === 'ok' || (S.evalRes.status === 'mismatch' && !!S.cashReason));
   case 'float': return true;
   default: return false;
  }
 }
 // نافذة التأكيد قبل التسكير الحقيقي: (يوم فاضي ←) تأكيد نهائي
 function dialogHtml() {
  if (!S.dialog || S.step !== 'confirm') return '';
  const empty = S.dialog === 'empty';
  const body = empty ? `${I.warn}<p>${tr('emptyWarn')}</p>` : `${I.lock}<h3>${tr('cfmT')}</h3><p>${esc(tr('cfmBody')(dmy(S.day), eur(S.report.net.grossCents), eur(counted())))}</p>`;
  return `<div class="cw-modal" role="dialog" aria-modal="true" data-testid="cw-dialog-${S.dialog}"><div class="cw-modal-box ${empty ? 'warn' : 'bad'}">${body}<div class="cw-actions col">${btn('dlg-yes', empty ? tr('emptyYes') : tr('cfmYes'), empty ? 'big' : 'stop big')}${btn('dlg-no', tr('no'), 'ghost big')}</div></div></div>`;
 }
 const VIEWS = { who: viewWho, open: viewOpen, out: viewOut, card: viewCard, count: viewCount, result: viewResult, float: viewFloat, confirm: viewConfirm, done: viewDone };

 function render() {
  document.title = tr('title');
  document.body.classList.toggle('nara-training', !!S.training);
  $('#cw-h1').textContent = tr('h1'); $('#cw-back').textContent = tr('back'); $('#cw-classic').textContent = tr('classic');
  const root = $('#cw-app');
  if (!S.report) { root.innerHTML = S.msg && S.msg.err ? bubble('bad', esc(S.msg.err)) : `<p class="cw-hint">${tr('loading')}</p>`; return; }
  const i = STEPS.indexOf(S.step), shown = STEPS.length - 1;
  const dots = STEPS.slice(0, shown).map((s, k) => `<i class="${k < i ? 'done' : k === i ? 'now' : ''}"></i>`).join('');
  const prog = S.step === 'done' ? '' : `<div class="cw-prog"><div class="cw-dots">${dots}</div><span data-testid="cw-step">${tr('step')(i + 1, shown)}</span></div>`;
  const msg = S.msg ? bubble(S.msg.err ? 'bad' : 'good', esc(S.msg.err || S.msg.ok)) : '';
  let nav = '';
  if (S.step !== 'done' && S.step !== 'confirm') {
   const nextLabel = S.step === 'who' ? tr('start') : S.step === 'out' ? tr('outOk') : S.step === 'count' ? tr('countDone') : tr('next');
   const hideNext = S.step === 'result' && S.evalRes && S.evalRes.status === 'recount';
   nav = `<nav class="cw-nav">${i > 0 ? btn('prev', tr('prev'), 'ghost') : '<span></span>'}${hideNext ? '' : btn('next', nextLabel, 'go', canNext() ? '' : ' disabled')}</nav>`;
  } else if (S.step === 'confirm') nav = `<nav class="cw-nav">${btn('prev', tr('prev'), 'ghost')}<span></span></nav>`;
  root.innerHTML = prog + msg + `<section class="cw-card" data-step="${S.step}" data-testid="cw-step-${S.step}">${VIEWS[S.step]()}</section>` + nav + dialogHtml();
  if (S.step === 'who' && window.NARA_LANG) window.NARA_LANG.mountSwitcher($('#cw-lang'), { reload: false });
 }
 function refreshCount() {
  const t = $('#cw-total'); if (t) t.textContent = eur(counted());
  for (const d of DEN) { const s = document.querySelector(`[data-sub="${d}"]`); if (s) s.textContent = S.counts[d] ? eur(S.counts[d] * d) : ''; const inp = document.querySelector(`.cw-num[data-d="${d}"]`); if (inp && document.activeElement !== inp) inp.value = S.counts[d] || ''; }
 }
 function go(step) { S.step = step; S.msg = null; render(); try { window.scrollTo({ top: 0 }); } catch (e) { /* ok */ } }
 function next() {
  if (!canNext()) return;
  if (S.step === 'count') { S.evalRes = evaluateCount({ expected: expected(), counted: counted(), attempt: S.attempt }); return go('result'); }
  go(STEPS[STEPS.indexOf(S.step) + 1]);
 }
 function prev() {
  if (S.step === 'result') return go('count');
  const i = STEPS.indexOf(S.step); if (i > 0) go(STEPS[i - 1]);
 }

 function printHtml(html) {
  const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'; f.setAttribute('data-testid', 'cw-print-frame');
  f.srcdoc = html; f.onload = () => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { /* ok */ } setTimeout(() => f.remove(), 60000); };
  document.body.appendChild(f);
 }
 function drawerSlip() {
  const rec = S.record, cnt = rec && rec.count;
  // بعد إعادة الفتح: من التقفيلة المحفوظة؛ غير هيك من العدّ الحالي
  const counts = cnt && cnt.denominations ? norm(cnt.denominations) : norm(S.counts);
  const keepTarget = cnt && cnt.leaveCents != null ? cnt.leaveCents : Math.min(targetNow(), counted());
  const sp = splitFloat(counts, keepTarget);
  const c = rec && rec.report ? rec.report.cash : S.report.cash;
  return drawerSlipHtml({ day: S.day, number: rec && rec.number, cashier: S.user && (S.user.name || S.user.username), openingCents: c.openingCents, countedCents: cnt && cnt.countedCents != null ? cnt.countedCents : total(counts), keep: sp.keep, keepTotal: sp.keepTotal, deposit: sp.deposit, depositTotal: sp.depositTotal, training: S.training });
 }
 async function printZ() {
  if (!S.record) return;
  const r = await api('POST', '/api/day-closing/print', { id: S.record.id });
  if (!r.ok) { S.msg = { err: errText(r.json) }; return render(); }
  if (!r.json.mode || r.json.mode === 'browser') { const P = window.NARA_CLOSING_PRINT; if (P) printHtml(P.receiptHtml(r.json.record, { copyNumber: r.json.copyNumber })); }
  S.printedZ = true; render();
 }
 async function closeDay() {
  if (S.busy) return;
  const sp = split(), cn = counted();
  const note = buildNote({ cardTerminalCents: cardTerminal(), cardSystemCents: cardSystem(), cardReason: S.card.reason, cashReason: S.cashReason, cashDiffCents: cn - expected(), attempts: S.attempt, extra: S.note });
  if (S.training) { S.justClosed = true; S.record = null; return go('done'); }
  S.busy = true; render();
  const body = { day: S.day, countedCents: cn, leaveCents: sp.keepTotal, note, denominations: Object.fromEntries(DEN.filter(d => S.counts[d]).map(d => [String(d), S.counts[d]])) };
  const r = await api('POST', '/api/day-closing/close', body);
  S.busy = false;
  if (!r.ok) { S.msg = { err: errText(r.json) }; if (r.json && r.json.code === 'ALREADY_CLOSED') { S.step = 'who'; return load(); } return render(); }
  S.record = r.json.record; S.justClosed = true; go('done');
 }

 function bind() {
  const app = $('#cw-app');
  app.addEventListener('click', e => {
   const a = e.target.closest('[data-act]'); if (!a || a.disabled) return;
   const act = a.dataset.act, d = Number(a.dataset.d);
   if (act === 'next') next();
   else if (act === 'prev') prev();
   else if (act === 'recheck') { S.msg = null; load(); }
   else if (act === 'plus' || act === 'minus') { S.counts[d] = Math.max(0, (S.counts[d] || 0) + (act === 'plus' ? 1 : -1)); refreshCount(); }
   else if (act === 'card-check') { S.card.checked = cardTerminal() != null; S.card.reason = ''; render(); }
   else if (act === 'reason-card') { S.card.reason = a.dataset.id; render(); }
   else if (act === 'reason-cash') { S.cashReason = a.dataset.id; render(); }
   else if (act === 'recount') { S.attempt += 1; S.cashReason = ''; go('count'); }
   else if (act === 'close') { if (S.training) closeDay(); else { S.dialog = emptyDay() ? 'empty' : 'confirm'; render(); } }
   else if (act === 'dlg-no') { S.dialog = null; render(); }
   else if (act === 'dlg-yes') { if (S.dialog === 'empty') { S.dialog = 'confirm'; render(); } else { S.dialog = null; closeDay(); } }
   else if (act === 'print-z') printZ();
   else if (act === 'print-drawer') { printHtml(drawerSlip()); S.printedDrawer = true; render(); }
  });
  app.addEventListener('input', e => {
   const t = e.target;
   if (t.classList.contains('cw-num')) { const n = Math.floor(Number(String(t.value).replace(/\D/g, '')) || 0); S.counts[Number(t.dataset.d)] = Math.max(0, n); refreshCount(); }
   else if (t.id === 'cw-card') { S.card.input = t.value; if (S.card.checked) { S.card.checked = false; S.card.reason = ''; const nb = $('[data-act="next"]'); if (nb) nb.disabled = true; } }
   else if (t.id === 'cw-note') S.note = t.value.slice(0, 200);
  });
  app.addEventListener('change', e => {
   if (e.target.id === 'cw-target') { const v = toCents(e.target.value); if (v != null) S.target = v; render(); }
  });
  app.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'cw-card') { e.preventDefault(); $('[data-act="card-check"]').click(); } });
  window.addEventListener('nara-lang', () => render());
 }

 function boot() {
  bind(); render();
  api('GET', '/api/auth/me').then(r => { S.user = (r.json && r.json.user) || null; render(); });
  load();
 }
 document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', boot) : boot();
})();
