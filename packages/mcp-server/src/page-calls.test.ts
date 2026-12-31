import { describe, expect, it } from 'vitest';

import { findPageCalls, type PageCandidate } from './page-calls.js';

const call = (
  seconds: number,
  extra: Partial<PageCandidate> = {}
): PageCandidate & { s: number } => ({
  s: seconds,
  t: new Date(Date.UTC(2026, 11, 2, 12) + seconds * 1000).toISOString(),
  tool: 'get-party',
  who: 'gm',
  via: 'connector',
  ...extra,
});

const every30 = (n: number, offset = 0): Array<PageCandidate & { s: number }> =>
  Array.from({ length: n }, (_, i) => call(offset + i * 30));

describe('findPageCalls', () => {
  it('needs ten repeats', () => {
    expect(findPageCalls(every30(9)).size).toBe(0);
    expect(findPageCalls(every30(10)).size).toBe(10);
  });

  it('takes a burst per refresh and jitter, and leaves a call in between alone', () => {
    const calls = [
      ...every30(11),
      // One per character in the same second.
      ...every30(11).map(c => call(c.s + 0.4)),
      call(100),
    ];
    const pages = findPageCalls(calls);
    expect(pages.size).toBe(22);
    expect(pages.has(calls[calls.length - 1])).toBe(false);
  });

  it('does not mix tools, PCs or the dashboard', () => {
    const split = [
      ...every30(6).map(c => call(c.s, { install: 'aaaaaaaa' })),
      ...every30(6, 180).map(c => call(c.s, { install: 'bbbbbbbb' })),
    ];
    expect(findPageCalls(split).size).toBe(0);
    expect(findPageCalls(every30(30).map(c => call(c.s, { via: 'dashboard' }))).size).toBe(0);
  });

  it('leaves calls at other steady rates alone', () => {
    for (const gap of [5, 10, 45]) {
      expect(findPageCalls(Array.from({ length: 60 }, (_, i) => call(i * gap))).size).toBe(0);
    }
  });

  it('never counts the long wait as a page', () => {
    const waits = every30(20).map(c => call(c.s, { tool: 'wait-for-game-event' }));
    expect(findPageCalls(waits).size).toBe(0);
  });
});
