'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const Q = require('../qonto-sync.js'), B = require('../bank-pay.js');
const raw = (id, side, cents, ref, status = 'completed') => ({ transaction_id: id, side, amount_cents: cents, label: 'Max Muster', reference: ref, settled_at: '2026-10-11T13:05:00Z', status });

test('mapTx: credit positive, debit negative, reference kept', () => {
  assert.equal(Q.mapTx(raw('a', 'credit', 1598, 'W871D1')).amountCents, 1598);
  assert.equal(Q.mapTx(raw('b', 'debit', 500, 'x')).amountCents, -500);
  assert.equal(Q.mapTx(raw('a', 'credit', 1598, 'W871D1')).reference, 'W871D1');
});
test('fetchRecent: only completed credits; merge dedupes', async () => {
  process.env.QONTO_LOGIN = 'l'; process.env.QONTO_SECRET = 's';
  const f = async url => ({ ok: true, json: async () => url.includes('/organization') ? { organization: { bank_accounts: [{ id: 'acc1', main: true }] } }
    : { transactions: [raw('t1', 'credit', 1598, 'W871D1'), raw('t2', 'debit', 100, 'out'), raw('t3', 'credit', 900, 'pending', 'pending')] } });
  const rows = await Q.fetchRecent(f);
  assert.equal(rows.length, 1);
  const data = {};
  assert.equal(Q.merge(data, rows), 1); assert.equal(Q.merge(data, rows), 0); assert.equal(data.bankTransactions.length, 1);
});
// gefälschtes Qonto mit Seiten: pages = [[tx…], [tx…]]; merkt sich die URLs
const fakeQonto = (pages, seen = []) => async url => {
  seen.push(url);
  if (url.includes('/organization')) return { ok: true, json: async () => ({ organization: { bank_accounts: [{ id: 'acc1', main: true }] } }) };
  const p = Number((url.match(/current_page=(\d+)/) || [])[1] || 1);
  return { ok: true, json: async () => ({ transactions: pages[p - 1] || [], meta: { current_page: p, next_page: p < pages.length ? p + 1 : null } }) };
};

test('fetchAll: Ein- und Ausgänge, alle Seiten, pending raus, since in der URL', async () => {
  process.env.QONTO_LOGIN = 'l'; process.env.QONTO_SECRET = 's';
  const urls = [];
  const rows = await Q.fetchAll({ since: '2026-10-01', fetchImpl: fakeQonto([[raw('t1', 'credit', 1598, 'a'), raw('t2', 'debit', 45000, 'Miete')], [raw('t3', 'debit', 2999, 'Telekom'), raw('t4', 'debit', 100, 'p', 'pending')]], urls) });
  assert.deepEqual(rows.map(r => r.amountCents), [1598, -45000, -2999]);
  const tx = urls.filter(u => u.includes('/transactions'));
  assert.equal(tx.length, 2);
  assert.ok(tx[0].includes('settled_at_from=2026-10-01') && tx[0].includes('status[]=completed') && tx[1].includes('current_page=2'));
});

test('fetchAll: Fehler von Qonto (401) wird weitergereicht', async () => {
  process.env.QONTO_LOGIN = 'l'; process.env.QONTO_SECRET = 's';
  await assert.rejects(Q.fetchAll({ fetchImpl: async () => ({ ok: false, status: 401 }) }), e => e.status === 401);
});

test('mapTx: amount statt amount_cents', () => {
  assert.equal(Q.mapTx({ id: 'x', side: 'debit', amount: 12.34, settled_at: '2026-10-01' }).amountCents, -1234);
});

test('sinceDate: letzte Qonto-Buchung minus 5 Tage, sonst QONTO_SYNC_FROM oder 1. Januar', () => {
  delete process.env.QONTO_SYNC_FROM;
  assert.equal(Q.sinceDate({}, new Date('2026-11-28T10:00:00Z')), '2026-01-01');
  process.env.QONTO_SYNC_FROM = '2025-07-01';
  assert.equal(Q.sinceDate({}, new Date('2026-11-28T10:00:00Z')), '2025-07-01');
  delete process.env.QONTO_SYNC_FROM;
  const synced = [{ type: 'BANK_SYNC_QONTO', createdAt: '2026-11-20T08:00:00.000Z' }];
  assert.equal(Q.sinceDate({ auditEvents: synced, bankTransactions: [{ source: 'QONTO', date: '2026-11-03' }, { source: 'CSV', date: '2026-11-27' }] }), '2026-10-29');
  // Eingänge vom 20-s-Check nach dem letzten Voll-Lauf ziehen den Start nicht nach vorn
  assert.equal(Q.sinceDate({ auditEvents: synced, bankTransactions: [{ source: 'QONTO', date: '2026-11-28' }] }), '2026-11-15');
});

