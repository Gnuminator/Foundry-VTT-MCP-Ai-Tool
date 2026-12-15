import { describe, expect, it } from 'vitest';

import { NOT_READY_EXIT_MS, ReadyWatchdog } from './ready-watchdog.js';

const T = 1_000_000;
const MIN = 60_000;

describe('ReadyWatchdog', () => {
  it('asks for an exit once the client has been not ready for the whole limit', () => {
    const dog = new ReadyWatchdog(T);
    expect(dog.check(T + 1, false, false)).toBe(false);
    expect(dog.check(T + NOT_READY_EXIT_MS - 1, false, false)).toBe(false);
    expect(dog.check(T + NOT_READY_EXIT_MS, false, false)).toBe(true);
    expect(dog.minutesNotReady(T + NOT_READY_EXIT_MS)).toBe(10);
  });

  it('never asks while the client is ready, and starts counting again after a drop', () => {
    const dog = new ReadyWatchdog(T);
    expect(dog.check(T + 30_000, true, false)).toBe(false);
    expect(dog.minutesNotReady(T + 30_000)).toBe(0);
    // a gateway drop at +1 h: the clock starts there, not at the process start
    expect(dog.check(T + 60 * MIN, false, false)).toBe(false);
    expect(dog.check(T + 60 * MIN + NOT_READY_EXIT_MS - 1, false, false)).toBe(false);
    expect(dog.check(T + 60 * MIN + NOT_READY_EXIT_MS, false, false)).toBe(true);
  });

  it('a short drop does not add up with an earlier one', () => {
    const dog = new ReadyWatchdog(T);
    expect(dog.check(T + 5 * MIN, false, false)).toBe(false);
    expect(dog.check(T + 6 * MIN, true, false)).toBe(false); // back
    expect(dog.check(T + 7 * MIN, false, false)).toBe(false); // dropped again
    expect(dog.check(T + 16 * MIN, false, false)).toBe(false); // 9 min of this drop
    expect(dog.check(T + 17 * MIN, false, false)).toBe(true);
  });

  it('never cuts a running recording off, and acts once it has stopped', () => {
    const dog = new ReadyWatchdog(T);
    expect(dog.check(T + 3 * 60 * MIN, false, true)).toBe(false);
    expect(dog.check(T + 3 * 60 * MIN + MIN, false, false)).toBe(true);
  });

  it('takes a custom limit', () => {
    const dog = new ReadyWatchdog(T, 2 * MIN);
    expect(dog.check(T + 2 * MIN, false, false)).toBe(true);
  });
});
