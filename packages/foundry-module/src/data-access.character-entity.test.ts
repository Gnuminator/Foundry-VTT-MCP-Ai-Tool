/**
 * Characterization tests for `FoundryDataAccess.getCharacterEntity`.
 *
 * Pins the current (upstream-derived) behavior across every search branch:
 *   1. character look-up by id
 *   2. character look-up by name (case-insensitive)
 *   3. entity found in items, by id, by name (case-insensitive)
 *   4. no system.actions lookup (dnd5e 6 has none)
 *   5. entity found in effects, by id, by name (case-insensitive)
 *   6. character-not-found error
 *   7. entity-not-found error
 *
 * Harness gaps noted inline.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createTestWorld,
  makeActor,
  makeEffect,
  makeItem,
  type TestWorld,
} from './test-support/foundry-mock/index.js';
import { FoundryDataAccess } from './data-access.js';

let world: TestWorld;
let restore: () => void;
let da: FoundryDataAccess;

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  world = createTestWorld();
  restore = world.install();
  da = new FoundryDataAccess();
});

afterEach(() => {
  restore();
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** A well-rounded character used across multiple tests. */
function makeHero(): ReturnType<typeof makeActor> {
  return makeActor({
    id: 'hero000000000000', // 16 chars, exercises the id-lookup branch
    name: 'Aldric',
    type: 'character',
    items: [
      makeItem({
        id: 'sword00000000000',
        name: 'Longsword',
        type: 'weapon',
        img: 'longsword.webp',
        system: {
          description: { value: 'A trusty blade.' },
          equipped: true,
        },
      }),
      makeItem({
        id: 'shield0000000000',
        name: 'Shield',
        type: 'equipment',
        // no img, exercises the missing-img branch (img: undefined → harness omits it)
        system: {
          description: 'Plain text description',
        },
      }),
    ],
    effects: [
      makeEffect({
        id: 'bless00000000000',
        name: 'Bless',
        icon: 'icons/bless.webp',
        disabled: false,
        duration: { rounds: 10 },
        changes: [{ key: 'system.attributes.ac.value', mode: 2, value: '1' }],
      }),
    ],
  });
}

// ---------------------------------------------------------------------------
// Character look-up
// ---------------------------------------------------------------------------

describe('getCharacterEntity: character look-up', () => {
  it('finds a character by exact id', async () => {
    world.actors.add(makeHero());
    const result = await da.getCharacterEntity({
      characterIdentifier: 'hero000000000000',
      entityIdentifier: 'Longsword',
    });
    expect(result.success).toBe(true);
    expect(result.entityType).toBe('item');
  });

  it('finds a character by exact name', async () => {
    world.actors.add(makeHero());
    const result = await da.getCharacterEntity({
      characterIdentifier: 'Aldric',
      entityIdentifier: 'Longsword',
    });
    expect(result.success).toBe(true);
  });

  it('finds a character by case-insensitive name', async () => {
    world.actors.add(makeHero());
    const result = await da.getCharacterEntity({
      characterIdentifier: 'aldric', // lowercase
      entityIdentifier: 'Longsword',
    });
    expect(result.success).toBe(true);
  });

  it('throws "Character not found" when the character is missing (the query handler adds the prefix)', async () => {
    await expect(
      da.getCharacterEntity({ characterIdentifier: 'Nobody', entityIdentifier: 'Sword' })
    ).rejects.toThrow('Character not found: Nobody');
  });

  it('resolves a unique partial name, as get-character does', async () => {
    world.actors.add(makeHero());
    const result = await da.getCharacterEntity({
      characterIdentifier: 'Ald',
      entityIdentifier: 'Longsword',
    });
    expect(result.entity.name).toBe('Longsword');
  });
});

// ---------------------------------------------------------------------------
// Item branch
// ---------------------------------------------------------------------------

