// @ts-check
/**
 * The merge runner keeps its own code in memory (D-140): after a PR changes scripts/merge-runner.mjs
 * or a module it imports, a runner that was started earlier keeps running the old code. This module
 * lets the runner notice that at the start of a round and start itself again.
 *
 *   - `importClosure` lists the runner's own files: the entries (`runnerEntries`: the runner,
 *     scripts/backlog.mjs and the train worker, the last two started as their own processes) plus
 *     every file they (transitively) import by a relative specifier, as on disk at start.
 *   - `makeSelfCheck` fingerprints them once at start (git blob shas, so the CRLF checkout of
 *     Windows hashes like the repository does) and, each round, fetches aitool/main and compares.
 *     `beforeRoundtrip` does the same before a queued roundtrip starts.
 *   - Different: it brings the main checkout to aitool/main (fast-forward only, branch main, no
 *     tracked changes), checks the files on disk now match main (files main removed are skipped),
 *     and answers `restart`. A failed update is tried again next round (a git lock in the shared
 *     checkout passes); the third one in a row, or a mismatch after an update, answers `stop`.
 *   - `reexec` is the restart: the scheduled task has no restart count, so the first process
 *     stays as a thin parent and runs the runner as a child (same arguments, same output); a child
 *     that wants new code exits with EXIT_RESTART and the parent starts the next one, so there is
 *     one parent and one child however many restarts. Five restarts in a row that each lived under
 *     a minute are a loop: stop.
 *
 * The gate and the Discord sender are not in the list: they run from `git show aitool/main:` copies.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/** Environment variable that marks the process as the parent's child. */
export const CHILD_ENV = 'MERGE_RUNNER_CHILD';
/** The exit code `main` returns when the process should start itself again. */
export const EXIT_RESTART = 75;
/** A restart whose child lived less than this is "quick"; this many in a row stop the runner. */
export const QUICK_RESTART_MS = 60_000;
export const MAX_QUICK_RESTARTS = 5;
/** Rounds a roundtrip is held before the runner gives up its place in the test server queue. */
export const MAX_HELD_ROUNDTRIPS = 5;
/** Failed updates of the checkout in a row (one per round) before the runner stops. */
export const MAX_UPDATE_FAILURES = 3;

