import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  BRIDGE_LOG_HINT,
  parseCallLines,
  parsePiOutput,
  readCallsPi,
  summarize,
  weekLine,
} from './usage-calls.mjs';

test('the bridge log hint points at the Pi', () => {
  assert.match(BRIDGE_LOG_HINT, /usage:calls -- --pi/);
});

test('summarize leaves the dashboard out, counts pages apart and calls per PC', () => {
  const page = { tool: 'a', set: 'play', ok: true, via: 'connector' };
  const calls = [
    page,
    { tool: 'b', set: 'play', ok: true, via: 'connector', install: '0a1b2c3d' },
    { tool: 'c', set: 'play', ok: true, via: 'dashboard', count: 900 },
  ];
  const s = summarize(calls, catalog, () => new Set([page]));
  assert.equal(s.total, 1);
  assert.deepEqual(s.pageRefreshes, { total: 1, tools: [{ tool: 'a', calls: 1 }] });
  assert.deepEqual(s.pcs, [{ install: '0a1b2c3d', calls: 1 }]);
  // The page's tool counts as used; the dashboard's does not.
  assert.deepEqual(
    s.never.map(n => n.tool),
    ['c', 'd']
  );
  assert.match(weekLine(s, 7), /1 page refreshes counted apart \(a 1\)\.$/);
});

test('readCallsPi runs one fixed read-only ssh command with a large buffer', () => {
  let seen;
  const exec = (cmd, args, opts) => {
    seen = { cmd, args, opts };
    return '\n#FILE 2026-11-09.calls.jsonl\n' + JSON.stringify({ tool: 'a', ok: true }) + '\n';
  };
  const calls = readCallsPi(7, new Date(2026, 10, 10, 12), 'foundry-pi', exec);
  assert.equal(calls.length, 1);
  assert.equal(seen.cmd, 'ssh');
  assert.deepEqual(seen.args.slice(0, 5), [
    '-o',
    'BatchMode=yes',
    '-o',
    'ConnectTimeout=10',
    'foundry-pi',
  ]);
  assert.ok(seen.opts.maxBuffer >= 16 * 1024 * 1024);
  // the only redirect allowed is stderr to /dev/null
  assert.doesNotMatch(seen.args[5].replace('2>/dev/null', ''), /\brm\b|\bmv\b|\btee\b|>|\bsudo\b/);
});

test('parsePiOutput: a file without a trailing newline does not swallow the next header', () => {
  const now = new Date(2026, 10, 10, 12);
  // the remote loop echoes an empty line before each header
  const out = [
    '#FILE 2026-11-09.calls.jsonl',
    JSON.stringify({ tool: 'in', ok: true }),
    '#FILE 2026-11-01.calls.jsonl',
    JSON.stringify({ tool: 'old', ok: true }),
  ].join('\n');
  assert.deepEqual(
    parsePiOutput(out, 7, now).map(c => c.tool),
    ['in']
  );
});

const line = (tool, ok = true, set = 'play') =>
  JSON.stringify({ t: '2026-11-09T10:00:00Z', tool, set, ms: 10, size: 5, ok });

const catalog = { play: ['a', 'b', 'c'], prep: ['d'] };

test('parseCallLines skips torn and foreign lines', () => {
  const calls = parseCallLines(
    [line('a'), '{"tool":', 'null', '{"x":1}', line('b'), ''].join('\n')
  );
  assert.deepEqual(
    calls.map(c => c.tool),
    ['a', 'b']
  );
});

test('weekLine: used of catalog, never used, error rate, worst tools', () => {
  const calls = parseCallLines(
    [line('a'), line('a', false), line('a'), line('b', false)].join('\n')
  );
  const text = weekLine(summarize(calls, catalog), 7);
  assert.equal(
    text,
    'Tool calls, last 7 days: 4 calls, 2 tools used of 4; 2 never used; 2 errors (50.0%); most errors: b 1/1, a 1/3; errors by class: unclassified 2; largest results: a 5 chars, a 5 chars.'
  );
});

