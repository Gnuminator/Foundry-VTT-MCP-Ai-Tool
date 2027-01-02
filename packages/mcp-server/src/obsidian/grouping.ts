/**
 * Group a world's session-log events into play sessions (docs/design/OBSIDIAN-PLAN.md,
 * O2 item 4, shared contract 3). The renderer and the `get-play-session` tool
 * must agree on this: events are sorted by time, then walked once, opening and
 * closing groups on `session-start`/`session-end` markers (from
 * `mark-play-session`) or on a gap over {@link SESSION_GAP_MS} between events.
 *
 * O3 (shared contract 5) extends this to the play log: a play record counts as
 * an event at its own time `t`, with event type `play:<kind>`, purely for
 * session-boundary purposes, so a session's number and bounds are the same
 * whether the code is grouping session-log events alone or the union with play
 * records. {@link groupWithPlayRecords} runs the same {@link groupSessionEvents}
 * over that union and hands back each group's session-log events and play
 * records as two separate, still time-sorted arrays.
 */
import type { PlayRecord } from '@gnuminator/shared';

import { SESSION_GAP_MS } from '../event-pump.js';
import {
  isPaperStartMarker,
  isPaperSyncEvent,
  isPaperSyncRecord,
  nightForSync,
  paperSyncChangeIds,
} from '../paper-night.js';

export { SESSION_GAP_MS };

export interface SessionEvent {
  id?: string;
  timestamp?: string;
  timestampMs?: number;
  eventType?: string;
  actorName?: string | null;
  description?: string;
  details?: Record<string, unknown> | null;
}

export type StartedBy = 'marker' | 'gap';
export type EndedBy = 'marker' | 'gap' | 'open';

export interface SessionGroup {
  events: SessionEvent[];
  startedBy: StartedBy;
  endedBy: EndedBy;
}

/** The event's time in ms: `timestampMs` when finite, else `Date.parse(timestamp)`. */
export function eventTimeMs(event: SessionEvent): number {
  if (typeof event.timestampMs === 'number' && Number.isFinite(event.timestampMs)) {
    return event.timestampMs;
  }
  const parsed = Date.parse(event.timestamp ?? '');
  return Number.isFinite(parsed) ? parsed : 0;
}

function compareEvents(a: SessionEvent, b: SessionEvent): number {
  const byTime = eventTimeMs(a) - eventTimeMs(b);
  if (byTime !== 0) return byTime;
  return (a.id ?? '').localeCompare(b.id ?? '');
}

/**
 * Walk time-sorted events into groups (shared contract 3):
 * - `session-start` closes the current group (if any: `ended_by: marker`, or
 *   `gap` when the start comes more than {@link SESSION_GAP_MS} after its last
 *   event) and opens an explicit group.
 * - `session-end` closes an open group (`ended_by: marker`); with no group
 *   open the marker is dropped (listed in no group).
 * - any other event starts an inferred group (`started_by: gap`) when none is
 *   open or the gap since the group's last event exceeds
 *   {@link SESSION_GAP_MS}, closing the previous one (`ended_by: gap`) first.
 * - a group still open at the end is `ended_by: open`.
 */
export function groupSessionEvents(events: SessionEvent[]): SessionGroup[] {
  const sorted = [...events].sort(compareEvents);
  const groups: SessionGroup[] = [];
  let current: SessionGroup | null = null;

  for (const event of sorted) {
    if (event.eventType === 'session-start') {
      if (current) {
        // A start after a long quiet spell: the previous group had already ended by the gap.
        const prev = current.events[current.events.length - 1];
        const quiet = prev !== undefined && eventTimeMs(event) - eventTimeMs(prev) > SESSION_GAP_MS;
        current.endedBy = quiet ? 'gap' : 'marker';
        groups.push(current);
      }
      current = { events: [event], startedBy: 'marker', endedBy: 'open' };
      continue;
    }
    if (event.eventType === 'session-end') {
      if (current) {
        current.events.push(event);
        current.endedBy = 'marker';
        groups.push(current);
        current = null;
      }
      continue;
    }
    const last = current ? current.events[current.events.length - 1] : undefined;
    const gapExceeded =
      last !== undefined && eventTimeMs(event) - eventTimeMs(last) > SESSION_GAP_MS;
    if (!current || gapExceeded) {
      if (current) {
        current.endedBy = 'gap';
        groups.push(current);
      }
      current = { events: [], startedBy: 'gap', endedBy: 'open' };
    }
    current.events.push(event);
  }
  if (current) {
    current.endedBy = 'open';
    groups.push(current);
  }
  return groups;
}

