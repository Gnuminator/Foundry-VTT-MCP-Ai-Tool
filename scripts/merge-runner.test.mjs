// Tests for scripts/merge-runner.mjs: fake gh, gate, backlog and Discord; real lock files and a
// real git checkout for prepareCheckout. No network, no vault, no merge.
import { isMerged } from './backlog-items.mjs';
import { makeBaseDeps, testedOnTip } from './merge-runner/base-current.mjs';
import { EXIT_RESTART } from './merge-runner/self-check.mjs';
import { RERUN_GRACE_MS, sleepForMain } from './merge-runner/main-wait.mjs';
import { defaultGateCheckout } from './merge-runner/gate-checkout.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  GATE_FLAGS,
  TRAIN_FULL_LINE,
  TRAIN_KEY,
  gateArgs,
  gateOutcome,
  main,
  mainCopy,
  mainState,
  TIP_WAIT_ROUNDS,
  parseArgs,
  prepareCheckout,
  readyItems,
  isPartOnly,
  enqueuedItems,
  enqueuedLine,
  findGhosts,
  round as roundWith,
  takeRunnerLock,
} from './merge-runner.mjs';

/** round() with a fresh try counter unless the test passes its own. */
const round = (d, tried, attempts = new Map()) => roundWith(d, tried, attempts);

const here = path.dirname(fileURLToPath(import.meta.url));
const SHA = 'a'.repeat(40);
const SHA2 = 'b'.repeat(40);
const GREEN = JSON.stringify([{ conclusion: 'success', headSha: 'c'.repeat(40) }]);
const RED = JSON.stringify([{ conclusion: 'failure', headSha: 'd'.repeat(40) }]);

/** A Backlog with the given progress lines, one item each. @param {[string, string][]} items */
const backlog = (items, extra = {}) =>
  [
    '---',
    'type: list',
    '---',
    '',
    '# Backlog',
    '',
    ...items.flatMap(([id, progress]) => [
      `## S Item ${id}`,
      '',
      `- id: ${id}`,
      `- progress: ${progress}`,
      ...(extra[id] ?? []),
      '',
    ]),
  ].join('\n');

/**
 * Fake dependencies. `prs` maps a PR number to its gh pr view answer; `gates` maps a PR number to
 * the gate result (status and stdout).
 * `text` may be a function (read again before each PR); `afterGate` runs after each fake gate run.
 * @param {{ text: string | null | (() => string | null), prs?: Record<number, object>,
 *   gates?: Record<number, { status: number, stdout: string }>, main?: string,
 *   prepare?: string | null, afterGate?: (pr: number) => void,
 *   compare?: string | (() => string) }} o `compare`: the status of `compare/<head>...main`
 *   (`ahead` or `identical` = the head is on main); unset = the compare call fails
 */
function fakes(o) {
  const calls = { gh: [], gate: [], backlog: [], post: [], log: [], prepare: [] };
  // A fixed text stands for the vault file: a `progress --if-ready <pr>@<head>` write replaces that
  // ready line, as backlog.mjs does (a ready line written afterwards goes through `setText`).
  let current = typeof o.text === 'string' ? o.text : null;
  /** @type {import('./merge-runner.mjs').Deps} */
  const deps = {
    readBacklog: () => (typeof o.text === 'function' ? o.text() : (current ?? o.text)),
    gh: args => {
      calls.gh.push(args);
      if (args[0] === 'run') return { status: 0, stdout: o.main ?? GREEN, stderr: '' };
      if (args[0] === 'workflow') {
        return o.dispatchFail
          ? { status: 1, stdout: '', stderr: 'HTTP 403: no' }
          : { status: 0, stdout: '', stderr: '' };
      }
      if (args[0] === 'api' && /\/git\/ref\/heads\/main$/.test(args[1])) {
        if (o.tipFail) return { status: 1, stdout: '', stderr: 'HTTP 502' };
        // main's tip: the newest run's sha unless the test says otherwise
        let sha = SHA;
        try {
          sha = JSON.parse(o.main ?? GREEN)[0]?.headSha ?? SHA;
        } catch {
          /* keep SHA */
        }
        return { status: 0, stdout: `${o.tip ?? sha}\n`, stderr: '' };
      }
      if (args[0] === 'api' && /\/compare\/[0-9a-f]+\.\.\.main$/.test(args[1])) {
        const st = typeof o.compare === 'function' ? o.compare() : o.compare;
        return st
          ? { status: 0, stdout: `${st}\n`, stderr: '' }
          : { status: 1, stdout: '', stderr: 'x' };
      }
      const n = Number(args[2]);
      const pr = o.prs?.[n];
      return pr
        ? { status: 0, stdout: JSON.stringify(pr), stderr: '' }
        : { status: 1, stdout: '', stderr: 'no pr' };
    },
    prepare: r => {
      calls.prepare.push(r);
      return o.prepare ?? null;
    },
    gate: pr => {
      calls.gate.push(pr);
      const g = o.gates?.[pr] ?? { status: 1, stdout: 'lane:merge: refused because x' };
      o.afterGate?.(pr);
      return { status: g.status, stdout: g.stdout, stderr: '' };
    },
    backlog: args => {
      calls.backlog.push(args);
      const at = args.indexOf('--if-ready');
      if (args[0] === 'progress' && at > 0 && current !== null) {
        const head = args[at + 1].split('@')[1];
        current = current
          .split('\n')
          .map(l =>
            l.startsWith('- progress:') && l.includes(`head ${head}`) ? `- progress: ${args[2]}` : l
          )
          .join('\n');
      }
      return { status: 0, stdout: '', stderr: '' };
    },
    post: text => calls.post.push(text),
    log: line => calls.log.push(line),
  };
  return { deps, calls, setText: (/** @type {string} */ t) => (current = t) };
}

const open = (head = SHA) => ({ state: 'OPEN', headRefOid: head });
const merged = n => ({ status: 0, stdout: `lane:merge: merged #${n} at aaaaaaa; merge train 1/4` });

test('readyItems: only ready lines with a full sha, in Backlog order', () => {
  const text = backlog([
    ['one', `2026-11-12 PR #5 ready, head ${SHA}, review r.md`],
    ['two', '2026-11-12 PR #6 ready (move 1 of 3)'],
    ['three', `PR #7 ready, head ${SHA2}`],
  ]);
  assert.deepEqual(readyItems(text), [
    { id: 'one', pr: 5, head: SHA },
    { id: 'three', pr: 7, head: SHA2 },
  ]);
});

test('ready -> gate -> merged -> done; the gate is main copy with --wait-ci only, and the runner posts nothing on a merge', () => {
  const f = fakes({
    text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
    prs: { 5: open() },
    gates: { 5: merged(5) },
  });
  const r = round(f.deps, new Set());
  assert.deepEqual(r, { stop: null, merged: [5] });
  assert.deepEqual(f.calls.gate, [5]);
  assert.deepEqual(f.calls.prepare, [{ id: 'one', pr: 5, head: SHA }]);
  assert.deepEqual(f.calls.backlog, [['done', 'one', '5', '--by', 'merge-runner']]);
  assert.deepEqual(f.calls.post, [], 'the gate posts the merge line itself');
});

test('an OPEN PR whose head is already on main (a lost merge event) is marked done with main tip, not gated', () => {
  const f = fakes({
    text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
    prs: { 5: open() },
    gates: { 5: merged(5) },
    compare: 'ahead',
  });
  const r = round(f.deps, new Set());
  assert.deepEqual(f.calls.gate, [], 'not gated again');
  assert.deepEqual(r, { stop: null, merged: [] });
  assert.deepEqual(f.calls.backlog, [
    ['done', 'one', '5', '--sha', 'c'.repeat(40), '--by', 'merge-runner'],
  ]);
  assert.match(f.calls.post[0], /head is already on main/);
});

test('a head on main is marked done even while main tip has no CI run (the 2026-11-14 lost merge event)', () => {
  const f = fakes({
    text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
    prs: { 5: open() },
    gates: { 5: merged(5) },
    compare: 'ahead',
    tip: SHA2,
  });
  const r = round(f.deps, new Set());
  assert.deepEqual(f.calls.gate, []);
  assert.deepEqual(r, { stop: null, merged: [] });
  assert.deepEqual(f.calls.backlog, [['done', 'one', '5', '--sha', SHA2, '--by', 'merge-runner']]);
  assert.ok(!f.calls.log.some(l => /next round/.test(l)), 'did not wait on main');
});

test('a head that is behind or diverged from main is gated as usual', () => {
  for (const status of ['behind', 'diverged']) {
    const f = fakes({
      text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
      prs: { 5: open() },
      gates: { 5: merged(5) },
      compare: status,
    });
    round(f.deps, new Set());
    assert.deepEqual(f.calls.gate, [5], status);
  }
});

test('a 5xx on gh pr merge whose merge landed (PR still OPEN, head on main) is done, not retried', () => {
  let landed = false;
  const f = fakes({
    text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
    prs: { 5: open() },
    gates: {
      5: {
        status: 1,
        stdout:
          'lane:merge: refused because merge: gh pr merge exited 1: non-200 OK status code: 502 Bad Gateway body: "x"',
      },
    },
    compare: () => (landed ? 'ahead' : 'behind'),
    afterGate: () => {
      landed = true;
    },
  });
  const tried = new Set();
  const r = round(f.deps, tried);
  assert.deepEqual(r.merged, [5]);
  assert.deepEqual(f.calls.backlog, [
    ['done', 'one', '5', '--sha', 'c'.repeat(40), '--by', 'merge-runner'],
  ]);
  assert.ok(tried.has(`5@${SHA}`), 'not tried again');
  assert.match(f.calls.post[0], /landed on main/);
});