test('weekLine without a catalog leaves out the never-used part', () => {
  const text = weekLine(summarize(parseCallLines(line('a')), null), 7);
  assert.equal(
    text,
    'Tool calls, last 7 days: 1 call, 1 tool used; 0 errors (0.0%); largest results: a 5 chars.'
  );
});

test('summarize counts errors per class and lists the three largest results', () => {
  const calls = [
    { tool: 'get-world-info', ok: false, err: 'not-connected', size: 40 },
    { tool: 'get-world-info', ok: false, err: 'not-connected', size: 40 },
    { tool: 'x', ok: false, err: 'timeout', size: 1 },
    { tool: 'y', ok: true, size: 9000 },
    { tool: 'z', ok: true, size: 500 },
    { tool: 'w', ok: true, size: 70000 },
    { tool: 'v', ok: true, size: 3 },
  ];
  const s = summarize(calls, null);
  assert.deepEqual(s.errorClasses, { 'not-connected': 2, timeout: 1 });
  assert.deepEqual(
    s.largest.map(c => c.tool),
    ['w', 'y', 'z']
  );
  const text = weekLine(s, 7);
  assert.match(text, /errors by class: not-connected 2, timeout 1;/);
  assert.match(text, /largest results: w 70000 chars, y 9000 chars, z 500 chars\.$/);
});

test('weekLine wording: one day, all days; ranks by error count before rate', () => {
  const calls = parseCallLines(
    [line('x', false), line('y', false), line('y', false), line('y'), line('y')].join('\n')
  );
  const text = weekLine(summarize(calls, null), 1);
  assert.match(text, /^Tool calls, last 1 day: 5 calls/);
  assert.match(text, /most errors: y 2\/4, x 1\/1;/);
  assert.match(weekLine(summarize(calls, null), 0), /^Tool calls, all days: /);
  assert.equal(weekLine(summarize([], null), 0), 'Tool calls, all days: none logged.');
});

test('the Pi command ends a file without trailing newline before the next header (run in sh)', t => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'pi-glue-'));
  try {
    let remote;
    readCallsPi(0, new Date(), 'h', (c, args) => {
      remote = args[5];
      return '';
    });
    writeFileSync(
      path.join(root, '2026-11-08.calls.jsonl'),
      JSON.stringify({ tool: 'p', ok: true })
    );
    writeFileSync(
      path.join(root, '2026-11-09.calls.jsonl'),
      `${JSON.stringify({ tool: 'poll', via: 'dashboard' })}\n${JSON.stringify({ tool: 'q', ok: true })}`
    );
    const local = remote.replace(/cd \S+ /, `cd '${root.replace(/\\/g, '/')}' `);
    let out;
    try {
      out = execFileSync('sh', ['-c', local], { encoding: 'utf8' });
    } catch (e) {
      if (e?.code !== 'ENOENT') throw e;
      t.skip('sh is not available');
      return;
    }
    assert.deepEqual(
      parsePiOutput(out, 0, new Date()).map(c => c.tool),
      ['p', 'q']
    );
    // A window starting on the second day drops the older file on the Pi side.
    let windowed;
    readCallsPi(1, new Date(2026, 10, 9, 12), 'h', (c, args) => {
      windowed = args[5];
      return '';
    });
    const second = windowed.replace(/cd \S+ /, `cd '${root.replace(/\\/g, '/')}' `);
    assert.doesNotMatch(execFileSync('sh', ['-c', second], { encoding: 'utf8' }), /11-08|poll/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('weekLine with no calls says so', () => {
  assert.equal(weekLine(summarize([], catalog), 7), 'Tool calls, last 7 days: none logged.');
});

test('parsePiOutput keeps only the files inside the window', () => {
  const now = new Date(2026, 10, 10, 12);
  const out = [
    '#FILE 2026-11-01.calls.jsonl',
    line('old'),
    '#FILE 2026-11-09.calls.jsonl',
    line('new'),
  ].join('\n');
  assert.deepEqual(
    parsePiOutput(out, 7, now).map(c => c.tool),
    ['new']
  );
  assert.equal(parsePiOutput(out, 0, now).length, 2);
  assert.deepEqual(parsePiOutput('', 7, now), []);
});
