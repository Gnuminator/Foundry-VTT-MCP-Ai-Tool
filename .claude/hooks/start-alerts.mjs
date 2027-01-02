#!/usr/bin/env node
// SessionStart hook: alerts only (D-102 line 3). Silent when all is fine; otherwise at most ten
// short lines, one per alert:
//   - the main checkout's CLAUDE.md differs from the vault master (repo-docs/CLAUDE.md), and in a
//     worktree, its own CLAUDE.md differs from the master,
//   - the main checkout's (or this worktree's) .claude/settings.local.json allows a connector
//     `execute` tool without a prompt (an `__execute` or whole-connector entry in
//     permissions.allow; the Cloudflare connector),
//   - the due "Waiting on the user" items (vault Waiting.md, D-122),
//   - somebody holds the test server lock (or it cannot be read, or a queue waits on a free lock),
//   - a session-notes run was missed or paused on the usage limit (the watchdog),
//   - main CI is red: the newest finished CI run on main failed (one or two `gh` calls; silent when
//     gh is missing, offline or answers anything unexpected).
//
// The watchdog reads the recordings folder itself (FVTT_SESSIONS_DIR, else FoundrySessions in
// FVTT_DATA_DIR, else in Documents): only file names, modified times, the audit log's `event` key
// and whether notes.json has a `session` object. Recordings finished over 14 days ago are left out.
// The lock is read straight from <test env root>/lock.json (written only by
// scripts/test-env/lock.ps1). Each run also saves the plan's weekly percent from plan.json
// (scripts/dev/plan-readings.mjs) for `usage:week`.
//
// Output: JSON with `systemMessage` (shown to the user) and `additionalContext` (for Claude), or
// nothing at all. A failure inside the hook prints nothing: a start hook must never block a start.
//
// Overrides (tests and checks): START_ALERTS_REPO, START_ALERTS_VAULT, START_ALERTS_TEST_ROOT
// (and _B, _C for those servers), START_ALERTS_SESSIONS_DIR (or "off"), PROJECT_DASHBOARD_DATA
// (the plan figures' folder), START_ALERTS_MAIN_CI=off (skips the main CI check; the hook tests set it).

import { execFile } from 'node:child_process';
import {
  closeSync,
  existsSync,
  fstatSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  statSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolveRootPath } from '../../scripts/data-folder.mjs';
import { planDataDir, recordPlan } from '../../scripts/dev/plan-readings.mjs';
import { runnerFiles, runnerLivenessLine } from '../../scripts/merge-runner/liveness.mjs';

export const MAX_LINES = 10;
const NOTES_DUE_MS = 24 * 60 * 60 * 1000;
export const OLD_RECORDING_MS = 14 * NOTES_DUE_MS;
const AUDIO = /\.(ogg|oga|opus|flac|wav|mp3|m4a)$/i;
const AUDIT_TAIL_BYTES = 64 * 1024;
const LOCK_OLD_MS = 4 * 60 * 60 * 1000;
const WAITING_NOTE = path.join('Dev', 'Foundry AI Tool', 'Waiting.md');
const WAITING_LEAD_DAYS = 7;
const WAITING_SHOWN = 4;
const CI_REPO = 'Gnuminator/Foundry-VTT-MCP-Ai-Tool';
// Two gh calls at most stay under the hook's 10 s in settings.json.
const GH_TIMEOUT_MS = 2500;
const VAULT_MASTER = path.join('Dev', 'Foundry AI Tool', 'repo-docs', 'CLAUDE.md');

// A worktree belongs to the main checkout: its .git file reads "gitdir: <main>/.git/worktrees/<name>"
// (no git call). Without that file, a path under .claude/worktrees/ maps to the folder above.
export function mainCheckout(dir) {
  const git = readText(path.join(dir, '.git'));
  const g = git && /^gitdir:\s*(.+?)[\\/]\.git[\\/]worktrees[\\/][^\\/\r\n]+\s*$/m.exec(git);
  if (g) return path.resolve(dir, g[1]);
  const m = /[\\/]\.claude[\\/]worktrees[\\/]/.exec(dir);
  return m ? dir.slice(0, m.index) : dir;
}

