'use strict';
// catalog-import-jobs.js — Stapel alter Rechnungen: Dateien ablegen, im Hintergrund nacheinander lesen, Vorschau halten.
// Die Dateien landen unter documents/historical/ (Archiv) — sie werden KEINE Buchhaltungs-Dokumente.
const fs = require('node:fs'), path = require('node:path');
const CI = require('./catalog-import.js');
const TYPES = { '.pdf': 'application/pdf', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png' };
const KEEP_JOBS = 20;
const active = new Set();

function create(payload, { updateData, docsDir, newId, now = new Date(), by = 'OWNER' }) {
  const files = Array.isArray(payload && payload.files) ? payload.files : [];
  if (!files.length) return { status: 422, body: { error: 'Keine Dateien', code: 'NO_FILES' } };
  if (files.length > CI.MAX_FILES) return { status: 422, body: { error: 'Max. ' + CI.MAX_FILES + ' Dateien pro Stapel', code: 'TOO_MANY_FILES', max: CI.MAX_FILES } };
  const id = newId('catimp'), dir = path.join(docsDir, 'historical');
  const list = [];
  for (const [n, f] of files.entries()) {
    const ext = path.extname(String(f && f.filename || '')).toLowerCase(), mime = TYPES[ext];
    if (!mime || (f.mime && String(f.mime).toLowerCase() !== mime) || !f.data) return { status: 422, body: { error: 'Nur PDF, JPG oder PNG: ' + String(f && f.filename || '?').slice(0, 80), code: 'BAD_FILE' } };
    list.push({ n, ext, mime, filename: String(f.filename).slice(0, 200), raw: Buffer.from(String(f.data).replace(/^data:[^;]+;base64,/, ''), 'base64') });
  }
  fs.mkdirSync(dir, { recursive: true });
  const job = { id, status: 'READING', createdAt: now.toISOString(), by, files: [], rows: [] };
  for (const f of list) {
    const stored = id + '_' + f.n + f.ext;
    fs.writeFileSync(path.join(dir, stored), f.raw);
    job.files.push({ id: id + '-f' + f.n, filename: f.filename, mime: f.mime, stored, status: 'PENDING', error: null });
  }
  updateData(d => {
    d.catalogImports = [...(d.catalogImports || []), job].slice(-KEEP_JOBS);
    (d.auditEvents ??= []).push({ id: newId('audit'), type: 'CATALOG_IMPORT_UPLOADED', createdAt: job.createdAt, details: { jobId: id, files: job.files.length, by } });
  });
  return { status: 202, body: { ok: true, id, files: job.files.length } };
}

// liest offene Dateien eines Stapels nacheinander; mehrfacher Aufruf für denselben Stapel = no-op
async function run(jobId, { readData, updateData, docsDir, extract }) {
  if (active.has(jobId)) return;
  active.add(jobId);
  try {
    for (;;) {
      const job = (readData().catalogImports || []).find(j => j.id === jobId);
      const file = job && job.files.find(f => f.status === 'PENDING');
      if (!file) break;
      let patch;
      try {
        const b64 = fs.readFileSync(path.join(docsDir, 'historical', file.stored)).toString('base64');
        const ex = await extract({ files: [b64], mimeTypes: [file.mime] });
        patch = { ex };
      } catch (e) { patch = { error: String(e && (e.code || e.message) || 'READ_FAILED').slice(0, 120) }; }
      updateData(d => {
        const j = (d.catalogImports || []).find(x => x.id === jobId); if (!j) return;
        const f = j.files.find(x => x.id === file.id); if (!f) return;
        if (patch.error) Object.assign(f, { status: 'FAILED', error: patch.error });
        else {
          const rows = CI.buildRows(patch.ex, f, d);
          Object.assign(f, { status: rows.length ? 'READ' : 'FAILED', error: rows.length ? null : 'NO_LINES', supplierName: patch.ex.supplierName || null, invoiceNumber: patch.ex.invoiceNumber || null, invoiceDate: patch.ex.invoiceDate || null, lines: rows.length });
          j.rows = [...(j.rows || []).filter(r => r.fileId !== f.id), ...rows];
        }
      });
    }
    updateData(d => { const j = (d.catalogImports || []).find(x => x.id === jobId); if (j && j.status === 'READING') j.status = 'READY'; });
  } finally { active.delete(jobId); }
}

const isRunning = id => active.has(id);
const summary = j => ({ id: j.id, status: j.status, createdAt: j.createdAt, files: j.files.length, read: j.files.filter(f => f.status === 'READ').length, failed: j.files.filter(f => f.status === 'FAILED').length, rows: (j.rows || []).length, approvedAt: j.approvedAt || null });

function approve(jobId, edits, { updateData, newId, now = new Date(), by = 'OWNER' }) {
  let result = null, status = 200;
  updateData(d => {
    const j = (d.catalogImports || []).find(x => x.id === jobId);
    if (!j) { status = 404; result = { error: 'Stapel nicht gefunden', code: 'NOT_FOUND' }; return; }
    if (j.status === 'READING') { status = 409; result = { error: 'Wird noch gelesen', code: 'STILL_READING' }; return; }
    const r = CI.apply(d, j, edits, { now, newId, by });
    j.approvedAt = now.toISOString(); j.status = 'APPROVED';
    const saved = new Set((d.purchasePriceHistory || []).filter(p => p.importJobId === j.id).map(p => p.importKey));
    j.rows = j.rows.map(x => saved.has(x.importKey) ? { ...x, alreadyImported: true, action: 'SKIP', note: 'ALREADY_IMPORTED' } : x);
    result = { ok: true, ...r };
  });
  return { status, body: result };
}

module.exports = { create, run, approve, isRunning, summary, KEEP_JOBS };
