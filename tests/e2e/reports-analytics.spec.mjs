// reports-analytics.spec.mjs — Tab «📊 Umsatz-Analyse» auf reports.html: Tabs, Zeitraum, Kennzahlen, Artikel, Stunden, Heatmap, Kanäle.
// Schreibt ein paar echte (nicht-Test-)Bestellungen in die Daten des Test-Servers und räumt sie danach wieder weg.
import { test, expect } from 'playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const FILE = path.join(os.tmpdir(), 'flamo-e2e-run', 'data', 'nara-admin.json');
const PFX = 'e2e-an-';
const at = (day, hBerlin) => new Date(Date.parse(day + 'T00:00:00Z') + (hBerlin - 1) * 3600000).toISOString(); // November = MEZ
const edit = fn => { const d = JSON.parse(fs.readFileSync(FILE, 'utf8')); fn(d); fs.writeFileSync(FILE, JSON.stringify(d)); };
const strip = d => { for (const c of ['orders', 'payments']) d[c] = (d[c] || []).filter(x => !String(x.id).startsWith(PFX) && !String(x.orderId || '').startsWith(PFX)); };

test.beforeAll(() => edit(d => {
  strip(d); d.orders = d.orders || []; d.payments = d.payments || [];
  const sale = (n, when, cart, extra = {}) => {
    const id = PFX + n, amount = cart.reduce((s, i) => s + i.unitCents * i.quantity, 0);
    d.orders.push({ id, status: 'COMPLETED', createdAt: when, type: 'pickup', cart, ...extra });
    d.payments.push({ id: PFX + 'pay-' + n, orderId: id, status: 'COMPLETED', amountCents: amount, createdAt: when, method: 'CASH' });
  };
  const B = q => ({ id: 'b', name: 'E2E Burger', unitCents: 1000, quantity: q }), C = q => ({ id: 'c', name: 'E2E Cola', unitCents: 300, quantity: q });
  sale(1, at('2026-11-27', 19), [B(2), C(1)]);
  sale(2, at('2026-11-27', 19), [B(1)], { source: 'WEB', type: 'delivery' });
  sale(3, at('2026-11-24', 13), [C(2)]);
  sale(4, at('2026-11-18', 19), [B(1)]); // Vorwoche
  d.orders.push({ id: PFX + 'lf', platform: 'LIEFERANDO', status: 'COMPLETED', placedAt: at('2026-11-28', 20), totalCents: 2500, type: 'delivery', cart: [B(2)] });
}));
test.afterAll(() => edit(strip));

test('Umsatz-Analyse: Tab, Zeitraum, Zahlen (de)', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop');
  const errors = [];
  page.on('pageerror', e => errors.push(String(e.message || e)));
  await page.goto('/reports.html');
  await expect(page.locator('.reports-page:not(.an-page)')).toBeVisible();
  await page.getByRole('tab', { name: /Umsatz-Analyse/ }).click();
  await expect(page.locator('#analytics')).toBeVisible();
  await expect(page.locator('.reports-page:not(.an-page)')).toBeHidden();
  await expect(page).toHaveURL(/#analytics$/);

  await page.fill('#anFrom', '2026-11-23');
  await page.fill('#anTo', '2026-11-29');
  await page.click('#anShow');
  const kpis = page.locator('.an-kpis article');
  await expect(kpis.nth(0)).toContainText('64,00'); // 23 + 10 + 6 + 25 (Lieferando)
  await expect(kpis.nth(1)).toContainText('4');
  await expect(kpis.nth(0)).toContainText('+540'); // Vorwoche 10,00 €
  await expect(page.locator('#anPeriod')).toContainText('23.11.2026');
  await expect(page.locator('.an-two').first()).toContainText('E2E Burger');
  await expect(page.locator('.an-two').first()).toContainText('ohne Rezept');
  await expect(page.locator('.an-insights')).toContainText('19 Uhr');
  await expect(page.locator('.an-insights')).toContainText('Freitag');
  await expect(page.locator('.an-heat td.s5')).toHaveCount(1);
  await expect(page.locator('#anBody')).toContainText('Lieferando');
  await expect(page.locator('#anBody')).toContainText('Website');
  await expect(page.locator('#anBody')).toContainText('mindestens 2 verkaufte Artikel'); // Matrix braucht Rezepte

  // Vorgabe-Zeitraum + zurück zum GuV-Tab
  await page.locator('[data-preset="lastweek"]').click();
  await expect(page.locator('[data-preset="lastweek"]')).toHaveClass(/on/);
  await page.getByRole('tab', { name: /Gewinn/ }).click();
  await expect(page.locator('#analytics')).toBeHidden();
  expect(errors).toEqual([]);
});

for (const [lang, proj] of [['ar', 'desktop'], ['en', 'desktop']]) {
  test(`Umsatz-Analyse direkt über #analytics · ${lang}`, async ({ page }, info) => {
    test.skip(info.project.name !== proj);
    await page.addInitScript(l => { const o = Storage.prototype.getItem; Storage.prototype.getItem = function (k) { return /lang/i.test(String(k)) ? l : o.call(this, k); }; }, lang);
    const errors = []; page.on('pageerror', e => errors.push(String(e.message || e)));
    await page.goto('/reports.html#analytics');
    await expect(page.locator('#analytics')).toBeVisible();
    await expect(page.locator('.an-kpis')).toBeVisible();
    if (lang === 'ar') await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('tab', { name: lang === 'ar' ? /تحليل المبيعات/ : /Sales analysis/ })).toHaveAttribute('aria-selected', 'true');
    expect(errors).toEqual([]);
  });
}

for (const lang of ['de', 'ar', 'en']) {
  test(`Umsatz-Analyse Handy · ${lang}: kein seitliches Scrollen, keine Fehler`, async ({ page }, info) => {
    test.skip(info.project.name !== 'mobile');
    await page.addInitScript(l => { const o = Storage.prototype.getItem; Storage.prototype.getItem = function (k) { return /lang/i.test(String(k)) ? l : o.call(this, k); }; }, lang);
    const errors = []; page.on('pageerror', e => errors.push(String(e.message || e)));
    await page.goto('/reports.html#analytics');
    await page.fill('#anFrom', '2026-11-23'); await page.fill('#anTo', '2026-11-29'); await page.click('#anShow');
    await expect(page.locator('.an-heat')).toBeVisible();
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(over).toBeLessThanOrEqual(1);
    expect(errors).toEqual([]);
  });
}