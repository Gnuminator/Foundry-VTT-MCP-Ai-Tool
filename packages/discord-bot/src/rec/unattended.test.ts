import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  UnattendedGuard,
  freeBytes,
  limitsFrom,
  lowSpaceMessage,
  parsePositive,
} from './unattended.js';

const MIN = 60_000;

describe('limitsFrom and parsePositive', () => {
  it('defaults to 20 minutes, 8 hours and 2 GB', () => {
    expect(limitsFrom(undefined, undefined, undefined)).toEqual({
      emptyAfterMs: 20 * MIN,
      maxMs: 8 * 3_600_000,
      minFreeBytes: 2 * 1024 ** 3,
    });
  });

  it('takes valid settings and ignores bad ones', () => {
    expect(limitsFrom(5, 2, 0.5)).toEqual({
      emptyAfterMs: 5 * MIN,
      maxMs: 2 * 3_600_000,
      minFreeBytes: 0.5 * 1024 ** 3,
    });
    expect(limitsFrom(0, -1, NaN).emptyAfterMs).toBe(20 * MIN);
    expect(parsePositive('abc')).toBeUndefined();
    expect(parsePositive('0')).toBeUndefined();
    expect(parsePositive('1.5')).toBe(1.5);
  });
});

describe('UnattendedGuard', () => {
  const limits = limitsFrom(20, 8, 2);

  it('stays quiet while people are there, however long', () => {
    const g = new UnattendedGuard(limits, 0);
    for (let t = 0; t < 7 * 3_600_000; t += 30_000) expect(g.check(t, 3)).toBeNull();
  });

  it('stops 20 minutes after the last person left and says why in both languages', () => {
    const g = new UnattendedGuard(limits, 0);
    expect(g.check(10 * MIN, 1)).toBeNull();
    expect(g.check(11 * MIN, 0)).toBeNull(); // empty since here
    expect(g.check(30 * MIN, 0)).toBeNull();
    const stop = g.check(31 * MIN, 0);
    expect(stop?.reason).toBe('auto-empty');
    expect(stop?.text).toContain('20 minutter');
    expect(stop?.text).toContain('20 minutes');
  });

  it('a person coming back restarts the empty window', () => {
    const g = new UnattendedGuard(limits, 0);
    g.check(0, 0);
    g.check(19 * MIN, 0);
    expect(g.check(19.5 * MIN, 1)).toBeNull();
    expect(g.check(25 * MIN, 0)).toBeNull();
    expect(g.check(44 * MIN, 0)).toBeNull();
    expect(g.check(46 * MIN, 0)?.reason).toBe('auto-empty');
  });

  it('stops at the hard cap even with people in the channel', () => {
    const g = new UnattendedGuard(limits, 1000);
    expect(g.check(1000 + 8 * 3_600_000 - 1, 4)).toBeNull();
    const stop = g.check(1000 + 8 * 3_600_000, 4);
    expect(stop?.reason).toBe('auto-cap');
    expect(stop?.text).toContain('8 timer');
    expect(stop?.text).toContain('8 hours');
  });
});

describe('free space', () => {
  it('reads the disk of the nearest existing folder', () => {
    const d = mkdtempSync(join(tmpdir(), 'discord-free-'));
    try {
      const n = freeBytes(join(d, 'not', 'made', 'yet'));
      expect(n).toBeGreaterThan(0);
    } finally {
      rmSync(d, { recursive: true, force: true });
    }
  });

  it('names how much is free and the minimum', () => {
    const text = lowSpaceMessage(0.5 * 1024 ** 3, 2 * 1024 ** 3);
    expect(text).toContain('0.5 GB');
    expect(text).toContain('2.0 GB');
  });
});
