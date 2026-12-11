'use strict';
// لغة وحدة لكل الصفحات: الاختيار من أي صفحة بيوصل لكل الصفحات (nara-lang.js + nara-auth.js + الصفحات اللي إلها أزرار لحالها).
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const SRC = read('nara-lang.js');
const OLD_KEYS = ['nara-lang-app', 'nara.language', 'nara-language', 'nara-kasse-language', 'nara-kitchen-lang', 'flamo-guide-lang', 'nara_lang'];

// متصفح صغير: كل الصفحات بتتشارك نفس localStorage، والـ storage event بيوصل للتابات التانية بس
function browser(initial) {
  const data = new Map(Object.entries(initial || {})), pages = [];
  return {
    data,
    open(section) {
      const handlers = {}, page = { events: [], reloads: 0 };
      const localStorage = {
        getItem: k => (data.has(k) ? data.get(k) : null),
        setItem: (k, v) => {
          const old = data.has(k) ? data.get(k) : null; data.set(k, String(v));
          if (old !== String(v)) for (const p of pages) if (p !== page) p.fire('storage', { key: k, newValue: String(v) });
        },
      };
      const window = {
        addEventListener: (n, f) => { (handlers[n] = handlers[n] || []).push(f); },
        dispatchEvent: e => { if (e.type === 'nara-lang') page.events.push(e.detail); page.fire(e.type, e); },
      };
      page.fire = (n, e) => { for (const f of handlers[n] || []) f(e); };
      page.html = { dataset: {} };
      const ctx = { window, localStorage, location: { reload: () => { page.reloads++; } },
        document: { currentScript: { dataset: { section } }, documentElement: page.html },
        CustomEvent: function (type, o) { this.type = type; this.detail = o && o.detail; } };
      vm.runInNewContext(SRC, ctx);
      page.api = window.NARA_LANG; pages.push(page);
      return page;
    },
  };
}
const SECTIONS = () => {
  const out = new Set();
  for (const f of fs.readdirSync(root).filter(f => f.endsWith('.html'))) for (const m of read(f).matchAll(/nara-lang\.js[^>]*data-section="([\w-]+)"/g)) out.add(m[1]);
  return [...out];
};

test('لغة: الاختيار من أي قسم بيطبّق على كل الأقسام', () => {
  const all = SECTIONS();
  assert.ok(all.includes('kasse') && all.includes('kitchen') && all.includes('accounting') && all.includes('inventory'), all.join());
  for (const from of all) {
    const b = browser({ 'nara-kasse-language': 'de', 'nara-kitchen-lang': 'de', 'nara-lang-driver': 'de', 'nara.language': 'de' });
    b.open(from).api.set('ar');
    for (const to of all) { const p = b.open(to); assert.equal(p.api.get(), 'ar', from + ' → ' + to); assert.equal(p.html.dir, 'rtl'); }
    for (const k of OLD_KEYS) assert.equal(b.data.get(k), 'ar', k);
  }
});

test('لغة: جهاز قديم بيضل على لغة كل قسم لحد أول اختيار، وفتح الصفحة ما بيغيّر شي', () => {
  const b = browser({ 'nara-kasse-language': 'ar', 'nara-lang-driver': 'en' });
  assert.equal(b.open('kasse').api.get(), 'ar');
  assert.equal(b.open('driver').api.get(), 'en');
  assert.equal(b.open('kitchen').api.get(), 'ar'); // المطبخ بلا اختيار: متل الكاشير
  assert.equal(b.open('accounting').api.get(), 'de');
  assert.equal(b.data.has('nara-lang'), false);
  b.open('accounting').api.set('de');
  for (const s of ['kasse', 'driver', 'kitchen']) assert.equal(b.open(s).api.get(), 'de', s);
});

test('لغة: تاب تاني مفتوح بيتحدّث بدون إعادة تحميل؛ زر الرجوع بيعيد التحميل بس إذا اللغة تغيّرت', () => {
  const b = browser(), kasse = b.open('kasse'), kitchen = b.open('kitchen');
  kitchen.api.set('ar');
  assert.equal(kasse.api.get(), 'ar'); assert.deepEqual(kasse.events, ['ar']); assert.equal(kasse.html.dir, 'rtl'); assert.equal(kasse.reloads, 0);
  kasse.fire('pageshow', { persisted: true }); assert.equal(kasse.reloads, 0);
  b.data.set('nara-lang', 'en'); // الصفحة كانت مجمّدة وما وصلها الحدث
  kasse.fire('pageshow', { persisted: false }); assert.equal(kasse.reloads, 0);
  kasse.fire('pageshow', { persisted: true }); assert.equal(kasse.reloads, 1);
});

test('لغة: قيمة غلط ما بتنحفظ وما بتنقرا', () => {
  const b = browser({ 'nara-lang': 'xx' }), p = b.open('kasse');
  assert.equal(p.api.get(), 'de'); p.api.set('fr'); assert.equal(p.api.get(), 'de'); assert.equal(b.data.get('nara-lang'), 'xx');
});

test('لغة: الصفحات اللي إلها اختيار لحالها بتمرّ عبر NARA_LANG، وشاشة الدخول بتقرا المفتاح الموحّد أول شي', () => {
  for (const f of ['anleitung.html', 'menu-anleitung.html', 'join.html', 'kitchen.html', 'kasse.js', 'nara-i18n.js', 'flamo-nav.js']) assert.match(read(f), /NARA_LANG\.set\(|NL\.set\(/, f);
  for (const f of ['inventory-foundation.html', 'ai-control.html']) assert.match(read(f), /nara-lang\.js/, f);
  assert.match(read('nara-auth.js'), /LANG_KEYS = \['nara-lang',/);
});
