// lanch-bridge.mjs — LANCH-Rechnungen abholen wie die Brücken: eigenes, dauerhaftes Playwright-Profil (einmal einloggen, bleibt angemeldet).
//   node lanch-bridge.mjs            → einmal abholen (unsichtbar), neue PDFs an POST /api/doc-router/ingest, dann beenden
//   node lanch-bridge.mjs --login    → sichtbares Fenster mit partner.lanch.com: der Inhaber loggt sich selbst ein; Fenster schließen = fertig
//   node lanch-bridge.mjs --dry-run  → nur anzeigen, was gesendet würde
// Abgemeldet? Mit Zugangsdaten aus lanch-data/login.dat (Windows DPAPI, angelegt mit NARA-LANCH-Login.cmd) meldet sie sich selbst an.
// Das Passwort wird nur im Speicher entschlüsselt, nie geloggt, nie an Flamo geschickt. 2FA / falsches Passwort → Telegram-Hinweis.
// Umgebung: NARA_BASE_URL (Laptop: https://kasse.flamo.co.de), NARA_SERVICE_KEY, NARA_LANCH_PROFILE, NARA_LANCH_DATA, LANCH_FROM_PERIOD.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { collectLanch, loadState, saveState } from './platform-statements-collector.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

export const LANCH_DEFAULTS = {
  id: 'LANCH', mode: 'LANCH_API', apiBase: 'https://api.lanch.com', portalUrl: 'https://partner.lanch.com/invoices',
  fromPeriod: '26-11-1', files: ['invoice_general', 'credit_note', 'ingredient_delivery_attempts'], autoBookFiles: ['invoice_general'], autoBook: true, maxPerRun: 12,
};

export function bridgeConfig(env = process.env) {
  return {
    ...LANCH_DEFAULTS,
    ...(env.LANCH_FROM_PERIOD ? { fromPeriod: env.LANCH_FROM_PERIOD } : {}),
    ...(env.LANCH_API_BASE ? { apiBase: env.LANCH_API_BASE } : {}),
    ...(env.LANCH_PORTAL_URL ? { portalUrl: env.LANCH_PORTAL_URL } : {}),
    server: String(env.NARA_BASE_URL || 'http://127.0.0.1:' + (env.PORT || 4185)).replace(/\/$/, ''),
    serviceKey: env.NARA_SERVICE_KEY || '',
    profile: env.NARA_LANCH_PROFILE || 'D:/NARA-Playwright/lanch-profile',
    dataDir: env.NARA_LANCH_DATA || 'D:/NARA-Playwright/lanch-data',
    stateFile: env.NARA_LANCH_STATE || path.join(HERE, 'data', 'lanch-collector-state.json'),
  };
}

export function serverClient(cfg, { fetchImpl = fetch, log = console.log } = {}) {
  const headers = { 'content-type': 'application/json', ...(cfg.serviceKey ? { 'x-nara-service-key': cfg.serviceKey } : {}) };
  const call = async (p, body) => {
    try { const r = await fetchImpl(cfg.server + p, { method: 'POST', headers, body: JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null) }; }
    catch (e) { log('Server nicht erreichbar: ' + cfg.server + ' (' + e.message + ')'); return null; }
  };
  return { call, postDoc: b => call('/api/doc-router/ingest', b), alert: (platform, type) => call('/api/accounting/platform-statements/collector-alert', { platform, type }) };
}

// Zugangsdaten (DPAPI). decrypt ist austauschbar für Tests.
export function readLogin(dataDir, { decrypt = dpapiDecrypt, log = () => {} } = {}) {
  const f = path.join(dataDir, 'login.dat');
  if (!fs.existsSync(f)) return null;
  try {
    const j = JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''));
    const pass = j.pass ? decrypt(j.pass) : '';
    return j.user && pass ? { user: j.user, pass } : null;
  } catch (e) { log('login.dat nicht lesbar: ' + String(e.message).split('\n')[0]); return null; }
}
function dpapiDecrypt(enc) {
  const ps = "$s=ConvertTo-SecureString $env:NARA_ENC; [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s))";
  return execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], { env: { ...process.env, NARA_ENC: enc }, encoding: 'utf8', windowsHide: true, timeout: 15000 }).replace(/\r?\n$/, '');
}

