/**
 * "Is it me or the server" (I-208): the pure rules. Each browser samples its own map speed and
 * delay to the server (the numbers Foundry already shows in the Players list), and one chosen
 * user sees a short amber note beside a player with a full minute of trouble.
 *
 * No Foundry here, so every rule has a test; `player-health.ts` does the wiring.
 */

/** How often a browser looks at its own numbers. */
export const SAMPLE_MS = 5_000;
/** A slow map has to last this long before anything is shown. */
const WINDOW_MS = 60_000;
/**
 * A slow connection needs longer: Foundry's delay is the mean of the last four pings, 30 s apart,
 * so one very slow round trip stays in it for two minutes. Three minutes keeps that under the
 * bad share.
 */
const DELAY_WINDOW_MS = 180_000;
/** A window counts as full when its samples span this much less (timers drift on a slow machine). */
const SPAN_SLACK_MS = 5_000;
const MIN_SAMPLES = 6;
/** Share of the window's samples that must be bad. Also gives a quick, steady recovery. */
const BAD_SHARE = 0.8;
/** A map is slow below this share of the frame cap (Foundry's own "poor" limit). */
const SLOW_FPS_SHARE = 0.5;
/** A connection is slow above this one-way delay in ms (Foundry's own "poor" limit). */
const SLOW_DELAY_MS = 1000;
/** Each browser sends one summary this often, and it is what gets saved. */
export const SUMMARY_MS = 60_000;
/** A visible, online browser silent this long (two summaries missed) is "no answer". */
export const SILENT_MS = 150_000;

export interface HealthSample {
  t: number;
  /** Null without a map (no canvas). */
  fps: number | null;
  /** Null before the server time has synced. */
  delayMs: number | null;
  /** The frame cap the map draws at (60 when uncapped). */
  cap: number;
}

export interface HealthStatus {
  /** Set (the mean fps of the window) only when the map has been slow for a full minute. */
  slowMapFps: number | null;
  /** Set (the mean delay) only when the connection has been slow for three minutes. */
  slowDelayMs: number | null;
}

export const OK_STATUS: HealthStatus = { slowMapFps: null, slowDelayMs: null };

function mean(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  return Math.round(values.reduce((a, b) => a + b, 0) / values.length);
}

/** The last few minutes of samples; `hidden` time is never added, and clears the window. */
export class HealthWindow {
  private samples: HealthSample[] = [];

  add(sample: HealthSample): void {
    this.samples.push(sample);
    this.samples = this.samples.filter(s => s.t > sample.t - DELAY_WINDOW_MS - 1000);
  }

  /** The page went hidden (or came back): old numbers must not count afterwards. */
  clear(): void {
    this.samples = [];
  }

  status(): HealthStatus {
    return {
      slowMapFps: this.trouble(
        WINDOW_MS,
        s => s.fps,
        (v, s) => v < s.cap * SLOW_FPS_SHARE
      ),
      slowDelayMs: this.trouble(
        DELAY_WINDOW_MS,
        s => s.delayMs,
        v => v > SLOW_DELAY_MS
      ),
    };
  }

  private trouble(
    windowMs: number,
    value: (s: HealthSample) => number | null,
    bad: (v: number, s: HealthSample) => boolean
  ): number | null {
    const newest = this.samples.at(-1)?.t ?? 0;
    const rows = this.samples.filter(s => value(s) !== null && s.t > newest - windowMs - 1000);
    if (rows.length < MIN_SAMPLES) return null;
    if (rows[rows.length - 1].t - rows[0].t < windowMs - SPAN_SLACK_MS) return null;
    const badRows = rows.filter(s => bad(value(s) as number, s));
    if (badRows.length < rows.length * BAD_SHARE) return null;
    // The number shown is the bad stretch's, so one good second does not read as "slow map, 40 fps".
    return mean(badRows.map(s => value(s) as number));
  }
}

/** One minute's saved numbers for one player. */
export interface HealthSummary {
  /** Mean and lowest fps while the page was visible; null without a map or fully hidden. */
  fps: number | null;
  fpsMin: number | null;
  fpsCap: number | null;
  delayMs: number | null;
  delayMaxMs: number | null;
  /** Seconds of this minute the page was hidden (another tab, or minimised). */
  hiddenSec: number;
  /** Seconds this summary covers. */
  seconds: number;
}

