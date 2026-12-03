// scripts/save-collector-session.mjs — Sitzung für den Abrechnungs-Sammler EINMAL von Hand speichern.
// Öffnet ein sichtbares, frisches Browserfenster. Du loggst dich selbst ein (Passwort/2FA tippst nur du), dann Enter im Terminal
// → Cookies + localStorage landen in der Sitzungsdatei. Das Skript füllt nie selbst ein Feld aus.
// Aufruf: node scripts/save-collector-session.mjs <PLATTFORM> <Start-URL> <Sitzungsdatei>
//   z. B. node scripts/save-collector-session.mjs LANCH https://partner.lanch.com/invoices D:/NARA-Playwright/sessions/lanch-invoices.json
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const [platform, startUrl, file] = process.argv.slice(2);
if (!platform || !/^https:\/\//.test(startUrl || '') || !file) {
  console.error('Aufruf: node scripts/save-collector-session.mjs <PLATTFORM> <https://Start-URL> <Sitzungsdatei.json>');
  process.exit(2);
}
const { chromium } = require('playwright');
const browser = await chromium.launch({ headless: false, ...(process.env.FLAMO_PW_CHANNEL ? { channel: process.env.FLAMO_PW_CHANNEL } : {}) });
try {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(startUrl, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  await rl.question(`[${platform}] Im Fenster selbst einloggen, bis die Rechnungsseite zu sehen ist. Dann hier Enter drücken … `);
  rl.close();
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  await ctx.storageState({ path: path.resolve(file) });
  console.log(`[${platform}] Sitzung gespeichert: ${path.resolve(file)} (nicht ins Git, nicht weitergeben).`);
} finally { await browser.close(); }
