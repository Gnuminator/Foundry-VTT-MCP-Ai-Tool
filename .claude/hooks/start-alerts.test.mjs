// Tests for the SessionStart alerts hook (start-alerts.mjs): silent on a clean start, one line per
// forced alert, at most ten lines, and nothing printed when the hook itself fails.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  claudeMdAlert,
  cloudflareAllowAlert,
  collectAlerts,
  foundryPart,
  formatOutput,
  lockAlert,
  MAIN_CHECKOUT_LINE,
  MAX_LINES,
  mainCheckout,
  mainCheckoutAlert,
  mainRedAlert,
  parseWaiting,
  readLockFile,
  runnerAlert,
  testEnvRootBFor,
  testEnvRootCFor,
  waitingAlert,
  watchdogAlert,
} from './start-alerts.mjs';

const HOOK = path.join(path.dirname(fileURLToPath(import.meta.url)), 'start-alerts.mjs');
const NOW = new Date('2026-10-08T20:00:00Z');
const DOC = '# Foundry AI Tool\n\nRules.\n';

function fixture() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'start-alerts-'));
  const repo = path.join(root, 'repo');
  const vault = path.join(root, 'vault');
  const testEnv = path.join(root, 'test');
  mkdirSync(path.join(vault, 'Dev', 'Foundry AI Tool', 'repo-docs'), { recursive: true });
  mkdirSync(repo, { recursive: true });
  mkdirSync(testEnv, { recursive: true });
  writeFileSync(path.join(repo, 'CLAUDE.md'), DOC);
  writeFileSync(path.join(vault, 'Dev', 'Foundry AI Tool', 'repo-docs', 'CLAUDE.md'), DOC);
  return {
    root,
    repo,
    vault,
    testEnv,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

const MISSED = { state: 'missed', items: [{ name: 'r-discord', state: 'missed' }] };

function snapshot({ watchdog = { state: 'ok', items: [] } } = {}) {
  return {
    version: 3,
    projects: [
      { pack: null, panels: { watchdog: MISSED } },
      { pack: 'foundry', panels: { watchdog } },
    ],
  };
}

const answer = snap => async () => ({ ok: true, json: async () => snap });
const refused = async () => {
  throw new Error('ECONNREFUSED');
};

function opts(f, extra = {}) {
  return {
    repoRoot: f.repo,
    vaultDir: f.vault,
    testEnvRoot: f.testEnv,
    snapshotUrl: 'http://127.0.0.1:3200/snapshot.json',
    snapshotFile: path.join(f.root, 'snapshot.json'),
    ccDir: path.join(f.root, 'no-control-center'),
    now: NOW,
    fetchImpl: answer(snapshot()),
    ...extra,
  };
}

test('a clean start is silent', async () => {
  const f = fixture();
  try {
    assert.deepEqual(await collectAlerts(opts(f)), []);
    assert.equal(formatOutput([]), '');
  } finally {
    f.cleanup();
  }
});

test('test server B: its own lock alerts under its own name', async () => {
  const f = fixture();
  const rootB = path.join(f.root, 'test-env-b');
  try {
    mkdirSync(rootB, { recursive: true });
    assert.deepEqual(await collectAlerts(opts(f, { testEnvRootB: rootB })), []);
    writeFileSync(
      path.join(rootB, 'lock.json'),
      JSON.stringify({ holder: 'kit run', since: NOW.toISOString(), queue: [] })
    );
    const lines = await collectAlerts(opts(f, { testEnvRootB: rootB }));
    assert.equal(lines.length, 1);
    assert.match(lines[0], /^Test server B lock: held by kit run/);
  } finally {
    f.cleanup();
  }
});

test('test server C: its own lock alerts under its own name, next to B', async () => {
  const f = fixture();
  const rootB = path.join(f.root, 'test-env-b');
  const rootC = path.join(f.root, 'test-env-c');
  try {
    mkdirSync(rootB, { recursive: true });
    mkdirSync(rootC, { recursive: true });
    const both = { testEnvRootB: rootB, testEnvRootC: rootC };
    assert.deepEqual(await collectAlerts(opts(f, both)), []);
    writeFileSync(
      path.join(rootC, 'lock.json'),
      JSON.stringify({ holder: 'server C check', since: NOW.toISOString(), queue: [] })
    );
    let lines = await collectAlerts(opts(f, both));
    assert.equal(lines.length, 1);
    assert.match(lines[0], /^Test server C lock: held by server C check/);
    writeFileSync(path.join(rootB, 'lock.json'), JSON.stringify({ holder: 'kit run', queue: [] }));
    lines = await collectAlerts(opts(f, both));
    assert.equal(lines.length, 2);
    assert.match(lines[0], /^Test server B lock: held by kit run/);
    assert.match(lines[1], /^Test server C lock: held by server C check/);
    // A server C root that is not given is not read.
    assert.equal((await collectAlerts(opts(f, { testEnvRootB: rootB }))).length, 1);
  } finally {
    f.cleanup();
  }
});

test('test server B and C roots: env var, none under START_ALERTS_TEST_ROOT, local file, default', () => {
  const f = fixture();
  try {
    assert.equal(testEnvRootCFor(f.repo, { START_ALERTS_TEST_ROOT_C: 'X:\\c' }), 'X:\\c');
    assert.equal(testEnvRootBFor(f.repo, { START_ALERTS_TEST_ROOT_B: 'X:\\b' }), 'X:\\b');
    assert.equal(testEnvRootCFor(f.repo, { START_ALERTS_TEST_ROOT: f.testEnv }), null);
    assert.equal(testEnvRootBFor(f.repo, { START_ALERTS_TEST_ROOT: f.testEnv }), null);
    const defaultC = testEnvRootCFor(f.repo, {});
    assert.match(defaultC, /foundry-?test-?c$/i);
    mkdirSync(path.join(f.repo, 'scripts', 'test-env'), { recursive: true });
    writeFileSync(
      path.join(f.repo, 'scripts', 'test-env', 'local.C.json'),
      JSON.stringify({ Root: 'D:\\FoundryTestC2' })
    );
    assert.equal(testEnvRootCFor(f.repo, {}), 'D:\\FoundryTestC2');
    assert.match(testEnvRootBFor(f.repo, {}), /foundry-?test-?b$/i); // B ignores local.C.json
  } finally {
    f.cleanup();
  }
});

test('CLAUDE.md: line endings and trailing space do not count, a real change does', () => {
  const f = fixture();
  try {
    writeFileSync(path.join(f.repo, 'CLAUDE.md'), `\uFEFF${DOC.replace(/\n/g, '\r\n')}  \n`);
    assert.equal(claudeMdAlert({ repoRoot: f.repo, vaultDir: f.vault }), null);
    const master = path.join(f.vault, 'Dev', 'Foundry AI Tool', 'repo-docs', 'CLAUDE.md');
    writeFileSync(master, `${DOC}New status.\n`);
    utimesSync(path.join(f.repo, 'CLAUDE.md'), new Date('2026-10-01'), new Date('2026-10-01'));
    const line = claudeMdAlert({ repoRoot: f.repo, vaultDir: f.vault });
    assert.match(line, /differs from the vault master \(newer: the vault master\)/);
    rmSync(path.join(f.repo, 'CLAUDE.md'));
    assert.match(claudeMdAlert({ repoRoot: f.repo, vaultDir: f.vault }), /missing/);
    // No vault on this PC: nothing to compare, no alert.
    assert.equal(claudeMdAlert({ repoRoot: f.repo, vaultDir: path.join(f.root, 'none') }), null);
  } finally {
    f.cleanup();
  }
});

test('lock: free is silent; held, old, unreadable and a waiting queue alert', () => {
  const f = fixture();
  try {
    const file = path.join(f.testEnv, 'lock.json');
    assert.equal(lockAlert(readLockFile(f.testEnv), NOW), null); // no lock.json yet
    writeFileSync(file, JSON.stringify({ holder: null, session: null, queue: [] }));
    assert.equal(lockAlert(readLockFile(f.testEnv), NOW), null);

    writeFileSync(
      file,
      JSON.stringify({
        holder: 'Foundry AI Tool test kit 12',
        session: 'local_abc',
        since: '2026-10-08T19:35:00Z',
        purpose: 'live dashboard-write-flows',
        queue: [{ holder: 'module sync', session: 'local_def', since: '2026-10-08T19:50:00Z' }],
      })
    );
    assert.equal(
      lockAlert(readLockFile(f.testEnv), NOW),
      'Test server lock: held by Foundry AI Tool test kit 12 (25 min, "live dashboard-write-flows"); 1 queued (next: module sync).'
    );

    writeFileSync(file, JSON.stringify({ holder: 'kit run', since: '2026-10-08T14:00:00Z' }));
    assert.match(
      lockAlert(readLockFile(f.testEnv), NOW),
      /\(6 h\) \(over 4 h: maybe a crashed session\)/
    );

    writeFileSync(file, '{ not json');
    assert.match(lockAlert(readLockFile(f.testEnv), NOW), /cannot be read/);

    writeFileSync(file, JSON.stringify({ holder: null, queue: [{ holder: 'kit run' }] }));
    assert.match(lockAlert(readLockFile(f.testEnv), NOW), /free, but 1 queued \(next: kit run\)/);
  } finally {
    f.cleanup();
  }
});

const WAITING_NOTE = `---
type: list
---
# Waiting on the user

Intro text, not an item.

## W2 Multi-person recorder test (dormant)
- due: 2026-11-15
- At session 0.

## W6 Narrator ratings and GM video round 2 notes (G0 blocker, D-108)
- due: 2026-10-11
- (a) About 10 minutes.

## W12b Held back until later
- due: 2026-10-12
- from: 2026-10-20
- Text.

## W3 Never printed
- due: none
- Text.

## W9 No due line at all
Just text.
`;

// Local noon, so the local calendar day is the same in every time zone.
const DAY = (y, m, d) => new Date(y, m - 1, d, 12, 0, 0);

function writeWaiting(f, text) {
  mkdirSync(path.join(f.vault, 'Dev', 'Foundry AI Tool'), { recursive: true });
  writeFileSync(path.join(f.vault, 'Dev', 'Foundry AI Tool', 'Waiting.md'), text);
}

test('waiting: parses headings with ids like 12b, due, none and from', () => {
  assert.deepEqual(parseWaiting(WAITING_NOTE), [
    { id: '2', title: 'Multi-person recorder test (dormant)', due: '2026-11-15', from: null },
    {
      id: '6',
      title: 'Narrator ratings and GM video round 2 notes (G0 blocker, D-108)',
      due: '2026-10-11',
      from: null,
    },
    { id: '12b', title: 'Held back until later', due: '2026-10-12', from: '2026-10-20' },
    { id: '3', title: 'Never printed', due: null, from: null },
    { id: '9', title: 'No due line at all', due: null, from: null },
  ]);
  assert.deepEqual(parseWaiting(WAITING_NOTE.replace(/\n/g, '\r\n')).length, 5);
  assert.deepEqual(parseWaiting(''), []);
  assert.deepEqual(parseWaiting(null), []);
});

test('waiting: nothing due is silent; due within 7 days, today and overdue are labelled', () => {
  const f = fixture();
  try {
    writeWaiting(f, WAITING_NOTE);
    // 2026-10-03 is eight days before W6: not yet.
    assert.equal(waitingAlert({ vaultDir: f.vault, now: DAY(2026, 10, 3) }), null);
    // 2026-10-04 is seven days before: due, without a label.
    assert.equal(
      waitingAlert({ vaultDir: f.vault, now: DAY(2026, 10, 4) }),
      'Waiting on the user (vault Waiting.md): W6 Narrator ratings and GM video round 2 note... (due 2026-10-11).'
    );
    assert.match(
      waitingAlert({ vaultDir: f.vault, now: DAY(2026, 10, 11) }),
      /\(due 2026-10-11, today\)\.$/
    );
    assert.match(
      waitingAlert({ vaultDir: f.vault, now: DAY(2026, 10, 14) }),
      /\(due 2026-10-11, overdue\)\.$/
    );
  } finally {
    f.cleanup();
  }
});

test('waiting: a future from date holds the item back; sorted by due date, then id', () => {
  const f = fixture();
  try {
    writeWaiting(f, WAITING_NOTE);
    const held = waitingAlert({ vaultDir: f.vault, now: DAY(2026, 10, 12) });
    assert.doesNotMatch(held, /W12b/);
    const released = waitingAlert({ vaultDir: f.vault, now: DAY(2026, 10, 20) });
    assert.match(
      released,
      /W6 .*overdue\), W12b Held back until later \(due 2026-10-12, overdue\)\.$/
    );
  } finally {
    f.cleanup();
  }
});