function clip(s, n = 60) {
  const t = String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  return t.length > n ? `${t.slice(0, n - 3)}...` : t;
}

function readText(file) {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

function mtime(file) {
  try {
    return statSync(file).mtimeMs;
  } catch {
    return null;
  }
}

function normalizeDoc(text) {
  return text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\s+$/, '');
}

export function testEnvRootFor(repoRoot, env = process.env) {
  if (env.START_ALERTS_TEST_ROOT) return env.START_ALERTS_TEST_ROOT;
  try {
    const root = JSON.parse(
      readFileSync(path.join(repoRoot, 'scripts', 'test-env', 'local.json'), 'utf8')
    )?.Root;
    if (typeof root === 'string' && root) return resolveRootPath(root);
  } catch {
    // no local.json: the default
  }
  return process.platform === 'win32'
    ? resolveRootPath('C:\\FoundryTest')
    : path.join(os.homedir(), 'foundry-test');
}

// Root of test server B or C: START_ALERTS_TEST_ROOT_<name>, else none when START_ALERTS_TEST_ROOT
// is set (a test), else Root from local.<name>.json, else the default.
function testEnvRootOf(name, repoRoot, env) {
  const fromEnv = env[`START_ALERTS_TEST_ROOT_${name}`];
  if (fromEnv) return fromEnv;
  if (env.START_ALERTS_TEST_ROOT) return null;
  try {
    const root = JSON.parse(
      readFileSync(path.join(repoRoot, 'scripts', 'test-env', `local.${name}.json`), 'utf8')
    )?.Root;
    if (typeof root === 'string' && root) return resolveRootPath(root);
  } catch {
    // no local file: the default
  }
  return process.platform === 'win32'
    ? resolveRootPath(`C:\\FoundryTest${name}`)
    : path.join(os.homedir(), `foundry-test-${name.toLowerCase()}`);
}

export function testEnvRootBFor(repoRoot, env = process.env) {
  return testEnvRootOf('B', repoRoot, env);
}

export function testEnvRootCFor(repoRoot, env = process.env) {
  return testEnvRootOf('C', repoRoot, env);
}

export function vaultDirFor(env = process.env) {
  if (env.START_ALERTS_VAULT) return env.START_ALERTS_VAULT;
  if (env.PROJECT_DASHBOARD_VAULT && env.PROJECT_DASHBOARD_VAULT !== 'off')
    return env.PROJECT_DASHBOARD_VAULT;
  return env.FOUNDRY_AI_OBSIDIAN_DIR || path.join(os.homedir(), 'Documents', 'Obsidian', 'vault');
}

// --- the alerts ----------------------------------------------------------------------------

export function claudeMdAlert({ repoRoot, vaultDir }) {
  const master = path.join(vaultDir, VAULT_MASTER);
  const vaultText = readText(master);
  if (vaultText === null) return null; // no vault on this PC: nothing to compare
  const copy = path.join(repoRoot, 'CLAUDE.md');
  const repoText = readText(copy);
  if (repoText === null)
    return 'CLAUDE.md is missing in the main checkout; the planner copies it from the vault master (repo-docs/CLAUDE.md).';
  if (normalizeDoc(repoText) === normalizeDoc(vaultText)) return null;
  const newer = (mtime(master) ?? 0) > (mtime(copy) ?? 0) ? 'the vault master' : 'the repo copy';
  return `CLAUDE.md differs from the vault master (newer: ${newer}); the planner syncs them (vault repo-docs/CLAUDE.md, pull first).`;
}

