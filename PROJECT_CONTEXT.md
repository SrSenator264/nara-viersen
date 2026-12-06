# NARA · Project Context

هذا الملف هو الذاكرة المشتركة بين جلسة Codex ومساعد NARA داخل المشروع.

## طريقة العمل

- لا يتم تعديل البيانات الحساسة أو ترحيل المخزون بدون موافقة واضحة.
- قبل كل تعديل برمجي يتم إنشاء checkpoint داخل `checkpoints/`.
- الفواتير التجريبية تبقى مسودات ولا تُرحّل للمخزون تلقائياً.
- Gemini هو قارئ الفواتير الحالي. Local OCR ليس المسار الإنتاجي.
- أسماء الفواتير الأصلية تبقى محفوظة، والاسم المختصر مجرد اقتراح يحتاج تأكيداً.

## الحالة الحالية

- قراءة Gemini تعمل وتستخرج البنود.
- المورد MELEDI يتم التعرف عليه حتى عند ظهور `MELKAA GmbH`.
- حفظ الفاتورة كمسودة يعمل.
- ترحيل المخزون محمي حتى تكتمل ربطات البنود.
- إدارة الأصناف تدعم التعديل والتفعيل والتعطيل والحذف الآمن.
- تبديل اللغات العربية والألمانية والإنجليزية موجود.
- أضيفت تأثيرات ضغط للأزرار.
- AI Control Center موجود ويعرض وكلاء قراءة الفواتير وربط الأصناف واقتراح الأسماء.
- منسق الوكلاء التجريبي `/api/ai-orchestrate` يعرض اقتراحات بدون تغيير البيانات.
- سجل الوكلاء الكامل موجود في `nara-agent-suite.js` ويضم حالياً 19 وكيلاً موزعين على الفواتير، المحاسبة، الكاشير، العملاء، الدفع، الضريبة، الطباعة، المنصات، الطاولات، المخزون، التنبيهات والتدقيق. المدير يختار الوكيل تلقائياً؛ لا حاجة لعرض قائمة الوكلاء للمستخدم إلا عند طلب التفاصيل.

## خارطة التنفيذ الملزمة

يجب إنهاء كل قسم واختباره قبل الانتقال للقسم التالي. لا يبدأ تكامل TSE إلا بعد إغلاق الأقسام السابقة واعتماد اختبارات نجاحها.

1. توحيد دورة العملية: طلب → كاشير → مطبخ → دفع → مبيعات → خصم مخزون → تقرير.
2. مصدر حقيقة واحد للبيانات: رقم عملية موحد، عميل، بنود، مبلغ، تاريخ، وحالة واضحة.
3. مدير NARA الذكي: قراءة المشروع والبيانات، اختيار الوكيل، التنفيذ، الاختبار، وCheckpoint قبل التعديل.
4. المخزون والوصفات: ربط بيع كل منتج بمكوناته وخصم الكميات تلقائياً.
5. شاشة التشغيل اليومية: الطلبات المفتوحة، المطبخ، التأخير، النقص، المدفوعات، والمرتجعات.
6. تجربة الزبون: NARA يفهم المنيو الحقيقي، يقترح الإضافات، يبني السلة، وينشئ مسودة فاتورة.
7. التقارير والتحليلات: المبيعات، الهامش، الأصناف، الهدر، الساعات، التوقعات، والموردون.
8. الصلاحيات والتدقيق: موافقات واضحة، سجل تغييرات، Checkpoint، واختبار بعد كل تعديل.
9. بعد اكتمال ما سبق فقط: تكامل TSE والطباعة النهائية.

قاعدة العمل: لا ننتقل للقسم التالي إذا كان القسم الحالي يعرض بيانات تجريبية أو ردوداً غير مؤكدة أو لا يملك اختبار قبول واضحاً.

## المهمة التالية

تحويل AI Control Center إلى محادثة مستمرة تقرأ هذا الملف وسجل القرارات، ثم تستدعي الوكيل المناسب وتطلب الموافقة قبل التعديل.

## آخر checkpoints

- `checkpoint-before-project-context-memory-20261001`
- `checkpoint-before-ai-orchestrator-20261001`
- `checkpoint-before-gemini-short-names-20261001`
- `checkpoint-before-item-management-20261001`

## شخصية المساعد

قواعد المحادثة والتنسيق موجودة في `AI_AGENT_SYSTEM.md`. يجب أن يتحدث المساعد بشكل طبيعي، يفهم اللهجة والنية، ينسّق الوكلاء، ويفصل بوضوح بين الاقتراح والتنفيذ.

## سجل القرارات

- المستخدم يريد مساعداً داخل NARA قريباً من سياق جلسة Codex، مع بقاء الموافقة البشرية على الحفظ وترحيل المخزون.
- المستخدم يريد وكلاء ذكاء صناعي يراقبون ويقترحون، وليس تغييرات عشوائية أو تلقائية.
- Qwen يمكن أن يكون بديلاً محلياً لاحقاً على جهاز أقوى أو Synology مناسب.

## قاعدة المحاسبة والضريبة

- كل فاتورة شراء أو بيع تحفظ دائماً: الصافي، نسبة الضريبة، قيمة الضريبة، الإجمالي، العملة، رقم الفاتورة، التاريخ، والمورد/مصدر العملية.
- لا تُرحّل فاتورة شراء إلى المخزون إلا بعد تأكيد الاستلام؛ المسودة لا تغيّر الكميات.
- يجب أن تبقى بيانات الفواتير قابلة للتدقيق والتصدير والمراجعة مع Steuerberater، مع سجل تغييرات وعدم حذف السجلات المالية.
- لا يجوز للذكاء الاصطناعي تخمين الضريبة أو إجمالي الفاتورة؛ إذا كانت البيانات ناقصة يضعها للمراجعة البشرية.

## نواة الـBackend

- مصدر الحقيقة الموحد هو `data/nara-admin.json`، مع مجموعات للموظفين والورديات وجلسات العمل والإعدادات.
- حالات العملية القياسية: `DRAFT → OPEN → PAID → COMPLETED → CANCELLED`.
- نقطة فحص صحة النواة: `GET /api/backend-status`.
- لا يبدأ تحسين التصميم أو إضافة وكلاء AI جديدة قبل اجتياز اختبار صحة الـBackend وربط الصفحات بهذا المصدر.

## دفتر أجور الموظفين

- كل موظف يملك `hourlyRateCents`، وكل جلسة حضور وانصراف تنتج دقائق عمل قابلة للتدقيق.
- تقرير اليوم يحسب: المستحق اليوم، الرصيد المرحّل من الأيام السابقة، المدفوع، والباقي.
- أي تسوية تحفظ في `payrollPayments` و`dailySettlements` ولا تعدّل السجل القديم؛ الباقي ينتقل تلقائياً لليوم التالي.
- الدفع الجزئي مسموح، وطباعة التقرير اليومي متاحة من شاشة الموظفين.
- ربط NFC يبقى طبقة حضور اختيارية بعد تثبيت دورة الحضور اليدوية وبديل QR.

## تصميم المحاسبة الألمانية

- المحاسبة يجب أن تحافظ على قابلية التتبع وعدم حذف أو تعديل القيد المالي دون قيد تصحيحي؛ أي تغيير يترك أثراً في سجل التدقيق.
- كل عملية تحفظ نوعها، تاريخها، صافيها، الضريبة، الإجمالي، العملة، مصدرها، ورابط المستند أو العملية الأصلية.
- يجب فصل Umsatzsteuer عن الإيراد والربح، مع إعدادات قابلة للتغيير بعد اعتماد Steuerberater.
- يجب تجهيز المستندات الإلكترونية والأرشفة والتصدير بما يدعم مراجعة المستشار الضريبي ومتطلبات GoBD، دون الادعاء أن التطبيق وحده يحقق الامتثال القانوني.
- قسم المحاسبة منفصل عن الكاشير: الكاشير يسجل العملية وقناة البيع، والمحاسبة تصنف الضرائب والعمولات والتكاليف والإهلاك وتنتج التقارير.

## إعادة بناء المحاسبة والوكلاء متعددة اللغات

التنفيذ المعتمد سيكون على مراحل مستقرة:

