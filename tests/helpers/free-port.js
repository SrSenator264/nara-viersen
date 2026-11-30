'use strict';
// Test servers used random ports from overlapping ranges (4400–4800 …). Under `npm test` two files sometimes
// got the same port: the second server died with EADDRINUSE (stdio ignored) and the startup probe happily
// talked to the OTHER test's server → bootstrap 409, then ECONNREFUSED once that server stopped.
// freePort(): a port the OS just handed out (ephemeral range, never inside the fixed random ranges).
// waitReady(): polls our own process only — if it has exited, fail at once instead of using a stranger.
const { execFileSync } = require('node:child_process');

function freePort() {
  const out = execFileSync(process.execPath, ['-e', "const s=require('net').createServer();s.listen(0,'127.0.0.1',()=>{process.stdout.write(String(s.address().port));s.close()})"], { encoding: 'utf8' });
  const port = Number(out.trim());
  if (!Number.isInteger(port) || port <= 0) throw new Error('no free port: ' + out);
  return port;
}

async function waitReady(proc, url, { timeoutMs = 30000, everyMs = 150 } = {}) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (proc.exitCode !== null || proc.signalCode !== null) throw new Error('server exited before ready (code ' + proc.exitCode + ')');
    try { await fetch(url); if (proc.exitCode === null) return; } catch { /* not up yet */ }
    await new Promise(r => setTimeout(r, everyMs));
  }
  throw new Error('server did not start');
}

module.exports = { freePort, waitReady };
