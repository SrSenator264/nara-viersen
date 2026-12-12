'use strict';
// system-update.js — "حدّث النظام" (للمالك): النسخة الحالية، هل في جديد على GitHub، وإطلاق مهمة Flamo-Update.
// الـ git pull وإعادة تشغيل السيرفر بيصيروا بسكربت Flamo-Update.ps1 (مهمة مجدولة)، مو من داخل السيرفر.
const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');
const { execFile, spawn } = require('node:child_process');

const REPO = 'SrSenator264/nara-viersen';
const TASK = 'Flamo-Update';
// GitHub erlaubt ohne Anmeldung 60 Abfragen pro Stunde: Erfolg 3 min merken, Fehler 2 min (letzte bekannte Antwort bleibt).
const REMOTE_OK_MS = 3 * 60000, REMOTE_FAIL_MS = 2 * 60000;
let remoteCache = { until: 0, val: null, busy: null };

function currentSha(root) {
  try {
    const git = path.join(root, '.git');
    const head = fs.readFileSync(path.join(git, 'HEAD'), 'utf8').trim();
    if (!head.startsWith('ref:')) return /^[0-9a-f]{40}$/.test(head) ? head : null;
    const ref = head.slice(4).trim();
    try { const s = fs.readFileSync(path.join(git, ref), 'utf8').trim(); if (/^[0-9a-f]{40}$/.test(s)) return s; } catch { /* packed */ }
    for (const line of fs.readFileSync(path.join(git, 'packed-refs'), 'utf8').split(/\r?\n/)) {
      const m = line.match(/^([0-9a-f]{40}) (.+)$/); if (m && m[2] === ref) return m[1];
    }
  } catch { /* kein .git */ }
  return null;
}

// Version, mit der DIESER Prozess gestartet ist. Die Dateien auf der Platte können schon neuer sein (Pull ohne Neustart).
const BOOT_SHA = currentSha(__dirname);
const bootVersion = () => (BOOT_SHA ? BOOT_SHA.slice(0, 12) : null);

function latestRemote(ask = askGithub, now = Date.now()) {
  if (now < remoteCache.until) return Promise.resolve(remoteCache.val);
  if (remoteCache.busy) return remoteCache.busy;
  remoteCache.busy = ask().catch(() => null).then(v => {
    remoteCache = { until: now + (v ? REMOTE_OK_MS : REMOTE_FAIL_MS), val: v || remoteCache.val, busy: null };
    return remoteCache.val;
  });
  return remoteCache.busy;
}
function askGithub() {
  return new Promise(resolve => {
    const req = https.get({ host: 'api.github.com', path: `/repos/${REPO}/commits/main`, headers: { 'User-Agent': 'flamo-update', Accept: 'application/vnd.github+json' }, timeout: 6000 }, res => {
      let b = ''; res.on('data', c => { b += c; if (b.length > 200000) req.destroy(); });
      res.on('end', () => {
        try { const j = JSON.parse(b); const v = j && j.sha ? { sha: j.sha, message: String((j.commit && j.commit.message) || '').split('\n')[0].slice(0, 160), date: j.commit && j.commit.committer && j.commit.committer.date } : null; resolve(v); }
        catch { resolve(null); }
      });
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(null));
  });
}

const readLogJson = (root, name) => { try { return JSON.parse(fs.readFileSync(path.join(root, 'logs', name), 'utf8').replace(/^﻿/, '')); } catch { return null; } };
const readLast = root => readLogJson(root, 'update-status.json');
const isRunning = last => !!last && last.state === 'RUNNING' && Date.now() - Date.parse(last.time || 0) < 5 * 60000;
const SHA = /^[0-9a-f]{40}$/;
const MODES = ['update', 'rollback', 'test'];

// نفس قاعدة Flamo-Update.ps1: النسخة اللي قبل آخر تحديث ناجح وصّلنا للنسخة الحالية
function rollbackTarget(history, cur) {
  if (!cur || !Array.isArray(history)) return null;
  const h = history.find(x => x && x.ok === true && x.mode === 'update' && x.to === cur && SHA.test(String(x.from || '')) && x.from !== cur);
  return h ? h.from : null;
}

// laufend = Version des Prozesses, disk = Dateien. Ungleich → Neustart fehlt, auch wenn GitHub nichts Neueres hat.
function versions(disk, boot, remote) {
  const current = boot || disk;
  return { current, disk, stale: !!(boot && disk && boot !== disk), behind: !!(current && remote && remote.sha !== current) };
}

async function status(root) {
  const cur = currentSha(root), remote = await latestRemote(), last = readLast(root);
  const history = readLogJson(root, 'update-history.json'), blocked = readLogJson(root, 'update-blocked.json');
  const list = Array.isArray(history) ? history.slice(0, 8) : [];
  const isBlocked = !!(remote && blocked && blocked.sha === remote.sha);
  return { ...versions(cur, BOOT_SHA, remote), remote, blocked: isBlocked ? { sha: blocked.sha, reason: String(blocked.reason || '').slice(0, 200), time: blocked.time } : null,
    rollbackTo: rollbackTarget(history, cur), history: list, running: isRunning(last), last };
}

function start(root, mode = 'update') {
  if (!MODES.includes(mode)) return Promise.reject(new Error('Unbekannter Modus.'));
  const last = readLast(root);
  if (isRunning(last)) return Promise.reject(new Error('التحديث شغّال هلأ، استنى دقيقة.'));
  if (mode === 'rollback' && !rollbackTarget(readLogJson(root, 'update-history.json'), currentSha(root))) return Promise.reject(new Error('ما في نسخة سابقة معروفة لهالنسخة.'));
  // السكربت بيقرا الوضع من هالملف (المهمة المجدولة ما بتاخد باراميترات)
  try { fs.mkdirSync(path.join(root, 'logs'), { recursive: true }); fs.writeFileSync(path.join(root, 'logs', 'update-request.json'), JSON.stringify({ mode, at: new Date().toISOString() })); }
  catch (e) { return Promise.reject(new Error('ما قدرت أكتب طلب التحديث: ' + e.message)); }
  return new Promise((resolve, reject) => {
    execFile('schtasks', ['/Run', '/TN', TASK], { windowsHide: true, timeout: 15000 }, err => {
      if (!err) return resolve({ started: true, via: 'task', mode });
      // احتياط: شغّل السكربت مباشرة (بنفس مستخدم السيرفر)
      try {
        const ps1 = path.join(root, 'Flamo-Update.ps1');
        if (!fs.existsSync(ps1)) return reject(new Error('مهمة Flamo-Update مو موجودة. شغّل Flamo-Update-Einrichten.cmd مرة وحدة على كمبيوتر المحل.'));
        const p = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps1], { cwd: root, detached: true, stdio: 'ignore', windowsHide: true });
        p.on('error', () => {}); p.unref();
        resolve({ started: true, via: 'direct', mode });
      } catch (e) { reject(new Error('ما قدرت أبدأ التحديث: ' + e.message)); }
    });
  });
}

module.exports = { status, start, currentSha, rollbackTarget, versions, bootVersion, latestRemote, MODES };