1. نواة المحاسبة: دليل الحسابات، القيود Soll/Haben، مراكز التكلفة، الفترات والإقفالات.
2. Kassenbuch والكاش: افتتاح/إغلاق يومي، حركة نقدية، رصيد متوقع/فعلي، ومنع Kassenminus.
3. المستندات والضرائب: صافي/ضريبة/إجمالي، Vorsteuer/Umsatzsteuer، قنوات البيع، عمولات المنصات، وتدقيق المستند.
4. الأصول ورأس المال: جدول الأجهزة، تاريخ الشراء، القيمة، العمر، الإهلاك، والقيمة الدفترية.
5. الأجور والمخزون: ساعات العمل، الرواتب، تكلفة المواد، الجرد، وتقييم تكلفة المبيعات.
6. التقارير والتصدير: GuV، EÜR، USt-Voranmeldung preparation، تقارير القنوات، وحزمة مراجعة للمستشار.
7. وكلاء NARA: Agent للمستندات، الضرائب، الكاش، المخزون، الأجور، الأصول، والتدقيق؛ كل وكيل يقترح ويشرح ويدقق، ولا ينفذ قيداً حساساً دون موافقة.

كل واجهة ورسالة وكيل يجب أن تدعم `ar`, `de`, `en` من المصدر نفسه، مع مصطلحات محاسبية محلية لا ترجمة حرفية. يجب حفظ لغة المستخدم واللغة الأصلية للمستند، مع عرض المصطلح الألماني عند الحاجة للمستشار.


## سجل الشغل الموازي (Claude Code)

- 2026-11-26 — ميزة الفواتير والكشوف عبر Telegram (3 خطوات):
  - الخطوة 1 (خلصت 2026-11-26، `telegram-documents.js` + `tests/telegram-documents.test.js`): إرسال ملفات الفواتير/الكشوف من الأرشيف عبر Telegram `sendDocument`، مع صلاحيات: المالك (`TELEGRAM_OWNER_CHAT_ID`) كل شي، الشريك (`TELEGRAM_PARTNER_CHAT_ID`) رفع فواتير + طلب فواتير موردين بس، وكل طلب/رفع/رفض بالـ audit.
  - الخطوة 2 (لسا — محجوزة لـ Claude Code): `POST /api/accounting/platform-statements/ingest` (service) + حفظ بـ `data/documents/platforms/` + مقارنة مع طلبات Flamo + ملخص Telegram بزر موافقة.
  - الخطوة 3 (لسا — محجوزة لـ Claude Code): جامع كشوف مستقل بـ Playwright (منفصل عن جسور الطلبات)، بيوقف ويبعت تنبيه عند انتهاء الجلسة أو 2FA.
  - الخطوة 1 — ملاحظات: الطلب بيتفهم بقواعد كلمات (مو AI)؛ حد 10 ملفات بالرد؛ الشريك بينضاف بـ `TELEGRAM_PARTNER_CHAT_ID` بملف `.env` (المالك بيعبّيه، رقم الشات من `/id`)؛ audit: `DOCUMENTS_SENT_TELEGRAM`, `TELEGRAM_REQUEST_DENIED`, و`DOCUMENT_FROM_TELEGRAM` مع `uploadedBy`. بيشتغل بعد restart للسيرفر.
- 2026-11-26 — باك أب المستندات (خلص): `data/documents` بينسخ كل يوم تراكمياً لـ `backups-documents/` (بدون حذف أبداً، مع `manifest.json` sha256)، ولـ `NARA_BACKUP_MIRROR_DIR/documents` إذا معبّى بـ `.env`. الحالة بصفحة الصحة (status.html).
- 2026-11-26 — فواتير DRAFT (خلص): `POST /api/accounting/invoices/approve` بيحوّل الفاتورة DRAFT → APPROVED بدون حركة مخزن (لازم مورّد + تاريخ + إجمالي > 0، والصافي+الضريبة = الإجمالي ±2 سنت إذا موجودين)، audit `INVOICE_APPROVED`. الـ GuV بيحسب APPROVED و POSTED. زر «اعتمد للمحاسبة» بصفحة المخزن والمشتريات. Wareneingang بيضل متل ما هو.
- 2026-12-03 — جامع فواتير LANCH + حجز أوتوماتيك بقرار المالك (خلص):
  - **وين الفواتير:** Choco (`web.choco.com`) فيه طلبيات بس، بلا فواتير. فواتير مواد Loco بتجي من LANCH كل نص شهر (إيميل `accounting@lanch.com` بلا مرفقات) على البوابة `partner.lanch.com/invoices`. البوابة بتاخد البيانات من `api.lanch.com`: `GET /v1/store_invoices/` (حقول `invoice_general`، `credit_note`، `ingredient_delivery_attempts`، `food_orders`، `overview` لكل `period` متل `26-11-1`)، وبعدين `GET /v1/store_invoices/{id}/files/{field}` بيرجّع `{url, seconds_valid}` (رابط PDF موقّع).
  - **الجامع:** `platform-statements-collector.mjs` بـ `mode: "LANCH_API"` (`collectLanch`، `lanchJobs`). بيستعمل جلسة محفوظة بس (cookies)، ومن `fromPeriod` ولقدّام، ومن غير تكرار (`state` + sha256). إذا رجع 401 بيبعت `SESSION_EXPIRED` لـ collector-alert. الملفات بتروح على `POST /api/doc-router/ingest` (service)، وهو route جديد للجامعين وبيحط الملف بنفس الـ inbox.
  - **جسر LANCH متل جسور الطلبات (`lanch-bridge.mjs`، بقرار المالك):** بروفايل Playwright ثابت `D:/NARA-Playwright/lanch-profile` بدل ملف الجلسة. وإذا LANCH عمل logout، الجسر بيسجّل دخول لحالو بالإيميل والباسوورد من `D:/NARA-Playwright/lanch-data/login.dat` (مشفّرين بـ DPAPI، المالك بيكتبهن بـ `lanch-login-save.ps1`، وما في شي منهن بيوصل لـ Flamo أو GitHub). بيعمل محاولة وحدة بس، وإذا فشلت بيبعت `SESSION_EXPIRED` لـ Telegram.
  - **على الجهازين:** المالك بيشغّل `Flamo-Sammler-Einrichten.cmd` مرة وحدة بكل جهاز. هاد بيعمل مهمة «Flamo LANCH» كل يوم اثنين الساعة 09:00 (وإذا الجهاز كان مطفي بتشتغل أول ما يشتغل)، وبيعمل اختصار على الـ Desktop اسمو «LANCH Rechnungen holen» (`NARA-LANCH-Jetzt.cmd`)، وبعدين بيفتح `NARA-LANCH-Login.cmd`. الإعدادات بتنقرا من `.env` عن طريق `scripts/lanch-env.cmd`. جهاز المحل بيبعت لـ `127.0.0.1:PORT`. اللابتوب بيبعت لـ `LANCH_SERVER_URL=https://kasse.flamo.co.de`، ومعو `NARA_SERVICE_KEY` (لازم يكون نفس المفتاح اللي على السيرفر). السجل بـ `logs/lanch.log`. ما في شي بيتكرر بين الجهازين، لأن السيرفر بيعرف الملف من الـ sha256.
  - **زر بـ Flamo:** بالـ inbox في زر «🔄 اسحب فواتير LANCH هلأ» (`POST/GET /api/doc-router/collect-lanch`، للمالك بس). بيشغّل الجسر على جهاز المحل، وما بيشغّل أكتر من نسخة بنفس الوقت (409)، وبيوقف بعد 15 دقيقة.
  - **الزر بيشغّل المهمة (2026-12-04):** بعد «حدّث النظام» السيرفر بيشتغل كـ SYSTEM، وهيك ما بيقدر يفتح بروفايل المالك ولا يفك تشفير الـ DPAPI (طلع Code 3). لهيك صار الزر يعمل `schtasks /run /tn "Flamo LANCH"`، والمهمة بتشتغل بحساب المالك. وبعدها بيقرا النتيجة من العلامات `### LANCH Start` و `### LANCH Ende code=N` اللي بيكتبها `NARA-LANCH-Jetzt.cmd /quiet` بـ `logs/lanch.log`. إذا المهمة مو موجودة بيرجع لـ `lanch-bridge.mjs` مباشرة (`mode: DIRECT`) وبيقول «شغّل Flamo-Sammler-Einrichten.cmd». بالاختبارات في `NARA_LANCH_SCHTASKS`، وهو `schtasks` وهمي.
  - **اللابتوب:** `kasse.flamo.co.de` محمي بـ Cloudflare Access وبـ `kasse-gate.js` (إيميلات مسموحة)، فما في سكربت بيقدر يوصل لـ ingest. المالك اختار: اللابتوب بيستعمل زر Flamo بس، وما عليه مهمة أسبوعية ولا اختصار. فتح بوابة (Cloudflare Service Token) مو مطلوب هلأ.
  - الطريقة القديمة (ملف جلسة + `scripts/save-collector-session.mjs` + `run-collector.cmd`) لسا موجودة، بس كأساس عام للمنصات الجاية.
  - **حجز أوتوماتيك (`doc-router.autoBook`):** بس للأوراق اللي جاية من الجامع ومعها `autoBook`، يعني بس `invoice_general` تبع LANCH. الفاتورة بتنحجز APPROVED بس إذا نجحت بـ 3 فحوصات: (1) القارئ ما طلّع تحذير، (2) قراءة تانية مستقلة طلّعت نفس الرقم والتاريخ والإجمالي، (3) نفس قواعد زر «اعتمد» (حقول، صافي+ضريبة، تكرار، صفحات). على الفاتورة بينحفظ `aiReview {status: AI_CHECKED, personalReview: false}`، وبالـ audit `INVOICE_AUTO_BOOKED`، والحجز باسم «KI · Sammler LANCH». إذا فشل أي فحص بتضل ROUTED بالـ inbox، ومعها `autoBook.reason`، وبيوصل تنبيه Telegram. الـ Credit note والمبالغ السالبة ما بتنحجز أوتوماتيك أبداً.
  - **الفحص الشخصي:** بالـ inbox وبتاب الفواتير بتبين إشارة «🤖 انفحصت بالـ AI — بدها فحص شخصي»، وجنبها زر «فحصتها بنفسي» (`POST /api/doc-router/:id/reviewed`، للمالك بس، audit `INVOICE_PERSONALLY_REVIEWED`).
  - اختبارات: `tests/doc-router-autobook.test.js` (10)، `tests/lanch-collector.test.js` (6)، `tests/lanch-bridge.test.js` (6)، `tests/doc-router-ingest-server.test.js` (1، ومعو زر collect-lanch).
  - لسا: طلبيات Choco / ملف «Ingredient deliveries» → توصيلات للمخزون (المالك بدو ياها، هي الخطوة الجاية)؛ Just Eat و Lieferando و Uber على نفس الجامع.
