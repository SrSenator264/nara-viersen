// closing-wizard.spec.mjs — معالج تقفيلة اليوم خطوة بخطوة (kasse-closing-wizard.html) بمتصفح حقيقي ضد السيرفر التجريبي.
// البيع عبر نفس API الكاشير؛ التقفيلة والحفظ والطباعة عبر الـAPI الموجودة. الشاشة بلغة الموظف، الأوراق بالألماني.
import { test, expect } from 'playwright/test';
import { createRequire } from 'node:module';
const W = createRequire(import.meta.url)('../../kasse-closing-wizard.js');

const uid = () => Math.random().toString(36).slice(2, 8);
const ITEM = (cents) => ({ name: 'E2E Wizard', category: 'Beef Burger', quantity: 1, unitCents: cents, totalCents: cents });
function apiCaller(request) {
  return async (method, path, data) => {
    const r = await request.fetch(path, { method, data });
    let json = null; try { json = await r.json(); } catch { /* مو JSON */ }
    return [r.status(), json];
  };
}
async function openOrder(call, cents, createdAt = new Date().toISOString()) {
  const id = 'ord_e2e_w_' + uid(), cart = [ITEM(cents)];
  const order = { id, type: 'pickup', orderType: 'PICKUP', cart, totalCents: cents, delivery: {}, status: 'OPEN', createdAt };
  const [s] = await call('POST', '/api/kasse/events', { action: 'ORDER_SYNC', order });
  expect(s).toBe(200);
  return order;
}
async function pay(call, order, method) {
  const [s] = await call('POST', '/api/kasse/events', { action: 'FINALIZE_PAYMENT', order, paymentLines: [{ method, amountCents: order.totalCents, amountReceivedCents: order.totalCents }], paymentRequestId: 'r' + uid() });
  expect(s).toBe(200);
}
// العدّ "الصح" لمبلغ: ورق وفراطة بالترتيب
const greedy = (cents) => { const o = {}; for (const d of W.DEN) { const n = Math.floor(cents / d); if (n) { o[d] = n; cents -= n * d; } } return o; };
async function fillCounts(page, counts) {
  for (const d of W.DEN) await page.getByTestId('cw-count-' + d).fill(counts[d] ? String(counts[d]) : '');
}
const next = (page) => page.getByTestId('cw-next').click();

test.describe.configure({ mode: 'serial' });

test('اللغة: الموظف بيختار عربي → RTL وكل النص عربي، وبيرجع ألماني', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(String(e)));
  await page.goto('/kasse-closing-wizard.html');
  await expect(page.getByTestId('cw-step-who')).toContainText(W.T.de.who);
  await page.locator('#cw-lang button', { hasText: 'ع' }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByTestId('cw-step-who')).toContainText(W.T.ar.who);
  await expect(page.getByTestId('cw-next')).toHaveText(W.T.ar.start);
  await expect(page.getByTestId('cw-real')).toContainText(W.T.ar.real);
  await page.locator('#cw-lang button', { hasText: 'EN' }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await expect(page.getByTestId('cw-step-who')).toContainText(W.T.en.who);
  await page.locator('#cw-lang button', { hasText: 'DE' }).click();
  await expect(page.getByTestId('cw-step-who')).toContainText(W.T.de.who);
  expect(errors).toEqual([]);
});

