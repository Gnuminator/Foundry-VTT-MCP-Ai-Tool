/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  partyEntries,
  partyGroup,
  placeParty,
  setTicked,
  spotsFor,
  undoPlacement,
} from './bring-party.js';
import type { GridLike } from './party-place.js';

const grid: GridLike & { distance: number; units: string } = {
  size: 100,
  isGridless: false,
  distance: 5,
  units: 'ft',
  getOffset: p => ({ i: Math.floor(p.y / 100), j: Math.floor(p.x / 100) }),
  getTopLeftPoint: o => ({ x: o.j * 100, y: o.i * 100 }),
};

const actor = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id,
  uuid: `Actor.${id}`,
  name,
  type: 'character',
  prototypeToken: { width: 1, height: 1, texture: { src: `${id}.png` } },
  getTokenDocument: vi.fn(async (data: Record<string, unknown>) => ({
    toObject: () => ({ _id: 'tmp', actorId: id, ...data }),
  })),
  ...extra,
});

const token = (id: string, actorDoc: Record<string, unknown>, x: number) => ({
  id,
  name: actorDoc.name,
  actorId: actorDoc.id,
  actor: actorDoc,
  x,
  y: 0,
  elevation: 0,
  level: 'ground',
  width: 1,
  height: 1,
  texture: { src: `${id}.png` },
});

function setup() {
  const jorr = actor('a', 'Jorr');
  const barnon = actor('b', 'Barnon');
  const ebbe = actor('c', 'Ebbe');
  const cannon = actor('s', 'Cannon', {
    type: 'npc',
    flags: { dnd5e: { summon: { origin: 'Item.cannon' } } },
  });
  const tokens = [token('t1', jorr, 0), token('t2', barnon, 100), token('t3', cannon, 200)];
  const group = {
    id: 'g',
    type: 'group',
    system: { members: [{ actor: jorr }, { actor: barnon }, { actor: ebbe }] },
  };
  const scene = {
    id: 'sc',
    grid,
    dimensions: { sceneRect: { x: 0, y: 0, width: 2000, height: 1000 } },
    walls: [],
    tokens: Object.assign([...tokens], {
      contents: tokens,
      get: (id: string) => scene.tokens.contents.find(t => t.id === id),
    }),
    updateEmbeddedDocuments: vi.fn(async () => []),
    createEmbeddedDocuments: vi.fn(async (_type: string, data: unknown[]) =>
      data.map((_d, i) => ({ id: `new${i}` }))
    ),
    deleteEmbeddedDocuments: vi.fn(async () => []),
  };
  vi.stubGlobal('game', {
    actors: { party: group, contents: [group] },
    scenes: { get: () => scene },
  });
  vi.stubGlobal('fromUuidSync', () => ({ actor: jorr }));
  return { scene, group, tokens };
}

afterEach(() => vi.unstubAllGlobals());

