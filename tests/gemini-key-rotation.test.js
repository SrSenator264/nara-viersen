'use strict';
// Gemini key rotation for invoice reading: only fakes, no real request to Google.
const test = require('node:test');
const assert = require('node:assert/strict');
const IP = require('../invoice-extraction-provider.js');

const OK_INVOICE = { supplierName: 'Fake GmbH', customerNumber: null, invoiceNumber: 'R-1', invoiceDate: '2026-11-02', deliveryDate: null, netAmount: 10, vatAmount: 1.9, grossAmount: 11.9, currency: 'EUR', lines: [{ supplierArticleCode: 'A1', originalDescription: 'Cola', suggestedInventoryName: 'Cola', quantity: 1, packageUnit: 'Stk', packageContent: 1, packageContentUnit: 'piece', unitPrice: 10, lineTotal: 10, vatRate: 19 }] };
const okBody = () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(OK_INVOICE) }] } }] });

// fake fetch: decide by (model, key) what to answer; record every call (key itself stays in the test)
function fakeFetch(rule) {
  const calls = [];
  const fn = async (url, init) => {
    const model = decodeURIComponent(String(url).split('/models/')[1].split(':')[0]);
    const key = init.headers['x-goog-api-key'];
    calls.push({ model, key });
    const status = rule(model, key, calls.length);
    return { ok: status === 200, status, json: async () => (status === 200 ? okBody() : { error: { message: 'fake ' + status } }) };
  };
  fn.calls = calls;
  return fn;
}

const saved = {};
const KEYS = ['GEMINI_API_KEY', 'GEMINI_API_KEY_2', 'GEMINI_API_KEY_3', 'GEMINI_API_KEY_4', 'GLM_API_KEY', 'NARA_INVOICE_PROVIDER', 'ANTHROPIC_API_KEY', 'GEMINI_FAST_MODEL', 'GEMINI_ESCALATION_MODEL'];
let realFetch, logs;
test.beforeEach(() => {
  for (const k of KEYS) { saved[k] = process.env[k]; delete process.env[k]; }
  process.env.GEMINI_FAST_MODEL = 'fast'; process.env.GEMINI_ESCALATION_MODEL = 'esc';
  IP._keyCooldown.clear();
  realFetch = global.fetch;
  logs = [];
  test.mock.method(console, 'log', (...a) => logs.push(a.join(' ')));
  test.mock.method(console, 'info', () => {});
});
test.afterEach(() => {
  global.fetch = realFetch;
  for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
  test.mock.restoreAll();
});
const input = { files: ['ZmFrZQ=='], mimeTypes: ['application/pdf'] };

test('geminiKeys: main key + _2/_3, trimmed, duplicates dropped; no main key = none', () => {
  assert.deepEqual(IP.geminiKeys({ GEMINI_API_KEY: ' k1 ', GEMINI_API_KEY_2: 'k2', GEMINI_API_KEY_3: 'k1' }), ['k1', 'k2']);
  assert.deepEqual(IP.geminiKeys({ GEMINI_API_KEY_2: 'k2' }), []);
});

test('key 1 at limit (429) -> key 2 reads the invoice; key 1 is paused for that model', async () => {
  process.env.GEMINI_API_KEY = 'k1'; process.env.GEMINI_API_KEY_2 = 'k2'; process.env.GEMINI_API_KEY_3 = 'k3';
  global.fetch = fakeFetch((model, key) => (key === 'k1' ? 429 : 200));
  const r = await IP.extract(input);
  assert.equal(r.invoiceNumber, 'R-1');
  assert.deepEqual(global.fetch.calls.map(c => c.key), ['k1', 'k2']);
  // second invoice: paused key 1 is not asked again
  global.fetch = fakeFetch(() => 200);
  await IP.extract(input);
  assert.deepEqual(global.fetch.calls.map(c => c.key), ['k2']);
});

test('invalid key (403) -> next key, and that key stays paused for every model', async () => {
  process.env.GEMINI_API_KEY = 'k1'; process.env.GEMINI_API_KEY_2 = 'k2';
  global.fetch = fakeFetch((model, key) => (key === 'k1' ? 403 : 200));
  assert.equal((await IP.extract(input)).invoiceNumber, 'R-1');
  assert.ok(IP._keyCooldown.has('*|k1'));
});

test('all three keys at limit -> GEMINI_UNAVAILABLE as before', async () => {
  process.env.GEMINI_API_KEY = 'k1'; process.env.GEMINI_API_KEY_2 = 'k2'; process.env.GEMINI_API_KEY_3 = 'k3';
  global.fetch = fakeFetch(() => 429);
  await assert.rejects(IP.extract(input), e => e.code === 'GEMINI_UNAVAILABLE');
  // fast + escalation each try k1..k3 once (limits are per model)
  assert.deepEqual(global.fetch.calls.map(c => c.model + ':' + c.key), ['fast:k1', 'fast:k2', 'fast:k3', 'esc:k1', 'esc:k2', 'esc:k3']);
});

test('503 (Google overloaded) does not burn a key, but the next key is tried', async () => {
  process.env.GEMINI_API_KEY = 'k1'; process.env.GEMINI_API_KEY_2 = 'k2';
  global.fetch = fakeFetch(() => 503);
  await assert.rejects(IP.extract(input), e => e.code === 'GEMINI_UNAVAILABLE');
  assert.equal(global.fetch.calls.some(c => c.key === 'k2'), true);
  assert.equal(IP._keyCooldown.size, 0);
});

test('paid key as GEMINI_API_KEY_4: free keys overloaded/at limit -> key 4 reads the invoice', async () => {
  process.env.GEMINI_API_KEY = 'k1'; process.env.GEMINI_API_KEY_2 = 'k2'; process.env.GEMINI_API_KEY_3 = 'k3'; process.env.GEMINI_API_KEY_4 = 'paid';
  global.fetch = fakeFetch((model, key) => (key === 'paid' ? 200 : key === 'k2' ? 503 : 429));
  assert.equal((await IP.extract(input)).invoiceNumber, 'R-1');
  assert.deepEqual(global.fetch.calls.map(c => c.key).filter((k, i, a) => a.indexOf(k) === i), ['k1', 'k2', 'k3', 'paid']);
});

test('only one key -> behaves as before (no rotation)', async () => {
  process.env.GEMINI_API_KEY = 'k1';
  global.fetch = fakeFetch((model) => (model === 'fast' ? 429 : 200));
  assert.equal((await IP.extract(input)).invoiceNumber, 'R-1');
  assert.deepEqual(global.fetch.calls.map(c => c.model + ':' + c.key), ['fast:k1', 'esc:k1']);
});

test('keys are never written to the log, only their number', async () => {
  process.env.GEMINI_API_KEY = 'secret-one'; process.env.GEMINI_API_KEY_2 = 'secret-two';
  global.fetch = fakeFetch((model, key) => (key === 'secret-one' ? 429 : 200));
  await IP.extract(input);
  const all = logs.join('\n');
  assert.match(all, /key#1 status=429/);
  assert.match(all, /ok key#2/);
  assert.equal(/secret-/.test(all), false);
});
