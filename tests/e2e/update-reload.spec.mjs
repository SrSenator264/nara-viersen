// update-reload.spec.mjs — nach einem Update laden sich offene Seiten selbst neu, aber nie mitten in der Arbeit.
import { test, expect } from 'playwright/test';

const OLD = 'aaaaaaaaaaaa', NEW = 'bbbbbbbbbbbb';

// Testserver hat kein .git → Version wird hier in Seite und /api/health eingesetzt.
async function open(page, name, { stuck = false } = {}) {
  const s = { loads: 0, server: OLD };
  await page.clock.install();
  await page.route('**/api/health', r => r.fulfill({ json: { ok: true, uptimeSec: 1, version: s.server } }));
  await page.route(u => u.pathname === '/' + name, async r => {
    const res = await r.fetch(); s.loads++;
    const v = stuck ? OLD : s.server;
    await r.fulfill({ response: res, body: (await res.text()).replace('<script src="/flamo-ui.js', '<script data-v="' + v + '" src="/flamo-ui.js') });
  });
  await page.goto('/' + name, { waitUntil: 'load' });
  await page.waitForTimeout(300);
  return s;
}
const pass = async (page, minutes) => { for (let i = 0; i < minutes; i++) { await page.clock.fastForward(61000); await page.waitForTimeout(120); } };

test('Küche: unbenutzt → lädt nach dem Update von selbst neu, danach Ruhe', async ({ page }) => {
  const s = await open(page, 'kitchen.html'), n = s.loads;
  await pass(page, 3); expect(s.loads, 'ohne Update kein Neuladen').toBe(n);
  s.server = NEW; await pass(page, 4);
  expect(s.loads).toBe(n + 1);
  await expect(page.locator('.fu-new')).toHaveCount(0);
});

test('Getippter Text: kein Neuladen, nur der Knopf; Knopf lädt neu', async ({ page }) => {
  const s = await open(page, 'live-orders.html');
  await page.locator('input:visible').first().pressSequentially('Wolf');
  const n = s.loads; s.server = NEW; await pass(page, 5);
  expect(s.loads).toBe(n);
  await expect(page.locator('.fu-new')).toBeVisible();
  await page.locator('.fu-new').click();
  await expect.poll(() => s.loads).toBe(n + 1);
});

test('Kasse: offene Bestellung bleibt unangetastet, leere Kasse lädt neu', async ({ page }) => {
  await page.addInitScript(() => { for (const id of ['bread', 'loco', 'meat']) localStorage.setItem('flamo-rem-snooze-' + id, String(Date.now() + 86400000)); });
  const s = await open(page, 'kasse.html');
  const cart = () => page.evaluate(() => JSON.parse(localStorage.getItem('nara-kasse-orders') || '[]').reduce((n, o) => n + (o.cart || []).length, 0));
  await page.getByRole('button', { name: /Abholung/ }).click();
  await page.locator('button.product').first().click();
  await page.getByRole('button', { name: /Hinzufügen/ }).click();
  await expect.poll(cart).toBe(1);
  const n = s.loads; s.server = NEW; await pass(page, 4);
  expect(s.loads, 'offene Bestellung → kein Neuladen').toBe(n);
  expect(await cart()).toBe(1);
  await expect(page.locator('.fu-new')).toBeVisible();
  await page.evaluate(() => { const k = window.NARA_LEGACY_KASSE_STATE; k.getOrders().forEach(o => { o.cart = []; }); k.save(); });
  await pass(page, 2);
  expect(s.loads).toBe(n + 1);
});

test('KI-Chat wird nie von selbst geladen, und es gibt keine Neulade-Schleife', async ({ page }) => {
  const s = await open(page, 'manager.html'), n = s.loads;
  s.server = NEW; await pass(page, 20);
  expect(s.loads).toBe(n);
  await expect(page.locator('.fu-new')).toBeVisible();
});

test('Seite bleibt alt, obwohl neu geladen → höchstens ein Versuch', async ({ page }) => {
  const s = await open(page, 'kitchen.html', { stuck: true }), n = s.loads;
  s.server = NEW; await pass(page, 8);
  expect(s.loads).toBe(n + 1);
  await expect(page.locator('.fu-new')).toBeVisible();
});