test('sinceDate: nur Eingänge vom Schnell-Check, noch nie Voll-Lauf → ab 1. Januar (Ausgänge des Jahres nicht verlieren)', () => {
  delete process.env.QONTO_SYNC_FROM;
  assert.equal(Q.sinceDate({ bankTransactions: [{ source: 'QONTO', date: '2026-11-27', amountCents: 5000 }] }, new Date('2026-11-28T10:00:00Z')), '2026-01-01');
});

test('merge: schon aus CSV importierte Buchung wird als mögliches Duplikat markiert, nicht abgeglichen', () => {
  const data = { bankTransactions: [{ id: 'csv1', date: '2026-10-11', amountCents: 1598, description: 'Max Muster', status: 'MATCHED' }] };
  assert.equal(Q.merge(data, [Q.mapTx(raw('t1', 'credit', 1598, 'W871D1'))]), 1);
  const q = data.bankTransactions[1];
  assert.equal(q.status, 'UNMATCHED'); assert.equal(q.reviewReason, 'POSSIBLE_DUPLICATE'); assert.equal(q.possibleDuplicateOf, 'csv1');
});

test('syncAll: neue Zeilen bekommen Vorschläge, Status bleibt UNMATCHED, Audit, Ausgang zahlt keine Bestellung', async () => {
  process.env.QONTO_LOGIN = 'l'; process.env.QONTO_SECRET = 's';
  const now = new Date('2026-10-11T13:00:00Z');
  const o = B.markAwaitingTransfer({ id: 'o1', displayCode: 'W871D1', totalCents: 1598, status: 'OPEN', webToken: 'tok' }, now);
  const meledi = { ...raw('t2', 'debit', 23400, 'RE-77'), label: 'Kartentransaktion bei Meledi Kaarst' };
  let data = { pendingTransfers: [o], orders: [], invoices: [{ id: 'inv1', supplierName: 'Meledi', invoiceNumber: 'RE-77', totalAmountCents: 23400, invoiceDate: '2026-10-09', status: 'APPROVED' }] };
  const deps = { readData: () => data, updateData: fn => fn(data), fetchImpl: fakeQonto([[meledi, { ...raw('t3', 'debit', 1598, 'W871D1') }]]), now: () => now, by: 'Chef' };
  const r = await Q.syncAll(deps);
  assert.deepEqual([r.added, r.incoming, r.outgoing], [2, 0, 2]);
  const [a, b] = data.bankTransactions;
  assert.equal(a.status, 'UNMATCHED'); assert.equal(a.suggestedCategory, 'GOODS');
  assert.deepEqual(a.suggestedMatch && [a.suggestedMatch.entityType, a.suggestedMatch.entityId], ['INVOICE', 'inv1']);
  assert.equal(data.auditEvents.at(-1).type, 'BANK_SYNC_QONTO'); assert.equal(data.auditEvents.at(-1).details.by, 'Chef');
  // Ausgang mit gleichem Betrag + Code darf die Überweisungs-Bestellung nicht bezahlen
  const rr = B.reconcile(data, new Date(now.getTime() + 60000));
  assert.deepEqual(rr.paidIds, []); assert.equal(b.status, 'UNMATCHED'); assert.equal(data.pendingTransfers.length, 1);
  // zweiter Lauf: nichts doppelt
  assert.equal((await Q.syncAll(deps)).added, 0); assert.equal(data.bankTransactions.length, 2);
});

test('syncAll: gleichzeitige Läufe teilen sich einen Abruf', async () => {
  process.env.QONTO_LOGIN = 'l'; process.env.QONTO_SECRET = 's';
  let calls = 0; const data = {};
  const f = fakeQonto([[raw('t1', 'credit', 500, 'x')]]);
  const deps = { readData: () => data, updateData: fn => fn(data), fetchImpl: async u => { if (u.includes('/transactions')) calls++; return f(u); } };
  const [x, y] = await Promise.all([Q.syncAll(deps), Q.syncAll(deps)]);
  assert.equal(calls, 1); assert.equal(x, y); assert.equal(data.bankTransactions.length, 1);
});

test('end to end: Qonto credit pays a pending transfer order', () => {
  const now = new Date('2026-10-11T13:00:00Z');
  const o = B.markAwaitingTransfer({ id: 'o1', displayCode: 'W871D1', totalCents: 1598, status: 'OPEN', webToken: 'tok' }, now);
  const data = { pendingTransfers: [o], orders: [] };
  Q.merge(data, [Q.mapTx(raw('t1', 'credit', 1598, 'W871D1'))], now);
  const r = B.reconcile(data, new Date(now.getTime() + 120000));
  assert.deepEqual(r.paidIds, ['o1']); assert.equal(data.orders[0].status, 'OPEN'); assert.equal(data.pendingTransfers.length, 0);
});
