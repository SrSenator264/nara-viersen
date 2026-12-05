// live-orders-paybar.spec.mjs — الطلبات الحيّة: شريط "كاش اليوم" و"مدفوع أونلاين" + فلتر كاش/أونلاين.
import { test, expect } from 'playwright/test';
import { makeOrder, importOrder } from './helpers/flow.mjs';

function apiCaller(request) {
  return async (method, path, data) => {
    const r = await request.fetch(path, { method, data });
    let json = null; try { json = await r.json(); } catch { /* مو JSON */ }
    return [r.status(), json];
  };
}
const cents = s => { const m = String(s).replace(/\s/g, '').match(/(-?[\d.]+,\d{2})/); return m ? Math.round(Number(m[1].replace(/\./g, '').replace(',', '.')) * 100) : 0; };
const amount = async (page, id) => cents(await page.getByTestId(id).locator('strong').innerText());

test('كاش ↔ أونلاين: المجموعين بيزيدوا صح، "لسا لازم تنقبض"، والفلتر بيفرز الطلبات', async ({ page, request }) => {
  const call = apiCaller(request);
  const errors = []; page.on('pageerror', e => errors.push(String(e)));
  await page.goto('/live-orders.html');
  await expect(page.getByTestId('pb-cash')).toBeVisible();
  const cash0 = await amount(page, 'pb-cash'), online0 = await amount(page, 'pb-online');

  const tag = Date.now().toString(36).toUpperCase();
  const onl = { ...makeOrder({ tag: 'ON' + tag }), isTest: false, totalCents: 799 };
  const csh = { ...makeOrder({ tag: 'CA' + tag }), isTest: false, payment: { method: 'CASH', collectedBy: 'DRIVER' }, cashDueCents: 1250, totalCents: 1250,
    cart: [{ name: 'E2E Bar-Burger', category: 'Beef Burger', quantity: 1, unitCents: 1250, totalCents: 1250, options: [] }] };
  await importOrder(call, onl);
  await importOrder(call, csh);

  await page.reload();
  await expect.poll(() => amount(page, 'pb-cash')).toBe(cash0 + 1250);
  await expect.poll(() => amount(page, 'pb-online')).toBe(online0 + 799);
  await expect(page.getByTestId('pb-due')).toBeVisible();

  // الفلتر: كاش بس ← طلب الكاش موجود وطلب الأونلاين لأ
  const cards = page.locator('#cards');
  await expect(cards).toContainText('CA' + tag);
  await expect(cards).toContainText('ON' + tag);
  await page.getByTestId('pf-CASH').click();
  await expect(cards).toContainText('CA' + tag);
  await expect(cards).not.toContainText('ON' + tag);
  await page.getByTestId('pf-ONLINE').click();
  await expect(cards).toContainText('ON' + tag);
  await expect(cards).not.toContainText('CA' + tag);
  await page.getByTestId('pf-ALL').click();
  await expect(cards).toContainText('CA' + tag);

  // لغة الموظف: عربي
  await page.evaluate(() => window.NARA_LANG.set('ar'));
  await page.reload();
  await expect(page.getByTestId('pb-cash')).toContainText('كاش اليوم');
  await expect(page.getByTestId('pb-online')).toContainText('مدفوع أونلاين');
  await page.evaluate(() => window.NARA_LANG.set('de'));
  expect(errors).toEqual([]);
});
