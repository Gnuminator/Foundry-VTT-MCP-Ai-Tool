// @ts-check
/**
 * Main's state and the runner's waiting on it: a red first attempt is not a verdict yet
 * (main-red-revert reruns it once), and while main's CI runs the runner looks again every 30 seconds
 * instead of at its normal interval. Split from scripts/merge-runner.mjs (line limit).
 */
import { runningInfo } from './base-current.mjs';

/** How long after a red first attempt ended the automatic rerun may take to start. */
export const RERUN_GRACE_MS = 20 * 60_000;

/** Seconds between looks at main's CI while the runner waits on it. */
export const MAIN_POLL_SECONDS = 30;

/** Conclusions that say nothing about main's health. */
const NEUTRAL = ['cancelled', 'skipped', 'neutral'];

/**
 * A push run whose first attempt ended in `failure` is about to be rerun by main-red-revert (which
 * reacts only to that: push, failure, attempt 1), so the runner waits instead of stopping. Null when
 * no rerun is coming, or it did not start within RERUN_GRACE_MS (then the red stands). `sha` is empty
 * in the answer: nothing is judged yet, not even with a merge queue.
 * @param {{ conclusion?: string | null, event?: string, attempt?: number, updatedAt?: string }} run
 * @param {string} sha short sha, for the message @param {number} now
 */
export function firstRedWait(run, sha, now) {
  if (run.conclusion !== 'failure' || run.event !== 'push' || Number(run.attempt ?? 1) !== 1) {
    return null;
  }
  const ended = Date.parse(run.updatedAt ?? '');
  if (!Number.isFinite(ended) || now - ended >= RERUN_GRACE_MS) return null;
  return {
    red: false,
    wait: true,
    sha: '',
    firstRed: true,
    why: `main's CI failed at ${sha} on its first attempt; waiting for the automatic rerun`,
  };
}

/**
 * Main's state from `gh run list --json conclusion,headSha,status,event,attempt,updatedAt` (newest
 * first, push runs and hand-dispatched runs of ci.yml, finished or not). Cancelled and skipped runs
 * are passed over (an older run of main is still judged by its own result). The newest run is the one
 * for main's latest push, so a run still going means "not yet known": the round waits (an earlier
 * merge in it may not have finished its CI). Only a finished red run is red, and a red first attempt
 * that main-red-revert will rerun waits instead (`firstRed`). With `tip` (main's head sha) a list
 * with no run for the tip, or only cancelled or skipped ones, waits too (`tipWait`): a merge GitHub
 * has not started CI for yet (or never will) is not judged by the run before it. A push run on main
 * is never cancelled by a newer push, so a cancelled tip run means the tip was not tested.
 * @param {string} json
 * @param {string} [tip]
 * @param {number} [now]
 * @returns {{ red: boolean, wait: boolean, sha: string, why: string, tipWait?: boolean, firstRed?: boolean, running?: boolean, prevGreen?: boolean }}
 */
export function mainState(json, tip = '', now = Date.now()) {
  /** @type {{ conclusion?: string | null, status?: string, headSha?: string, event?: string, attempt?: number, updatedAt?: string }[]} */
  let runs;
  try {
    runs = JSON.parse(json);
  } catch {
    return { red: false, wait: true, sha: '', why: 'main CI unreadable (gh answered no JSON)' };
  }
  if (Array.isArray(runs)) {
    runs = runs.filter(r => ['push', 'workflow_dispatch'].includes(String(r.event ?? 'push')));
  }
  if (tip && Array.isArray(runs)) {
    const tipRuns = runs.filter(r => String(r.headSha ?? '') === tip);
    const short = tip.slice(0, 7);
    const none = tipRuns.length === 0;
    if (none || tipRuns.every(r => NEUTRAL.includes(String(r.conclusion)))) {
      return {
        red: false,
        wait: true,
        sha: '',
        tipWait: true,
        why: none
          ? `no CI run for main's tip ${short} yet`
          : `main's tip ${short} has only a cancelled or skipped CI run`,
      };
    }
  }
  const run = Array.isArray(runs)
    ? runs.find(r => !NEUTRAL.includes(String(r.conclusion)))
    : undefined;
  if (!run) return { red: false, wait: true, sha: '', why: 'no CI run on main to judge' };
  const sha = String(run.headSha ?? '').slice(0, 7);
  if (!run.conclusion || (run.status && run.status !== 'completed')) {
    const why = `main's CI is still running at ${sha}`;
    return { red: false, wait: true, sha, why, ...runningInfo(runs, run, tip) };
  }
  if (run.conclusion === 'success') return { red: false, wait: false, sha, why: '' };
  const first = firstRedWait(run, sha, now);
  if (first) return first;
  return { red: true, wait: false, sha, why: `main is red at ${sha} (CI ${run.conclusion})` };
}

/**
 * The sleep between two rounds while the last one waited on main: looks at main every 30 seconds and
 * ends as soon as there is nothing left to wait for, at the latest after `interval` seconds (so the
 * rest of the round keeps its pace).
 * @param {{ sleep: (ms: number) => Promise<void>, interval: number, stillWaiting: () => boolean }} o
 */
export async function sleepForMain({ sleep, interval, stillWaiting }) {
  for (let slept = 0; slept < interval; slept += MAIN_POLL_SECONDS) {
    await sleep(Math.min(MAIN_POLL_SECONDS, interval - slept) * 1000);
    if (slept + MAIN_POLL_SECONDS < interval && !stillWaiting()) return;
  }
}
