import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  PREFLIGHT_QUIET_DELAY_MS,
  PREFLIGHT_RECHECK_MS,
  runQuietPreflight,
  scheduleQuietPreflight,
} from './preflight-quiet';

const KEY = ['preflight'];
const RESULT = { ready: true, checks: [], scan: null };

afterEach(() => {
  vi.useRealTimers();
});

describe('the delayed quiet pre-flight', () => {
  it('runs when nothing ran or is running', () => {
    const client = new QueryClient();
    const fetcher = vi.fn().mockResolvedValue(RESULT);
    void runQuietPreflight(client, KEY, fetcher);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('joins the run the drawer already started instead of running another', async () => {
    const client = new QueryClient();
    void client.fetchQuery({ queryKey: KEY, queryFn: () => Promise.resolve(RESULT) });
    const fetcher = vi.fn().mockResolvedValue(RESULT);
    await expect(runQuietPreflight(client, KEY, fetcher)).resolves.toEqual(RESULT);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('skips when a run finished a moment ago, and runs again once it is old', () => {
    vi.useFakeTimers();
    const client = new QueryClient();
    client.setQueryData(KEY, RESULT);
    const fetcher = vi.fn().mockResolvedValue(RESULT);
    void runQuietPreflight(client, KEY, fetcher);
    expect(fetcher).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2_500);
    void runQuietPreflight(client, KEY, fetcher);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});

describe('the scheduled quiet pre-flight', () => {
  const start = (unknown: boolean): { fetcher: () => Promise<unknown>; cancel: () => void } => {
    vi.useFakeTimers();
    const fetcher = vi.fn().mockResolvedValue({ ...RESULT, unknown });
    const cancel = scheduleQuietPreflight<{ unknown: boolean }>(
      new QueryClient(),
      KEY,
      fetcher,
      result => result.unknown
    );
    return { fetcher, cancel };
  };

  it('runs once more, only once, when a check could not run', async () => {
    const { fetcher } = start(true);
    await vi.advanceTimersByTimeAsync(PREFLIGHT_QUIET_DELAY_MS);
    expect(fetcher).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(PREFLIGHT_RECHECK_MS);
    expect(fetcher).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(PREFLIGHT_RECHECK_MS * 3);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('does not run again when everything was checked', async () => {
    const { fetcher } = start(false);
    await vi.advanceTimersByTimeAsync(PREFLIGHT_QUIET_DELAY_MS + PREFLIGHT_RECHECK_MS);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('is dropped by the cancel, before the first run and before the second', async () => {
    const early = start(true);
    early.cancel();
    await vi.advanceTimersByTimeAsync(PREFLIGHT_QUIET_DELAY_MS + PREFLIGHT_RECHECK_MS);
    expect(early.fetcher).not.toHaveBeenCalled();
    const late = start(true);
    await vi.advanceTimersByTimeAsync(PREFLIGHT_QUIET_DELAY_MS);
    late.cancel();
    await vi.advanceTimersByTimeAsync(PREFLIGHT_RECHECK_MS);
    expect(late.fetcher).toHaveBeenCalledTimes(1);
  });
});