describe('getCharacterEntity: item branch', () => {
  it('returns the item shape when found by id', async () => {
    world.actors.add(makeHero());
    const result = await da.getCharacterEntity({
      characterIdentifier: 'Aldric',
      entityIdentifier: 'sword00000000000',
    });
    expect(result).toEqual({
      success: true,
      entityType: 'item',
      entity: {
        id: 'sword00000000000',
        name: 'Longsword',
        type: 'weapon',
        img: 'longsword.webp',
        description: 'A trusty blade.',
        equipped: true,
        system: {
          activities: {}, // a weapon always has the (here empty) map, as dnd5e does
          description: {}, // the HTML goes out once, as entity.description
          equipped: true,
        },
      },
    });
  });

  it('returns the item shape when found by case-insensitive name', async () => {
    world.actors.add(makeHero());
    const result = await da.getCharacterEntity({
      characterIdentifier: 'Aldric',
      entityIdentifier: 'longsword', // lower-case
    });
    expect(result.success).toBe(true);
    expect(result.entityType).toBe('item');
    expect(result.entity.id).toBe('sword00000000000');
    expect(result.entity.name).toBe('Longsword');
  });

  it('uses plain-string description when system.description is a string (no .value)', async () => {
    world.actors.add(makeHero());
    const result = await da.getCharacterEntity({
      characterIdentifier: 'Aldric',
      entityIdentifier: 'Shield',
    });
    // system.description is 'Plain text description' (a string, no .value property)
    // The method does: entity.system?.description?.value || entity.system?.description || ''
    // 'Plain text description'.value is undefined → falls through to the string itself
    expect(result.entity.description).toBe('Plain text description');
  });

  it('adds the dnd5e 6 details: spell level, uses and activities from their labels', async () => {
    world.actors.add(
      makeActor({
        id: 'cleric0000000000',
        name: 'Test Cleric',
        type: 'character',
        items: [
          makeItem({
            id: 'guiding000000000',
            name: 'Guiding Bolt',
            type: 'spell',
            system: {
              level: 1,
              school: 'evo',
              uses: { spent: 1, max: 3, recovery: [{ period: 'lr', type: 'recoverAll' }] },
              activities: {
                contents: [
                  {
                    id: 'attack0000000000',
                    name: '',
                    type: 'attack',
                    activation: { type: 'action', value: 1 },
                    labels: {
                      activation: '1 Action',
                      range: '120 ft',
                      target: '1 Creature',
                      toHit: '+5',
                      damage: [{ formula: '4d6', label: '4d6 Radiant' }],
                    },
                  },
                ],
              },
            },
          }),
        ],
      })
    );
    const result = await da.getCharacterEntity({
      characterIdentifier: 'Test Cleric',
      entityIdentifier: 'guiding bolt',
    });
    expect(result.entityType).toBe('item');
    expect(result.entity).toMatchObject({
      level: 1,
      school: 'evo',
      uses: { value: 2, max: 3 },
      activities: [
        {
          id: 'attack0000000000',
          type: 'attack',
          activation: '1 Action',
          range: '120 ft',
          target: '1 Creature',
          toHit: '+5',
          damage: '4d6 Radiant',
        },
      ],
    });
  });
});

// ---------------------------------------------------------------------------
// No actions branch: dnd5e 6 has no `system.actions` (actions are item activities)
// ---------------------------------------------------------------------------

describe('getCharacterEntity: no system.actions lookup', () => {
  it('does not search a stray system.actions; the lookup goes items → effects', async () => {
    world.actors.add(
      makeActor({
        id: 'hero000000000001',
        name: 'Brynn',
        type: 'character',
        items: [],
        system: { actions: [{ id: 'action01', name: 'Multiattack', type: 'action' }] },
        effects: [],
      })
    );
    await expect(
      da.getCharacterEntity({ characterIdentifier: 'Brynn', entityIdentifier: 'Multiattack' })
    ).rejects.toThrow('Entity not found: "Multiattack"');
  });
});

// ---------------------------------------------------------------------------
// Effects branch
// ---------------------------------------------------------------------------

