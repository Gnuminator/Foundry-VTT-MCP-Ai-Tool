/**
 * Which logged calls came from a self-refreshing page (an artifact that calls a connector on a
 * timer) and not from a person: the same tool, from the same caller, at a steady 30 seconds for
 * 10 or more repeats, with those repeats at least half of the refreshes in their time span (so a
 * tool called much more often, say every 10 seconds, is not a page; two copies of a page, or one
 * call every 15 seconds, still are). Read by "who uses what" and by `scripts/dev/usage-calls.mjs` (which loads
 * the built file, so it keeps no imports).
 */

/** Calls this close together are one refresh (a page asks once per character). */
const SAME_TICK_MS = 2_000;
const PERIOD_MS = 30_000;
/** A page's timer drifts: 26 s and 34 s gaps are in the real log. */
const PERIOD_SLACK_MS = 5_000;
const MIN_REPEATS = 10;
const MAX_TICKS_PER_REPEAT = 2;
/** A long wait returns after about 25 s, so a listening loop looks like a 30 s timer. */
const NEVER_PAGES = new Set(['wait-for-game-event']);

export interface PageCandidate {
  t: string;
  tool: string;
  who?: string;
  userId?: string;
  install?: string;
  via?: string;
}

interface Tick<T> {
  at: number;
  calls: T[];
  repeats: number;
  previous: Tick<T> | null;
  /** Index of the chain's first tick. */
  first: number;
}

/** The connector calls that are page refreshes. Dashboard calls are never looked at. */
export function findPageCalls<T extends PageCandidate>(calls: readonly T[]): Set<T> {
  const groups = new Map<string, Array<{ at: number; call: T }>>();
  for (const call of calls) {
    if (call.via === 'dashboard' || NEVER_PAGES.has(call.tool)) continue;
    const at = Date.parse(call.t);
    if (!Number.isFinite(at)) continue;
    const key = [call.who, call.userId, call.install, call.tool].join('\u0000');
    const group = groups.get(key);
    if (group) group.push({ at, call });
    else groups.set(key, [{ at, call }]);
  }

  const pages = new Set<T>();
  for (const group of groups.values()) {
    if (group.length < MIN_REPEATS) continue;
    group.sort((a, b) => a.at - b.at);
    const ticks: Array<Tick<T>> = [];
    for (const { at, call } of group) {
      const last = ticks[ticks.length - 1];
      if (last && at - last.at <= SAME_TICK_MS) last.calls.push(call);
      else ticks.push({ at, calls: [call], repeats: 1, previous: null, first: ticks.length });
    }
    // `from` only moves forward: it is the first tick not too old to be one period back.
    let from = 0;
    for (const [index, tick] of ticks.entries()) {
      while (ticks[from].at < tick.at - PERIOD_MS - PERIOD_SLACK_MS) from++;
      for (let i = from; ticks[i].at <= tick.at - PERIOD_MS + PERIOD_SLACK_MS; i++) {
        if (ticks[i].repeats + 1 > tick.repeats) {
          tick.repeats = ticks[i].repeats + 1;
          tick.previous = ticks[i];
          tick.first = ticks[i].first;
        }
      }
      if (tick.repeats < MIN_REPEATS) continue;
      if (index - tick.first + 1 > tick.repeats * MAX_TICKS_PER_REPEAT) continue;
      for (let t: Tick<T> | null = tick; t && !pages.has(t.calls[0]); t = t.previous) {
        for (const call of t.calls) pages.add(call);
      }
    }
  }
  return pages;
}
