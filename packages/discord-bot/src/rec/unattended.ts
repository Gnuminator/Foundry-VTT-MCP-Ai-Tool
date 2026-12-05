/**
 * Guards for a recording nobody is watching (audit G1 readiness, findings 1 and 7): stop a
 * recording the table forgot, refuse to start on a nearly full disk, and say so when people were
 * there but nothing was recorded. Pure logic and wording; record-handlers.ts feeds it a clock.
 */

import { statfsSync } from 'node:fs';
import { dirname } from 'node:path';

import { bi } from '../i18n.js';

const DEFAULT_EMPTY_MINUTES = 20;
const DEFAULT_MAX_HOURS = 8;
const DEFAULT_MIN_FREE_GB = 2;

export interface UnattendedLimits {
  /** Stop after this long with no human in the voice channel. */
  emptyAfterMs: number;
  /** Stop at this length whatever happens. */
  maxMs: number;
  /** /record start refuses below this much free space. */
  minFreeBytes: number;
}

/** The limits from the bot settings (minutes, hours, gigabytes); a missing or bad value means the default. */
export function limitsFrom(
  emptyMinutes: number | undefined,
  maxHours: number | undefined,
  minFreeGb: number | undefined
): UnattendedLimits {
  const pos = (n: number | undefined, d: number): number => (n !== undefined && n > 0 ? n : d);
  return {
    emptyAfterMs: pos(emptyMinutes, DEFAULT_EMPTY_MINUTES) * 60_000,
    maxMs: pos(maxHours, DEFAULT_MAX_HOURS) * 3_600_000,
    minFreeBytes: pos(minFreeGb, DEFAULT_MIN_FREE_GB) * 1024 ** 3,
  };
}

/** A positive number from a setting, else undefined. */
export function parsePositive(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

export interface AutoStop {
  /** Goes into session.json as the stop reason. */
  reason: 'auto-empty' | 'auto-cap';
  text: string;
}

export class UnattendedGuard {
  private emptySince: number | null = null;

  constructor(
    private readonly limits: UnattendedLimits,
    private readonly startedAt: number
  ) {}

  /** Look at the channel once; returns why to stop, or null. */
  check(now: number, humans: number): AutoStop | null {
    if (now - this.startedAt >= this.limits.maxMs) {
      const hours = Math.max(1, Math.round(this.limits.maxMs / 3_600_000));
      return {
        reason: 'auto-cap',
        text: bi(
          `Optagelsen har kørt i ${hours} timer og stopper nu af sig selv. Skriv /record start, hvis I stadig spiller.`,
          `The recording has run for ${hours} hours and stops by itself now. Type /record start if you are still playing.`
        ),
      };
    }
    if (humans > 0) {
      this.emptySince = null;
      return null;
    }
    this.emptySince ??= now;
    if (now - this.emptySince < this.limits.emptyAfterMs) return null;
    const minutes = Math.max(1, Math.round(this.limits.emptyAfterMs / 60_000));
    return {
      reason: 'auto-empty',
      text: bi(
        `Der har ikke været nogen i voice channel i ${minutes} minutter, så optagelsen stoppes af sig selv. Skriv /record start for at optage igen.`,
        `Nobody has been in the voice channel for ${minutes} minutes, so the recording stops by itself. Type /record start to record again.`
      ),
    };
  }
}

/** Free bytes on the disk that holds `path` (the nearest folder that exists), or undefined when unknown. */
export function freeBytes(path: string): number | undefined {
  let p = path;
  for (let i = 0; i < 10; i++) {
    try {
      const s = statfsSync(p);
      return Number(s.bavail) * Number(s.bsize);
    } catch {
      const up = dirname(p);
      if (up === p) return undefined;
      p = up;
    }
  }
  return undefined;
}

const gb = (bytes: number): string => (bytes / 1024 ** 3).toFixed(1);

export function lowSpaceMessage(free: number, min: number): string {
  return bi(
    `Der er kun ${gb(free)} GB fri på recorder-værten (kravet er ${gb(min)} GB), så optagelsen startes ikke. Sig det til ejeren.`,
    `Only ${gb(free)} GB is free on the recorder host (the minimum is ${gb(min)} GB), so the recording was not started. Tell the owner.`
  );
}

/** The public reply and the GM line when people were in the channel but no track exists. */
export const NO_TRACKS_REPLY = bi(
  'Optagelsen er stoppet, men der blev ikke gemt noget lyd, selv om der var folk i channelen. Ejeren er sagt til.',
  'Recording stopped, but no audio was saved even though people were in the channel. The owner has been told.'
);
export const NO_TRACKS_ALERT = bi(
  'Optagelsen gav ingen spor, selv om der var folk i voice channel. Tjek mikrofoner og recorder-loggen, før næste session.',
  'The recording produced no tracks although people were in the voice channel. Check microphones and the recorder log before the next session.'
);
