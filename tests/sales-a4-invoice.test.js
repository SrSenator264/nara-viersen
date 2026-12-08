'use strict';
// sales.html: Knopf „Rechnung A4" in den Verkaufsdetails → /api/sales-invoices → Druckfenster (A4-Drucker wählen).
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '..', 'sales.html'), 'utf8');
const code = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).join('\n');

function load({ invoices = [], confirmAnswer = true, postFail = null } = {}) {
  const els = new Map(), calls = [], appended = [];
  const el = id => { if (!els.has(id)) els.set(id, { id, style: {}, dataset: {}, hidden: false, disabled: false, value: '', textContent: '', innerHTML: '', className: '', addEventListener() {}, showModal() {}, close() {}, focus() {}, remove() {} }); return els.get(id); };
  const fetch = async (url, opt = {}) => {
    calls.push({ url, method: opt.method || 'GET', body: opt.body ? JSON.parse(opt.body) : null });
    if ((opt.method || 'GET') === 'POST') {
      if (postFail) return { ok: false, status: 400, json: async () => ({ error: postFail }) };
      return { ok: true, json: async () => ({ ok: true, invoice: { id: 'sinv-new', number: 'RE-2026-0009' } }) };
    }
    return { ok: true, json: async () => ({ ok: true, invoices }) };
  };
  const document = { querySelector: s => el(s.replace(/^#/, '')), querySelectorAll: () => [], createElement: () => ({ style: {}, remove() {} }), body: { appendChild: f => appended.push(f) } };
  const FT = { t: (k, p) => k + (p ? JSON.stringify(p) : ''), init() {}, locale: () => 'de' };
  const ctx = { console, FT, window: {}, fetch, location: {}, document, setTimeout: () => 0, confirm: () => confirmAnswer };
  vm.createContext(ctx);
  vm.runInContext(code + '\n;globalThis.__api={a4Block,wireA4,canA4};', ctx);
  return { api: ctx.__api, el, calls, appended };
}
const sale = (o = {}) => ({ id: 'FLAMO-1', order: { id: 'o1', status: 'COMPLETED', cart: [{ name: 'Burger', unitCents: 899, quantity: 1 }], ...o } });
const flush = () => new Promise(r => setImmediate(r));

test('Knopf nur bei abgeschlossenen, echten Verkäufen mit Artikeln', () => {
  const { api } = load();
  assert.ok(api.a4Block(sale()).includes('id="a4-open"'));
  for (const bad of [{ status: 'STORNIERT' }, { status: 'OPEN' }, { training: true }, { isTest: true }, { cart: [] }, { correctedBy: 'o2' }, { stornoAt: '2026-01-01' }])
    assert.equal(api.a4Block(sale(bad)), '', JSON.stringify(bad));
  assert.equal(api.a4Block({ id: 'p', payment: { id: 'p' } }), '');   // reine Zahlung ohne Bestellung
});

test('neue Rechnung: Formular → POST mit Firmendaten → A4-Seite mit print=1 im iframe', async () => {
  const t = load(); t.api.wireA4(sale());
  await t.el('a4-open').onclick(); await flush();
  assert.equal(t.el('a4-form').hidden, false);
  Object.assign(t.el('a4-name'), { value: ' ACME GmbH ' }); t.el('a4-street').value = 'Hauptstr. 1'; t.el('a4-zip').value = '41747'; t.el('a4-city').value = 'Viersen'; t.el('a4-vat').value = '';
  await t.el('a4-go').onclick(); await flush();
  const post = t.calls.find(c => c.method === 'POST');
  assert.equal(post.url, '/api/sales-invoices');
  assert.deepEqual(post.body, { orderId: 'o1', customer: { name: 'ACME GmbH', street: 'Hauptstr. 1', zip: '41747', city: 'Viersen', vatId: '' } });
  assert.equal(t.appended.length, 1); assert.equal(t.appended[0].src, '/api/sales-invoices/sinv-new/html?print=1');
  assert.equal(t.el('a4-go').disabled, false);
});

test('Rechnung existiert schon: Nachfrage, gleiche Rechnung nochmal drucken, keine neue Nummer', async () => {
  const t = load({ invoices: [{ id: 'sinv-old', number: 'RE-2026-0003', status: 'ISSUED' }] }); t.api.wireA4(sale());
  await t.el('a4-open').onclick(); await flush();
  assert.ok(!t.calls.some(c => c.method === 'POST'));
  assert.equal(t.appended[0].src, '/api/sales-invoices/sinv-old/html?print=1');
  const no = load({ invoices: [{ id: 'sinv-old', number: 'RE-2026-0003', status: 'ISSUED' }], confirmAnswer: false }); no.api.wireA4(sale());
  await no.el('a4-open').onclick(); await flush();
  assert.equal(no.appended.length, 0); assert.equal(no.el('a4-open').disabled, false);
});

test('Fehler vom Server wird angezeigt, Knopf wieder frei; Doppelklick schickt nur einen POST', async () => {
  const t = load({ postFail: 'Anschrift (Straße, PLZ, Ort) fehlt.' }); t.api.wireA4(sale());
  await t.el('a4-open').onclick(); await flush();
  t.el('a4-name').value = 'ACME';
  const a = t.el('a4-go').onclick(), b = t.el('a4-go').onclick(); await a; await b; await flush();
  assert.equal(t.calls.filter(c => c.method === 'POST').length, 1);
  assert.match(t.el('a4-msg').textContent, /Anschrift/); assert.equal(t.el('a4-msg').className, 'error');
  assert.equal(t.el('a4-go').disabled, false); assert.equal(t.appended.length, 0);
});
