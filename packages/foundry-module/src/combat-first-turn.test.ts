import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FIRST_TURN_FLAG,
  closeFirstTurn,
  holdFirstTurn,
  installFirstTurnHooks,
} from './combat-first-turn.js';

const OPEN = { 'foundry-mcp-bridge': { [FIRST_TURN_FLAG]: true } };

/**
 * The turn rules of Foundry 14 that matter here: the order is initiative (unrolled last), ties by
 * id; an initiative update keeps the turn on the same combatant unless the operation carries
 * `combatTurn` (Combatant._preUpdateOperation).
 */
class Fight {
  round = 1;
  turn = 0;
  flags: Record<string, Record<string, unknown>>;
  combatants: { id: string; initiative: number | null }[];
  constructor(ids: string[], flags: Record<string, Record<string, unknown>> = OPEN) {
    this.combatants = ids.map(id => ({ id, initiative: null }));
    this.flags = structuredClone(flags);
  }
  order(): string[] {
    return [...this.combatants]
      .sort(
        (a, b) =>
          (b.initiative ?? -Infinity) - (a.initiative ?? -Infinity) || (a.id > b.id ? 1 : -1)
      )
      .map(c => c.id);
  }
  current(): string | undefined {
    return this.order()[this.turn];
  }
  initiative(id: string, value: number | null): void {
    const before = this.current();
    const options: { combatTurn?: number; turnEvents?: boolean } = {};
    holdFirstTurn({ parent: this }, { initiative: value }, options);
    this.combatants.find(c => c.id === id)!.initiative = value;
    this.turn = options.combatTurn ?? this.order().indexOf(before!);
  }
}

describe('the first turn of a planned fight', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('goes to the highest initiative, whoever rolled last, so everyone acts in round 1', () => {
    const fight = new Fight(['a-rat', 'b-goblin', 'c-hero', 'd-wolf']);
    fight.initiative('a-rat', 3);
    fight.initiative('c-hero', 18);
    fight.initiative('d-wolf', 12);
    fight.initiative('b-goblin', 7);
    expect(fight.order()).toEqual(['c-hero', 'd-wolf', 'b-goblin', 'a-rat']);
    expect(fight.turn).toBe(0);
    expect(fight.current()).toBe('c-hero');
  });

  it('left Foundry on the first by id before this fix (no flag)', () => {
    const fight = new Fight(['a-rat', 'c-hero'], {});
    fight.initiative('c-hero', 18);
    expect(fight.current()).toBe('a-rat');
    expect(fight.turn).toBe(1);
  });

  it('keeps Foundry behaviour once the start is closed, and in later rounds', () => {
    const closed = new Fight(['a-rat', 'b-hero'], {
      'foundry-mcp-bridge': { [FIRST_TURN_FLAG]: false },
    });
    closed.initiative('b-hero', 18);
    expect(closed.current()).toBe('a-rat');

    const later = new Fight(['a-rat', 'b-hero']);
    later.round = 2;
    later.initiative('b-hero', 18);
    expect(later.current()).toBe('a-rat');
  });

  it('does not move the turn back when an advance went unrecorded (no GM open)', () => {
    const fight = new Fight(['a-rat', 'b-hero', 'c-wolf']);
    fight.initiative('a-rat', 3);
    fight.initiative('b-hero', 18);
    fight.initiative('c-wolf', 10);
    fight.turn = 1; // a player ended their turn and no GM closed the start
    fight.initiative('a-rat', 20);
    expect(fight.current()).toBe('c-wolf');
  });

  it('still takes the top after a reset moved the index, before any initiative', () => {
    const fight = new Fight(['a-rat', 'b-hero']);
    fight.turn = 1;
    fight.initiative('b-hero', 18);
    expect(fight.current()).toBe('b-hero');
  });

  it('leaves other combatant changes alone', () => {
    const options: Record<string, unknown> = {};
    holdFirstTurn({ parent: new Fight(['a']) }, { hidden: true }, options);
    expect(options).toEqual({});
  });
});

describe('closing the start', () => {
  afterEach(() => vi.unstubAllGlobals());

  const combat = (): { flags: typeof OPEN; update: ReturnType<typeof vi.fn> } => ({
    flags: structuredClone(OPEN),
    update: vi.fn(async () => ({})),
  });
  const as = (isActiveGM: boolean): void => {
    vi.stubGlobal('game', { user: { isActiveGM } });
  };

  it('closes on the first turn or round change, by the active GM', async () => {
    as(true);
    for (const changed of [{ turn: 1 }, { round: 2, turn: 0 }]) {
      const doc = combat();
      await closeFirstTurn(doc, changed);
      expect(doc.update).toHaveBeenCalledWith({
        'flags.foundry-mcp-bridge.firstTurnOpen': false,
      });
    }
  });

  it('stays open for other changes and for a reset of all initiative', async () => {
    as(true);
    const doc = combat();
    await closeFirstTurn(doc, { active: true });
    await closeFirstTurn(doc, { combatants: [], turn: 2 });
    expect(doc.update).not.toHaveBeenCalled();
  });

  it('writes nothing from another client', async () => {
    as(false);
    const doc = combat();
    await closeFirstTurn(doc, { turn: 1 });
    expect(doc.update).not.toHaveBeenCalled();
  });

  it('registers both hooks', () => {
    const on = vi.fn();
    vi.stubGlobal('Hooks', { on });
    installFirstTurnHooks();
    expect(on.mock.calls.map(call => call[0])).toEqual(['preUpdateCombatant', 'updateCombat']);
  });
});
