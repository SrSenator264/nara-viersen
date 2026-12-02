'use strict';
// GLM-4.6V-Flash (Z.ai, kostenlos) als Reserve-Leser: springt ein, wenn Gemini/Claude scheitern; Anfrageformat OpenAI-kompatibel.
const test = require('node:test'), assert = require('node:assert/strict');
const P = require('../invoice-extraction-provider.js');

const INV = { supplierName: 'Meledi', invoiceNumber: '500314614', invoiceDate: '2026-11-26', netAmount: 10, vatAmount: 0.7, grossAmount: 10.7, currency: 'EUR', lines: [{ originalDescription: 'Brioche Bun', quantity: 2, unitPrice: 5, lineTotal: 10, vatRate: 7 }] };
const glmOk = (content = '```json\n' + JSON.stringify(INV) + '\n```') => ({ status: 200, ok: true, headers: { get: () => null }, json: async () => ({ choices: [{ message: { content } }] }) });
const bad = s => ({ status: s, ok: false, headers: { get: () => null }, json: async () => ({ error: { message: 'busy' } }) });

function withEnv(env, fn) {
  return async () => {
    const save = { ...process.env }, f = global.fetch, d = P._retry.delays;
    for (const k of ['ANTHROPIC_API_KEY', 'GEMINI_API_KEY', 'NARA_INVOICE_PROVIDER', 'GLM_API_KEY', 'ZAI_API_KEY']) delete process.env[k];
    Object.assign(process.env, env); P._retry.delays = [1, 1];
    try { await fn(); } finally { process.env = save; global.fetch = f; P._retry.delays = d; }
  };
}

test('JSON aus Text: mit/ohne Markdown-Zaun, Müll → null', () => {
  assert.deepEqual(P.jsonFromText('Hier:\n```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(P.jsonFromText('{"b":2}'), { b: 2 }); assert.equal(P.jsonFromText('keine Ahnung'), null);
});

test('Gemini scheitert → GLM liest; PDF als «file» data-URL, Bearer-Schlüssel, thinking aus', withEnv({ GEMINI_API_KEY: 'g', NARA_INVOICE_PROVIDER: 'gemini', GLM_API_KEY: 'z' }, async () => {
  let glmBody = null, glmAuth = null;
  global.fetch = async (url, o) => { if (String(url).includes('api.z.ai')) { glmBody = JSON.parse(o.body); glmAuth = o.headers.Authorization; return glmOk(); } return bad(503); };
  const r = await P.extract({ files: ['QUJD'], mimeTypes: ['application/pdf'] });
  assert.equal(r.invoiceNumber, '500314614'); assert.equal(r.lines.length, 1);
  assert.equal(glmBody.model, 'glm-4.6v-flash'); assert.equal(glmAuth, 'Bearer z'); assert.deepEqual(glmBody.thinking, { type: 'disabled' });
  assert.deepEqual(glmBody.messages[0].content[0], { type: 'file', file: { file_data: 'data:application/pdf;base64,QUJD' } });
}));

test('Bild → image_url data-URL', withEnv({ GLM_API_KEY: 'z', NARA_INVOICE_PROVIDER: 'glm' }, async () => {
  let body = null; global.fetch = async (url, o) => { body = JSON.parse(o.body); return glmOk(JSON.stringify(INV)); };
  await P.extract({ files: ['QUJD'], mimeTypes: ['image/jpeg'] });
  assert.deepEqual(body.messages[0].content[0], { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,QUJD' } });
}));

test('GLM kurz überlastet (429) → Wiederholung', withEnv({ GLM_API_KEY: 'z', NARA_INVOICE_PROVIDER: 'glm' }, async () => {
  const seq = [bad(429), glmOk()]; let n = 0; global.fetch = async () => { n++; return seq.shift(); };
  const r = await P.extract({ files: ['QUJD'], mimeTypes: ['application/pdf'] });
  assert.equal(n, 2); assert.equal(r.supplierName, 'Meledi');
}));

test('beide scheitern → ursprünglicher Fehler (GEMINI_UNAVAILABLE) bleibt; ohne GLM-Schlüssel kein GLM-Aufruf', withEnv({ GEMINI_API_KEY: 'g', NARA_INVOICE_PROVIDER: 'gemini', GLM_API_KEY: 'z' }, async () => {
  global.fetch = async () => bad(503);
  await assert.rejects(P.extract({ files: ['QUJD'], mimeTypes: ['application/pdf'] }), e => e.code === 'GEMINI_UNAVAILABLE');
  delete process.env.GLM_API_KEY; let glm = 0; global.fetch = async url => { if (String(url).includes('api.z.ai')) glm++; return bad(503); };
  await assert.rejects(P.extract({ files: ['QUJD'], mimeTypes: ['application/pdf'] }));
  assert.equal(glm, 0);
}));
