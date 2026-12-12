'use strict';
// Gemeinsamer Beleg-Eingang (accounting-home, banking, inventory-foundation): Dateien rein → KI sortiert → Entwurf am richtigen Ort.
// Freigabe nur per Klick des Inhabers. Mount: <section id="doc-router"></section>. Sprache: <html lang> (FT / nara-i18n setzen sie).
(() => {
  const L = {
    title: { de: 'Belege einwerfen', ar: 'صندوق المستندات', en: 'Drop documents' },
    help: { de: 'Rechnung, Nebenkosten, Plattform-Abrechnung oder Kontoauszug — einfach hier rein. Die KI sortiert, alles bleibt Entwurf bis du freigibst.', ar: 'فاتورة، مصروف، كشف منصة أو كشف بنك — ارميه هون. الذكاء الاصطناعي بيصنّفو، وكلشي بيضل مسودة لحتى توافق.', en: 'Invoice, running cost, platform statement or bank statement — drop it here. AI sorts it; everything stays a draft until you approve.' },
    pick: { de: 'Dateien wählen oder hierher ziehen (PDF, Foto, CSV · max. {n})', ar: 'اختار ملفات أو اسحبها لهون (PDF، صورة، CSV · أكتر شي {n})', en: 'Choose or drag files here (PDF, photo, CSV · max {n})' },
    noKey: { de: 'Ohne ANTHROPIC_API_KEY in .env werden nur CSV und eindeutige Dateinamen erkannt — den Rest wählst du selbst.', ar: 'بلا ANTHROPIC_API_KEY بـ .env بس الـ CSV والأسماء الواضحة بتنعرف — الباقي بتختارو إنت.', en: 'Without ANTHROPIC_API_KEY in .env only CSV and clear file names are recognised — you choose the rest.' },
    sending: { de: 'Wird hochgeladen…', ar: 'عم يرفع…', en: 'Uploading…' },
    sent: { de: '{n} angekommen — wird sortiert', ar: 'وصل {n} — عم يتصنّف', en: '{n} received — sorting' },
    dup: { de: 'schon da', ar: 'موجود من قبل', en: 'already there' },
    fail: { de: 'Hochladen fehlgeschlagen', ar: 'ما زبط الرفع', en: 'Upload failed' },
    owner: { de: 'Nur der Inhaber', ar: 'بس المالك', en: 'Owner only' },
    list: { de: 'Eingegangene Belege', ar: 'المستندات الواردة', en: 'Incoming documents' },
    none: { de: 'Noch nichts eingegangen', ar: 'لسا ما وصل شي', en: 'Nothing yet' },
    more: { de: 'Alle zeigen ({n})', ar: 'اعرض الكل ({n})', en: 'Show all ({n})' },
    t_PURCHASE_INVOICE: { de: 'Einkaufsrechnung', ar: 'فاتورة شراء', en: 'Purchase invoice' }, t_EXPENSE: { de: 'Ausgabe', ar: 'مصروف', en: 'Expense' },
    t_PLATFORM_STATEMENT: { de: 'Plattform-Abrechnung', ar: 'كشف منصة', en: 'Platform statement' }, t_BANK_STATEMENT: { de: 'Kontoauszug', ar: 'كشف بنك', en: 'Bank statement' }, t_UNKNOWN: { de: 'Unklar', ar: 'مو واضح', en: 'Unclear' },
    c_RENT: { de: 'Miete', ar: 'إيجار', en: 'Rent' }, c_ENERGY: { de: 'Energie', ar: 'كهربا وغاز ومي', en: 'Energy' }, c_TELECOM: { de: 'Telefon / Internet', ar: 'تلفون وإنترنت', en: 'Phone / internet' }, c_INSURANCE: { de: 'Versicherung / Beiträge', ar: 'تأمين واشتراكات', en: 'Insurance / fees' },
    c_VEHICLE: { de: 'Fahrzeug', ar: 'سيارة', en: 'Vehicle' }, c_MARKETING: { de: 'Werbung', ar: 'تسويق', en: 'Marketing' }, c_EQUIPMENT_SMALL: { de: 'Wartung / Kleingeräte', ar: 'صيانة ومعدات صغيرة', en: 'Maintenance / small equipment' }, c_BANK_FEES: { de: 'Bank / Zahlung', ar: 'بنك ودفع', en: 'Bank / payment' }, c_FEES: { de: 'Gebühren / Behörden', ar: 'رسوم ودوائر رسمية', en: 'Fees / authorities' }, c_OTHER: { de: 'Sonstiges', ar: 'متفرقات', en: 'Other' },
    s_QUEUED: { de: 'wartet', ar: 'بالدور', en: 'queued' }, s_ROUTING: { de: 'wird gelesen…', ar: 'عم ينقرا…', en: 'reading…' }, s_ROUTED: { de: 'wartet auf Freigabe', ar: 'بانتظار موافقتك', en: 'awaiting approval' },
    s_NEEDS_TYPE: { de: 'Art wählen', ar: 'اختار النوع', en: 'choose type' }, s_FAILED: { de: 'nicht gelesen', ar: 'ما انقرا', en: 'not read' }, s_DUPLICATE: { de: 'doppelt', ar: 'مكررة', en: 'duplicate' }, s_APPROVED: { de: 'freigegeben ✅', ar: 'معتمد ✅', en: 'approved ✅' },
    s_FILED: { de: 'abgelegt 📎', ar: 'محفوظ كمرجع 📎', en: 'filed 📎' },
    k_COLLECTIVE_INVOICE: { de: 'Sammelrechnung', ar: 'فاتورة مجمّعة', en: 'Collective invoice' }, k_DELIVERY_NOTE: { de: 'Lieferschein', ar: 'ورقة توصيل', en: 'Delivery note' },
    k_ORDER_CONFIRMATION: { de: 'Bestellnachweis', ar: 'إشعار طلب', en: 'Order confirmation' }, k_CREDIT_NOTE: { de: 'Gutschrift', ar: 'إشعار دائن', en: 'Credit note' }, k_PAYMENT_SLIP: { de: 'Kartenbeleg', ar: 'إيصال دفع بالكرت', en: 'Card payment slip' },
    filedHint: { de: 'Keine Rechnung — nur als Nachweis gespeichert, zählt nicht als Ausgabe. Falls der Lieferant keine Rechnung schickt: «Art ändern» → Einkaufsrechnung.', ar: 'مش فاتورة — انحفظ كمرجع بس وما بينحسب مصروف. إذا المورّد ما بيبعت فاتورة: «غيّر النوع» ← فاتورة شراء.', en: 'Not an invoice — stored as reference only, not counted as expense. If the supplier sends no invoice: «Change type» → purchase invoice.' },
    linkedTo: { de: 'gehört zur Sammelrechnung {n}', ar: 'تابعة للفاتورة المجمّعة {n}', en: 'belongs to collective invoice {n}' },
    incl: { de: 'enthält {n} Lieferscheine', ar: 'فيها {n} ورقة توصيل', en: 'includes {n} delivery notes' },
    dupWarn: { de: 'Mögliche Doppelbuchung mit: {l}', ar: 'ممكن تكون مكررة مع: {l}', en: 'Possible duplicate of: {l}' },
    r_SAME_NUMBER: { de: 'gleiche Nummer', ar: 'نفس الرقم', en: 'same number' }, r_CONTAINS_DELIVERY_NOTE: { de: 'Lieferschein steckt in dieser Sammelrechnung', ar: 'ورقة توصيل جوّا هالفاتورة المجمّعة', en: 'delivery note inside this collective invoice' }, r_IN_COLLECTIVE_INVOICE: { de: 'steckt schon in Sammelrechnung', ar: 'موجودة بفاتورة مجمّعة', en: 'already in a collective invoice' }, r_SAME_AMOUNT_DAY: { de: 'gleicher Laden, Tag und Betrag (Kartenbeleg?)', ar: 'نفس المحل واليوم والمبلغ (إيصال كرت؟)', en: 'same shop, day and amount (card slip?)' },
    dupOf: { de: 'Dieselbe Rechnung {n} ist schon da ({f}) — zählt nicht doppelt. Ignorieren oder trotzdem freigeben.', ar: 'نفس الفاتورة {n} موجودة من قبل ({f}) — ما بتنحسب مرتين. تجاهلها أو اعتمدها إذا متأكد.', en: 'Same invoice {n} already exists ({f}) — not counted twice. Ignore it or approve anyway.' },
    purchOk: { de: 'Einkauf gespeichert: {n} Positionen (Name + Menge), Lager unverändert', ar: 'انحفظ المشتريات: {n} بند (الاسم + الكمية)، المخزون ما تغيّر', en: 'Purchase saved: {n} lines (name + quantity), stock unchanged' },
    purchNone: { de: 'Keine Positionen gelesen — in «Rechnung prüfen» ergänzen', ar: 'ما انقرت بنود — كمّلها بـ «مراجعة الفواتير»', en: 'No lines read — complete them in invoice review' },
    stockOk: { de: 'Lager gebucht: {n} Positionen', ar: 'انحجز بالمخزون: {n} بند', en: 'Stock booked: {n} lines' },
    stockOpen: { de: 'Lager NICHT gebucht: {k} von {n} Positionen noch keinem Artikel zugeordnet — in «Rechnung prüfen» zuordnen', ar: 'المخزون ما انحجز: {k} من {n} بند لسا مو مربوطة بصنف — اربطها بـ «مراجعة الفواتير»', en: 'Stock NOT booked: {k} of {n} lines not assigned to an item yet — assign them in invoice review' },
    stockAdded: { de: '{n} Zeilen ins Lager', ar: '{n} سطر انضافوا للمخزون', en: '{n} lines into stock' },
    stockNoCard: { de: '{k} ohne Karte → 🃏', ar: '{k} بدون بطاقة ← 🃏', en: '{k} without card → 🃏' },
    stockNoQty: { de: '{k} ohne Menge', ar: '{k} بدون كمية', en: '{k} without quantity' },
    stockDup: { de: '{k} schon über Lieferschein drin', ar: '{k} داخلين من قبل بورقة التوصيل', en: '{k} already in via delivery note' },
    stockBefore: { de: 'vor dem Startdatum des Wareneingangs — Lager unverändert', ar: 'قبل تاريخ بداية إدخال البضاعة — المخزون ما تغيّر', en: 'before the goods-receipt start date — stock unchanged' },
    stockNone: { de: 'Lager nicht gebucht: keine Positionen gelesen — in «Rechnung prüfen» ergänzen', ar: 'المخزون ما انحجز: ما انقرت بنود — كمّلها بـ «مراجعة الفواتير»', en: 'Stock not booked: no lines read — complete them in invoice review' },
    pagesMerged: { de: 'Alle {n} Seiten zusammengeführt', ar: 'انضمّت كل الصفحات ({n}) بفاتورة وحدة', en: 'All {n} pages combined into one invoice' },
    pagesMissing: { de: 'Erst {h} von {n} Seiten da — die restlichen Seiten noch hochladen', ar: 'وصلت {h} من {n} صفحات — ارفع باقي الصفحات', en: 'Only {h} of {n} pages so far — upload the remaining pages' },
    askPages: { de: 'Es fehlen Seiten: erst {h} von {n} da. Beträge können unvollständig sein.\n\nTrotzdem freigeben?', ar: 'في صفحات ناقصة: وصل {h} من {n}. ممكن تكون المبالغ ناقصة.\n\nبدك تعتمدها رغم هيك؟', en: 'Pages missing: only {h} of {n} so far. Amounts may be incomplete.\n\nApprove anyway?' },
    dismiss: { de: 'Ignorieren', ar: 'تجاهل', en: 'Ignore' },
    reread: { de: 'Neu lesen', ar: 'اقرا من جديد', en: 'Read again' }, okReread: { de: 'Wird neu gelesen …', ar: 'عم ينقرا من جديد …', en: 'Reading again …' },
    receiptPart: { de: 'Bon {i} von der gescannten Seite', ar: 'إيصال {i} من الورقة الممسوحة', en: 'Receipt {i} from the scanned page' },
    askDismiss: { de: '«{f}» ignorieren?\nVerschwindet aus dem Eingang, wird nicht gebucht. Die Datei bleibt im Archiv.', ar: 'نتجاهل «{f}»؟\nبيختفي من الوارد وما بينحسب. الملف بيضل بالأرشيف.', en: 'Ignore «{f}»?\nDisappears from the inbox, nothing is booked. The file stays in the archive.' },
    okDismiss: { de: 'Ignoriert ✅', ar: 'انتجاهل ✅', en: 'Ignored ✅' },
    aiChecked: { de: 'Automatisch gebucht nach 3 KI-Prüfungen — persönliche Prüfung offen', ar: 'انحجزت أوتوماتيك بعد 3 فحوصات بالـ AI — لسا بدها فحص شخصي', en: 'Auto-booked after 3 AI checks — personal review pending' },
    aiReviewed: { de: 'Persönlich geprüft ({b})', ar: 'انفحصت شخصياً ({b})', en: 'Personally reviewed ({b})' },
    autoFail: { de: 'Nicht automatisch gebucht ({r}) — bitte selbst prüfen', ar: 'ما انحجزت أوتوماتيك ({r}) — راجعها إنت', en: 'Not auto-booked ({r}) — please check yourself' },
    markReviewed: { de: 'Selbst geprüft', ar: 'فحصتها بنفسي', en: 'I checked it' },
    collector: { de: 'Sammler', ar: 'جامع', en: 'collector' },
    lanchNow: { de: 'LANCH- + Lieferando-Rechnungen jetzt holen', ar: 'اسحب فواتير LANCH و Lieferando هلأ', en: 'Fetch LANCH + Lieferando invoices now' },
    lanchRun: { de: 'LANCH wird abgefragt …', ar: 'عم نسحب من LANCH …', en: 'Fetching from LANCH …' },
    lanchDone: { de: 'LANCH fertig: {r}', ar: 'خلص LANCH: {r}', en: 'LANCH done: {r}' },
    lanchFail: { de: 'LANCH ging nicht ({r}) — Protokoll: logs/lanch.log', ar: 'LANCH ما زبط ({r}) — السجل: logs/lanch.log', en: 'LANCH failed ({r}) — log: logs/lanch.log' },
    lanchSetup: { de: 'Auf dem Ladenrechner einmal Flamo-Sammler-Einrichten.cmd starten.', ar: 'شغّل Flamo-Sammler-Einrichten.cmd مرة وحدة على جهاز المحل.', en: 'Run Flamo-Sammler-Einrichten.cmd once on the shop PC.' },
    askDup: { de: 'Achtung, möglicherweise doppelt:\n{l}\n\nTrotzdem freigeben?', ar: 'انتبه، ممكن تكون مكررة:\n{l}\n\nبدك تعتمدها رغم هيك؟', en: 'Careful, possibly a duplicate:\n{l}\n\nApprove anyway?' },
    approve: { de: 'Freigeben', ar: 'اعتمد', en: 'Approve' }, open: { de: 'Öffnen', ar: 'افتح', en: 'Open' }, retype: { de: 'Art ändern', ar: 'غيّر النوع', en: 'Change type' }, apply: { de: 'Übernehmen', ar: 'طبّق', en: 'Apply' },
    review: { de: 'In «Rechnung prüfen» öffnen (Lesen fehlgeschlagen oder Positionen prüfen)', ar: 'افتحها بـ «مراجعة الفواتير» (القراءة ناقصة أو لازم تراجع البنود)', en: 'Open in invoice review (reading incomplete or lines to check)' },
    askInv: { de: 'Rechnung für die Buchhaltung freigeben?\n{s}', ar: 'نعتمد الفاتورة للمحاسبة؟\n{s}', en: 'Approve invoice for accounting?\n{s}' },
    askPf: { de: 'Plattform-Abrechnung in die Buchhaltung übernehmen?', ar: 'نحفظ كشف المنصة بالحسابات؟', en: 'Save platform statement to accounting?' },
    askBank: { de: '{n} neue Buchungen übernehmen? (werden als offen importiert, Abgleich danach)', ar: 'نستورد {n} حركة جديدة؟ (بتدخل مفتوحة، والمطابقة بعدين)', en: 'Import {n} new transactions? (as open, match afterwards)' },
    okInv: { de: 'Freigegeben ✅', ar: 'انعتمدت ✅', en: 'Approved ✅' }, okBank: { de: '{n} Buchungen importiert ✅', ar: 'انستوردت {n} حركة ✅', en: '{n} transactions imported ✅' },
    e_MISSING_FIELDS: { de: 'Es fehlt: {f} — bitte in «Rechnung prüfen» ergänzen', ar: 'ناقص: {f} — كمّلها بـ «مراجعة الفواتير»', en: 'Missing: {f} — complete it in invoice review' },
    f_invoiceDate: { de: 'Rechnungsdatum', ar: 'تاريخ الفاتورة', en: 'invoice date' }, f_totalAmount: { de: 'Betrag', ar: 'المبلغ', en: 'amount' }, f_supplier: { de: 'Lieferant', ar: 'المورّد', en: 'supplier' },
    e_NET_VAT_MISMATCH: { de: 'Netto + MwSt ≠ Brutto — bitte prüfen', ar: 'الصافي + الضريبة ≠ الإجمالي — راجعها', en: 'Net + VAT ≠ gross — please check' },
    e_other: { de: 'Ging nicht ({c})', ar: 'ما زبط ({c})', en: 'Failed ({c})' },
    bankHead: { de: '{n} Buchungen · {k} neu', ar: '{n} حركة · {k} جديدة', en: '{n} transactions · {k} new' },
  };
  const TYPES = ['PURCHASE_INVOICE', 'EXPENSE', 'PLATFORM_STATEMENT', 'BANK_STATEMENT'], CATS = ['RENT', 'ENERGY', 'TELECOM', 'INSURANCE', 'EQUIPMENT_SMALL', 'VEHICLE', 'MARKETING', 'BANK_FEES', 'FEES', 'OTHER'];
  const PF = { LIEFERANDO: 'Lieferando', UBER_EATS: 'Uber Eats', WOLT: 'Wolt', SIDES: 'Sides / Loco', LANCH: 'Lanch', JUST_VIRTUAL: 'Just Virtual' };
  const ICON = { PURCHASE_INVOICE: '🧾', EXPENSE: '💡', PLATFORM_STATEMENT: '🛵', BANK_STATEMENT: '🏦', UNKNOWN: '❓' };
  const lang = () => { const l = String(document.documentElement.lang || localStorage.getItem('nara.language') || 'de').slice(0, 2); return ['de', 'ar', 'en'].includes(l) ? l : 'de'; };
  const t = (k, v) => String((L[k] && (L[k][lang()] || L[k].de)) || k).replace(/\{(\w+)\}/g, (_, x) => v && v[x] != null ? v[x] : '');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const loc = () => (lang() === 'ar' ? 'ar' : lang() === 'en' ? 'en-GB' : 'de-DE');
  const eur = n => n == null ? '' : new Intl.NumberFormat(loc(), { style: 'currency', currency: 'EUR' }).format(n);
  const day = s => { try { return s ? new Intl.DateTimeFormat(loc(), { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(String(s).slice(0, 10) + 'T00:00:00Z')) : ''; } catch (e) { return s; } };

  const host = document.getElementById('doc-router');
  if (!host) return;
  if (!document.getElementById('dr-style')) {
    const st = document.createElement('style'); st.id = 'dr-style';
    st.textContent = '#doc-router .dr-drop{display:flex;flex-direction:column;align-items:center;gap:6px;padding:18px;border:2px dashed #e7b9a6;border-radius:14px;cursor:pointer;text-align:center}#doc-router .dr-drop.over{background:#fff3ee;border-color:#ef491d}#doc-router .dr-drop input{display:none}'
      + '#doc-router .dr-item{border-top:1px solid #eee;padding:10px 0;display:flex;flex-direction:column;gap:6px}#doc-router .dr-top{display:flex;gap:10px;align-items:center;flex-wrap:wrap}#doc-router .dr-top b{flex:1;min-width:160px;word-break:break-word}'
      + '#doc-router .dr-badge{font-size:.78rem;border-radius:8px;padding:2px 8px;background:#eee}#doc-router .dr-badge.wait{background:#ffe8cc;color:#9a5200}#doc-router .dr-badge.ok{background:#d9f2e3;color:#14743c}#doc-router .dr-badge.bad{background:#fde2e1;color:#a0221b}'
      + '#doc-router .dr-act{display:flex;gap:8px;flex-wrap:wrap;align-items:center}#doc-router .dr-act button,#doc-router .dr-act a,#doc-router .dr-act select{min-height:36px;border-radius:10px;padding:4px 12px;font:inherit}#doc-router .dr-act button{background:#fff;color:#1f2421;border:1px solid #e6e1d9;cursor:pointer}#doc-router .dr-act button.pri{background:#e3431a;color:#fff;border:0}'
      + '#doc-router .dr-mute{color:#666;font-size:.88rem}#doc-router .dr-month{font-weight:700;font-size:.92rem;color:#444;padding:12px 0 2px;border-top:2px solid #eee}#doc-router .dr-bank{max-height:220px;overflow:auto;font-size:.86rem}#doc-router .dr-bank div{display:flex;gap:8px;justify-content:space-between;padding:3px 0}#doc-router .dr-bank .dup{opacity:.45}';
    document.head.appendChild(st);
  }
  host.innerHTML = '<h2>📥 <span id="dr-title"></span></h2><p class="dr-mute" id="dr-help"></p><p class="dr-mute" id="dr-nokey" hidden></p>'
    + '<label class="dr-drop" id="dr-drop"><span style="font-size:1.6rem">📄</span><b id="dr-pick"></b><input id="dr-files" type="file" multiple accept=".pdf,application/pdf,image/png,image/jpeg,.csv,text/csv,.zip,application/zip"></label>'
    + '<div class="dr-act" style="margin-top:8px"><button type="button" id="dr-lanch"></button><span class="dr-mute" id="dr-lanch-st" role="status"></span></div>'
    + '<p id="dr-msg" class="dr-mute" role="status"></p><h3 id="dr-list-h"></h3><div id="dr-list"></div><button type="button" id="dr-more" hidden></button>';
  const $ = id => document.getElementById(id);
  let S = { items: [], aiReady: true, maxFiles: 10, busy: 0 }, all = false, timer = null, open = {}, forbidden = false;

  function labels() {
    $('dr-title').textContent = t('title'); $('dr-help').textContent = t('help'); $('dr-pick').textContent = t('pick', { n: S.maxFiles });
    $('dr-nokey').textContent = t('noKey'); $('dr-nokey').hidden = !!S.aiReady; $('dr-list-h').textContent = t('list');
    $('dr-lanch').textContent = '🔄 ' + t('lanchNow');
  }
  const say = s => { $('dr-msg').textContent = s; };
  // LANCH jetzt abholen (läuft auf dem Ladenrechner, lanch-bridge.mjs); Ergebnis = letzte «[LANCH] …»-Zeile
  let lanchTimer = null;
  function lanchShow(st) {
    const btn = $('dr-lanch'), out = $('dr-lanch-st'); btn.disabled = !!st.running;
    if (st.running) { out.textContent = ' ' + t('lanchRun'); clearTimeout(lanchTimer); lanchTimer = setTimeout(lanchPoll, 4000); return; }
    if (!st.finishedAt) { out.textContent = ''; return; }
    // Ergebnis: «[LANCH] …»-Zeile, sonst letzte echte Zeile (z. B. «Profil belegt …»), sonst Code
    const lines = String(st.last || '').split(/\r?\n/).map(s => s.trim()).filter(s => s && !/^###/.test(s));
    const line = (lines.filter(s => /\[LANCH\]/.test(s)).pop() || lines.pop() || ('Code ' + st.code)).replace(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d /, '').replace('[LANCH] ', '').slice(0, 220);
    out.textContent = ' ' + (st.code === 0 ? t('lanchDone', { r: line }) : t('lanchFail', { r: line }) + (st.mode === 'DIRECT' ? ' ' + t('lanchSetup') : ''));
  }
  async function lanchPoll() {
    try { const r = await fetch('/api/doc-router/collect-lanch?ts=' + Date.now()); if (!r.ok) return; const st = await r.json(); const was = $('dr-lanch').disabled; lanchShow(st); if (was && !st.running) load(); } catch (e) { /* offline */ }
  }
  $('dr-lanch').onclick = async () => {
    $('dr-lanch').disabled = true;
    try { const r = await fetch('/api/doc-router/collect-lanch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }); lanchShow(await r.json().catch(() => ({}))); } catch (e) { say(t('fail')); $('dr-lanch').disabled = false; }
  };
  lanchPoll();
  async function load() {
    clearTimeout(timer);
    try { const r = await fetch('/api/doc-router/inbox?ts=' + Date.now()); if (r.status === 403 || r.status === 401) { forbidden = true; host.hidden = true; return; } if (r.ok) S = await r.json(); } catch (e) { /* offline */ }
    labels(); draw();
    if (S.busy) timer = setTimeout(load, 3000);
    document.dispatchEvent(new CustomEvent('doc-router-updated', { detail: { pending: S.pending || 0 } }));
  }
  function what(x) {
    const c = x.classification || {}, ty = c.type || (x.status === 'NEEDS_TYPE' ? 'UNKNOWN' : null);
    if (!ty) return '';
    return (ICON[ty] || '') + ' ' + t('t_' + ty) + (c.documentKind && c.documentKind !== 'INVOICE' ? ' · ' + t('k_' + c.documentKind) : '') + (c.category ? ' · ' + t('c_' + c.category) : '') + (c.platform ? ' · ' + (PF[c.platform] || c.platform) : '') + (c.confidence != null && c.by !== 'OWNER' ? ' (' + Math.round(c.confidence * 100) + '%)' : '');
  }
  function summary(x) {
    const s = x.summary; if (!s) return '';
    if (s.supplierName || s.totalAmount != null) return [s.supplierName, s.invoiceNumber, day(s.invoiceDate), eur(s.totalAmount)].filter(Boolean).join(' · ');
    if (s.platform) return [PF[s.platform] || s.platform, s.periodFrom && s.periodTo ? day(s.periodFrom) + ' – ' + day(s.periodTo) : '', s.payoutCents != null ? eur(s.payoutCents / 100) : ''].filter(Boolean).join(' · ');
    if (s.count != null) return t('bankHead', { n: s.count, k: s.newCount });
    return '';
  }
  const dupList = l => (l || []).map(d => (d.invoiceNumber || '?') + (d.totalAmount != null ? ' (' + eur(d.totalAmount) + ')' : '') + ' — ' + t('r_' + d.reason)).join('\n');
  // neu (Teil-Wareneingang): booked = Anzahl Zeilen; alt: booked = true/false
  const stockText = s => {
    if (typeof s.booked === 'boolean') return s.booked ? t('stockOk', { n: s.positions }) : s.reason === 'NO_LINES' || !s.total ? t('stockNone') : t('stockOpen', { k: s.open, n: s.total });
    if (s.reason === 'BEFORE_START') return t('stockBefore');
    if (s.reason === 'NO_LINES' || !s.total) return t('stockNone');
    return [t('stockAdded', { n: (s.booked || 0) + (s.already || 0) }), s.dup ? t('stockDup', { k: s.dup }) : '', s.open ? t('stockNoCard', { k: s.open }) : '', s.noQty ? t('stockNoQty', { k: s.noQty }) : ''].filter(Boolean).join(' · ');
  };
  const stockGood = s => typeof s.booked === 'boolean' ? s.booked : !s.open && !s.noQty && s.reason !== 'ERROR';
  const purchaseText = p => p.recorded ? t('purchOk', { n: p.positions }) : t('purchNone');
  function notes(x) {
    const s = x.summary || {}, out = [], ab = x.autoBook;
    if (x.receiptIndex) out.push('✂️ ' + t('receiptPart', { i: x.receiptIndex }));
    if (ab && ab.ok) out.push(ab.reviewedAt ? '✅ ' + t('aiReviewed', { b: ab.reviewedBy || '—' }) : '🤖 ' + t('aiChecked'));
    else if (ab && !ab.ok && x.status !== 'APPROVED') out.push('⚠️ ' + t('autoFail', { r: ab.reason || '?' }));
    if (s.purchase && !s.stock && x.status === 'APPROVED') out.push((s.purchase.recorded ? '📋 ' : '⚠️ ') + purchaseText(s.purchase));
    if (x.status === 'FILED') { out.push('📎 ' + t('filedHint')); if (s.linkedInvoiceNumber) out.push('🔗 ' + t('linkedTo', { n: s.linkedInvoiceNumber })); }
    if (s.stock && x.status === 'APPROVED') out.push((stockGood(s.stock) ? '📦 ' : '⚠️ ') + stockText(s.stock));
    if (s.pages && s.pages.count > 1) out.push(s.pages.files < s.pages.count ? '⚠️ ' + t('pagesMissing', { h: s.pages.files, n: s.pages.count }) : '🔗 ' + t('pagesMerged', { n: s.pages.count }));
    if (s.includedDeliveryNotes) out.push('🔗 ' + t('incl', { n: s.includedDeliveryNotes }));
    if (s.duplicateOf && x.status === 'DUPLICATE') out.push('♻️ ' + t('dupOf', { n: s.duplicateOf.invoiceNumber || '?', f: s.duplicateOf.filename || '—' }));
    else if (s.duplicates && x.status !== 'APPROVED') out.push('⚠️ ' + t('dupWarn', { l: dupList(s.duplicates).replace(/\n/g, '; ') }));
    return out.map(esc).join('<br>');
  }
  const badge = x => `<span class="dr-badge ${x.status === 'APPROVED' ? 'ok' : ['FAILED', 'NEEDS_TYPE'].includes(x.status) ? 'bad' : x.status === 'ROUTED' ? 'wait' : ''}">${esc(t('s_' + x.status))}</span>`;
  // Monat des Belegs (Rechnungsdatum, sonst Eingang) — die Liste kommt schon danach sortiert vom Server
  const docDay = x => String((x.summary && (x.summary.invoiceDate || x.summary.periodTo)) || (x.bank && x.bank.periodTo) || x.createdAt || '').slice(0, 10);
  const monthHead = d => { try { return new Intl.DateTimeFormat(loc(), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(d.slice(0, 7) + '-01T00:00:00Z')); } catch (e) { return d.slice(0, 7); } };
  function draw() {
    const list = (S.items || []).slice(0, all ? 200 : 8);
    let lastMonth = null;
    $('dr-list').innerHTML = list.map(x => {
      const busy = ['QUEUED', 'ROUTING'].includes(x.status), m = busy ? null : docDay(x).slice(0, 7);
      const head = m && /^\d{4}-\d{2}$/.test(m) && m !== lastMonth ? `<div class="dr-month">📅 ${esc(monthHead(m))}</div>` : '';
      if (head) lastMonth = m;
      return head + item(x);
    }).join('') || `<p class="dr-mute">${esc(t('none'))}</p>`;
    bind();
  }
  // «Neu lesen»: nur wenn das Lesen fehlgeschlagen ist (Zeitlimit, keine Daten) — nicht für Teile einer Bon-Seite
  const canReread = x => !x.receiptIndex && x.error && ['ROUTED', 'FAILED'].includes(x.status) && (!x.target || ['INVOICE', 'DOCUMENT'].includes(x.target.kind));
  function item(x) {
      const tk = x.target && x.target.kind, canApprove = (x.status === 'ROUTED' && tk && tk !== 'DOCUMENT') || (x.status === 'DUPLICATE' && tk === 'INVOICE'), canRetype = !['APPROVED', 'QUEUED', 'ROUTING'].includes(x.status);
      const docId = x.target && (x.target.documentId || (tk === 'DOCUMENT' ? x.target.id : null));
      const href = tk === 'INVOICE' || tk === 'DOCUMENT' ? 'inventory-foundation.html' + (docId ? '?review=' + encodeURIComponent(docId) : '') + '#invoices' : tk === 'PLATFORM_INBOX' ? 'accounting-home.html#pst-inbox' : tk === 'BANK_PREVIEW' && x.status === 'APPROVED' ? 'banking.html' : null;
      const cur = (open[x.id] && open[x.id].type) || (x.classification && x.classification.type) || ''; // gewählte Art bleibt nach dem Neuzeichnen stehen
      const re = open[x.id] ? `<div class="dr-act"><select data-rt="${esc(x.id)}">${TYPES.map(ty => `<option value="${ty}"${ty === cur ? ' selected' : ''}>${esc(t('t_' + ty))}</option>`).join('')}</select>
        <select data-rc="${esc(x.id)}" ${cur === 'EXPENSE' ? '' : 'hidden'}>${CATS.map(c => `<option value="${c}"${c === (x.classification && x.classification.category) ? ' selected' : ''}>${esc(t('c_' + c))}</option>`).join('')}</select>
        <select data-rp="${esc(x.id)}" ${cur === 'PLATFORM_STATEMENT' ? '' : 'hidden'}>${Object.keys(PF).map(p => `<option value="${p}"${p === (x.classification && x.classification.platform) ? ' selected' : ''}>${esc(PF[p])}</option>`).join('')}</select>
        <button type="button" data-ra="${esc(x.id)}">${esc(t('apply'))}</button></div>` : '';
      const bank = x.bank && open['b' + x.id] ? `<div class="dr-bank">${x.bank.transactions.map(b => `<div class="${b.duplicate ? 'dup' : ''}"><span>${esc(day(b.date))} · ${esc(b.description)}</span><b dir="ltr">${esc(eur(b.amountCents / 100))}</b></div>`).join('')}</div>` : '';
      return `<div class="dr-item"><div class="dr-top"><b>${esc(x.filename)}</b>${badge(x)}</div>
        <div class="dr-mute">${esc(what(x))}${x.source === 'TELEGRAM' ? ' · Telegram' + (x.uploadedBy ? ' (' + esc(x.uploadedBy) + ')' : '') : ''}${x.source === 'COLLECTOR' ? ' · ' + esc(t('collector')) + ' ' + esc((x.collector && x.collector.platform) || '') : ''}${summary(x) ? '<br>' + esc(summary(x)) : ''}${x.error ? '<br>⚠️ ' + esc(x.error) : ''}${tk === 'DOCUMENT' && x.status === 'ROUTED' ? '<br>' + esc(t('review')) : ''}${notes(x) ? '<br>' + notes(x) : ''}</div>
        <div class="dr-act">${canApprove ? `<button type="button" class="pri" data-ok="${esc(x.id)}">✅ ${esc(t('approve'))}</button>` : ''}${x.autoBook && x.autoBook.ok && !x.autoBook.reviewedAt ? `<button type="button" class="pri" data-rv="${esc(x.id)}">👀 ${esc(t('markReviewed'))}</button>` : ''}${x.bank ? `<button type="button" data-bk="${esc(x.id)}">🔍 ${esc(t('bankHead', { n: x.summary ? x.summary.count : 0, k: x.summary ? x.summary.newCount : 0 }))}</button>` : ''}${href ? `<a href="${href}"${docId ? ` data-doc="${esc(docId)}"` : ''}>${esc(t('open'))} →</a>` : ''}${canReread(x) ? `<button type="button" data-rr="${esc(x.id)}">🔄 ${esc(t('reread'))}</button>` : ''}${canRetype ? `<button type="button" data-re="${esc(x.id)}">✏️ ${esc(t('retype'))}</button><button type="button" data-ds="${esc(x.id)}">🚫 ${esc(t('dismiss'))}</button>` : ''}</div>${re}${bank}</div>`;
  }
  function bind() {
    $('dr-more').hidden = all || (S.items || []).length <= 8; $('dr-more').textContent = t('more', { n: (S.items || []).length });
    host.querySelectorAll('[data-ok]').forEach(b => b.onclick = () => approve(b.dataset.ok));
    host.querySelectorAll('[data-rv]').forEach(b => b.onclick = async () => {
      try { const r = await fetch('/api/doc-router/' + encodeURIComponent(b.dataset.rv) + '/reviewed', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }); const j = await r.json().catch(() => ({})); if (!r.ok) say(t('e_other', { c: j.code || r.status })); } catch (e) { say(t('fail')); }
      load();
    });
    // schon auf der Prüf-Seite: Rechnung direkt öffnen (der Link zeigt sonst auf dieselbe Seite und tut nichts)
    host.querySelectorAll('a[data-doc]').forEach(a => a.onclick = e => { if (typeof window.__naraOpenReviewDoc === 'function' && window.__naraOpenReviewDoc(a.dataset.doc)) e.preventDefault(); });
    host.querySelectorAll('[data-re]').forEach(b => b.onclick = () => { open[b.dataset.re] = open[b.dataset.re] ? null : {}; draw(); });
    host.querySelectorAll('[data-ds]').forEach(b => b.onclick = async () => {
      const x = (S.items || []).find(q => q.id === b.dataset.ds); if (!x || !confirm(t('askDismiss', { f: x.filename }))) return;
      try { const r = await fetch('/api/doc-router/' + encodeURIComponent(x.id) + '/dismiss', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }); const j = await r.json().catch(() => ({})); say(r.ok ? t('okDismiss') : t('e_other', { c: j.code || r.status })); } catch (e) { say(t('fail')); }
      load();
    });
    host.querySelectorAll('[data-rr]').forEach(b => b.onclick = async () => {
      b.disabled = true;
      try { const r = await fetch('/api/doc-router/' + encodeURIComponent(b.dataset.rr) + '/reread', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }); const j = await r.json().catch(() => ({})); say(r.ok ? t('okReread') : t('e_other', { c: j.code || r.status })); } catch (e) { say(t('fail')); }
      load();
    });
    host.querySelectorAll('[data-bk]').forEach(b => b.onclick = () => { open['b' + b.dataset.bk] = !open['b' + b.dataset.bk]; draw(); });
    host.querySelectorAll('[data-rt]').forEach(s => s.onchange = () => { open[s.dataset.rt] = { type: s.value }; draw(); });
    host.querySelectorAll('[data-ra]').forEach(b => b.onclick = async () => {
      const id = b.dataset.ra, ty = host.querySelector(`[data-rt="${id}"]`).value;
      const body = { type: ty, category: host.querySelector(`[data-rc="${id}"]`).value, platform: host.querySelector(`[data-rp="${id}"]`).value };
      try { const r = await fetch('/api/doc-router/' + encodeURIComponent(id) + '/retype', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); const j = await r.json().catch(() => ({})); if (!r.ok) say(t('e_other', { c: j.code || r.status })); } catch (e) { say(t('fail')); }
      open[id] = null; load();
    });
  }
  async function approve(id) {
    const x = (S.items || []).find(q => q.id === id); if (!x || !x.target) return;
    const k = x.target.kind, q = k === 'INVOICE' ? t('askInv', { s: summary(x) }) : k === 'PLATFORM_INBOX' ? t('askPf') : t('askBank', { n: x.summary ? x.summary.newCount : 0 });
    if (!confirm(q)) return;
    try {
      const flags = {}, send = () => fetch('/api/doc-router/' + encodeURIComponent(id) + '/approve', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(flags) });
      let r = await send(), j = await r.json().catch(() => ({}));
      for (let step = 0; step < 2 && r.status === 409; step++) { // ausdrückliche Zweitbestätigung: fehlende Seiten / mögliche Doppelte
        if (j.code === 'PAGES_MISSING') { if (!confirm(t('askPages', { h: j.have, n: j.count }))) { load(); return; } flags.confirmIncomplete = true; }
        else if (j.code === 'POSSIBLE_DUPLICATE') { if (!confirm(t('askDup', { l: dupList(j.duplicates) }))) { load(); return; } flags.confirmDuplicate = true; }
        else break;
        r = await send(); j = await r.json().catch(() => ({}));
      }
      if (r.ok) say(k === 'BANK_PREVIEW' ? t('okBank', { n: j.imported || 0 }) : j.stock ? t('okInv') + ' · ' + stockText(j.stock) : j.purchase ? t('okInv') + ' · ' + purchaseText(j.purchase) : t('okInv'));
      else { const m = j.error === 'MISSING_FIELDS' ? t('e_MISSING_FIELDS', { f: (j.fields || []).map(f => t('f_' + f)).join(', ') }) : j.error === 'NET_VAT_MISMATCH' ? t('e_NET_VAT_MISMATCH') : t('e_other', { c: j.code || j.error || r.status }); say(m); alert((x.filename || '') + '\n\n' + m); } // Meldung oben im Kasten sieht man bei langer Liste nicht
    } catch (e) { say(t('fail')); alert(t('fail')); }
    load();
  }
  const b64 = f => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = no; r.readAsDataURL(f); });
  async function send(fl) {
    if (!fl.length || forbidden) return;
    say(t('sending'));
    try {
      const files = await Promise.all([...fl].slice(0, S.maxFiles).map(async f => ({ filename: f.name, mime: f.type, data: await b64(f) })));
      const r = await fetch('/api/doc-router/upload', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ files }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) say(r.status === 403 ? t('owner') : (j.error || t('fail')));
      else { const items = j.items || [], d = items.filter(i => i.duplicate).length; say(t('sent', { n: items.length - d }) + (d ? ' · ' + d + ' ' + t('dup') : '')); }
    } catch (e) { say(t('fail')); }
    $('dr-files').value = ''; load();
  }
  $('dr-files').onchange = () => send($('dr-files').files);
  const drop = $('dr-drop');
  ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, () => drop.classList.remove('over')));
  drop.addEventListener('drop', e => { e.preventDefault(); const fl = e.dataTransfer && e.dataTransfer.files; if (fl && fl.length) send(fl); });
  $('dr-more').onclick = () => { all = true; draw(); };
  new MutationObserver(() => { labels(); draw(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  labels(); load();
})();