describe('bring the party here', () => {
  it('lists members with their summons, and marks who will be added', () => {
    const { scene } = setup();
    const entries = partyEntries(scene, grid, [], []);
    expect(entries.map(e => [e.name, e.key, e.ownerKey, e.ticked])).toEqual([
      ['Jorr', 't1', undefined, true],
      ['Cannon', 't3', 't1', true],
      ['Barnon', 't2', undefined, true],
      ['Ebbe', 'add:c', undefined, true],
    ]);
    expect(entries.find(e => e.name === 'Ebbe')?.tokenId).toBeUndefined();
  });

  it('ticks only the selected tokens, a selected owner taking the summon along', () => {
    const { scene } = setup();
    const ticked = (selected: string[]) =>
      partyEntries(scene, grid, selected, [])
        .filter(e => e.ticked)
        .map(e => e.name);
    expect(ticked(['t2'])).toEqual(['Barnon']);
    expect(ticked(['t1'])).toEqual(['Jorr', 'Cannon']);
    expect(ticked(['t3'])).toEqual(['Cannon']);
    // A selection with no party token in it changes nothing.
    expect(ticked(['goblin'])).toHaveLength(4);
  });

  it('takes the summon off with its owner', () => {
    const { scene } = setup();
    const entries = partyEntries(scene, grid, [], []);
    setTicked(entries, 't1', false);
    expect(entries.filter(e => e.ticked).map(e => e.name)).toEqual(['Barnon', 'Ebbe']);
  });

  it('finds no party without a group that has members', () => {
    setup();
    vi.stubGlobal('game', { actors: { contents: [{ type: 'group', system: { members: [] } }] } });
    expect(partyGroup()).toBeNull();
  });

  it('gives every ticked entry its own square, ignoring the spots they leave', () => {
    const { scene } = setup();
    const entries = partyEntries(scene, grid, [], []);
    const spots = spotsFor(scene, entries, { x: 1050, y: 550 });
    expect(spots.size).toBe(4);
    const squares = [...spots.values()].map(p => `${p.x},${p.y}`);
    expect(new Set(squares).size).toBe(4);
    expect(squares).toContain('1000,500');
  });

  it('teleports the moved tokens in one update and adds the missing one, then undoes both', async () => {
    const { scene } = setup();
    const entries = partyEntries(scene, grid, [], []);
    const placed = await placeParty(
      scene,
      entries,
      { x: 1050, y: 550 },
      {
        id: 'ground',
        elevation: 0,
      }
    );
    expect(scene.updateEmbeddedDocuments).toHaveBeenCalledTimes(1);
    const [, updates, options] = scene.updateEmbeddedDocuments.mock.calls[0] as unknown as [
      string,
      { _id: string }[],
      { movement: Record<string, { waypoints: { action: string }[] }> },
    ];
    expect(updates.map(u => u._id).sort()).toEqual(['t1', 't2', 't3']);
    expect(Object.values(options.movement).map(m => m.waypoints[0]?.action)).toEqual([
      'displace',
      'displace',
      'displace',
    ]);
    expect(placed.added).toEqual(['new0']);
    expect(placed.left).toEqual([]);

    scene.tokens.contents.push({ ...scene.tokens.contents[0], id: 'new0' });
    await undoPlacement(placed);
    const [, back] = scene.updateEmbeddedDocuments.mock.calls[1] as unknown as [
      string,
      { _id: string; x: number }[],
    ];
    expect(back.map(u => [u._id, u.x])).toEqual([
      ['t1', 0],
      ['t3', 200],
      ['t2', 100],
    ]);
    expect(scene.deleteEmbeddedDocuments).toHaveBeenCalledWith('Token', ['new0']);
  });

  it('puts the moved tokens back when adding the missing one fails', async () => {
    const { scene } = setup();
    scene.createEmbeddedDocuments.mockRejectedValueOnce(new Error('refused'));
    const entries = partyEntries(scene, grid, [], []);
    await expect(placeParty(scene, entries, { x: 1050, y: 550 }, null)).rejects.toThrow('refused');
    const [, back] = scene.updateEmbeddedDocuments.mock.calls[1] as unknown as [
      string,
      { _id: string; x: number }[],
    ];
    expect(back.map(u => [u._id, u.x])).toEqual([
      ['t1', 0],
      ['t3', 200],
      ['t2', 100],
    ]);
  });

  it('lists a summon that is also a group member once, under its owner', () => {
    const { scene, group, tokens } = setup();
    group.system.members.push({ actor: tokens[2]?.actor as never });
    const entries = partyEntries(scene, grid, [], []);
    expect(entries.filter(e => e.key === 't3').map(e => e.ownerKey)).toEqual(['t1']);
  });

  it('brings a token from another level onto the viewed one', async () => {
    const { scene } = setup();
    const entries = partyEntries(scene, grid, ['t2'], []);
    await placeParty(scene, entries, { x: 1050, y: 550 }, { id: 'upper', elevation: 20 });
    expect(scene.updateEmbeddedDocuments).toHaveBeenCalledWith(
      'Token',
      [expect.objectContaining({ _id: 't2', level: 'upper', elevation: 20 })],
      expect.anything()
    );
  });
});
