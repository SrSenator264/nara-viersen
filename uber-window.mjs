// uber-window.mjs — نافذة جسر أوبر: بتضل مصغّرة وما بتطلع فوق شاشة الكاشير.
// - newPage() بيرجّع النافذة المصغّرة لقدّام. لهيك تاب التاريخ بينفتح مرة وحدة عند التشغيل (قبل التصغير) ومنعيد استعماله.
// - إذا التصغير فشل الجسر بيكمّل شغلو عادي (الطلبات أهم من النافذة).

async function withWindow(ctx, page, fn) {
  const cdp = await ctx.newCDPSession(page);
  try { return await fn(cdp, await cdp.send('Browser.getWindowForTarget')); }
  finally { await cdp.detach().catch(() => {}); }
}

export const windowState = (ctx, page) => withWindow(ctx, page, async (_cdp, w) => w.bounds.windowState);

async function setWindowState(ctx, page, state) {
  try {
    await withWindow(ctx, page, (cdp, w) => cdp.send('Browser.setWindowBounds', { windowId: w.windowId, bounds: { windowState: state } }));
    return true;
  } catch { return false; }
}

export const minimizeWindow = (ctx, page) => setWindowState(ctx, page, 'minimized');

export async function showWindow(ctx, page) {
  const ok = await setWindowState(ctx, page, 'normal');
  await page.bringToFront().catch(() => {});
  return ok;
}

// عند التشغيل: صفحة الطلبات + تاب التاريخ، وبعدها تصغير
export async function openBridgeWindow(ctx) {
  const page = ctx.pages()[0] || await ctx.newPage();
  const historyTab = await ctx.newPage().catch(() => null);
  await page.bringToFront().catch(() => {});
  const minimized = await minimizeWindow(ctx, page);
  return { page, historyTab, minimized };
}

// بيفتح "Order history" بالتاب الجاهز وبعدها بيفضّيه. بيرجّع التاب للمرة الجاية.
export async function visitHistory(ctx, page, historyTab, url, waitMs = 12000) {
  let tab = historyTab;
  if (!tab || tab.isClosed()) {
    // حدا سكّر التاب بالإيد: منفتح واحد جديد ومنرجّع النافذة متل ما كانت
    const wasMinimized = await windowState(ctx, page).catch(() => '') === 'minimized';
    tab = await ctx.newPage();
    await page.bringToFront().catch(() => {});
    if (wasMinimized) await minimizeWindow(ctx, page);
  }
  try {
    await tab.goto(url, { waitUntil: 'domcontentloaded' });
    await tab.waitForTimeout(waitMs);
  } finally { await tab.goto('about:blank').catch(() => {}); }
  return tab;
}