/** Collects the samples and the hidden time between two summaries. */
export class SummaryCollector {
  private fps: number[] = [];
  private delay: number[] = [];
  private cap: number | null = null;
  private hiddenMs = 0;
  private hiddenSince: number | null = null;
  private since: number;

  constructor(now: number, hidden = false) {
    this.since = now;
    if (hidden) this.hiddenSince = now;
  }

  add(sample: HealthSample): void {
    if (sample.fps !== null) {
      this.fps.push(sample.fps);
      this.cap = sample.cap;
    }
    if (sample.delayMs !== null) this.delay.push(sample.delayMs);
  }

  setHidden(hidden: boolean, now: number): void {
    if (hidden) this.hiddenSince ??= now;
    else if (this.hiddenSince !== null) {
      this.hiddenMs += now - this.hiddenSince;
      this.hiddenSince = null;
    }
  }

  /** The summary so far; the collector starts the next one. */
  drain(now: number): HealthSummary {
    const hidden = this.hiddenMs + (this.hiddenSince === null ? 0 : now - this.hiddenSince);
    const summary: HealthSummary = {
      fps: mean(this.fps),
      fpsMin: this.fps.length ? Math.round(Math.min(...this.fps)) : null,
      fpsCap: this.cap,
      delayMs: mean(this.delay),
      delayMaxMs: this.delay.length ? Math.round(Math.max(...this.delay)) : null,
      hiddenSec: Math.round(hidden / 1000),
      seconds: Math.round((now - this.since) / 1000),
    };
    this.fps = [];
    this.delay = [];
    this.cap = null;
    this.hiddenMs = 0;
    if (this.hiddenSince !== null) this.hiddenSince = now;
    this.since = now;
    return summary;
  }
}

/** What goes over the module socket. `summary` is set once a minute only. */
export interface HealthReport {
  type: 'playerHealth';
  t: number;
  hidden: boolean;
  status: HealthStatus;
  summary?: HealthSummary;
}

function finite(value: unknown, max: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return Math.min(Math.round(value), max);
}

/** A clean copy of a received report, or null (it comes from another browser). */
export function readReport(raw: unknown): HealthReport | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.type !== 'playerHealth') return null;
  const t = finite(r.t, Number.MAX_SAFE_INTEGER);
  if (t === null) return null;
  const status = (r.status ?? {}) as Record<string, unknown>;
  const report: HealthReport = {
    type: 'playerHealth',
    t,
    hidden: r.hidden === true,
    status: {
      slowMapFps: finite(status.slowMapFps, 1000),
      slowDelayMs: finite(status.slowDelayMs, 600_000),
    },
  };
  if (r.summary && typeof r.summary === 'object') {
    const s = r.summary as Record<string, unknown>;
    report.summary = {
      fps: finite(s.fps, 1000),
      fpsMin: finite(s.fpsMin, 1000),
      fpsCap: finite(s.fpsCap, 1000),
      delayMs: finite(s.delayMs, 600_000),
      delayMaxMs: finite(s.delayMaxMs, 600_000),
      hiddenSec: finite(s.hiddenSec, 86_400) ?? 0,
      seconds: finite(s.seconds, 86_400) ?? 0,
    };
  }
  return report;
}

/** The note beside a name, from that user's latest report. Null shows nothing. */
export function noteText(
  entry: { receivedAt: number; report: HealthReport } | undefined,
  now: number
): string | null {
  if (!entry) return null;
  const { report, receivedAt } = entry;
  // A hidden tab shows nothing, and may report late without being "no answer".
  if (report.hidden) return null;
  if (now - receivedAt > SILENT_MS) return 'no answer';
  const parts: string[] = [];
  if (report.status.slowMapFps !== null) parts.push(`slow map, ${report.status.slowMapFps} fps`);
  if (report.status.slowDelayMs !== null) {
    parts.push(`slow connection, ${report.status.slowDelayMs} ms`);
  }
  return parts.length ? parts.join('; ') : null;
}
