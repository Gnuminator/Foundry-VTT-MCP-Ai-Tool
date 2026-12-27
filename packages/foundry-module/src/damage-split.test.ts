import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  adjustmentText,
  appliedAdjustment,
  cardLines,
  damageMessages,
  damageParts,
  splitLine,
} from './damage-split.js';

const g = globalThis as Record<string, any>;
let saved: Record<string, unknown>;

/** A dnd5e-like actor: halves resisted types, doubles vulnerable ones. */
interface FakeActor {
  uuid: string;
  name: string;
  testUserPermission: (user: { id: string }) => boolean;
  calculateDamage: (damages: any[], options: { multiplier?: number }) => any[] & { amount: number };
}

function actor(
  uuid: string,
  traits: { dr?: string[]; dv?: string[] },
  owners: string[] = []
): FakeActor {
  return {
    uuid,
    name: uuid,
    testUserPermission: (user: { id: string }): boolean => owners.includes(user.id),
    calculateDamage(damages: any[], options: { multiplier?: number }): any[] & { amount: number } {
      const out = damages.map(d => {
        let value = d.value * (options.multiplier ?? 1);
        const active: Record<string, any> = { type: {} };
        if (traits.dr?.includes(d.type)) {
          value = Math.trunc(value / 2);
          active.type.resistance = true;
        }
        if (traits.dv?.includes(d.type)) {
          value *= 2;
          active.type.vulnerability = true;
        }
        return { ...d, value, active };
      }) as any[] & { amount: number };
      out.amount = out.reduce((sum, d) => sum + d.value, 0);
      return out;
    },
  };
}

const roll = (total: number, type: string): Record<string, unknown> => ({
  total,
  options: { type, properties: [] },
});

function card(
  rolls: unknown[],
  targets: unknown[] = [],
  extra: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    id: 'msg1',
    type: 'damage',
    isContentVisible: true,
    rolls,
    system: { targets },
    ...extra,
  };
}

const target = (name: string, a: unknown): Record<string, unknown> => ({
  name,
  actor: (a as { uuid: string }).uuid,
});

beforeEach(() => {
  saved = {
    CONFIG: g.CONFIG,
    game: g.game,
    fromUuidSync: g.fromUuidSync,
  };
  g.CONFIG = {
    DND5E: {
      damageTypes: {
        piercing: { label: 'Piercing' },
        acid: { label: 'Acid' },
        fire: { label: 'Fire' },
      },
    },
  };
});

afterEach(() => {
  Object.assign(g, saved);
});

function setUser(user: { id: string; isGM: boolean }, actors: Array<{ uuid: string }>): void {
  g.game = { user };
  g.fromUuidSync = (uuid: string): unknown => actors.find(a => a.uuid === uuid) ?? null;
}

describe('damage split', () => {
  it('shows each type and the total, one line only with two types or more', () => {
    const parts = damageParts([roll(9, 'piercing'), roll(3, 'acid')]);
    expect(splitLine(parts)).toBe('9 piercing + 3 acid = 12');
    expect(splitLine(damageParts([roll(9, 'piercing'), roll(2, 'piercing')]))).toBe('');
    expect(damageParts([roll(4, 'healing'), { total: 3, options: {} }])).toEqual([]);
  });

  it('tells the GM what resistance took off a target', () => {
    const barnon = actor('barnon', { dr: ['piercing'] });
    setUser({ id: 'gm', isGM: true }, [barnon]);
    const message = card([roll(7, 'piercing'), roll(8, 'acid')], [target('Barnon', barnon)]);
    expect(cardLines(message)).toEqual([
      '7 piercing + 8 acid = 15',
      'Barnon: piercing resisted (−4)',
    ]);
  });

  it('keeps a monster’s resistance from a player who does not own it', () => {
    const mimic = actor('mimic', { dr: ['fire'] });
    const hero = actor('hero', { dr: ['acid'] }, ['player']);
    setUser({ id: 'player', isGM: false }, [mimic, hero]);
    const message = card(
      [roll(6, 'fire'), roll(4, 'acid')],
      [target('Mimic', mimic), target('Hero', hero)]
    );
    expect(cardLines(message)).toEqual(['6 fire + 4 acid = 10', 'Hero: acid resisted (−2)']);
  });

  it('shows nothing when the card content is hidden or it is no damage roll', () => {
    setUser({ id: 'player', isGM: false }, []);
    const rolls = [roll(6, 'fire'), roll(4, 'acid')];
    expect(cardLines(card(rolls, [], { isContentVisible: false }))).toEqual([]);
    expect(cardLines(card(rolls, [], { type: 'base' }))).toEqual([]);
  });

  it('marks vulnerability as added', () => {
    expect(adjustmentText([{ type: 'fire', kind: 'vulnerable', off: -7 }])).toBe(
      'fire vulnerable (+7)'
    );
  });

  it('explains an HP loss from the card whose outcome for the actor equals it', () => {
    const hero = actor('hero', { dr: ['piercing'] });
    setUser({ id: 'gm', isGM: true }, [hero]);
    const other = card([roll(30, 'piercing')]);
    const bite = card([roll(7, 'piercing'), roll(8, 'acid')], [target('Hero', hero)]);
    expect(appliedAdjustment(hero, [other, bite], 11, false)).toEqual([
      { type: 'piercing', kind: 'resisted', off: 4 },
    ]);
    expect(appliedAdjustment(hero, [bite], 15, false)).toEqual([]);
    expect(appliedAdjustment(hero, [bite], 3, true)).toHaveLength(1);
  });

  it('does not borrow a big hit on someone else for an HP set to 0', () => {
    const hero = actor('hero', { dr: ['piercing'] });
    setUser({ id: 'gm', isGM: true }, [hero]);
    const other = card([roll(30, 'piercing')]);
    expect(appliedAdjustment(hero, [other], 3, true)).toEqual([]);
    expect(appliedAdjustment(hero, [other], 3, true, true)).toHaveLength(1);
  });

  it('says the number is of the full damage on a card with a save', () => {
    const hero = actor('hero', { dr: ['fire'] });
    setUser({ id: 'gm', isGM: true }, [hero]);
    const message = card([roll(28, 'fire')], [], {
      system: { targets: [target('Hero', hero)], onSave: 'half' },
    });
    expect(cardLines(message)).toEqual(['Hero: fire resisted (−14), of the full damage']);
  });

  it('takes the named card, else the recent damage cards newest first', () => {
    const byId: Record<string, unknown> = { a: { id: 'a' }, b: { id: 'b' }, c: { id: 'c' } };
    g.game = { messages: { get: (id: string): unknown => byId[id] } };
    const chat = [
      { id: 'a', timestampMs: 1_000, damage: {} },
      { id: 'b', timestampMs: 40_000, damage: {} },
      { id: 'c', timestampMs: 41_000 },
    ];
    expect(damageMessages(chat, null, 42_000)).toEqual([byId.b]);
    expect(damageMessages(chat, 'a', 42_000)).toEqual([byId.a]);
  });
});