/** "S01".."S99", then "S100", "S101"... (numbers are 1-based). */
export function sessionLabel(n: number): string {
  return String(n).padStart(2, '0');
}

/** A play session group over the union (shared contract 5): the session-log
 * events (for the note's own timeline) and the play records (for stats),
 * each still sorted oldest first. */
export interface UnionSessionGroup extends SessionGroup {
  playRecords: PlayRecord[];
  /** Started with `mark-play-session` `mode: "paper"` (sheets and dice on paper). */
  paper: boolean;
  /**
   * What the paper syncs after this night wrote (`paper-night.ts`): never boundaries of a session
   * and never in `events` or `playRecords`, so a sync a day later is not a session of its own.
   * Empty unless the group is a paper night.
   */
  paperSync: PaperSyncShare;
}

export interface PaperSyncShare {
  events: SessionEvent[];
  records: PlayRecord[];
}

/** Paper-sync events and records split off the logs (`paper-night.ts`). */
export interface PaperSyncSplit {
  logEvents: SessionEvent[];
  playRecords: PlayRecord[];
  syncEvents: SessionEvent[];
  syncRecords: PlayRecord[];
}

/** Take the paper syncs out of the logs: they are not play, so they open no session. */
export function splitPaperSync(
  logEvents: SessionEvent[],
  playRecords: PlayRecord[]
): PaperSyncSplit {
  const ids = paperSyncChangeIds(logEvents);
  if (ids.size === 0) return { logEvents, playRecords, syncEvents: [], syncRecords: [] };
  const split: PaperSyncSplit = { logEvents: [], playRecords: [], syncEvents: [], syncRecords: [] };
  for (const event of logEvents) {
    const id = event.details?.changeId;
    const sync = isPaperSyncEvent(event) && typeof id === 'string' && ids.has(id);
    (sync ? split.syncEvents : split.logEvents).push(event);
  }
  for (const record of playRecords) {
    (isPaperSyncRecord(record, ids) ? split.syncRecords : split.playRecords).push(record);
  }
  return split;
}

/** A group started by a paper start marker. */
function isPaperGroup(group: SessionGroup): boolean {
  return group.startedBy === 'marker' && group.events.some(isPaperStartMarker);
}

function playRecordEventId(record: PlayRecord): string {
  return `play:${record.key}`;
}

/** A play record as a session-boundary marker only: `groupSessionEvents`
 * never sees the record itself, just enough to sort and gap-test it. */
function playRecordAsEvent(record: PlayRecord): SessionEvent {
  return {
    id: playRecordEventId(record),
    timestampMs: record.t,
    eventType: `play:${record.kind}`,
    actorName: record.actor?.name ?? null,
  };
}

/**
 * Play records that happen around a table without anyone playing: opening a
 * scene, users joining, placing tokens, the clock. A group made only of these
 * (e.g. the GM loading the world a minute before pressing Start) is not a
 * play session.
 */
const AMBIENT_KINDS: ReadonlySet<string> = new Set([
  'scene',
  'user-join',
  'user-leave',
  'token-move',
  'token-create',
  'token-delete',
  'actor-create',
  'actor-delete',
  'world-time',
]);

function isAmbientOnly(group: UnionSessionGroup): boolean {
  return (
    group.startedBy === 'gap' &&
    group.events.length === 0 &&
    group.playRecords.every(r => AMBIENT_KINDS.has(r.kind))
  );
}

/** Fewest players connected at once that make an unmarked group a play session. */
export const MIN_PLAYERS = 2;

/** A marked group shorter than this, with no player connected, is a test of the button. */
export const TEST_MARKER_MS = 10 * 60 * 1000;

/** Kept before the second player arrives: the first one's arrival belongs to the session. */
export const ARRIVAL_MS = 10 * 60 * 1000;

/** `[from, to]` in ms. */
type Span = [number, number];

/**
 * Who was connected when, from the play records. `null` when the log has no join records that say
 * who is a GM, so nothing can be told about players (older logs, the tests).
 */
