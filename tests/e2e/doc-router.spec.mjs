// doc-router.spec.mjs — Beleg-Eingang im Browser (isolierter Test-Server, ohne KI-Schlüssel):
// (a) banking.html: Bank-CSV einwerfen → «wartet auf Freigabe» → Freigeben → Buchungen offen (UNMATCHED)
// (b) unklare Datei (PDF ohne KI) → «Art wählen» → erscheint in accounting-home «Was fehlt?» → Art wählen → Entwurf
import { test, expect } from 'playwright/test';

function apiCaller(request) {
  return async (method, p, body) => {
    const r = await request.fetch(p, { method, data: body });
    let json = null; try { json = await r.json(); } catch { /* kein JSON */ }
    return [r.status(), json];
  };
}
test.describe.configure({ mode: 'serial' });
const stamp = Date.now();

test('(a) banking.html: Bank-CSV → Freigabe → offene Buchungen', async ({ page, request }) => {
  const call = apiCaller(request), errors = [];
  page.on('pageerror', e => errors.push(String(e.message || e)));
  await page.goto('/banking.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#doc-router #dr-title')).not.toBeEmpty();
  const csv = 'Buchungstag;Betrag;Verwendungszweck\n03.11.2026;-12,34;E2E Lieferant ' + stamp + '\n04.11.2026;56,78;E2E Eingang ' + stamp + '\n';
  await page.setInputFiles('#dr-files', { name: 'umsatz-' + stamp + '.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  const item = page.locator('#doc-router .dr-item', { hasText: 'umsatz-' + stamp + '.csv' });
  await expect(item.locator('[data-ok]')).toBeVisible({ timeout: 15000 });
  page.once('dialog', d => d.accept());
  await item.locator('[data-ok]').click();
  await expect(item.locator('.dr-badge.ok')).toBeVisible({ timeout: 10000 });
  const [, tx] = await call('GET', '/api/accounting/bank-transactions');
  const mine = (tx.transactions || []).filter(x => String(x.description).includes(String(stamp)));
  expect(mine.map(x => [x.amountCents, x.status]).sort()).toEqual([[-1234, 'UNMATCHED'], [5678, 'UNMATCHED']]);
  expect(errors).toEqual([]);
});

test('(b) unklarer Beleg → «Was fehlt?» → Art wählen → Entwurf', async ({ page, request }) => {
  const call = apiCaller(request), errors = [];
  page.on('pageerror', e => errors.push(String(e.message || e)));
  const name = 'scan-' + stamp + '.pdf';
  const [st] = await call('POST', '/api/doc-router/upload', { files: [{ filename: name, data: Buffer.from('%PDF-1.4 e2e ' + stamp).toString('base64') }] });
  expect(st).toBe(202);
  await page.goto('/accounting-home.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#st-todo a[href="#doc-router"]')).toBeVisible({ timeout: 15000 });
  const item = page.locator('#doc-router .dr-item', { hasText: name });
  await expect(item.locator('.dr-badge.bad')).toBeVisible({ timeout: 15000 });
  await item.locator('[data-re]').click();
  await item.locator('[data-rt]').selectOption('EXPENSE');
  await item.locator('[data-rc]').selectOption('INSURANCE');
  await item.locator('[data-ra]').click();
  await expect.poll(async () => { const [, j] = await call('GET', '/api/doc-router/inbox'); const x = (j.items || []).find(i => i.filename === name); return x && x.status + ':' + (x.classification && x.classification.category); }, { timeout: 15000 }).toMatch(/^(ROUTED|FAILED):INSURANCE$/);
  expect(errors).toEqual([]);
});