test('waiting: more than four due shows four and the count; the line stays short', () => {
  const f = fixture();
  try {
    const items = [1, 2, 3, 4, 5, 6]
      .map(
        n =>
          `## W${n} A fairly long title for item number ${n} that gets clipped\n- due: 2026-10-0${n}\n`
      )
      .join('\n');
    writeWaiting(f, items);
    const line = waitingAlert({ vaultDir: f.vault, now: DAY(2026, 10, 9) });
    assert.match(line, /^Waiting on the user \(vault Waiting.md\): W1 .*, W4 .* and 2 more due\.$/);
    assert.doesNotMatch(line, /W5/);
    assert.ok(line.length < 400);
  } finally {
    f.cleanup();
  }
});

test('waiting: no vault or no note is silent and never throws', () => {
  const f = fixture();
  try {
    assert.equal(waitingAlert({ vaultDir: f.vault, now: DAY(2026, 10, 9) }), null);
    assert.equal(
      waitingAlert({ vaultDir: path.join(f.root, 'none'), now: DAY(2026, 10, 9) }),
      null
    );
    writeWaiting(f, '## W1 Broken\n- due: 2026-13-45\n');
    assert.equal(waitingAlert({ vaultDir: f.vault, now: DAY(2026, 10, 9) }), null);
    assert.equal(waitingAlert({ vaultDir: null, now: DAY(2026, 10, 9) }), null);
  } finally {
    f.cleanup();
  }
});