// A worktree has its own copy of CLAUDE.md, made when the worktree was; the rules change in the
// vault master, so a differing copy is an old one.
export function worktreeClaudeMdAlert({ repoRoot, projectDir = repoRoot, vaultDir }) {
  if (path.resolve(projectDir) === path.resolve(repoRoot)) return null;
  const master = path.join(vaultDir, VAULT_MASTER);
  const vaultText = readText(master);
  const copyText = readText(path.join(projectDir, 'CLAUDE.md'));
  if (vaultText === null || copyText === null) return null;
  if (normalizeDoc(copyText) === normalizeDoc(vaultText)) return null;
  return `This worktree's CLAUDE.md is not the vault master's: its rules may be old. Read ${master} and follow that.`;
}

// --- a session in the main checkout ----------------------------------------------------------

// When the app cannot set up a lane's worktree it starts the session in the project folder (seen on
// Claude Desktop 18.19841.1). The hook cannot tell a lane from the planner or a read-only review
// session, so the line says who it is for; it is printed only where the session runs in the main
// checkout itself (its .git is a folder, a worktree's is a file).
export const MAIN_CHECKOUT_LINE =
  'This session is in the main checkout. A coding lane must not branch, edit or commit here: stop and tell the user the app did not make its worktree. The planner and read-only sessions may stay.';

export function mainCheckoutAlert({ repoRoot, projectDir = repoRoot }) {
  try {
    if (path.resolve(projectDir) !== path.resolve(repoRoot)) return null;
    return statSync(path.join(repoRoot, '.git')).isDirectory() ? MAIN_CHECKOUT_LINE : null;
  } catch {
    return null;
  }
}

// --- the Cloudflare allow entry ---------------------------------------------------------------