interface Presence {
  /** Times when at least one player was connected. */
  any: Span[];
  /** Times when at least {@link MIN_PLAYERS} players were connected at once. */
  enough: Span[];
}

function readPresence(records: readonly PlayRecord[]): Presence | null {
  const known = new Set<string>();
  let told = false;
  for (const record of records) {
    if (record.kind !== 'user-join' || typeof record.data?.isGM !== 'boolean') continue;
    told = true;
    // The TV's table viewer is a screen, not a person.
    if (!record.data.isGM && record.data.tableViewer !== true && record.userId) {
      known.add(record.userId);
    }
  }
  if (!told) return null;

  const sorted = [...records].sort((a, b) => a.t - b.t);
  const present = new Set<string>();
  const out: Presence = { any: [], enough: [] };
  const open: Array<number | null> = [null, null];
  const spans = [out.any, out.enough];
  const least = [1, MIN_PLAYERS];
  let previous: number | null = null;
  const settle = (t: number): void => {
    for (let i = 0; i < spans.length; i++) {
      const from = open[i] ?? null;
      if (present.size >= (least[i] ?? 1)) {
        if (from === null) open[i] = t;
      } else if (from !== null) {
        spans[i]?.push([from, t]);
        open[i] = null;
      }
    }
  };
  for (const record of sorted) {
    // After a long silence nobody is counted as still connected (a restart logs no leaves).
    if (previous !== null && record.t - previous > SESSION_GAP_MS) {
      present.clear();
      settle(previous);
    }
    const userId = record.userId;
    if (userId && known.has(userId)) {
      if (record.kind === 'user-leave') present.delete(userId);
      else present.add(userId);
      settle(record.t);
    }
    previous = record.t;
  }
  if (previous !== null) {
    present.clear();
    settle(previous);
  }
  return out;
}

function hasMarker(events: readonly SessionEvent[], type: string): boolean {
  return events.some(e => e.eventType === type);
}

/** The part of `spans` inside the group, as one span from the first to the last moment. */
function overlap(group: UnionSessionGroup, spans: readonly Span[]): Span | null {
  const from = groupStartMs(group);
  const to = groupEndMs(group);
  const inside = spans.filter(([a, b]) => b >= from && a <= to);
  const first = inside[0];
  const last = inside[inside.length - 1];
  return first && last ? [Math.max(first[0], from), Math.min(last[1], to)] : null;
}

/** The group cut down to one span of time. */
function trim(group: UnionSessionGroup, [from, to]: Span): UnionSessionGroup {
  const within = (t: number): boolean => t >= from && t <= to;
  return {
    ...group,
    events: group.events.filter(e => within(eventTimeMs(e))),
    playRecords: group.playRecords.filter(r => within(r.t)),
  };
}

/**
 * Keep only what was played, so prep and tests take no session number:
 * - a marked group (`mark-play-session`, Start or End) counts, except a closed one under
 *   {@link TEST_MARKER_MS} with no player connected;
 * - an unmarked group counts only for the time {@link MIN_PLAYERS} players were connected at once,
 *   and is cut down to that time;
 * - what was played just before the GM pressed Start belongs to the marked session.
 */
function playedOnly(groups: UnionSessionGroup[], presence: Presence): UnionSessionGroup[] {
  const out: UnionSessionGroup[] = [];
  let leadIn: UnionSessionGroup | null = null;
  for (const group of groups) {
    const marked = group.startedBy === 'marker' || hasMarker(group.events, 'session-end');
    if (!marked) {
      const played = overlap(group, presence.enough);
      if (!played) continue;
      const cut = trim(group, [played[0] - ARRIVAL_MS, played[1]]);
      // `marker` with no End marker in it: a Start marker closed it.
      if (group.endedBy === 'marker') leadIn = cut;
      else out.push(cut);
      continue;
    }
    const isTest =
      group.startedBy === 'marker' &&
      !group.paper &&
      group.endedBy !== 'open' &&
      groupEndMs(group) - groupStartMs(group) < TEST_MARKER_MS &&
      !overlap(group, presence.any);
    const before: UnionSessionGroup | null = leadIn;
    leadIn = null;
    if (isTest) {
      if (before) out.push(before);
      continue;
    }
    out.push(
      before
        ? {
            ...group,
            events: [...before.events, ...group.events],
            playRecords: [...before.playRecords, ...group.playRecords],
          }
        : group
    );
  }
  if (leadIn) out.push(leadIn);
  return out;
}

