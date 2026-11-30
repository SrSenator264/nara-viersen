'use strict';
// qonto-sync.js — liest Buchungen von Qonto (Business API, nur Lesen) und legt sie als bankTransactions ab.
// Zugang: QONTO_LOGIN + QONTO_SECRET in .env. Der Abgleich mit Bestellungen passiert in bank-pay.js (reconcile, nur Eingänge).
// fetchRecent = schneller Eingangs-Check (Überweisung/Tür-Zahlung), syncAll = alle Buchungen (Ein- und Ausgänge) mit Vorschlägen.
// Vorschläge (Kategorie / Abgleich) werden nur notiert — Status bleibt UNMATCHED, bestätigt wird erst vom Inhaber.
const configured = () => !!(process.env.QONTO_LOGIN && process.env.QONTO_SECRET);
const BASE = () => process.env.QONTO_BASE || 'https://thirdparty.qonto.com';

function mapTx(t) {
  const cents = t.amount_cents != null ? Number(t.amount_cents) : Math.round(Number(t.amount || 0) * 100);
  const credit = String(t.side).toLowerCase() === 'credit';
  return {
    externalId: 'qonto:' + (t.transaction_id || t.id),
    date: String(t.settled_at || t.emitted_at || '').slice(0, 10),
    amountCents: credit ? Math.abs(cents) : -Math.abs(cents),
    description: String(t.label || ''),
    reference: [t.reference, t.note].filter(Boolean).join(' '),
    senderName: String(t.label || ''),
    status: String(t.status || ''), source: 'QONTO',
  };
}
const usable = r => r.date && Number.isFinite(r.amountCents) && r.amountCents !== 0 && (!r.status || r.status === 'completed');

async function api(path, fetchImpl) {
  const r = await fetchImpl(BASE() + path, { headers: { Authorization: process.env.QONTO_LOGIN + ':' + process.env.QONTO_SECRET } });
  if (!r.ok) throw Object.assign(new Error('Qonto ' + r.status), { status: r.status });
  return r.json();
}
async function mainAccount(fetchImpl) {
  const org = await api('/v2/organization', fetchImpl);
  const accs = (org.organization && org.organization.bank_accounts) || [];
  return accs.find(a => a.main) || accs[0] || null;
}

// letzte eingegangene Buchungen holen (nur abgeschlossene Gutschriften) — für den schnellen Zahlungs-Check
async function fetchRecent(fetchImpl = fetch) {
  const acc = await mainAccount(fetchImpl);
  if (!acc) return [];
  const j = await api('/v2/transactions?bank_account_id=' + encodeURIComponent(acc.id) + '&per_page=50&sort_by=settled_at:desc', fetchImpl);
  return (j.transactions || []).map(mapTx).filter(r => r.amountCents > 0 && usable(r));
}

// alle abgeschlossenen Buchungen ab `since` (YYYY-MM-DD), Ein- und Ausgänge, seitenweise
async function fetchAll({ since, fetchImpl = fetch, maxPages = 50, perPage = 100 } = {}) {
  const acc = await mainAccount(fetchImpl);
  if (!acc) return [];
  const out = [];
  for (let page = 1; page <= maxPages; page++) {
    const q = 'bank_account_id=' + encodeURIComponent(acc.id) + '&status[]=completed&sort_by=settled_at:asc&per_page=' + perPage + '&current_page=' + page
      + (since ? '&settled_at_from=' + encodeURIComponent(since + 'T00:00:00.000Z') : '');
    const j = await api('/v2/transactions?' + q, fetchImpl);
    out.push(...(j.transactions || []).map(mapTx).filter(usable));
    const next = j.meta && j.meta.next_page;
    if (!next || !(j.transactions || []).length) break;
  }
  return out;
}

