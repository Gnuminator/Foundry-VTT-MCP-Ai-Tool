import { describe, expect, it } from 'vitest';

import { feetBetween, fightRows, squareCentres, type FightToken } from './fight-here.js';

const grid = { size: 100, distance: 5 };

function token(id: string, col: number, row: number, extra: Partial<FightToken> = {}): FightToken {
  return {
    id,
    name: id,
    x: col * 100,
    y: row * 100,
    width: 1,
    height: 1,
    elevation: 0,
    level: null,
    hidden: false,
    invisible: false,
    isParty: false,
    down: false,
    ...extra,
  };
}

const hero = token('hero', 0, 0, { isParty: true });
/** A wall at column 5: nothing on its far side is seen from the near side. */
const sees = (viewer: FightToken, to: { x: number }): boolean => viewer.x < 500 === to.x < 500;

function ticked(rows: ReturnType<typeof fightRows>): string[] {
  return rows.filter(r => r.ticked).map(r => r.id);
}

describe('fightRows', () => {
  it('ticks the party and what it can see, and says why for the rest', () => {
    const rows = fightRows({
      tokens: [
        hero,
        token('visible', 2, 0),
        token('hidden', 1, 1, { hidden: true }),
        token('invisible', 1, 2, { invisible: true }),
        token('behind', 6, 0),
        token('far', 2, 30),
        token('upstairs', 1, 0, { level: 'up' }),
      ],
      selected: [],
      grid,
      sees,
    });
    expect(ticked(rows)).toEqual(['hero', 'visible']);
    expect(Object.fromEntries(rows.map(r => [r.id, r.reason]))).toMatchObject({
      hidden: 'hidden',
      invisible: 'invisible',
      behind: 'wall',
      far: 'far',
      upstairs: 'floor',
    });
  });

  it('takes exactly the selected tokens when two or more are selected, hidden ones too', () => {
    const rows = fightRows({
      tokens: [hero, token('a', 2, 0), token('h', 1, 0, { hidden: true }), token('far', 0, 40)],
      selected: ['h', 'far'],
      grid,
      sees,
    });
    expect(ticked(rows)).toEqual(['far', 'h']);
    expect(rows.find(r => r.id === 'hero')?.reason).toBe('notSelected');
  });

  it('ignores a single selected token', () => {
    const rows = fightRows({ tokens: [hero, token('a', 2, 0)], selected: ['a'], grid, sees });
    expect(ticked(rows)).toEqual(['hero', 'a']);
  });

  it('ticks no creature without a hero on the scene, and lists a hidden hero below', () => {
    const rows = fightRows({
      tokens: [token('a', 1, 1), token('sneak', 0, 0, { isParty: true, hidden: true })],
      selected: [],
      grid,
      sees,
    });
    expect(ticked(rows)).toEqual([]);
    expect(rows.map(r => r.reason).sort()).toEqual(['hidden', 'noParty']);
  });

  it('sees a big creature when one of its squares is in view', () => {
    const big = token('big', 4, 0, { width: 3, height: 3 });
    const rows = fightRows({ tokens: [hero, big], selected: [], grid, sees });
    expect(ticked(rows)).toContain('big');
  });
});

describe('dead monsters and metric scenes', () => {
  it('does not tick a dead monster, and keeps a downed hero', () => {
    const rows = fightRows({
      tokens: [
        token('hero', 0, 0, { isParty: true, down: true }),
        token('corpse', 2, 0, { down: true }),
      ],
      selected: [],
      grid,
      sees,
    });
    expect(ticked(rows)).toEqual(['hero']);
    expect(rows.find(r => r.id === 'corpse')?.reason).toBe('down');
  });

  it('uses 18 on a scene measured in metres', () => {
    const rows = fightRows({
      tokens: [hero, token('near', 0, 10), token('far', 0, 16)],
      selected: [],
      grid: { size: 100, distance: 1.5, units: 'm' },
      sees,
    });
    expect(ticked(rows)).toEqual(['hero', 'near']);
  });
});

describe('distances', () => {
  it('measures nearest square to nearest square, diagonals as one', () => {
    const big = token('big', 3, 3, { width: 2, height: 2 });
    expect(feetBetween(hero, big, grid)).toBe(15);
    expect(feetBetween(hero, token('up', 1, 0, { elevation: 40 }), grid)).toBe(40);
    expect(squareCentres(big, 100)).toHaveLength(4);
  });
});
