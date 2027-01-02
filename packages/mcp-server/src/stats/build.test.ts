/**
 * The stats builder (docs/design/OBSIDIAN-PLAN.md section 8, O3): damage/healing come
 * only from HP deltas (never double-counted against the roll that caused
 * them), downs/kills, attribution when several rolls share a chat message,
 * combats, resources of every kind, and that session numbering always
 * matches `groupWithPlayRecords` (the same grouping the session notes use).
 */
import type { PlayActorRef, PlayRecord } from '@gnuminator/shared';
import { describe, expect, it } from 'vitest';

import { groupWithPlayRecords, type SessionEvent } from '../obsidian/grouping.js';

import { buildStats } from './build.js';
import type { StatsModel } from './types.js';

const PC: PlayActorRef = { uuid: 'Actor.pc1', isPC: true, name: 'Ilvara' };
const NPC: PlayActorRef = { uuid: 'Actor.npc1', isPC: false, name: 'Ravelin' };
const T0 = Date.parse('2026-10-01T12:00:00.000Z');

function roll(
  key: string,
  t: number,
  actor: PlayActorRef,
  messageId: string,
  overrides: Partial<PlayRecord['roll']> = {},
  extra: Partial<PlayRecord> = {}
): PlayRecord {
  return {
    v: 2,
    key,
    t,
    seq: 1,
    kind: 'roll',
    userId: 'user1',
    sceneId: null,
    actor,
    roll: {
      formula: '1d20',
      total: 10,
      dice: [{ faces: 20, results: [10] }],
      crit: false,
      fumble: false,
      advantage: null,
      rollType: 'attack',
      ...overrides,
    },
    source: { messageId },
    ...extra,
  };
}

function hp(
  key: string,
  t: number,
  actor: PlayActorRef,
  before: number,
  after: number,
  extra: Partial<PlayRecord> = {}
): PlayRecord {
  return {
    v: 2,
    key,
    t,
    seq: 1,
    kind: 'hp',
    userId: null,
    sceneId: null,
    actor,
    path: 'system.attributes.hp.value',
    before,
    after,
    delta: after - before,
    ...extra,
  };
}

function build(records: PlayRecord[], logEvents: SessionEvent[] = []): StatsModel {
  return buildStats({ worldId: 'test-world', logEvents, playRecords: records });
}

describe('buildStats: a long play log', () => {
  it('handles more records than fit in a spread (no "Maximum call stack size exceeded")', () => {
    // 200k records: Math.min(...times) or push(...records) would overflow the stack here.
    const records: PlayRecord[] = [];
    for (let i = 0; i < 200_000; i += 1) records.push(hp(`h${i}`, T0 + i, PC, 20, 19));
    const stats = build(records);
    expect(stats.sessions).toHaveLength(1);
    expect(stats.sessions[0].startedAt).toBe(new Date(T0).toISOString());
    expect(stats.sessions[0].endedAt).toBe(new Date(T0 + 199_999).toISOString());
  });
});

describe('buildStats: the highest roll', () => {
  it('is the highest PC d20 roll; NPC rolls and damage totals never win, the earliest wins a tie', () => {
    const stats = build([
      roll('r1', T0, PC, 'm1', { total: 19, rollType: 'attack', label: 'Longsword attack' }),
      roll('r2', T0 + 1000, PC, 'm2', {
        total: 27,
        natural: 20,
        rollType: 'skill',
        label: 'Athletics check',
      }),
      roll('r3', T0 + 2000, NPC, 'm3', { total: 31, rollType: 'skill', label: 'Stealth check' }),
      roll('r4', T0 + 3000, PC, 'm4', { total: 40, rollType: 'damage', label: 'Fireball damage' }),
      roll('r5', T0 + 4000, PC, 'm5', { total: 27, rollType: 'save', label: 'Wisdom save' }),
    ]);
    expect(stats.sessions[0]?.highestRoll).toEqual({
      total: 27,
      name: 'Ilvara',
      label: 'Athletics check',
      rollType: 'skill',
      natural: 20,
      at: new Date(T0 + 1000).toISOString(),
    });
  });

  it('names a roll without a label from its subject and takes the natural d20 from its dice', () => {
    const stats = build([
      roll('r1', T0, PC, 'm1', {
        total: 18,
        rollType: 'skill',
        subject: 'prc',
        dice: [{ faces: 20, results: [16] }],
      }),
      roll('r2', T0 + 1000, PC, 'm2', { total: 7, rollType: 'save', subject: 'con' }),
    ]);
    expect(stats.sessions[0]?.highestRoll).toMatchObject({
      total: 18,
      label: 'Perception check',
      natural: 16,
    });
  });

  it('is null without a PC d20 roll', () => {
    const stats = build([
      roll('r1', T0, NPC, 'm1', { total: 18, rollType: 'attack' }),
      roll('r2', T0 + 1000, PC, 'm2', { total: 12, rollType: 'healing' }),
    ]);
    expect(stats.sessions[0]?.highestRoll).toBeNull();
  });
});

