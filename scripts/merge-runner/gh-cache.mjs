// @ts-check
/**
 * Fewer GitHub core requests for the merge runner (the account has 5,000 an hour, shared with every
 * lane). Measured: the stuck-check search (findGhosts) read the check runs of every CI run of the
 * last six hours on every round, about 270 requests an hour with 7 runs and 500 with 15.
 *
 *   - A commit whose CI runs and checks are all completed is read once. It is read again when
 *     `gh run list` shows another run or attempt for it. While a run is still going it may add
 *     checks, so nothing is kept then.
 *   - main's ruleset is read at most every RULES_TTL_MS.
 *
 * Wraps the `sh` that queue.mjs gets; every other call goes straight through.
 */

export const RULES_TTL_MS = 10 * 60_000;
/** Commits remembered; the oldest is forgotten first. */
export const MAX_COMMITS = 200;

const CHECKS = /^repos\/[^/]+\/[^/]+\/commits\/([0-9a-f]{40})\/check-runs\?/;
const RULES = /^repos\/[^/]+\/[^/]+\/rules\/branches\/main$/;

/** @typedef {{ status: number | null, stdout: string, stderr: string }} Ran */

/** True when the answer lists checks and every one has finished. @param {string} stdout */
function allCompleted(stdout) {
  try {
    const checks = JSON.parse(stdout).check_runs;
    return (
      Array.isArray(checks) && checks.length > 0 && checks.every(c => c?.status === 'completed')
    );
  } catch {
    return false;
  }
}

/**
 * @template {Ran} R
 * @param {(cmd: string, args: string[]) => R} sh @param {() => number} [now]
 * @returns {(cmd: string, args: string[]) => R}
 */
export function cachedGh(sh, now = Date.now) {
  /** commit sha to its CI runs (id and attempt), from the last `run list`; none while one runs */
  const runIds = new Map();
  /** @type {Map<string, { key: string, result: R }>} */
  const checks = new Map();
  /** @type {{ at: number, result: R } | null} */
  let rules = null;

  /** @param {string} stdout */
  const noteRuns = stdout => {
    try {
      /** @type {Map<string, any[]>} */
      const bySha = new Map();
      for (const r of JSON.parse(stdout)) {
        if (!r?.headSha || !r.databaseId) continue;
        bySha.set(r.headSha, [...(bySha.get(r.headSha) ?? []), r]);
      }
      for (const [sha, runs] of bySha) {
        if (runs.some(r => r.status !== 'completed')) runIds.delete(sha);
        else
          runIds.set(
            sha,
            runs
              .map(r => `${r.databaseId}.${r.attempt ?? 1}`)
              .sort()
              .join(',')
          );
      }
    } catch {
      /* unreadable: the next list */
    }
  };

  return (cmd, args) => {
    const path = cmd === 'gh' && args[0] === 'api' && args.length === 2 ? args[1] : '';
    const sha = CHECKS.exec(path)?.[1];
    if (sha) {
      const key = runIds.get(sha);
      const hit = checks.get(sha);
      if (key && hit?.key === key) return hit.result;
      const result = sh(cmd, args);
      if (key && result.status === 0 && allCompleted(result.stdout)) {
        checks.delete(sha);
        checks.set(sha, { key, result });
        if (checks.size > MAX_COMMITS) checks.delete(checks.keys().next().value ?? '');
      }
      return result;
    }
    if (RULES.test(path)) {
      if (rules && now() - rules.at < RULES_TTL_MS) return rules.result;
      const result = sh(cmd, args);
      rules = result.status === 0 ? { at: now(), result } : null;
      return result;
    }
    const result = sh(cmd, args);
    if (cmd === 'gh' && args[0] === 'run' && args[1] === 'list' && result.status === 0) {
      noteRuns(result.stdout);
    }
    return result;
  };
}