test('waiting: collectAlerts puts the line right after the CLAUDE.md alert', async () => {
  const f = fixture();
  try {
    writeFileSync(path.join(f.repo, 'CLAUDE.md'), 'old copy\n');
    writeWaiting(f, WAITING_NOTE);
    writeFileSync(path.join(f.testEnv, 'lock.json'), JSON.stringify({ holder: 'kit run' }));
    const lines = await collectAlerts(opts(f, { now: DAY(2026, 10, 11) }));
    assert.equal(lines.length, 3);
    assert.match(lines[0], /^CLAUDE\.md differs/);
    assert.match(lines[1], /^Waiting on the user \(vault Waiting.md\): W6 /);
    assert.match(lines[2], /^Test server lock/);
  } finally {
    f.cleanup();
  }
});

test('the Foundry part: only the foundry pack, or the old top-level snapshot', () => {
  assert.equal(watchdogAlert(foundryPart(snapshot())?.watchdog), null);
  assert.match(watchdogAlert(foundryPart(snapshot({ watchdog: MISSED })).watchdog), /r-discord/);
  // The old in-repo dashboard snapshot (version 2) has the watchdog at the top level.
  assert.ok(watchdogAlert(foundryPart({ version: 2, watchdog: MISSED }).watchdog));
  assert.equal(foundryPart({ version: 3, projects: [] }), null);
});

