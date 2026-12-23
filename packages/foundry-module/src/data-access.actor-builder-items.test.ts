/**
 * Characterization tests for the ITEMS / SPELLS / USE half of the
 * `actor-builder` domain of `FoundryDataAccess` (the largest deferred domain):
 *   - useItem                 (use a spell / ability / item on a character)
 *   - setActorSpellcasting    (ability + slot-count tables)
 *   - addSpellsToActor        (import spells from compendium packs)
 *   - addFeaturesFromCompendium (import features from compendium packs)
 *
 * These pin the *current* behaviour so the Phase 9 from-scratch rewrite of
 * `actor-builder.ts` can be verified to parity for the item/spell/use surface.
 * The SIBLING net (`data-access.actor-builder-npc.test.ts`) owns `createNpcActor`
 * and the NPC stat-block construction (addAttackToActor / addAttackWithSaveToActor /
 * addAuraToActor / addSaveFeatureToActor / addPassiveFeatureToActor + useNpcActivity).
 *
 * Driven through the Phase 9 Foundry-mock harness (in-memory, no browser).
 *
 * Harness gaps worked around locally (never editing shared harness files):
 *   - `makeActor` items carry no dnd5e `use()` method; for `useItem` the item's
 *     `use`/`toMessage`/`toChat`/`roll` surfaces are attached per-test as
 *     `vi.fn()` stubs (these are fire-and-forget, so the stubs return resolved
 *     promises). The generic fallback uses the harness `ChatMessage.create`.
 *   - `useItem` targeting reads `game.scenes.active`, `scene.tokens`, and
 *     `canvas.tokens.setTargets` (v14 has no `User#updateTokenTargets`); a scene is added and a
 *     `canvas` with a `setTargets` stub is installed per-test and removed in `afterEach`.
 *   - Compendium packs are added with `world.addPack` (type `'Item'` so they pass
 *     the `pack.metadata.type === 'Item'` guard); their index carries `_id`/`name`
 *     and `pack.getDocument` returns a doc with `toObject()`.
 *   - The system-id guard (`requireDnd5e`-style) is exercised by overriding
 *     `game.system.id` after `world.install()`.
 */

import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import {
  createTestWorld,
  makeActor,
  makeItem,
  makeToken,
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
  delete (globalThis as any).canvas;
  restore();
  vi.restoreAllMocks();
});

/** A ready canvas viewing `sceneId`, with a stubbed tokens layer. */
function stubCanvas(sceneId: string): Mock {
  const setTargets = vi.fn();
  (globalThis as any).canvas = { ready: true, scene: { id: sceneId }, tokens: { setTargets } };
  return setTargets;
}

/** An active scene with one goblin token and a ready canvas on it; returns setTargets. */
function goblinScene(): Mock {
  const scene = world.addScene({
    id: 'scene1',
    name: 'Field',
    active: true,
    tokens: [makeToken({ id: 'tok-goblin', name: 'Goblin' })],
  });
  world.setActiveScene(scene.id);
  return stubCanvas(scene.id);
}

/** A short tick so a fire-and-forget `.use()/.toMessage()` promise resolves. */
const flush = (): Promise<unknown> => new Promise(resolve => setTimeout(resolve, 0));

// ===========================================================================
// useItem
// ===========================================================================