describe('getCharacterEntity: effects branch', () => {
  it('returns the effect shape when found by id', async () => {
    world.actors.add(makeHero());
    const result = await da.getCharacterEntity({
      characterIdentifier: 'Aldric',
      entityIdentifier: 'bless00000000000',
    });
    expect(result).toEqual({
      success: true,
      entityType: 'effect',
      entity: {
        id: 'bless00000000000',
        name: 'Bless',
        icon: 'icons/bless.webp',
        disabled: false,
        // Normalized through `systems/core.ts` `effectDuration`/`effectChanges`:
        // v13 `duration.rounds` → `{value, units}`; v13 numeric `mode` → the
        // same string vocabulary v14 uses for `system.changes[].type`.
        duration: { value: 10, units: 'rounds', remaining: null, expired: false },
        changes: [{ key: 'system.attributes.ac.value', mode: 'add', type: 'add', value: '1' }],
      },
    });
  });

  it('effect entity: v14-shaped duration/changes normalize the same way', async () => {
    const actor = makeActor({
      id: 'hero000000000003',
      name: 'Vera',
      type: 'character',
      items: [],
      effects: [
        makeEffect({
          id: 'haste0000000000',
          name: 'Haste',
          img: 'icons/haste.webp', // v14: no `icon` field at all
          disabled: false,
          duration: { value: 3, units: 'rounds', remaining: 3 },
          system: { changes: [{ key: 'system.attributes.ac.value', type: 'add', value: '1' }] },
        }),
      ],
    });
    world.actors.add(actor);

    const result = await da.getCharacterEntity({
      characterIdentifier: 'Vera',
      entityIdentifier: 'haste0000000000',
    });

    expect(result.entity).toEqual({
      id: 'haste0000000000',
      name: 'Haste',
      icon: 'icons/haste.webp',
      disabled: false,
      duration: { value: 3, units: 'rounds', remaining: 3, expired: false },
      changes: [{ key: 'system.attributes.ac.value', mode: 'add', type: 'add', value: '1' }],
    });
  });

  it('returns the effect shape when found by case-insensitive name', async () => {
    world.actors.add(makeHero());
    const result = await da.getCharacterEntity({
      characterIdentifier: 'Aldric',
      entityIdentifier: 'bless', // lower-case
    });
    expect(result.success).toBe(true);
    expect(result.entityType).toBe('effect');
    expect(result.entity.id).toBe('bless00000000000');
  });

  it('uses effect.label as name fallback when name is absent', async () => {
    // The method does: name: entity.name || entity.label
    // Harness gap: makeEffect always defaults `name` to 'Effect'; it cannot be set
    // to undefined through the builder. Bypass makeEffect and supply a raw plain
    // object directly, makeActor wraps the array in MockCollection which accepts
    // any object with .id. The id-lookup branch finds it; the name-lookup branch
    // skips it safely (undefined?.toLowerCase() === undefined).
    const rawEffect = {
      id: 'curse00000000000',
      // name intentionally absent, only label is set
      label: 'Curse of Weakness',
      icon: 'icons/curse.webp',
      disabled: true,
      duration: {},
      changes: [],
    };
    const actor = makeActor({
      id: 'hero000000000002',
      name: 'Cara',
      type: 'character',
      items: [],
      effects: [rawEffect as any],
    });
    world.actors.add(actor);

    const result = await da.getCharacterEntity({
      characterIdentifier: 'Cara',
      entityIdentifier: 'curse00000000000',
    });
    expect(result.entity.name).toBe('Curse of Weakness');
  });
});

// ---------------------------------------------------------------------------
// Entity not found
// ---------------------------------------------------------------------------

describe('getCharacterEntity: items with the same name', () => {
  function twinDaggers(): ReturnType<typeof makeActor> {
    return makeActor({
      id: 'twin000000000000',
      name: 'Vex',
      type: 'character',
      items: [
        makeItem({ id: 'dagger0000000001', name: 'Dagger', type: 'weapon', system: {} }),
        makeItem({ id: 'dagger0000000002', name: 'Dagger', type: 'weapon', system: {} }),
      ],
    });
  }

  it('lists the ids instead of picking one', async () => {
    world.actors.add(twinDaggers());
    await expect(
      da.getCharacterEntity({ characterIdentifier: 'Vex', entityIdentifier: 'dagger' })
    ).rejects.toThrow(
      'Multiple items in "Vex" match "dagger": Dagger (dagger0000000001), Dagger (dagger0000000002). Use the item id.'
    );
  });

  it('still finds one of them by id', async () => {
    world.actors.add(twinDaggers());
    const result = await da.getCharacterEntity({
      characterIdentifier: 'Vex',
      entityIdentifier: 'dagger0000000002',
    });
    expect(result.entity.id).toBe('dagger0000000002');
  });
});