describe('buildStats: public roll stats (player vault)', () => {
  const visible = (v: string): Partial<PlayRecord> => ({ data: { visibility: v } });

  it('canary: blind, GM, self and unrecorded rolls never reach the public fields', () => {
    const stats = build([
      roll(
        'r1',
        T0,
        PC,
        'm1',
        { total: 15, natural: 15, rollType: 'check', label: 'Public check' },
        visible('public')
      ),
      roll(
        'r2',
        T0 + 1000,
        PC,
        'm2',
        {
          total: 40,
          natural: 20,
          crit: true,
          dice: [{ faces: 20, results: [20] }],
          rollType: 'check',
          label: 'Blind secret',
        },
        visible('blind')
      ),
      roll(
        'r3',
        T0 + 2000,
        PC,
        'm3',
        {
          total: 41,
          natural: 20,
          crit: true,
          dice: [{ faces: 20, results: [20] }],
          rollType: 'check',
          label: 'GM secret',
        },
        visible('gm')
      ),
      roll(
        'r4',
        T0 + 3000,
        PC,
        'm4',
        {
          total: 42,
          natural: 1,
          fumble: true,
          dice: [{ faces: 20, results: [1] }],
          rollType: 'check',
          label: 'Self secret',
        },
        visible('self')
      ),
      roll('r5', T0 + 4000, PC, 'm5', {
        total: 43,
        natural: 20,
        crit: true,
        dice: [{ faces: 20, results: [20] }],
        rollType: 'check',
        label: 'Old record',
      }),
      roll(
        'r6',
        T0 + 5000,
        PC,
        'm6',
        {
          total: 44,
          natural: 20,
          crit: true,
          dice: [{ faces: 20, results: [20] }],
          rollType: 'check',
          label: 'Odd value',
        },
        visible('whatever')
      ),
    ]);
    const pc = stats.pcs[0];
    expect(pc?.rolls).toBe(6);
    expect(pc?.publicRolls).toBe(1);
    expect(pc?.publicCrits).toBe(0);
    expect(pc?.publicFumbles).toBe(0);
    expect(pc?.publicD20.reduce((a, b) => a + b, 0)).toBe(1);
    expect(pc?.publicD20[9]).toBe(1); // only the public roll's default d20 result of 10
    expect(pc?.publicD20[19]).toBe(0);
    expect(pc?.publicD20[0]).toBe(0);
    expect(pc?.publicHighestRoll).toMatchObject({ total: 15, label: 'Public check' });
    // The session's public counts (the Discord summary) leave the same rolls out.
    expect(stats.sessions[0]).toMatchObject({
      rolls: 6,
      publicRolls: 1,
      publicCrits: 0,
      publicFumbles: 0,
    });
    const text = JSON.stringify({ a: pc?.publicRolls, b: pc?.publicHighestRoll, c: pc?.publicD20 });
    for (const secret of ['Blind secret', 'GM secret', 'Self secret', 'Old record', 'Odd value']) {
      expect(text).not.toContain(secret);
    }
  });

  it('counts public crits, fumbles and d20 results and keeps the highest public roll', () => {
    const stats = build([
      roll(
        'r1',
        T0,
        PC,
        'm1',
        {
          total: 30,
          natural: 20,
          crit: true,
          dice: [{ faces: 20, results: [20] }],
          rollType: 'attack',
        },
        visible('public')
      ),
      roll(
        'r2',
        T0 + 1000,
        PC,
        'm2',
        {
          total: 3,
          natural: 1,
          fumble: true,
          dice: [{ faces: 20, results: [1] }],
          rollType: 'attack',
        },
        visible('public')
      ),
    ]);
    const pc = stats.pcs[0];
    expect(pc).toMatchObject({ publicRolls: 2, publicCrits: 1, publicFumbles: 1 });
    expect(pc?.publicD20[19]).toBe(1);
    expect(pc?.publicD20[0]).toBe(1);
    expect(pc?.publicHighestRoll?.total).toBe(30);
  });

  it('counts critical hits and misses on attack rolls only, not on a natural 20 or 1 in a check', () => {
    const stats = build([
      roll(
        'r1',
        T0,
        PC,
        'm1',
        {
          total: 25,
          natural: 20,
          crit: true,
          dice: [{ faces: 20, results: [20] }],
          rollType: 'skill',
        },
        visible('public')
      ),
      roll(
        'r2',
        T0 + 1000,
        PC,
        'm2',
        {
          total: 2,
          natural: 1,
          fumble: true,
          dice: [{ faces: 20, results: [1] }],
          rollType: 'save',
        },
        visible('public')
      ),
    ]);
    expect(stats.pcs[0]).toMatchObject({ publicRolls: 2, publicCrits: 0, publicFumbles: 0 });
    // The session counts are natural 20s and 1s on any public d20 roll.
    expect(stats.sessions[0]).toMatchObject({ publicRolls: 2, publicCrits: 1, publicFumbles: 1 });
    expect(stats.pcs[0]?.publicD20[19]).toBe(1);
    expect(stats.pcs[0]?.publicD20[0]).toBe(1);
  });
});