test('watchdog: missed and paused alert, the rest is silent', () => {
  assert.equal(watchdogAlert({ state: 'waiting', items: [] }), null);
  assert.equal(
    watchdogAlert({
      state: 'missed',
      items: [
        { name: '2026-10-05_2000-discord', state: 'missed' },
        { name: '2026-09-28_2000-discord', state: 'missed' },
      ],
    }),
    'Session notes missed for 2026-10-05_2000-discord and 1 more (no notes run within 24 h).'
  );
  assert.match(
    watchdogAlert({ state: 'paused', items: [{ name: 'x-discord', state: 'paused' }] }),
    /paused on the usage limit for x-discord/
  );
});

test('every alert forced at once: one line each, ten lines at most', async () => {
  const f = fixture();
  try {
    writeFileSync(path.join(f.repo, 'CLAUDE.md'), 'old copy\n');
    writeFileSync(
      path.join(f.testEnv, 'lock.json'),
      JSON.stringify({ holder: 'kit run', since: NOW.toISOString() })
    );
    const snap = snapshot({ watchdog: MISSED });
    const lines = await collectAlerts(opts(f, { fetchImpl: answer(snap) }));
    assert.equal(lines.length, 3);
    assert.match(lines[0], /^CLAUDE\.md differs/);
    assert.match(lines[1], /^Test server lock: held by kit run/);
    assert.match(lines[2], /^Session notes missed/);
    const out = JSON.parse(formatOutput(lines));
    assert.equal(out.hookSpecificOutput.hookEventName, 'SessionStart');
    assert.equal(out.systemMessage.split('\n').length, 4); // the heading plus three alerts
    // with the main CI line as well: it comes first and the total stays within the cap
    const { gh } = fakeGh({ list: [RUN(1, 'failure', 'abcdef123456')], view: JOBS });
    const four = await collectAlerts(opts(f, { fetchImpl: answer(snap), mainCi: gh }));
    assert.equal(four.length, 4);
    assert.match(four[0], /^main CI red since abcdef12/);
    assert.ok(four.length <= MAX_LINES);
    assert.ok(formatOutput(Array(20).fill('x')).length > 0);
  } finally {
    f.cleanup();
  }
});