- 2026-12-06 — تصليحات قراءة الفواتير بعد مقارنة تشرين الثاني (البرنامج مقابل 88 إيصال حقيقي، المرجع `outputs/Abrechnung_November_2026.xlsx`):
  - **إيصالات كتيرة بورقة وحدة:** هلّق كل صفحة وحدة (صورة أو PDF صفحة وحدة) بتنفحص بقارئ الإيصالات، حتى لو التصنيف قال «إيصال واحد». إذا لقى إيصالين أو أكتر بتنقسم. وإذا لقى واحد بس، بيقرا القارئ الكامل متل قبل. بينطفى بـ `NARA_RECEIPT_CHECK=off`. أوراق الجامع (LANCH) والـ PDF اللي فيها كذا صفحة ما بتنفحص.
  - **`checkAmounts` بـ `doc-router.js`:**
    - `TOTAL_NOT_TENDERED`: إذا انقرا «Gegeben» كمجموع، بيصير المجموع مجموع البنود.
    - `TOTAL_FROM_VAT_BLOCK`: إذا المجموع غلط بس الصافي والضريبة صح، بيصير المجموع صافي + ضريبة.
    - `VAT_FROM_LINES` (Handelshof): الضريبة بتنحسب من صافي كل بند × نسبتو، بس إذا الصافي + الضريبة بيطلعو بالضبط قد الإجمالي.
    - إذا الضريبة ما بتطابق البنود وما في تصحيح أكيد، بيطلع تحذير `amountWarning` بالـ inbox.
    - `FOREIGN_VAT`: الإيصالات الهولندية (BTW) ضريبتها ما بتنحسب Vorsteuer. بتنحفظ لحالها بـ `foreignVatAmount`.
    - القيم الأصلية اللي انقرت بتضل محفوظة بـ `amountFixes.read`.
  - **«سيارة» بس لإيصالات البنزين:** ما بتنتقل لإيصال تاني موجود عنفس الورقة.
  - **سنة غلط:** إذا التاريخ أقدم من سنة تقريباً بس بسنة الاستلام بيطلع قريب، ما بينحفظ تاريخ والمالك بيكتبو.
  - **إيصال الدفع بالكرت (`PAYMENT_SLIP`):** بينحفظ كمرجع بس.
    - إذا ما انعرف إنو إيصال كرت: نفس المحل ونفس اليوم ونفس المبلغ، وواحد منهن بلا بنود ← `SAME_AMOUNT_DAY` (ممكن يكون مكرر، بدو تأكيد).
  - **Gutschrift (متل RevierFett):** بتنحسب دخل بالـ GuV (`income.creditNotesCents`) مو مصروف، وقبل كانت تنحسب غلط كمصروف. بنظام REGEL الضريبة تبعها بتنحسب Umsatzsteuer.
  - **ZIP:** `zip-read.js` (بدون مكتبات). الـ upload والـ ingest بيفكّو الـ ZIP، وكل PDF/CSV جواتو بتصير مستند لحالها (`fromZip`).
    - جامع LANCH بيبعت الـ ZIP متل ما هو، بدون نوع محدد ومن غير حجز أوتوماتيك.
  - **قراءة كشوف المنصات بـ Gemini:** `platform-statement.read` بيقرا بـ Gemini إذا في `GEMINI_API_KEY`، وClaude بيضل احتياط. هيك انحلّ `AI_ERROR` تبع LANCH.
  - **حجز أوتوماتيك:** ما في حجز أوتوماتيك إذا البرنامج صحّح المبالغ (`AMOUNTS_CORRECTED`) أو إذا كانت Gutschrift.
  - اختبارات: `tests/doc-router-november-fixes.test.js` (13)، وتعديلات على `doc-router-receipts`، و`doc-router-autobook` (+1)، و`lanch-collector` (+1، ZIP).
  - لسا:
    - البيانات القديمة على السيرفر ما اتصلّحت. المالك بيضغط «🔄 اقرا من جديد» عالمستندات المعنية.
    - كل صفحة وحدة صار إلها طلب Gemini زيادة.
    - Lieferando و Uber Eats على الجامع (خطوات جاية، كل وحدة بموافقة).
- 2026-12-06 — جامع فواتير Lieferando (Partner Hub) بقرار المالك، متل LANCH:
  - **الصفحة:** `partner-hub.lieferando.de/reporting/invoices`. فيها جدول فواتير أسبوعية (رقم، تاريخ، من، لـ، المبلغ)، وفي كمان Credit invoice.
    - الجدول بيطلع بعد 20–40 ثانية، والجامع بيستنى لحد 90 ثانية.
    - زر التنزيل هو `<pie-icon-button data-invoice-id>`. الجامع بيكبس عليه وبيلقط الـ PDF (download أو رد PDF)، وما بيلمس أي توكن.
    - تسجيل الدخول Keycloak على `partner-hub.justeattakeaway.com` (`#username`، `#password`، `#kc-login`). بالحساب مطعم واحد (IU GENE).
  - **`lieferando-bridge.mjs`:**
    - بروفايل `D:/NARA-Playwright/lieferando-hub-profile`.
    - تسجيل دخول أوتوماتيك من `D:/NARA-Playwright/lieferando-data/login.dat` (DPAPI)، بيستعمل `readLogin` و`fillLogin` تبع LANCH، ومحاولة وحدة بس.
    - إذا فشل الدخول بيبعت `SESSION_EXPIRED` لـ Telegram.
    - بيجيب الفواتير من `LIEFERANDO_FROM_DATE` (الافتراضي 2026-11-01).
    - بيبعتها لـ `/api/doc-router/ingest` كـ `PLATFORM_STATEMENT` LIEFERANDO، و`autoBook:false` دايماً، والمالك بيوافق.
    - ما في تكرار: `data/lieferando-collector-state.json` + sha256.
  - **التشغيل:**
    - `NARA-LANCH-Jetzt.cmd` (مهمة «Flamo LANCH» وزر Flamo) صار يشغّل Lieferando بعد LANCH، إذا البروفايل موجود.
    - الإعداد مرة وحدة بكل جهاز: `NARA-Lieferando-Login.cmd`، بيحفظ كلمة السر مشفّرة، وبيفتح نافذة لتسجيل الدخول، وبيعمل probelauf.
    - `lanch-login-save.ps1` صار فيه `-Name/-Portal/-Dir`.
  - اختبارات: `tests/lieferando-bridge.test.js` (6) على Partner Hub وهمي (جدول متأخر، Keycloak، كلمة سر غلط، جدول ما بيطلع).
  - تنبيه بالصفحة: Lieferando بدها وثائق تحقق (KYC) خلال 40 يوم، وإلا بتسكّر الدفعات. هاد شغل المالك.
  - **تصحيح بعد أول تجربة حقيقية (نفس اليوم):**
    - الاختيار صار حسب **تاريخ الفاتورة** («Datum»)، مو بداية الفترة. السبب: فاتورة 01.11 (فترة 25.–31.10) كانت عم تنضيّع.
    - كل PDF من Lieferando هو **ملف واحد**: الصفحة 1 فاتورة العمولة، والصفحة 2 Einzelauflistung (المبيعات، كاش/أونلاين، تيبس، Rückbuchung، التحويل للبنك).
    - صار في تعليمة خاصة بـ `platform-statement.js` PROMPT: SETTLEMENT، grossSales=Gesamt، refunds=Rückbuchung، commission=Zwischensumme/MwSt/Gesamtbetrag، payout=Auszahlung، otherFees=null.
    - انقرو 5 فواتير حقيقية لشهر 11 بـ Gemini (`gemini-flash-latest`)، وكلها طابقت: الأونلاين + التيبس − Rückbuchung − الفاتورة = التحويل، بالسنت.
    - ~~الـ EÜR بتوزّع الكشف حسب أيام الفترة.~~ **تغيّر بقرار المالك (06.12.2026):** عمولة المنصة والـ MwSt تبعها والبضاعة بتنحسب **بتاريخ الفاتورة** (`documentDate`) للـ SETTLEMENT وفواتير العمولة، متل المحاسب. يعني فاتورة 01.11 بتروح كلها لشهر 11.
      - إذا الفاتورة ما إلها تاريخ، أو في MONTHLY_SUMMARY لنفس المنصة بيغطّي نفس الأيام، بتضل تتوزّع حسب الأيام.
      - المبيعات بتضل حسب أيام البيع.