// ab wann holen: letzte Qonto-Buchung minus 5 Tage Überlappung (Duplikate fängt externalId), sonst QONTO_SYNC_FROM oder 1. Januar
// Nur nach einem erfolgreichen Voll-Lauf (Audit BANK_SYNC_QONTO): der 20-s-Eingangs-Check legt auch QONTO-Zeilen an
// (nur Gutschriften) — die dürfen den Startpunkt nicht vorziehen, sonst fehlen beim ersten Voll-Lauf alle älteren Buchungen.
function sinceDate(data, now = new Date()) {
  const lastFull = (data.auditEvents || []).filter(e => e && e.type === 'BANK_SYNC_QONTO' && e.createdAt).map(e => String(e.createdAt).slice(0, 10)).sort().pop();
  const lastTx = (data.bankTransactions || []).filter(x => x.source === 'QONTO' && x.date).map(x => x.date).sort().pop();
  const last = lastFull && lastTx ? (lastTx < lastFull ? lastTx : lastFull) : null;
  if (last) { const d = new Date(last + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - 5); return d.toISOString().slice(0, 10); }
  const env = String(process.env.QONTO_SYNC_FROM || '');
  return /^\d{4}-\d{2}-\d{2}$/.test(env) ? env : now.getUTCFullYear() + '-01-01';
}

// neue Zeilen in data.bankTransactions einfügen (Duplikate über externalId vermeiden); gibt Anzahl neuer Zeilen zurück.
// Gleiche Buchung schon aus CSV/PDF da (Datum+Betrag+Text)? → wird markiert (POSSIBLE_DUPLICATE) statt automatisch abgeglichen.
function merge(data, rows, now = new Date()) {
  data.bankTransactions ??= [];
  const BM = require('./bank-match.js');
  const seen = new Set(data.bankTransactions.map(x => x.externalId).filter(Boolean));
  const byKey = new Map(data.bankTransactions.filter(x => x.source !== 'QONTO').map(x => [BM.txKey(x), x.id]));
  let n = 0;
  for (const r of rows) {
    if (!r.externalId || seen.has(r.externalId)) continue;
    seen.add(r.externalId);
    const row = { id: 'bank-q-' + now.getTime() + '-' + n, externalId: r.externalId, date: r.date, amountCents: r.amountCents,
      description: r.description, reference: r.reference, senderName: r.senderName, balanceCents: null, source: 'QONTO', status: 'UNMATCHED', createdAt: now.toISOString() };
    const dup = byKey.get(BM.txKey(row));
    if (dup) Object.assign(row, { possibleDuplicateOf: dup, reviewReason: 'POSSIBLE_DUPLICATE' });
    data.bankTransactions.push(row);
    n++;
  }
  return n;
}

// Vorschläge an neue Zeilen hängen (nur Hinweis, nichts wird bestätigt)
function annotate(data, ids) {
  if (!ids.size) return;
  const BC = require('./bank-category.js'), BM = require('./bank-match.js');
  const top = new Map(BM.suggest(data).map(s => [s.transactionId, s.candidates[0]]));
  for (const tx of data.bankTransactions) {
    if (!ids.has(tx.id)) continue;
    const c = BC.suggest(tx);
    tx.suggestedCategory = (c && c.category) || null;
    const m = top.get(tx.id);
    tx.suggestedMatch = m ? { entityType: m.entityType, entityId: m.entityId, label: m.label, confidence: m.confidence } : null;
  }
}

// kompletter Lauf: holen → einfügen → Vorschläge → Audit. Ein Lauf gleichzeitig (Knopf + Hintergrund).
let running = null;
function syncAll(deps) {
  if (running) return running;
  running = (async () => {
    const { readData, updateData, fetchImpl = fetch, now = () => new Date(), by = 'SYSTEM', newId = () => 'audit-' + Date.now() } = deps;
    const since = sinceDate(readData(), now());
    const rows = await fetchAll({ since, fetchImpl });
    return updateData(d => {
      const t = now(), before = new Set((d.bankTransactions || []).map(x => x.id));
      const added = merge(d, rows, t);
      const ids = new Set(d.bankTransactions.filter(x => !before.has(x.id)).map(x => x.id));
      annotate(d, ids);
      (d.auditEvents ??= []).push({ id: newId(), type: 'BANK_SYNC_QONTO', createdAt: t.toISOString(), details: { since, fetched: rows.length, added, by } });
      return { since, fetched: rows.length, added, incoming: d.bankTransactions.filter(x => ids.has(x.id) && x.amountCents > 0).length, outgoing: d.bankTransactions.filter(x => ids.has(x.id) && x.amountCents < 0).length };
    });
  })().finally(() => { running = null; });
  return running;
}

module.exports = { configured, mapTx, fetchRecent, fetchAll, sinceDate, merge, annotate, syncAll };