describe('FoundryDataAccess: useItem', () => {
  it('throws when the actor cannot be resolved', async () => {
    await expect(
      da.useItem({ actorIdentifier: 'ghost', itemIdentifier: 'Fireball' })
    ).rejects.toThrow('Actor not found: ghost');
  });

  it("finds an unlinked token by its token id and uses that token's own actor", async () => {
    const use = vi.fn(() => Promise.resolve());
    const item = makeItem({ id: 'bite1', name: 'Bite', type: 'weapon' });
    (item as any).use = use;
    const synthetic = makeActor({ id: 'wolf', name: 'Wolf 2', items: [item] });
    world.addActor({ id: 'wolf', name: 'Wolf', items: [] });
    const scene = world.addScene({
      id: 'scene1',
      name: 'Field',
      active: true,
      tokens: [
        makeToken({ id: 'tok-w1', name: 'Wolf 1', actorId: 'wolf', actorLink: false }),
        makeToken({
          id: 'tok-w2',
          name: 'Wolf 2',
          actorId: 'wolf',
          actorLink: false,
          actor: synthetic,
        }),
      ],
    });
    world.setActiveScene(scene.id);

    const result = await da.useItem({ actorIdentifier: 'tok-w2', itemIdentifier: 'Bite' });
    await flush();

    expect(use).toHaveBeenCalledTimes(1);
    expect(result.actorName).toBe('Wolf 2');
  });

  it('refuses a target name several tokens share; an id or a unique name works', async () => {
    const use = vi.fn(() => Promise.resolve());
    const item = makeItem({ id: 'bite1', name: 'Bite', type: 'weapon' });
    (item as any).use = use;
    world.addActor({ id: 'a1', name: 'Mage', items: [item] });
    const wolf = (id: string, name: string): any =>
      makeToken({ id, name, actorId: 'wolf', actor: makeActor({ id: 'wolf', name: 'Wolf' }) });
    const scene = world.addScene({
      id: 'scene1',
      name: 'Field',
      active: true,
      tokens: [wolf('w1', 'Wolf 1'), wolf('w2', 'Twin'), wolf('w3', 'Twin')],
    });
    world.setActiveScene(scene.id);
    stubCanvas(scene.id);
    const bite = (target: string): Promise<any> =>
      da.useItem({ actorIdentifier: 'Mage', itemIdentifier: 'Bite', targets: [target] });

    await expect(bite('Twin')).rejects.toThrow(
      'Several tokens are named "Twin" on Field: use the id (w2, w3)'
    );
    await expect(bite('Wolf')).rejects.toThrow('use the id (Wolf 1: w1, Twin: w2, Twin: w3)');
    expect(use).not.toHaveBeenCalled();

    expect((await bite('w3')).targets).toEqual(['Twin']);
    expect((await bite('wolf 1')).targets).toEqual(['Wolf 1']);
  });

  it('throws when the item is not on the actor', async () => {
    world.addActor({ id: 'a1', name: 'Mage', items: [] });

    await expect(
      da.useItem({ actorIdentifier: 'Mage', itemIdentifier: 'Fireball' })
    ).rejects.toThrow('Item "Fireball" not found on actor "Mage"');
  });

  it('invokes item.use() (dnd5e path) and returns the initiated result shape', async () => {
    const use = vi.fn(() => Promise.resolve());
    const item = makeItem({ id: 'spell1', name: 'Fireball', type: 'spell' });
    (item as any).use = use;
    world.addActor({ id: 'a1', name: 'Mage', items: [item] });

    const result = await da.useItem({ actorIdentifier: 'Mage', itemIdentifier: 'Fireball' });
    await flush();

    expect(use).toHaveBeenCalledTimes(1);
    // dnd5e branch (game.system.id === 'dnd5e'): Item5e#use(usage, dialog, message) -
    // three config objects. No explicit `consume` (default: false, gets not passed,
    // to let dnd5e default it itself, matches "consume unless told not to").
    expect(use.mock.calls[0]).toEqual([{}, { configure: true }, { create: true }]);

    expect(result).toEqual({
      success: true,
      status: 'initiated',
      message: `Item use initiated for Mage using Fireball. If a dialog appeared in Foundry VTT, the GM should select options and confirm. The result will appear in chat.`,
      itemName: 'Fireball',
      actorName: 'Mage',
      requiresGMInteraction: true,
    });
  });

  it('rollAttack: uses the item without a dialog, then rolls its attack activity without one', async () => {
    const itemUse = vi.fn(() => Promise.resolve());
    const use = vi.fn(() => Promise.resolve({ id: 'card' }));
    const rollAttack = vi.fn(() => Promise.resolve());
    const item = makeItem({ id: 'w1', name: 'Scimitar', type: 'weapon' });
    (item as any).use = itemUse;
    (item as any).system = {
      activities: [{ type: 'save' }, { type: 'attack', use, rollAttack }],
    };
    world.addActor({ id: 'a1', name: 'Bandit', items: [item] });
    goblinScene();

    const result = await da.useItem({
      actorIdentifier: 'Bandit',
      itemIdentifier: 'Scimitar',
      targets: ['Goblin'],
      options: { rollAttack: true },
    });
    await flush();

    // The attack activity makes the card (not the item's first usable activity, the save).
    expect(itemUse).not.toHaveBeenCalled();
    expect(use.mock.calls[0]).toEqual([
      { event: { shiftKey: true }, subsequentActions: false },
      { configure: false },
      { create: true },
    ]);
    expect(rollAttack).toHaveBeenCalledWith({}, { configure: false }, { create: true });
    expect(result.requiresGMInteraction).toBe(false);
    expect(result.message).toContain('rolled without a dialog');
  });

  it('rollAttack: rolls nothing when the use made no card', async () => {
    const use = vi.fn(() => Promise.resolve(undefined));
    const rollAttack = vi.fn(() => Promise.resolve());
    const item = makeItem({ id: 'w1', name: 'Scimitar', type: 'weapon' });
    (item as any).use = vi.fn();
    (item as any).system = { activities: [{ type: 'attack', use, rollAttack }] };
    world.addActor({ id: 'a1', name: 'Bandit', items: [item] });
    goblinScene();

    await da.useItem({
      actorIdentifier: 'Bandit',
      itemIdentifier: 'Scimitar',
      targets: ['Goblin'],
      options: { rollAttack: true },
    });
    await flush();

    expect(use).toHaveBeenCalledTimes(1);
    expect(rollAttack).not.toHaveBeenCalled();
  });

  it('rollAttack: refuses with no targets, before anything is used', async () => {
    const use = vi.fn(() => Promise.resolve({ id: 'card' }));
    const item = makeItem({ id: 'w1', name: 'Scimitar', type: 'weapon' });
    (item as any).system = {
      activities: [{ type: 'attack', use, rollAttack: vi.fn(() => Promise.resolve()) }],
    };
    world.addActor({ id: 'a1', name: 'Bandit', items: [item] });

    await expect(
      da.useItem({
        actorIdentifier: 'Bandit',
        itemIdentifier: 'Scimitar',
        options: { rollAttack: true },
      })
    ).rejects.toThrow('needs at least one target');
    expect(use).not.toHaveBeenCalled();
  });

  it('rollAttack: an unresolved target stops before setTargets is called', async () => {
    const use = vi.fn(() => Promise.resolve({ id: 'card' }));
    const item = makeItem({ id: 'w1', name: 'Scimitar', type: 'weapon' });
    (item as any).system = {
      activities: [{ type: 'attack', use, rollAttack: vi.fn(() => Promise.resolve()) }],
    };
    world.addActor({ id: 'a1', name: 'Bandit', items: [item] });
    const setTargets = goblinScene();

    await expect(
      da.useItem({
        actorIdentifier: 'Bandit',
        itemIdentifier: 'Scimitar',
        targets: ['Goblin', 'tok-gone'],
        options: { rollAttack: true },
      })
    ).rejects.toThrow('Targets not set');
    expect(setTargets).not.toHaveBeenCalled();
    expect(use).not.toHaveBeenCalled();
  });

  it('rollAttack: skips an attack activity that cannot be used', async () => {
    const dead = vi.fn(() => Promise.resolve({ id: 'card' }));
    const live = vi.fn(() => Promise.resolve({ id: 'card' }));
    const rollAttack = vi.fn(() => Promise.resolve());
    const item = makeItem({ id: 'w1', name: 'Scimitar', type: 'weapon' });
    (item as any).use = vi.fn();
    (item as any).system = {
      activities: [
        { type: 'attack', canUse: false, use: dead, rollAttack },
        { type: 'attack', canUse: true, use: live, rollAttack },
      ],
    };
    world.addActor({ id: 'a1', name: 'Bandit', items: [item] });
    goblinScene();

    await da.useItem({
      actorIdentifier: 'Bandit',
      itemIdentifier: 'Scimitar',
      targets: ['Goblin'],
      options: { rollAttack: true },
    });
    await flush();

    expect(dead).not.toHaveBeenCalled();
    expect(live).toHaveBeenCalledTimes(1);
  });

  it('rollAttack: refuses when a named target is not on the active scene', async () => {
    const use = vi.fn(() => Promise.resolve({ id: 'card' }));
    const item = makeItem({ id: 'w1', name: 'Scimitar', type: 'weapon' });
    (item as any).system = {
      activities: [{ type: 'attack', use, rollAttack: vi.fn(() => Promise.resolve()) }],
    };
    world.addActor({ id: 'a1', name: 'Bandit', items: [item] });
    const scene = world.addScene({
      id: 'scene1',
      name: 'Field',
      active: true,
      tokens: [makeToken({ id: 'tok-goblin', name: 'Goblin' })],
    });
    world.setActiveScene(scene.id);
    stubCanvas(scene.id);

    await expect(
      da.useItem({
        actorIdentifier: 'Bandit',
        itemIdentifier: 'Scimitar',
        targets: ['tok-gone'],
        options: { rollAttack: true },
      })
    ).rejects.toThrow('Targets not set');
    expect(use).not.toHaveBeenCalled();
  });

  it('rollAttack: refuses when the GM views another scene than the active one', async () => {
    const use = vi.fn(() => Promise.resolve({ id: 'card' }));
    const item = makeItem({ id: 'w1', name: 'Scimitar', type: 'weapon' });
    (item as any).system = {
      activities: [{ type: 'attack', use, rollAttack: vi.fn(() => Promise.resolve()) }],
    };
    world.addActor({ id: 'a1', name: 'Bandit', items: [item] });
    const scene = world.addScene({
      id: 'scene1',
      name: 'Field',
      active: true,
      tokens: [makeToken({ id: 'tok-goblin', name: 'Goblin' })],
    });
    world.setActiveScene(scene.id);
    stubCanvas('other-scene');

    await expect(
      da.useItem({
        actorIdentifier: 'Bandit',
        itemIdentifier: 'Scimitar',
        targets: ['Goblin'],
        options: { rollAttack: true },
      })
    ).rejects.toThrow('viewing a different scene');
    expect(use).not.toHaveBeenCalled();
  });

  it('rollAttack: refuses an item with no attack before using it', async () => {
    const use = vi.fn(() => Promise.resolve());
    const item = makeItem({ id: 'f1', name: 'Second Wind', type: 'feat' });
    (item as any).use = use;
    (item as any).system = { activities: [{ type: 'heal' }] };
    world.addActor({ id: 'a1', name: 'Fighter', items: [item] });

    await expect(
      da.useItem({
        actorIdentifier: 'Fighter',
        itemIdentifier: 'Second Wind',
        options: { rollAttack: true },
      })
    ).rejects.toThrow('"Second Wind" has no attack to roll');
    expect(use).not.toHaveBeenCalled();
  });

  it('resolves the item by id as well as by name', async () => {
    const use = vi.fn(() => Promise.resolve());
    const item = makeItem({ id: 'item-id-xyz', name: 'Healing Word', type: 'spell' });
    (item as any).use = use;
    world.addActor({ id: 'a1', name: 'Cleric', items: [item] });

    const result = await da.useItem({
      actorIdentifier: 'Cleric',
      itemIdentifier: 'item-id-xyz',
    });

    expect(result.success).toBe(true);
    expect(result.itemName).toBe('Healing Word');
  });

  it('passes spellLevel through as usage.spell.slot when upcasting', async () => {
    const use = vi.fn(() => Promise.resolve());
    const item = makeItem({ id: 'spell1', name: 'Magic Missile', type: 'spell' });
    (item as any).use = use;
    world.addActor({ id: 'a1', name: 'Sorcerer', items: [item] });

    await da.useItem({
      actorIdentifier: 'Sorcerer',
      itemIdentifier: 'Magic Missile',
      options: { spellLevel: 3 },
    });

    // dnd5e 4+ `ActivityUseConfiguration.spell.slot` (a leveled-slot id), not the
    // old `slotLevel`/`level` flat keys, which dnd5e's 3-arg use() never reads.
    expect(use.mock.calls[0][0]).toMatchObject({ spell: { slot: 'spell3' } });
  });

  describe('slot spells with no slot at their level', () => {
    const wizard = (slots: Record<string, number>, method = 'spell', level = 1): Mock => {
      const use = vi.fn(() => Promise.resolve());
      const item = makeItem({
        id: 'gb',
        name: 'Guiding Bolt',
        type: 'spell',
        system: { level, method },
      });
      (item as any).use = use;
      const spells = Object.fromEntries(
        Object.entries(slots).map(([k, value]) => [k, { value, max: 2 }])
      );
      world.addActor({ id: 'w1', name: 'Wizard', items: [item], system: { spells } });
      return use;
    };

    it('casts normally while a slot at the spell level is left', async () => {
      const use = wizard({ spell1: 1, spell2: 2 });
      await da.useItem({ actorIdentifier: 'Wizard', itemIdentifier: 'Guiding Bolt' });
      expect(use.mock.calls[0][0]).toEqual({});
    });

    it('upcasts into the lowest higher slot when the level slot is empty', async () => {
      const use = wizard({ spell1: 0, spell2: 0, spell3: 1 });
      const result = await da.useItem({
        actorIdentifier: 'Wizard',
        itemIdentifier: 'Guiding Bolt',
      });
      expect(use.mock.calls[0][0]).toMatchObject({ spell: { slot: 'spell3' } });
      expect(result.success).toBe(true);
    });

    it('refuses before anything is used when no slot at that level or above is left', async () => {
      const use = wizard({ spell1: 0, spell2: 0 });
      await expect(
        da.useItem({ actorIdentifier: 'Wizard', itemIdentifier: 'Guiding Bolt' })
      ).rejects.toThrow('no spell slot left');
      expect(use).not.toHaveBeenCalled();
    });

    it('an attack-form cast (rollAttack) upcasts through the attack activity too', async () => {
      const use = vi.fn(() => Promise.resolve(undefined));
      const rollAttack = vi.fn(() => Promise.resolve());
      const item = makeItem({
        id: 'gb',
        name: 'Guiding Bolt',
        type: 'spell',
        system: { level: 1, method: 'spell', activities: [{ type: 'attack', use, rollAttack }] },
      });
      (item as any).use = vi.fn();
      world.addActor({
        id: 'w1',
        name: 'Wizard',
        items: [item],
        system: { spells: { spell1: { value: 0 }, spell2: { value: 1 } } },
      });
      goblinScene();
      const result = await da.useItem({
        actorIdentifier: 'Wizard',
        itemIdentifier: 'Guiding Bolt',
        targets: ['Goblin'],
        options: { rollAttack: true },
      });
      await flush();
      expect(use.mock.calls[0][0]).toMatchObject({ spell: { slot: 'spell2' } });
      expect(result.message).toContain('at level 2');
    });

    it('treats an explicit empty spellLevel as a refusal, not an upcast', async () => {
      const use = wizard({ spell1: 1, spell2: 0, spell3: 1 });
      await expect(
        da.useItem({
          actorIdentifier: 'Wizard',
          itemIdentifier: 'Guiding Bolt',
          options: { spellLevel: 2 },
        })
      ).rejects.toThrow('no spell slot left');
      expect(use).not.toHaveBeenCalled();
    });

    it('leaves a spell granted by a Cast activity (cachedFor) alone', async () => {
      const use = vi.fn(() => Promise.resolve());
      const item = makeItem({
        id: 'co',
        name: 'Chromatic Orb',
        type: 'spell',
        system: { level: 1, method: 'spell' },
        flags: { dnd5e: { cachedFor: 'x' } },
      });
      (item as any).use = use;
      world.addActor({
        id: 'w1',
        name: 'Wizard',
        items: [item],
        system: { spells: { spell1: { value: 0 }, spell3: { value: 1 } } },
      });
      await da.useItem({ actorIdentifier: 'Wizard', itemIdentifier: 'Chromatic Orb' });
      expect(use.mock.calls[0][0]).toEqual({});
    });

    it('leaves an activity that spends no slot (consumption.spellSlot false) alone', async () => {
      const use = vi.fn(() => Promise.resolve());
      const item = makeItem({
        id: 'ns',
        name: 'Free Bolt',
        type: 'spell',
        system: { level: 1, method: 'spell', activities: [{ consumption: { spellSlot: false } }] },
      });
      (item as any).use = use;
      world.addActor({
        id: 'w1',
        name: 'Wizard',
        items: [item],
        system: { spells: { spell1: { value: 0 } } },
      });
      await da.useItem({ actorIdentifier: 'Wizard', itemIdentifier: 'Free Bolt' });
      expect(use).toHaveBeenCalledTimes(1);
    });

    it('leaves a cantrip alone', async () => {
      const use = wizard({ spell1: 0 }, 'spell', 0);
      await da.useItem({ actorIdentifier: 'Wizard', itemIdentifier: 'Guiding Bolt' });
      expect(use).toHaveBeenCalledTimes(1);
    });

    it('leaves other casting methods (pact, innate, at will) alone', async () => {
      const use = wizard({ spell1: 0 }, 'innate');
      await da.useItem({ actorIdentifier: 'Wizard', itemIdentifier: 'Guiding Bolt' });
      expect(use).toHaveBeenCalledTimes(1);
    });

    it('leaves consume:false alone', async () => {
      const use = wizard({ spell1: 0 });
      await da.useItem({
        actorIdentifier: 'Wizard',
        itemIdentifier: 'Guiding Bolt',
        options: { consume: false },
      });
      expect(use).toHaveBeenCalledTimes(1);
    });

    it('refuses a level 8 spell when levels 8 and 9 are both empty', async () => {
      const use = wizard({ spell8: 0, spell9: 0 }, 'spell', 8);
      await expect(
        da.useItem({ actorIdentifier: 'Wizard', itemIdentifier: 'Guiding Bolt' })
      ).rejects.toThrow('no spell slot left');
      expect(use).not.toHaveBeenCalled();
    });

    it('leaves an actor with no system.spells alone', async () => {
      const use = vi.fn(() => Promise.resolve());
      const item = makeItem({
        id: 'gb',
        name: 'Guiding Bolt',
        type: 'spell',
        system: { level: 1, method: 'spell' },
      });
      (item as any).use = use;
      world.addActor({ id: 'w1', name: 'Wizard', items: [item], system: {} });
      await da.useItem({ actorIdentifier: 'Wizard', itemIdentifier: 'Guiding Bolt' });
      expect(use.mock.calls[0][0]).toEqual({});
    });

    it('refuses an explicit spellLevel below the spell level', async () => {
      const use = wizard({ spell1: 2, spell2: 2 }, 'spell', 2);
      await expect(
        da.useItem({
          actorIdentifier: 'Wizard',
          itemIdentifier: 'Guiding Bolt',
          options: { spellLevel: 1 },
        })
      ).rejects.toThrow('below that');
      expect(use).not.toHaveBeenCalled();
    });

    it('casts with the pact slot when it is the lowest slot that fits', async () => {
      const use = vi.fn(() => Promise.resolve());
      const item = makeItem({
        id: 'gb',
        name: 'Guiding Bolt',
        type: 'spell',
        system: { level: 1, method: 'spell' },
      });
      (item as any).use = use;
      world.addActor({
        id: 'w1',
        name: 'Wizard',
        items: [item],
        system: {
          spells: {
            spell1: { value: 0 },
            spell2: { value: 0 },
            spell3: { value: 1 },
            pact: { value: 1, level: 2 },
          },
        },
      });
      const result = await da.useItem({
        actorIdentifier: 'Wizard',
        itemIdentifier: 'Guiding Bolt',
      });
      expect(use.mock.calls[0][0]).toMatchObject({ spell: { slot: 'pact' } });
      expect(result.message).toContain('at level 2');
    });

    it('ignores a pact slot that is spent or lower than the spell', async () => {
      wizard({ spell2: 0, pact: 0 }, 'spell', 2);
      await expect(
        da.useItem({ actorIdentifier: 'Wizard', itemIdentifier: 'Guiding Bolt' })
      ).rejects.toThrow('no spell slot left');
    });

    it('rollAttack: only the attack activity slot box counts', async () => {
      const use = vi.fn(() => Promise.resolve(undefined));
      const rollAttack = vi.fn(() => Promise.resolve());
      const item = makeItem({
        id: 'gb',
        name: 'Guiding Bolt',
        type: 'spell',
        system: {
          level: 1,
          method: 'spell',
          activities: [
            { type: 'attack', use, rollAttack },
            { type: 'save', consumption: { spellSlot: false } },
          ],
        },
      });
      (item as any).use = vi.fn();
      world.addActor({
        id: 'w1',
        name: 'Wizard',
        items: [item],
        system: { spells: { spell1: { value: 0 }, spell2: { value: 1 } } },
      });
      goblinScene();
      await da.useItem({
        actorIdentifier: 'Wizard',
        itemIdentifier: 'Guiding Bolt',
        targets: ['Goblin'],
        options: { rollAttack: true },
      });
      await flush();
      expect(use.mock.calls[0][0]).toMatchObject({ spell: { slot: 'spell2' } });
    });

    const twoActivities = (firstSlot: boolean): Mock => {
      const use = vi.fn(() => Promise.resolve());
      const item = makeItem({
        id: 'gb',
        name: 'Guiding Bolt',
        type: 'spell',
        system: {
          level: 1,
          method: 'spell',
          activities: [
            { consumption: { spellSlot: firstSlot } },
            { consumption: { spellSlot: !firstSlot } },
          ],
        },
      });
      (item as any).use = use;
      world.addActor({
        id: 'w1',
        name: 'Wizard',
        items: [item],
        system: { spells: { spell1: { value: 0 } } },
      });
      return use;
    };

    it('with a dialog and activities that disagree, leaves the choice to dnd5e', async () => {
      const use = twoActivities(true);
      await da.useItem({ actorIdentifier: 'Wizard', itemIdentifier: 'Guiding Bolt' });
      expect(use).toHaveBeenCalledTimes(1);
    });

    it('headless: the first usable activity decides (no slot box off casts)', async () => {
      const use = twoActivities(false);
      headless();
      (game as any).user = { ...((game as any).user ?? {}), targets: new Set() };
      await da.useItem({ actorIdentifier: 'Wizard', itemIdentifier: 'Guiding Bolt' });
      expect(use).toHaveBeenCalledTimes(1);
    });

    it('headless: a first activity that spends a slot is refused with none left', async () => {
      const use = twoActivities(true);
      headless();
      (game as any).user = { ...((game as any).user ?? {}), targets: new Set() };
      await expect(
        da.useItem({ actorIdentifier: 'Wizard', itemIdentifier: 'Guiding Bolt' })
      ).rejects.toThrow('no spell slot left');
      expect(use).not.toHaveBeenCalled();
    });

    it('item.use: when every activity spends a slot the check still refuses', async () => {
      const use = vi.fn(() => Promise.resolve());
      const item = makeItem({
        id: 'gb',
        name: 'Guiding Bolt',
        type: 'spell',
        system: {
          level: 1,
          method: 'spell',
          activities: [{ consumption: { spellSlot: true } }, { consumption: { spellSlot: true } }],
        },
      });
      (item as any).use = use;
      world.addActor({
        id: 'w1',
        name: 'Wizard',
        items: [item],
        system: { spells: { spell1: { value: 0 } } },
      });
      await expect(
        da.useItem({ actorIdentifier: 'Wizard', itemIdentifier: 'Guiding Bolt' })
      ).rejects.toThrow('no spell slot left');
      expect(use).not.toHaveBeenCalled();
    });
  });

  it('honors consume:false to disable consumption (omitted otherwise, letting dnd5e default it)', async () => {
    const use = vi.fn(() => Promise.resolve());
    const item = makeItem({ id: 'spell1', name: 'Shield', type: 'spell' });
    (item as any).use = use;
    world.addActor({ id: 'a1', name: 'Wizard', items: [item] });

    await da.useItem({
      actorIdentifier: 'Wizard',
      itemIdentifier: 'Shield',
      options: { consume: false },
    });

    // dnd5e's `_prepareUsageConfig` assigns properties onto `config.consume` when
    // it isn't `false` (`config.consume ??= {}` then `.action ??=`, `.resources
    // ??=`, ...), passing the boolean `true` would throw in strict mode, so
    // `consume` must be `false` or simply absent, never `true`.
    expect(use.mock.calls[0][0]).toEqual({ consume: false });
  });

  it('falls back to toMessage() when the item has no use() method', async () => {
    const toMessage = vi.fn(() => Promise.resolve());
    const item = makeItem({ id: 'item1', name: 'Potion', type: 'consumable' });
    (item as any).toChat = vi.fn();
    (item as any).toMessage = toMessage;
    world.addActor({ id: 'a1', name: 'Rogue', items: [item] });

    const result = await da.useItem({ actorIdentifier: 'Rogue', itemIdentifier: 'Potion' });
    await flush();

    expect(toMessage).toHaveBeenCalledTimes(1);
    expect(toMessage.mock.calls[0]).toEqual([undefined, { create: true }]);
    expect(result.success).toBe(true);
  });

  it('falls back to the generic ChatMessage when no use/toChat/roll method exists', async () => {
    const item = makeItem({ id: 'item1', name: 'Trinket', type: 'loot' });
    world.addActor({ id: 'a1', name: 'Bard', items: [item] });
    const before = world.messages.size;

    const result = await da.useItem({ actorIdentifier: 'Bard', itemIdentifier: 'Trinket' });

    expect(world.messages.size).toBe(before + 1);
    expect(result.success).toBe(true);
    expect(result.itemName).toBe('Trinket');
  });

  it('resolves named targets, sets them via canvas.tokens.setTargets, and reports them', async () => {
    const use = vi.fn(() => Promise.resolve());
    const item = makeItem({ id: 'spell1', name: 'Hold Person', type: 'spell' });
    (item as any).use = use;
    world.addActor({ id: 'a1', name: 'Mage', items: [item] });

    const scene = world.addScene({
      id: 'scene1',
      name: 'Field',
      active: true,
      tokens: [makeToken({ id: 'tok-goblin', name: 'Goblin', x: 100, y: 100 })],
    });
    world.setActiveScene(scene.id);

    const setTargets = stubCanvas(scene.id);

    const result = await da.useItem({
      actorIdentifier: 'Mage',
      itemIdentifier: 'Hold Person',
      targets: ['Goblin'],
    });

    expect(setTargets).toHaveBeenCalledTimes(1);
    expect(setTargets).toHaveBeenCalledWith(['tok-goblin'], { mode: 'replace' });
    expect(result.targets).toEqual(['Goblin']);
    expect(result.message).toContain('targeting Goblin');
  });

  /** A headless client: core.noCanvas is on. */
  function headless(): void {
    // The world is reinstalled before each test, so this needs no restore.
    const settings = (game as any).settings ?? ((game as any).settings = {});
    const original = settings.get?.bind(settings);
    settings.get = (ns: string, key: string): unknown =>
      ns === 'core' && key === 'noCanvas' ? true : original?.(ns, key);
  }

  function noCanvasWorld(): Mock {
    const use = vi.fn(() => Promise.resolve());
    const item = makeItem({ id: 'spell1', name: 'Hold Person', type: 'spell' });
    (item as any).use = use;
    world.addActor({ id: 'a1', name: 'Mage', items: [item] });
    const scene = world.addScene({
      id: 'scene1',
      name: 'Field',
      active: true,
      tokens: [makeToken({ id: 'tok-goblin', name: 'Goblin', x: 100, y: 100 })],
    });
    world.setActiveScene(scene.id);
    return use;
  }

  it('a headless auto-upcast says the level, not "no upcasting"', async () => {
    const use = vi.fn(() => Promise.resolve());
    const item = makeItem({
      id: 'gb',
      name: 'Guiding Bolt',
      type: 'spell',
      system: { level: 1, method: 'spell' },
    });
    (item as any).use = use;
    world.addActor({
      id: 'a1',
      name: 'Mage',
      items: [item],
      system: { spells: { spell1: { value: 0 }, spell2: { value: 1 } } },
    });
    headless();
    (game as any).user = { ...((game as any).user ?? {}), targets: new Set() };
    const result = await da.useItem({ actorIdentifier: 'Mage', itemIdentifier: 'Guiding Bolt' });
    expect(result.message).toContain('cast at level 2');
    expect(result.message).not.toContain('no upcasting');
  });

  it('shows no dialog on a headless GM and says so', async () => {
    const use = noCanvasWorld();
    headless();
    (game as any).user = { ...((game as any).user ?? {}), targets: new Set() };

    const result = await da.useItem({ actorIdentifier: 'Mage', itemIdentifier: 'Hold Person' });

    expect(use.mock.calls[0][0]).toMatchObject({ subsequentActions: false });
    expect(use.mock.calls[0][1]).toEqual({ configure: false });
    expect(result.message).toContain('no dialog was shown');
    expect(result.message).toContain('whoever clicks');
  });

  it('sets targets through game.user.targets when there is no canvas (headless GM)', async () => {
    const use = noCanvasWorld();
    headless();
    const userTargets = new Set<unknown>(['stale']);
    (game as any).user = { ...((game as any).user ?? {}), targets: userTargets };
    let seen: string[] = [];
    use.mockImplementation(() => {
      seen = Array.from(userTargets).map((t: any) => t.id);
      return Promise.resolve();
    });

    const result = await da.useItem({
      actorIdentifier: 'Mage',
      itemIdentifier: 'Hold Person',
      targets: ['Goblin'],
    });
    await flush();

    expect(seen).toEqual(['tok-goblin']);
    expect(userTargets.size).toBe(0); // cleared once the use has read them
    expect(result.targets).toEqual(['Goblin']);
    expect(result.message).toContain('targeting Goblin');
  });

  it('rollAttack on a headless GM with an unresolved target leaves no targets behind', async () => {
    noCanvasWorld();
    const use = vi.fn(() => Promise.resolve({ id: 'card' }));
    const item = makeItem({ id: 'w1', name: 'Scimitar', type: 'weapon' });
    (item as any).use = vi.fn();
    (item as any).system = {
      activities: [{ type: 'attack', use, rollAttack: vi.fn(() => Promise.resolve()) }],
    };
    world.addActor({ id: 'a2', name: 'Bandit', items: [item] });
    headless();
    const userTargets = new Set<unknown>(['stale']);
    (game as any).user = { ...((game as any).user ?? {}), targets: userTargets };

    await expect(
      da.useItem({
        actorIdentifier: 'Bandit',
        itemIdentifier: 'Scimitar',
        targets: ['Goblin', 'tok-gone'],
        options: { rollAttack: true },
      })
    ).rejects.toThrow('Targets not set');
    expect(userTargets.size).toBe(0);
    expect(use).not.toHaveBeenCalled();
  });

  it('still uses the item and says so when the no-canvas fallback fails', async () => {
    noCanvasWorld();
    headless();
    (game as any).user = { ...((game as any).user ?? {}), targets: undefined };

    const result = await da.useItem({
      actorIdentifier: 'Mage',
      itemIdentifier: 'Hold Person',
      targets: ['Goblin'],
    });

    expect(result.targets).toBeUndefined();
    expect(result.message).not.toContain('targeting');
    expect(result.message).toContain('targets not set: Foundry refused');
  });

  it('leaves the target set alone while a normal GM canvas is still loading', async () => {
    noCanvasWorld();
    const userTargets = new Set<unknown>(['keep']);
    (game as any).user = { ...((game as any).user ?? {}), targets: userTargets };

    const result = await da.useItem({
      actorIdentifier: 'Mage',
      itemIdentifier: 'Hold Person',
      targets: ['Goblin'],
    });

    expect(Array.from(userTargets)).toEqual(['keep']);
    expect(result.message).toContain('targets not set: the canvas is not ready');
  });

  it('does not reuse old targets when the names given match no token (headless)', async () => {
    noCanvasWorld();
    headless();
    const userTargets = new Set<unknown>(['stale']);
    (game as any).user = { ...((game as any).user ?? {}), targets: userTargets };

    await da.useItem({
      actorIdentifier: 'Mage',
      itemIdentifier: 'Hold Person',
      targets: ['Gobblin'],
    });

    expect(userTargets.size).toBe(0);
  });

  it('clears leftover targets on a headless GM when the call names none', async () => {
    noCanvasWorld();
    headless();
    const userTargets = new Set<unknown>(['stale']);
    (game as any).user = { ...((game as any).user ?? {}), targets: userTargets };

    await da.useItem({ actorIdentifier: 'Mage', itemIdentifier: 'Hold Person' });

    expect(userTargets.size).toBe(0);
  });

  it('does not clear the GM targets when the viewed scene is not the active one', async () => {
    const use = vi.fn(() => Promise.resolve());
    const item = makeItem({ id: 'spell1', name: 'Hold Person', type: 'spell' });
    (item as any).use = use;
    world.addActor({ id: 'a1', name: 'Mage', items: [item] });
    const scene = world.addScene({
      id: 'scene1',
      name: 'Field',
      active: true,
      tokens: [makeToken({ id: 'tok-goblin', name: 'Goblin', x: 100, y: 100 })],
    });
    world.setActiveScene(scene.id);
    const setTargets = stubCanvas('other-scene');

    const result = await da.useItem({
      actorIdentifier: 'Mage',
      itemIdentifier: 'Hold Person',
      targets: ['Goblin'],
    });

    expect(setTargets).not.toHaveBeenCalled();
    expect(use).toHaveBeenCalledTimes(1);
    expect(result.targets).toBeUndefined();
    expect(result.message).toContain('different scene');
  });

  it('still uses the item when Foundry refuses to set the targets', async () => {
    const use = vi.fn(() => Promise.resolve());
    const item = makeItem({ id: 'spell1', name: 'Hold Person', type: 'spell' });
    (item as any).use = use;
    world.addActor({ id: 'a1', name: 'Mage', items: [item] });
    const scene = world.addScene({
      id: 'scene1',
      name: 'Field',
      active: true,
      tokens: [makeToken({ id: 'tok-goblin', name: 'Goblin', x: 100, y: 100 })],
    });
    world.setActiveScene(scene.id);
    stubCanvas(scene.id).mockImplementation(() => {
      throw new Error('boom');
    });

    const result = await da.useItem({
      actorIdentifier: 'Mage',
      itemIdentifier: 'Hold Person',
      targets: ['Goblin'],
    });

    expect(use).toHaveBeenCalledTimes(1);
    expect(result.targets).toBeUndefined();
    expect(result.message).toContain('Foundry refused');
  });

  it('resolves "self" to the caster\'s own token', async () => {
    const use = vi.fn(() => Promise.resolve());
    const item = makeItem({ id: 'spell1', name: 'Bless', type: 'spell' });
    (item as any).use = use;
    const actor = world.addActor({ id: 'a1', name: 'Paladin', items: [item] });

    const scene = world.addScene({
      id: 'scene1',
      name: 'Field',
      active: true,
      tokens: [makeToken({ id: 'tok-self', name: 'Paladin Token', actorId: actor.id })],
    });
    world.setActiveScene(scene.id);
    const setTargets = stubCanvas(scene.id);

    const result = await da.useItem({
      actorIdentifier: 'Paladin',
      itemIdentifier: 'Bless',
      targets: ['self'],
    });

    expect(setTargets).toHaveBeenCalledWith(['tok-self'], { mode: 'replace' });

    // "self" resolves the token to the caster actor; the reported name is the actor's.
    expect(result.targets).toEqual(['Paladin']);
  });

  it('throws when targets are given but there is no active scene', async () => {
    const use = vi.fn(() => Promise.resolve());
    const item = makeItem({ id: 'spell1', name: 'Sleep', type: 'spell' });
    (item as any).use = use;
    world.addActor({ id: 'a1', name: 'Enchanter', items: [item] });

    await expect(
      da.useItem({
        actorIdentifier: 'Enchanter',
        itemIdentifier: 'Sleep',
        targets: ['Goblin'],
      })
    ).rejects.toThrow('No active scene to find targets on');
  });

  it('omits the dnd5e-specific consume options under a non-dnd5e system', async () => {
    (globalThis as any).game.system.id = 'pf2e';
    const use = vi.fn(() => Promise.resolve());
    const item = makeItem({ id: 'spell1', name: 'Heal', type: 'spell' });
    (item as any).use = use;
    world.addActor({ id: 'a1', name: 'Healer', items: [item] });

    await da.useItem({ actorIdentifier: 'Healer', itemIdentifier: 'Heal' });

    const opts = use.mock.calls[0][0];
    expect(opts).toEqual({ createMessage: true });
    expect(opts.consumeResource).toBeUndefined();
    expect(opts.configureDialog).toBeUndefined();
  });
});