- 2026-12-06 — فحص حقيقي لشهر 11: الـ 39 سكان الأصلية مرقت على الـ doc-router كامل، بـ Gemini المدفوع (`GEMINI_API_KEY_4`، من .env تبع OneDrive، بس محلياً). الفحص عملو المالك بموافقة كاملة.
  - **النتيجة قبل الإصلاح:** 78/90 مبلغ صح، و8 ناقصين (1148 €).
  - **النتيجة بعد الإصلاح:** 86/89 مبلغ صح، و0 ناقصين، و83 MwSt صح، و84 تاريخ صح.
  - **الإصلاحات:**
    - **Abholmarkt-Lieferschein:** إذا كان من Handelshof أو Metro أو Selgros أو Transgourmet أو C+C، ومبلغه أكبر من 0، صار بيعمل مسودة مع تحذير «Nur Lieferschein (Abholmarkt) – USt prüfen, Rechnung anfordern» بدل ما ينحفظ كمرجع بس.
      - كان في 6 مشتريات Handelshof ناقصين (976 €).
      - إذا في Sammelrechnung فيها نفس رقم الـ LS، بيضل ينحفظ كمرجع.
    - **`docKindOf`:** الـ PAYMENT_SLIP اللي فيه مواد أو اللي هو تنكة بنزين (FUEL) صار ينحسب INVOICE. السبب: إيصال JET 96,91 كان عم ينضيّع.
    - **`yearFix`:** إذا السنة انقرت غلط (2020/2021/2023/2025) واليوم والشهر صح، والتاريخ بسنة الاستلام بيوقع ضمن ±60 يوم، المسودة بتاخد هالتاريخ.
      - بينحفظ `dateFix {read, used}` مع تحذير «Datum prüfen».
      - قبل كان التاريخ بيطلع فاضي، فالإيصال كان بيوقع برّا الشهر.
      - `plausibleDay` بيضل يرفض السنة الغلط.
    - **`vatBreakdown`:** حقل جديد بالقارئ، هو جدول الضريبة بأسفل الفاتورة (rate, net, vat).
      - `checkAmounts`: إذا Σ net × (1 + rate) بيساوي البرّوتو، الـ MwSt بتنحسب من الجدول (`VAT_FROM_BREAKDOWN`).
      - Handelshof بملفات لحالها: الـ MwSt صارت صح بـ 8 من 9.
    - **تعليمة بالقارئ لكود الـ MwSt بكل سطر:** St/Kz، 1=19 و2/2A=7، والـ Leergut 19%.
    - **تحذير جديد:** إذا الـ MwSt أكتر من 19/119 من البرّوتو، بيطلع «MwSt prüfen».
  - **اللي لسا ناقص (مو حرج، وكلو عليه تحذير أو مو مشكلة بالبرنامج):**
    - Handelshof LS اللي من صفحتين، بسكان فيه كذا ورقة: التقسيم والـ MwSt مرّات بيطلعو غلط، وعليهن تحذير.
    - Kessels: الصفحة 2 ناقصة بالأصل.
    - RevierFett Gutschrift: الـ MwSt طلعت null.
    - Meledi 12,71: اليوم طلع 20 بدل 21.

## قواعد التنسيق الموازي (Claude Code + Antigravity)

- قبل كل مهمة: نسحب أحدث نسخة (`git pull`) ونقرأ `PROJECT_CONTEXT.md`.
- كل وكيل يشتغل على ملفات منفصلة لتجنّب تعارضات Git:
  - **Claude Code** (جهاز المحل): ميزات Backend/Telegram/Collector (الخطوة 2 والخطوة 3، `server.js`, `platform-statement.js`, `telegram-*.js`, Playwright collector).
  - **Antigravity** (اللابتوب): إصلاحات وتبسيط الواجهات (`kasse-settlement.*`, `accounting.*`, `accounting-agent.*`, `flamo-nav.*`, `kasse.*`, `kitchen.*`, `web-prototype/*`)، وبعدها مراجعة وتكامل الاختبارات.
- لو احتاج Antigravity تعديلاً في `server.js`، يتنسّق هنا أولاً أو ينضاف بعد ما يخلص Claude Code دفعته الحالية.
- عند نهاية كل مهمة: تحديث هذا القسم + `node --test` + `commit` و`push` على `main`.

## سجل الشغل الموازي (Antigravity)

- 2026-11-27 — تم الربط والمزامنة مع المستودع (`6741cab`).
- 2026-11-27 — **المرحلة 1 (خلصت — واجهات):**
  1. `kasse-settlement.js/.css`: إزالة `position:sticky` عن بطاقة الملخص حتى ما تغطي أزرار الفئات النقدية، فصل زر العدّ (`den-add`) عن زر الطرح (`minus`) لإزالة `<button>` المتداخل، وتشغيل العرض الفوري قبل انتظار `/api/auth/me`.
  2. `accounting.js/.css`: تنظيم البطاقات الـ 14 ضمن 5 تبويبات واضحة (الصندوق والقيود، المستندات والمسودات، البنك والضرائب، الإقفال والتصدير، الإعدادات والحسابات)، ترجمة أنواع الحسابات (`ASSET`/`LIABILITY`/...)، توضيح خطأ DATEV عند غياب القيود، تفعيل تغذية راجعة لزر Debugging، وإضافة `dir="ltr"` لحقول ربط الحسابات.
  3. `accounting-agent.html`: تعطيل الأزرار السريعة وحقل الإدخال عند غياب مفتاح الذكاء الاصطناعي، وجلب اسم المستخدم الفعلي بدل الاسم الثابت.
  4. `flamo-night.js/.css` و`flamo-nav.js/.css`: نقل زر الوضع الليلي داخل الشريط العلوي `.fn-bar` لمنع تداخله مع شريط البحث، ومنع قص اسم المستخدم على الشاشات المتوسطة.

## سبرنت الليل 2026-11-28 (Claude Code على اللابتوب، بموافقة المالك)