test('a refusal writes the reason as a progress line and posts one line; it is not tried again', () => {
  const f = fakes({
    text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
    prs: { 5: open() },
    gates: {
      5: {
        status: 1,
        stdout: 'lane:merge: NOT merged #5\nlane:merge: refused because review: no note says Merge',
      },
    },
  });
  const tried = new Set();
  round(f.deps, tried);
  assert.deepEqual(f.calls.backlog, [
    [
      'progress',
      'one',
      'PR #5 refused by the merge gate: review: no note says Merge',
      '--if-ready',
      `5@${SHA}`,
    ],
  ]);
  assert.deepEqual(f.calls.post, ['merge runner: #5 not merged: review: no note says Merge']);
  // The refusal text does not read as merged (claim refuses items whose progress says merged).
  assert.doesNotMatch(f.calls.backlog[0][2], /\bmerged\b/i);
  round(f.deps, tried);
  assert.equal(f.calls.gate.length, 1, 'the same head is not gated twice in one run');
});

test('a refusal also leaves one PR comment with the refusal line; a merge leaves none', () => {
  const f = fakes({
    text: backlog([
      ['one', `PR #5 ready, head ${SHA}`],
      ['two', `PR #6 ready, head ${SHA2}`],
    ]),
    prs: { 5: open(), 6: open(SHA2) },
    gates: {
      5: { status: 1, stdout: 'lane:merge: refused because drift: tool counts' },
      6: merged(6),
    },
  });
  round(f.deps, new Set());
  const comments = f.calls.gh.filter(a => a[0] === 'pr' && a[1] === 'comment');
  assert.equal(comments.length, 1);
  assert.equal(comments[0][2], '5');
  assert.match(comments[0].at(-1), /not merged on head .*drift: tool counts/);
});

test('a ready line rewritten for the same head after a refusal is gated again, without a restart', () => {
  const f = fakes({
    text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
    prs: { 5: open() },
    gates: { 5: { status: 1, stdout: 'lane:merge: refused because review: no note says Merge' } },
  });
  const tried = new Set();
  round(f.deps, tried);
  assert.equal(f.calls.gate.length, 1);
  assert.doesNotMatch(f.deps.readBacklog() ?? '', /ready, head/, 'the refusal replaced the line');
  round(f.deps, tried);
  assert.equal(f.calls.gate.length, 1, 'no ready line, nothing to gate');
  // The lane fixes the cause and writes the ready line for the very same head.
  f.setText(backlog([['one', `PR #5 ready, head ${SHA}, review r.md`]]));
  round(f.deps, tried);
  assert.equal(f.calls.gate.length, 2, 'the rewritten line is gated again');
});

test('a refusal whose progress write failed keeps the head in tried (the old ready line is still there)', () => {
  const f = fakes({
    text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
    prs: { 5: open() },
    gates: { 5: { status: 1, stdout: 'lane:merge: refused because review: no note says Merge' } },
  });
  f.deps.backlog = () => ({ status: 1, stdout: '', stderr: 'locked' });
  const tried = new Set();
  round(f.deps, tried);
  round(f.deps, tried);
  assert.equal(f.calls.gate.length, 1, 'not gated twice');
  assert.ok(tried.has(`5@${SHA}`));
});

