'use strict';
// Seiten der Fahrer-App: ein Link, ein Scan-Knopf, Update-Knopf, Auto-Senden nur im Dienst.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const apk = f => { const m = /const APK=\{build:(\d+),url:'([^']+)'\}/.exec(read(f)); assert.ok(m, f); return { build: +m[1], url: m[2] }; };
test('APK-Link und Version sind in driver.html und join.html gleich und nie neuer als das Android-Projekt', () => {
  const d = apk('driver.html'), j = apk('join.html'); assert.deepEqual(d, j);
  const [a, b, c] = JSON.parse(read('android-app/package.json')).version.split('.').map(Number); assert.ok(d.build <= a * 10000 + b * 100 + c);
  assert.match(d.url, /releases\/download\/fahrer-app\/flamo-fahrer\.apk$/);
  const w = read('.github/workflows/android-apk.yml'); assert.match(w, /gh release upload fahrer-app flamo-fahrer\.apk/);
});
test('Scan-Knopf erkennt Dienst-QR und Auftrag; Dienstende fragt einmal nach und geht auch offline', () => {
  const h = read('driver.html');
  assert.match(h, /dienst=\/\.test\(code\)&&window\.naraDriver\)\{await window\.naraDriver\.clockIn\(code\);return\}/);
  assert.match(h, /data-dutyend/); assert.match(h, /if\(!await ask\(\)\)return;/); assert.match(h, /nara-driver-clockout/);
  assert.match(h, /removeWatcher/); assert.match(h, /clearWatch/);
});
test('WhatsApp schickt genau einen Link; Dienst-QR-Blatt ist auf der Team-Seite', () => {
  const t = read('team.html'); assert.match(t, /encodeURIComponent\(IV\[6\]\+lastInv\)/); assert.match(t, /join\.html\?app=1/); assert.match(t, /\/api\/attendance\/shop-qr/);
});
test('Auto-Senden nur an Fahrer im Dienst', () => assert.match(read('dispatch.html'), /\(plan\.onDuty\|\|\[\]\)\.includes\(d\.driverId\)&&!sent\.has/));
test('Server-Modul wird nicht ausgeliefert', () => assert.match(read('auth.js'), /'driver-duty\.js'/));