- **تنسيق:** الليلة Claude Code ماسك كمان ملفات الواجهات (`kasse.*`, `kitchen.*`, `accounting.*`, `web-prototype/*` …) بموافقة المالك. Antigravity: `git pull` قبل ما تكمّل.
- **Checkpoint قبل السبرنت:** `9588fc7`.
- **خطوط حمرا:** ما في لمس لـ `web-prototype/builder/`، ولا `NARA-Stop`/`NARA-Start`، ولا الـ Übungsmodus أو الـ TSE أو الـ Kassenbon (`kasse-training.js`, `kasse-sync.js`, `tse-*.js`, `scripts/tse-*.mjs`, `kasse-receipt.js`, `day-closing*.js`، وأي سطر فيه `training`/`isTest`/TSE بباقي الملفات). ما في علامة تدريب عالمطبخ. الوكلاء للقراءة والاقتراح بس.
- **اتجاه التصميم (من المالك):** هوية Flamo وحدة، سلس، سهل، جميل، بلا تعقيد. الكاشير: إصلاحات وتوحيد ألوان/خط بس، بدون نقل أزرار.
- **DoD:**
  1. *شو لازم يشتغل:* (أ) 13 صفحة × ديسكتوب/موبايل × de/ar/en بلا أخطاء Console وبلا 404/500، والمشاكل المعروفة بالكاشير/المطبخ/الطلبات الحية/الموقع. (ب) لوحة محاسبة بـ 3 خطوات، ربح وخسارة مبسّط ودقيق، بنك أسهل. (ج) المدير والمحاسب الذكي أدواتهم كاملة وأرقامهم حقيقية، والواجهات واضحة بالموبايل. (د) `POST /api/accounting/platform-statements/ingest` + جامع كشوف مستقل.
  2. *الاختبارات:* `npm test` أخضر (إلا تنظيف `tse.test.js` على Windows — متروك عمداً)، `npm run i18n:audit`، Playwright E2E على سيرفر معزول (منفذ 4179).
  3. *حالات حدية:* Übungsmodus بيضل متل ما هو، طلبات `isTest` برّا الحسابات، RTL بالعربي، موبايل 375px، كشف مكرر، جلسة منتهية أو 2FA.
  4. *مو blocker:* تجربة الجامع على حسابات المنصات الحقيقية، وإجابات موديل حقيقية (بدها مفاتيح بـ `.env`).
- **سجل الشغل:**
  - اختبارات Windows: `tests/helpers/stop-server.js` (بيستنى السيرفر يطفي قبل حذف المجلد المؤقت → راح EPERM من 21 ملف)، `simulate-orders.test.js` بـ `pathToFileURL`، و`body-reader.js` بيصرّف باقي الـ upload قبل الـ 413 (كان الزبون يشوف ECONNRESET بدل 413 على Windows).
  - (أ) الكاشير/المطبخ/الطلبات الحية/الموقع (`8df014d`): «An Küche» بيستنى بس التسليم للمطبخ وورقة المطبخ بتنطبع بالخلفية (الدفع ما عاد يستنى نافذة الطباعة لـ 12 ثانية)؛ عناصر التلفون مخفية على الشاشات الأعرض (راح «Neuer Auftrag» المكرر و«0Warenkorb0,00 €»)؛ Lieferando مرة وحدة بالمصدر؛ بطاقة المطبخ بتبين الإضافات والملاحظات والحساسية بالأحمر مباشرة؛ قاعدة نوع طلب وحدة للمطبخ والطلبات الحية (TAKEAWAY = استلام)؛ `c.html` باسم Flamo وخطوط محلية (بلا Google Fonts).
  - هوية وحدة + محاسبة سهلة (`f48c295`): لون Flamo الأساسي `#ef491d` بكل الصفحات (كانوا 10 درجات برتقالي + أزرق)؛ `accounting-home` بـ 3 خطوات (شو وضعنا · شو ناقصنا · بسرعة)؛ `reports` فيها معادلة «كيف طلع الربح» مع فحص ظاهر إنو الحساب مظبوط والضريبة مو ربح؛ البنك: مطابقة الدفعات مع كشف المنصة المحفوظ، «ثبّت كل المطابقات الأكيدة» بضغطة، وسحب وإفلات للكشف؛ تصنيف موردين الأكل كبضاعة (و`gas`/`ewe` ما عادوا يغلطوا بـ Gastro/Brewery).
  - الوكلاء (`595edd3`): **مشكلة كبيرة انحلّت** — فتح AI Control كان يوقّف السيرفر كلو (الكاشير والمطبخ) 15–20 ثانية بسبب فحص `node --check` متزامن لكل الملفات؛ هلق async مع كاش 10 دقايق. المدير الذكي عندو `kitchen_queue` وما بيحسب مصاري لحالو (دايماً `ask_accountant`)؛ المحاسب بيذكر الأرقام بالضبط؛ `manager.html` مقفول بلا مفتاح ومبيّن الميزانية؛ AI Control بثلاث لغات وانشال مفتاح «التنفيذ التلقائي» اللي ما كان حدا يقراه.
  - كشوف المنصات (`e0dfd02`): الخطوة 2 `POST /api/accounting/platform-statements/ingest` (service) → صندوق وارد → تلغرام ✅/✖ (المالك بس) → بتنحفظ بالحسابات بس بعد الموافقة؛ كمان بطاقة موافقة بـ `accounting-home`. الخطوة 3 `platform-statements-collector.mjs`: جلسات محفوظة بس، ما بيسجّل دخول، ما بيلمس الجسور الحية، وعند انتهاء الجلسة/2FA بيوقف بهدوء وبيبعت تنبيه عبر `collector-alert`. روابط ومحددات البوابات الحقيقية لسا لازم تنضبط مع المالك (`platform-collector.config.example.json`، كلها `enabled:false`).
  - `npm test` صار `--test-concurrency=4`: نفس الوقت (~47 ث) بس بلا تايم آوت عشوائي لما كتير سيرفرات اختبار بيقوموا سوا.
- **نتائج التحقق (2026-11-28):**
  - `npm test`: 857 من 858 ✅ — الوحيد الأحمر تنظيف `tse.test.js` على Windows (EPERM بعد ما تخلص الاختبارات؛ كل اختبارات الـ TSE الـ 19 خضرا). ما انلمس عمداً بسبب قاعدة TSE — التصليح سطر واحد بـ `stopServer` لما المالك يوافق.
  - `npm run i18n:audit`: كل الصفحات ✅ بثلاث لغات.
  - Playwright E2E (منفذ 4179، Edge عبر `FLAMO_PW_CHANNEL=msedge`): **107 من 107 ✅** — `pages-audit.spec.mjs` (13 صفحة × de/ar/en × ديسكتوب/موبايل: بلا أخطاء JS/Console، بلا 404/500، العربي RTL، بلا سكرول جانبي بالموبايل) + الكاشير (مطبخ ← كاش/كارد/تقسيم بلا إعادة تحميل) + المطبخ/الطلبات الحية/التوزيع + الوصل والـ Storno.
- **جولة الصبح 2026-11-28 (06:31–08:00، تشغيل مجدول):**
  - الخط: شبكة الأمان بـ `flamo-font.css` صارت `FlamoAr,system-ui,'Segoe UI',Roboto,Arial,sans-serif` (كان `serif` → الإنكليزي/الألماني بالصفحات بلا خط خاص كان يطلع serif).
  - `tests/e2e/pages-audit-more.spec.mjs`: 15 صفحة تانية (dispatch, driver, delivery, customers, customer-book, reminders, team, staff, status, sales, admin-foundation, reception, update, anleitung, menu-anleitung) × de/ar/en × ديسكتوب/موبايل + فحص إنو الخط ما بيرجع serif. لقى شغلة وحدة: `delivery.html` بلا `token`/`orderId` كان يطلب `/api/delivery/scan?orderId=` → 404؛ هلق بيبين «QR ungültig» بدون طلب. ما في «NARA» ظاهر بالواجهات (بس رموز داخلية).
  - `tests/e2e/sprint-features.spec.mjs`: (أ) بطاقة المطبخ بالإضافات والحساسية بالأحمر `.alg`، (ب) معادلة الربح و«Rechnung geht auf ✓»، (ج) ingest كشف Uber CSV → `#pst-inbox` → «Buchen» → APPROVED، (د) دفعة بنك = payout الكشف المحفوظ → «Alle sicheren Treffer bestätigen» → MATCHED:PLATFORM_STATEMENT.
  - ملاحظة: `dispatch.html` بيطلب مسار الشوارع مباشرة من `router.project-osrm.org` (سيرفر تجريبي مجاني) من المتصفح؛ لما يرفض (CORS/ضغط) بيطلع خطأ بالـ Console والخريطة بترجع للخط المستقيم. الاختبار بيتجاهل أخطاء CORS لخدمات برّا بس. بروكسي/كاش عالسيرفر = قرار للمالك.
  - النتائج: `npm test` 854 ✅ + 3 skipped من 858 (الأحمر الوحيد تنظيف `tse.test.js` المعروف)؛ Playwright E2E كامل **201 من 201 ✅**.
