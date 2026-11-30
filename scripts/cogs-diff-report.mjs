// cogs-diff-report.mjs — NUR LESEN. Vergleicht alte COGS-Buchungen mit dem korrigierten Preis pro Lagereinheit.
//   node scripts/cogs-diff-report.mjs [pfad/zu/nara-admin.json] [ausgabe-ordner]
// Standard: data/nara-admin.json → outputs/cogs-diff-<Datum>.md + .csv (outputs/ ist in .gitignore).
// Schreibt NIE in die Datendatei; prüft das am Ende per SHA-256.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const src = path.resolve(process.argv[2] || path.join(root, 'data', 'nara-admin.json'));
const outDir = path.resolve(process.argv[3] || path.join(root, 'outputs'));
const hash = () => crypto.createHash('sha256').update(fs.readFileSync(src)).digest('hex');

const before = hash();
const data = JSON.parse(fs.readFileSync(src, 'utf8'));
const bizDay = require(path.join(root, 'business-day.js'));
bizDay.setStartHour(data.settings && data.settings.businessDayStartHour);
const CD = require(path.join(root, 'cogs-diff.js'));
const r = CD.build(data, { dayOf: bizDay.dayOf });
const stamp = new Date().toISOString().slice(0, 10);
fs.mkdirSync(outDir, { recursive: true });
const md = path.join(outDir, `cogs-diff-${stamp}.md`), csv = path.join(outDir, `cogs-diff-${stamp}.csv`);
fs.writeFileSync(md, CD.toMarkdown(r, { source: path.relative(root, src) || src }));
fs.writeFileSync(csv, '﻿' + CD.toCsv(r));
if (hash() !== before) { console.error('FEHLER: Datendatei hat sich verändert!'); process.exit(2); }
console.log(JSON.stringify({ entries: r.entries, sure: r.total.entries, flagged: r.flagged.length, bookedCents: r.total.bookedCents, correctCents: r.total.correctCents, diffCents: r.total.diffCents, flags: r.flags, md: path.relative(root, md), csv: path.relative(root, csv) }));
