// @ts-check
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_COMMITS, RULES_TTL_MS, cachedGh } from './gh-cache.mjs';

const sha = (/** @type {number} */ n) => String(n).padStart(40, '0');
const checksPath = (/** @type {number} */ n) => [
  'api',
  `repos/o/r/commits/${sha(n)}/check-runs?per_page=100`,
];
const listArgs = ['run', 'list', '-R', 'o/r', '-w', 'ci.yml'];
const runsJson = (/** @type {[number, number][]} */ runs) =>
  JSON.stringify(
    runs.map(([databaseId, n]) => ({ databaseId, headSha: sha(n), status: 'completed' }))
  );
const checksJson = (/** @type {string[]} */ ...states) =>
  JSON.stringify({ check_runs: states.map(status => ({ status })) });

function fake() {
  const state = { runs: /** @type {[number, number][]} */ ([[1, 1]]), checks: 'completed' };
  /** @type {string[]} */
  const calls = [];
  let t = 0;
  const gh = cachedGh(
    (cmd, args) => {
      calls.push(args.join(' '));
      const stdout =
        args[0] === 'run' ? runsJson(state.runs) : checksJson(state.checks, 'completed');
      return { status: 0, stdout, stderr: '' };
    },
    () => t
  );
  return { state, calls, gh, advance: (/** @type {number} */ ms) => void (t += ms) };
}

const reads = (/** @type {string[]} */ calls) => calls.filter(c => c.includes('check-runs')).length;

test('a finished commit is read once; a new run of it reads it again', () => {
  const f = fake();
  for (let i = 0; i < 3; i++) {
    f.gh('gh', listArgs);
    f.gh('gh', checksPath(1));
  }
  assert.equal(reads(f.calls), 1);
  f.state.runs = [
    [1, 1],
    [2, 1],
  ];
  f.gh('gh', listArgs);
  f.gh('gh', checksPath(1));
  assert.equal(reads(f.calls), 2);
});

test('nothing is kept while a run of the commit is still going', () => {
  let reads = 0;
  let status = 'in_progress';
  const gh = cachedGh((cmd, args) => {
    if (args[0] === 'api') reads++;
    const stdout =
      args[0] === 'run'
        ? JSON.stringify([
            { databaseId: 1, headSha: sha(1), status: 'completed' },
            { databaseId: 2, headSha: sha(1), status },
          ])
        : checksJson('completed');
    return { status: 0, stdout, stderr: '' };
  });
  gh('gh', listArgs);
  gh('gh', checksPath(1));
  gh('gh', checksPath(1));
  assert.equal(reads, 2);
  status = 'completed';
  gh('gh', listArgs);
  gh('gh', checksPath(1));
  gh('gh', checksPath(1));
  assert.equal(reads, 3);
});

test('an unfinished check, an unknown commit and a failed read are never cached', () => {
  const f = fake();
  f.state.checks = 'in_progress';
  f.gh('gh', listArgs);
  f.gh('gh', checksPath(1));
  f.gh('gh', checksPath(1));
  assert.equal(reads(f.calls), 2);
  f.state.checks = 'completed';
  f.gh('gh', checksPath(2));
  f.gh('gh', checksPath(2));
  assert.equal(reads(f.calls), 4, 'no run list named the commit');
  let calls = 0;
  const failing = cachedGh(() => (calls++, { status: 1, stdout: '', stderr: 'x' }));
  failing('gh', ['api', 'repos/o/r/rules/branches/main']);
  failing('gh', ['api', 'repos/o/r/rules/branches/main']);
  assert.equal(calls, 2);
});

test('rules are read at most every ten minutes; other calls pass through', () => {
  const f = fake();
  const rules = ['api', 'repos/o/r/rules/branches/main'];
  f.gh('gh', rules);
  f.advance(RULES_TTL_MS - 1);
  f.gh('gh', rules);
  assert.equal(f.calls.length, 1);
  f.advance(1);
  f.gh('gh', rules);
  assert.equal(f.calls.length, 2);
  f.gh('git', rules);
  f.gh('git', rules);
  assert.equal(f.calls.length, 4);
});

test('the oldest commit is forgotten past the limit', () => {
  const f = fake();
  f.state.runs = Array.from({ length: MAX_COMMITS + 1 }, (_, i) => [i + 1, i + 1]);
  f.gh('gh', listArgs);
  for (let n = 1; n <= MAX_COMMITS + 1; n++) f.gh('gh', checksPath(n));
  f.gh('gh', checksPath(MAX_COMMITS + 1));
  f.gh('gh', checksPath(1));
  assert.equal(reads(f.calls), MAX_COMMITS + 2);
});