// A fake gh: `list` answers the run list, `view` the jobs of a run; null stands for a failed call.
function fakeGh({ list, view }) {
  const calls = [];
  const gh = args => {
    calls.push(args.join(' '));
    const answer = args[1] === 'list' ? list : view;
    return answer === null || answer === undefined ? null : JSON.stringify(answer);
  };
  return { gh, calls };
}
const RUN = (databaseId, conclusion, headSha) => ({ databaseId, conclusion, headSha });
const JOBS = {
  jobs: [
    {
      name: 'build-test (Node 22)',
      conclusion: 'failure',
      steps: [
        { name: 'Build', conclusion: 'success' },
        { name: 'Dashboard bundle budget', conclusion: 'failure' },
      ],
    },
  ],
};

test('main CI red: names the oldest sha of the red streak and the failing step', async () => {
  const { gh, calls } = fakeGh({
    list: [
      RUN(5, 'failure', 'eeee5555aaaa'),
      RUN(4, 'cancelled', 'dddd4444aaaa'),
      RUN(3, 'failure', 'cccc3333aaaa'),
      RUN(2, 'success', 'bbbb2222aaaa'),
      RUN(1, 'failure', 'aaaa1111aaaa'),
    ],
    view: JOBS,
  });
  const line = await mainRedAlert({ gh });
  assert.match(line, /^main CI red since cccc3333 \(Dashboard bundle budget\)/);
  assert.ok(calls[0].includes('--branch main') && calls[0].includes('--workflow ci.yml'));
  assert.ok(calls[1].startsWith('run view 5 '));
});

test('main CI red: green, cancelled-only, empty, offline and garbage are silent', async () => {
  assert.equal(
    await mainRedAlert({
      gh: fakeGh({ list: [RUN(2, 'success', 'aaaa'), RUN(1, 'failure', 'bbbb')] }).gh,
    }),
    null
  );
  assert.equal(
    await mainRedAlert({ gh: fakeGh({ list: [RUN(2, 'cancelled', 'aaaa')] }).gh }),
    null
  );
  assert.equal(await mainRedAlert({ gh: fakeGh({ list: [] }).gh }), null);
  assert.equal(await mainRedAlert({ gh: fakeGh({ list: null }).gh }), null); // gh missing or offline
  assert.equal(await mainRedAlert({ gh: () => 'not json' }), null);
  assert.equal(
    await mainRedAlert({
      gh: () => {
        throw new Error('spawn gh ENOENT');
      },
    }),
    null
  );
  // a red run whose jobs cannot be read still alerts, without the step
  const noJobs = fakeGh({ list: [RUN(9, 'failure', 'abcdef123456')], view: null });
  assert.equal(
    (await mainRedAlert({ gh: noJobs.gh })).replace(/;.*$/, ''),
    'main CI red since abcdef12'
  );
});

test('main CI red: collectAlerts puts it first, and nothing runs without mainCi', async () => {
  const f = fixture();
  try {
    const { gh } = fakeGh({ list: [RUN(7, 'failure', 'feedface0000')], view: JOBS });
    const lines = await collectAlerts(opts(f, { mainCi: gh, fetchImpl: answer(snapshot({})) }));
    assert.equal(lines.length, 1);
    assert.match(lines[0], /^main CI red since feedface/);
    // without mainCi (the tests, START_ALERTS_MAIN_CI=off) no gh call is made and no line appears
    assert.deepEqual(await collectAlerts(opts(f, { fetchImpl: answer(snapshot({})) })), []);
  } finally {
    f.cleanup();
  }
});