// ===========================================================================
// setActorSpellcasting
// ===========================================================================

describe('FoundryDataAccess: setActorSpellcasting', () => {
  it('throws under a non-dnd5e system', async () => {
    (globalThis as any).game.system.id = 'pf2e';
    await expect(
      da.setActorSpellcasting({
        actorIdentifier: 'Mage',
        spellcastingClass: 'wizard',
        spellcastingLevel: 5,
        effectiveAbility: 'int',
      })
    ).rejects.toThrow('setActorSpellcasting requires the dnd5e game system');
  });

  it('throws when the actor cannot be resolved', async () => {
    await expect(
      da.setActorSpellcasting({
        actorIdentifier: 'ghost',
        spellcastingClass: 'wizard',
        spellcastingLevel: 5,
        effectiveAbility: 'int',
      })
    ).rejects.toThrow('Actor not found: "ghost"');
  });

  it('full caster: writes ability + level-5 wizard slot row, echoes slots in response', async () => {
    const actor = world.addActor({ id: 'a1', name: 'Gandalf', type: 'character', system: {} });

    const result = await da.setActorSpellcasting({
      actorIdentifier: 'Gandalf',
      spellcastingClass: 'wizard',
      spellcastingLevel: 5,
      effectiveAbility: 'int',
    });

    // Wizard L5 (FULL_CASTER_SLOTS index 4): [4,3,2,0,0,0,0,0,0]
    expect(actor.system.attributes.spellcasting).toBe('int');
    expect(actor.system.spells.spell1).toEqual({ override: 4, value: 4 });
    expect(actor.system.spells.spell2).toEqual({ override: 3, value: 3 });
    expect(actor.system.spells.spell3).toEqual({ override: 2, value: 2 });
    expect(actor.system.spells.spell4).toEqual({ override: 0, value: 0 });

    expect(result.actor).toEqual({ id: 'a1', name: 'Gandalf' });
    expect(result.spellcasting.ability).toBe('int');
    expect(result.spellcasting.slots.spell1).toBe(4);
    expect(result.spellcasting.slots.spell3).toBe(2);
    expect(result.spellcasting.slots.spell9).toBe(0);
    expect(result.warnings).toEqual([]);
  });

  it('warlock: zeroes the regular slots and sets pact slots from the table', async () => {
    const actor = world.addActor({ id: 'a1', name: 'Fiendling', type: 'character', system: {} });

    const result = await da.setActorSpellcasting({
      actorIdentifier: 'Fiendling',
      spellcastingClass: 'warlock',
      spellcastingLevel: 5,
      effectiveAbility: 'cha',
    });

    // Warlock L5 pact table index 4: { max: 2, level: 3 }
    for (let i = 1; i <= 9; i++) {
      expect(actor.system.spells[`spell${i}`]).toEqual({ override: 0, value: 0 });
    }
    expect(actor.system.spells.pact).toEqual({ override: 2, value: 2 });
    expect(result.spellcasting.slots).toEqual({ pact: { max: 2, level: 3 } });
    expect(result.warnings).toContain(
      "pact slot level comes from the actor's warlock class; only the slot count was set"
    );
  });

  it('NPC: sets overrides and the spellcaster level, which dnd5e 6 derives max from', async () => {
    const actor = world.addActor({ id: 'n1', name: 'Mage', type: 'npc', system: {} });

    const result = await da.setActorSpellcasting({
      actorIdentifier: 'Mage',
      spellcastingClass: 'wizard',
      spellcastingLevel: 3,
      effectiveAbility: 'int',
    });

    // dnd5e 6 drops writes to the derived `max`: only `override` and `value` are stored.
    expect(actor.system.attributes.spell.level).toBe(3);
    expect(actor.system.spells.spell1).toEqual({ override: 4, value: 4 });
    expect(actor.system.spells.spell2).toEqual({ override: 2, value: 2 });
    expect(actor.system.spells.spell1.max).toBeUndefined();
    expect(result.warnings).toEqual([]);
  });

  it('NPC warlock: pact override and spellcaster level, no class warning', async () => {
    const actor = world.addActor({ id: 'n2', name: 'Cultist', type: 'npc', system: {} });

    const result = await da.setActorSpellcasting({
      actorIdentifier: 'Cultist',
      spellcastingClass: 'warlock',
      spellcastingLevel: 5,
      effectiveAbility: 'cha',
    });

    expect(actor.system.attributes.spell.level).toBe(5);
    expect(actor.system.spells.pact).toEqual({ override: 2, value: 2 });
    expect(result.warnings).toEqual([]);
  });

  it('half caster (paladin) at level 1 warns about no slots', async () => {
    const actor = world.addActor({ id: 'a1', name: 'Squire', type: 'character', system: {} });

    const result = await da.setActorSpellcasting({
      actorIdentifier: 'Squire',
      spellcastingClass: 'paladin',
      spellcastingLevel: 1,
      effectiveAbility: 'cha',
    });

    // HALF_CASTER_SLOTS index 0 = all zeros
    expect(actor.system.spells.spell1).toEqual({ override: 0, value: 0 });
    expect(result.warnings).toContain(
      'paladin level 1 has no spell slots — use level 2+ to unlock spellcasting'
    );
  });

  it('artificer uses the artificer slot table (rounds up: slots at level 1)', async () => {
    const actor = world.addActor({ id: 'a1', name: 'Tinker', type: 'character', system: {} });

    const result = await da.setActorSpellcasting({
      actorIdentifier: 'Tinker',
      spellcastingClass: 'artificer',
      spellcastingLevel: 1,
      effectiveAbility: 'int',
    });

    // ARTIFICER_SLOTS index 0: [2,0,...]
    expect(actor.system.spells.spell1).toEqual({ override: 2, value: 2 });
    expect(result.spellcasting.slots.spell1).toBe(2);
    expect(result.warnings).toEqual([]);
  });
});