// Login-Formular ausfüllen (E-Mail und Passwort auf einer Seite oder in zwei Schritten). Erfolg prüft der Aufrufer über die API.
export async function fillLogin(page, cred, { url, log = () => {} }) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
  await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
  const pw = () => page.locator('input[type=password]:visible').first();
  const userBox = page.locator('input[type=email]:visible, input[name*=mail i]:visible, input[name*=user i]:visible, input[autocomplete=username]:visible, input[type=text]:visible').first();
  if (!(await pw().count()) && await userBox.count()) {          // zweistufig: erst E-Mail, dann Passwort
    await userBox.fill(cred.user); await userBox.press('Enter');
    await pw().waitFor({ timeout: 15000 }).catch(() => {});
  }
  if (!(await pw().count())) { log('LANCH: kein Passwortfeld gefunden (schon angemeldet oder 2FA?)'); return false; }
  if (await userBox.count() && !(await userBox.inputValue().catch(() => ''))) await userBox.fill(cred.user);
  await pw().fill(cred.pass);
  await pw().press('Enter');
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(2000);
  return true;
}

export async function runBridge({ context, cfg, fetchImpl = fetch, log = console.log, dryRun = false, decrypt } = {}) {
  const srv = serverClient(cfg, { fetchImpl, log });
  const alert = (pf, type) => (dryRun ? (log(`[${pf}] Hinweis: ${type}`), null) : srv.alert(pf, type));
  let tried = false;
  const relogin = async () => {
    if (tried) return false; tried = true;
    const cred = readLogin(cfg.dataDir, { decrypt, log });
    if (!cred) { log('LANCH abgemeldet — kein Auto-Login eingerichtet (NARA-LANCH-Login.cmd).'); return false; }
    log('LANCH abgemeldet — Auto-Login …');
    const page = context.pages()[0] || await context.newPage();
    try { return await fillLogin(page, cred, { url: cfg.portalUrl, log }); }
    catch (e) { log('Auto-Login Fehler: ' + String(e.message).split('\n')[0]); return false; }
  };
  const state = loadState(cfg.stateFile);
  const r = await collectLanch(null, cfg, { postDoc: srv.postDoc, alert, state, maxPerRun: cfg.maxPerRun, dryRun, log, context, relogin });
  if (!dryRun) saveState(cfg.stateFile, state);
  log(`[LANCH] ${r.status} · gesendet ${r.sent}${r.skipped ? ' · schon bekannt ' + r.skipped : ''}${r.found != null ? ' · gefunden ' + r.found : ''}${r.error ? ' · ' + r.error : ''}`);
  return r;
}

const stamp = () => new Date().toISOString().replace('T', ' ').slice(0, 19);
const say = (...a) => console.log(stamp(), ...a);

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const args = process.argv.slice(2), loginMode = args.includes('--login'), dryRun = args.includes('--dry-run');
  const cfg = bridgeConfig();
  fs.mkdirSync(cfg.profile, { recursive: true });
  const { chromium } = require('playwright');
  const channel = process.env.FLAMO_PW_CHANNEL || process.env.NARA_PW_CHANNEL;
  let context;
  try {
    context = await chromium.launchPersistentContext(cfg.profile, { headless: !loginMode && process.env.NARA_LANCH_HEADED !== '1', viewport: null, ...(channel ? { channel } : {}) });
  } catch (e) {
    say('Profil belegt oder Browser fehlt: ' + String(e.message).split('\n')[0] + ' — läuft LANCH schon? Später nochmal.');
    process.exit(3);
  }
  try {
    if (loginMode) {
      const page = context.pages()[0] || await context.newPage();
      await page.goto(cfg.portalUrl, { waitUntil: 'domcontentloaded' }).catch(() => {});
      say('Bitte im Fenster bei LANCH anmelden (Rechnungen sichtbar?) und dann das Fenster schließen.');
      await new Promise(res => context.on('close', res));
      process.exit(0);
    }
    say(`LANCH-Abholung · Server ${cfg.server}${cfg.serviceKey ? '' : ' (ohne Service-Schlüssel)'} · Profil ${cfg.profile}${dryRun ? ' · Probelauf' : ''}`);
    const r = await runBridge({ context, cfg, dryRun, log: say });
    process.exitCode = r.status === 'OK' ? 0 : 1;
  } finally { await context.close().catch(() => {}); }
}
