'use strict';
// zip-read.js — ZIP-Archiv auspacken ohne Zusatzpaket (LANCH liefert Einkauf + Verkauf als EIN .zip).
// Nur «stored» (0) und «deflate» (8). Grenzen gegen Zip-Bomben: max. Einträge, max. Größe je Datei.
const zlib = require('node:zlib');

const isZip = buf => !!buf && buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;

// → [{ name, data: Buffer }] (Ordner und Mac-Beiwerk «__MACOSX/», «._x» übersprungen)
function unzip(buf, { maxEntries = 50, maxBytes = 20 * 1024 * 1024 } = {}) {
  if (!isZip(buf)) throw Object.assign(new Error('Kein ZIP'), { code: 'NOT_ZIP' });
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw Object.assign(new Error('ZIP ohne Verzeichnis'), { code: 'BAD_ZIP' });
  const count = buf.readUInt16LE(eocd + 10);
  if (count > maxEntries) throw Object.assign(new Error('Zu viele Dateien im ZIP: ' + count), { code: 'ZIP_TOO_MANY' });
  let p = buf.readUInt32LE(eocd + 16);
  const out = [];
  for (let k = 0; k < count; k++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw Object.assign(new Error('ZIP-Verzeichnis kaputt'), { code: 'BAD_ZIP' });
    const flags = buf.readUInt16LE(p + 8), method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nlen).toString(flags & 0x800 ? 'utf8' : 'latin1');
    p += 46 + nlen + xlen + clen;
    const base = name.split('/').pop();
    if (!base || name.startsWith('__MACOSX/') || base.startsWith('._')) continue;
    if (flags & 1) throw Object.assign(new Error('ZIP mit Passwort: ' + base), { code: 'ZIP_ENCRYPTED' });
    if (usize > maxBytes) throw Object.assign(new Error('Datei im ZIP zu groß: ' + base), { code: 'ZIP_FILE_TOO_LARGE' });
    if (local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) throw Object.assign(new Error('ZIP-Eintrag kaputt: ' + base), { code: 'BAD_ZIP' });
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28), raw = buf.subarray(start, start + csize);
    let data;
    if (method === 0) data = Buffer.from(raw);
    else if (method === 8) data = zlib.inflateRawSync(raw, { maxOutputLength: maxBytes });
    else throw Object.assign(new Error('ZIP-Verfahren ' + method + ' nicht unterstützt: ' + base), { code: 'ZIP_METHOD' });
    out.push({ name: base, data });
  }
  return out;
}

// Für Tests und zum Nachbauen: kleines ZIP (deflate) aus [{ name, data }]
function zip(entries) {
  const locals = [], centrals = []; let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8'), data = Buffer.isBuffer(e.data) ? e.data : Buffer.from(String(e.data)), comp = zlib.deflateRawSync(data), crc = zlib.crc32 ? zlib.crc32(data) : 0;
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x800, 6); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(crc >>> 0, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(name.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x800, 8); ch.writeUInt16LE(8, 10); ch.writeUInt32LE(crc >>> 0, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(offset, 42);
    locals.push(lh, name, comp); centrals.push(ch, name); offset += 30 + name.length + comp.length;
  }
  const cd = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

module.exports = { isZip, unzip, zip };
