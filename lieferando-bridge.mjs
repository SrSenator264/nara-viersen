// lieferando-bridge.mjs — Lieferando-Rechnungen (Partner Hub) abholen wie LANCH: eigenes, dauerhaftes Playwright-Profil.
//   node lieferando-bridge.mjs            → einmal abholen (unsichtbar), neue PDFs an POST /api/doc-router/ingest, dann beenden
//   node lieferando-bridge.mjs --login    → sichtbares Fenster mit dem Partner Hub: der Inhaber loggt sich selbst ein; Fenster schließen = fertig
//   node lieferando-bridge.mjs --dry-run  → nur anzeigen, was gesendet würde
// Seite: partner-hub.lieferando.de/reporting/invoices. Die Tabelle erscheint erst 20–40 s nach dem Öffnen (Wartezeit bis 90 s).
// Je Zeile: Nummer, Datum, Von, Bis, Betrag; Download-Knopf = <pie-icon-button data-invoice-id="…">. Wir klicken wie ein Mensch und
// nehmen das PDF (Download oder PDF-Antwort) — kein Zugriff auf Tokens. Abgemeldet? Auto-Login mit lieferando-data/login.dat (DPAPI,
// angelegt mit NARA-Lieferando-Login.cmd; Passwort nur im Speicher, nie geloggt, nie an Flamo). 2FA / falsches Passwort → Telegram-Hinweis.
// Nichts wird automatisch gebucht: jede Rechnung landet als Plattform-Abrechnung LIEFERANDO im Belege-Eingang und wartet auf den Inhaber.
// Umgebung: NARA_BASE_URL, NARA_SERVICE_KEY, NARA_LIEFERANDO_PROFILE, NARA_LIEFERANDO_DATA, LIEFERANDO_FROM_DATE, LIEFERANDO_PORTAL_URL.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadState, saveState } from './platform-statements-collector.mjs';
import { serverClient, readLogin, fillLogin } from './lanch-bridge.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const sha256 = b => crypto.createHash('sha256').update(b).digest('hex');
const isDay = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));

export const LIEFERANDO_DEFAULTS = {
  id: 'LIEFERANDO', portalUrl: 'https://partner-hub.lieferando.de/reporting/invoices', loginHost: 'justeattakeaway.com',
  fromDate: '2026-11-01', maxPerRun: 12, waitMs: 90000,
};

export function bridgeConfig(env = process.env) {
  return {
    ...LIEFERANDO_DEFAULTS,
    ...(isDay(env.LIEFERANDO_FROM_DATE) ? { fromDate: env.LIEFERANDO_FROM_DATE } : {}),
    ...(env.LIEFERANDO_PORTAL_URL ? { portalUrl: env.LIEFERANDO_PORTAL_URL } : {}),
    ...(Number(env.LIEFERANDO_WAIT_MS) > 0 ? { waitMs: Number(env.LIEFERANDO_WAIT_MS) } : {}),
    server: String(env.NARA_BASE_URL || 'http://127.0.0.1:' + (env.PORT || 4185)).replace(/\/$/, ''),
    serviceKey: env.NARA_SERVICE_KEY || '',
    profile: env.NARA_LIEFERANDO_PROFILE || 'D:/NARA-Playwright/lieferando-hub-profile',
    dataDir: env.NARA_LIEFERANDO_DATA || 'D:/NARA-Playwright/lieferando-data',
    stateFile: env.NARA_LIEFERANDO_STATE || path.join(HERE, 'data', 'lieferando-collector-state.json'),
  };
}

