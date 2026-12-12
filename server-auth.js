'use strict';
// server-auth.js — ربط auth.js بالسيرفر: بوابة الصلاحيات، تسجيل الدخول بالـPIN، الجلسات، إدارة الفريق.
// التخزين: data/nara-auth.json (حسابات + هاش الـPIN + هاش الجلسات) — منفصل عن بيانات الكاشير.
const fs = require('node:fs');
const path = require('node:path');
const A = require('./auth.js');
const { readBody } = require('./body-reader.js');
const { bootVersion } = require('./system-update.js'); // beim Start laden: merkt sich die laufende Version

const COOKIE = 'nara_session';
const SESSION_MS = 14 * 3600 * 1000;
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

function create({ readAdminData, writeAdminData, reply, adminId, dir, plog }) {
  const plogRec = (req, entries) => { try { if (plog) plog.record(entries.map(e => ({ user: (req.naraUser && (req.naraUser.name || req.naraUser.id)) || 'SYSTEM', area: 'USERS', ...e }))); } catch (e) { console.error('[NARA][PLOG]', e.message); } };
  const file = path.join(dir, 'nara-auth.json');
  let store = { accounts: {}, sessions: {}, invites: {} };
  try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); if (j && typeof j === 'object') store = { accounts: j.accounts || {}, sessions: j.sessions || {}, invites: j.invites || {} }; } catch { /* first run */ }
  const save = () => {
    fs.mkdirSync(dir, { recursive: true });
    const tmp = file + '.tmp-' + process.pid;
    fs.writeFileSync(tmp, JSON.stringify(store), { mode: 0o600 });
    fs.renameSync(tmp, file);
  };
  // Sperren: pro (IP+Konto) 5 Fehlversuche → 5 min; pro Konto gesamt (verteilte Angriffe) 25 → 15 min; pro IP 20 → 5 min.
  // So kann ein Angreifer nicht das Konto eines Mitarbeiters für alle sperren, und Tunnel-Besucher teilen sich keine IP.
  const acctIpLimiter = new A.Limiter(), acctLimiter = new A.Limiter({ max: 25, windowMs: 30 * 60000, lockMs: 15 * 60000 }), ipLimiter = new A.Limiter({ max: 20, lockMs: 5 * 60000 });
  const ipOf = req => A.clientIp(req);
  const isLocal = req => A.isLocalOnly(req);
  const secureReq = req => String(req.headers['x-forwarded-proto'] || '').toLowerCase() === 'https';

  function pruneSessions() { const now = Date.now(); let ch = false; for (const [k, v] of Object.entries(store.sessions)) if (v.exp < now) { delete store.sessions[k]; ch = true; } if (ch) save(); }
  function revoke(employeeId) { let ch = false; for (const [k, v] of Object.entries(store.sessions)) if (v.employeeId === employeeId) { delete store.sessions[k]; ch = true; } if (ch) save(); }
  const nameOf = (data, id) => { const e = (data.employees || []).find(x => x.id === id); return e ? String(e.name || e.fullName || id) : id; };

  function userFrom(req) {
    const keyHdr = process.env.NARA_MANAGER_KEY;
    if (keyHdr && A.safeEq(req.headers['x-nara-manager-key'] || '', keyHdr)) return { id: 'manager-key', name: 'Manager key', role: 'OWNER' };
    const tok = A.parseCookies(req.headers.cookie)[COOKIE];
    if (!tok) return null;
    const s = store.sessions[A.tokenHash(tok)];
    if (!s || s.exp < Date.now()) return null;
    const acc = store.accounts[s.employeeId];
    if (!acc || acc.active === false) return null;
    return { id: s.employeeId, name: s.name, role: acc.role, customers: acc.role === 'OWNER' || acc.customers === true, canDelete: acc.role === 'OWNER' || acc.canDelete === true };
  }
  function serviceOk(req) {
    const key = process.env.NARA_SERVICE_KEY;
    if (key) return A.safeEq(req.headers['x-nara-service-key'] || '', key);
    return isLocal(req);
  }
  const cookieHeader = (req, value, maxAge) => `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secureReq(req) ? '; Secure' : ''}`;
  function replyC(res, status, data, cookie) {
    const body = JSON.stringify(data);
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store', ...(cookie ? { 'Set-Cookie': cookie } : {}) });
    res.end(body);
  }
  // Body > limit → 413, kaputtes JSON → 400 'Bad request.' (ohne Exception-Text): body-reader.js; Handler-Fehler wie bisher
  function readJson(req, res, limit, handler) {
    readBody(req, res, limit, reply).then(b => {
      if (b === undefined) return;
      try { handler(b); } catch (e) { console.error('[NARA][AUTH] Handler-Fehler', req.method, String(req.url || '').slice(0, 80), e && e.message); reply(res, 400, { error: e.message || 'Bad request.' }); }
    });
  }
  const activeManagers = () => Object.entries(store.accounts).filter(([, a]) => a.active !== false && A.MANAGERS.includes(a.role) && a.pin);

  function startSession(req, res, employeeId, name, role) {
    pruneSessions();
    const tok = A.newToken();
    store.sessions[A.tokenHash(tok)] = { employeeId, name, exp: Date.now() + SESSION_MS };
    save();
    replyC(res, 200, { ok: true, user: { id: employeeId, name, role, customers: role === 'OWNER' || store.accounts[employeeId]?.customers === true, canDelete: role === 'OWNER' || store.accounts[employeeId]?.canDelete === true } }, cookieHeader(req, tok, SESSION_MS / 1000));
  }

  // يرجع true إذا الطلب انتهى (مرفوض أو endpoint دخول)
  function gate(req, res, url) {
    if (!url.pathname.startsWith('/api/')) return false;
    if (req.method === 'OPTIONS') return false;
    req.naraUser = userFrom(req);
    // حماية CSRF: الطلبات المغيِّرة من متصفح لازم تيجي من نفس الـhost
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.headers.origin) {
      try { if (new URL(req.headers.origin).host !== req.headers.host) { reply(res, 403, { error: 'Cross-origin request blocked.', code: 'FORBIDDEN' }); return true; } } catch { reply(res, 403, { error: 'Bad origin.', code: 'FORBIDDEN' }); return true; }
    }
    if (url.pathname.startsWith('/api/auth/') && authRoutes(req, res, url)) return true;
    const access = A.policyFor(req.method, url.pathname);
    if (access === 'public') return false;
    if (access === 'service') {
      if (serviceOk(req) || (req.naraUser && A.MANAGERS.includes(req.naraUser.role))) return false;
      reply(res, 401, { error: 'Service access required.', code: 'AUTH_REQUIRED' }); return true;
    }
    if (!req.naraUser) { reply(res, 401, { error: 'Anmeldung erforderlich.', code: 'AUTH_REQUIRED' }); return true; }
    if (!A.allowed(access, req.naraUser.role)) { reply(res, 403, { error: 'Keine Berechtigung.', code: 'FORBIDDEN' }); return true; }
    return false;
  }

  function authRoutes(req, res, url) {
    const p = url.pathname, m = req.method;
    if (p === '/api/auth/me' && m === 'GET') { replyC(res, 200, { ok: true, user: req.naraUser || null, setupNeeded: activeManagers().length === 0 }); return true; }
    if (p === '/api/auth/employees' && m === 'GET') {
      const data = readAdminData();
      // Über den Tunnel (Proxy-Header) nur Fahrer zeigen und nie "setupNeeded" verraten; Geschäfts-PC/WLAN sehen alle wie bisher.
      const tunnel = A.viaProxy(req);
      // Kasse-Host: nach bestandener Cloudflare-Access-/Mail-Prüfung (kasseGate ok) alle aktiven Konten zeigen; die PIN bleibt Pflicht.
      const kasseOk = (() => { try { const K = require('./kasse-gate.js'), g = K.kasseGate(req), h = K.hubGate(req); return !!((g.gated && g.ok) || (h.gated && h.ok)); } catch { return false; } })();
      const list = Object.entries(store.accounts).filter(([, a]) => a.active !== false && a.pin && (!tunnel || kasseOk || A.normalizeRole(a.role) === 'DRIVER')).map(([id, a]) => ({ id, name: nameOf(data, id), role: a.role }));
      replyC(res, 200, { ok: true, employees: list, setupNeeded: tunnel ? false : activeManagers().length === 0 }); return true;
    }
    if (p === '/api/auth/logout' && m === 'POST') {
      const tok = A.parseCookies(req.headers.cookie)[COOKIE];
      if (tok) { delete store.sessions[A.tokenHash(tok)]; save(); }
      replyC(res, 200, { ok: true }, cookieHeader(req, '', 0)); return true;
    }
    if (p === '/api/auth/login' && m === 'POST') {
      readJson(req, res, 2000, b => {
        const id = String(b.employeeId || ''), ip = 'ip:' + ipOf(req), ak = 'acct:' + id, aik = 'acctip:' + id + '|' + ipOf(req);
        const c1 = acctLimiter.check(ak), c2 = ipLimiter.check(ip), c3 = acctIpLimiter.check(aik);
        if (!c1.ok || !c2.ok || !c3.ok) { const s = Math.ceil(Math.max(c1.retryMs || 0, c2.retryMs || 0, c3.retryMs || 0) / 1000); return replyC(res, 429, { error: `Zu viele Versuche. Bitte in ${s} s erneut.`, code: 'LOCKED', retrySeconds: s }); }
        const acc = store.accounts[id];
        const ok = acc && acc.active !== false && acc.pin && A.verifyPin(b.pin, acc.pin);
        if (!ok) { if (!acc) A.verifyPin('0', { salt: 'ab', hash: 'cd' }); acctLimiter.fail(ak); ipLimiter.fail(ip); acctIpLimiter.fail(aik); return replyC(res, 401, { error: 'PIN falsch.', code: 'BAD_PIN' }); }
        acctLimiter.success(ak); ipLimiter.success(ip); acctIpLimiter.success(aik);
        startSession(req, res, id, nameOf(readAdminData(), id), acc.role);
      });
      return true;
    }
    if (p === '/api/auth/bootstrap' && m === 'POST') {
      readJson(req, res, 2000, b => {
        if (activeManagers().length) return reply(res, 409, { error: 'Es gibt bereits einen Manager.', code: 'ALREADY_SETUP' });
        const keyOk = process.env.NARA_MANAGER_KEY && A.safeEq(req.headers['x-nara-manager-key'] || '', process.env.NARA_MANAGER_KEY);
        if (!keyOk && !isLocal(req)) return reply(res, 403, { error: 'Ersteinrichtung nur am Geschäfts-PC.', code: 'FORBIDDEN' });
        const name = String(b.name || '').trim(), err = !name ? 'Name fehlt.' : A.validatePin('OWNER', b.pin);
        if (err) return reply(res, 422, { error: err });
        const data = readAdminData(), id = adminId('employee'), now = new Date().toISOString();
        data.employees.push({ id, name, role: 'OWNER', active: true, permissions: [], qrToken: adminId('qr'), hourlyRateCents: null, monthlySalaryCents: null, contractType: 'HOURLY', internalProfileEnabled: true, officialProfileEnabled: false, workforceType: 'INTERNAL', breakMinutes: 0, overtimeMultiplier: 1.25, dailyDeductionCents: 0, currency: 'EUR', createdAt: now, updatedAt: now });
        writeAdminData(data);
        store.accounts[id] = { role: 'OWNER', active: true, pin: A.hashPin(b.pin) };
        save();
        plogRec(req, [{ user: name || 'bootstrap', entity: 'account:' + id + ' ' + (name || ''), field: '(angelegt)', before: null, after: { role: 'OWNER', active: true }, note: 'bootstrap' }]);
        startSession(req, res, id, name, 'OWNER');
      });
      return true;
    }
    // ───── إدارة الفريق (المدير فقط — policyFor بتفرضها لكن نتحقق هون كمان) ─────
    // ───── دعوة سائق: رابط لمرة وحدة 24 ساعة، الدور سائق فقط ─────
    const inviteKey = t => 'inv:' + A.tokenHash(String(t || ''));
    const liveInvite = t => { const v = store.invites[A.tokenHash(String(t || ''))]; return v && !v.used && v.exp > Date.now() ? v : null; };
    if (p === '/api/auth/invite-check' && m === 'GET') {
      const ip = 'ipj:' + ipOf(req), c = ipLimiter.check(ip); if (!c.ok) { replyC(res, 429, { error: 'Zu viele Versuche.', code: 'LOCKED' }); return true; }
      const ok = !!liveInvite(url.searchParams.get('t')); if (!ok) ipLimiter.fail(ip);
      replyC(res, ok ? 200 : 410, ok ? { ok: true } : { error: 'Einladung ungültig oder abgelaufen.', code: 'INVITE_INVALID' }); return true;
    }
    if (p === '/api/auth/join' && m === 'POST') {
      readJson(req, res, 2000, b => {
        const ip = 'ipj:' + ipOf(req), c = ipLimiter.check(ip); if (!c.ok) return replyC(res, 429, { error: 'Zu viele Versuche.', code: 'LOCKED' });
        const inv = liveInvite(b.token); if (!inv) { ipLimiter.fail(ip); return replyC(res, 410, { error: 'Einladung ungültig oder abgelaufen.', code: 'INVITE_INVALID' }); }
        const name = String(b.name || '').trim().slice(0, 60); if (!name) return reply(res, 422, { error: 'Name fehlt.' });
        const err = A.validatePin('DRIVER', b.pin); if (err) return reply(res, 422, { error: err });
        const data = readAdminData(), now = new Date().toISOString();
        if ((data.employees || []).some(e => String(e.name || '').trim().toLowerCase() === name.toLowerCase())) return reply(res, 409, { error: 'Dieser Name existiert schon. Bitte Nachnamen/Zusatz ergänzen.' });
        const id = adminId('employee');
        data.employees.push({ id, name, role: 'DRIVER', active: true, permissions: [], qrToken: adminId('qr'), hourlyRateCents: null, monthlySalaryCents: null, contractType: 'HOURLY', internalProfileEnabled: true, officialProfileEnabled: false, workforceType: 'INTERNAL', breakMinutes: 0, overtimeMultiplier: 1.25, dailyDeductionCents: 0, currency: 'EUR', createdAt: now, updatedAt: now });
        writeAdminData(data);
        inv.used = true; inv.usedBy = id; inv.usedAt = now;
        store.accounts[id] = { role: 'DRIVER', active: true, pin: A.hashPin(b.pin) };
        save();
        plogRec(req, [{ user: name || 'join', entity: 'account:' + id + ' ' + (name || ''), field: '(angelegt)', before: null, after: { role: 'DRIVER', active: true }, note: 'invite-join' }]);
        startSession(req, res, id, name, 'DRIVER');
      });
      return true;
    }
    const isMgr = req.naraUser && A.MANAGERS.includes(req.naraUser.role);
    if (/^\/api\/auth\/(team|set-pin|staff|staff\/delete|invite)$/.test(p)) {
      if (!req.naraUser) { reply(res, 401, { error: 'Anmeldung erforderlich.', code: 'AUTH_REQUIRED' }); return true; }
      if (!isMgr) { reply(res, 403, { error: 'Keine Berechtigung.', code: 'FORBIDDEN' }); return true; }
    }
    if (p === '/api/auth/invite' && m === 'POST') {
      const tok = A.newToken(), exp = Date.now() + 24 * 3600 * 1000;
      for (const [k, v] of Object.entries(store.invites)) if (v.exp < Date.now() - 86400000) delete store.invites[k];
      store.invites[A.tokenHash(tok)] = { exp, by: req.naraUser.id, used: false };
      save();
      const base = String(process.env.NARA_PUBLIC_URL || '').replace(/\/+$/, '') || (secureReq(req) ? 'https://' : 'http://') + String(req.headers.host || '');
      replyC(res, 200, { ok: true, url: base + '/join.html?t=' + encodeURIComponent(tok), expiresAt: new Date(exp).toISOString() }); return true;
    }
    if (p === '/api/auth/team' && m === 'GET') {
      const data = readAdminData();
      const ids = new Set([...(data.employees || []).filter(e => !e.archivedAt).map(e => e.id), ...Object.keys(store.accounts)]);
      const team = [...ids].map(id => { const a = store.accounts[id]; const e = (data.employees || []).find(x => x.id === id); return { id, name: nameOf(data, id), role: a?.role || null, active: a ? a.active !== false : false, hasPin: !!a?.pin, customers: a?.role === 'OWNER' || a?.customers === true, canDelete: a?.role === 'OWNER' || a?.canDelete === true, employeeActive: e ? e.active !== false : false, empRole: e ? A.normalizeRole(e.role) : null }; });
      replyC(res, 200, { ok: true, team, roles: A.ROLES, me: { owner: req.naraUser.role === 'OWNER', canDelete: !!req.naraUser.canDelete, canRestoreOwner: req.naraUser.role === 'MANAGER' && !Object.values(store.accounts).some(a => a.role === 'OWNER' && a.active !== false) && isLocal(req) } }); return true;
    }
    if (p === '/api/auth/staff/delete' && m === 'POST') {
      readJson(req, res, 2000, b => {
        if (!req.naraUser.canDelete) return reply(res, 403, { error: 'Löschen darf nur der Inhaber oder wer die Berechtigung vom Inhaber bekommt.', code: 'FORBIDDEN' });
        const id = String(b.id || ''), acc = store.accounts[id], data = readAdminData();
        const emp = (data.employees || []).find(e => e.id === id);
        if (!acc && !emp) return reply(res, 404, { error: 'Mitarbeiter nicht gefunden.' });
        if (id === req.naraUser.id) return reply(res, 409, { error: 'Du kannst dein eigenes Konto nicht löschen.', code: 'SELF' });
        if (acc?.role === 'OWNER' && req.naraUser.role !== 'OWNER') return reply(res, 403, { error: 'Nur der Inhaber löscht Inhaber-Konten.', code: 'FORBIDDEN' });
        if (acc && A.MANAGERS.includes(acc.role) && acc.active !== false && acc.pin && activeManagers().filter(([k]) => k !== id).length === 0)
          return reply(res, 409, { error: 'Der letzte Manager kann nicht gelöscht werden.' });
        if (acc?.role === 'OWNER' && acc.active !== false && !Object.entries(store.accounts).some(([k, a]) => k !== id && a.role === 'OWNER' && a.active !== false))
          return reply(res, 409, { error: 'Der letzte Inhaber kann nicht gelöscht werden.' });
        const now = new Date().toISOString();
        delete store.accounts[id]; revoke(id); save();
        // Mitarbeiter-Datensatz bleibt (Schichten/Touren/Buchhaltung) - nur archiviert und aus Listen ausgeblendet
        if (emp) { emp.active = false; emp.archivedAt = now; emp.updatedAt = now; }
        data.auditEvents ??= []; data.auditEvents.push({ id: adminId('audit'), type: 'STAFF_DELETED', createdAt: now, details: { by: req.naraUser.name || req.naraUser.id, employeeId: id, name: nameOf(data, id), role: acc?.role || null } });
        writeAdminData(data);
        plogRec(req, [{ entity: 'account:' + id + ' ' + nameOf(data, id), field: '(gelöscht)', before: { role: acc?.role || null }, after: null }]);
        replyC(res, 200, { ok: true, id });
      });
      return true;
    }
    if (p === '/api/auth/set-pin' && m === 'POST') {
      readJson(req, res, 2000, b => {
        const id = String(b.employeeId || ''), acc = store.accounts[id];
        if (!acc) return reply(res, 404, { error: 'Konto nicht gefunden.' });
        if (A.MANAGERS.includes(acc.role) && req.naraUser.role !== 'OWNER' && req.naraUser.id !== id) return reply(res, 403, { error: 'Nur der Inhaber ändert Manager-PINs.', code: 'FORBIDDEN' });
        const err = A.validatePin(acc.role, b.pin); if (err) return reply(res, 422, { error: err });
        acc.pin = A.hashPin(b.pin); save(); revoke(id);
        plogRec(req, [{ entity: 'account:' + id + ' ' + nameOf(readAdminData(), id), field: 'pin', before: '***', after: '***' }]);
        replyC(res, 200, { ok: true });
      });
      return true;
    }
    if (p === '/api/auth/restore-owner' && m === 'POST') {
      // استرجاع صلاحية "صاحب المحل": بس إذا ما في ولا صاحب مفعّل، ومن جهاز المحل، ومن حساب مدير مسجّل دخول
      const hasOwner = Object.values(store.accounts).some(a => a.role === 'OWNER' && a.active !== false);
      if (hasOwner) return reply(res, 409, { error: 'Es gibt bereits einen Inhaber.', code: 'OWNER_EXISTS' });
      const me = req.naraUser, acc = me && store.accounts[me.id];
      // رفض بسبب الصلاحية/المكان: منسجّله بسجل التدقيق (محاولة ثانوية، فشلها ما بيغيّر الرد)
      const deny = (error, reason) => {
        try {
          const data = readAdminData(), now = new Date().toISOString();
          (data.auditEvents ||= []).push({ id: adminId('audit'), type: 'OWNER_RESTORE_DENIED', entityId: (me && me.id) || 'unknown', createdAt: now, details: { reason, role: (me && me.role) || null } });
          writeAdminData(data);
        } catch (e3) { console.error('[NARA][RESTORE_OWNER_DENIED_AUDIT]', e3 && e3.message || e3); }
        return reply(res, 403, { error, code: 'FORBIDDEN' });
      };
      if (!isLocal(req)) return deny('Nur am Geschäfts-PC.', 'NOT_LOCAL');
      if (!acc || acc.role !== 'MANAGER' || acc.active === false || !acc.pin) return deny('Nur ein angemeldeter Manager kann die Inhaber-Rolle zurückholen.', 'NOT_MANAGER');
      try {
        acc.role = 'OWNER'; save(); // الصلاحية الفعلية بتنحفظ أول
        plogRec(req, [{ entity: 'account:' + me.id + ' ' + (me.name || ''), field: 'role', before: 'MANAGER', after: 'OWNER', note: 'restore-owner' }]);
        try { // تحديث سجل الموظف + سجل التدقيق: محاولة ثانوية، فشلها ما بيمنع الصلاحية
          const data = readAdminData(), emp = (data.employees || []).find(e => e.id === me.id), now = new Date().toISOString();
          if (emp) { emp.role = 'OWNER'; emp.updatedAt = now; }
          (data.auditEvents ||= []).push({ id: adminId('audit'), type: 'OWNER_RESTORED', entityId: me.id, createdAt: now, details: { name: nameOf(data, me.id) } });
          writeAdminData(data);
        } catch (e2) { console.error('[NARA][RESTORE_OWNER_ADMIN_DATA]', e2 && e2.message || e2); }
        replyC(res, 200, { ok: true, role: 'OWNER' }); return true;
      } catch (e) { console.error('[NARA][RESTORE_OWNER]', e && e.stack || e); return reply(res, 500, { error: 'Fehler: ' + String(e && e.message || e), code: 'RESTORE_FAILED' }); }
    }
    if (p === '/api/auth/staff' && m === 'POST') {
      readJson(req, res, 5000, b => {
        const role = A.normalizeRole(b.role); if (!role) return reply(res, 422, { error: 'Rolle ungültig.' });
        if ((role === 'OWNER' || (store.accounts[b.id]?.role === 'OWNER')) && req.naraUser.role !== 'OWNER') return reply(res, 403, { error: 'Nur der Inhaber verwaltet Inhaber-Konten.', code: 'FORBIDDEN' });
        // gleiche Regel wie /api/auth/set-pin: ein Manager ändert nicht das Konto (PIN, Rolle, aktiv) eines ANDEREN Managers — nur der Inhaber
        if (b.id && store.accounts[b.id] && A.MANAGERS.includes(store.accounts[b.id].role) && req.naraUser.role !== 'OWNER' && req.naraUser.id !== b.id) return reply(res, 403, { error: 'Nur der Inhaber ändert Manager-Konten.', code: 'FORBIDDEN' });
        const prevO = store.accounts[b.id];
        if (prevO && prevO.role === 'OWNER' && prevO.active !== false && (b.active === false || role !== 'OWNER') && !Object.entries(store.accounts).some(([k, x]) => k !== b.id && x.role === 'OWNER' && x.active !== false))
          return reply(res, 409, { error: 'Der letzte Inhaber kann nicht herabgestuft oder deaktiviert werden.', code: 'LAST_OWNER' });
        const data = readAdminData(), now = new Date().toISOString();
        let id = String(b.id || ''), emp = id ? data.employees.find(e => e.id === id) : null;
        if (id && !emp) return reply(res, 404, { error: 'Mitarbeiter nicht gefunden.' });
        const name = String(b.name || emp?.name || '').trim(); if (!name) return reply(res, 422, { error: 'Name fehlt.' });
        const active = b.active !== false, prev = store.accounts[id];
        if (prev && A.MANAGERS.includes(prev.role) && prev.active !== false && (!active || !A.MANAGERS.includes(role)) && activeManagers().filter(([k]) => k !== id).length === 0)
          return reply(res, 409, { error: 'Der letzte Manager kann nicht deaktiviert oder herabgestuft werden.' });
        if (!prev && !b.pin) return reply(res, 422, { error: 'Neues Konto braucht eine PIN.' });
        if (b.pin) { const err = A.validatePin(role, b.pin); if (err) return reply(res, 422, { error: err }); }
        else if (prev?.pin && String(prev.pin.salt)) { const need = ({ OWNER: 6, MANAGER: 6, ACCOUNTANT: 6 })[role]; if (need && !(A.MANAGERS.includes(prev.role) || prev.role === 'ACCOUNTANT')) return reply(res, 422, { error: `Für ${role} bitte neue PIN (mind. ${need} Ziffern) setzen.` }); }
        const plPrevEmp = emp ? { name: emp.name, role: emp.role, active: emp.active !== false } : null;
        if (!emp) { id = adminId('employee'); emp = { id, name, role, active, permissions: [], qrToken: adminId('qr'), hourlyRateCents: null, monthlySalaryCents: null, contractType: 'HOURLY', internalProfileEnabled: true, officialProfileEnabled: false, workforceType: 'INTERNAL', breakMinutes: 0, overtimeMultiplier: 1.25, dailyDeductionCents: 0, currency: 'EUR', createdAt: now, updatedAt: now }; data.employees.push(emp); }
        else { emp.name = name; emp.role = role; emp.active = active; emp.updatedAt = now; }
        writeAdminData(data);
        const custGrant = req.naraUser.role === 'OWNER' && b.customers !== undefined ? b.customers === true : prev?.customers === true;
        const delGrant = req.naraUser.role === 'OWNER' && b.canDelete !== undefined ? b.canDelete === true : prev?.canDelete === true;
        store.accounts[id] = { role, active, pin: b.pin ? A.hashPin(b.pin) : prev?.pin, ...(custGrant ? { customers: true } : {}), ...(delGrant && role !== 'OWNER' ? { canDelete: true } : {}) };
        if (b.pin || !active || (prev && prev.role !== role)) revoke(id);
        save();
        {
          const ent = 'account:' + id + ' ' + name, now2 = store.accounts[id], pl = [];
          if (!plPrevEmp && !prev) pl.push({ entity: ent, field: '(angelegt)', before: null, after: { name, role, active } });
          else {
            if (plPrevEmp && plPrevEmp.name !== name) pl.push({ entity: ent, field: 'name', before: plPrevEmp.name, after: name });
            if ((prev ? prev.role : plPrevEmp && plPrevEmp.role) !== role) pl.push({ entity: ent, field: 'role', before: prev ? prev.role : plPrevEmp && plPrevEmp.role, after: role });
            if ((prev ? prev.active !== false : plPrevEmp && plPrevEmp.active) !== active) pl.push({ entity: ent, field: 'active', before: prev ? prev.active !== false : plPrevEmp && plPrevEmp.active, after: active });
            if ((prev && prev.customers === true) !== (now2.customers === true)) pl.push({ entity: ent, field: 'customers', before: prev && prev.customers === true, after: now2.customers === true });
            if ((prev && prev.canDelete === true) !== (now2.canDelete === true)) pl.push({ entity: ent, field: 'canDelete', before: prev && prev.canDelete === true, after: now2.canDelete === true });
          }
          if (b.pin) pl.push({ entity: ent, field: 'pin', before: prev && prev.pin ? '***' : null, after: '***' });
          plogRec(req, pl);
        }
        replyC(res, 200, { ok: true, id });
      });
      return true;
    }
    return false;
  }

  const NAV_SKIP = new Set(['driver.html', 'delivery.html', 'nara-app.html', 'join.html', 'pay.html']);

  // Gemeinsames Aussehen + Seitenübergänge (flamo-ui.css / flamo-ui.js).
  // UI_SKIP: Fahrerseiten laufen über den Tunnel mit fester Pfadliste (tunnel/config.example.yml) → keine Zusatzdateien.
  // UI_OWN: Seiten mit eigener Farbwelt (dunkle Küche, Kasse, Comic-Anleitungen) → nur Übergänge, keine gemeinsamen Farben.
  const UI_SKIP = new Set(['driver.html', 'delivery.html', 'join.html', 'pay.html']);
  const UI_OWN = new Set(['kasse.html', 'kitchen.html', 'anleitung.html', 'menu-anleitung.html']);

  // شاشة الدخول بتنحقن بالصفحات المحمية
  function inject(pathname, html) {
    const name = pathname.replace(/^\//, '');
    const roles = A.PAGE_ROLES[name];
    if (!roles) return html;
    if (!UI_SKIP.has(name)) html = injectUi(name, html);
    let v = '0'; try { v = String(Math.floor(fs.statSync(path.join(__dirname, 'nara-auth.js')).mtimeMs)); } catch {}
    let tag = `<script src="/nara-auth.js?v=${v}" data-roles="${roles.join(',')}"></script>`;
    // Flamo-Navigation (Seitenleiste, Zurück, Suche) — überall außer Fahrer-/Kundenseiten mit eigener Oberfläche
    if (!NAV_SKIP.has(name)) {
      const ver = f => { try { return String(Math.floor(fs.statSync(path.join(__dirname, f)).mtimeMs)); } catch { return '0'; } };
      const map = JSON.stringify(A.PAGE_ROLES).replace(/"/g, '&quot;');
      // blocking="render": erst zeichnen, wenn die Leiste steht → kein Springen beim Seitenwechsel
      tag += `<link rel="stylesheet" href="/flamo-nav.css?v=${ver('flamo-nav.css')}"><script src="/flamo-nav.js?v=${ver('flamo-nav.js')}" data-roles-map="${map}" defer blocking="render"></script>`;
    }
    return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, m => m + tag) : tag + html;
  }
  // flamo-ui.css kommt ans Ende von <head> (muss die alten Seitenfarben überschreiben), flamo-ui.js davor.
  function injectUi(name, html) {
    const ver = f => { try { return String(Math.floor(fs.statSync(path.join(__dirname, f)).mtimeMs)); } catch { return '0'; } };
    const attrs = ` data-page="${name.replace(/\.html$/, '')}" data-ui="${UI_OWN.has(name) ? 'own' : 'std'}"`;
    const run = bootVersion(); // offene Seiten vergleichen das mit /api/health und laden sich nach einem Update neu
    const tag = `<script src="/flamo-ui.js?v=${ver('flamo-ui.js')}"${run ? ` data-v="${run}"` : ''}></script><link rel="stylesheet" href="/flamo-ui.css?v=${ver('flamo-ui.css')}">`;
    html = html.replace(/<html\b/i, m => m + attrs);
    return /<\/head>/i.test(html) ? html.replace(/<\/head>/i, m => tag + m) : tag + html;
  }

  // Limiter-Maps aufräumen (server.js ruft das alle 10 min auf); gibt die Anzahl gelöschter Einträge zurück
  const prune = (now = Date.now()) => acctIpLimiter.prune(now) + acctLimiter.prune(now) + ipLimiter.prune(now);
  return { gate, inject, userFrom, prune, _store: () => store };
}
module.exports = { create, COOKIE };
