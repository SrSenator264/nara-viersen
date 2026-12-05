// ratings.spec.mjs — Bewertungen ⭐: Zahl eintragen, Beschwerde → Antwort kopieren → beantwortet → schließen, Problem der Woche, QR-Karte.
import { test, expect } from 'playwright/test';

test('Bewertungen: kompletter Ablauf auf der Seite (de)', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const errors = [];
  page.on('pageerror', e => errors.push(String(e.message || e)));
  await page.goto('/ratings.html');
  const lf = page.locator('.pf[data-p="lieferando"]');
  await expect(lf).toBeVisible();
  await expect(lf).toHaveClass(/todo/); // diese Woche noch nicht eingetragen

  await lf.locator('.in-r').fill('4,3');
  await lf.locator('.in-c').fill('812');
  await lf.locator('[data-act="snap"]').click();
  await expect(lf.locator('.rate')).toContainText('4,3');
  await expect(lf).toContainText('Erste Woche');
  await expect(lf).toContainText('325');
  await expect(lf).not.toHaveClass(/todo/);

  // falscher Wert → Meldung, nichts kaputt
  const ub = page.locator('.pf[data-p="uber"]');
  await ub.locator('.in-r').fill('7');
  await ub.locator('.in-c').fill('10');
  await ub.locator('[data-act="snap"]').click();
  await expect(page.locator('#msg')).toContainText('zwischen 1 und 5');

  await page.selectOption('#c-platform', 'uber');
  await page.selectOption('#c-reason', 'cold');
  await page.fill('#c-text', 'Pommes kalt <b>x</b>');
  await page.click('#c-add');
  const c = page.locator('#cmpList .cmp').first();
  await expect(c).toContainText('Pommes kalt <b>x</b>'); // Text wird escaped angezeigt
  await expect(page.locator('#problem')).toContainText('Kalt angekommen');

  await c.locator('[data-act="copy"]').click();
  await expect(page.locator('#msg')).toContainText('kopiert');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^Hallo,.*Flamo-Team$/);

  await c.locator('[data-act="replied"]').click();
  await expect(page.locator('#cmpList .cmp').first()).toContainText('Beantwortet ✅');
  await page.locator('#cmpList .cmp').first().locator('[data-act="close"]').click();
  await expect(page.locator('#cmpList')).toContainText('Keine offenen Beschwerden');

  await page.click('#problem [data-act="fix"]');
  await expect(page.locator('#problem')).toContainText('Diese Woche erledigt');

  await page.fill('#q-url', 'https://g.page/r/test123/review');
  await page.click('#q-save');
  await expect(page.locator('#qrPreview svg')).toBeVisible();
  await expect(page.locator('#q-print')).toBeEnabled();
  expect(errors).toEqual([]);
});