describe('getCharacterEntity: entity not-found error', () => {
  it('throws "Entity not found" when no branch matches', async () => {
    world.actors.add(makeHero());
    await expect(
      da.getCharacterEntity({
        characterIdentifier: 'Aldric',
        entityIdentifier: 'Phantom Dagger',
      })
    ).rejects.toThrow('Entity not found: "Phantom Dagger" in character "Aldric"');
  });
});

describe('getCharacterEntity: effects on items', () => {
  const reckless = (id: string): ReturnType<typeof makeEffect> =>
    makeEffect({
      id,
      name: 'Reckless',
      transfer: false,
      disabled: false,
      duration: { value: 1, units: 'rounds' },
      system: {
        changes: [{ key: 'flags.dnd5e.advantage.attack.mwak', type: 'override', value: '1' }],
      },
    });

  const shape = {
    id: 'reckless00000000',
    name: 'Reckless',
    disabled: false,
    transfer: false,
    duration: { value: 1, units: 'rounds', expired: false },
    changes: [
      { key: 'flags.dnd5e.advantage.attack.mwak', mode: 'override', type: 'override', value: '1' },
    ],
  };

  function barbarian(
    effects: ReturnType<typeof makeEffect>[] = [],
    twice = false
  ): ReturnType<typeof makeActor> {
    const feature = (id: string, name: string): ReturnType<typeof makeItem> =>
      makeItem({
        id,
        name,
        type: 'feat',
        system: {},
        effects: { contents: [reckless('reckless00000000')] },
      });
    return makeActor({
      id: 'barb000000000000',
      name: 'Barnon',
      type: 'character',
      items: [
        feature('attack0000000000', 'Reckless Attack'),
        ...(twice ? [feature('strike0000000000', 'Reckless Strike')] : []),
      ],
      effects,
    });
  }

  const get = (entityIdentifier: string): ReturnType<FoundryDataAccess['getCharacterEntity']> =>
    da.getCharacterEntity({ characterIdentifier: 'Barnon', entityIdentifier });

  it('returns the item with its effects', async () => {
    world.actors.add(barbarian());
    const result = await get('Reckless Attack');
    expect(result.entity).toMatchObject({ effects: [shape] });
  });

  it('finds an effect on an item by name and by id, and says which item', async () => {
    world.actors.add(barbarian());
    for (const identifier of ['reckless', 'reckless00000000']) {
      const result = await get(identifier);
      expect(result.entityType).toBe('effect');
      expect(result.entity).toMatchObject({
        id: 'reckless00000000',
        transfer: false,
        item: { id: 'attack0000000000', name: 'Reckless Attack' },
      });
    }
  });

  it('adds the statuses an item effect puts on its target', async () => {
    const actor = barbarian();
    (actor.items.contents[0] as unknown as { effects: unknown }).effects = {
      contents: [makeEffect({ id: 'fright0000000000', name: 'Afraid', statuses: ['frightened'] })],
    };
    world.actors.add(actor);
    const result = await get('Afraid');
    expect(result.entity).toMatchObject({ statuses: ['frightened'] });
  });

  it('lists the matches instead of picking one', async () => {
    world.actors.add(barbarian([], true));
    await expect(get('Reckless')).rejects.toThrow(
      'Multiple effects in "Barnon" match "Reckless": Reckless (reckless00000000) on item "Reckless Attack" (attack0000000000); Reckless (reckless00000000) on item "Reckless Strike" (strike0000000000).'
    );
  });

  it('lists an applied copy on the character next to the item effect', async () => {
    world.actors.add(barbarian([reckless('applied000000000')]));
    await expect(get('Reckless')).rejects.toThrow(
      'Reckless (applied000000000) on the character; Reckless (reckless00000000) on item'
    );
  });

  it("takes the character's own effect by id", async () => {
    world.actors.add(barbarian([reckless('reckless00000000')]));
    const result = await get('reckless00000000');
    expect(result.entity).not.toHaveProperty('item');
  });
});