test('no control center: a fresh snapshot file is used, an old one is not', async () => {
  const f = fixture();
  try {
    const file = path.join(f.root, 'snapshot.json');
    writeFileSync(file, JSON.stringify(snapshot({ watchdog: MISSED })));
    const fresh = await collectAlerts(opts(f, { fetchImpl: refused, now: new Date() }));
    assert.deepEqual(fresh, ['Session notes missed for r-discord (no notes run within 24 h).']);

    const old = new Date(Date.now() - 2 * 60 * 60 * 1000);
    utimesSync(file, old, old);
    assert.deepEqual(await collectAlerts(opts(f, { fetchImpl: refused, now: new Date() })), []);
    // Installed on this PC but not answering: one line says so.
    mkdirSync(path.join(f.root, 'cc'));
    const lines = await collectAlerts(
      opts(f, { fetchImpl: refused, now: new Date(), ccDir: path.join(f.root, 'cc') })
    );
    assert.deepEqual(lines, [
      'Control center not answering on 127.0.0.1:3200: session notes not checked.',
    ]);
  } finally {
    f.cleanup();
  }
});

test('main checkout: the line shows only where .git is a folder and the session runs in the main checkout', async () => {
  const f = fixture();
  try {
    // no .git at all (the fixture): silent
    assert.equal(mainCheckoutAlert({ repoRoot: f.repo }), null);
    mkdirSync(path.join(f.repo, '.git'));
    assert.equal(mainCheckoutAlert({ repoRoot: f.repo }), MAIN_CHECKOUT_LINE);
    assert.match(MAIN_CHECKOUT_LINE, /must not branch, edit or commit/);
    assert.match(MAIN_CHECKOUT_LINE, /planner and read-only sessions may stay/);
    // a worktree session (projectDir differs) is silent
    const wt = path.join(f.root, 'wt');
    mkdirSync(wt);
    assert.equal(mainCheckoutAlert({ repoRoot: f.repo, projectDir: wt }), null);
    // it comes first among the alerts
    const lines = await collectAlerts(opts(f, { fetchImpl: answer(snapshot()) }));
    assert.equal(lines[0], MAIN_CHECKOUT_LINE);
    // in a worktree (.git is a file) nothing is printed
    rmSync(path.join(f.repo, '.git'), { recursive: true });
    writeFileSync(path.join(f.repo, '.git'), 'gitdir: x/.git/worktrees/y\n');
    assert.equal(mainCheckoutAlert({ repoRoot: f.repo }), null);
  } finally {
    f.cleanup();
  }
});