test('التقفيلة كاملة خطوة بخطوة: فاتورة مفتوحة بتوقّف، بطاقة، عدّ غلط مرّة، فراطة بكرا، حفظ وطباعة بالألماني', async ({ page, request }) => {
  const call = apiCaller(request);
  const errors = []; page.on('pageerror', e => errors.push(String(e)));
  // منسكّر "مبارح" (?day=) مش اليوم — لأنه التقفيلة نهائية، واليوم لازم يضل مفتوح لباقي الاختبارات (Storno).
  // مبارح: فراطة بداية 150 € وسحب 12,50 € بدفتر الصندوق، وفاتورة لسا مفتوحة.
  const [, p0] = await call('GET', '/api/day-closing/preview');
  const y = new Date(p0.day + 'T12:00:00Z'); y.setUTCDate(y.getUTCDate() - 1);
  const day = y.toISOString().slice(0, 10);
  for (const [type, amountCents] of [['OPENING', 15000], ['WITHDRAWAL', 1250]]) {
    const [s, j] = await call('POST', '/api/accounting/cashbook', { date: day, type, amountCents, description: 'E2E ' + type });
    expect(s, JSON.stringify(j)).toBeLessThan(300);
  }
  const pending = await openOrder(call, 1300, day + 'T12:00:00Z');

  await page.goto('/kasse-closing-wizard.html?day=' + day);
  await expect(page.getByTestId('cw-real')).toContainText(W.T.de.real);
  await expect(page.getByTestId('cw-empty')).toContainText(W.T.de.emptyWarn);
  await expect(page.getByTestId('cw-next')).toBeEnabled();
  await next(page);

  // 1) فواتير مفتوحة: ما في تكملة
  await expect(page.getByTestId('cw-step-open')).toBeVisible();
  await expect(page.getByTestId('cw-open-list')).toContainText('13,00 €');
  await expect(page.getByTestId('cw-next')).toBeDisabled();
  await expect(page.getByTestId('cw-to-kasse')).toHaveAttribute('href', 'kasse.html');
  await pay(call, pending, 'CASH');
  await page.getByTestId('cw-recheck').click();
  await expect(page.getByTestId('cw-bubble-good')).toContainText(W.T.de.openNone);
  await next(page);

  // 2) مصاري طلعت
  const [, pv] = await call('GET', '/api/day-closing/preview?day=' + day);
  const R = pv.report, cardCents = R.revenue.cardCents, expected = R.cash.expectedCents;
  expect(R.open.count).toBe(0);
  expect(expected).toBeGreaterThan(0);
  await expect(page.getByTestId('cw-step-out')).toBeVisible();
  if (R.cash.withdrawalsCents) await expect(page.getByTestId('cw-step-out')).toContainText(W.eur(R.cash.withdrawalsCents));
  await expect(page.getByTestId('cw-next')).toHaveText(W.T.de.outOk);
  await next(page);

  // 3) جهاز البطاقات: غلط → سبب أو تصحيح
  await expect(page.getByTestId('cw-step-card')).toBeVisible();
  await page.getByTestId('cw-card-input').fill(W.eur(cardCents + 500).replace(' €', ''));
  await page.getByTestId('cw-card-check').click();
  await expect(page.getByTestId('cw-bubble-bad')).toBeVisible();
  await expect(page.getByTestId('cw-next')).toBeDisabled();
  await page.getByTestId('cw-card-input').fill((cardCents / 100).toFixed(2).replace('.', ','));
  await page.getByTestId('cw-card-check').click();
  await expect(page.getByTestId('cw-bubble-good')).toContainText(W.T.de.cardOk);
  await next(page);

  // 4) العدّ: أول مرّة زيادة 1 € → "عِدّ كمان مرّة" بدون كشف المطلوب
  await expect(page.getByTestId('cw-step-count')).toBeVisible();
  const right = greedy(expected), wrong = { ...right, 100: (right[100] || 0) + 1 };
  await fillCounts(page, wrong);
  await expect(page.getByTestId('cw-total')).toHaveText(W.eur(expected + 100));
  await page.getByTestId('cw-plus-5000').click();
  await expect(page.getByTestId('cw-total')).toHaveText(W.eur(expected + 5100));
  await page.getByTestId('cw-count-5000').fill(right[5000] ? String(right[5000]) : '');
  await next(page);
  await expect(page.getByTestId('cw-bubble-warn')).toContainText(W.T.de.resRecount);
  await expect(page.getByTestId('cw-step-result')).not.toContainText(W.T.de.resExp);
  await expect(page.getByTestId('cw-next')).toHaveCount(0);
  await page.getByTestId('cw-recount').click();

  // العدّ التاني صح → مظبوط
  await expect(page.getByTestId('cw-count-100')).toHaveValue(String(wrong[100]));
  await page.getByTestId('cw-count-100').fill(right[100] ? String(right[100]) : '');
  await expect(page.getByTestId('cw-total')).toHaveText(W.eur(expected));
  await next(page);
  await expect(page.getByTestId('cw-bubble-good')).toContainText(W.T.de.resOk);
  await next(page);

  // 5) فراطة بكرا: الصندوق + الظرف = المعدود
  await expect(page.getByTestId('cw-step-float')).toBeVisible();
  await page.getByTestId('cw-target').fill('20');
  await page.getByTestId('cw-target').press('Tab');
  const sp = W.splitFloat(right, Math.min(2000, expected));
  await expect(page.getByTestId('cw-keep')).toContainText(W.eur(sp.keepTotal));
  await expect(page.getByTestId('cw-deposit')).toContainText(W.eur(sp.depositTotal));
  await next(page);

  // 6) تأكيد وحفظ: تنبيه "حقيقي" + يوم بلا مبيعات → نافذة صفرا ← تأكيد نهائي
  await expect(page.getByTestId('cw-step-confirm')).toContainText(W.T.de.real);
  await expect(page.getByTestId('cw-step-confirm')).toContainText(W.T.de.emptyWarn);
  await expect(page.getByTestId('cw-close')).toHaveText(W.T.de.close);
  // "لأ، ارجع" ما بيحفظ شي
  await page.getByTestId('cw-close').click();
  await expect(page.getByTestId('cw-dialog-empty')).toBeVisible();
  await page.getByTestId('cw-dlg-no').click();
  await expect(page.getByTestId('cw-dialog-empty')).toHaveCount(0);
  await page.getByTestId('cw-close').click();
  await page.getByTestId('cw-dlg-yes').click();
  await expect(page.getByTestId('cw-dialog-confirm')).toContainText(W.T.de.cfmT);
  await page.getByTestId('cw-dlg-no').click();
  const [, mid] = await call('GET', '/api/day-closing/preview?day=' + day);
  expect(mid.status.closed, 'بدون "إيه" ما في تسكير').toBe(false);
  // التسكير بس بعد "إيه" مرّتين
  await page.getByTestId('cw-close').click();
  await page.getByTestId('cw-dlg-yes').click();
  await expect(page.getByTestId('cw-dialog-confirm')).toBeVisible();
  await page.getByTestId('cw-dlg-yes').click();
  await expect(page.getByTestId('cw-done')).toContainText(W.T.de.doneT);

  // انحفظت بالسيرفر: العدّ والفئات والباقي والملاحظة بالألماني
  const [, after] = await call('GET', '/api/day-closing/preview?day=' + day);
  expect(after.status.closed).toBe(true);
  const [, rr] = await call('GET', '/api/day-closing/record?id=' + encodeURIComponent(after.status.closing.id));
  const rec = rr.record;
  expect(rec.count.countedCents).toBe(expected);
  expect(rec.count.leaveCents).toBe(sp.keepTotal);
  expect(W.total(rec.count.denominations)).toBe(expected);
  expect(rec.count.note).toContain('Kartenterminal (Kassenschnitt)');
  expect(rec.count.note).toContain('stimmt');

  // الطباعة: Z-Bon عبر السيرفر + ورقة الصندوق بالألماني
  await page.getByTestId('cw-print-z').click();
  await expect(page.getByTestId('cw-print-z')).toContainText(W.T.de.printed);
  await page.getByTestId('cw-print-drawer').click();
  await expect(page.getByTestId('cw-print-drawer')).toContainText(W.T.de.printed);
  const slip = await page.locator('[data-testid="cw-print-frame"]').last().getAttribute('srcdoc');
  for (const s of ['KASSENZETTEL', rec.number, 'Anfangsbestand heute', 'Verbleibt in der Kasse', W.eur(sp.keepTotal), 'Münzen', 'Scheine']) expect(slip).toContain(s);
  expect(slip).not.toMatch(/[؀-ۿ]/);

  // فتح الصفحة مرّة تانية: اليوم مسكّر → بس إعادة طباعة
  await page.reload();
  await expect(page.getByTestId('cw-step-done')).toContainText(W.T.de.closedT);
  await expect(page.getByTestId('cw-print-z')).toBeVisible();
  expect(errors).toEqual([]);
});