- **2026-11-28 — طلب المالك: 3 ميزات محاسبة وأتمتة (خطوة بخطوة، Checkpoint قبل البدء `8a7cd59`):**
  - **الخطوة 1 — Qonto كل الحركات (خلصت):** `qonto-sync.js` صار عندو `fetchAll` (الواردة والصادرة، `status[]=completed`، صفحات، `settled_at_from` = آخر حركة Qonto − 5 أيام، أو `QONTO_SYNC_FROM`، أو 1 كانون التاني) و`syncAll` (قفل لتشغيل واحد بنفس الوقت + audit `BANK_SYNC_QONTO`). الحركات الجديدة بتنحفظ `UNMATCHED` مع `suggestedCategory` و`suggestedMatch` كاقتراح بس. إذا الحركة موجودة من CSV/PDF (نفس التاريخ والمبلغ والوصف) بتتعلّم `POSSIBLE_DUPLICATE` وما بتدخل بالمطابقة التلقائية. الصادرة ما بتطابق طلبات أبداً (`bank-pay` بيرفضها). Routes: `GET /api/accounting/bank/qonto-status`، و`POST /api/accounting/bank/qonto-sync` (المالك بس؛ 409 بلا مفاتيح، 502 إذا Qonto وقع). مزامنة بالخلفية كل 30 دقيقة إذا `QONTO_LOGIN`/`QONTO_SECRET` موجودين، واللوب السريع (20 ث) للتحويلات بضل متل ما هو. `banking.html`: بطاقة «سحب الآن من البنك» (بتبين بس إذا Qonto مضبوط) + علامة «ممكن مكررة». اختبارات: `tests/qonto-sync.test.js` (10) + `tests/qonto-sync-server.test.js` (سيرفر حقيقي + Qonto وهمي). `npm test`: 863 ✅ + 3 skipped من 867 (الأحمر الوحيد تنظيف `tse.test.js` المعروف). `i18n:audit` ✅. ما انجرّب على حساب Qonto حقيقي (بدها مفاتيح `.env`).
  - **الخطوة 2 — مستخرج الأصناف والأسعار من الفواتير القديمة (خلصت 2026-11-29):**
    - تاب «📚 فواتير قديمة» بـ `inventory-foundation.html`، من ملف `catalog-import-ui.js` (de/ar/en، ومضاف لـ `FRONTEND_JS` بـ `auth.js`).
    - الرفع: لحد 20 ملف PDF/JPG/PNG بالدفعة. بتنقرا وحدة ورا التانية بالخلفية بـ `catalog-import-jobs.js` عبر `invoiceExtractor.extract`. الملفات بتنحفظ بـ `data/documents/historical/` كأرشيف بس، مو بـ `documents`. المسودة بـ `data.catalogImports` (آخر 20 دفعة)، وبتكمّل لحالها إذا السيرفر عمل restart وقت القراءة.
    - `catalog-import.js`: بيحوّل الأسطر لمعاينة. بيطابق المورّد (بالاسم بدون GmbH/KG) والصنف (رمز المورّد، بعدين الاسم). بيتجاهل Pfand/Rabatt/Fracht والسعر ≤ 0. بيحسب السعر لكل وحدة أساسية (g/ml/piece من kg/l/cl/Stk).
    - علامات بالمعاينة: «الوحدة مو واضحة»، «التاريخ ناقص»، و«مستوردة قبل» (بمفتاح المورّد + رقم الفاتورة + الصنف).
    - الموافقة (`apply`) بتعمل `suppliers` / `inventoryItems` (`currentStock: 0`، `unit` + `baseUnit`) / `supplierArticles` / `purchasePriceHistory`، كلها `source: 'HISTORICAL_IMPORT'`، و`createdAt` = تاريخ الفاتورة، وaudit `CATALOG_HISTORICAL_IMPORT`. ما بتلمس المخزون ولا `stockMovements` ولا `invoices` ولا القيود (في فحص `STOCK_CHANGED`). إذا وحدة الصنف المربوط مختلفة، بيطلع الغلط `UNIT_MISMATCH` بدل ما يحفظ سعر غلط.
    - **Wareneinsatz:** `profitLossReport` وترحيل COGS بـ `server.js` بيتجاهلوا `HISTORICAL_IMPORT` (قرار المالك). Dish-cost والمحاسب وكشف التغيّرات الغريبة بالأسعار بيشوفوها عادي.
    - Routes (للمالك بس): `GET/POST /api/inventory/historical-import`، و`GET .../:id`، و`POST .../:id/approve`. بلا مفتاح AI بيرجع 409 `NO_AI_KEY`.
    - `invoice-extraction-provider.js` صار بيقبل `ANTHROPIC_BASE_URL` (للاختبار).
    - اختبارات: `tests/catalog-import.test.js` (8)، و`tests/catalog-import-server.test.js` (سيرفر حقيقي + Claude وهمي: الصلاحيات، القراءة، ملف فاشل، الموافقة، المخزون والفواتير ما تغيّرت، `cogsCents` = 0).
    - النتائج: `node --test --test-concurrency=2` بيعطي 872 ✅ + 3 skipped من 876 (الأحمر الوحيد `tse.test.js` المعروف). بـ `npm test` (concurrency 4) بتفشل كل مرة اختبارات مختلفة من الضغط (auth-server/resilience/simulate)، وكلها بتنجح لحالها. `i18n:audit` ✅. Playwright `pages-audit` لـ inventory-foundation و banking: 12/12 ✅.
    - ما انجرّب على فواتير حقيقية (بدها مفتاح AI بـ `.env`).
  - **الخطوة 3 — صندوق الرفع الموحّد الذكي (خلصت 2026-11-29):**
    - `doc-router.js` بيصنّف بمرحلتين: قواعد بلا تكلفة (عناوين أعمدة الـ CSV، تجربة `parseUberCsv`، أسماء الملفات: Kontoauszug/Umsatzliste/أسماء المنصات/Miete/Strom…)، وإذا ما حسمت (< 0.85) بيعمل طلب Claude قصير (`classifyWithClaude`، `NARA_ROUTER_MODEL` أو `claude-haiku-5-5`). تحت 0.6 بيصير «اختار النوع».
    - التوجيه، وكلو مسودة:
      - فاتورة شراء ← مستند `SUPPLIER_INVOICE` + فاتورة `DRAFT` فيها بنود بالشكل اللي بتقبلو مراجعة الفواتير، والمورّد بيتطابق.
      - مصروف ← مستند `EXPENSE_INVOICE` + فاتورة `DRAFT` مع `category` (الـ GuV بيقراها بعد الاعتماد)، والبنود بـ `expenseLines`.
      - كشف منصة ← `platform-ingest`. وفاتورة عمولة من منصة بتروح لهون كمان.
      - كشف بنك ← معاينة (`markDuplicates`)، والحركات بتنستورد `UNMATCHED` بس بعد الموافقة.
    - `refineInvoiceType`: الفاتورة القصيرة من شركة خدمات (Stadtwerke، Telekom…) بتصير مصروف. تجّار البضاعة بيضلّوا مشتريات.
    - موافقة بضغطة لكل مستند، بنفس فحوص `invoices/approve` (مورّد + تاريخ + إجمالي، والصافي + الضريبة = الإجمالي). ما في Wareneingang.
    - «غيّر النوع» بيلغي المسودة القديمة (`CANCELLED`، ما بتنحذف)، والمستند القديم بيتعلّم `superseded`، وكشف المنصة المعلّق بيترفض. بعد الاعتماد ممنوع.
    - منع التكرار بـ sha256. الطابور بالخلفية بيكمّل بعد restart.
    - **نوع الورقة (2026-11-30، بعد فواتير The Pool):** القارئ بيرجّع `documentKind` (INVOICE / COLLECTIVE_INVOICE / DELIVERY_NOTE / ORDER_CONFIRMATION / CREDIT_NOTE) و`relatedDocumentNumbers` (أوراق التوصيل جوّا الـ Sammelrechnung).
      - Lieferschein/Bestellnachweis → حالة `FILED`، هدف `REFERENCE`، مستند `accountingType:'NONE'` فيه البنود، **بلا مسودة فاتورة** (مش فاتورة UStG، ما في Vorsteuer). إذا المالك اختار «فاتورة شراء» بنفسو (`by:'OWNER'`) بتنعمل مسودة عادية (مورّد بلا فواتير).
      - Sammelrechnung → مسودة وحدة فيها `includedDeliveryNotes`، وبتربط أوراق التوصيل المحفوظة (`linkedInvoiceId`)؛ وورقة توصيل بتوصل بعدها بتنربط فيها.
      - `findDuplicates`: نفس المورّد + نفس الرقم، أو Sammelrechnung ↔ ورقة توصيل جوّاها (الملغاة ما بتنحسب). بيطلع بالـ summary وبرسالة التلغرام، والاعتماد بيرجع 409 `POSSIBLE_DUPLICATE` إلا مع `confirmDuplicate:true` (تأكيد تاني بالواجهة، ومسجّل بالـ audit).
      - بدون `documentKind` (Gemini/قديم) = فاتورة عادية متل قبل. اختبارات: `tests/doc-router-kinds.test.js` (8).
    - Routes (للمالك؛ مفتاح المدير = OWNER): `POST /api/doc-router/upload`، `GET /api/doc-router/inbox`، `POST /api/doc-router/:id/retype`، `POST /api/doc-router/:id/approve`.
    - Audit: `DOCUMENT_RECEIVED`، `DOCUMENT_ROUTED`، `DOCUMENT_RETYPED`، `DOCUMENT_ROUTE_APPROVED`.
    - **Telegram:** `telegram-accounting.js` بيبعت الملفات عبر `routeDocument`. **الشريك** بيوصلو «📥 وصل للمراجعة ✅» بس، بدون نوع ولا أرقام. المالك بيوصلو «وصل» وبعدين وين راح (`ownerRoutedText`). مسار `saveDocument` القديم بيضل احتياطي.
    - الواجهة `doc-router-ui.js` بـ accounting-home و banking و inventory-foundation (تاب الفواتير)، بثلاث لغات، واللغة من `<html lang>`.
    - `bank-ai.js` و`platform-statement.js` صاروا بيقبلوا `ANTHROPIC_BASE_URL` (للاختبار).
    - اختبارات: `tests/doc-router.test.js` (14)، `tests/doc-router-server.test.js` (سيرفر + Claude وهمي)، `tests/e2e/doc-router.spec.mjs` (2). الـ E2E لقى bug بالواجهة: «غيّر النوع» كان يرجع للنوع القديم بعد إعادة الرسم، وانصلح.
  - **بعد الخطوة 3 (بموافقة المالك بنفس الجلسة، بلا توقف):**
    - **الاختبارات:** `npm test` صار `--test-concurrency=2`. و`programming-log-server.test.js` صار يفحص الـ PIN كرقم مستقل بس، مش جوّا IDs أو timestamps.
    - **مطابقة الصادرة** (`bank-match.js`):
      - أسماء بديلة (`MELKAA` = Meledi، و`supplier.aliases`/`bankName`).
      - Skonto لحد 3%، بس إذا اسم المورّد أو رقم الفاتورة موجود بالوصف.
      - تحويل واحد لـ 2–3 فواتير لنفس المورّد (`INVOICES` بـ `id1+id2`، وبتنحسب مستعملة بعدها).
      - سحب المنصة: كشف بـ payout سالب أو رسوم مطابقة ← high، وإلا اقتراح `PLATFORM_FEES`.
      - المسودات بتنقترح بثقة أقل.
      - `bank-category`: سحب المنصة = `PLATFORM_FEES`. و`banking.html` فيها فلتر «الصادرة المفتوحة».
      - اختبار: `tests/bank-match-outgoing.test.js`.
    - **كاشف ارتفاع الأسعار** (`price-watch.js`):
      - ≥ 10% مقابل آخر سعر بآخر 12 شهر (مع `HISTORICAL_IMPORT`). المقارنة بس بين نفس النوع: سعر الوحدة الأساسية مع سجل فيه `baseUnit`، وسعر العبوة مع نفس مقال المورّد.
      - `POST /api/accounting/price-check` و`GET /api/accounting/price-alerts`.
      - `price-watch-ui.js` بيعرض شريط تنبيه بمراجعة الفواتير.
      - Telegram للمالك مرة لكل فاتورة (مسودة الصندوق أو عند `invoices/approve`).
      - اختبار: `tests/price-watch.test.js`.
    - **«شو ناقصنا»** بـ `accounting-home`: المستندات الواردة الناطرة، كشوف المنصات، ارتفاع الأسعار، وقائمة الشهر (البنك غير المطابق…). بتتحدّث بعد أي رفع.
    - **التحقق النهائي (2026-11-29):**
      - `npm test` (concurrency 2): 902 ✅ + 3 skipped من 906. الأحمر الوحيد تنظيف `tse.test.js` المعروف. بتشغيل قبلو فشلوا اختبارين من `auth-server` (ORDER_SYNC) من الضغط، ونجحوا لحالهم مرتين.
      - `npm run i18n:audit` ✅.
      - Playwright E2E كامل (`FLAMO_E2E_PORT=4179`، `NARA_NO_MONITOR=1`، Edge): **203 من 203 ✅**، ومعهم `doc-router.spec.mjs`.
      - سيرفر قديم كان شغّال على 4179 (من 28.11 الساعة 18:16، `127.0.0.1` بس) انوقف بطلب المالك، والبورت فاضي هلق. ما انلمس سيرفر 4185 ولا TSE ولا builder.
    - **الوكلاء:** `accounting-agent` فيه أدوات `incoming_documents` (مع الرافع والدور من Telegram) و`price_alerts`، و`bank` بيرجّع `unmatchedAll`. `manager-agent` بيحوّل هالأسئلة لـ `ask_accountant`. اختبار: `tests/agent-inbox-tools.test.js`.