test('a refusal for being behind main: the refreshed head gets a new ready line with the same review; a failed refresh refuses', () => {
  const NEW = 'c'.repeat(40);
  const gates = {
    5: {
      status: 1,
      stdout:
        'lane:merge: NOT merged #5\nlane:merge: refused because pr: mergeable is CONFLICTING; merge main into the branch and resolve conflicts',
    },
  };
  const f = fakes({
    text: backlog([['one', `PR #5 ready, head ${SHA}, review C:\\v\\note.md`]]),
    prs: { 5: open() },
    gates,
  });
  const asked = [];
  f.deps.refresh = (r, reason, progress) => {
    asked.push([r.pr, r.head, reason, progress]);
    return { head: NEW };
  };
  round(f.deps, new Set());
  assert.equal(asked.length, 1);
  assert.match(asked[0][2], /^pr: mergeable is CONFLICTING/);
  assert.deepEqual(f.calls.backlog, [
    [
      'progress',
      'one',
      '--ready',
      '5',
      '--head',
      NEW,
      '--review',
      'C:\\v\\note.md',
      '--if-ready',
      `5@${SHA}`,
    ],
  ]);
  assert.match(f.calls.post[0], /merged main into #5's branch/);

  const g = fakes({
    text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
    prs: { 5: open() },
    gates,
  });
  g.deps.refresh = () => ({
    why: 'not refreshed: a real conflict in a.txt: the lane has to resolve it',
  });
  round(g.deps, new Set());
  assert.match(
    g.calls.backlog[0][2],
    /^PR #5 refused by the merge gate: pr: mergeable is CONFLICTING.*real conflict in a\.txt/
  );
  assert.equal(g.calls.backlog[0][3], '--if-ready');
});

test('a failed CI check (exit 3) and a moved head under --wait-ci (exit 4) are refusals', () => {
  for (const [code, line] of [
    [3, 'lane:merge: wait-ci ended: exit 3, a CI check failed'],
    [4, 'lane:merge: wait-ci ended: exit 4, the PR head moved while waiting'],
  ]) {
    const f = fakes({
      text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
      prs: { 5: open() },
      gates: { 5: { status: code, stdout: line } },
    });
    round(f.deps, new Set());
    assert.equal(f.calls.backlog[0][0], 'progress');
    assert.match(f.calls.backlog[0][2], new RegExp(`exit ${code}`));
    assert.equal(f.calls.post.length, 1);
  }
});

test('train limit: the PR waits, the ones behind it are gated and merged, the runner stays up', () => {
  const f = fakes({
    text: backlog([
      ['one', `PR #5 ready, head ${SHA}`],
      ['two', `PR #6 ready, head ${SHA2}`],
    ]),
    prs: { 5: open(), 6: open(SHA2) },
    gates: {
      5: {
        status: 1,
        stdout:
          'lane:merge: refused because train: merge train full (4/4): the planner runs npm run live:roundtrip on main',
      },
      6: merged(6),
    },
  });
  const attempts = new Map();
  const r = round(f.deps, new Set(), attempts);
  assert.equal(r.stop, null);
  assert.deepEqual(r.merged, [6]);
  assert.deepEqual(f.calls.gate, [5, 6], 'the PR behind the train-blocked one is still gated');
  assert.ok(attempts.has(`${TRAIN_KEY}5@${SHA}`));
  assert.deepEqual(
    f.calls.backlog.map(b => b[0]),
    ['done'],
    'the blocked ready line stays; only #6 is closed'
  );
  // The next round does not gate the blocked PR again until the train is reset.
  const f2 = fakes({
    text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
    prs: { 5: open() },
  });
  round(f2.deps, new Set(), attempts);
  assert.deepEqual(f2.calls.gate, []);
});

test('readyItems: an item with two PRs holds one ready line each, both are read', () => {
  const text = backlog([
    ['one', `PR #5 ready, head ${SHA}\n- progress: PR #6 ready, head ${SHA2}`],
  ]);
  assert.deepEqual(readyItems(text), [
    { id: 'one', pr: 5, head: SHA },
    { id: 'one', pr: 6, head: SHA2 },
  ]);
});

test('a merge of one PR of a two-PR item keeps the other PR open (part line, --if-ready)', () => {
  const text = backlog([
    ['one', `PR #5 ready, head ${SHA}\n- progress: PR #6 ready, head ${SHA2}`],
  ]);
  const f = fakes({ text, prs: { 5: open() }, gates: { 5: merged(5) } });
  round(f.deps, new Set());
  const b = f.calls.backlog.at(-1);
  assert.equal(b[0], 'progress');
  assert.match(b[2], /part PR #5 landed/);
  assert.deepEqual(b.slice(3), ['--if-ready', `5@${SHA}`]);
  assert.ok(!f.calls.backlog.some(x => x[0] === 'done'));
});

test('main red: one line, no gate, no Backlog write, the runner stops', () => {
  const f = fakes({
    text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
    prs: { 5: open() },
    main: RED,
  });
  const r = round(f.deps, new Set());
  assert.match(r.stop ?? '', /main is red at ddddddd/);
  assert.deepEqual(f.calls.gate, []);
  assert.deepEqual(f.calls.backlog, []);
  assert.equal(f.calls.post.length, 1);
  assert.match(f.calls.post[0], /^merge runner stopped: main is red/);
});

test('main red is read before each PR: a merge that turns main red stops the next one', () => {
  const f = fakes({
    text: backlog([
      ['one', `PR #5 ready, head ${SHA}`],
      ['two', `PR #6 ready, head ${SHA2}`],
    ]),
    prs: { 5: open(), 6: open(SHA2) },
    gates: { 5: merged(5), 6: merged(6) },
  });
  let runs = 0;
  const gh = f.deps.gh;
  f.deps.gh = args => {
    if (args[0] === 'run' && ++runs > 1) return { status: 0, stdout: RED, stderr: '' };
    // once the second read shows the red run, main's tip is that run's sha
    if (args[0] === 'api' && runs > 1 && /\/git\/ref\/heads\/main$/.test(args[1]))
      return { status: 0, stdout: `${'d'.repeat(40)}\n`, stderr: '' };
    return gh(args);
  };
  const r = round(f.deps, new Set());
  assert.deepEqual(r.merged, [5]);
  assert.match(r.stop ?? '', /main is red/);
  assert.deepEqual(f.calls.gate, [5]);
});

test('mainState: cancelled runs are passed over; unreadable or no run counts as red', () => {
  const runs = [
    { conclusion: 'cancelled', headSha: 'e'.repeat(40) },
    { conclusion: 'success', headSha: 'f'.repeat(40) },
  ];
  assert.equal(mainState(JSON.stringify(runs)).red, false);
  assert.equal(mainState('[]').wait, true);
  assert.equal(mainState('nope').wait, true);
  // a run still going at the newest push: not known yet, so wait (not stop)
  const going = [
    { conclusion: null, status: 'in_progress', headSha: SHA },
    { conclusion: 'success', headSha: SHA2 },
  ];
  assert.deepEqual(
    [mainState(JSON.stringify(going)).red, mainState(JSON.stringify(going)).wait],
    [false, true]
  );
  assert.equal(mainState(JSON.stringify([{ conclusion: 'timed_out', headSha: SHA }])).red, true);
});

test('mainState: a tip with no CI run waits; the run before it does not decide (f619fd86)', () => {
  const TIP = 'f'.repeat(40);
  const runs = JSON.stringify([{ conclusion: 'success', status: 'completed', headSha: SHA }]);
  const s = mainState(runs, TIP);
  assert.deepEqual([s.red, s.wait], [false, true]);
  assert.match(s.why, /no CI run for main's tip fffffff yet/);
  // the tip's own run decides, red or green; without a tip the old behaviour holds
  const own = JSON.stringify([
    { conclusion: 'failure', status: 'completed', headSha: TIP },
    ...JSON.parse(runs),
  ]);
  assert.equal(mainState(own, TIP).red, true);
  assert.equal(mainState(runs).wait, false);
  // a tip whose only run was cancelled was never tested (a push run on main is never cancelled by
  // a newer push): it waits too, and a hand-dispatched run for the tip stands in for a push run
  const cancelledTip = JSON.stringify([
    { conclusion: 'cancelled', status: 'completed', headSha: TIP, event: 'push' },
    ...JSON.parse(runs),
  ]);
  const c = mainState(cancelledTip, TIP);
  assert.deepEqual([c.wait, c.tipWait], [true, true]);
  assert.match(c.why, /tip fffffff has only a cancelled or skipped CI run/);
  const dispatched = JSON.stringify([
    { conclusion: 'success', status: 'completed', headSha: TIP, event: 'workflow_dispatch' },
  ]);
  assert.deepEqual(
    [mainState(dispatched, TIP).wait, mainState(dispatched, TIP).red],
    [false, false]
  );
  // other events on main are not main's CI
  const sched = JSON.stringify([{ conclusion: 'success', headSha: TIP, event: 'schedule' }]);
  assert.equal(mainState(sched, TIP).tipWait, true);
});

test('main tip with no run yet: the round waits, no gate; an unreadable tip waits too', () => {
  const f = fakes({
    text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
    prs: { 5: open() },
    tip: 'f'.repeat(40),
  });
  const r = round(f.deps, new Set());
  assert.deepEqual(r, { stop: null, merged: [] });
  assert.deepEqual(f.calls.gate, []);
  assert.match(f.calls.log.join('\n'), /no CI run for main's tip fffffff yet; next round/);
  const g = fakes({
    text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
    prs: { 5: open() },
    tipFail: true,
  });
  assert.deepEqual(round(g.deps, new Set()), { stop: null, merged: [] });
  assert.deepEqual(g.calls.gate, []);
  assert.match(g.calls.log.join('\n'), /main's tip unreadable/);
});

test('main tip with no run: after the waiting rounds the runner starts main CI once and posts one line; the count resets', () => {
  const h = fakes({
    text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
    prs: { 5: open() },
    tip: 'f'.repeat(40),
  });
  const tried = new Set();
  const attempts = new Map();
  const dispatches = () => h.calls.gh.filter(a => a[0] === 'workflow');
  for (let i = 1; i <= TIP_WAIT_ROUNDS + 3; i += 1) {
    round(h.deps, tried, attempts);
    assert.equal(h.calls.post.length, i < TIP_WAIT_ROUNDS ? 0 : 1, `round ${i}`);
    assert.equal(dispatches().length, i < TIP_WAIT_ROUNDS ? 0 : 1, `round ${i}`);
  }
  // Still no run after another full wait (cancelled or never appeared): started again.
  for (let i = TIP_WAIT_ROUNDS + 4; i <= TIP_WAIT_ROUNDS * 2; i += 1)
    round(h.deps, tried, attempts);
  assert.equal(dispatches().length, 2);
  assert.deepEqual(dispatches()[0], [
    'workflow',
    'run',
    'ci.yml',
    '-R',
    'Gnuminator/Foundry-VTT-MCP-Ai-Tool',
    '--ref',
    'main',
  ]);
  assert.match(h.calls.post[0], /no CI run for main's tip fffffff yet.*started it/);
  assert.deepEqual(h.calls.gate, []);
  // main becomes judgeable again: the counter is dropped
  attempts.set('main-tip-wait', 5);
  const ok = fakes({
    text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
    prs: { 5: open() },
    gates: { 5: merged(5) },
  });
  round(ok.deps, new Set(), attempts);
  assert.equal(attempts.has('main-tip-wait'), false);
});

test('main tip with no run: a failed CI start posts one line asking a person to start it', () => {
  const h = fakes({
    text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
    prs: { 5: open() },
    tip: 'f'.repeat(40),
    dispatchFail: true,
  });
  const tried = new Set();
  const attempts = new Map();
  for (let i = 1; i <= TIP_WAIT_ROUNDS + 2; i += 1) round(h.deps, tried, attempts);
  assert.equal(h.calls.post.length, 1);
  assert.match(h.calls.post[0], /starting its CI failed \(HTTP 403: no\).*gh workflow run ci\.yml/);
  assert.deepEqual(h.calls.gate, []);
});

test('gateOutcome: a drift refusal from Vitest timeouts ("gate timeout, not drift") is transient', () => {
  const slow =
    'drift: drift-check failed (guards: server tests) [infrastructure, not the PR: gate timeout, not drift: vitest tests timed out, also on a retry] (log x); last lines below';
  assert.equal(gateOutcome(1, `lane:merge: refused because ${slow}`, 5).kind, 'transient');
});

test('gateOutcome: a drift refusal marked infrastructure is transient, a plain guard failure is not', () => {
  const infra =
    'drift: drift-check failed (guards: server tests) [infrastructure, not the PR: vitest could not start a worker, also on a retry] (log x); last lines below';
  assert.equal(gateOutcome(1, `lane:merge: refused because ${infra}`, 5).kind, 'transient');
  const plain = 'drift: drift-check failed (guards: server tests) (log x); last lines below';
  assert.equal(gateOutcome(1, `lane:merge: refused because ${plain}`, 5).kind, 'refused');
});

test('gateOutcome: no run to judge on main, a list that is not a list, no run for the tip: transient', () => {
  for (const why of [
    'main red: no completed push run of ci.yml on main to judge; refusing',
    'main red: gh run list answered something that is not a list of runs; refusing',
    "main red: no push run of ci.yml for main's tip fffffff yet; refusing",
    "main red: cannot read main's tip (gh api failed: x); refusing",
  ]) {
    assert.equal(gateOutcome(1, `lane:merge: refused because ${why}`, 5).kind, 'transient', why);
  }
});

test('a head moved since the ready line is refused without running the gate', () => {
  const f = fakes({ text: backlog([['one', `PR #5 ready, head ${SHA}`]]), prs: { 5: open(SHA2) } });
  round(f.deps, new Set());
  assert.deepEqual(f.calls.gate, []);
  assert.deepEqual(f.calls.prepare, []);
  assert.match(f.calls.backlog[0][2], /head moved from aaaaaaa to bbbbbbb/);
});

test('an already merged PR is marked done; a closed one is a refusal; neither runs the gate', () => {
  const f = fakes({
    text: backlog([
      ['one', `PR #5 ready, head ${SHA}`],
      ['two', `PR #6 ready, head ${SHA2}`],
    ]),
    prs: { 5: { state: 'MERGED', headRefOid: SHA }, 6: { state: 'CLOSED', headRefOid: SHA2 } },
  });
  round(f.deps, new Set());
  assert.deepEqual(f.calls.gate, []);
  assert.deepEqual(f.calls.backlog[0], ['done', 'one', '5', '--by', 'merge-runner']);
  assert.deepEqual(f.calls.backlog[1], [
    'progress',
    'two',
    'PR #6 refused by the merge gate: PR #6 is closed',
    '--if-ready',
    `6@${SHA2}`,
  ]);
});

test('an already merged item with pi: yes or a Waiting blocker is not closed without --pi-run', () => {
  const f = fakes({
    text: backlog(
      [
        ['one', `PR #5 ready, head ${SHA}`],
        ['two', `PR #6 ready, head ${SHA2}`],
      ],
      { one: ['- pi: yes'], two: ['- blocked by: W12 (the user)'] }
    ),
    prs: { 5: { state: 'MERGED', headRefOid: SHA }, 6: { state: 'MERGED', headRefOid: SHA2 } },
  });
  round(f.deps, new Set());
  assert.equal(
    f.calls.backlog.some(a => a[0] === 'done'),
    false
  );
  assert.deepEqual(
    f.calls.backlog.map(a => [a[0], a[1], a[2].slice(0, 12), a[3], a[4]]),
    [
      ['progress', 'one', 'PR #5 merged', '--if-ready', `5@${SHA}`],
      ['progress', 'two', 'PR #6 merged', '--if-ready', `6@${SHA2}`],
    ]
  );
});

test('a merged item whose done-when names a tag, publish, ruleset step or the user OK stays open', () => {
  const f = fakes({
    text: backlog(
      [
        ['rel', `PR #5 ready, head ${SHA}`],
        ['que', `PR #6 ready, head ${SHA2}`],
      ],
      {
        rel: ['- done when: v0.29.2 tagged and published on GitHub'],
        que: ['- done when: the main ruleset has a merge_queue rule; the gate enqueues'],
      }
    ),
    prs: { 5: { state: 'MERGED', headRefOid: SHA }, 6: { state: 'MERGED', headRefOid: SHA2 } },
  });
  round(f.deps, new Set());
  assert.equal(
    f.calls.backlog.some(a => a[0] === 'done'),
    false
  );
  assert.deepEqual(
    f.calls.backlog.map(a => [a[0], a[1], a[2].slice(0, 12), a[3], a[4]]),
    [
      ['progress', 'rel', 'PR #5 merged', '--if-ready', `5@${SHA}`],
      ['progress', 'que', 'PR #6 merged', '--if-ready', `6@${SHA2}`],
    ]
  );
  assert.match(f.calls.backlog[0][2], /names a tag/);
  assert.match(f.calls.backlog[1][2], /names a ruleset change/);
});

test('a line rewritten while an earlier gate ran is read again: no gate and no refusal on the old head', () => {
  const SHA3 = 'c'.repeat(40);
  let second = `PR #6 ready, head ${SHA2}`;
  const f = fakes({
    text: () =>
      backlog([
        ['one', `PR #5 ready, head ${SHA}`],
        ['two', second],
      ]),
    prs: { 5: open(), 6: open(SHA3) },
    gates: { 5: merged(5) },
    // Lane two pushes a fix and writes a new ready line while #5 is being gated.
    afterGate: () => void (second = `PR #6 ready, head ${SHA3}`),
  });
  const r = round(f.deps, new Set());
  assert.deepEqual(r.merged, [5]);
  assert.deepEqual(f.calls.gate, [5], 'the new line waits for the next round');
  assert.deepEqual(f.calls.backlog, [['done', 'one', '5', '--by', 'merge-runner']]);
  assert.deepEqual(f.calls.post, []);
  // Next round: the new head is gated.
  round(f.deps, new Set(['5@' + SHA]));
  assert.deepEqual(f.calls.gate, [5, 6]);
});

test('a gate run that ends without its merged line but the PR is merged on GitHub: done, not refused', () => {
  const prs = { 5: open() };
  const f = fakes({
    text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
    prs,
    gates: { 5: { status: 1, stdout: 'lane:merge: refused because unexpected error: killed' } },
    afterGate: () => void (prs[5] = { state: 'MERGED', headRefOid: SHA }),
  });
  const r = round(f.deps, new Set());
  assert.deepEqual(r.merged, [5]);
  assert.deepEqual(f.calls.backlog, [['done', 'one', '5', '--by', 'merge-runner']]);
  assert.deepEqual(f.calls.post, []);
});

test('CI still running after the wait (exit 5): no write, tried again next round', () => {
  const f = fakes({
    text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
    prs: { 5: open() },
    gates: {
      5: { status: 5, stdout: 'lane:merge: wait-ci ended: exit 5, timed out waiting for CI' },
    },
  });
  const tried = new Set();
  round(f.deps, tried);
  round(f.deps, tried);
  assert.deepEqual(f.calls.gate, [5, 5]);
  assert.deepEqual(f.calls.backlog, []);
  assert.deepEqual(f.calls.post, []);
});

test('a gate checkout problem stops the runner without touching the item', () => {
  const f = fakes({
    text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
    prs: { 5: open() },
    prepare: 'x is not clean',
  });
  const r = round(f.deps, new Set());
  assert.match(r.stop ?? '', /not clean/);
  assert.deepEqual(f.calls.gate, []);
  assert.deepEqual(f.calls.backlog, []);
  assert.equal(f.calls.post.length, 1);
});

test('no ready line: nothing is asked of GitHub', () => {
  const f = fakes({ text: backlog([['one', 'PR #5 draft']]) });
  assert.deepEqual(round(f.deps, new Set()), { stop: null, merged: [] });
  assert.deepEqual(f.calls.gh, []);
  const g = fakes({ text: null });
  assert.deepEqual(round(g.deps, new Set()), { stop: null, merged: [] });
});

test('gateOutcome reads the merged line, the refusal line and the wait verdict', () => {
  assert.equal(gateOutcome(0, 'lane:merge: merged #5 at abc; merge train 1/4', 5).kind, 'merged');
  assert.equal(
    gateOutcome(0, 'lane:merge: merged #55 at abc', 5).kind,
    'transient',
    'another PR number'
  );
  assert.equal(
    gateOutcome(0, 'lane:merge: OK #5 at abc (dry run, nothing merged)', 5).kind,
    'transient'
  );
  assert.deepEqual(
    gateOutcome(
      1,
      'lane:merge: refused because (1) a (2) b\nlane:merge: wait-ci ended: exit 1, refused',
      5
    ),
    {
      kind: 'refused',
      reason: '(1) a (2) b',
    }
  );
  assert.equal(
    gateOutcome(5, 'lane:merge: wait-ci ended: exit 5, timed out waiting for CI', 5).kind,
    'wait'
  );
  assert.match(gateOutcome(9, '', 5).reason, /exit 9 and no reason line/);
});

test('the gate never gets a dry-run, force, skip, no-changelog or train flag; nothing runs live:roundtrip', () => {
  const args = gateArgs(5, 'V');
  assert.deepEqual(args, ['5', '--wait-ci', '--vault', 'V']);
  assert.deepEqual(GATE_FLAGS, ['--wait-ci']);
  const src = fs.readFileSync(path.join(here, 'merge-runner.mjs'), 'utf8');
  // Code only: the header comment names what it never does, and the Discord line asks a session for
  // the roundtrip (that one string is the only place it may appear).
  const code = src
    .replace(/\/\*\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '')
    .replace(`'${TRAIN_FULL_LINE}'`, '');
  for (const bad of [
    '--dry-run',
    '--force',
    '--no-changelog',
    '--train-reset',
    '--skip',
    '--admin',
    'live:roundtrip',
  ]) {
    assert.ok(!code.includes(bad), `merge-runner.mjs code names ${bad}`);
  }
});

test('lock: a second runner exits 1 while the first holds it; a dead holder is taken over', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'merge-runner-lock-'));
  try {
    const file = path.join(dir, 'merge-runner.lock');
    // The holder is another live process (this test's parent), as a second runner would see it.
    const first = takeRunnerLock(file, process.ppid);
    assert.equal(first.ok, true);
    const f = fakes({ text: null });
    const code = await main(['--once'], { deps: f.deps, lockFile: file, isRunner: () => true });
    assert.equal(code, 1);
    assert.match(f.calls.log[0], /another merge runner runs \(pid \d+/);
    assert.match(f.calls.post[0], /^merge runner not started: another merge runner runs/);
    // A live pid that is not a merge runner (Windows reuses pids after a logoff) is taken over.
    const g0 = fakes({ text: null });
    assert.equal(
      await main(['--once'], { deps: g0.deps, lockFile: file, isRunner: () => false }),
      0
    );
    assert.equal(fs.existsSync(file), false);
    if (first.ok) first.release();
    // A pid that is gone: start a child, let it end, write its pid.
    const child = spawn(process.execPath, ['-e', '0']);
    await new Promise(res => child.on('exit', res));
    fs.writeFileSync(file, `${child.pid}\n`);
    const g = fakes({ text: null });
    assert.equal(await main(['--once'], { deps: g.deps, lockFile: file }), 0);
    assert.equal(fs.existsSync(file), false, 'released on exit');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('main: loops until a round stops, then exits 3 and releases the lock', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'merge-runner-loop-'));
  try {
    const file = path.join(dir, 'merge-runner.lock');
    const f = fakes({
      text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
      prs: { 5: open() },
      main: RED,
    });
    let slept = 0;
    const code = await main([], { deps: f.deps, lockFile: file, sleep: async () => void slept++ });
    assert.equal(code, 3);
    assert.equal(slept, 0);
    assert.equal(fs.existsSync(file), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('main: heartbeat while it lives, exit reason at the end; a repeated red stop posts once', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'merge-runner-beat-'));
  try {
    const file = path.join(dir, 'merge-runner.lock');
    const beat = path.join(dir, 'merge-runner.heartbeat.json');
    const mk = () =>
      fakes({
        text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
        prs: { 5: open() },
        main: RED,
      });
    const first = mk();
    assert.equal(await main([], { deps: first.deps, lockFile: file, sleep: async () => {} }), 3);
    const hb = JSON.parse(fs.readFileSync(beat, 'utf8'));
    assert.match(hb.exit, /^main is red/);
    assert.equal(hb.pid, process.pid);
    assert.equal(first.calls.post.length, 1);
    // The scheduled repeat starts it again: main is still red, same stop, no second #pr-log post.
    const second = mk();
    assert.equal(await main([], { deps: second.deps, lockFile: file, sleep: async () => {} }), 3);
    assert.equal(second.calls.post.length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('main: a gate end that is not the PR fault is refused after three rounds, not retried forever', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'merge-runner-retry-'));
  try {
    const f = fakes({
      text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
      prs: { 5: open() },
      gates: {
        5: {
          status: 1,
          stdout: 'lane:merge: refused because wait-ci: gh pr view 5 failed 3 times in a row: x',
        },
      },
    });
    let slept = 0;
    // a refused head is in `tried`, so the loop ends only because we stop it after a few rounds
    const code = await main(['--once'], { deps: f.deps, lockFile: path.join(dir, 'l') });
    assert.equal(code, 0);
    const g = fakes({
      text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
      prs: { 5: open() },
      gates: { 5: { status: 1, stdout: 'lane:merge: refused because unexpected error: boom' } },
    });
    const dep = { ...g.deps };
    dep.gate = pr => {
      const r = g.deps.gate(pr);
      if (g.calls.gate.length >= 3) dep.post('x');
      return r;
    };
    const stop = Symbol('stop');
    const sleep = async () => {
      slept++;
      if (slept > 6) throw stop;
    };
    await assert.rejects(
      main([], { deps: dep, lockFile: path.join(dir, 'l2'), sleep }),
      e => e === stop
    );
    assert.equal(g.calls.gate.length, 3, 'three tries, then refused and not tried again');
    assert.match(g.calls.backlog[0][2], /refused by the merge gate/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('gateOutcome: main going red keeps the ready line; an unreadable main is transient', () => {
  assert.equal(
    gateOutcome(
      1,
      "lane:merge: refused because main red: main's last completed push run of ci.yml failed (run 9: failure)",
      5
    ).kind,
    'main-red'
  );
  assert.equal(
    gateOutcome(1, "lane:merge: refused because main red: cannot read main's CI runs (x)", 5).kind,
    'transient'
  );
});

test('gateOutcome: every real passing reason is transient, a review refusal is not', () => {
  for (const why of [
    'wait-ci: gh pr view 977 failed 3 times in a row: x',
    'pr: gh pr view 977 failed: x',
    'wait-ci: git fetch aitool main failed after the wait (x)',
    'wait-ci: the gate on aitool/main changed during the wait (or this copy cannot be read); start again',
    'pr: mergeable is UNKNOWN; merge main into the branch and resolve conflicts',
    'unexpected error: boom',
    'merge: gh pr merge exited 1: non-200 OK status code: 502 Bad Gateway body: "<html>"',
    'merge: gh pr merge exited 1: HTTP 503: Service Unavailable',
    // Exact texts from merge-runner.log, 2026-11-15.
    'merge: gh pr merge exited 1: EOF',
    'merge: gh pr merge exited 1: GraphQL: Something went wrong while executing your query on 2026-11-15T10:58:28Z. Please include `CCFD:2AE723:E4AFFDA:15B1450C:6AF9904A` when reporting this issue.',
  ]) {
    assert.equal(gateOutcome(1, `lane:merge: refused because ${why}`, 5).kind, 'transient', why);
  }
  for (const why of [
    'review: no note says Merge',
    'merge: gh pr merge exited 1: non-200 OK status code: 422 Unprocessable Entity',
    'merge: gh pr merge exited 1: HTTP 405: Pull Request is not mergeable',
    'ci: failing: deploy HTTP 502 smoke (FAILURE)',
    'merge: gh pr merge exited 1: HTTP 5020: odd',
    'merge: gh pr merge exited 1: EOF while parsing the body',
    'merge: gh pr merge exited 1: X Pull request Gnuminator/Foundry-VTT-MCP-Ai-Tool#1055 is not mergeable: the base branch policy prohibits the merge.',
  ]) {
    assert.equal(gateOutcome(1, `lane:merge: refused because ${why}`, 5).kind, 'refused', why);
  }
});

test('defaultGateCheckout: .aux/gate in the project folder, the old -gate sibling until it is moved', () => {
  const repo = path.join('x', 'Foundry VTT AI Tool');
  const next = path.join(repo, '.aux', 'gate');
  const old = `${repo}-gate`;
  assert.equal(
    defaultGateCheckout(repo, () => false),
    next,
    'a fresh install gets the new place'
  );
  assert.equal(
    defaultGateCheckout(repo, p => p === old),
    old,
    'not moved yet: the old sibling'
  );
  assert.equal(
    defaultGateCheckout(repo, () => true),
    next,
    'both there: the new place'
  );
});

test('parseArgs: the gate checkout defaults to the project folder .aux/gate, or the old sibling -gate', () => {
  const o = parseArgs([]);
  assert.match(o.checkout, /(-gate|[\\/]\.aux[\\/]gate)$/);
  assert.doesNotMatch(o.checkout, /[\\/]\.claude[\\/]worktrees[\\/]/);
  assert.equal(parseArgs(['--once', '--interval', '30']).interval, 30);
  assert.throws(() => parseArgs(['--interval', '1']), /at least 10/);
  assert.throws(() => parseArgs(['--force']), /unknown argument/);
});

test('mainCopy: with a folder it writes the entry file and the folder of main beside it', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'merge-runner-copy-'));
  const git = (/** @type {string[]} */ args) =>
    spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
      cwd: root,
      encoding: 'utf8',
    });
  try {
    git(['init', '-q']);
    fs.mkdirSync(path.join(root, 'scripts', 'gate'), { recursive: true });
    fs.writeFileSync(path.join(root, 'scripts', 'gate.mjs'), 'entry\n');
    fs.writeFileSync(path.join(root, 'scripts', 'gate', 'a.mjs'), 'module a\n');
    git(['add', '.']);
    git(['commit', '-q', '-m', 'x']);
    git(['update-ref', 'refs/remotes/aitool/main', 'HEAD']);
    const lone = mainCopy(root, 'scripts/gate.mjs');
    assert.ok(lone);
    assert.equal(fs.existsSync(path.join(path.dirname(lone.file), 'gate')), false);
    lone.cleanup();
    const full = mainCopy(root, 'scripts/gate.mjs', 'scripts/gate');
    assert.ok(full);
    assert.equal(fs.readFileSync(full.file, 'utf8'), 'entry\n');
    assert.equal(
      fs.readFileSync(path.join(path.dirname(full.file), 'gate', 'a.mjs'), 'utf8'),
      'module a\n'
    );
    full.cleanup();
    assert.equal(mainCopy(root, 'scripts/missing.mjs', 'scripts/gate'), null);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('prepareCheckout: refuses a folder that is not its own top level, and a dirty one', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'merge-runner-co-'));
  const git = (/** @type {string} */ cwd, /** @type {string[]} */ args) =>
    spawnSync('git', args, { cwd, encoding: 'utf8' });
  try {
    git(root, ['init', '-q']);
    const sub = path.join(root, 'empty-worktree');
    fs.mkdirSync(sub);
    assert.match(prepareCheckout(sub, { pr: 1, head: SHA }) ?? '', /not its own git checkout/);
    fs.writeFileSync(path.join(root, 'stray.txt'), 'x');
    assert.match(prepareCheckout(root, { pr: 1, head: SHA }) ?? '', /not clean/);
    assert.match(
      prepareCheckout(path.join(root, 'missing'), { pr: 1, head: SHA }) ?? '',
      /does not exist/
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('main CI still running at the newest push: no gate, no stop, next round', () => {
  const f = fakes({
    text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
    prs: { 5: open() },
    main: JSON.stringify([{ conclusion: '', status: 'in_progress', headSha: SHA2 }]),
  });
  assert.deepEqual(round(f.deps, new Set()), { stop: null, merged: [] });
  assert.deepEqual(f.calls.gate, []);
  assert.deepEqual(f.calls.post, []);
});

/** Main's tip CI is running; the run before it is `prev`. */
const RUNNING = prev =>
  JSON.stringify([
    { conclusion: '', status: 'in_progress', headSha: SHA2, event: 'push' },
    { conclusion: prev, status: 'completed', headSha: 'c'.repeat(40), event: 'push' },
  ]);

test('main CI running, last completed run green, the PR CI ran on main tip: no wait, the gate runs', () => {
  const asked = [];
  const f = fakes({
    text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
    prs: { 5: open() },
    gates: { 5: merged(5) },
    main: RUNNING('success'),
  });
  f.deps.baseCurrent = (r, tip) => (asked.push([r.pr, tip]), true);
  assert.deepEqual(round(f.deps, new Set()), { stop: null, merged: [5] });
  assert.deepEqual(f.calls.gate, [5]);
  assert.deepEqual(asked, [[5, SHA2]]);
});

test('main CI running and the PR CI ran on an older main (stale base): waits as before', () => {
  const f = fakes({
    text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
    prs: { 5: open() },
    main: RUNNING('success'),
  });
  f.deps.baseCurrent = () => false;
  assert.deepEqual(round(f.deps, new Set()), { stop: null, merged: [] });
  assert.deepEqual(f.calls.gate, []);
  // no dependency at all (older callers): waits too
  delete f.deps.baseCurrent;
  assert.deepEqual(round(f.deps, new Set()), { stop: null, merged: [] });
  assert.deepEqual(f.calls.gate, []);
});

test('main CI running after a red run: no skip, the base is not even asked', () => {
  const f = fakes({
    text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
    prs: { 5: open() },
    main: RUNNING('failure'),
  });
  f.deps.baseCurrent = () => assert.fail('must not be asked');
  assert.deepEqual(round(f.deps, new Set()), { stop: null, merged: [] });
  assert.deepEqual(f.calls.gate, []);
});

test('a finished red main still stops the runner, whatever the PR base is', () => {
  const f = fakes({
    text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
    prs: { 5: open() },
    main: RED,
  });
  f.deps.baseCurrent = () => true;
  const r = round(f.deps, new Set());
  assert.match(r.stop, /main is red/);
  assert.deepEqual(f.calls.gate, []);
});

test('mainState: a running tip run reports whether the run before it passed', () => {
  assert.deepEqual(
    [mainState(RUNNING('success'), SHA2).running, mainState(RUNNING('success'), SHA2).prevGreen],
    [true, true]
  );
  assert.equal(mainState(RUNNING('failure'), SHA2).prevGreen, false);
  const three = (mid, last, attempt = 1) =>
    JSON.stringify([
      { conclusion: '', status: 'in_progress', headSha: SHA2, event: 'push', attempt },
      { conclusion: mid, status: 'completed', headSha: 'e'.repeat(40), event: 'push' },
      { conclusion: last, status: 'completed', headSha: 'c'.repeat(40), event: 'push' },
    ]);
  assert.equal(mainState(three('cancelled', 'success'), SHA2).prevGreen, true);
  assert.equal(mainState(three('cancelled', 'failure'), SHA2).prevGreen, false);
  // a running rerun (attempt 2) is main red to the gate: never skipped
  assert.equal(mainState(three('success', 'success', 2), SHA2).prevGreen, false);
});

test('testedOnTip: head contains the tip, or a green PR run was created after the tip commit', () => {
  const tipDate = '2026-11-16T18:00:00Z';
  const run = (createdAt, conclusion = 'success', event = 'pull_request') => ({
    createdAt,
    conclusion,
    event,
  });
  assert.equal(testedOnTip({ behindBy: 0, tipDate: '', runs: [] }), true);
  assert.equal(testedOnTip({ behindBy: 2, tipDate, runs: [run('2026-11-16T18:05:00Z')] }), true);
  assert.equal(testedOnTip({ behindBy: 2, tipDate, runs: [run('2026-11-16T17:59:00Z')] }), false);
  // two minutes of slack after the tip commit
  assert.equal(testedOnTip({ behindBy: 2, tipDate, runs: [run('2026-11-16T18:01:00Z')] }), false);
  assert.equal(testedOnTip({ behindBy: 2, tipDate, runs: [run('2026-11-16T18:03:00Z')] }), true);
  assert.equal(
    testedOnTip({ behindBy: 2, tipDate, runs: [run('2026-11-16T18:05:00Z', 'failure')] }),
    false
  );
  assert.equal(
    testedOnTip({
      behindBy: null,
      tipDate,
      runs: [run('2026-11-16T18:05:00Z', 'success', 'push')],
    }),
    false
  );
  assert.equal(
    testedOnTip({ behindBy: 1, tipDate: 'nope', runs: [run('2026-11-16T18:05:00Z')] }),
    false
  );
});

test('makeBaseDeps: reads compare, tip date and the head runs; a failed read is false', () => {
  const seen = [];
  const answers = (cmp, tipDate, runs) => (cmd, args) => {
    seen.push(args);
    if (args[1].includes('/compare/')) return cmp;
    if (args[1].includes('/commits/')) return tipDate;
    return runs;
  };
  const ok = s => ({ status: 0, stdout: s, stderr: '' });
  const bad = { status: 1, stdout: '', stderr: 'x' };
  const green = ok(
    JSON.stringify([
      { event: 'pull_request', conclusion: 'success', createdAt: '2026-11-16T19:00:00Z' },
    ])
  );
  const mk = sh => makeBaseDeps({ sh, repo: 'o/r' }).baseCurrent({ head: SHA }, SHA2);
  assert.equal(mk(answers(ok('0\n'), bad, bad)), true);
  assert.equal(mk(answers(ok('3\n'), ok('2026-11-16T18:00:00Z\n'), green)), true);
  assert.deepEqual(seen[0], ['api', `repos/o/r/compare/${SHA2}...${SHA}`, '--jq', '.behind_by']);
  assert.equal(mk(answers(ok('3\n'), ok('2026-11-16T18:00:00Z\n'), green)), true);
  assert.deepEqual(seen.at(-1), [
    'run',
    'list',
    '-R',
    'o/r',
    '-w',
    'ci.yml',
    '--commit',
    SHA,
    '-L',
    '10',
    '--json',
    'event,conclusion,createdAt',
  ]);
  assert.equal(mk(answers(ok('\n'), bad, bad)), false, 'an empty answer is not 0 behind');
  assert.equal(mk(answers(ok('3\n'), bad, green)), false);
  assert.equal(mk(answers(bad, ok('2026-11-16T18:00:00Z\n'), ok('not json'))), false);
});

test('main CI unreadable (gh fails): wait, do not stop', () => {
  const f = fakes({ text: backlog([['one', `PR #5 ready, head ${SHA}`]]), prs: { 5: open() } });
  const gh = f.deps.gh;
  f.deps.gh = args =>
    args[0] === 'run' ? { status: 1, stdout: '', stderr: 'no network' } : gh(args);
  assert.deepEqual(round(f.deps, new Set()), { stop: null, merged: [] });
  assert.deepEqual(f.calls.gate, []);
});

test('a gate end that is not the PR fault is retried, then refused after three tries', () => {
  const f = fakes({
    text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
    prs: { 5: open() },
    gates: {
      5: { status: 1, stdout: 'lane:merge: refused because pr: mergeable is UNKNOWN; merge main' },
    },
  });
  const tried = new Set();
  const attempts = new Map();
  round(f.deps, tried, attempts);
  round(f.deps, tried, attempts);
  assert.deepEqual(f.calls.backlog, [], 'two tries: nothing written yet');
  round(f.deps, tried, attempts);
  assert.equal(f.calls.gate.length, 3);
  assert.match(f.calls.backlog[0][2], /refused by the merge gate/);
});

test('a GitHub blip (EOF, GraphQL error) gets exactly three gate runs, not two, then is refused', () => {
  for (const why of [
    'merge: gh pr merge exited 1: EOF',
    'merge: gh pr merge exited 1: GraphQL: Something went wrong while executing your query on 2026-11-15T12:42:52Z. Please include `EDB8:17DCB2:F3683EE:17142E01:6AF9A8C2` when reporting this issue.',
  ]) {
    const f = fakes({
      text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
      prs: { 5: open() },
      gates: { 5: { status: 1, stdout: `lane:merge: refused because ${why}` } },
    });
    const tried = new Set();
    const attempts = new Map();
    round(f.deps, tried, attempts);
    round(f.deps, tried, attempts);
    assert.equal(f.calls.gate.length, 2);
    assert.deepEqual(f.calls.backlog, [], `${why}: ready line kept after two tries`);
    round(f.deps, tried, attempts);
    assert.equal(f.calls.gate.length, 3, why);
    assert.match(f.calls.backlog[0][2], /refused by the merge gate/);
  }
});

test('a gate killed at the time limit stops the runner (leftover processes)', () => {
  const f = fakes({
    text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
    prs: { 5: open() },
    gates: { 5: { status: 1, stdout: 'x\nmerge-runner: gate killed at the time limit' } },
  });
  const r = round(f.deps, new Set());
  assert.match(r.stop ?? '', /killed at the time limit/);
  assert.equal(f.calls.post.length, 1);
});

// ---- merge queue (github-merge-queue) -----------------------------------------------------------

const enqueued = n => ({
  status: 0,
  stdout: `lane:merge: enqueued #${n} at aaaaaaa; merge train 1/4`,
});
const queueAnswer = (state, isInMergeQueue) => ({
  status: 0,
  stdout: JSON.stringify({ data: { repository: { pullRequest: { state, isInMergeQueue } } } }),
  stderr: '',
});

/** fakes() with a queue answer per PR for `gh api graphql`, and the queue extras. */
function queueFakes(o) {
  const f = fakes(o);
  const base = f.deps.gh;
  f.calls.train = [];
  f.calls.rerun = [];
  f.deps.gh = args => {
    if (args[0] === 'api' && args[1] === 'graphql') {
      f.calls.gh.push(args);
      const n = Number(/number:(\d+)/.exec(args[3])[1]);
      return o.queue[n]();
    }
    if (args[0] === 'run' && args[1] === 'rerun') {
      f.calls.rerun.push(args[2]);
      return { status: o.rerunFails ? 1 : 0, stdout: '', stderr: 'nope' };
    }
    return base(args);
  };
  f.deps.queueOn = () => o.queueOn ?? true;
  f.deps.ghosts = () => o.ghosts ?? [];
  f.deps.trainRemove = pr => f.calls.train.push(pr);
  return f;
}

test('gateOutcome: an enqueued line (exit 0) is its own outcome, not a merge', () => {
  const line = n => `lane:merge: enqueued #${n} at abc1234; merge train 1/4`;
  assert.equal(gateOutcome(0, line(5), 5).kind, 'enqueued');
  assert.notEqual(gateOutcome(0, line(6), 5).kind, 'enqueued');
});

test('enqueuedItems: only the enqueued line of an item, with its full head', () => {
  const text = backlog([
    ['one', enqueuedLine(5, SHA)],
    ['two', `PR #6 ready, head ${SHA2}`],
  ]);
  assert.deepEqual(enqueuedItems(text), [{ id: 'one', pr: 5, head: SHA }]);
  assert.deepEqual(readyItems(text), [{ id: 'two', pr: 6, head: SHA2 }]);
});

test('queue: an enqueued gate end replaces the ready line, does not mark done, and is not gated again', () => {
  const f = queueFakes({
    text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
    prs: { 5: open() },
    gates: { 5: enqueued(5) },
    queue: {},
  });
  const tried = new Set();
  const r = round(f.deps, tried);
  assert.deepEqual(r, { stop: null, merged: [] });
  assert.deepEqual(f.calls.backlog, [
    ['progress', 'one', enqueuedLine(5, SHA), '--if-ready', `5@${SHA}`],
  ]);
  assert.ok(tried.has(`5@${SHA}`));
});

test('queue: with a queue, a main CI run still going does not hold the next PR back; without one it does', () => {
  const running = JSON.stringify([{ conclusion: '', status: 'in_progress', headSha: SHA2 }]);
  const mk = queueOn =>
    queueFakes({
      text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
      prs: { 5: open() },
      gates: { 5: enqueued(5) },
      main: running,
      queueOn,
      queue: {},
    });
  const on = mk(true);
  round(on.deps, new Set());
  assert.deepEqual(on.calls.gate, [5]);
  const off = mk(false);
  round(off.deps, new Set());
  assert.deepEqual(off.calls.gate, []);
});

test('queue: a queued PR that the queue merged is marked done without --if-ready', () => {
  const f = queueFakes({
    text: backlog([['one', enqueuedLine(5, SHA)]]),
    prs: { 5: { state: 'MERGED', body: 'Backlog: one' } },
    queue: { 5: () => queueAnswer('MERGED', false) },
  });
  const r = round(f.deps, new Set());
  assert.deepEqual(r.merged, [5]);
  assert.deepEqual(f.calls.backlog, [['done', 'one', '5', '--by', 'merge-runner']]);
  assert.match(f.calls.post[0], /#5 merged by the merge queue/);
});

test('queue: still in the queue changes nothing', () => {
  const f = queueFakes({
    text: backlog([['one', enqueuedLine(5, SHA)]]),
    queue: { 5: () => queueAnswer('OPEN', true) },
  });
  assert.deepEqual(round(f.deps, new Set()), { stop: null, merged: [] });
  assert.deepEqual(f.calls.backlog, []);
  assert.deepEqual(f.calls.post, []);
});

test('queue: a failed group (open, out of the queue) is confirmed in a second round, then off the train with one line', () => {
  const f = queueFakes({
    text: backlog([['one', enqueuedLine(5, SHA)]]),
    queue: { 5: () => queueAnswer('OPEN', false) },
  });
  const tried = new Set();
  const attempts = new Map();
  round(f.deps, tried, attempts);
  assert.deepEqual(f.calls.train, [], 'one sighting is not enough');
  assert.deepEqual(f.calls.backlog, []);
  round(f.deps, tried, attempts);
  assert.deepEqual(f.calls.train, [5]);
  assert.equal(f.calls.backlog.length, 1);
  assert.match(f.calls.backlog[0][2], /left the merge queue without merging/);
  assert.deepEqual(f.calls.backlog[0].slice(-2), ['--pr', '5'], 'M1: names its PR, keeps others');
  assert.equal(f.calls.post.length, 1);
  round(f.deps, tried, attempts);
  assert.equal(f.calls.backlog.length, 1, 'not handled twice');
});

test('queue: a gate killed after it enqueued the PR is followed as enqueued, not stopped on', () => {
  const f = queueFakes({
    text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
    prs: { 5: open() },
    gates: { 5: { status: 1, stdout: 'x\nmerge-runner: gate killed at the time limit' } },
    queue: { 5: () => queueAnswer('OPEN', true) },
  });
  const trainAdds = [];
  f.deps.trainAdd = (pr, head) => trainAdds.push([pr, head]);
  const r = round(f.deps, new Set());
  assert.equal(r.stop, null);
  assert.deepEqual(f.calls.backlog, [
    ['progress', 'one', enqueuedLine(5, SHA), '--if-ready', `5@${SHA}`],
  ]);
  assert.deepEqual(trainAdds, [[5, SHA]], 'the gate died before its train write');
});

test('queue: a 5xx on gh pr merge after GitHub queued the PR is followed as enqueued', () => {
  const f = queueFakes({
    text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
    prs: { 5: open() },
    gates: {
      5: {
        status: 1,
        stdout:
          'lane:merge: refused because merge: gh pr merge exited 1: non-200 OK status code: 502 Bad Gateway body: "x"',
      },
    },
    queue: { 5: () => queueAnswer('OPEN', true) },
  });
  const trainAdds = [];
  f.deps.trainAdd = (pr, head) => trainAdds.push([pr, head]);
  const r = round(f.deps, new Set());
  assert.equal(r.stop, null);
  assert.deepEqual(f.calls.backlog, [
    ['progress', 'one', enqueuedLine(5, SHA), '--if-ready', `5@${SHA}`],
  ]);
  assert.deepEqual(f.calls.post, [], 'no refusal posted');
  assert.deepEqual(trainAdds, [[5, SHA]]);
});

test('queue: a real gate refusal of a PR that is queued stays a refusal, with the hint, and no train add', () => {
  const f = queueFakes({
    text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
    prs: { 5: open() },
    gates: { 5: { status: 1, stdout: 'lane:merge: refused because review: no Opus note' } },
    queue: { 5: () => queueAnswer('OPEN', true) },
  });
  const trainAdds = [];
  f.deps.trainAdd = (pr, head) => trainAdds.push([pr, head]);
  round(f.deps, new Set());
  assert.equal(f.calls.backlog.length, 1);
  assert.match(f.calls.backlog[0][2], /refused by the merge gate: review: no Opus note/);
  assert.match(f.calls.backlog[0][2], /already in the merge queue/);
  assert.match(f.calls.post[0], /already in the merge queue/);
  assert.deepEqual(trainAdds, []);
});

test('queue: a line replaced while the runner decides it left the queue is not overwritten', () => {
  let reads = 0;
  const f = queueFakes({
    text: () => {
      reads += 1;
      return reads === 1
        ? backlog([['one', enqueuedLine(5, SHA)]])
        : backlog([['one', `PR #5 ready, head ${SHA2}`]]);
    },
    queue: { 5: () => queueAnswer('OPEN', false) },
  });
  const tried = new Set();
  const attempts = new Map([[`q5@${SHA}`, 1]]);
  round(f.deps, tried, attempts);
  assert.deepEqual(f.calls.backlog, []);
  assert.deepEqual(f.calls.post, []);
});

test('queue: an unreadable queue state waits for the next round', () => {
  const f = queueFakes({
    text: backlog([['one', enqueuedLine(5, SHA)]]),
    queue: { 5: () => ({ status: 1, stdout: '', stderr: 'HTTP 502' }) },
  });
  assert.deepEqual(round(f.deps, new Set()), { stop: null, merged: [] });
  assert.deepEqual(f.calls.backlog, []);
  assert.deepEqual(f.calls.train, []);
});

test('findGhosts: a completed run with a check in progress for over 20 minutes; nothing else', () => {
  const now = Date.parse('2026-11-13T20:00:00Z');
  const at = min => new Date(now - min * 60_000).toISOString();
  const runs = [
    { databaseId: 1, status: 'completed' },
    { databaseId: 2, status: 'in_progress' },
    { databaseId: 3, status: 'completed' },
  ];
  const checks = {
    1: [
      { name: 'build-test (Node 24)', status: 'in_progress', startedAt: at(31) },
      { name: 'python-tests (Python 3.12)', status: 'completed', startedAt: at(40) },
    ],
    2: [{ name: 'running', status: 'in_progress', startedAt: at(90) }],
    3: [{ name: 'fresh', status: 'in_progress', startedAt: at(5) }],
  };
  assert.deepEqual(findGhosts(runs, checks, now), [{ run: 1, names: ['build-test (Node 24)'] }]);
});

test('ghost check: one rerun and one Discord line per run, never a second', () => {
  const f = queueFakes({
    text: backlog([]),
    queue: {},
    ghosts: [{ run: 43475526555, names: ['build-test (Node 24)'] }],
  });
  const tried = new Set();
  round(f.deps, tried);
  round(f.deps, tried);
  assert.deepEqual(f.calls.rerun, ['43475526555']);
  assert.equal(f.calls.post.length, 1);
  assert.match(f.calls.post[0], /43475526555.*stuck in progress.*rerun started/);
});

test('ghost check: a rerun that fails is said so in the Discord line', () => {
  const f = queueFakes({
    text: backlog([]),
    queue: {},
    rerunFails: true,
    ghosts: [{ run: 7, names: ['x'] }],
  });
  round(f.deps, new Set());
  assert.match(f.calls.post[0], /rerun failed/);
});

// ---- Backlog-part: multi-PR items stay open -------------------------------------------------------

test('isPartOnly: Backlog-part names the item, Backlog closes it, both lines for one id close it', () => {
  assert.equal(isPartOnly('x\nBacklog-part: one\n', 'one'), true);
  assert.equal(isPartOnly('Backlog-part: `one`, two', 'two'), true);
  assert.equal(isPartOnly('Backlog: one', 'one'), false);
  assert.equal(isPartOnly('Backlog-part: one\nBacklog: one', 'one'), false);
  assert.equal(isPartOnly('Backlog-part: other', 'one'), false);
  assert.equal(isPartOnly('', 'one'), false);
});

test('Backlog-part PR merged: a progress line, no done; the item stays open (PR 1003 on 2026-11-13)', () => {
  const f = fakes({
    text: backlog([['server-harness-migration', `PR #1003 ready, head ${SHA}`]]),
    prs: {
      1003: {
        ...open(),
        body: 'Backlog-part: server-harness-migration',
        mergeCommit: { oid: 'abcdef0123456789' },
      },
    },
    gates: { 1003: merged(1003) },
  });
  round(f.deps, new Set());
  assert.deepEqual(f.calls.backlog, [
    [
      'progress',
      'server-harness-migration',
      'part PR #1003 landed on main (abcdef0)',
      '--if-ready',
      `1003@${SHA}`,
    ],
  ]);
  assert.equal(
    isMerged({ fields: new Map([['progress', ['part PR #1003 landed on main (abcdef0)']]]) }),
    false
  );
});

test('Backlog-part: an unreadable PR body keeps the item open (a progress line, no done)', () => {
  const f = fakes({
    text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
    prs: { 5: open() },
    gates: { 5: merged(5) },
  });
  const gh = f.deps.gh;
  f.deps.gh = args =>
    args.includes('body,mergeCommit') ? { status: 1, stdout: '', stderr: 'HTTP 502' } : gh(args);
  round(f.deps, new Set());
  assert.equal(f.calls.backlog.length, 1);
  assert.equal(f.calls.backlog[0][0], 'progress');
  assert.match(f.calls.backlog[0][2], /body unreadable/);
});

test('Backlog-part through the merge queue: --pr instead of --if-ready (M1), sha from the PR', () => {
  const f = fakes({
    text: backlog([['one', enqueuedLine(5, SHA)]]),
    prs: { 5: { ...open(), body: 'Backlog-part: one', mergeCommit: { oid: 'abcdef0123' } } },
  });
  const gh = f.deps.gh;
  f.deps.gh = args =>
    args[0] === 'api' && args[1] === 'graphql'
      ? {
          status: 0,
          stdout: JSON.stringify({ data: { repository: { pullRequest: { state: 'MERGED' } } } }),
          stderr: '',
        }
      : gh(args);
  round(f.deps, new Set());
  assert.deepEqual(f.calls.backlog, [
    ['progress', 'one', 'part PR #5 landed on main (abcdef0)', '--pr', '5'],
  ]);
});

test('M5: the train tick runs before each gate, and a stop from it ends the round before the gate', () => {
  const f = fakes({
    text: backlog([
      ['one', `PR #5 ready, head ${SHA}`],
      ['two', `PR #6 ready, head ${'b'.repeat(40)}`],
    ]),
    prs: { 5: { ...open(), body: 'Backlog: one' } },
    gates: { 5: merged(5) },
  });
  let ticks = 0;
  const r = roundWith(f.deps, new Set(), new Map(), () => (++ticks === 2 ? { stop: 'red' } : {}));
  assert.equal(ticks, 2, 'before the first gate and before the second');
  assert.equal(r.stop, 'red');
  assert.deepEqual(r.merged, [5]);
});

test('Backlog line PR merged: done, as before', () => {
  const f = fakes({
    text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
    prs: { 5: { ...open(), body: 'Backlog: one' } },
    gates: { 5: merged(5) },
  });
  round(f.deps, new Set());
  assert.deepEqual(f.calls.backlog, [['done', 'one', '5', '--by', 'merge-runner']]);
});

test('a refresh whose ready-line write fails posts the postFailed text, not the success text', () => {
  const f = fakes({
    text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
    prs: { 5: open() },
    gates: {
      5: {
        status: 1,
        stdout:
          'lane:merge: NOT merged #5\nlane:merge: refused because pr: mergeable is CONFLICTING; merge main into the branch',
      },
    },
  });
  f.deps.refresh = () => ({ head: 'c'.repeat(40) });
  f.deps.backlog = args => {
    f.calls.backlog.push(args);
    return { status: 1, stdout: '', stderr: 'write refused' };
  };
  round(f.deps, new Set());
  assert.equal(f.calls.post.length, 1);
  assert.match(f.calls.post[0], /could not write the ready line/);
});

test('the train tick runs before the ready line is read again (a long roundtrip cannot leave a stale line)', () => {
  const f = fakes({
    text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
    prs: { 5: { ...open(), body: 'Backlog: one' } },
    gates: { 5: merged(5) },
  });
  const order = [];
  const read = f.deps.readBacklog;
  let reads = 0;
  f.deps.readBacklog = () => {
    order.push(`read${++reads}`);
    return read();
  };
  roundWith(f.deps, new Set(), new Map(), () => {
    order.push('tick');
    return {};
  });
  const tick = order.indexOf('tick');
  assert.ok(tick > 0, 'the round reads the backlog before the first tick');
  assert.equal(order[tick + 1], 'read2', 'the next thing after the tick is the fresh read');
});

const AT = Date.parse('2027-01-02T12:00:00Z');
const redRun = (extra = {}) => ({
  conclusion: 'failure',
  status: 'completed',
  headSha: 'd'.repeat(40),
  event: 'push',
  attempt: 1,
  updatedAt: new Date(AT).toISOString(),
  ...extra,
});

test('mainState: a red first attempt of a push run waits for the rerun, a second attempt is red', () => {
  const state = (run, now = AT + 60_000) => mainState(JSON.stringify([run]), '', now);
  const first = state(redRun());
  assert.deepEqual([first.red, first.wait, first.firstRed, first.sha], [false, true, true, '']);
  assert.match(first.why, /main's CI failed at ddddddd on its first attempt/);
  // the rerun running: a plain wait, as before
  assert.equal(state(redRun({ status: 'in_progress', conclusion: '', attempt: 2 })).wait, true);
  assert.equal(state(redRun({ attempt: 2 })).red, true);
  // no rerun is coming for these, so the red stands
  for (const run of [
    redRun({ event: 'workflow_dispatch' }),
    redRun({ conclusion: 'timed_out' }),
    redRun({ updatedAt: undefined }),
  ]) {
    assert.equal(state(run).red, true);
  }
  // a rerun that never started does not wait for ever
  assert.equal(state(redRun(), AT + RERUN_GRACE_MS).red, true);
  assert.equal(state(redRun(), AT + RERUN_GRACE_MS - 1).wait, true);
});

test('round: a red first attempt does not stop the runner; the second attempt does', () => {
  const h = fakes({
    text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
    prs: { 5: open() },
    main: JSON.stringify([redRun({ updatedAt: new Date().toISOString() })]),
  });
  const pace = {};
  const r = roundWith(h.deps, new Set(), new Map(), undefined, pace);
  assert.deepEqual(r, { stop: null, merged: [] });
  assert.equal(pace.mainWait, true);
  assert.deepEqual([h.calls.gate, h.calls.post], [[], []]);
  const again = fakes({
    text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
    prs: { 5: open() },
    main: JSON.stringify([redRun({ attempt: 2 })]),
  });
  assert.match(round(again.deps, new Set()).stop ?? '', /main is red/);
});

test('round: the gate finding main red looks again before stopping, and stops the third time', () => {
  const h = fakes({
    text: backlog([['one', `PR #5 ready, head ${SHA}`]]),
    prs: { 5: open() },
    gates: {
      5: {
        status: 1,
        stdout:
          "lane:merge: refused because main red: main's last completed push run of ci.yml failed (x)",
      },
    },
  });
  const tried = new Set();
  const attempts = new Map();
  for (let i = 1; i <= 2; i += 1) {
    const pace = {};
    assert.equal(roundWith(h.deps, tried, attempts, undefined, pace).stop, null, `gate ${i}`);
    assert.equal(pace.mainWait, true);
  }
  assert.equal(h.calls.post.length, 0);
  assert.equal(roundWith(h.deps, tried, attempts).stop, 'main went red during the gate');
  assert.equal(h.calls.gate.length, 3);
});

test('sleepForMain: looks every 30 seconds, ends when main is judged, never past the interval', async () => {
  const slept = [];
  const sleep = async ms => void slept.push(ms);
  await sleepForMain({ sleep, interval: 120, stillWaiting: () => true });
  assert.deepEqual(slept, [30_000, 30_000, 30_000, 30_000]);
  slept.length = 0;
  let looks = 0;
  await sleepForMain({ sleep, interval: 120, stillWaiting: () => ++looks < 2 });
  assert.deepEqual(slept, [30_000, 30_000]);
  slept.length = 0;
  await sleepForMain({ sleep, interval: 45, stillWaiting: () => true });
  assert.deepEqual(slept, [30_000, 15_000]);
});

test('main CI running while an older run is being rerun: never skipped', () => {
  const runs = JSON.stringify([
    { conclusion: '', status: 'in_progress', headSha: SHA2, event: 'push', attempt: 1 },
    { conclusion: 'success', status: 'completed', headSha: 'c'.repeat(40), event: 'push' },
    { conclusion: '', status: 'queued', headSha: 'e'.repeat(40), event: 'push', attempt: 2 },
  ]);
  assert.equal(mainState(runs, SHA2).prevGreen, false);
});

test('main: a changed train worker restarts the runner before a queued roundtrip runs', async () => {
  for (const progress of [`PR #5 ready, head ${SHA}`, 'nothing ready']) {
    for (const where of ['trainRun', 'releaseRun']) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'merge-runner-reload-'));
      try {
        const f = fakes({ text: backlog([['one', progress]]), prs: { 5: open() } });
        let roundtrips = 0;
        const run = {
          phase: () => 'queued',
          step: () => {
            roundtrips++;
            return {};
          },
          start() {},
          leave() {},
        };
        let checks = 0;
        f.deps[where] = /** @type {any} */ (run);
        // Nothing changed at the start of the round; the worker changes before the roundtrip.
        f.deps.selfCheck = () =>
          ++checks === 1 ? null : { action: 'restart', why: 'worker changed', files: [] };
        const code = await main([], {
          deps: f.deps,
          lockFile: path.join(dir, 'l'),
          sleep: async () => {},
        });
        assert.equal(code, EXIT_RESTART, `${progress} ${where}`);
        assert.equal(roundtrips, 0, `${progress} ${where}: no roundtrip with the old worker`);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  }
});