/**
 * Group the union of session-log events and play records (shared contract 5),
 * then split each group's synthetic events back into the session-log events
 * and play records that produced them. Only played groups are returned (see
 * {@link playedOnly}), and inferred groups with nothing but ambient play records
 * are left out: what is left out gets no session number.
 */
export function groupWithPlayRecords(
  logEvents: SessionEvent[],
  playRecords: PlayRecord[]
): UnionSessionGroup[] {
  // A recording-gap line (item play-log-gaps) is a note about the log, not play: it never opens or
  // stretches a session. It is shown in the group whose span holds it, else dropped.
  const gapLines = logEvents.filter(e => e.eventType === PUMP_GAP_EVENT);
  const split = splitPaperSync(
    gapLines.length > 0 ? logEvents.filter(e => e.eventType !== PUMP_GAP_EVENT) : logEvents,
    playRecords
  );
  const byEventId = new Map<string, PlayRecord>();
  for (const record of split.playRecords) byEventId.set(playRecordEventId(record), record);
  const union = [...split.logEvents, ...split.playRecords.map(playRecordAsEvent)];
  const all = groupSessionEvents(union)
    .map((group): UnionSessionGroup => {
      const events: SessionEvent[] = [];
      const records: PlayRecord[] = [];
      for (const event of group.events) {
        const record = event.id ? byEventId.get(event.id) : undefined;
        if (record) records.push(record);
        else events.push(event);
      }
      records.sort((a, b) => a.t - b.t || a.key.localeCompare(b.key));
      return {
        events,
        playRecords: records,
        startedBy: group.startedBy,
        endedBy: group.endedBy,
        paper: isPaperGroup(group),
        paperSync: { events: [], records: [] },
      };
    })
    .filter(group => !isAmbientOnly(group));
  const presence = readPresence(split.playRecords);
  const groups = presence ? playedOnly(all, presence).filter(group => !isAmbientOnly(group)) : all;

  for (const gap of gapLines) {
    const t = eventTimeMs(gap);
    const home = groups.find(group => t >= groupStartMs(group) && t <= groupEndMs(group));
    if (!home) continue;
    home.events.push(gap);
    home.events.sort((a, b) => eventTimeMs(a) - eventTimeMs(b));
  }

  // A sync belongs to the newest paper night that started before it.
  const nights = groups
    .filter(group => group.paper)
    .map(group => ({ group, startMs: groupStartMs(group) }))
    .sort((a, b) => a.startMs - b.startMs);
  const starts = nights.map(night => night.startMs);
  const nightFor = (timeMs: number): UnionSessionGroup | null =>
    nights[nightForSync(starts, timeMs)]?.group ?? null;
  for (const event of split.syncEvents) {
    nightFor(eventTimeMs(event))?.paperSync.events.push(event);
  }
  for (const record of split.syncRecords) nightFor(record.t)?.paperSync.records.push(record);
  return groups;
}

const PUMP_GAP_EVENT = 'pump-gap';

function groupEndMs(group: UnionSessionGroup): number {
  let max = -Infinity;
  for (const event of group.events) max = Math.max(max, eventTimeMs(event));
  for (const record of group.playRecords) max = Math.max(max, record.t);
  return max;
}

function groupStartMs(group: UnionSessionGroup): number {
  let min = Infinity;
  for (const event of group.events) min = Math.min(min, eventTimeMs(event));
  for (const record of group.playRecords) min = Math.min(min, record.t);
  return Number.isFinite(min) ? min : 0;
}

/**
 * The paper-sync records no paper night claims (a sync with no paper marker before it). Stats
 * still keep them out of the play numbers and add them to the campaign net change.
 */
export function unclaimedPaperSync(
  groups: readonly UnionSessionGroup[],
  split: Pick<PaperSyncSplit, 'syncRecords'>
): PlayRecord[] {
  const claimed = new Set<string>();
  for (const group of groups) for (const record of group.paperSync.records) claimed.add(record.key);
  return split.syncRecords.filter(record => !claimed.has(record.key));
}
