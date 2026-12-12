'use strict';
// Gemeinsames Aussehen + Seitenübergänge (flamo-ui.css / flamo-ui.js): Einbau, Ausnahmen, Startseite.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const A = require('../auth.js');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flamo-ui-'));
const auth = require('../server-auth.js').create({ readAdminData: () => ({ employees: [] }), writeAdminData() {}, reply() {}, adminId: p => p + '-1', dir });
const DRIVER = ['driver.html', 'delivery.html', 'join.html', 'pay.html'];
const OWN = ['kasse.html', 'kitchen.html', 'anleitung.html', 'menu-anleitung.html'];
const pages = Object.keys(A.PAGE_ROLES).filter(f => f.endsWith('.html') && fs.existsSync(path.join(root, f)));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('Aussehen + Übergänge kommen in jede interne Seite, genau einmal und nach den alten Farben', () => {
  assert.ok(pages.length > 25, 'zu wenige Seiten gefunden');
  for (const f of pages.filter(x => !DRIVER.includes(x))) {
    const h = auth.inject('/' + f, read(f));
    assert.equal(h.split('/flamo-ui.css?v=').length, 2, f + ': flamo-ui.css');
    assert.equal(h.split('/flamo-ui.js?v=').length, 2, f + ': flamo-ui.js');
    assert.match(h, new RegExp(`<html data-page="${f.replace('.html', '')}" data-ui="${OWN.includes(f) ? 'own' : 'std'}"`), f);
    const head = h.slice(0, h.search(/<\/head>/i));
    assert.ok(head.includes('/flamo-ui.css?v='), f + ': nicht im <head>');
    assert.ok(head.lastIndexOf('/flamo-ui.css') > head.lastIndexOf('<style'), f + ': muss nach den Seitenfarben kommen');
  }
});

test('Fahrerseiten (Tunnel mit fester Pfadliste) bekommen keine Zusatzdateien', () => {
  for (const f of DRIVER) assert.doesNotMatch(auth.inject('/' + f, read(f)), /flamo-ui\.|data-ui=/, f);
});

test('Dateien werden ausgeliefert, Serverdateien bleiben gesperrt', () => {
  const src = read('auth.js');
  assert.match(src.slice(src.indexOf('const FRONTEND_JS'), src.indexOf('const PAGE_ROLES')), /'flamo-ui\.js'/);
  assert.doesNotThrow(() => new Function(read('flamo-ui.js')));
});

test('Bewegung: abschaltbar (prefers-reduced-motion), Vorladen nur für HTML-Seiten, nie Aktionen', () => {
  const css = read('flamo-ui.css'), js = read('flamo-ui.js');
  assert.match(css, /prefers-reduced-motion:reduce\)\{\s*@view-transition\{navigation:none\}/);
  assert.match(css, /@media print/);
  assert.match(js, /prefetch: \[\{/);
  assert.doesNotMatch(js, /prerender/);
  assert.deepEqual([...new Set(js.match(/\/api\/[a-z/-]+/g))], ['/api/health'], 'fragt nur die Version ab');
});

test('Startseite zeigt jeder Rolle nur Seiten, die sie öffnen darf', () => {
  const h = read('nara-app.html');
  const src = h.match(/const M=\['OWNER'.*?;/)[0] + h.slice(h.indexOf('const GROUPS={'), h.indexOf(']]};', h.indexOf('const GROUPS={')) + 4);
  const groups = new Function(src + 'return GROUPS;')();
  const tiles = Object.values(groups).flat();
  assert.ok(tiles.length >= 20);
  for (const [key, , href, roles] of tiles) {
    const f = href.slice(1);
    assert.ok(fs.existsSync(path.join(root, f)), href + ' fehlt');
    if (A.PAGE_ROLES[f]) for (const r of roles) assert.ok(A.PAGE_ROLES[f].includes(r), `${key}: ${r} darf ${f} nicht öffnen`);
  }
});