const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(\s*|^\s*import\s+)(['"])(\.{1,2}\/[^'"]+)\1/gm;

/**
 * The entry files and every file they import (static, `export from`, dynamic with a literal) by a
 * relative specifier, transitively, as `/` separated paths relative to `repoRoot`, sorted.
 * @param {string | string[]} entry absolute path(s) @param {string} repoRoot
 * @param {(file: string) => string} [read]
 * @returns {string[]}
 */
export function importClosure(entry, repoRoot, read = f => fs.readFileSync(f, 'utf8')) {
  /** @type {Set<string>} */
  const seen = new Set();
  /** @type {Set<string>} */
  const missing = new Set();
  const todo = [entry].flat().map(e => path.resolve(e));
  while (todo.length) {
    const file = /** @type {string} */ (todo.pop());
    if (seen.has(file) || missing.has(file)) continue;
    let text;
    try {
      text = read(file);
    } catch {
      // A specifier in a comment or string that names no file: not a runner file.
      missing.add(file);
      continue;
    }
    seen.add(file);
    for (const m of text.matchAll(SPECIFIER)) {
      const target = path.resolve(path.dirname(file), m[2]);
      if (/\.(mjs|js|cjs)$/.test(target)) todo.push(target);
    }
  }
  return [...seen]
    .map(f => path.relative(repoRoot, f).split(path.sep).join('/'))
    .filter(f => !f.startsWith('..'))
    .sort();
}

/**
 * @typedef {{ status: number, stdout: string, stderr: string }} Ran
 * @typedef {(args: string[]) => Ran} Git runs `git` in the runner's own checkout
 */

/**
 * Blob shas of files as they are on disk (clean filters applied, so CRLF checkouts match).
 * Null when git cannot answer.
 * @param {Git} git @param {string[]} files @returns {Map<string, string> | null}
 */
export function diskShas(git, files) {
  const r = git(['hash-object', '--', ...files]);
  const shas = r.stdout.split(/\r?\n/).filter(Boolean);
  if (r.status !== 0 || shas.length !== files.length) return null;
  return new Map(files.map((f, i) => [f, shas[i]]));
}

/**
 * Blob shas of files on `ref`. A file missing there is left out of the map.
 * @param {Git} git @param {string} ref @param {string[]} files @returns {Map<string, string> | null}
 */
export function refShas(git, ref, files) {
  const r = git(['ls-tree', ref, '--', ...files]);
  if (r.status !== 0) return null;
  /** @type {Map<string, string>} */
  const out = new Map();
  for (const line of r.stdout.split(/\r?\n/).filter(Boolean)) {
    const m = /^\d+ blob ([0-9a-f]{40})\t(.+)$/.exec(line);
    if (m) out.set(m[2], m[1]);
  }
  return out;
}

/**
 * Files whose sha differs from main's (or that main no longer has).
 * @param {Map<string, string>} loaded @param {Map<string, string>} onMain
 */
export const changedFiles = (loaded, onMain) =>
  [...loaded].filter(([f, sha]) => onMain.get(f) !== sha).map(([f]) => f);

/**
 * Bring the main checkout to `ref`: only a clean fast-forward of the checked-out branch `main`.
 * Returns a problem, or null.
 * @param {Git} git @param {string} ref
 */
export function updateCheckout(git, ref) {
  const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']);
  if (branch.status !== 0 || branch.stdout.trim() !== 'main') {
    return `the runner's checkout is on ${branch.stdout.trim() || 'an unknown branch'}, not main`;
  }
  const dirty = git(['status', '--porcelain', '--untracked-files=no']);
  if (dirty.status !== 0 || dirty.stdout.trim())
    return 'the runner checkout has uncommitted changes';
  const merged = git(['merge', '--ff-only', '-q', ref]);
  if (merged.status !== 0) {
    return `git merge --ff-only ${ref} failed (${(merged.stderr || merged.stdout).trim().split(/\r?\n/)[0]})`;
  }
  return null;
}

/**
 * @typedef {{ action: 'restart' | 'stop', why: string, files: string[] }} SelfCheckResult
 * @typedef {((o?: { hold?: boolean }) => SelfCheckResult | null) &
 *   { stale?: () => boolean }} SelfCheck
 * `hold`: the extra look before a roundtrip. It restarts for changed code but a failed update there
 * does not count towards MAX_UPDATE_FAILURES, which counts rounds.
 */

/**
 * The per-round check. `loaded` is fixed when the runner started. Returns null when nothing changed
 * (or main cannot be read, or the update failed fewer than MAX_UPDATE_FAILURES times in a row: a
 * warning is logged and the next round tries again). `state` carries the failed-update count.
 * @param {{
 *   loaded: Map<string, string>,
 *   fetchMain: () => string | null,
 *   mainShas: (files: string[]) => Map<string, string> | null,
 *   update: () => string | null,
 *   diskShas: (files: string[]) => Map<string, string> | null,
 *   log: (line: string) => void,
 * }} d
 * @param {{ failures: number }} [state]
 * @returns {SelfCheckResult | null}
 */
export function selfCheck(d, state = { failures: 0 }) {
  const files = [...d.loaded.keys()];
  const problem = d.fetchMain();
  if (problem) {
    d.log(`WARNING: code check skipped: ${problem}`);
    return null;
  }
  const onMain = d.mainShas(files);
  if (!onMain) {
    d.log('WARNING: code check skipped: could not read the runner files on main');
    return null;
  }
  const changed = changedFiles(d.loaded, onMain);
  if (!changed.length) {
    state.failures = 0;
    return null;
  }
  const list = changed.join(', ');
  const failed = d.update();
  if (failed) {
    state.failures++;
    if (state.failures < MAX_UPDATE_FAILURES) {
      d.log(`WARNING: its code changed on main (${list}); update failed: ${failed}; next round`);
      return null;
    }
    return {
      action: 'stop',
      why: `its code changed on main (${list}) but the checkout could not be updated: ${failed}`,
      files: changed,
    };
  }
  state.failures = 0;
  // A file main removed is gone from disk now: only the files main still has are compared.
  const kept = files.filter(f => onMain.has(f));
  const now = kept.length ? d.diskShas(kept) : new Map();
  if (!now || changedFiles(now, onMain).length) {
    return {
      action: 'stop',
      why: `its code changed on main (${list}) but the checkout still differs from main after the update`,
      files: changed,
    };
  }
  return {
    action: 'restart',
    why: `its code changed on main (${list}); starting again`,
    files: changed,
  };
}

/**
 * The scripts of `scriptsDir` that the runner runs from its own checkout, each with what it imports:
 * the runner, backlog.mjs (a process of its own for every Backlog write) and the train worker (a
 * process of its own for every roundtrip, with ensure-scene.mjs).
 * @param {string} scriptsDir
 */
export const runnerEntries = scriptsDir =>
  ['merge-runner.mjs', 'backlog.mjs', 'merge-runner/train-worker.mjs'].map(f =>
    path.join(scriptsDir, f)
  );

/**
 * A roundtrip (merge train or release) starts the train worker from this checkout, so before one the
 * checkout has to be on main. Only a queued run can start one. `ok` false: do not run it now; `result`
 * is set when the runner has to restart, and null when main could not be read or the update
 * failed (the next round tries again; after MAX_HELD_ROUNDTRIPS the queue place is given up, so a
 * held runner does not block the test server).
 * @param {SelfCheck | undefined} check
 * @param {{ phase: () => string, leave?: () => void } | undefined} run
 * @returns {{ ok: boolean, result: SelfCheckResult | null }}
 */
export function beforeRoundtrip(check, run) {
  if (!check || run?.phase() !== 'queued') return { ok: true, result: null };
  const result = check({ hold: true });
  const ok = !result && !check.stale?.();
  const held = ok || result ? 0 : (heldRounds.get(run) ?? 0) + 1;
  heldRounds.set(run, held % MAX_HELD_ROUNDTRIPS);
  if (held === MAX_HELD_ROUNDTRIPS) run.leave?.();
  return { ok, result };
}
/** @type {WeakMap<object, number>} */
const heldRounds = new WeakMap();

/**
 * The real check for a runner whose entry files are `entry` in the checkout `repoRoot`. Fingerprints
 * the files now; returns a function for `Deps.selfCheck`, or null when git cannot fingerprint them.
 * Its `stale()` says that the last call could not tell, or could not bring the checkout up to date.
 * @param {{ entry: string | string[], repoRoot: string, ref: string, remote: string, branch: string,
 *   log: (line: string) => void, run?: (args: string[], cwd: string) => Ran }} o
 * @returns {SelfCheck | null}
 */
export function makeSelfCheck(o) {
  const run =
    o.run ??
    ((args, cwd) => {
      const r = spawnSync('git', args, {
        cwd,
        encoding: 'utf8',
        timeout: 120_000,
        windowsHide: true,
      });
      return {
        status: r.status ?? 1,
        stdout: r.stdout ?? '',
        stderr: r.stderr ?? r.error?.message ?? '',
      };
    });
  /** @type {Git} */
  const git = args => run(args, o.repoRoot);
  const files = importClosure(o.entry, o.repoRoot);
  const loaded = diskShas(git, files);
  if (!loaded) {
    o.log('WARNING: could not fingerprint the runner files; the code check is off');
    return null;
  }
  const state = { failures: 0 };
  let unread = false;
  let behind = false;
  const check = (/** @type {{ hold?: boolean }} */ { hold = false } = {}) => {
    const counted = hold ? { failures: 0 } : state;
    const result = selfCheck(
      {
        loaded,
        fetchMain: () => {
          const r = git(['fetch', '-q', o.remote, o.branch]);
          unread = r.status !== 0;
          return unread ? `git fetch ${o.remote} ${o.branch} failed` : null;
        },
        mainShas: f => {
          const shas = refShas(git, o.ref, f);
          unread = !shas;
          return shas;
        },
        update: () => updateCheckout(git, o.ref),
        diskShas: f => diskShas(git, f),
        log: o.log,
      },
      counted
    );
    behind = counted.failures > 0;
    return result;
  };
  return Object.assign(check, { stale: () => unread || behind });
}

/**
 * Called by the entry when `main` returned EXIT_RESTART. In a child it hands the code back (the
 * parent starts the next child). In the first process it supervises: run the runner as a child
 * (same node, script, arguments and output) until a child ends with anything but EXIT_RESTART, and
 * return that exit code. Quick restarts in a row end the loop with a posted line.
 * @param {{ script: string, argv: string[], env?: NodeJS.ProcessEnv,
 *   spawn?: typeof spawnSync, log: (line: string) => void, post?: (text: string) => void,
 *   now?: () => number }} o
 * @returns {number}
 */
export function reexec(o) {
  const env = o.env ?? process.env;
  if (env[CHILD_ENV]) return EXIT_RESTART;
  const spawn = o.spawn ?? spawnSync;
  const now = o.now ?? Date.now;
  let quick = 0;
  for (;;) {
    const start = now();
    const r = spawn(process.execPath, [o.script, ...o.argv], {
      stdio: 'inherit',
      windowsHide: true,
      env: { ...env, [CHILD_ENV]: '1' },
    });
    const code = r.status ?? 1;
    if (code !== EXIT_RESTART) {
      // The runner itself ends with 0, 1 or 3; anything else (a signal, a crash) leaves a line.
      if (![0, 1, 3].includes(code) || r.status == null) {
        o.post?.(
          `merge runner child ended with ${r.status == null ? `signal ${r.signal ?? 'unknown'}` : `exit code ${code}`}`
        );
      }
      return code;
    }
    quick = now() - start < QUICK_RESTART_MS ? quick + 1 : 0;
    if (quick >= MAX_QUICK_RESTARTS) {
      const why = `restarted ${quick} times in a row, each within a minute; start it again by hand`;
      o.log(`exiting: ${why}`);
      o.post?.(`merge runner stopped: ${why}`);
      return 3;
    }
  }
}