// ===========================================================================
// addSpellsToActor (compendium import)
// ===========================================================================

/** Build an Item-typed pack of spells the importer can index + fetch. */
function addSpellPack(
  id: string,
  label: string,
  spells: Array<{ id: string; name: string }>
): ReturnType<typeof world.addPack> {
  return world.addPack({
    id,
    label,
    type: 'Item',
    documents: spells.map(s =>
      makeItem({ id: s.id, name: s.name, type: 'spell', system: { level: 1 } })
    ),
  });
}

describe('FoundryDataAccess: addSpellsToActor', () => {
  it('throws under a non-dnd5e system', async () => {
    (globalThis as any).game.system.id = 'pf2e';
    await expect(
      da.addSpellsToActor({ actorIdentifier: 'Mage', spellNames: ['Fireball'] })
    ).rejects.toThrow('addSpellsToActor requires the dnd5e game system');
  });

  it('throws when the actor cannot be resolved', async () => {
    await expect(
      da.addSpellsToActor({ actorIdentifier: 'ghost', spellNames: ['Fireball'] })
    ).rejects.toThrow('Actor not found: "ghost"');
  });

  it('imports a spell from a named pack and embeds it (id stripped) on the actor', async () => {
    const actor = world.addActor({ id: 'a1', name: 'Mage', type: 'character', items: [] });
    addSpellPack('world.spells', 'My Spells', [{ id: 'fb1', name: 'Fireball' }]);

    const result = await da.addSpellsToActor({
      actorIdentifier: 'Mage',
      spellNames: ['Fireball'],
      compendiumPacks: ['world.spells'],
    });

    expect(result.added).toHaveLength(1);
    expect(result.added[0]).toMatchObject({
      name: 'Fireball',
      packId: 'world.spells',
      packLabel: 'My Spells',
    });
    expect(result.notFound).toEqual([]);
    expect(result.failed).toEqual([]);

    // Embedded onto the actor. The importer deletes only `_id` from the cloned
    // spell data before embedding (so Foundry assigns a fresh id live). The
    // reported itemId matches the created document's id.
    expect(actor.items.size).toBe(1);
    const embedded = actor.items.contents[0];
    expect(embedded.name).toBe('Fireball');
    expect(embedded.type).toBe('spell');
    expect(result.added[0].itemId).toBe(embedded.id);
  });

  it('reports a spell missing from all packs in notFound', async () => {
    world.addActor({ id: 'a1', name: 'Mage', type: 'character', items: [] });
    addSpellPack('world.spells', 'My Spells', [{ id: 'fb1', name: 'Fireball' }]);

    const result = await da.addSpellsToActor({
      actorIdentifier: 'Mage',
      spellNames: ['Meteor Swarm'],
      compendiumPacks: ['world.spells'],
    });

    expect(result.notFound).toEqual(['Meteor Swarm']);
    expect(result.added).toEqual([]);
  });

  it('deduplicates case-insensitive input (skip reason "duplicate in input")', async () => {
    world.addActor({ id: 'a1', name: 'Mage', type: 'character', items: [] });
    addSpellPack('world.spells', 'My Spells', [{ id: 'fb1', name: 'Fireball' }]);

    const result = await da.addSpellsToActor({
      actorIdentifier: 'Mage',
      spellNames: ['Fireball', 'fireball'],
      compendiumPacks: ['world.spells'],
    });

    expect(result.added).toHaveLength(1);
    expect(result.skipped).toContainEqual({ name: 'fireball', reason: 'duplicate in input' });
  });

  it('skips a spell already on the actor (only type "spell" counts as a dup)', async () => {
    const existing = makeItem({ id: 'have1', name: 'Fireball', type: 'spell' });
    world.addActor({ id: 'a1', name: 'Mage', type: 'character', items: [existing] });
    addSpellPack('world.spells', 'My Spells', [{ id: 'fb1', name: 'Fireball' }]);

    const result = await da.addSpellsToActor({
      actorIdentifier: 'Mage',
      spellNames: ['Fireball'],
      compendiumPacks: ['world.spells'],
    });

    expect(result.added).toEqual([]);
    expect(result.skipped).toContainEqual({ name: 'Fireball', reason: 'already on actor' });
  });

  it('warns and skips a pack that is not found, then throws when no packs remain', async () => {
    world.addActor({ id: 'a1', name: 'Mage', type: 'character', items: [] });

    await expect(
      da.addSpellsToActor({
        actorIdentifier: 'Mage',
        spellNames: ['Fireball'],
        compendiumPacks: ['world.missing'],
      })
    ).rejects.toThrow('No valid compendium packs available');
  });

  it('warns and skips a pack of the wrong metadata type', async () => {
    world.addActor({ id: 'a1', name: 'Mage', type: 'character', items: [] });
    // Actor-typed pack, rejected by the Item type guard.
    world.addPack({
      id: 'world.actors',
      label: 'Actors',
      type: 'Actor',
      documents: [makeActor({ id: 'g1', name: 'Goblin', type: 'npc' })],
    });

    await expect(
      da.addSpellsToActor({
        actorIdentifier: 'Mage',
        spellNames: ['Goblin'],
        compendiumPacks: ['world.actors'],
      })
    ).rejects.toThrow('No valid compendium packs available');
  });

  it('first-pack-wins when a spell exists in two packs', async () => {
    const actor = world.addActor({ id: 'a1', name: 'Mage', type: 'character', items: [] });
    addSpellPack('world.spellsA', 'Pack A', [{ id: 'fb-a', name: 'Fireball' }]);
    addSpellPack('world.spellsB', 'Pack B', [{ id: 'fb-b', name: 'Fireball' }]);

    const result = await da.addSpellsToActor({
      actorIdentifier: 'Mage',
      spellNames: ['Fireball'],
      compendiumPacks: ['world.spellsA', 'world.spellsB'],
    });

    expect(result.added[0].packId).toBe('world.spellsA');
    expect(actor.items.size).toBe(1);
  });
});