test('worktree paths map to the main checkout', () => {
  assert.equal(mainCheckout('C:\\p\\Foundry\\.claude\\worktrees\\x'), 'C:\\p\\Foundry');
  assert.equal(mainCheckout('/p/Foundry'), '/p/Foundry');
  // A worktree anywhere: its .git file names the main checkout.
  const root = mkdtempSync(path.join(os.tmpdir(), 'start-alerts-wt-'));
  try {
    const main = path.join(root, 'Foundry');
    const wt = path.join(root, 'elsewhere', 'wt');
    mkdirSync(wt, { recursive: true });
    writeFileSync(
      path.join(wt, '.git'),
      `gitdir: ${main.replaceAll('\\', '/')}/.git/worktrees/wt\n`
    );
    assert.equal(mainCheckout(wt), main);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the hook as a process: silent when clean, JSON when an alert fires', () => {
  const f = fixture();
  try {
    const env = {
      ...process.env,
      START_ALERTS_REPO: f.repo,
      START_ALERTS_VAULT: f.vault,
      START_ALERTS_TEST_ROOT: f.testEnv,
      START_ALERTS_SNAPSHOT_URL: 'off',
      START_ALERTS_MAIN_CI: 'off',
      START_ALERTS_RUNNER_HOME: 'off',
      START_ALERTS_SNAPSHOT_FILE: path.join(f.root, 'none.json'),
      START_ALERTS_CC_DIR: path.join(f.root, 'none'),
    };
    const run = () =>
      execFileSync(process.execPath, [HOOK], { env, encoding: 'utf8', input: '{}' });
    assert.equal(run(), '');
    writeFileSync(path.join(f.testEnv, 'lock.json'), JSON.stringify({ holder: 'kit run' }));
    const out = JSON.parse(run());
    assert.match(out.systemMessage, /held by kit run/);
  } finally {
    f.cleanup();
  }
});

// --- the Cloudflare allow entry ------------------------------------------------------------------

const EXECUTE = 'mcp__25eaf6dd-3fb3-49b4-b302-e9ce368379ed__execute';

function writeLocal(f, value) {
  mkdirSync(path.join(f.repo, '.claude'), { recursive: true });
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  writeFileSync(path.join(f.repo, '.claude', 'settings.local.json'), text);
}

test('cloudflare allow entry: present in permissions.allow gives one line', async () => {
  const f = fixture();
  try {
    writeLocal(f, { permissions: { allow: ['Bash(git status)', EXECUTE] } });
    const line = cloudflareAllowAlert({ repoRoot: f.repo });
    assert.match(line, /may run without a prompt/);
    assert.ok(line.includes(EXECUTE));
    assert.ok(!line.includes('git status'));
    const lines = await collectAlerts(opts(f));
    assert.equal(lines.length, 1);
    assert.match(lines[0], /__execute/);
  } finally {
    f.cleanup();
  }
});

test('cloudflare allow entry: absent, missing or unreadable file stays silent', async () => {
  const f = fixture();
  try {
    assert.equal(cloudflareAllowAlert({ repoRoot: f.repo }), null); // no file
    writeLocal(f, {
      permissions: { allow: ['Bash(git status)', 'mcp__foundry-mcp__get-world-info'] },
    });
    assert.equal(cloudflareAllowAlert({ repoRoot: f.repo }), null);
    writeLocal(f, { permissions: { allow: [`${EXECUTE}-not`, 'Bash(echo __execute)'] } });
    assert.equal(cloudflareAllowAlert({ repoRoot: f.repo }), null); // does not END in __execute
    writeLocal(f, { permissions: { deny: [EXECUTE] } }); // deny and ask lists are fine
    assert.equal(cloudflareAllowAlert({ repoRoot: f.repo }), null);
    writeLocal(f, { permissions: { allow: 'nope' } });
    assert.equal(cloudflareAllowAlert({ repoRoot: f.repo }), null);
    writeLocal(f, '{ not json');
    assert.equal(cloudflareAllowAlert({ repoRoot: f.repo }), null);
    writeLocal(f, 'null');
    assert.equal(cloudflareAllowAlert({ repoRoot: f.repo }), null);
    assert.deepEqual(await collectAlerts(opts(f)), []);
  } finally {
    f.cleanup();
  }
});

test('cloudflare allow entry: never prints other entries, even an odd __execute one', () => {
  const f = fixture();
  try {
    const odd = 'Bash(curl -H "Authorization: Bearer SECRET123" https://x/__execute';
    writeLocal(f, { permissions: { allow: ['Bash(TOKEN=SECRET456 node x.js)', odd] } });
    const line = cloudflareAllowAlert({ repoRoot: f.repo });
    assert.match(line, /may run without a prompt/);
    assert.ok(!line.includes('SECRET'));
    assert.ok(!line.includes('curl'));
  } finally {
    f.cleanup();
  }
});

test('cloudflare allow entry: a whole-connector allow counts, a Foundry server one does not', () => {
  const f = fixture();
  try {
    const uuid = '25eaf6dd-3fb3-49b4-b302-e9ce368379ed';
    for (const entry of [`mcp__${uuid}`, `mcp__${uuid}__*`]) {
      writeLocal(f, { permissions: { allow: [entry] } });
      const line = cloudflareAllowAlert({ repoRoot: f.repo });
      assert.match(line, /may run without a prompt/);
      assert.ok(line.includes(entry));
    }
    writeLocal(f, {
      permissions: { allow: ['mcp__foundry-mcp', 'mcp__foundry-mcp-play__*', 'mcp__ccd_session'] },
    });
    assert.equal(cloudflareAllowAlert({ repoRoot: f.repo }), null);
  } finally {
    f.cleanup();
  }
});

test('cloudflare allow entry: the name survives an odd entry before it and non-strings', () => {
  const f = fixture();
  try {
    const odd = 'Bash(curl -H "Authorization: Bearer SECRET123" https://x/__execute';
    writeLocal(f, { permissions: { allow: [null, 42, { a: 1 }, odd, ` ${EXECUTE} `] } });
    const line = cloudflareAllowAlert({ repoRoot: f.repo });
    assert.ok(line.includes(EXECUTE));
    assert.ok(!line.includes('SECRET'));
  } finally {
    f.cleanup();
  }
});

test('cloudflare allow entry: a lane worktree own file counts and is named', () => {
  const f = fixture();
  try {
    const wt = path.join(f.repo, '.claude', 'worktrees', 'lane-b');
    mkdirSync(path.join(wt, '.claude'), { recursive: true });
    writeFileSync(
      path.join(wt, '.claude', 'settings.local.json'),
      JSON.stringify({ permissions: { allow: [EXECUTE] } })
    );
    // the main checkout is clean, the worktree is not
    const line = cloudflareAllowAlert({ repoRoot: f.repo, projectDir: wt });
    assert.match(line, /in this worktree's \.claude/);
    assert.ok(!/main checkout/.test(line));
    // both dirty: both named; no projectDir: only the main checkout is read
    writeLocal(f, { permissions: { allow: [EXECUTE] } });
    assert.match(
      cloudflareAllowAlert({ repoRoot: f.repo, projectDir: wt }),
      /the main checkout and this worktree's/
    );
    assert.match(cloudflareAllowAlert({ repoRoot: f.repo }), /the main checkout's/);
  } finally {
    f.cleanup();
  }
});

test('cloudflare allow entry: a lane in a worktree reads the main checkout file', () => {
  const f = fixture();
  try {
    writeLocal(f, { permissions: { allow: [EXECUTE] } });
    const wt = path.join(f.repo, '.claude', 'worktrees', 'lane-a');
    mkdirSync(wt, { recursive: true });
    writeFileSync(
      path.join(wt, '.git'),
      `gitdir: ${f.repo.replaceAll('\\', '/')}/.git/worktrees/lane-a\n`
    );
    assert.match(cloudflareAllowAlert({ repoRoot: mainCheckout(wt) }), /__execute/);
    const env = {
      ...process.env,
      START_ALERTS_REPO: wt,
      START_ALERTS_VAULT: f.vault,
      START_ALERTS_TEST_ROOT: f.testEnv,
      START_ALERTS_SNAPSHOT_URL: 'off',
      START_ALERTS_MAIN_CI: 'off',
      START_ALERTS_RUNNER_HOME: 'off',
      START_ALERTS_SNAPSHOT_FILE: path.join(f.root, 'none.json'),
      START_ALERTS_CC_DIR: path.join(f.root, 'none'),
    };
    const out = JSON.parse(
      execFileSync(process.execPath, [HOOK], { env, encoding: 'utf8', input: '{}' })
    );
    assert.match(out.systemMessage, /may run without a prompt/);
    assert.ok(out.systemMessage.includes(EXECUTE));
  } finally {
    f.cleanup();
  }
});

test('runnerAlert: silent where the runner never ran, a line for a dead or stale one', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'runner-alert-'));
  try {
    const now = Date.now();
    assert.equal(runnerAlert({ runnerHome: dir, nowMs: now }), null);
    const hb = path.join(dir, 'merge-runner.heartbeat.json');
    writeFileSync(hb, JSON.stringify({ pid: 1, at: now - 30 * 60_000 }));
    assert.match(runnerAlert({ runnerHome: dir, nowMs: now }) ?? '', /Merge runner is not running/);
    writeFileSync(path.join(dir, 'merge-runner.lock'), `${process.pid}\n`);
    assert.match(
      runnerAlert({ runnerHome: dir, nowMs: now }) ?? '',
      /looks stuck: heartbeat 30 min/
    );
    writeFileSync(hb, JSON.stringify({ pid: process.pid, at: now - 60_000 }));
    assert.equal(runnerAlert({ runnerHome: dir, nowMs: now }), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