// The Cloudflare connector's `execute` tool can change the live Cloudflare setup. An entry for it
// in `permissions.allow` lets writes run without a prompt; one came back through an "always allow"
// click on 2026-11-13. Reads the main checkout's .claude/settings.local.json and, in a lane, the
// worktree's own (an "always allow" click in a lane lands there); the files are the user's and are
// never written here. It flags an entry ending in `__execute`, and a server-wide allow of a
// claude.ai connector (`mcp__<uuid>` or `mcp__<uuid>__*`, the form the Cloudflare connector has).
// It prints at most the entry's tool name, and only when it has the plain
// `mcp__<server>[__execute|__*]` shape: other entries (Bash lines can hold secrets) are never
// printed. Silent when a file is missing, unreadable, not JSON or has no such entry.
const SAFE_ENTRY = /^mcp__[A-Za-z0-9_-]+(__execute|__\*)?$/;
const CONNECTOR_WIDE =
  /^mcp__[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(__\*)?$/i;

function allowHit(dir) {
  const text = readText(path.join(dir, '.claude', 'settings.local.json'));
  if (text === null) return null;
  let allow;
  try {
    allow = JSON.parse(text)?.permissions?.allow;
  } catch {
    return null;
  }
  if (!Array.isArray(allow)) return null;
  const entries = allow.filter(e => typeof e === 'string').map(e => e.trim());
  const hits = entries.filter(e => e.endsWith('__execute') || CONNECTOR_WIDE.test(e));
  if (!hits.length) return null;
  return { name: hits.find(e => SAFE_ENTRY.test(e)) ?? null };
}

export function cloudflareAllowAlert({ repoRoot, projectDir = repoRoot }) {
  const found = [['the main checkout', repoRoot]];
  if (path.resolve(projectDir) !== path.resolve(repoRoot))
    found.push(['this worktree', projectDir]);
  const hits = found
    .map(([where, dir]) => ({ where, hit: allowHit(dir) }))
    .filter(h => h.hit !== null);
  if (!hits.length) return null;
  const name = hits.find(h => h.hit.name)?.hit.name;
  const where = hits.map(h => h.where).join(' and ');
  return `A connector execute tool may run without a prompt${name ? ` (${name})` : ''}: permissions.allow in ${where}'s .claude/settings.local.json has an entry ending in __execute or allowing the whole connector, so its writes (Cloudflare) could run unasked. Remove that entry (cloudflare-work skill).`;
}

// --- the Waiting list (vault Waiting.md) ----------------------------------------------------

// Items are "## W<id> <title>" headings (id like 6 or 12b) with "- due: YYYY-MM-DD|none" and an
// optional "- from: YYYY-MM-DD" list line. Returns [{ id, title, due, from }]; dates are strings or null.
export function parseWaiting(text) {
  const items = [];
  try {
    let cur = null;
    for (const line of String(text ?? '').split(/\r?\n/)) {
      const h = /^##\s+W(\d+[a-z]?)\s+(.+?)\s*$/i.exec(line);
      if (h) {
        cur = { id: h[1].toLowerCase(), title: h[2], due: null, from: null };
        items.push(cur);
        continue;
      }
      if (/^#{1,2}\s/.test(line)) {
        cur = null;
        continue;
      }
      const d = cur && /^\s*[-*]\s+(due|from):\s*(\d{4}-\d{2}-\d{2})\b/i.exec(line);
      if (d && !cur[d[1].toLowerCase()]) cur[d[1].toLowerCase()] = d[2];
    }
  } catch {
    return [];
  }
  return items;
}

function dayNumber(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  if (!m) return null;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isFinite(t) ? Math.round(t / 86400000) : null;
}

function idOrder(a, b) {
  const [, na, sa] = /^(\d+)(.*)$/.exec(a) || [0, 0, a];
  const [, nb, sb] = /^(\d+)(.*)$/.exec(b) || [0, 0, b];
  return Number(na) - Number(nb) || sa.localeCompare(sb);
}

export function waitingAlert({ vaultDir, now = new Date() }) {
  try {
    const text = readText(path.join(vaultDir, WAITING_NOTE));
    if (text === null) return null;
    const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000;
    const due = parseWaiting(text)
      .map(i => ({ ...i, dueDay: dayNumber(i.due), fromDay: dayNumber(i.from) }))
      .filter(
        i =>
          i.dueDay !== null &&
          today >= i.dueDay - WAITING_LEAD_DAYS &&
          (i.fromDay === null || today >= i.fromDay)
      )
      .sort((a, b) => a.dueDay - b.dueDay || idOrder(a.id, b.id));
    if (!due.length) return null;
    const shown = due.slice(0, WAITING_SHOWN).map(i => {
      const label = i.dueDay < today ? ', overdue' : i.dueDay === today ? ', today' : '';
      return `W${i.id} ${clip(i.title, 45)} (due ${i.due}${label})`;
    });
    const more = due.length > WAITING_SHOWN ? ` and ${due.length - WAITING_SHOWN} more due` : '';
    return `Waiting on the user (vault Waiting.md): ${shown.join(', ')}${more}.`;
  } catch {
    return null;
  }
}

export function readLockFile(testEnvRoot) {
  const file = path.join(testEnvRoot, 'lock.json');
  if (!existsSync(file)) return { state: 'free', queue: [] };
  const text = readText(file);
  try {
    const data = JSON.parse(String(text).replace(/^\uFEFF/, ''));
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('not an object');
    const queue = Array.isArray(data.queue) ? data.queue : [];
    if (typeof data.holder === 'string' && data.holder) return { state: 'held', ...data, queue };
    return { state: 'free', queue };
  } catch {
    return { state: 'unreadable', queue: [] };
  }
}

function age(since, nowMs) {
  const t = Date.parse(since || '');
  if (!Number.isFinite(t)) return null;
  const mins = Math.max(0, Math.round((nowMs - t) / 60000));
  return mins < 90 ? `${mins} min` : `${Math.round(mins / 60)} h`;
}

export function lockAlert(lock, now = new Date()) {
  const nowMs = now.getTime();
  const queue = Array.isArray(lock?.queue) ? lock.queue : [];
  const waiting = queue.length
    ? `; ${queue.length} queued (next: ${clip(queue[0]?.holder, 40)})`
    : '';
  if (lock?.state === 'unreadable')
    return 'Test server lock: lock.json cannot be read; check with the other sessions before a live test.';
  if (lock?.state === 'held') {
    const held = age(lock.since, nowMs);
    const old =
      Number.isFinite(Date.parse(lock.since || '')) && nowMs - Date.parse(lock.since) >= LOCK_OLD_MS
        ? ' (over 4 h: maybe a crashed session)'
        : '';
    const about = [held, lock.purpose && `"${clip(lock.purpose, 50)}"`].filter(Boolean).join(', ');
    return `Test server lock: held by ${clip(lock.holder, 50)}${about ? ` (${about})` : ''}${old}${waiting}.`;
  }
  if (queue.length)
    return `Test server lock: free, but ${queue.length} queued (next: ${clip(queue[0]?.holder, 40)}).`;
  return null;
}

// --- the session-notes watchdog (D-102) ------------------------------------------------------

// Where the recordings are: the same rule as sessionsDirFrom() in shared/src/sessions-dir.ts
// (which a hook cannot import: it needs a built shared package).
export function sessionsDir(env = process.env, home = os.homedir()) {
  if (env.FVTT_SESSIONS_DIR) return env.FVTT_SESSIONS_DIR;
  const legacy = path.join(home, 'Documents', 'FoundrySessions');
  if (!env.FVTT_DATA_DIR) return legacy;
  const moved = path.join(env.FVTT_DATA_DIR, 'FoundrySessions');
  return existsSync(moved) || !existsSync(legacy) ? moved : legacy;
}

function hasAudio(folder) {
  try {
    return readdirSync(folder, { withFileTypes: true }).some(e => e.isFile() && AUDIO.test(e.name));
  } catch {
    return false;
  }
}

function notesDone(folder) {
  try {
    const data = JSON.parse(readText(path.join(folder, 'notes', 'notes.json')));
    return Boolean(data) && typeof data.session === 'object' && data.session !== null;
  } catch {
    return false;
  }
}

// The `event` of the last readable audit line, from the end of the file only.
function lastAuditEvent(folder) {
  let fd = null;
  try {
    fd = openSync(path.join(folder, 'notes', 'audit.jsonl'), 'r');
    const size = fstatSync(fd).size;
    const start = Math.max(0, size - AUDIT_TAIL_BYTES);
    const buf = Buffer.alloc(size - start);
    readSync(fd, buf, 0, buf.length, start);
    const lines = buf.toString('utf8').split('\n');
    if (start > 0) lines.shift();
    for (let i = lines.length - 1; i >= 0; i--) {
      try {
        const event = JSON.parse(lines[i])?.event;
        if (typeof event === 'string') return event;
      } catch {
        // a broken or cut-off line
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    if (fd !== null) closeSync(fd);
  }
}

// { state: 'missed'|'paused'|'ok', items: [{ name, state }] } over the `<date>_<time>-discord`
// folders, newest first. A recording without raw/session.json is still running; one without audio
// is empty; one finished over 14 days ago is left out. A missing folder is silent.
export function readWatchdog({ dir, now = new Date() }) {
  let names;
  try {
    names = readdirSync(dir, { withFileTypes: true })
      .filter(e => e.isDirectory() && e.name.endsWith('-discord'))
      .map(e => e.name)
      .sort()
      .reverse();
  } catch {
    return { state: 'ok', items: [] };
  }
  const items = [];
  for (const name of names) {
    const folder = path.join(dir, name);
    const finished = mtime(path.join(folder, 'raw', 'session.json'));
    if (finished === null) continue;
    const age = now.getTime() - finished;
    if (age > OLD_RECORDING_MS || !hasAudio(folder) || notesDone(folder)) continue;
    if (lastAuditEvent(folder) === 'paused') items.push({ name, state: 'paused' });
    else if (age >= NOTES_DUE_MS) items.push({ name, state: 'missed' });
  }
  const state = ['missed', 'paused'].find(s => items.some(i => i.state === s)) ?? 'ok';
  return { state, items };
}

export function watchdogAlert(w) {
  const items = Array.isArray(w?.items) ? w.items : [];
  if (w?.state === 'missed') {
    const missed = items.filter(i => i.state === 'missed');
    const more = missed.length > 1 ? ` and ${missed.length - 1} more` : '';
    return `Session notes missed for ${clip(missed[0]?.name || 'a recording', 50)}${more} (no notes run within 24 h).`;
  }
  if (w?.state === 'paused') {
    const name = items.find(i => i.state === 'paused')?.name || 'a recording';
    return `Session notes paused on the usage limit for ${clip(name, 50)}.`;
  }
  return null;
}

// --- main CI (red main, planner skill) -------------------------------------------------------

// gh as an async function: args in, stdout out, null on any failure (gh missing, offline, not logged
// in, timed out). Async, so the local checks run alongside it.
export function runGh(args) {
  return new Promise(resolve => {
    try {
      execFile(
        'gh',
        args,
        { encoding: 'utf8', timeout: GH_TIMEOUT_MS, windowsHide: true },
        (err, stdout) => resolve(err ? null : stdout)
      );
    } catch {
      resolve(null);
    }
  });
}

// The name of the first failing step of a run (gh run view --json jobs), else its failing job, else null.
async function failedStep(gh, id) {
  try {
    const jobs = JSON.parse(
      (await gh(['run', 'view', String(id), '-R', CI_REPO, '--json', 'jobs'])) ?? ''
    );
    for (const job of jobs.jobs ?? []) {
      const step = (job.steps ?? []).find(s => String(s.conclusion).toLowerCase() === 'failure');
      if (step) return step.name;
      if (String(job.conclusion).toLowerCase() === 'failure') return job.name;
    }
  } catch {
    // no detail: the alert goes without the step
  }
  return null;
}

// "main CI red since <sha> (<step>)" when the newest finished CI run on main failed. Cancelled and
// skipped runs say nothing and are passed over. "Since" is the oldest run of the unbroken red streak.
export async function mainRedAlert({ gh = runGh } = {}) {
  try {
    const out = await gh([
      'run',
      'list',
      '-R',
      CI_REPO,
      '--workflow',
      'ci.yml',
      '--branch',
      'main',
      '--event',
      'push',
      '--status',
      'completed',
      '--limit',
      '15',
      '--json',
      'databaseId,conclusion,headSha',
    ]);
    if (!out) return null;
    const runs = JSON.parse(out).filter(
      r => r && !['cancelled', 'skipped'].includes(String(r.conclusion).toLowerCase())
    );
    const red = r =>
      ['failure', 'timed_out', 'startup_failure'].includes(String(r.conclusion).toLowerCase());
    if (!runs.length || !red(runs[0])) return null;
    let since = runs[0];
    for (const r of runs) {
      if (!red(r)) break;
      since = r;
    }
    const step = await failedStep(gh, runs[0].databaseId);
    return `main CI red since ${String(since.headSha).slice(0, 8)}${step ? ` (${clip(step, 60)})` : ''}; the planner handles it (planner skill, Main is red).`;
  } catch {
    return null;
  }
}

// The merge runner (D-140): one line when its lock pid is gone, its heartbeat is over 15 minutes old
// or it last stopped on a red main. Silent on a PC where it never ran (no heartbeat file).
export function runnerAlert({ runnerHome, nowMs = Date.now() }) {
  try {
    const f = runnerFiles(runnerHome);
    if (!existsSync(f.heartbeat)) return null;
    const alive = pid => {
      try {
        process.kill(pid, 0);
        return true;
      } catch (e) {
        return e?.code === 'EPERM';
      }
    };
    return runnerLivenessLine({
      lockFile: f.lock,
      heartbeatFile: f.heartbeat,
      nowMs,
      isRunner: alive,
    });
  } catch {
    return null;
  }
}

export async function collectAlerts({
  repoRoot,
  vaultDir,
  testEnvRoot,
  testEnvRootB = null,
  testEnvRootC = null,
  sessionsDir = null,
  planDataDir = null,
  now = new Date(),
  mainCi = null,
  projectDir = repoRoot,
  runnerHome = null,
}) {
  const lines = [];
  const add = line => {
    if (line) lines.push(line);
  };
  // started first, awaited last: the gh calls run while the local checks do
  const mainRed = mainCi ? mainRedAlert({ gh: mainCi }) : null;
  // Not an alert: keeps the weekly percent history for usage:week. Never throws.
  recordPlan(planDataDir);
  add(claudeMdAlert({ repoRoot, vaultDir }));
  add(worktreeClaudeMdAlert({ repoRoot, projectDir, vaultDir }));
  add(cloudflareAllowAlert({ repoRoot, projectDir }));
  add(waitingAlert({ vaultDir, now }));
  if (runnerHome) add(runnerAlert({ runnerHome, nowMs: now.getTime() }));
  add(lockAlert(readLockFile(testEnvRoot), now));
  // Test servers B (kit runs) and C (scripts/test-env/servers.json) have a lock of their own.
  for (const [name, root] of [
    ['B', testEnvRootB],
    ['C', testEnvRootC],
  ]) {
    if (root)
      add(
        lockAlert(readLockFile(root), now)?.replace(/^Test server lock/, `Test server ${name} lock`)
      );
  }
  if (sessionsDir) add(watchdogAlert(readWatchdog({ dir: sessionsDir, now })));
  const red = mainRed ? await mainRed : null;
  if (red) lines.unshift(red);
  const inMain = mainCheckoutAlert({ repoRoot, projectDir });
  if (inMain) lines.unshift(inMain);
  return lines.slice(0, MAX_LINES);
}

export function formatOutput(lines) {
  if (!lines.length) return '';
  const text = lines.map(l => `- ${l}`).join('\n');
  return JSON.stringify({
    systemMessage: `Start alerts:\n${text}`,
    hookSpecificOutput: {
      hookEventName: 'SessionStart',
      additionalContext: `Start alerts (project SessionStart hook, D-102; Waiting items are raised by the planner, not by lanes):\n${text}`,
    },
  });
}

export function optionsFrom(env = process.env) {
  const projectDir = env.START_ALERTS_REPO || env.CLAUDE_PROJECT_DIR || process.cwd();
  const repoRoot = mainCheckout(projectDir);
  return {
    repoRoot,
    projectDir,
    vaultDir: vaultDirFor(env),
    testEnvRoot: testEnvRootFor(repoRoot, env),
    testEnvRootB: testEnvRootBFor(repoRoot, env),
    testEnvRootC: testEnvRootCFor(repoRoot, env),
    mainCi: env.START_ALERTS_MAIN_CI === 'off' ? null : runGh,
    runnerHome:
      env.START_ALERTS_RUNNER_HOME === 'off'
        ? null
        : env.START_ALERTS_RUNNER_HOME || path.join(os.homedir(), '.foundry-ai-tool'),
    sessionsDir:
      env.START_ALERTS_SESSIONS_DIR === 'off'
        ? null
        : env.START_ALERTS_SESSIONS_DIR || sessionsDir(env),
    planDataDir: planDataDir(env),
  };
}

async function main() {
  try {
    const out = formatOutput(await collectAlerts(optionsFrom()));
    if (out) process.stdout.write(`${out}\n`);
  } catch {
    // never block a session start
  }
}

const self = fileURLToPath(import.meta.url);
if (
  process.argv[1] &&
  pathToFileURL(path.resolve(process.argv[1])).href === pathToFileURL(self).href
) {
  main();
}
