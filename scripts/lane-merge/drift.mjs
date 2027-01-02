// @ts-check
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { MAIN } from './constants.mjs';

/** @import { Run } from './run.mjs' */

/** Run by `node -e`: import main's drift-check copy and run it in the current folder. */
export const DRIFT_RUNNER =
  'import(process.argv[1]).then(m => process.exit(m.runDriftCheck({ cwd: process.cwd() })), e => { console.error(String(e)); process.exit(1); });';

/**
 * The refusal marker for a drift-check that failed only because Vitest could not start a worker
 * (drift-check retried each such guard once and logged `  INFRA <guard>:`). Empty unless every
 * failing guard failed that way: one real failure beside an infra one is the PR's.
 * @param {string} output @param {string[]} guards names from the `  FAIL` lines
 */
export function infraCause(output, guards) {
  const infra = [...output.matchAll(/^ {2}INFRA .+?: vitest could not start a worker/gm)].length;
  const timeouts = [...output.matchAll(/^ {2}INFRA .+?: vitest tests timed out/gm)].length;
  if (infra + timeouts === 0 || infra + timeouts !== guards.length) return '';
  return timeouts === 0
    ? ' [infrastructure, not the PR: vitest could not start a worker, also on a retry]'
    : ' [infrastructure, not the PR: gate timeout, not drift: vitest tests timed out, also on a retry]';
}

/** The CI check that stands for the jobs that run every drift guard (static, scripts, build-test). */
export const BUILD_TEST_CHECK = 'build-test (Node 24)';

/** Files that decide which guards CI or the drift check run: a PR changing one is drift-checked. */
const GUARD_DEFINITIONS = /^(\.github\/workflows\/|scripts\/(checks|drift-check)\.mjs$)/;

/**
 * A note when the drift check would only repeat CI, else null: the PR head already contains main's
 * tip (so CI's merge commit is the head's tree), `build-test (Node 24)` is green on it, and the PR
 * does not change what CI runs. Needs main fetched first.
 * @param {Run} run
 * @param {{ head: string, paths: string[], rollup: { name?: string, conclusion?: string | null }[] }} i
 * @returns {string | null}
 */
export function driftSkip(run, { head, paths, rollup }) {
  if (paths.some(p => GUARD_DEFINITIONS.test(p))) return null;
  const buildTest = rollup.filter(c => c.name === BUILD_TEST_CHECK);
  if (buildTest.length === 0 || buildTest.some(c => c.conclusion !== 'SUCCESS')) return null;
  if (run('git', ['merge-base', '--is-ancestor', MAIN, head]).status !== 0) return null;
  return `drift-check skipped: the head contains ${MAIN}'s tip and ${BUILD_TEST_CHECK} passed on it (CI ran the same guards)`;
}

/** Does a module import another file of the repo (relative specifier)? @param {string} text */
export function hasRelativeImports(text) {
  return (
    /(?:^|\n)\s*(?:import|export)\b[^;]*?\bfrom\s+['"]\.{1,2}\//.test(text) ||
    /\bimport\s*\(\s*['"]\.{1,2}\//.test(text) ||
    /(?:^|\n)\s*import\s+['"]\.{1,2}\//.test(text)
  );
}

/**
 * drift-check from main's copy (a temp file), not the branch's own `npm run drift:check`: the branch
 * could have edited either. Falls back to the local script, with a note, when main's copy has no
 * `runDriftCheck` export or imports other repo files.
 * @param {Run} run @param {string} tmpdir @param {string[]} notes
 */
export function runDrift(run, tmpdir, notes) {
  const show = run('git', ['show', `${MAIN}:scripts/drift-check.mjs`]);
  if (show.status !== 0) {
    notes.push(
      `drift-check: ${MAIN} has no scripts/drift-check.mjs yet; using this checkout's npm run drift:check`
    );
    return run('npm', ['run', 'drift:check']);
  }
  if (hasRelativeImports(show.stdout) || !/export function runDriftCheck\b/.test(show.stdout)) {
    notes.push(
      `drift-check: main's copy imports other repo files or lacks runDriftCheck; using this checkout's npm run drift:check`
    );
    return run('npm', ['run', 'drift:check']);
  }
  const dir = fs.mkdtempSync(path.join(tmpdir, 'lane-merge-drift-'));
  const file = path.join(dir, 'drift-check.mjs');
  fs.writeFileSync(file, show.stdout);
  // One high-priority heavy-check hold around the whole drift run, from main's copy of the lock (as
  // for drift-check, the branch must not bring its own): the guards inside see the held marker and
  // do not queue again each, so a merge never waits behind a green once per guard.
  const lock = run('git', ['show', `${MAIN}:scripts/heavy-lock.mjs`]);
  if (lock.status !== 0 || hasRelativeImports(lock.stdout) || /"/.test(dir)) {
    notes.push(
      `drift-check: no usable scripts/heavy-lock.mjs on ${MAIN}; each heavy guard takes the lock on its own`
    );
    return run('node', ['--input-type=module', '-e', DRIFT_RUNNER, pathToFileURL(file).href]);
  }
  // The lock runs its command through the shell, so the runner is a file (no quotes in the command).
  // The lock's entry check compares file names: it must be called heavy-lock.mjs.
  const lockFile = path.join(dir, 'heavy-lock.mjs');
  const runner = path.join(dir, 'drift-run.mjs');
  fs.writeFileSync(lockFile, lock.stdout);
  fs.writeFileSync(
    runner,
    DRIFT_RUNNER.replace('process.argv[1]', JSON.stringify(pathToFileURL(file).href))
  );
  return run('node', [
    lockFile,
    'run',
    '--label',
    'drift-check (merge gate)',
    '--priority',
    'high',
    '--',
    'node',
    `"${runner}"`,
  ]);
}
