'use strict';
// telegram-accounting.js — المحاسبة من التلغرام:
//   📸 صورة أو PDF فاتورة (من شات التنبيهات أو شات المالك) ← بتنحفظ كمستند بانتظار المراجعة بصفحة المشتريات.
//   💬 سؤال نصي من شات المالك بس (TELEGRAM_OWNER_CHAT_ID) ← المحاسب الذكي بيجاوب. بشات الموظفين النص بيتجاهل.
//   📎 طلب ملفات (المالك + الشريك) ← telegram-documents.js
const TD = require('./telegram-documents.js');
const MAX_BYTES = 20 * 1024 * 1024;
const MIME = { 'application/pdf': '.pdf', 'image/jpeg': '.jpg', 'image/png': '.png' };

function pickFile(msg) {
  if (Array.isArray(msg.photo) && msg.photo.length) { const p = msg.photo[msg.photo.length - 1]; return { fileId: p.file_id, size: p.file_size || 0, mime: 'image/jpeg', name: 'telegram-photo.jpg' }; }
  const d = msg.document;
  if (d && MIME[d.mime_type]) return { fileId: d.file_id, size: d.file_size || 0, mime: d.mime_type, name: String(d.file_name || 'telegram' + MIME[d.mime_type]).slice(0, 200) };
  if (d) return { unsupported: true };
  return null;
}

async function handleMessage(msg, { download, isOwner, who, role: roleIn, chatId }, { saveDocument, routeDocument, askAgent, history, documentRequest }) {
  const role = roleIn || (isOwner ? 'OWNER' : 'STAFF'), uploadedBy = { chatId: String(chatId || (msg.chat && msg.chat.id) || ''), name: who || '', role };
  const f = pickFile(msg);
  if (f && f.unsupported) return '⚠️ بس PDF أو صورة (JPG/PNG) للفواتير.';
  if (f) {
    if (f.size > MAX_BYTES) return '⚠️ الملف أكبر من 20 MB.';
    const got = await download(f.fileId);
    if (!got || !got.buffer || !got.buffer.length) return '⚠️ ما قدرت نزّل الملف، جرّب كمان مرة.';
    if (got.buffer.length > MAX_BYTES) return '⚠️ الملف أكبر من 20 MB.';
    // Eingang über den Beleg-Router (erkennt Rechnung/Ausgabe/Plattform/Bank). Partner bekommt nur «angekommen», nie Details.
    if (routeDocument) {
      const r = routeDocument({ buffer: got.buffer, filename: f.name, mime: f.mime, caption: String(msg.caption || '').slice(0, 300), who, uploadedBy });
      if (!r || r.status >= 300) return role === 'OWNER' ? '⚠️ ما قدرت احفظ الملف (' + ((r && r.body && r.body.code) || '?') + ').' : '⚠️ ما قدرت احفظ الملف، جرّب كمان مرة.';
      const items = (r.body && r.body.items) || [];
      if (role === 'OWNER' && items.length && items.every(x => x.duplicate)) return '↩️ هالملف وصل من قبل — موجود بـ «المستندات الواردة».';
      return require('./doc-router.js').receivedText(role, items.map(x => x.id));
    }
    const doc = saveDocument({ buffer: got.buffer, filename: f.name, mime: f.mime, ext: MIME[f.mime], caption: String(msg.caption || '').slice(0, 300), who, uploadedBy });
    return `🧾 وصلت الفاتورة (${doc.id.slice(-6)}). افتح «المشتريات والفواتير» بـ Flamo لتقراها وتراجعها.`;
  }
  const text = String(msg.text || '').trim();
  if (!text) return null;
  // file request ("ابعتلي فواتير Lieferando شهر 11"): owner + partner; permissions are checked inside
  if ((role === 'OWNER' || role === 'PARTNER') && documentRequest && TD.isRequest(text)) return documentRequest(text, { role, who, chatId: uploadedBy.chatId });
  if (role === 'PARTNER') return 'فيك ترفع صورة أو PDF فاتورة، أو تطلب فواتير موردين (مثلاً: «ابعتلي فاتورة MELEDI شهر 11»).';
  if (role !== 'OWNER') return null;
  const r = await askAgent(text, history ? history(String(msg.chat.id)) : []);
  return r;
}

// ذاكرة قصيرة للمحادثة بالتلغرام (آخر 6 رسائل لكل شات، بالذاكرة بس)
function memory(limit = 6) {
  const m = new Map();
  return {
    get: chat => (m.get(chat) || []).slice(),
    push: (chat, role, text) => { const a = m.get(chat) || []; a.push({ role, text: String(text).slice(0, 2000) }); while (a.length > limit) a.shift(); m.set(chat, a); },
  };
}

module.exports = { handleMessage, pickFile, memory, MAX_BYTES };
