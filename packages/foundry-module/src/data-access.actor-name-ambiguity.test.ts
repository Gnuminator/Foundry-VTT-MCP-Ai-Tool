/**
 * `findActorByIdentifier` (22 callers: use-item, add-feature, the roll tools, ...) follows the
 * same rules as get-character: id, exact name (first wins), a unique partial name; several
 * partials throw with candidates and ids instead of taking the first one.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createTestWorld,
  makeActor,
  makeToken,
  type TestWorld,
} from './test-support/foundry-mock/index.js';
import { AMBIGUOUS_ACTOR_PREFIX as SHARED_AMBIGUOUS_ACTOR_PREFIX } from '@gnuminator/shared';
import { AMBIGUOUS_ACTOR_PREFIX } from './constants.js';
import { FoundryDataAccess } from './data-access.js';
import { findActorByIdentifier, resolveTargetActor } from './data-access/shared.js';

let world: TestWorld;
let restore: () => void;

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  world = createTestWorld();
  restore = world.install();
  world.actors.add(makeActor({ id: 'aria-storm', name: 'Aria Stormwind', type: 'character' }));
  world.actors.add(makeActor({ id: 'aria-bright', name: 'Aria Brightwood', type: 'character' }));
  world.actors.add(makeActor({ id: 'silv1', name: 'Silvera Frostmantle', type: 'character' }));
});

afterEach(() => {
  restore();
  vi.restoreAllMocks();
});

describe('findActorByIdentifier', () => {
  it('finds by id', () => {
    expect(findActorByIdentifier('silv1')?.name).toBe('Silvera Frostmantle');
  });

  it('finds by exact name, ignoring case, and an exact name beats partial siblings', () => {
    world.actors.add(makeActor({ id: 'aria-plain', name: 'Aria', type: 'character' }));
    expect(findActorByIdentifier('aria')?.id).toBe('aria-plain');
  });

  it('takes the first of duplicate exact names', () => {
    world.actors.add(makeActor({ id: 'twin-1', name: 'Twin', type: 'npc' }));
    world.actors.add(makeActor({ id: 'twin-2', name: 'Twin', type: 'npc' }));
    expect(findActorByIdentifier('Twin')?.id).toBe('twin-1');
  });

  it('finds a unique partial name', () => {
    expect(findActorByIdentifier('frost')?.id).toBe('silv1');
  });

  it('throws with candidates and ids when several partials match', () => {
    expect(() => findActorByIdentifier('Aria')).toThrow(/Multiple characters match "Aria"/);
    expect(() => findActorByIdentifier('Aria')).toThrow(/Aria Stormwind \(aria-storm\)/);
    expect(() => findActorByIdentifier('Aria')).toThrow(/Aria Brightwood \(aria-bright\)/);
    expect(() => findActorByIdentifier('Aria')).toThrow(/exact name or the 16-character id/);
  });

  it('returns undefined when nothing matches', () => {
    expect(findActorByIdentifier('Nobody')).toBeUndefined();
  });

  it('caps the candidate list at ten', () => {
    for (let i = 0; i < 12; i++) {
      world.actors.add(makeActor({ id: `gob${i}`, name: `Goblin ${i}`, type: 'npc' }));
    }
    expect(() => findActorByIdentifier('Goblin')).toThrow(/\(\+2 more\)/);
  });
});

describe('resolveTargetActor with an ambiguous world name', () => {
  it('prefers a token on the scene named exactly so', () => {
    world.addScene({
      id: 's1',
      active: true,
      tokens: [
        makeToken({
          id: 'tokA',
          name: 'Aria',
          actorId: 'aria-storm',
          actorLink: false,
          actor: makeActor({ id: 'aria-storm', name: 'Aria copy', type: 'npc' }),
        }),
      ],
    });
    expect(resolveTargetActor('Aria')?.name).toBe('Aria copy');
  });

  it('still refuses when no token settles it', () => {
    expect(() => resolveTargetActor('Aria')).toThrow(/Multiple characters match/);
  });
});

describe('resolveTargetActor with placed tokens', () => {
  /** The sidebar "Wolf" plus one token per entry, unlinked unless `linked`. */
  function place(tokens: Array<{ name: string; linked?: boolean }>): void {
    world.actors.add(makeActor({ id: 'wolf', name: 'Wolf', type: 'npc' }));
    world.addScene({
      id: 's1',
      name: 'Cellar',
      active: true,
      tokens: tokens.map(({ name, linked }, i) =>
        makeToken({
          id: `t${i}`,
          name,
          actorId: 'wolf',
          actorLink: !!linked,
          actor: linked
            ? world.actors.get('wolf')!
            : makeActor({ id: 'wolf', name: `copy ${i}`, type: 'npc' }),
        })
      ),
    });
  }

  it('refuses same-named tokens with their ids, and takes an id', () => {
    place([{ name: 'Wolf' }, { name: 'Wolf' }]);
    expect(() => resolveTargetActor('wolf')).toThrow(
      'Several tokens are named "wolf" on Cellar: use the id (t0, t1)'
    );
    expect(resolveTargetActor('t1')?.name).toBe('copy 1');
  });

  it('refuses an actor name with several tokens; the actor id means the sidebar actor', () => {
    place([{ name: 'Wolf 2' }, { name: 'Wolf 3' }]);
    expect(() => resolveTargetActor('Wolf')).toThrow(
      'use the id (Wolf 2: t0, Wolf 3: t1), or wolf for the sidebar actor'
    );
    // The mock's ids are case-sensitive, so "wolf" is the id and "Wolf" the name.
    expect(resolveTargetActor('wolf')?.name).toBe('Wolf');
    expect(resolveTargetActor('wolf 3')?.name).toBe('copy 1');
  });

  it('takes the one placed token by the actor name or id', () => {
    place([{ name: 'Wolf 3' }]);
    expect(resolveTargetActor('Wolf')?.name).toBe('copy 0');
    expect(resolveTargetActor('wolf')?.name).toBe('copy 0');
  });

  it('several linked tokens are one actor, not an ambiguity', () => {
    place([
      { name: 'Wolf', linked: true },
      { name: 'Wolf', linked: true },
    ]);
    expect(resolveTargetActor('Wolf')?.id).toBe('wolf');
  });
});

describe('findActor (the plan-ownership-change lookup) with an ambiguous name', () => {
  it('starts the error with the text the bridge looks for', () => {
    expect(AMBIGUOUS_ACTOR_PREFIX).toBe(SHARED_AMBIGUOUS_ACTOR_PREFIX);
  });

  it('rejects with the candidates instead of returning null', async () => {
    const da = new FoundryDataAccess();
    await expect(da.findActor({ identifier: 'Aria' })).rejects.toThrow(
      /Multiple characters match "Aria"/
    );
  });

  it('still returns null when nothing matches', async () => {
    const da = new FoundryDataAccess();
    await expect(da.findActor({ identifier: 'Nobody' })).resolves.toBeNull();
  });
});

describe('a batch with an ambiguous target', () => {
  it('reports the ambiguity for that target and still runs the others', async () => {
    const da = new FoundryDataAccess();
    const silv = world.actors.get('silv1') as any;
    silv.rollSavingThrow = vi.fn(() => Promise.resolve({ total: 12, isSuccess: true }));

    const result = (await da.rollSavingThrows({
      targets: ['Aria', 'silv1'],
      rollType: 'save',
      ability: 'dex',
      dc: 10,
    })) as { results: Array<{ target: string; error?: string; total?: number }> };

    expect(result.results[0]?.error).toMatch(/Multiple characters match "Aria"/);
    expect(result.results[1]?.total).toBe(12);
  });
});
