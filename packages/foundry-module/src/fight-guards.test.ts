import { afterEach, describe, expect, it, vi } from 'vitest';

import { MODULE_ID } from './constants.js';
import {
  asksAboutHidden,
  createHiddenAsker,
  findEmptyEncounter,
  guardAddTokens,
  guardEmptyStart,
  guardTrackerCreate,
  hiddenQuestion,
  NOBODY_MESSAGE,
} from './fight-guards.js';

const warn = vi.fn();
const info = vi.fn();

function stubFoundry(combats: unknown[] = [], viewed: unknown = null): void {
  vi.stubGlobal('ui', { notifications: { warn, info } });
  vi.stubGlobal('game', {
    user: { id: 'gm', isGM: true },
    combats: { combats, viewed },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  warn.mockClear();
  info.mockClear();
});

const empty = (
  id: string,
  extra: Record<string, unknown> = {}
): { id: string; round: number; combatants: { size: number }; activate: () => Promise<void> } => ({
  id,
  round: 0,
  combatants: { size: 0 },
  activate: vi.fn().mockResolvedValue(undefined),
  ...extra,
});

describe('findEmptyEncounter', () => {
  it('takes the empty one that has not started, the active one first', () => {
    const full = { id: 'a', round: 0, combatants: { size: 2 } };
    const begun = { id: 'b', round: 1, combatants: { size: 0 } };
    expect(findEmptyEncounter([full, begun])).toBeNull();
    const first = empty('c');
    const active = empty('d', { active: true });
    expect(findEmptyEncounter([full, first, active])?.id).toBe('d');
    expect(findEmptyEncounter([full, first])?.id).toBe('c');
  });
});

describe('guardEmptyStart', () => {
  class FakeCombat {
    combatants = { size: 0 };
    startCombat = vi.fn();
  }
  class Real {
    combatants = { size: 0 };
    started = 0;
    startCombat(): Promise<this> {
      this.started += 1;
      return Promise.resolve(this);
    }
  }

  it('says so and starts nothing with nobody in the encounter', async () => {
    stubFoundry();
    expect(guardEmptyStart(Real)).toBe(true);
    const c = new Real();
    await c.startCombat();
    expect(c.started).toBe(0);
    expect(warn).toHaveBeenCalledWith(NOBODY_MESSAGE);
    c.combatants.size = 1;
    await c.startCombat();
    expect(c.started).toBe(1);
    expect(guardEmptyStart(Real)).toBe(true);
    await c.startCombat();
    expect(c.started).toBe(2);
  });

  it('says false for a class without startCombat', () => {
    expect(guardEmptyStart(FakeCombat)).toBe(false);
    expect(guardEmptyStart(undefined)).toBe(false);
  });
});

describe('guardTrackerCreate', () => {
  interface TrackerFake {
    created: number;
    render: ReturnType<typeof vi.fn>;
    _onCombatCreate(): Promise<void> | void;
  }
  const make = (): TrackerFake => {
    class Tracker {
      created = 0;
      render = vi.fn();
      _onCombatCreate(): void {
        this.created += 1;
      }
    }
    guardTrackerCreate(Tracker);
    return new Tracker();
  };

  it('shows the empty encounter instead of making another', async () => {
    const there = empty('e');
    stubFoundry([there]);
    const tracker = make();
    await tracker._onCombatCreate();
    expect(tracker.created).toBe(0);
    expect(there.activate).toHaveBeenCalled();
    expect(tracker.render).toHaveBeenCalledWith({ combat: there });
  });

  it('makes one when none is empty', () => {
    stubFoundry([{ id: 'full', round: 0, combatants: { size: 3 } }]);
    const tracker = make();
    void tracker._onCombatCreate();
    expect(tracker.created).toBe(1);
  });
});

describe('guardAddTokens', () => {
  const make = (): {
    Token: { createCombatants(...args: unknown[]): void };
    calls: unknown[][];
  } => {
    const calls: unknown[][] = [];
    const Token = {
      createCombatants(...args: unknown[]): void {
        calls.push(args);
      },
    };
    guardAddTokens(Token);
    return { Token, calls };
  };

  it('adds to the empty encounter when none is in view', () => {
    const there = empty('e');
    stubFoundry([there]);
    const { Token, calls } = make();
    Token.createCombatants(['t']);
    expect(calls[0]).toEqual([['t'], { combat: there }]);
  });

  it('leaves a viewed or named encounter alone', () => {
    const there = empty('e');
    stubFoundry([there], { id: 'viewed' });
    const { Token, calls } = make();
    Token.createCombatants(['t']);
    Token.createCombatants(['t'], { combat: 'named' });
    expect(calls[0]).toEqual([['t']]);
    expect(calls[1]).toEqual([['t'], { combat: 'named' }]);
  });
});

describe('asksAboutHidden', () => {
  const hidden = { hidden: true, actor: { type: 'npc' } };

  it('asks about a hidden creature', () => {
    expect(asksAboutHidden(hidden, {})).toBe(true);
  });

  it('does not ask about visible ones, hidden heroes, summons, or what was already decided', () => {
    expect(asksAboutHidden({ hidden: false }, {})).toBe(false);
    expect(
      asksAboutHidden({ hidden: true, actor: { type: 'character', hasPlayerOwner: true } }, {})
    ).toBe(false);
    expect(asksAboutHidden({ ...hidden, flags: { [MODULE_ID]: { summonOf: 'x' } } }, {})).toBe(
      false
    );
    expect(asksAboutHidden(hidden, { [MODULE_ID]: { hiddenAsked: true } })).toBe(false);
    expect(asksAboutHidden(hidden, { [MODULE_ID]: { changeMode: 'undo' } })).toBe(false);
    // An undo planned from the change history applies in mode `apply` and marks `restore`.
    expect(asksAboutHidden(hidden, { [MODULE_ID]: { changeMode: 'apply', restore: true } })).toBe(
      false
    );
  });
});

describe('createHiddenAsker', () => {
  it('asks once for one click, and only in the browser that added', () => {
    vi.useFakeTimers();
    stubFoundry();
    const ask = vi.fn().mockResolvedValue(undefined);
    const hook = createHiddenAsker(ask);
    const parent = { id: 'c' };
    const a = { id: '1', name: 'Mimic', hidden: true, parent };
    const b = { id: '2', name: 'Rat', hidden: true, parent };
    hook(a, {}, 'someone-else');
    hook(a, {}, 'gm');
    hook(b, {}, 'gm');
    vi.runAllTimers();
    expect(ask).toHaveBeenCalledTimes(1);
    expect(ask).toHaveBeenCalledWith(parent, [a, b]);
  });
});

describe('hiddenQuestion', () => {
  it('words one creature and several, escaped', () => {
    expect(hiddenQuestion(['<Mimic>'])).toEqual({
      content: '<p><strong>&lt;Mimic&gt;</strong> is hidden. Keep it in the fight?</p>',
      takeOut: 'Take it out',
      keep: 'Keep it, hidden',
    });
    expect(hiddenQuestion(['A', 'B']).content).toContain(
      '<strong>B</strong> are hidden. Keep them'
    );
  });
});
