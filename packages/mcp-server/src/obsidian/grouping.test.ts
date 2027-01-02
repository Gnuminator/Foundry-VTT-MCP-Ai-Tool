/**
 * Session grouping (docs/design/OBSIDIAN-PLAN.md O2 item 4, shared contract 3): the
 * renderer and `get-play-session` must agree on how markers and gaps split
 * the event log into play sessions. O3 (shared contract 5) extends this to
 * `groupWithPlayRecords`, grouping the union with the play log.
 */
import type { PlayRecord } from '@gnuminator/shared';
import { describe, expect, it } from 'vitest';

import {
  groupSessionEvents,
  groupWithPlayRecords,
  sessionLabel,
  SESSION_GAP_MS,
  type SessionEvent,
} from './grouping.js';

function ev(
  id: string,
  iso: string,
  eventType = 'note',
  details: Record<string, unknown> | null = null
): SessionEvent {
  return { id, timestamp: iso, eventType, actorName: null, description: id, details };
}

describe('groupSessionEvents', () => {
  it('opens an inferred group for the first event, closed as "open" at the end', () => {
    const groups = groupSessionEvents([
      ev('a', '2026-09-28T10:00:00Z'),
      ev('b', '2026-09-28T10:05:00Z'),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ startedBy: 'gap', endedBy: 'open' });
    expect(groups[0]?.events.map(e => e.id)).toEqual(['a', 'b']);
  });

  it('opens an explicit group at session-start and closes it at session-end', () => {
    const groups = groupSessionEvents([
      ev('start', '2026-09-28T18:00:00Z', 'session-start'),
      ev('mid', '2026-09-28T18:30:00Z'),
      ev('end', '2026-09-28T20:00:00Z', 'session-end'),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ startedBy: 'marker', endedBy: 'marker' });
    expect(groups[0]?.events.map(e => e.id)).toEqual(['start', 'mid', 'end']);
  });

  it('splits on a gap over SESSION_GAP_MS and starts an inferred group', () => {
    const t0 = Date.parse('2026-09-28T10:00:00Z');
    const groups = groupSessionEvents([
      ev('a', new Date(t0).toISOString()),
      ev('b', new Date(t0 + SESSION_GAP_MS + 1000).toISOString()),
    ]);
    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({ startedBy: 'gap', endedBy: 'gap' });
    expect(groups[1]).toMatchObject({ startedBy: 'gap', endedBy: 'open' });
  });

  it('does not split within the 3-hour gap, including across midnight', () => {
    const groups = groupSessionEvents([
      ev('a', '2026-09-28T22:30:00Z'),
      ev('b', '2026-09-29T00:30:00Z'),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.events.map(e => e.id)).toEqual(['a', 'b']);
  });

  it('drops a session-end marker with no open group (listed in no group)', () => {
    const groups = groupSessionEvents([
      ev('stray-end', '2026-09-28T10:00:00Z', 'session-end'),
      ev('a', '2026-09-28T10:05:00Z'),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.events.map(e => e.id)).toEqual(['a']);
  });

  it('closes a still-open group when a new session-start arrives without an end', () => {
    const groups = groupSessionEvents([
      ev('start1', '2026-09-28T10:00:00Z', 'session-start'),
      ev('a', '2026-09-28T10:05:00Z'),
      ev('start2', '2026-09-28T10:10:00Z', 'session-start'),
    ]);
    expect(groups).toHaveLength(2);
    expect(groups[0]?.events.map(e => e.id)).toEqual(['start1', 'a']);
    expect(groups[0]?.endedBy).toBe('marker');
    expect(groups[1]?.events.map(e => e.id)).toEqual(['start2']);
    expect(groups[1]?.endedBy).toBe('open');
  });

  it('marks the previous group ended by the gap when a session-start follows a long quiet spell', () => {
    const groups = groupSessionEvents([
      ev('a', '2026-09-28T09:00:00Z'),
      ev('b', '2026-09-28T09:30:00Z'),
      ev('start', '2026-09-28T13:32:00Z', 'session-start'),
    ]);
    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({ startedBy: 'gap', endedBy: 'gap' });
    expect(groups[1]).toMatchObject({ startedBy: 'marker', endedBy: 'open' });
  });

  it('sorts by timestampMs, falling back to timestamp, with ties broken by id', () => {
    const base = Date.parse('2026-09-28T10:00:00Z');
    const groups = groupSessionEvents([
      { id: 'z', timestamp: '2026-09-28T10:00:00Z', timestampMs: base },
      { id: 'a', timestamp: '2026-09-28T09:00:00Z', timestampMs: base },
      { id: 'm', timestamp: new Date(base + 60_000).toISOString() },
    ]);
    const all = groups.flatMap(g => g.events.map(e => e.id));
    expect(all).toEqual(['a', 'z', 'm']);
  });
});

function playRecord(key: string, t: number, kind: PlayRecord['kind'] = 'roll'): PlayRecord {
  return { v: 2, key, t, seq: 1, kind, userId: null, sceneId: null };
}

describe('groupWithPlayRecords', () => {
  it('leaves out an inferred group of ambient records only (world loaded before Start)', () => {
    const t0 = Date.parse('2026-09-28T14:37:22Z');
    const groups = groupWithPlayRecords(
      [ev('start', '2026-09-28T14:37:58Z', 'session-start')],
      [playRecord('scene:1', t0, 'scene'), playRecord('roll:1', t0 + 60_000)]
    );
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ startedBy: 'marker' });
    expect(groups[0]?.playRecords.map(r => r.key)).toEqual(['roll:1']);
    // Not ambient-only once anything else happens in it.
    const kept = groupWithPlayRecords(
      [],
      [playRecord('scene:2', t0, 'scene'), playRecord('hp:1', t0 + 1000, 'hp')]
    );
    expect(kept).toHaveLength(1);
  });

  it('groups log events alone exactly like groupSessionEvents when there are no play records', () => {
    const events = [ev('a', '2026-09-28T10:00:00Z'), ev('b', '2026-09-28T10:05:00Z')];
    const plain = groupSessionEvents(events);
    const union = groupWithPlayRecords(events, []);
    expect(union).toHaveLength(plain.length);
    expect(union[0]?.events.map(e => e.id)).toEqual(plain[0]?.events.map(e => e.id));
    expect(union[0]?.playRecords).toEqual([]);
  });

  it('splits the log events and play records of a group back into their own arrays', () => {
    const t0 = Date.parse('2026-09-28T10:00:00Z');
    const events = [ev('a', new Date(t0).toISOString())];
    const records = [playRecord('r1', t0 + 1000), playRecord('r2', t0 + 2000)];
    const groups = groupWithPlayRecords(events, records);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.events.map(e => e.id)).toEqual(['a']);
    expect(groups[0]?.playRecords.map(r => r.key)).toEqual(['r1', 'r2']);
  });

  it('a play record can bridge what would otherwise be two separate log-only groups', () => {
    const t0 = Date.parse('2026-09-28T10:00:00Z');
    const events = [
      ev('a', new Date(t0).toISOString()),
      ev('b', new Date(t0 + SESSION_GAP_MS + 1000).toISOString()),
    ];
    // Without any play record, `a` and `b` would be more than SESSION_GAP_MS
    // apart and split into two groups (see the plain groupSessionEvents test
    // above); a play record in between keeps every gap under the limit.
    const bridge = playRecord('bridge', t0 + SESSION_GAP_MS / 2);
    const groups = groupWithPlayRecords(events, [bridge]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.events.map(e => e.id)).toEqual(['a', 'b']);
    expect(groups[0]?.playRecords.map(r => r.key)).toEqual(['bridge']);
  });

  it('groups play records alone into sessions when there are no log events at all', () => {
    const t0 = Date.parse('2026-09-28T10:00:00Z');
    const records = [playRecord('r1', t0), playRecord('r2', t0 + SESSION_GAP_MS + 1000)];
    const groups = groupWithPlayRecords([], records);
    expect(groups).toHaveLength(2);
    expect(groups[0]?.events).toEqual([]);
    expect(groups[0]?.playRecords.map(r => r.key)).toEqual(['r1']);
    expect(groups[1]?.playRecords.map(r => r.key)).toEqual(['r2']);
  });

  describe('recording-gap lines', () => {
    const t0 = Date.parse('2026-09-28T10:00:00Z');
    const gap = (id: string, ms: number): SessionEvent =>
      ev(id, new Date(ms).toISOString(), 'pump-gap');

    it('opens no session after a session-end', () => {
      const groups = groupWithPlayRecords(
        [
          ev('start', new Date(t0).toISOString(), 'session-start'),
          ev('end', new Date(t0 + 60_000).toISOString(), 'session-end'),
          gap('gap', t0 + 120_000),
        ],
        []
      );
      expect(groups).toHaveLength(1);
      expect(groups[0]?.events.map(e => e.id)).toEqual(['start', 'end']);
    });

    it('opens no session more than 3 h after the last event, and none alone', () => {
      const groups = groupWithPlayRecords(
        [ev('a', new Date(t0).toISOString()), gap('gap', t0 + SESSION_GAP_MS + 60_000)],
        [playRecord('r1', t0 + 1000)]
      );
      expect(groups).toHaveLength(1);
      expect(groups[0]?.events.map(e => e.id)).toEqual(['a']);
      expect(groupWithPlayRecords([gap('only', t0)], [])).toEqual([]);
    });

    it('keeps the row inside a session and leaves its duration alone', () => {
      const plain = groupWithPlayRecords(
        [ev('a', new Date(t0).toISOString()), ev('b', new Date(t0 + 600_000).toISOString())],
        []
      );
      const withGap = groupWithPlayRecords(
        [
          ev('a', new Date(t0).toISOString()),
          gap('gap', t0 + 300_000),
          ev('b', new Date(t0 + 600_000).toISOString()),
        ],
        []
      );
      expect(withGap).toHaveLength(1);
      expect(withGap[0]?.events.map(e => e.id)).toEqual(['a', 'gap', 'b']);
      expect(withGap[0]?.startedBy).toBe(plain[0]?.startedBy);
      expect(withGap[0]?.endedBy).toBe(plain[0]?.endedBy);
    });
  });
});