describe('buildStats', () => {
  it('counts damage and healing only from HP deltas, never from the roll total', () => {
    const records: PlayRecord[] = [
      roll('roll:m1:0', T0, PC, 'm1', { rollType: 'damage', total: 999 }),
      hp('hp:1', T0 + 100, NPC, 20, 12, { source: { messageId: 'm1', attributed: true } }),
    ];
    const stats = build(records);
    expect(stats.sessions[0]?.partyDamageDealt).toBe(8); // the HP delta, not the roll total (999)
    expect(stats.sessions[0]?.rolls).toBe(1);
    expect(stats.campaign.rolls).toBe(1);
  });

  it('detects a PC down and an NPC kill from the before/after HP crossing zero', () => {
    const records: PlayRecord[] = [
      hp('hp:pc-down', T0, PC, 5, 0),
      hp('hp:npc-kill', T0 + 100, NPC, 3, -1),
      hp('hp:not-a-down', T0 + 200, PC, 10, 6),
    ];
    const stats = build(records);
    expect(stats.sessions[0]?.pcDowns).toBe(1);
    expect(stats.sessions[0]?.npcKills).toBe(1);
    const pc = stats.pcs.find(p => p.uuid === PC.uuid);
    expect(pc?.downs).toBe(1);
  });

  it('keeps only characters a player owns, and old records that do not say (I-120)', () => {
    const owned: PlayActorRef = {
      uuid: 'Actor.pc2',
      isPC: true,
      name: 'Ivarro',
      playerOwned: true,
    };
    const spare: PlayActorRef = {
      uuid: 'Actor.kit',
      isPC: true,
      name: 'Kit Hero',
      playerOwned: false,
    };
    const later: PlayActorRef = {
      uuid: 'Actor.pc3',
      isPC: true,
      name: 'Pregen',
      playerOwned: false,
    };
    const stats = build([
      roll('r:old', T0, PC, 'm1'),
      roll('r:owned', T0 + 1, owned, 'm2'),
      roll('r:spare', T0 + 2, spare, 'm3'),
      roll('r:spare2', T0 + 3, spare, 'm4'),
      roll('r:unowned', T0 + 4, later, 'm5'),
      roll('r:handed-out', T0 + 5, { ...later, playerOwned: true }, 'm6'),
    ]);
    expect(stats.pcs.map(p => p.uuid).sort()).toEqual(['Actor.pc1', 'Actor.pc2', 'Actor.pc3']);
    expect(stats.pcs.find(p => p.uuid === 'Actor.pc3')?.rolls).toBe(2);
  });

  it('leaves spare characters out of the party totals too, but keeps the table counts', () => {
    const spare: PlayActorRef = {
      uuid: 'Actor.kit',
      isPC: true,
      name: 'Kit Hero',
      playerOwned: false,
    };
    const stats = build([
      hp('hp:pc', T0, PC, 10, 6),
      hp('hp:spare', T0 + 1, spare, 10, 0),
      hp('hp:spare-heal', T0 + 2, spare, 0, 5),
      roll('r:spare', T0 + 3, spare, 'm1'),
    ]);
    const session = stats.sessions[0];
    expect(session?.partyDamageTaken).toBe(4);
    expect(session?.partyHealing).toBe(0);
    expect(session?.pcDowns).toBe(0);
    expect(session?.pcDownsByName).toEqual({});
    expect(session?.npcKills).toBe(0);
    expect(session?.highestRoll).toBeNull();
    expect(session?.rolls).toBe(1);
    expect(stats.campaign.pcDowns).toBe(0);
    expect(stats.pcs.map(p => p.uuid)).toEqual([PC.uuid]);
  });

  it('names every PC down of the session, in a fight or not (a trap, a fall)', () => {
    const stats = build([
      hp('hp:trap', T0, PC, 4, 0),
      hp('hp:heal', T0 + 100, PC, 0, 6),
      hp('hp:again', T0 + 200, PC, 6, 0),
      hp('hp:npc', T0 + 300, NPC, 3, 0),
    ]);
    expect(stats.sessions[0]?.combats).toEqual([]);
    expect(stats.sessions[0]?.pcDownsByName).toEqual({ Ilvara: 2 });
  });

  it('attributes an HP loss to the roll sharing its messageId, preferring the matching rollType', () => {
    const records: PlayRecord[] = [
      roll('roll:m1:0', T0, PC, 'm1', { rollType: 'attack' }),
      roll('roll:m1:1', T0 + 10, PC, 'm1', { rollType: 'damage' }),
      hp('hp:1', T0 + 100, NPC, 10, 4, { source: { messageId: 'm1', attributed: true } }),
    ];
    const stats = build(records);
    expect(stats.sessions[0]?.partyDamageDealt).toBe(6);
    const pc = stats.pcs.find(p => p.uuid === PC.uuid);
    expect(pc?.damageDealt).toBe(6);
  });

  it('does not attribute an HP change when the record is not marked attributed', () => {
    const records: PlayRecord[] = [
      roll('roll:m1:0', T0, PC, 'm1', { rollType: 'damage' }),
      hp('hp:1', T0 + 100, NPC, 10, 4, { source: { messageId: 'm1' } }), // attributed omitted
    ];
    const stats = build(records);
    expect(stats.sessions[0]?.partyDamageDealt).toBe(0);
    expect(stats.sessions[0]?.partyDamageTaken).toBe(0); // the NPC is not a PC either
  });

  it('builds one CombatStats per combat id with rounds, participants, downs and kills', () => {
    const records: PlayRecord[] = [
      {
        v: 2,
        key: 'combat-start:c1',
        t: T0,
        seq: 1,
        kind: 'combat-start',
        userId: null,
        sceneId: 's1',
        combat: { id: 'c1', round: 1, turn: 0 },
      },
      {
        v: 2,
        key: 'combat-turn:c1:1:0',
        t: T0 + 10,
        seq: 2,
        kind: 'combat-turn',
        userId: null,
        sceneId: 's1',
        actor: PC,
        combat: { id: 'c1', round: 1, turn: 0 },
      },
      {
        v: 2,
        key: 'combat-turn:c1:3:0',
        t: T0 + 20,
        seq: 3,
        kind: 'combat-turn',
        userId: null,
        sceneId: 's1',
        actor: NPC,
        combat: { id: 'c1', round: 3, turn: 0 },
      },
      hp('hp:1', T0 + 30, NPC, 5, 0, { combat: { id: 'c1', round: 3, turn: 0 } }),
      {
        v: 2,
        key: 'combat-end:c1',
        t: T0 + 40,
        seq: 4,
        kind: 'combat-end',
        userId: null,
        sceneId: 's1',
        combat: { id: 'c1', round: 3, turn: 1 },
      },
    ];
    const stats = build(records);
    expect(stats.sessions[0]?.combats).toHaveLength(1);
    const combat = stats.sessions[0]?.combats[0];
    expect(combat?.rounds).toBe(3);
    expect(combat?.participants).toEqual(['Ilvara', 'Ravelin']);
    expect(combat?.kills).toEqual(['Ravelin']);
    expect(stats.sessions[0]?.combatRounds).toBe(3);
  });

  it('lists every combatant: both rosters, turns taken, and anyone hurt in the combat', () => {
    const lifecycle = (
      kind: 'combat-start' | 'combat-end',
      t: number,
      roster: unknown
    ): PlayRecord => ({
      v: 2,
      key: `${kind}:c2`,
      t,
      seq: 1,
      kind,
      userId: null,
      sceneId: 's1',
      combat: { id: 'c2', round: 1, turn: 0 },
      data: { roster },
    });
    const bystander: PlayActorRef = { uuid: 'Actor.b', isPC: false, name: 'Bystander' };
    const records: PlayRecord[] = [
      lifecycle('combat-start', T0, ['Ilvara', 'Wolf 1', 'Wolf 2']),
      // Only Wolf 1 ever took a turn; a reinforcement joined; the bystander got hit.
      { ...hp('hp:b', T0 + 10, bystander, 5, 2), combat: { id: 'c2', round: 1, turn: 0 } },
      lifecycle('combat-end', T0 + 20, ['Ilvara', 'Wolf 1', 'Wolf 2', 'Wolf 3', 7]),
    ];
    const combat = build(records).sessions[0]?.combats[0];
    expect(combat?.participants).toEqual(['Bystander', 'Ilvara', 'Wolf 1', 'Wolf 2', 'Wolf 3']);
  });

  it('tallies spell slots, resources (new and legacy), hit dice, loot, currency and xp for a PC', () => {
    const records: PlayRecord[] = [
      {
        v: 2,
        key: 'slot:1',
        t: T0,
        seq: 1,
        kind: 'slot',
        userId: null,
        sceneId: null,
        actor: PC,
        path: 'system.spells.spell1.value',
        before: 4,
        after: 3,
        delta: -1,
      },
      {
        v: 2,
        key: 'resource:1',
        t: T0 + 1,
        seq: 2,
        kind: 'resource',
        userId: null,
        sceneId: null,
        actor: PC,
        path: 'system.resources.primary.value',
        before: 2,
        after: 1,
        delta: -1,
      },
      // dnd5e 4+: uses.spent increases when an item charge is spent.
      {
        v: 2,
        key: 'item-uses:1',
        t: T0 + 2,
        seq: 3,
        kind: 'item-uses',
        userId: null,
        sceneId: null,
        actor: PC,
        item: { uuid: 'Item.wand', name: 'Wand of Magic Missiles', type: 'weapon' },
        path: 'system.uses.spent',
        before: 0,
        after: 1,
        delta: 1,
      },
      // legacy: uses.value decreases when spent.
      {
        v: 2,
        key: 'item-uses:2',
        t: T0 + 3,
        seq: 4,
        kind: 'item-uses',
        userId: null,
        sceneId: null,
        actor: PC,
        item: { uuid: 'Item.torch', name: 'Torch', type: 'consumable' },
        path: 'system.uses.value',
        before: 5,
        after: 4,
        delta: -1,
      },
      {
        v: 2,
        key: 'hit-dice:1',
        t: T0 + 4,
        seq: 5,
        kind: 'hit-dice',
        userId: null,
        sceneId: null,
        actor: PC,
        item: { uuid: 'Item.fighter', name: 'Fighter', type: 'class' },
        path: 'system.hd.spent',
        before: 1,
        after: 2,
        delta: 1,
      },
      {
        v: 2,
        key: 'item-create:1',
        t: T0 + 5,
        seq: 6,
        kind: 'item-create',
        userId: null,
        sceneId: null,
        actor: PC,
        item: { uuid: 'Item.gem', name: 'Ruby', type: 'loot' },
        after: 2,
      },
      {
        v: 2,
        key: 'currency:1',
        t: T0 + 6,
        seq: 7,
        kind: 'currency',
        userId: null,
        sceneId: null,
        actor: PC,
        path: 'system.currency.gp',
        before: 10,
        after: 22,
        delta: 12,
      },
      {
        v: 2,
        key: 'xp:1',
        t: T0 + 7,
        seq: 8,
        kind: 'xp',
        userId: null,
        sceneId: null,
        actor: PC,
        before: 0,
        after: 300,
        delta: 300,
      },
    ];
    const stats = build(records);
    const pc = stats.pcs.find(p => p.uuid === PC.uuid);
    expect(pc?.slotsSpent).toEqual({ spell1: 1 });
    expect(pc?.resourcesSpent).toEqual({
      primary: 1,
      'Wand of Magic Missiles': 1,
      Torch: 1,
      Fighter: 1,
    });
    expect(pc?.lootGained).toEqual({ Ruby: 2 });
    expect(pc?.currencyDelta).toEqual({ gp: 12 });
    expect(pc?.xpGained).toBe(300);
    expect(stats.sessions[0]?.spellSlotsSpent).toBe(1);
    expect(stats.sessions[0]?.resourcesSpent).toBe(4);
  });

  it('names users from userName on any record, falling back to the id', () => {
    const stats = build([
      roll('roll:n1', T0, PC, 'mn1', {}, { userId: 'u1', userName: 'Anna' }),
      roll('roll:n2', T0 + 1000, PC, 'mn2', {}, { userId: 'u2' }),
    ]);
    expect(stats.sessions[0]?.users).toEqual(['Anna', 'u2']);
    expect(Object.keys(stats.dice.byUser).sort()).toEqual(['Anna', 'u2']);
  });

  it("leaves the TV's Table user out of the session's users", () => {
    const presence = (key: string, kind: 'user-join' | 'user-leave', t: number): PlayRecord => ({
      v: 2,
      key,
      t,
      seq: t - T0 + 10,
      kind,
      userId: 'tv',
      userName: 'Table',
      sceneId: null,
      data: { name: 'Table', isGM: false, tableViewer: true },
    });
    const stats = build(
      [
        roll('roll:n1', T0, PC, 'mn1', {}, { userId: 'u1', userName: 'Anna' }),
        presence('user-join:tv:1', 'user-join', T0 + 1000),
        presence('user-leave:tv:2', 'user-leave', T0 + 2000),
      ],
      // Marked: one roll is not a session on its own.
      [{ id: 'start', timestampMs: T0 - 1000, eventType: 'session-start' }]
    );
    expect(stats.sessions[0]?.users).toEqual(['Anna']);
  });

  it('splits session time by the scene each record was made in', () => {
    const scene = (key: string, t: number, sceneId: string, name: string): PlayRecord => ({
      v: 2,
      key,
      t,
      seq: 1,
      kind: 'scene',
      userId: null,
      sceneId,
      data: { sceneName: name },
    });
    const stats = build([
      scene('scene:a', T0, 'sA', 'Village'),
      roll('roll:s1', T0 + 10 * 60000, PC, 'ms1', {}, { sceneId: 'sA' }),
      roll('roll:s2', T0 + 20 * 60000, PC, 'ms2', {}, { sceneId: 'sB' }),
      roll('roll:s3', T0 + 50 * 60000, PC, 'ms3', {}, { sceneId: 'sB' }),
    ]);
    // Village: 0 to 20 min; sB (no scene record, so its id): 20 to 50 min.
    expect(stats.sessions[0]?.sceneMinutes).toEqual({ Village: 20, sB: 30 });
  });

  it('numbers sessions exactly like groupWithPlayRecords (contract 5)', () => {
    const logEvents: SessionEvent[] = [
      { id: 'e1', timestampMs: T0, eventType: 'session-start', actorName: null },
      { id: 'e2', timestampMs: T0 + 1000, eventType: 'note', actorName: null },
    ];
    const far = T0 + 4 * 60 * 60 * 1000; // past the 3h gap: a second session
    const records: PlayRecord[] = [
      roll('roll:a', T0 + 500, PC, 'ma'),
      roll('roll:b', far, PC, 'mb'),
    ];
    const stats = build(records, logEvents);
    const groups = groupWithPlayRecords(logEvents, records);
    expect(stats.sessions).toHaveLength(groups.length);
    stats.sessions.forEach((s, i) => {
      expect(s.number).toBe(i + 1);
      expect(s.playRecords).toBe(groups[i]?.playRecords.length);
    });
  });

  it('builds 60,000 records in under a second', () => {
    const records: PlayRecord[] = [];
    for (let i = 0; i < 60_000; i++) {
      const t = T0 + i * 1000;
      records.push(
        i % 2 === 0
          ? roll(`roll:${i}`, t, PC, `m${i}`, { rollType: 'damage' })
          : hp(`hp:${i}`, t, NPC, 10, 4, { source: { messageId: `m${i - 1}`, attributed: true } })
      );
    }
    const start = Date.now();
    const stats = buildStats({ worldId: 'perf-world', logEvents: [], playRecords: records });
    const elapsedMs = Date.now() - start;
    expect(stats.campaign.rolls).toBe(30_000);
    expect(elapsedMs).toBeLessThan(1000);
  });
});
