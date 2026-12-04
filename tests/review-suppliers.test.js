'use strict';
// «Rechnung prüfen»: Lieferanten-Auswahl enthält auch Firmen, die nur auf Rechnungen (Archiv) stehen; keine doppelten Namen.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const RS = require('../review-suppliers.js'), A = require('../auth.js');

test('Liste: gespeicherte Lieferanten ohne Duplikate, alphabetisch, inaktive zuletzt', () => {
  const r = RS.buildSupplierOptions({ suppliers: [
    { id: 's1', name: 'TEST Supplier' }, { id: 's2', name: 'TEST Supplier' }, { id: 's3', name: 'kafkas zuid market' },
    { id: 's4', name: 'Kafkas Zuid Market' }, { id: 's5', name: 'MELEDI' }, { id: 's6', name: 'Alt GmbH', active: false }, { id: 's7', name: '' },
  ] });
  assert.deepEqual(r.suppliers.map(s => s.id), ['s3', 's5', 's1', 's6']);
  assert.equal(r.suppliers.find(s => s.id === 's6').inactive, true);
  assert.deepEqual(r.archive, []);
});

test('Liste: aktuelle Auswahl bleibt sichtbar, auch wenn der Name doppelt ist', () => {
  const r = RS.buildSupplierOptions({ suppliers: [{ id: 's1', name: 'TEST Supplier' }, { id: 's2', name: 'TEST Supplier' }] }, ['s2']);
  assert.deepEqual(r.suppliers.map(s => s.id).sort(), ['s1', 's2']);
});

test('Archiv: Firmen nur auf Rechnungen erscheinen einmal; bekannte, stornierte und Sammel-Bons nicht', () => {
  const r = RS.buildSupplierOptions({
    suppliers: [{ id: 's1', name: 'Jacob Brot' }, { id: 's2', name: 'MELEDI' }],
    invoices: [
      { supplierName: 'Karan Handels GmbH', status: 'APPROVED' },
      { supplierName: 'KARAN Handels GmbH', status: 'APPROVED' },
      { supplierName: 'Karan Handels GmbH', status: 'DRAFT' },
      { supplierName: 'Jacob Brot Großbäckerei GmbH & Co.KG', status: 'APPROVED' }, // = Jacob Brot
      { supplierName: 'MELKAA GmbH (ehem. Meledi Kaarst GmbH)', status: 'APPROVED' }, // = MELEDI
      { supplierName: 'Lidl / Aldi', status: 'APPROVED' },
      { supplierName: 'Storniert GmbH', status: 'CANCELLED' },
      { supplierName: 'Mit ID GmbH', supplierId: 's1' },
      { supplierName: 'METRO Deutschland GmbH', supplierId: 'gelöscht' },
      { supplierName: '' },
    ],
  });
  assert.deepEqual(r.archive.map(a => a.name), ['Karan Handels GmbH', 'METRO Deutschland GmbH']);
});

test('findByName: Rechtsform, Groß/Klein, Klammern und Alias egal; Branchenwort allein reicht nicht', () => {
  const list = [{ id: 'j', name: 'Jacob Brot' }, { id: 'm', name: 'MELEDI' }, { id: 'g', name: 'Getränke Müller' }];
  assert.equal(RS.findByName(list, 'JACOB BROT GROSSBÄCKEREI GmbH & Co.KG').id, 'j');
  assert.equal(RS.findByName(list, 'MELKAA GmbH (ehem. Meledi Kaarst GmbH)').id, 'm');
  assert.equal(RS.findByName(list, 'Getränke Schmidt'), null);
  assert.equal(RS.findByName(list, ''), null);
});

test('Seite lädt das Modul; Datei darf ausgeliefert werden', () => {
  const inv = fs.readFileSync(path.join(__dirname, '..', 'inventory-foundation.js'), 'utf8');
  assert.match(inv, /review-suppliers\.js/);
  assert.equal(A.staticAllowed('review-suppliers.js'), true);
});
