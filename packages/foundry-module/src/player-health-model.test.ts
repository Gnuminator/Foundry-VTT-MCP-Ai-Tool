import { describe, expect, it } from 'vitest';
import {
  HealthWindow,
  SAMPLE_MS,
  SILENT_MS,
  SummaryCollector,
  noteText,
  readReport,
  type HealthReport,
  type HealthSample,
} from './player-health-model.js';

const sample = (t: number, fps: number | null, delayMs = 50, cap = 60): HealthSample => ({
  t,
  fps,
  delayMs,
  cap,
});

/** `seconds` of samples every 5 s, starting at `from`. */
function run(
  window: HealthWindow,
  from: number,
  seconds: number,
  fps: number | null,
  delay = 50
): number {
  let t = from;
  for (let i = 0; i <= seconds * 1000; i += SAMPLE_MS) {
    t = from + i;
    window.add(sample(t, fps, delay));
  }
  return t;
}

describe('HealthWindow', () => {
  it('says nothing before a full minute of trouble', () => {
    const window = new HealthWindow();
    run(window, 0, 50, 14);
    expect(window.status().slowMapFps).toBeNull();
  });

  it('flags a map under half the cap for a minute, with its fps', () => {
    const window = new HealthWindow();
    run(window, 0, 60, 14);
    expect(window.status()).toEqual({ slowMapFps: 14, slowDelayMs: null });
  });

  it('keeps quiet at half the cap or better', () => {
    const window = new HealthWindow();
    run(window, 0, 90, 30);
    expect(window.status().slowMapFps).toBeNull();
  });

  it('uses the browser frame cap, not 60', () => {
    const window = new HealthWindow();
    for (let t = 0; t <= 60_000; t += SAMPLE_MS) window.add(sample(t, 20, 50, 30));
    expect(window.status().slowMapFps).toBeNull();
  });

  it('goes away soon after the map recovers', () => {
    const window = new HealthWindow();
    const end = run(window, 0, 60, 14);
    run(window, end + SAMPLE_MS, 10, 60);
    expect(window.status().slowMapFps).toBeNull();
  });

  it('flags a slow connection over 1000 ms for three minutes', () => {
    const window = new HealthWindow();
    const end = run(window, 0, 120, 60, 1400);
    expect(window.status().slowDelayMs).toBeNull();
    run(window, end + SAMPLE_MS, 60, 60, 1400);
    expect(window.status()).toEqual({ slowMapFps: null, slowDelayMs: 1400 });
  });

  it('says nothing for one slow round trip that Foundry averages for two minutes', () => {
    const window = new HealthWindow();
    let end = run(window, 0, 180, 60, 100);
    end = run(window, end + SAMPLE_MS, 120, 60, 1075);
    expect(window.status().slowDelayMs).toBeNull();
    run(window, end + SAMPLE_MS, 60, 60, 100);
    expect(window.status().slowDelayMs).toBeNull();
  });

  it('ignores samples without a map', () => {
    const window = new HealthWindow();
    run(window, 0, 90, null);
    expect(window.status().slowMapFps).toBeNull();
  });

  it('starts over after a hidden tab', () => {
    const window = new HealthWindow();
    const end = run(window, 0, 60, 14);
    window.clear();
    window.add(sample(end + 100_000, 14));
    expect(window.status().slowMapFps).toBeNull();
  });
});

describe('SummaryCollector', () => {
  it('sums up a minute and marks the hidden seconds', () => {
    const collector = new SummaryCollector(0);
    collector.add(sample(5000, 60, 40));
    collector.add(sample(10_000, 20, 80));
    collector.setHidden(true, 30_000);
    collector.setHidden(false, 50_000);
    expect(collector.drain(60_000)).toEqual({
      fps: 40,
      fpsMin: 20,
      fpsCap: 60,
      delayMs: 60,
      delayMaxMs: 80,
      hiddenSec: 20,
      seconds: 60,
    });
  });

  it('keeps counting a tab that stays hidden into the next minute', () => {
    const collector = new SummaryCollector(0, true);
    expect(collector.drain(60_000)).toMatchObject({ fps: null, delayMs: null, hiddenSec: 60 });
    expect(collector.drain(120_000)).toMatchObject({ hiddenSec: 60, seconds: 60 });
  });
});

const report = (over: Partial<HealthReport> = {}): HealthReport => ({
  type: 'playerHealth',
  t: 0,
  hidden: false,
  status: { slowMapFps: null, slowDelayMs: null },
  ...over,
});

describe('noteText', () => {
  const at = (r: HealthReport): { receivedAt: number; report: HealthReport } => ({
    receivedAt: 1000,
    report: r,
  });

  it('shows nothing for a fine browser or one that never reported', () => {
    expect(noteText(at(report()), 2000)).toBeNull();
    expect(noteText(undefined, 2000)).toBeNull();
  });

  it('words the two troubles as agreed', () => {
    expect(noteText(at(report({ status: { slowMapFps: 14, slowDelayMs: null } })), 2000)).toBe(
      'slow map, 14 fps'
    );
    expect(noteText(at(report({ status: { slowMapFps: null, slowDelayMs: 900 } })), 2000)).toBe(
      'slow connection, 900 ms'
    );
  });

  it('says no answer after two missed summaries, never for a hidden tab', () => {
    expect(noteText(at(report()), 1000 + SILENT_MS + 1)).toBe('no answer');
    expect(noteText(at(report({ hidden: true })), 1000 + SILENT_MS * 10)).toBeNull();
  });
});

describe('readReport', () => {
  it('rejects other messages and bad shapes', () => {
    expect(readReport(null)).toBeNull();
    expect(readReport({ type: 'usageEvents' })).toBeNull();
    expect(readReport({ type: 'playerHealth' })).toBeNull();
  });

  it('cleans numbers that are not numbers', () => {
    const clean = readReport({
      type: 'playerHealth',
      t: 5,
      status: { slowMapFps: 'x', slowDelayMs: -3 },
      summary: { fps: 1e9, hiddenSec: 'no', extra: 'dropped' },
    });
    expect(clean?.status).toEqual({ slowMapFps: null, slowDelayMs: null });
    expect(clean?.summary).toMatchObject({ fps: 1000, hiddenSec: 0 });
    expect(clean?.summary).not.toHaveProperty('extra');
  });
});
