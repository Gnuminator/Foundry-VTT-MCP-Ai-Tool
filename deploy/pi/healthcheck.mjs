// Container health checks for the Pi stack (deploy/pi/compose.yml). Exit 0 = healthy, 1 = not.
//   node healthcheck.mjs http <url>        any 2xx within 5 s (Foundry /api/status, dashboard /api/health)
//   node healthcheck.mjs control <port>    the bridge's control port answers a JSON-lines ping on loopback
//   node healthcheck.mjs link <port>       the bridge reports the Foundry module's socket connected (Assistant GM)
//   node healthcheck.mjs process <text>    a running process whose command line contains <text> (the Assistant GM)
//   node healthcheck.mjs bot <text>        the Discord bot's /status answers and it is logged in (port from its env), else the process check
// Dependency-free so the same file runs in every image. The reason for a failure goes to stderr (docker inspect
// shows it in the health log).
import { readdirSync, readFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';

const TIMEOUT_MS = 5000;

// A refused connection on Node 24 is an AggregateError with an empty message but a code.
const reasonOf = e => e.code || e.message || String(e);

export function httpOk(url) {
  return new Promise(resolve => {
    const req = http.get(url, { timeout: TIMEOUT_MS }, res => {
      res.resume();
      resolve(res.statusCode >= 200 && res.statusCode < 300 ? null : `HTTP ${res.statusCode}`);
    });
    req.on('timeout', () => {
      req.destroy();
      resolve(`no answer from ${url} in ${TIMEOUT_MS / 1000} s`);
    });
    req.on('error', e => resolve(reasonOf(e)));
  });
}

// The Discord bot's /status: 2xx and a JSON body that does not say `"loggedIn": false`. A body without the field (an older
// bot build) or not JSON counts as fine: only the bot saying it is not logged in is unhealthy. The reason carries the bot's
// own `loginError` line (a failed login, for example EAI_AGAIN), so docker inspect shows why.
export function botStatusOk(url) {
  return new Promise(resolve => {
    const req = http.get(url, { timeout: TIMEOUT_MS }, res => {
      if (res.statusCode < 200 || res.statusCode >= 300) {
        res.resume();
        resolve(`HTTP ${res.statusCode}`);
        return;
      }
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => {
        if (body.length < 65536) body += chunk;
      });
      res.on('end', () => resolve(loggedOutReason(body)));
      res.on('error', e => resolve(reasonOf(e)));
    });
    req.on('timeout', () => {
      req.destroy();
      resolve(`no answer from ${url} in ${TIMEOUT_MS / 1000} s`);
    });
    req.on('error', e => resolve(reasonOf(e)));
  });
}

// null when the status body does not say the bot is logged out.
export function loggedOutReason(body) {
  let status;
  try {
    status = JSON.parse(body);
  } catch {
    return null;
  }
  if (status === null || typeof status !== 'object' || status.loggedIn !== false) return null;
  const why =
    typeof status.loginError === 'string' && status.loginError
      ? ` (${status.loginError.slice(0, 200)})`
      : '';
  return `the bot is not logged in to Discord${why}`;
}

export function controlPing(port, host = '127.0.0.1') {
  return new Promise(resolve => {
    const socket = net.createConnection({ host, port });
    let buffer = '';
    const done = reason => {
      socket.destroy();
      resolve(reason);
    };
    socket.setTimeout(TIMEOUT_MS, () => done(`no ping answer on ${host}:${port}`));
    socket.on('connect', () => socket.write('{"id":"ping","method":"ping"}\n'));
    socket.on('data', chunk => {
      buffer += chunk.toString('utf8');
      if (!buffer.includes('\n')) return;
      done(buffer.includes('"ok":true') ? null : 'the control port answered, but not ok');
    });
    socket.on('error', e => done(reasonOf(e)));
  });
}

// The Assistant GM's link: the bridge answers link_status with the module socket connected.
export function linkConnected(port, host = '127.0.0.1') {
  return new Promise(resolve => {
    const socket = net.createConnection({ host, port });
    let buffer = '';
    const done = reason => {
      socket.destroy();
      resolve(reason);
    };
    socket.setTimeout(TIMEOUT_MS, () => done(`no link_status answer on ${host}:${port}`));
    socket.on('connect', () => socket.write('{"id":"link","method":"link_status"}\n'));
    socket.on('data', chunk => {
      buffer += chunk.toString('utf8');
      if (!buffer.includes('\n')) return;
      done(
        buffer.includes('"module":"connected"') ? null : 'the bridge has no Foundry module socket'
      );
    });
    socket.on('error', e => done(reasonOf(e)));
  });
}

export function processRunning(text, procDir = '/proc') {
  let entries;
  try {
    entries = readdirSync(procDir);
  } catch (e) {
    return `cannot read ${procDir}: ${e.message}`;
  }
  for (const pid of entries) {
    if (!/^\d+$/.test(pid) || Number(pid) === process.pid) continue;
    try {
      const cmd = readFileSync(`${procDir}/${pid}/cmdline`, 'utf8').replace(/\0/g, ' ');
      if (cmd.includes(text)) return null;
    } catch {
      // the process ended while we looked
    }
  }
  return `no process with "${text}" in its command line`;
}

// The Discord bot: when its status endpoint is on (FOUNDRY_AI_BOT_STATUS_PORT, read from the container's own env, the same
// value the bot reads), health is "the endpoint answers 2xx on /status and does not say loggedIn:false" (a bot that is up but
// not logged in to Discord is unhealthy, incident 2026-12-15); with the port unset or not a port, the endpoint
// is off and the check falls back to the process check on <text>. The host is the bot's FOUNDRY_AI_BOT_STATUS_HOST
// (default loopback; 0.0.0.0 means "any", asked on loopback).
export async function botHealthy(text, env = process.env, procDir = '/proc') {
  // The bot's own rule (parseStatusPort in packages/discord-bot/src/config.ts): empty = off, else Number() must be an integer from 1 to 65535.
  const raw = (env.FOUNDRY_AI_BOT_STATUS_PORT ?? '').trim();
  const n = raw ? Number(raw) : 0;
  if (!Number.isInteger(n) || n < 1 || n > 65535) return processRunning(text, procDir);
  const wanted = (env.FOUNDRY_AI_BOT_STATUS_HOST ?? '').trim();
  let host = '127.0.0.1';
  if (wanted === '::') host = '::1';
  else if (net.isIP(wanted) === 6) host = wanted;
  else if (net.isIP(wanted) === 4 && wanted !== '0.0.0.0') host = wanted;
  else if (net.isIP(wanted) === 0 && /^[\w.-]+$/.test(wanted)) host = wanted;
  return botStatusOk(`http://${host.includes(':') ? `[${host}]` : host}:${n}/status`);
}

export async function run(argv) {
  const [kind, arg] = argv;
  if (kind === 'bot' && arg) return botHealthy(arg);
  if (kind === 'http' && arg) return httpOk(arg);
  if (kind === 'control' && /^\d+$/.test(arg ?? '')) return controlPing(Number(arg));
  if (kind === 'link' && /^\d+$/.test(arg ?? '')) return linkConnected(Number(arg));
  if (kind === 'process' && arg) return processRunning(arg);
  return 'usage: healthcheck.mjs http <url> | control <port> | link <port> | process <text> | bot <text>';
}

if (
  import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}` ||
  process.argv[1]?.endsWith('healthcheck.mjs')
) {
  const reason = await run(process.argv.slice(2));
  if (reason) {
    process.stderr.write(`unhealthy: ${reason}\n`);
    process.exit(1);
  }
}
