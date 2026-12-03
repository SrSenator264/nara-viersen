'use strict';
// Claude-Rechnungsleser: kurz überlastet (529/429) → Wiederholung; dauerhaft kaputt → echter Fehlercode statt «GEMINI_UNAVAILABLE».
const test = require('node:test'), assert = require('node:assert/strict');
const P = require('../invoice-extraction-provider.js');

const ok = { status: 200, ok: true, headers: { get: () => null }, json: async () => ({ content: [{ type: 'tool_use', name: 'save_invoice', input: { supplierName: 'Loco Chicken', invoiceNumber: 'R1', grossAmount: 10, lines: [{ originalDescription: 'Bun', quantity: 1 }] } }] }) };
const bad = s => ({ status: s, ok: false, headers: { get: () => null }, json: async () => ({ error: { message: 'Overloaded' } }) });

function withEnv(fn) {
  return async () => {
    const save = { ...process.env }, f = global.fetch, d = P._retry.delays;
    process.env.ANTHROPIC_API_KEY = 'k'; delete process.env.GEMINI_API_KEY; delete process.env.NARA_INVOICE_PROVIDER; P._retry.delays = [1, 1];
    try { await fn(); } finally { process.env = save; global.fetch = f; P._retry.delays = d; }
  };
}

test('529 zweimal, dann Erfolg → Rechnung gelesen', withEnv(async () => {
  const seq = [bad(529), bad(429), ok]; let calls = 0; global.fetch = async () => { calls++; return seq.shift(); };
  const r = await P.extract({ files: ['AA=='], mimeTypes: ['application/pdf'] });
  assert.equal(calls, 3); assert.equal(r.invoiceNumber, 'R1');
}));

test('dauerhaft 429, keine Gemini → Fehlercode CLAUDE_HTTP_429', withEnv(async () => {
  let calls = 0; global.fetch = async () => { calls++; return bad(429); };
  await assert.rejects(P.extract({ files: ['AA=='], mimeTypes: ['application/pdf'] }), e => e.code.startsWith('CLAUDE_HTTP_429'));
  assert.equal(calls, 3);
}));

test('400 (kein vorübergehender Fehler) → keine Wiederholung', withEnv(async () => {
  let calls = 0; global.fetch = async () => { calls++; return bad(400); };
  await assert.rejects(P.extract({ files: ['AA=='], mimeTypes: ['application/pdf'] }), e => e.code.startsWith('CLAUDE_HTTP_400'));
  assert.equal(calls, 1);
}));

test('Folgeseite: Claude liest Nummer ohne Positionen, Gemini fällt aus → Teil-Ergebnis statt Fehler', withEnv(async () => {
  process.env.GEMINI_API_KEY = 'g'; process.env.NARA_INVOICE_PROVIDER = 'claude';
  const page2 = { status: 200, ok: true, headers: { get: () => null }, json: async () => ({ content: [{ type: 'tool_use', name: 'save_invoice', input: { supplierName: 'Meledi', invoiceNumber: '500314614', grossAmount: null, pageNumber: null, lines: [] } }] }) };
  global.fetch = async url => String(url).includes('/v1/messages') ? page2 : bad(503);
  const r = await P.extract({ files: ['AA=='], mimeTypes: ['application/pdf'] });
  assert.equal(r.invoiceNumber, '500314614'); assert.deepEqual(r.lines, []);
}));

test('Claude kaputt, Gemini auch → Claude-Fehler wird gemeldet, nicht GEMINI_UNAVAILABLE', withEnv(async () => {
  process.env.GEMINI_API_KEY = 'g'; process.env.NARA_INVOICE_PROVIDER = 'claude';
  global.fetch = async url => String(url).includes('anthropic') || String(url).includes('/v1/messages') ? bad(529) : bad(503);
  await assert.rejects(P.extract({ files: ['AA=='], mimeTypes: ['application/pdf'] }), e => e.code.startsWith('CLAUDE_HTTP_529') && e.code.includes('| GEMINI_UNAVAILABLE') && e.code.includes('(Overloaded)'));
}));

test('Standard: Gemini-Schlüssel da → kein Claude-Aufruf für Rechnungen (auch wenn ANTHROPIC_API_KEY gesetzt ist)', withEnv(async () => {
  process.env.GEMINI_API_KEY = 'g'; let claude = 0;
  global.fetch = async url => { if (String(url).includes('/v1/messages')) { claude++; return ok; } return { status: 200, ok: true, headers: { get: () => null }, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ supplierName: 'Meledi', invoiceNumber: 'G1', grossAmount: 10, lines: [{ originalDescription: 'Bun', quantity: 1, unitPrice: 10, lineTotal: 10 }] }) }] } }] }) }; };
  const r = await P.extract({ files: ['AA=='], mimeTypes: ['application/pdf'] });
  assert.equal(r.invoiceNumber, 'G1'); assert.equal(claude, 0);
}));