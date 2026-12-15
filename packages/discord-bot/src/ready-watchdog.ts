/**
 * The way out of a bot that is up but not logged in (incident 2026-12-15). Docker does not restart an
 * unhealthy container by itself, so the bot exits itself when the Discord client has not been ready for
 * `NOT_READY_EXIT_MS` in a row; `restart: unless-stopped` then starts a fresh process. The same idea as
 * the gm-browser service in deploy/pi/compose.yml.
 *
 * A running recording is never cut off: while one runs the watchdog waits, and it acts on the first check
 * after the recording has stopped if the client is still not ready (the clock keeps counting).
 */

export const NOT_READY_EXIT_MS = 10 * 60_000;
export const WATCHDOG_INTERVAL_MS = 30_000;

export class ReadyWatchdog {
  /** When the client stopped being ready (or the process started); null while it is ready. */
  private notReadySince: number | null;

  constructor(
    startedAt: number,
    private readonly limitMs: number = NOT_READY_EXIT_MS
  ) {
    this.notReadySince = startedAt;
  }

  /** True when the process should exit now. */
  check(now: number, ready: boolean, recording: boolean): boolean {
    if (ready) {
      this.notReadySince = null;
      return false;
    }
    this.notReadySince ??= now;
    if (recording) return false;
    return now - this.notReadySince >= this.limitMs;
  }

  /** Whole minutes the client has been not ready, for the log line. */
  minutesNotReady(now: number): number {
    return this.notReadySince === null ? 0 : Math.floor((now - this.notReadySince) / 60_000);
  }
}
