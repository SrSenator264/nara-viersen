'use strict';
// Auto-Buchung für Sammler-Belege (Wunsch Inhaber 2026-12-03): nur nach 3 Prüfungen (Leser ok, zweite Lesung gleich, Freigabe-Regeln),
// danach Markierung «KI-geprüft, persönliche Prüfung offen». Alles andere bleibt wie immer im Eingang.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const DR = require('../doc-router.js');

const ex = (o = {}) => ({ supplierName: 'LANCH GmbH', invoiceNumber: 'LA-26-11-1', invoiceDate: '2026-11-16', deliveryDate: null, netAmount: 200, vatAmount: 14, grossAmount: 214, currency: 'EUR',
  lines: [{ originalDescription: 'LANCH Wings', quantity: 2, unitPrice: 100, lineTotal: 200, vatRate: 7 }], ...o });
const pdf = name => ({ filename: name, data: Buffer.from('%PDF-1.4 ' + name).toString('base64') });

function env(reads) {
  const docs = fs.mkdtempSync(path.join(os.tmpdir(), 'nara-ab-'));
  let n = 0; const data = { suppliers: [{ id: 'sup-l', name: 'LANCH GmbH' }], invoices: [], documents: [], documentInbox: [], auditEvents: [] };
  const calls = { inv: 0, routed: [] }, queue = [...reads];
  const deps = {
    readData: () => data, updateData: fn => fn(data), newId: p => p + '-' + (++n), docsDir: docs, now: () => '2026-12-03T10:00:00.000Z',
    classifyAI: async () => ({ docType: 'PURCHASE_INVOICE', confidence: 0.9 }),
    extractInvoice: async () => { calls.inv++; const x = queue.length > 1 ? queue.shift() : queue[0]; if (x instanceof Error) throw x; return x; },
    onRouted: async rec => { calls.routed.push({ id: rec.id, autoBook: rec.autoBook ? { ...rec.autoBook } : null, text: DR.ownerRoutedText(rec) }); },
  };
  return { data, deps, calls };
}
async function collect(E, meta = {}, name = 'LANCH_Rechnung_26-11-1.pdf') {
  const r = DR.accept([pdf(name)], { source: 'COLLECTOR', role: 'SERVICE', uploadedBy: { name: 'Sammler LANCH', role: 'SERVICE' }, platform: 'LANCH', docType: 'invoice_general', autoBook: true, forceType: 'PURCHASE_INVOICE', ...meta }, E.deps);
  assert.equal(r.status, 202);
  await DR.kick(E.deps);
  return E.data.documentInbox.find(x => x.id === r.body.items[0].id);
}
const invOf = (E, rec) => E.data.invoices.find(i => i.id === (rec.target && rec.target.id));

test('alle 3 Prüfungen ok → gebucht (APPROVED) mit Markierung «KI-geprüft, persönliche Prüfung offen»', async () => {
  const E = env([ex(), ex()]);
  const rec = await collect(E);
  assert.equal(E.calls.inv, 2, 'zweite, unabhängige Lesung');
  assert.equal(rec.status, 'APPROVED'); assert.equal(rec.autoBook.ok, true);
  const inv = invOf(E, rec);
  assert.equal(inv.status, 'APPROVED'); assert.equal(inv.approvedBy, 'KI · Sammler LANCH');
  assert.deepEqual([inv.aiReview.status, inv.aiReview.personalReview], ['AI_CHECKED', false]);
  assert.deepEqual(inv.aiReview.checks, DR.AUTO_CHECKS);
  assert.ok(E.data.auditEvents.some(a => a.type === 'INVOICE_AUTO_BOOKED' && a.entityId === inv.id));
  assert.equal(rec.classification.by, 'COLLECTOR');
  assert.equal(E.calls.routed.length, 1); assert.equal(E.calls.routed[0].autoBook.ok, true, 'Telegram erst nach der Buchung');
  assert.match(E.calls.routed[0].text, /فحص شخصي/);
  assert.equal(DR.view(rec).autoBook.ok, true); assert.equal(DR.view(rec).collector.platform, 'LANCH');
});

for (const [name, second, reason] of [
  ['zweite Lesung: anderer Betrag', ex({ grossAmount: 241, netAmount: 225.23, vatAmount: 15.77 }), 'SECOND_READ_MISMATCH:totalAmount'],
  ['zweite Lesung: andere Nummer + Datum', ex({ invoiceNumber: 'LA-26-11-7', invoiceDate: '2026-11-17' }), 'SECOND_READ_MISMATCH:invoiceNumber,invoiceDate'],
  ['zweite Lesung fällt aus (KI überlastet)', Object.assign(new Error('x'), { code: 'GEMINI_UNAVAILABLE' }), 'SECOND_READ_FAILED'],
]) {
  test(name + ' → NICHT gebucht, bleibt als Entwurf im Eingang', async () => {
    const E = env([ex(), second]);
    const rec = await collect(E);
    assert.equal(rec.status, 'ROUTED'); assert.deepEqual([rec.autoBook.ok, rec.autoBook.reason], [false, reason]);
    assert.equal(invOf(E, rec).status, 'DRAFT'); assert.equal(invOf(E, rec).aiReview, undefined);
    assert.match(E.calls.routed[0].text, /ما انحجزت أوتوماتيك/);
  });
}

