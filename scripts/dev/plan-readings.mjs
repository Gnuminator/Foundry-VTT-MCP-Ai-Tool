// Saved plan readings: the weekly percent over time, for `usage:week`, `usage:now` and the board.
//
// The `plan-meter` Claude Code plugin writes only the latest figures to `plan.json` in the data
// folder (`~/.foundry-ai-tool/project-dashboard`, or PROJECT_DASHBOARD_DATA). The history the weekly
// points are counted from is `plan-readings.jsonl` beside it: one line `{"t": ms, "v": percent,
// "r": resetsAt}` per reading, appended by the session start hook (start-alerts.mjs) and by
// `usage:week` and `usage:now`. Only numbers and times. Older readings stay in the vault note
// "Usage log (measured).md" and are read with these.

import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const PLAN_FILE = 'plan.json';
export const READINGS_FILE = 'plan-readings.jsonl';
// An unchanged percent is saved again after this long, so the newest reading says how fresh it is.
const REFRESH_MS = 60 * 60 * 1000;
// plan.json and get_usage give the same reset a few milliseconds apart.
export const SAME_RESET_MS = 60 * 60 * 1000;

// The data folder from an environment object; null when it names no home folder (tests).
export function planDataDir(env = process.env) {
  if (env.PROJECT_DASHBOARD_DATA) return env.PROJECT_DASHBOARD_DATA;
  const home = env.USERPROFILE || env.HOME;
  return home ? path.join(home, '.foundry-ai-tool', 'project-dashboard') : null;
}

function readText(file) {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

// The weekly figure in plan.json as a reading, or null.
export function readPlanReading(dataDir) {
  try {
    const plan = JSON.parse(readText(path.join(dataDir, PLAN_FILE)));
    const w = plan.rateLimits.find(x => x.kind === 'seven_day');
    const t = Date.parse(plan.at);
    if (!Number.isFinite(t) || !Number.isFinite(w?.percentUsed)) return null;
    return { t, v: w.percentUsed, r: w.resetsAt ?? null };
  } catch {
    return null;
  }
}

// The plan meter stamps the time it writes, not the time the figure was measured, so an idle
// session can save an old figure as new. Within one week the percent only rises, so a reading is
// stale when its reset time has passed, is an earlier week's than the last one's, or is the same
// week's with a lower percent. Counting such a drop as a weekly reset would invent points.
export function isStale(reading, last) {
  const reset = Date.parse(reading.r);
  if (reset <= reading.t) return true;
  const step = reset - Date.parse(last?.r);
  if (step < -SAME_RESET_MS) return true;
  return Math.abs(step) <= SAME_RESET_MS && reading.v < last.v;
}

// The saved readings, oldest first; a line that does not parse or is stale is skipped.
export function readReadings(dataDir) {
  if (!dataDir) return [];
  const out = [];
  for (const line of readText(path.join(dataDir, READINGS_FILE)).split('\n')) {
    try {
      const x = JSON.parse(line);
      if (Number.isFinite(x.t) && Number.isFinite(x.v)) out.push(x);
    } catch {
      // a torn or empty line
    }
  }
  const kept = [];
  for (const x of out.sort((a, b) => a.t - b.t)) {
    if (!isStale(x, kept.at(-1))) kept.push(x);
  }
  return kept;
}

// Appends a reading when it is newer than the last one and says something new. Never throws.
export function saveReading(dataDir, reading) {
  try {
    if (!dataDir || !reading) return false;
    const last = readReadings(dataDir).at(-1);
    if (last) {
      if (reading.t <= last.t || isStale(reading, last)) return false;
      const same = last.v === reading.v && (last.r ?? null) === (reading.r ?? null);
      if (same && reading.t - last.t < REFRESH_MS) return false;
    }
    mkdirSync(dataDir, { recursive: true });
    appendFileSync(path.join(dataDir, READINGS_FILE), `${JSON.stringify(reading)}\n`);
    return true;
  } catch {
    return false;
  }
}

// Saves what plan.json says now, then returns every saved reading.
export function recordPlan(dataDir) {
  if (!dataDir) return [];
  saveReading(dataDir, readPlanReading(dataDir));
  return readReadings(dataDir);
}
