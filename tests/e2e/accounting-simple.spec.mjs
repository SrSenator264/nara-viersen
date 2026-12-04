// accounting-simple.spec.mjs — "الحسابات ببساطة" بمتصفح حقيقي ضد السيرفر التجريبي.
// تقفيلة عبر الـAPI الموجودة (قبل يومين، فيها فرق صندوق وفرق بطاقات) → الصفحة لازم تبيّن الأرقام والتنبيهات وتعطي ملف ألماني.
import { test, expect } from 'playwright/test';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const A = createRequire(import.meta.url)('../../accounting-simple.js');

async function call(request, method, path, data) {
  const r = await request.fetch(path, { method, data });
  let json = null; try { json = await r.json(); } catch { /* مو JSON */ }
  return [r.status(), json];
}

test('3 أرقام، تنبيهات حمرا، لغة الموظف، وملف المحاسب بالألماني', async ({ page, request }) => {
  const errors = []; page.on('pageerror', e => errors.push(String(e)));
  const [, p0] = await call(request, 'GET', '/api/day-closing/preview');
  const day = A.addDays(p0.day, -2);
  const note = 'Kartenterminal (Kassenschnitt): 10,00 € / Kasse: 0,00 € / Differenz 10,00 € – Fehler am Kartenterminal';
  const [s, j] = await call(request, 'POST', '/api/day-closing/close', { day, countedCents: 500, leaveCents: 500, denominations: { 500: 1 }, note });
  expect(s, JSON.stringify(j)).toBe(200);

  await page.goto('/accounting-simple.html');
  for (const k of ['sold', 'spent', 'left']) await expect(page.getByTestId('as-' + k)).toContainText(A.T.de[k]);
  await page.getByTestId('as-period-week').click();
  const alerts = page.getByTestId('as-alerts');
  await expect(alerts.locator('[data-kind="cash"]')).toContainText('5,00 €');
  await expect(alerts.locator('[data-kind="card"]')).toContainText('10,00 €');
  await expect(page.getByTestId('as-days')).toContainText(j.record.number);

  // لغة الموظف: عربي → RTL، والأرقام بتضل
  await page.locator('#as-lang button', { hasText: 'ع' }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByTestId('as-sold')).toContainText('بعنا');
  await expect(alerts.locator('[data-kind="cash"]')).toContainText('فرق بالصندوق');

  // ملف المحاسب: ألماني دايماً
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('as-csv').click()]);
  const text = fs.readFileSync(await dl.path(), 'utf8');
  expect(text).toContain('Einnahmen netto (EÜR)');
  expect(text).toContain(j.record.number);
  expect(text).toContain(';5,00;');
  expect(text).not.toMatch(/[؀-ۿ]/);

  // اليوم: ما في تقفيلة لليوم بالفترة → رسالة واضحة
  await page.getByTestId('as-period-today').click();
  await expect(page.getByTestId('as-sold')).toBeVisible();
  await page.locator('#as-lang button', { hasText: 'DE' }).click();
  expect(errors).toEqual([]);
});