// Tabellenzeilen → Aufträge: ab fromDate nach RECHNUNGSDATUM («Datum») — so bucht die Buchhaltung (Rechnung vom 01.11. für 25.–31.10. gehört in den November).
// Nur wenn das Datum fehlt, zählt der Zeitraum «Von». Älteste zuerst.
const money = v => { const s = String(v || '').replace(/[€\s]/g, ''); const n = Number(/,\d{1,2}$/.test(s) ? s.replace(/\./g, '').replace(',', '.') : s); return Number.isFinite(n) ? n : null; };
export function lieferandoJobs(rows, { fromDate = '' } = {}) {
  return (Array.isArray(rows) ? rows : []).filter(r => r && /^\d{4,}$/.test(String(r.id || '')))
    .map(r => ({ ...r, day: isDay(r.date) ? r.date : isDay(r.from) ? r.from : null, amount: money(r.amount) }))
    .filter(r => r.day && (!fromDate || r.day >= fromDate))
    .map(r => ({ key: 'LIEFERANDO|' + r.id, id: String(r.id), day: r.day, date: r.date, from: isDay(r.from) ? r.from : null, to: isDay(r.to) ? r.to : null, amount: r.amount, credit: /credit|gutschrift/i.test(String(r.note || '')) || (r.amount != null && r.amount < 0),
      filename: `Lieferando_${/credit|gutschrift/i.test(String(r.note || '')) || (r.amount != null && r.amount < 0) ? 'Gutschrift' : 'Rechnung'}_${r.id}_${isDay(r.from) && isDay(r.to) ? r.from + '_' + r.to : r.date}.pdf` }))
    .sort((a, b) => a.day.localeCompare(b.day) || a.id.localeCompare(b.id));
}