describe('sessionLabel', () => {
  it('pads to two digits below 100, and naturally widens from 100', () => {
    expect(sessionLabel(1)).toBe('01');
    expect(sessionLabel(9)).toBe('09');
    expect(sessionLabel(42)).toBe('42');
    expect(sessionLabel(100)).toBe('100');
    expect(sessionLabel(101)).toBe('101');
  });
});

describe('groupWithPlayRecords: only played time is a session', () => {
  const t0 = Date.parse('2026-12-19T09:00:00Z');
  const MIN = 60_000;
  const HOUR = 60 * MIN;
  let seq = 0;

  function rec(
    kind: PlayRecord['kind'],
    t: number,
    userId: string | null = null,
    data: PlayRecord['data'] = {}
  ): PlayRecord {
    seq += 1;
    return { v: 2, key: `${kind}:${seq}`, t, seq, kind, userId, sceneId: null, data };
  }
  const join = (userId: string, t: number, isGM = false, tableViewer = false): PlayRecord =>
    rec('user-join', t, userId, { isGM, ...(tableViewer ? { tableViewer: true } : {}) });
  const leave = (userId: string, t: number): PlayRecord =>
    rec('user-leave', t, userId, { isGM: false });
  const roll = (t: number, userId: string): PlayRecord => rec('roll', t, userId);
  const marker = (id: string, t: number, type: string): SessionEvent =>
    ev(id, new Date(t).toISOString(), type);
  const times = (g: ReturnType<typeof groupWithPlayRecords>[number] | undefined): number[] =>
    (g?.playRecords ?? []).map(r => r.t - t0);

  it('gives prep and one player testing alone no session', () => {
    const records = [
      join('gm', t0, true),
      roll(t0 + MIN, 'gm'),
      join('ann', t0 + 2 * MIN),
      roll(t0 + 3 * MIN, 'ann'),
    ];
    expect(groupWithPlayRecords([], records)).toEqual([]);
  });

  it('does not count the TV as a player', () => {
    const records = [join('ann', t0), join('tv', t0, false, true), roll(t0 + MIN, 'ann')];
    expect(groupWithPlayRecords([], records)).toEqual([]);
  });

  it('cuts a long unmarked day down to the time two players were connected', () => {
    const groups = groupWithPlayRecords(
      [
        ev('prep', new Date(t0 + 30 * MIN).toISOString()),
        ev('play', new Date(t0 + 4 * HOUR).toISOString()),
      ],
      [
        join('gm', t0, true),
        roll(t0 + HOUR, 'gm'),
        roll(t0 + 2 * HOUR, 'gm'),
        join('ann', t0 + 3 * HOUR),
        join('bo', t0 + 3 * HOUR + MIN),
        roll(t0 + 4 * HOUR, 'ann'),
        leave('bo', t0 + 5 * HOUR),
        roll(t0 + 6 * HOUR, 'gm'),
        roll(t0 + 7 * HOUR, 'gm'),
      ]
    );
    expect(groups).toHaveLength(1);
    expect(times(groups[0])).toEqual([3 * HOUR, 3 * HOUR + MIN, 4 * HOUR, 5 * HOUR]);
    expect(groups[0]?.events.map(e => e.id)).toEqual(['play']);
  });

  it('counts a marked session with no player connected, but not a minute-long test', () => {
    const records = [join('ann', t0 - 10 * HOUR), leave('ann', t0 - 9 * HOUR)];
    const marked = (end: number): ReturnType<typeof groupWithPlayRecords> =>
      groupWithPlayRecords(
        [marker('s', t0, 'session-start'), marker('e', t0 + end, 'session-end')],
        records
      );
    expect(marked(MIN)).toEqual([]);
    expect(marked(HOUR).map(g => g.startedBy)).toEqual(['marker']);
  });

  it('keeps a session that was just started', () => {
    const groups = groupWithPlayRecords(
      [marker('s', t0, 'session-start')],
      [join('gm', t0 - MIN, true)]
    );
    expect(groups.map(g => g.endedBy)).toEqual(['open']);
  });

  it('gives a short run with one player before Start no number of its own', () => {
    const groups = groupWithPlayRecords(
      [marker('s', t0 + 30 * MIN, 'session-start'), marker('e', t0 + 3 * HOUR, 'session-end')],
      [join('ann', t0), roll(t0 + MIN, 'ann'), roll(t0 + HOUR, 'ann')]
    );
    expect(groups).toHaveLength(1);
    expect(times(groups[0])).toEqual([HOUR]);
  });

  it('adds what two players did before Start to the marked session', () => {
    const groups = groupWithPlayRecords(
      [marker('s', t0 + 30 * MIN, 'session-start'), marker('e', t0 + 3 * HOUR, 'session-end')],
      [join('ann', t0), join('bo', t0 + MIN), roll(t0 + 2 * MIN, 'bo'), roll(t0 + HOUR, 'ann')]
    );
    expect(groups).toHaveLength(1);
    expect(times(groups[0])).toEqual([0, MIN, 2 * MIN, HOUR]);
  });

  it('forgets who was connected after a long silence', () => {
    const groups = groupWithPlayRecords(
      [],
      [
        join('ann', t0),
        join('bo', t0 + MIN),
        roll(t0 + 2 * MIN, 'bo'),
        join('ann', t0 + 10 * HOUR),
        roll(t0 + 10 * HOUR + MIN, 'ann'),
      ]
    );
    expect(groups).toHaveLength(1);
    expect(times(groups[0])).toEqual([0, MIN, 2 * MIN]);
  });
});