- **تشغيل ليلي 2026-11-30 (Claude Code، بدون رقابة، تفاصيل بـ `NIGHT_LOG.md`):**
  - مراجعة الـ 7 commits (`b20916d`): doc-router ما عاد يعلق بـ ROUTING (restart/ملف ناقص → يرجع للدور أو FAILED) + CSV بـ BOM؛ Qonto أول مزامنة كاملة ما عادت تبلّش من «اليوم − 5» (اللوب السريع كان يقدّم البداية)؛ catalog-import ما عاد يعمل مورّد يتيم بسطر غلط.
  - اختبارات السيرفر (`f498f35`): `tests/helpers/free-port.js` — port من النظام بدل عشوائي متداخل. سبب فشل auth-server/ORDER_SYNC تحت الضغط كان تصادم ports (الاختبار كان يحكي مع سيرفر اختبار تاني).
  - أسعار الشراء (`eb77507`): `price-unit.js` بيحوّل `purchasePriceHistory.unitPrice` وقت القراءة لسعر وحدة الصنف (فاتورة مرحّلة = سعر العبوة ÷ المحتوى؛ استيراد g/ml → وحدة الصنف). مستعمل بـ COGS (GuV + القيد التلقائي)، dish-cost، anomalies، المحاسب. بلا migration. القيود COGS القديمة ما انلمست.
  - doc-router حالات حدية (`cc3b079`): > 20MB، > 10 ملفات، CSV فاضي، نفس الملف مرتين، retype بعد APPROVED — كلها مظبوطة، صار عليها اختبارات.
  - النتيجة: `npm test` 923 ✅ + 3 skipped من 927 (الأحمر بس `tse.test.js` المعروف)، `i18n:audit` ✅. ما في E2E (ما انلمس UI).
  - جولة تانية: `cogs-diff.js` + `node scripts/cogs-diff-report.mjs` (قراءة بس → `outputs/`). البيانات الحقيقية ما فيها قيود COGS، فما في تصحيح (`df5a5bc`). باقي اختبارات السيرفر صار ياخد port من النظام (`ad23d19`). `matchSupplier` ما عاد يطابق بكلمة مهنة متل Getränke/Bäckerei (`390cb4e`). `npm test` 936 ✅ من 940.
- **للمالك الصبح:** (1) `git push` ما مشي من اللابتوب (ما في تسجيل دخول GitHub بالـ git) — افتح GitHub Desktop واكبس «Push origin». (2) طابعة المطبخ: إذا بدك ولا نافذة طباعة أبداً، حط طابعة المطبخ على «Windows» أو «Netzwerk» من لوحة 🖨️ بالكاشير (الطباعة من السيرفر بدون نافذة). (3) مفاتيح `.env`: `ANTHROPIC_API_KEY` (قراءة PDF الكشوف والوكلاء)، و`NARA_SERVICE_KEY` إذا الجامع رح يشتغل من جهاز تاني. (4) جلسة الجامع لكل منصة: نسجّل دخول سوا مرة ونحفظ الـ storageState، ونضبط روابط البوابات. (5) أسماء منتجات بالمنيو لسا «IU Gene Burger / Iu Gene Taco» — بيانات المنيو، مو كود.