const onLogin = (page, cfg) => { try { const u = new URL(page.url()); return u.hostname.endsWith(cfg.loginHost) || /\/auth\/realms\//.test(u.pathname); } catch { return false; } };
const ROW_BTN = 'pie-icon-button[data-invoice-id]';
async function readRows(page) {
  return page.$$eval('tr', trs => trs.map(tr => {
    const btn = tr.querySelector('pie-icon-button[data-invoice-id]'); if (!btn) return null;
    const td = [...tr.querySelectorAll('td')].map(x => (x.textContent || '').trim());
    // Spalten: [Knopf, #, Datum, Von, Bis, Betrag, Bezahlt, Bezahlt am, Hinweis]
    return { id: btn.getAttribute('data-invoice-id'), date: td[2], from: td[3], to: td[4], amount: td[5], note: td.slice(8).join(' ') };
  }).filter(Boolean));
}
// Fenster über der Tabelle (z. B. Lieferandos «Unternehmensbestätigung fällig», 12/2026): nur mit ✕ schließen.
// Nie ein Häkchen setzen oder «Bestätigen» drücken — das entscheidet der Inhaber selbst im Partner Hub.
export const POPUP_CLOSE = 'pie-modal [data-test-id="modal-close-button"]';
async function rowButtonFree(page, id) {
  return page.evaluate(sel => {
    const b = document.querySelector(sel); if (!b) return false;
    b.scrollIntoView({ block: 'center' });
    const r = b.getBoundingClientRect(), t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return !!t && (t === b || b.contains(t));
  }, `${ROW_BTN}[data-invoice-id="${id}"]`).catch(() => false);
}
export async function closePopups(page, { log = () => {} } = {}) {
  const btns = page.locator(POPUP_CLOSE);
  let closed = 0;
  for (let i = 0, n = await btns.count().catch(() => 0); i < n; i++) {
    const b = btns.nth(i);
    if (await b.isVisible().catch(() => false) && await b.click({ timeout: 5000 }).then(() => true, () => false)) closed++;
  }
  if (closed) { log(`[LIEFERANDO] ${closed} Fenster über der Tabelle mit ✕ geschlossen`); await page.waitForTimeout(800); }
  return closed;
}

// PDF holen: Knopf klicken, dann gilt was zuerst kommt — Download-Ereignis oder eine Antwort mit PDF-Inhalt
async function downloadPdf(page, id, { timeout = 45000 } = {}) {
  const btn = page.locator(`${ROW_BTN}[data-invoice-id="${id}"]`).first();
  const viaDownload = page.waitForEvent('download', { timeout }).then(async d => { const s = await d.createReadStream(); const parts = []; for await (const c of s) parts.push(c); return Buffer.concat(parts); });
  const viaResponse = page.waitForResponse(r => /application\/(pdf|octet-stream)/i.test(String(r.headers()['content-type'] || '')), { timeout }).then(async r => Buffer.from(await r.body()));
  const first = Promise.any([viaDownload, viaResponse]);
  // auch «first» abfangen: scheitert der Klick, darf das spätere Ablaufen der Wartezeit den Prozess nicht abstürzen lassen
  viaDownload.catch(() => {}); viaResponse.catch(() => {}); first.catch(() => {});
  await btn.scrollIntoViewIfNeeded().catch(() => {});
  await btn.click({ timeout: 15000 });
  return first;
}

// Eine Abholung. relogin(page) → true, wenn ein Anmeldeversuch gemacht wurde (Erfolg zeigt die Seite danach).
export async function collectLieferando(page, cfg, { postDoc, alert, state, maxPerRun = 12, dryRun = false, log = () => {}, relogin = null }) {
  const id = 'LIEFERANDO';
  try {
    const open = async () => { await page.goto(cfg.portalUrl, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {}); await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {}); };
    await open();
    if (onLogin(page, cfg) && relogin && await relogin(page)) await open();
    if (onLogin(page, cfg)) { await alert(id, 'SESSION_EXPIRED'); return { id, status: 'SESSION_EXPIRED', sent: 0 }; }
    // Tabelle kommt spät (20–40 s): warten, bis Knöpfe da sind und die Zahl der Zeilen sich nicht mehr ändert
    try { await page.waitForSelector(ROW_BTN, { timeout: cfg.waitMs || 90000 }); }
    catch { if (onLogin(page, cfg)) { await alert(id, 'SESSION_EXPIRED'); return { id, status: 'SESSION_EXPIRED', sent: 0 }; } throw new Error('Keine Rechnungstabelle nach ' + Math.round((cfg.waitMs || 90000) / 1000) + ' s'); }
    let rows = [], last = -1;
    for (let k = 0; k < 10 && rows.length !== last; k++) { last = rows.length; await page.waitForTimeout(k ? 1500 : 500); rows = await readRows(page); }
    const jobs = lieferandoJobs(rows, { fromDate: cfg.fromDate });
    let sent = 0, skipped = 0, lastHash = null;
    for (const j of jobs) {
      if (sent >= maxPerRun) break;
      if (state.links[j.key]) { skipped++; continue; }
      // Fenster kommen nacheinander (erst «Unternehmensbestätigung», dann Werbung …): bis zu 5 Runden schließen
      for (let k = 0; k < 5 && !await rowButtonFree(page, j.id); k++) if (!await closePopups(page, { log })) break;
      if (!await rowButtonFree(page, j.id)) {
        await alert(id, 'ERROR');
        return { id, status: 'ERROR', sent, skipped, found: jobs.length, error: 'Ein Fenster verdeckt die Rechnungstabelle und lässt sich nicht mit ✕ schließen — bitte im Partner Hub selbst nachsehen' };
      }
      let buf = null;
      try {
        buf = await downloadPdf(page, j.id);
        // ein spätes Download-Ereignis des vorigen Klicks darf nicht als diese Rechnung zählen → einmal neu klicken
        if (buf && lastHash && sha256(buf) === lastHash) { await page.waitForTimeout(2000); buf = await downloadPdf(page, j.id); }
      } catch (e) { log(`[${id}] ${j.filename}: kein PDF (${String(e && e.message).split('\n')[0].slice(0, 80)})`); continue; }
      if (!buf || buf.subarray(0, 5).toString() !== '%PDF-') { log(`[${id}] ${j.filename}: Antwort ist kein PDF`); continue; }
      const hash = sha256(buf);
      if (hash === lastHash) { log(`[${id}] ${j.filename}: gleiche Datei wie die vorige — übersprungen`); continue; }
      lastHash = hash;
      await page.waitForTimeout(1500); // nachlaufende Ereignisse dieses Klicks abklingen lassen
      if (state.hashes[hash]) { state.links[j.key] = hash; skipped++; continue; }
      if (dryRun) { log(`[${id}] würde senden: ${j.filename} (${buf.length} B, ${j.amount != null ? j.amount.toFixed(2) + ' €' : '?'})`); sent++; continue; }
      // Plattform-Abrechnung LIEFERANDO, nie automatisch gebucht — der Inhaber gibt im Eingang frei
      const r = await postDoc({ platform: id, docType: j.credit ? 'credit_invoice' : 'invoice', autoBook: false, type: 'PLATFORM_STATEMENT', files: [{ filename: j.filename, data: buf.toString('base64') }] });
      if (r && r.status === 202) { state.links[j.key] = hash; state.hashes[hash] = new Date().toISOString(); sent++; }
      else log(`[${id}] Upload abgelehnt: ${j.filename} → ${r && r.status}`);
    }
    return { id, status: 'OK', sent, skipped, found: jobs.length, rows: rows.length };
  } catch (e) {
    await alert(id, 'ERROR');
    return { id, status: 'ERROR', sent: 0, error: String(e && e.message).slice(0, 200) };
  }
}

export async function runBridge({ context, cfg, fetchImpl = fetch, log = console.log, dryRun = false, decrypt } = {}) {
  const srv = serverClient(cfg, { fetchImpl, log });
  const alert = (pf, type) => (dryRun ? (log(`[${pf}] Hinweis: ${type}`), null) : srv.alert(pf, type));
  let tried = false;
  const relogin = async page => {
    if (tried) return false; tried = true;
    const cred = readLogin(cfg.dataDir, { decrypt, log });
    if (!cred) { log('Lieferando abgemeldet — kein Auto-Login eingerichtet (NARA-Lieferando-Login.cmd).'); return false; }
    log('Lieferando abgemeldet — Auto-Login …');
    try { return await fillLogin(page, cred, { url: cfg.portalUrl, log }); }
    catch (e) { log('Auto-Login Fehler: ' + String(e.message).split('\n')[0]); return false; }
  };
  const state = loadState(cfg.stateFile);
  const page = context.pages()[0] || await context.newPage();
  const r = await collectLieferando(page, cfg, { postDoc: srv.postDoc, alert, state, maxPerRun: cfg.maxPerRun, dryRun, log, relogin });
  if (!dryRun) saveState(cfg.stateFile, state);
  log(`[LIEFERANDO] ${r.status} · gesendet ${r.sent}${r.skipped ? ' · schon bekannt ' + r.skipped : ''}${r.found != null ? ' · ab ' + cfg.fromDate + ': ' + r.found : ''}${r.error ? ' · ' + r.error : ''}`);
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
    context = await chromium.launchPersistentContext(cfg.profile, { headless: !loginMode && process.env.NARA_LIEFERANDO_HEADED !== '1', viewport: null, acceptDownloads: true, ...(channel ? { channel } : {}) });
  } catch (e) {
    say('Profil belegt oder Browser fehlt: ' + String(e.message).split('\n')[0] + ' — läuft Lieferando schon? Später nochmal.');
    process.exit(3);
  }
  try {
    if (loginMode) {
      const page = context.pages()[0] || await context.newPage();
      await page.goto(cfg.portalUrl, { waitUntil: 'domcontentloaded' }).catch(() => {});
      say('Bitte im Fenster beim Lieferando Partner Hub anmelden, warten bis die Rechnungen sichtbar sind (bis 40 s), dann das Fenster schließen.');
      await new Promise(res => context.on('close', res));
      process.exit(0);
    }
    say(`Lieferando-Abholung · Server ${cfg.server}${cfg.serviceKey ? '' : ' (ohne Service-Schlüssel)'} · Profil ${cfg.profile} · ab ${cfg.fromDate}${dryRun ? ' · Probelauf' : ''}`);
    const r = await runBridge({ context, cfg, dryRun, log: say });
    process.exitCode = r.status === 'OK' ? 0 : 1;
  } finally { await context.close().catch(() => {}); }
}