test('Regeln wie beim Klick: Netto+MwSt ≠ Brutto → nicht gebucht', async () => {
  const bad = ex({ netAmount: 150, vatAmount: 10, lines: [{ originalDescription: 'LANCH Wings', quantity: 2, unitPrice: 100, lineTotal: 200, vatRate: null }] });
  const E = env([bad, bad]);
  const rec = await collect(E);
  assert.deepEqual([rec.status, rec.autoBook.reason], ['ROUTED', 'RULES:NET_VAT_MISMATCH']);
  assert.equal(invOf(E, rec).status, 'DRAFT');
});

test('MwSt vom Programm aus den Positionen korrigiert → nie automatisch gebucht (Inhaber schaut selbst)', async () => {
  const bad = ex({ netAmount: 150, vatAmount: 10 }); // Positionen: 200 netto × 7 % = 14 → 214 passt, gelesen war falsch
  const E = env([bad, bad]);
  const rec = await collect(E);
  assert.deepEqual([rec.status, rec.autoBook.reason], ['ROUTED', 'AMOUNTS_CORRECTED']);
  assert.deepEqual([invOf(E, rec).status, invOf(E, rec).vatAmount], ['DRAFT', 14]);
});

test('Rechnungsleser meldet «bitte prüfen» (Kandidat) → nicht gebucht, keine zweite Lesung', async () => {
  const E = env([Object.assign(new Error('review'), { code: 'INVOICE_REVIEW_REQUIRED', candidate: ex() }), ex()]);
  const rec = await collect(E);
  assert.deepEqual([rec.status, rec.autoBook.reason], ['ROUTED', 'READ_WARNING']);
  assert.equal(E.calls.inv, 1);
});

test('Gutschrift / Betrag ≤ 0 → nicht automatisch', async () => {
  const neg = ex({ grossAmount: -50, netAmount: -46.73, vatAmount: -3.27 });
  const E = env([neg, neg]);
  const rec = await collect(E);
  assert.equal(rec.autoBook.ok, false); assert.equal(rec.status, 'ROUTED');
});

test('gleiche Rechnung schon gebucht → DUPLICATE, nicht automatisch', async () => {
  const E = env([ex(), ex()]);
  await collect(E);
  const again = await collect(E, {}, 'LANCH_Rechnung_26-11-1_kopie.pdf'); // andere Datei, gleiche Rechnungsnummer
  assert.equal(again.status, 'DUPLICATE'); assert.equal(again.autoBook.ok, false);
  assert.equal(E.data.invoices.filter(i => i.status === 'APPROVED').length, 1);
});

test('ohne autoBook (Sammler) oder Upload vom Inhaber → wie bisher: Entwurf, eine Lesung', async () => {
  const E = env([ex(), ex()]);
  const a = await collect(E, { autoBook: false });
  assert.equal(a.status, 'ROUTED'); assert.equal(a.autoBook, undefined); assert.equal(E.calls.inv, 1);
  const r = DR.accept([pdf('owner.pdf')], { source: 'UPLOAD', role: 'OWNER', autoBook: true }, E.deps); await DR.kick(E.deps);
  const o = E.data.documentInbox.find(x => x.id === r.body.items[0].id);
  assert.equal(o.collector, undefined); assert.equal(o.autoBook, undefined); assert.equal(E.calls.inv, 2);
});

test('«Selbst geprüft»: Markierung weg, im Eingang gespiegelt, Audit; nur bei auto-gebuchten', async () => {
  const E = env([ex(), ex()]);
  const rec = await collect(E), inv = invOf(E, rec);
  const r = DR.markReviewed(inv.id, 'Omar', E.deps);
  assert.equal(r.status, 200);
  assert.deepEqual([inv.aiReview.personalReview, inv.aiReview.reviewedBy], [true, 'Omar']);
  assert.equal(rec.autoBook.reviewedBy, 'Omar');
  assert.ok(E.data.auditEvents.some(a => a.type === 'INVOICE_PERSONALLY_REVIEWED'));
  assert.equal(DR.markReviewed(inv.id, 'Omar', E.deps).body.already, true);
  const E2 = env([ex()]); const plain = await collect(E2, { autoBook: false });
  assert.equal(DR.markReviewed(invOf(E2, plain).id, 'Omar', E2.deps).status, 409);
  assert.equal(DR.markReviewed('gibts-nicht', 'Omar', E2.deps).status, 404);
});
