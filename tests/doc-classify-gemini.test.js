'use strict';
// Belegart-Erkennung über Gemini (kein Claude, sobald ein Gemini-Schlüssel da ist); Schlüssel-Reihenfolge gratis → bezahlt.
const test = require('node:test'), assert = require('node:assert/strict');
const DR = require('../doc-router.js'), IP = require('../invoice-extraction-provider.js');

const ENV = ['GEMINI_API_KEY', 'GEMINI_API_KEY_2', 'GEMINI_API_KEY_4', 'ANTHROPIC_API_KEY', 'NARA_INVOICE_PROVIDER', 'GEMINI_FAST_MODEL'];
function iso(fn) {
  return async () => {
    const save = {}; for (const k of ENV) { save[k] = process.env[k]; delete process.env[k]; }
    const f = global.fetch; IP._keyCooldown.clear();
    try { await fn(); } finally { for (const k of ENV) { if (save[k] === undefined) delete process.env[k]; else process.env[k] = save[k]; } global.fetch = f; }
  };
}
const gem = obj => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] }) });
const fail = s => ({ ok: false, status: s, json: async () => ({ error: { message: 'x' } }) });

test('Gemini erkennt die Belegart; Ergebnis läuft durch normalizeAi/decide wie bisher', iso(async () => {
  process.env.GEMINI_API_KEY = 'k1'; process.env.ANTHROPIC_API_KEY = 'a'; let claude = 0, body = null;
  global.fetch = async (url, o) => { if (String(url).includes('anthropic') || String(url).includes('/v1/messages')) { claude++; return fail(400); } body = JSON.parse(o.body); return gem({ docType: 'PURCHASE_INVOICE', confidence: 0.93, supplierName: 'Meledi', platform: null, expenseCategory: null, reason: null }); };
  const raw = await DR.classifyAuto('QUJD', 'application/pdf', 'Rechnung_1.pdf');
  const c = DR.decide(null, DR.normalizeAi(raw));
  assert.equal(c.type, 'PURCHASE_INVOICE'); assert.equal(c.supplierName, 'Meledi'); assert.equal(claude, 0);
  assert.equal(body.generationConfig.responseMimeType, 'application/json');
  assert.deepEqual(body.contents[0].parts[1], { inline_data: { mime_type: 'application/pdf', data: 'QUJD' } });
}));

test('Gratis-Schlüssel am Limit → bezahlter _4 erkennt', iso(async () => {
  process.env.GEMINI_API_KEY = 'free'; process.env.GEMINI_API_KEY_4 = 'paid'; const keys = [];
  global.fetch = async (url, o) => { const k = o.headers['x-goog-api-key']; keys.push(k); return k === 'free' ? fail(429) : gem({ docType: 'BANK_STATEMENT', confidence: 0.9 }); };
  assert.equal((await DR.classifyAuto('QUJD', 'application/pdf', 'a.pdf')).docType, 'BANK_STATEMENT');
  assert.deepEqual(keys, ['free', 'paid']);
}));

test('Gemini-Fehler → Code CLASSIFY_GEMINI_…; ohne Gemini-Schlüssel → Claude wie früher', iso(async () => {
  process.env.GEMINI_API_KEY = 'k1'; global.fetch = async () => fail(400);
  await assert.rejects(DR.classifyAuto('QUJD', 'application/pdf', 'a.pdf'), e => e.code === 'CLASSIFY_GEMINI_400');
  delete process.env.GEMINI_API_KEY; process.env.ANTHROPIC_API_KEY = 'a'; let claude = 0;
  global.fetch = async () => { claude++; return { ok: true, status: 200, json: async () => ({ content: [{ type: 'tool_use', name: 'classify_document', input: { docType: 'EXPENSE', confidence: 0.8 } }] }) }; };
  assert.equal((await DR.classifyAuto('QUJD', 'application/pdf', 'a.pdf')).docType, 'EXPENSE'); assert.equal(claude, 1);
}));
