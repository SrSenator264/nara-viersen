'use strict';
// test-invoices.js — Testrechnungen aus Archiv und Buchhaltung nehmen (einmalig beim Serverstart).
// Nur eindeutige Testdaten: Rechnungsnummer beginnt mit «TEST-» oder «UI-TEST-» UND kein Lieferantenname.
// Nicht hart gelöscht: Status CANCELLED (cancelReason TEST_DATA), Einkaufszeilen dazu entfernt, Audit-Eintrag.
const str = v => (v == null ? '' : String(v).trim());
const isTestInvoice = inv => !!inv && /^(ui-)?test[-_]/i.test(str(inv.invoiceNumber)) && !str(inv.supplierName) && str(inv.status).toUpperCase() !== 'CANCELLED';

function cleanup(d, { newId, at }) {
  const hits = (d.invoices || []).filter(isTestInvoice);
  for (const inv of hits) Object.assign(inv, { status: 'CANCELLED', cancelReason: 'TEST_DATA', cancelledAt: at, updatedAt: at });
  if (!hits.length) return 0;
  const ids = new Set(hits.map(i => i.id));
  if (Array.isArray(d.purchaseLines)) d.purchaseLines = d.purchaseLines.filter(l => !ids.has(l.invoiceId));
  (d.auditEvents ??= []).push({ id: newId('audit'), type: 'TEST_INVOICES_REMOVED', createdAt: at, details: { count: hits.length, numbers: hits.map(i => str(i.invoiceNumber)) } });
  return hits.length;
}

module.exports = { isTestInvoice, cleanup };