// ===========================================================================
// addFeaturesFromCompendium (compendium import)
// ===========================================================================

/** Build an Item-typed pack of features the importer can index + fetch. */
function addFeaturePack(
  id: string,
  label: string,
  feats: Array<{ id: string; name: string }>
): ReturnType<typeof world.addPack> {
  return world.addPack({
    id,
    label,
    type: 'Item',
    documents: feats.map(f => makeItem({ id: f.id, name: f.name, type: 'feat', system: {} })),
  });
}

describe('FoundryDataAccess: addFeaturesFromCompendium', () => {
  it('throws under a non-dnd5e system', async () => {
    (globalThis as any).game.system.id = 'pf2e';
    await expect(
      da.addFeaturesFromCompendium({ actorIdentifier: 'Hero', featureNames: ['Pack Tactics'] })
    ).rejects.toThrow('addFeaturesFromCompendium requires the dnd5e game system');
  });

  it('throws when the actor cannot be resolved', async () => {
    await expect(
      da.addFeaturesFromCompendium({ actorIdentifier: 'ghost', featureNames: ['Pack Tactics'] })
    ).rejects.toThrow('Actor not found: "ghost"');
  });

  it('imports a feature from a named pack and embeds it on the actor', async () => {
    const actor = world.addActor({ id: 'a1', name: 'Wolf', type: 'npc', items: [] });
    addFeaturePack('world.feats', 'Monster Features', [{ id: 'pt1', name: 'Pack Tactics' }]);

    const result = await da.addFeaturesFromCompendium({
      actorIdentifier: 'Wolf',
      featureNames: ['Pack Tactics'],
      compendiumPacks: ['world.feats'],
    });

    expect(result.added).toHaveLength(1);
    expect(result.added[0]).toMatchObject({
      name: 'Pack Tactics',
      packId: 'world.feats',
      packLabel: 'Monster Features',
    });
    expect(actor.items.size).toBe(1);
    expect(actor.items.contents[0].name).toBe('Pack Tactics');
    expect(actor.items.contents[0].type).toBe('feat');
    expect(result.added[0].itemId).toBe(actor.items.contents[0].id);
  });

  it('reports a feature missing from all packs in notFound', async () => {
    world.addActor({ id: 'a1', name: 'Wolf', type: 'npc', items: [] });
    addFeaturePack('world.feats', 'Monster Features', [{ id: 'pt1', name: 'Pack Tactics' }]);

    const result = await da.addFeaturesFromCompendium({
      actorIdentifier: 'Wolf',
      featureNames: ['Legendary Resistance'],
      compendiumPacks: ['world.feats'],
    });

    expect(result.notFound).toEqual(['Legendary Resistance']);
    expect(result.added).toEqual([]);
  });

  it('skips a feature already on the actor (name-only dup check, any item type)', async () => {
    // The on-actor item is a weapon, not a feat, yet the name-only check skips it.
    const existing = makeItem({ id: 'have1', name: 'Multiattack', type: 'weapon' });
    world.addActor({ id: 'a1', name: 'Ogre', type: 'npc', items: [existing] });
    addFeaturePack('world.feats', 'Monster Features', [{ id: 'ma1', name: 'Multiattack' }]);

    const result = await da.addFeaturesFromCompendium({
      actorIdentifier: 'Ogre',
      featureNames: ['Multiattack'],
      compendiumPacks: ['world.feats'],
    });

    expect(result.added).toEqual([]);
    expect(result.skipped).toContainEqual({ name: 'Multiattack', reason: 'already on actor' });
  });

  it('deduplicates case-insensitive input', async () => {
    world.addActor({ id: 'a1', name: 'Wolf', type: 'npc', items: [] });
    addFeaturePack('world.feats', 'Monster Features', [{ id: 'pt1', name: 'Pack Tactics' }]);

    const result = await da.addFeaturesFromCompendium({
      actorIdentifier: 'Wolf',
      featureNames: ['Pack Tactics', 'pack tactics'],
      compendiumPacks: ['world.feats'],
    });

    expect(result.added).toHaveLength(1);
    expect(result.skipped).toContainEqual({ name: 'pack tactics', reason: 'duplicate in input' });
  });

  it('throws when no requested pack is valid', async () => {
    world.addActor({ id: 'a1', name: 'Wolf', type: 'npc', items: [] });

    await expect(
      da.addFeaturesFromCompendium({
        actorIdentifier: 'Wolf',
        featureNames: ['Pack Tactics'],
        compendiumPacks: ['world.missing'],
      })
    ).rejects.toThrow('No valid compendium packs available');
  });
});