- **2026-12-03 — إيصالات ممسوحة (Kassenbons) + Zeitlimit Gemini (بموافقة المالك على الـ DoD):**
  - السبب: 14 من 22 ملف فشلوا بـ `GEMINI_TIMEOUT`؛ أغلبها ورقة وحدة فيها 2–3 إيصالات من محلات مختلفة، والنظام كان يقراها كفاتورة وحدة.
  - التصنيف بيرجّع `receiptCount`. إذا ≥ 2 (أو اسم المورّد فيه « / » أو «Multiple») → `extractReceipts` (طلب Gemini واحد بمخطط صغير) → كل إيصال بيصير إدخال لحالو (`…_Bon1von3.pdf`، `receiptOf`، `preExtracted`، `presetCls`) بمسودة لحالها، والأصل `SPLIT`. إيصال وحيد بينقبل مباشرة بلا قراءة تانية. الإيصال من محطة بنزين (`receiptKind: FUEL`) → مصروف `VEHICLE`.
  - مهلة Gemini الافتراضية صارت 120 ث (`NARA_GEMINI_TIMEOUT_MS`)، وعند Zeitlimit بيعيد القراءة مرة وحدة بعد 15 ث (`deps.timeoutRetryDelays`).
  - «🔄 اقرا من جديد»: `POST /api/doc-router/:id/reread` (`DR.reread`) — بيلغي المسودة القديمة (`CANCELLED`/`REREAD`، ما بتنحذف) وبيعيد القراءة بنفس النوع بلا تصنيف جديد. ممنوع لأجزاء ورقة الإيصالات، والمعتمد، وكشوف البنك والمنصات.
  - القراءة بتضل بـ Gemini (قرار المالك، المفتاح المدفوع `_4`).
  - اختبارات: `tests/doc-router-receipts.test.js` (12، ومعها أمثلة Karan 2021 وHandelshof Netto/MwSt). `npm test`: 1050 ✅ + 7 skipped من 1057، 0 فشل. `i18n:audit` ✅.
  - **تصليح نفس اليوم (بموافقة المالك):** المهلة كانت بتتضاعف (4 مفاتيح × موديلين × 120 ث). هلق في وقت أقصى لكل ملف: القراءة 180 ث (`NARA_INVOICE_BUDGET_MS`) والتصنيف/التقسيم 60 ث (`NARA_GEMINI_JSON_BUDGET_MS`)، يعني تقريباً 4 دقايق بالكتير. إذا خلص الوقت، بيروح مرة وحدة على آخر مفتاح (المدفوع)، وما بيلف على كل المفاتيح. خطأ 429/401/403 لسا بيبدّل متل قبل. التصنيف ما بيعيد إذا خلص الوقت، وتقسيم الإيصالات ما بيرجع للقارئ البطيء. إعادة المحاولة بالـ router صارت بس إذا انضبط `NARA_TIMEOUT_RETRY_MS`. اختبارات: 18 بـ `tests/doc-router-receipts.test.js`. `npm test`: 1059 ✅ + 10 skipped من 1069، 0 فشل.

- **2026-12-05 — قسم التقييمات ⭐ + رفع التقييمات (بموافقة المالك على الـ DoD، الخطة بـ `plans/PLAN_RATINGS.md`):**
  - `ratings.js` (دوال صافية) + `data/ratings.json` (ملف لحالو، بالنسخ الاحتياطي، ما بيلمس `nara-admin.json`). المنصات: Lieferando، Uber Eats، Google، TripAdvisor (ثانوي).
  - رقم أسبوعي يدوي (الأسبوع من الاثنين، نفس الأسبوع بيستبدل). الفرق عن آخر أسبوع متسجّل؛ أول أسبوع بلا مقارنة، والأسابيع الناقصة بتنعدّ.
  - هدف لكل منصة (1 ≤ الهدف < 5) + «كم تقييم 5⭐ ناقصنا» (تقريبي). الشكاوى: 5 أسباب (تأخير/برودة/غلط/طعم/تغليف)، «ردّينا؟»، علامة بعد 48 ساعة، إقفال/فتح. رد ألماني من قوالب للنسخ بس، ما في إرسال لأي منصة.
  - مشكلة الأسبوع: أكتر سبب بآخر 28 يوم (التعادل للأحدث) + إجراء مقترح + «انعمل» لهالأسبوع.
  - API (مالك/مدير بس): `GET /api/ratings`، `POST /api/ratings/{snapshot|target|settings|complaint|fix}`، `POST /api/ratings/complaint/:id/{replied|close|reopen}`.
  - `ratings.html` (de/ar/en): روتين أسبوعي، كروت المنصات، مشكلة الأسبوع، الشكاوى، كرت QR لتقييم Google (`vendor/qrcode.bundle.js`، 4 كروت بالطباعة، بلا لمس الإيصال). بالقائمة بقسم «النظام» لأنو «التشغيل» مليان (حد 6).
  - اختبارات: `tests/ratings.test.js` (17)، `tests/ratings-server.test.js` (4)، `tests/e2e/ratings.spec.mjs` + `ratings.html` بـ `pages-audit-more`. `npm test`: 1107 ✅ + 10 skipped، 0 فشل. `i18n:audit` ✅. Playwright: 7/7 ✅.
  - لسا: رابط تقييم Google لازم يحطّو المالك بالصفحة. كرت «Google Business Profile» والـ SEO مهمة لحالها. مو blocker: السحب التلقائي، الردود الآلية، الرسوم، تذكير تلغرام.

- **2026-12-05 (بالليل، المالك نايم وموافق يكمّل للآخر) — تحليل المبيعات 📊 (البند 7 بالخارطة، DoD موافق عليه):**
  - `analytics.js` (قراءة بس، بلا AI): نفس مصدر `sales-ledger` — الكاشير/الموقع من الدفعات المكتملة (دفعات نفس الطلب = طلب واحد)، والمنصات من طلباتها. برّا: التجربة/التدريب، الملغى، والمستورنو كامل (الـ Storno الجزئي بينطرح من الطلب). يوم الشغل من `business-day` (قبل 05:00 = اليوم اللي قبل)، والساعة بتوقيت برلين.
  - الأرقام: المبيعات، الطلبات، متوسط الطلب، الأصناف + مقارنة بالفترة اللي قبل بنفس الطول. الأصناف: أكتر 10 بالعدد وبالمبلغ، وأقل 10 (إذا أكتر من 10)، ومفتاح الصنف = منتج المنيو أو الاسم؛ رسوم التوصيل برّا. الهامش = سعر البيع الفعلي للقطعة − تكلفة الوصفة الكاملة (`dish-cost`)، وإلا «بلا وصفة».
  - مصفوفة المنيو (Kasavana-Smith): شعبية ≥ 70% من الحصة المتوقعة × هامش ≥ المتوسط الموزون → نجوم/أحصنة شغل/ألغاز/خاسرين مع نصيحة. بدها ≥ 2 أصناف بوصفة كاملة. **هلق ما في وصفات بالبيانات** → المصفوفة بتطلب تنضاف وصفات.
  - الوقت: الساعات (ترتيب يوم الشغل 10→04)، متوسط المبيعات لكل يوم أسبوع، خريطة يوم × ساعة. القنوات (كاشير/موقع/منصة/Loco) ونوع الطلب (توصيل/استلام/بالمحل).
  - API: `GET /api/reports/analytics?from=&to=` أو `?preset=week|lastweek|month|30d` (صلاحية التقارير ACCT: مالك/مدير/محاسب)، بيقرا الأرشيف (`withArchive`) للفترة + الفترة اللي قبلها. أخطاء 422: `BAD_DATE`، `BAD_RANGE`، `RANGE_TOO_LONG` (> 366 يوم)، `BAD_PRESET`.
  - الواجهة: تابين بـ `reports.html` («💶 الربح والخسارة» | «📊 تحليل المبيعات»، رابط مباشر `reports.html#analytics`)، من `reports-analytics.js` (بـ `FRONTEND_JS`). رسوم HTML/CSS: سلسلة وحدة بلون Flamo، والخريطة الحرارية درجات لون واحد، وكل عمود/خلية عليه tooltip بالأرقام.
  - اختبارات: `tests/analytics.test.js` (14)، `tests/analytics-server.test.js` (4: الصلاحيات، الأرشيف، الفترات، الأخطاء)، `tests/e2e/reports-analytics.spec.mjs` (ديسكتوب + موبايل بلا سكرول جانبي × 3 لغات؛ مضاف لمشروع mobile بـ `playwright.config.mjs`). `npm test`: 1125 ✅ + 10 skipped، 0 فشل. `i18n:audit` ✅. Playwright E2E كامل (Edge): **220 ✅ + 6 skipped، 0 فشل**.
  - الأرقام الحقيقية بتبين على كمبيوتر المحل (اللابتوب `orders` فاضي). مو blocker: التوقعات، CSV، إنتاجية الساعات، نسبة الإضافات.
