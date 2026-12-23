import type { QueryClient, QueryKey } from '@tanstack/react-query';

/** How long the quiet run on reconnect waits after the page loads. */
export const PREFLIGHT_QUIET_DELAY_MS = 2_000;

/** How long after a quiet run that could not check everything the one extra run comes. */
export const PREFLIGHT_RECHECK_MS = 90_000;

/**
 * The delayed quiet pre-flight run. The Pre-flight drawer (docked in Before) may have run it
 * meanwhile: a run that is fetching is joined, and one that finished within the delay is not
 * repeated. Resolves to that run's result, or undefined when it failed.
 */
export function runQuietPreflight<T>(
  queryClient: QueryClient,
  queryKey: QueryKey,
  fetcher: () => Promise<T>
): Promise<T | undefined> {
  const state = queryClient.getQueryState<T>(queryKey);
  if (
    state?.fetchStatus !== 'fetching' &&
    state?.dataUpdatedAt &&
    Date.now() - state.dataUpdatedAt < PREFLIGHT_QUIET_DELAY_MS
  ) {
    return Promise.resolve(state.data);
  }
  return queryClient
    .fetchQuery({ queryKey, queryFn: fetcher, staleTime: 0 })
    .catch(() => undefined);
}

/**
 * The quiet run after a moment, and one more about 90 s later when `again` says the first could
 * not check everything (right after a start some checks cannot run yet). Returns the cancel.
 */
export function scheduleQuietPreflight<T>(
  queryClient: QueryClient,
  queryKey: QueryKey,
  fetcher: () => Promise<T>,
  again: (result: T) => boolean
): () => void {
  let cancelled = false;
  let timer = setTimeout(() => {
    void runQuietPreflight(queryClient, queryKey, fetcher).then(result => {
      if (cancelled || result === undefined || !again(result)) return;
      timer = setTimeout(
        () => void runQuietPreflight(queryClient, queryKey, fetcher),
        PREFLIGHT_RECHECK_MS
      );
    });
  }, PREFLIGHT_QUIET_DELAY_MS);
  return (): void => {
    cancelled = true;
    clearTimeout(timer);
  };
}
