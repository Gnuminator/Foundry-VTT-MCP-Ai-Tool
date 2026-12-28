/**
 * Characterization tests for the combat *mutation / compute* methods of
 * `FoundryDataAccess` (the ones `data-access.combat.test.ts` + the reads net do
 * NOT cover; applyDamageAndHealing moved to the guarded `plan-actor-change`, F5):
 *   - advanceCombatTurn
 *   - setInitiative
 *   - rollInitiativeForNpcs
 *   - rollSavingThrows
 *   - manageRest
 *   - suggestBalancedEncounter
 *
 * These pin the *current* behaviour so the Phase 9 from-scratch rewrite of the
 * combat domain can be verified to parity across the whole surface (the wave-1
 * lesson: a parity net is required per method, not per domain). The combat-reads
 * rewrite deliberately left these methods byte-identical pending this net.
 *
 * Driven through the Phase 9 Foundry-mock harness (in-memory, no browser).
 *
 * Harness gaps worked around locally (never editing shared harness files):
 *   - `makeCombat` returns a plain object with no methods; the domain calls
 *     `combat.update/nextTurn/setInitiative/rollNPC/rollAll/rollInitiative`, so
 *     those are attached inline as `vi.fn()` stubs (mirrors the `withUpdate`
 *     token pattern in the token-manipulation net).
 *   - `makeActor` has no dnd5e action methods; `applyDamage/applyTempHP/
 *     rollSavingThrow/rollSkill/rollAbilityCheck/rollAbilitySave/rollAbilityTest/
 *     shortRest/longRest` are attached per-test as `vi.fn()` stubs.
 *   - The dnd5e-version branch (`systemMajor()`) and the system-id guard
 *     (`requireDnd5e`) are exercised by overriding `game.system.version` /
 *     `game.system.id` after `world.install()`.
 *   - Targets resolve via `shared.resolveTargetActor`, which (with no current
 *     scene) falls back to `game.actors` by id/name, so target actors are added
 *     as world actors and addressed by name.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createTestWorld,
  makeActor,
  makeCombat,
  makeCombatant,
  type TestWorld,
} from './test-support/foundry-mock/index.js';
import { FoundryDataAccess } from './data-access.js';
import { changeJournal } from './change-journal.js';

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

/** Register an active combat with the mutation methods the domain calls. */
function installCombat(opts: Parameters<typeof makeCombat>[0] = {}): any {
  const combat = world.setCombat(opts);
  combat.update = vi.fn((changes: any) => {
    Object.assign(combat, changes);
    return Promise.resolve(combat);
  });
  combat.nextTurn = vi.fn(() => Promise.resolve());
  combat.setInitiative = vi.fn(() => Promise.resolve());
  combat.rollNPC = vi.fn(() => Promise.resolve());
  combat.rollAll = vi.fn(() => Promise.resolve());
  combat.rollInitiative = vi.fn(() => Promise.resolve());
  return combat;
}

/** Add a world actor (resolved by `resolveTargetActor`) with dnd5e hp. */
function addActorWithHp(name: string, hp: { value: number; max?: number; temp?: number }): any {
  return world.addActor({
    name,
    type: 'character',
    system: { attributes: { hp: { max: hp.value, temp: 0, ...hp } } },
  });
}

// ===========================================================================
// The AI change group ends with a turn or initiative write
// ===========================================================================

describe('FoundryDataAccess: combat writes end the AI change group', () => {
  it.each([
    ['advanceCombatTurn', (d: FoundryDataAccess): Promise<unknown> => d.advanceCombatTurn({})],
    [
      'setInitiative',
      (d: FoundryDataAccess): Promise<unknown> =>
        d.setInitiative({ combatantName: 'Hero', initiative: 12 }),
    ],
    [
      'rollInitiativeForNpcs',
      (d: FoundryDataAccess): Promise<unknown> => d.rollInitiativeForNpcs({}),
    ],
  ])('%s calls changeJournal.breakGroup once', async (_name, run) => {
    installCombat({ turns: [makeCombatant({ id: 'c1', name: 'Hero' })], turn: 0, round: 1 });
    const spy = vi.spyOn(changeJournal, 'breakGroup');

    await run(da);

    expect(spy).toHaveBeenCalledTimes(1);
  });
});

// ===========================================================================
// advanceCombatTurn
// ===========================================================================

describe('FoundryDataAccess: advanceCombatTurn', () => {
  it('throws when there is no active combat', async () => {
    await expect(da.advanceCombatTurn({})).rejects.toThrow('No active combat encounter.');
  });

  it('advances the fight the strip shows when this browser views none', async () => {
    const combat = installCombat({ turns: [makeCombatant({ id: 'c1', name: 'Hero' })] });
    combat.combatant = { name: 'Hero' };
    (world as any).currentCombat = null;

    await da.advanceCombatTurn({});

    expect(combat.nextTurn).toHaveBeenCalledTimes(1);
  });

  it('advances to the next turn (no skipTo) via combat.nextTurn()', async () => {
    const combat = installCombat({
      turns: [makeCombatant({ id: 'c1', name: 'Hero' })],
      turn: 1,
      round: 3,
    });
    combat.combatant = { name: 'Goblin' };

    const result = await da.advanceCombatTurn({});

    expect(combat.nextTurn).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ success: true, round: 3, turn: 1, current: 'Goblin' });
  });

  it('skipTo by combatant name (case-insensitive) updates the turn index', async () => {
    const combat = installCombat({
      turns: [
        makeCombatant({ id: 'c1', name: 'Alice' }),
        makeCombatant({ id: 'c2', name: 'Goblin Boss' }),
      ],
      turn: 0,
      round: 2,
    });

    const result = await da.advanceCombatTurn({ skipTo: 'goblin boss' });

    expect(combat.update).toHaveBeenCalledWith({ turn: 1 });
    expect(result).toEqual({ success: true, round: 2, turn: 1, current: 'Goblin Boss' });
  });

  it('skipTo matches an actor id as well as a name', async () => {
    const combat = installCombat({
      turns: [
        makeCombatant({ id: 'c1', name: 'Alice', actor: makeActor({ id: 'actor-x' }) }),
        makeCombatant({ id: 'c2', name: 'Bob', actor: makeActor({ id: 'actor-y' }) }),
      ],
      turn: 0,
      round: 1,
    });

    const result = await da.advanceCombatTurn({ skipTo: 'actor-y' });

    expect(combat.update).toHaveBeenCalledWith({ turn: 1 });
    expect(result.turn).toBe(1);
    expect(result.current).toBe('Bob');
  });

  it('skipTo a summon goes to its owner’s turn', async () => {
    const owner = makeCombatant({ id: 'c1', name: 'Jorr' });
    const summon: any = makeCombatant({ id: 'c2', name: 'Cannon' });
    summon.flags = { 'foundry-mcp-bridge': { summonOf: 'c1' } };
    summon.parent = { combatants: new Map([['c1', owner]]) };
    const combat = installCombat({
      turns: [makeCombatant({ id: 'c0', name: 'Zombie' }), owner, summon],
      turn: 0,
      round: 1,
    });

    const result = await da.advanceCombatTurn({ skipTo: 'cannon' });

    expect(combat.update).toHaveBeenCalledWith({ turn: 1 });
    expect(result.current).toBe('Jorr');
  });

  it('throws when skipTo matches no combatant', async () => {
    installCombat({ turns: [makeCombatant({ id: 'c1', name: 'Alice' })], turn: 0, round: 1 });

    await expect(da.advanceCombatTurn({ skipTo: 'nobody' })).rejects.toThrow(
      'Combatant not found: nobody'
    );
  });
});

// ===========================================================================
// setInitiative
// ===========================================================================

describe('FoundryDataAccess: setInitiative', () => {
  it('throws when there is no active combat', async () => {
    await expect(da.setInitiative({ combatantName: 'Hero', initiative: 18 })).rejects.toThrow(
      'No active combat encounter.'
    );
  });

  it('finds the combatant in combat.turns and calls combat.setInitiative(id, value)', async () => {
    const combat = installCombat({
      turns: [makeCombatant({ id: 'c1', name: 'Hero' })],
      turn: 0,
      round: 1,
    });

    const result = await da.setInitiative({ combatantName: 'hero', initiative: 17 });

    expect(combat.setInitiative).toHaveBeenCalledWith('c1', 17);
    expect(result).toEqual({ success: true, combatant: 'Hero', initiative: 17 });
  });

  it('prefers combat.combatants.contents and matches by actor name', async () => {
    const combat = installCombat({ turns: [], turn: 0, round: 1 });
    combat.combatants = {
      contents: [
        makeCombatant({ id: 'cb9', name: 'Token Name', actor: makeActor({ name: 'Varis' }) }),
      ],
    };

    const result = await da.setInitiative({ combatantName: 'varis', initiative: 9 });

    expect(combat.setInitiative).toHaveBeenCalledWith('cb9', 9);
    expect(result.combatant).toBe('Token Name');
  });

  it('throws when the combatant is not found', async () => {
    installCombat({ turns: [makeCombatant({ id: 'c1', name: 'Hero' })], turn: 0, round: 1 });

    await expect(da.setInitiative({ combatantName: 'ghost', initiative: 5 })).rejects.toThrow(
      'Combatant not found: ghost'
    );
  });
});

// ===========================================================================
// Same-named combatants
// ===========================================================================

describe('FoundryDataAccess: same-named combatants', () => {
  /** A hero and two wolves from one actor; `names` are the wolves' combatant names. */
  function wolves(names: [string, string]): any {
    const actor = makeActor({ id: 'wolf-actor', name: 'Wolf' });
    return installCombat({
      turns: [
        makeCombatant({ id: 'c0', name: 'Hero' }),
        makeCombatant({ id: 'c1', name: names[0], actor, tokenId: 'tok1' }),
        makeCombatant({ id: 'c2', name: names[1], actor, tokenId: 'tok2' }),
      ],
      turn: 0,
      round: 1,
    });
  }

  it('refuses a shared combatant name and lists the ids, writing nothing', async () => {
    const combat = wolves(['Wolf', 'Wolf']);

    await expect(da.advanceCombatTurn({ skipTo: 'wolf' })).rejects.toThrow(
      'Several combatants match "wolf": use the id (Wolf: c1, Wolf: c2)'
    );
    await expect(da.setInitiative({ combatantName: 'Wolf', initiative: 5 })).rejects.toThrow(
      /use the id \(Wolf: c1, Wolf: c2\)/
    );
    expect(combat.update).not.toHaveBeenCalled();
    expect(combat.setInitiative).not.toHaveBeenCalled();
  });

  it('refuses an actor name or id that several combatants share', async () => {
    const combat = wolves(['Wolf 1', 'Wolf 2']);

    await expect(da.setInitiative({ combatantName: 'Wolf', initiative: 5 })).rejects.toThrow(
      /Wolf 1: c1, Wolf 2: c2/
    );
    await expect(da.advanceCombatTurn({ skipTo: 'wolf-actor' })).rejects.toThrow(
      /Several combatants match/
    );
    expect(combat.setInitiative).not.toHaveBeenCalled();
  });

  it('accepts a combatant id, a token id or the unique combatant name', async () => {
    const combat = wolves(['Wolf 1', 'Wolf 2']);

    await da.setInitiative({ combatantName: 'c2', initiative: 5 });
    await da.setInitiative({ combatantName: 'tok1', initiative: 6 });
    await da.setInitiative({ combatantName: 'wolf 2', initiative: 7 });
    expect(combat.setInitiative.mock.calls).toEqual([
      ['c2', 5],
      ['c1', 6],
      ['c2', 7],
    ]);

    await expect(da.advanceCombatTurn({ skipTo: 'tok2' })).resolves.toMatchObject({
      turn: 2,
      current: 'Wolf 2',
    });
  });
});

// ===========================================================================
// rollInitiativeForNpcs
// ===========================================================================

describe('FoundryDataAccess: rollInitiativeForNpcs', () => {
  it('throws when there is no active combat', async () => {
    await expect(da.rollInitiativeForNpcs({})).rejects.toThrow('No active combat encounter.');
  });

  it("default scope 'npcs' calls combat.rollNPC() and returns the order", async () => {
    const combat = installCombat({
      turns: [
        makeCombatant({
          id: 'c1',
          name: 'Hero',
          initiative: 20,
          actor: makeActor({ hasPlayerOwner: true }),
        }),
        makeCombatant({
          id: 'c2',
          name: 'Goblin',
          initiative: 12,
          actor: makeActor({ hasPlayerOwner: false }),
        }),
      ],
      round: 1,
    });

    const result = await da.rollInitiativeForNpcs({});

    expect(combat.rollNPC).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      success: true,
      scope: 'npcs',
      round: 1,
      order: [
        { name: 'Hero', initiative: 20, isPC: true },
        { name: 'Goblin', initiative: 12, isPC: false },
      ],
    });
  });

  it("scope 'all' calls combat.rollAll()", async () => {
    const combat = installCombat({ turns: [], round: 2 });

    const result = await da.rollInitiativeForNpcs({ scope: 'all' });

    expect(combat.rollAll).toHaveBeenCalledTimes(1);
    expect(combat.rollNPC).not.toHaveBeenCalled();
    expect(result.scope).toBe('all');
  });

  it("scope 'missing' rolls only combatants without an initiative value", async () => {
    const combat = installCombat({ turns: [], round: 1 });
    combat.combatants = {
      contents: [
        makeCombatant({ id: 'c1', name: 'Has', initiative: 15 }),
        makeCombatant({ id: 'c2', name: 'Missing1', initiative: null }),
        makeCombatant({ id: 'c3', name: 'Missing2', initiative: undefined }),
      ],
    };

    await da.rollInitiativeForNpcs({ scope: 'missing' });

    expect(combat.rollInitiative).toHaveBeenCalledWith(['c2', 'c3']);
  });

  it("scope 'missing' does not call rollInitiative when none are missing", async () => {
    const combat = installCombat({ turns: [], round: 1 });
    combat.combatants = { contents: [makeCombatant({ id: 'c1', name: 'Has', initiative: 15 })] };

    await da.rollInitiativeForNpcs({ scope: 'missing' });

    expect(combat.rollInitiative).not.toHaveBeenCalled();
  });

  it('combatantIds rolls separate initiative for only the selected combatants', async () => {
    const combat = installCombat({ turns: [], round: 1 });
    combat.combatants = {
      contents: [
        makeCombatant({ id: 'c1', name: 'Goblin 1', initiative: null }),
        makeCombatant({ id: 'c2', name: 'Goblin 2', initiative: null }),
        makeCombatant({ id: 'c3', name: 'Goblin 3', initiative: null }),
      ],
    };

    const result = await da.rollInitiativeForNpcs({ combatantIds: ['c1', 'c3'] });

    expect(combat.rollInitiative).toHaveBeenCalledWith(['c1', 'c3']);
    expect(combat.rollNPC).not.toHaveBeenCalled();
    expect(combat.rollAll).not.toHaveBeenCalled();
    expect(result.scope).toBe('selected');
  });

  it('combatantIds ignores ids that are not in the active combat', async () => {
    const combat = installCombat({ turns: [], round: 1 });
    combat.combatants = {
      contents: [makeCombatant({ id: 'c1', name: 'Goblin', initiative: null })],
    };

    await da.rollInitiativeForNpcs({ combatantIds: ['c1', 'ghost'] });

    expect(combat.rollInitiative).toHaveBeenCalledWith(['c1']);
  });
});

// ===========================================================================
// rollSavingThrows
// ===========================================================================

describe('FoundryDataAccess: rollSavingThrows', () => {
  it('throws when the system is not dnd5e', async () => {
    (globalThis as any).game.system.id = 'pf2e';
    await expect(
      da.rollSavingThrows({ targets: ['x'], rollType: 'save', ability: 'dex' })
    ).rejects.toThrow('roll-saving-throws requires the dnd5e game system');
  });

  it('throws when targets is empty', async () => {
    await expect(
      da.rollSavingThrows({ targets: [], rollType: 'save', ability: 'dex' })
    ).rejects.toThrow('targets array is required');
  });

  it('throws when a skill roll has no skill', async () => {
    await expect(da.rollSavingThrows({ targets: ['Hero'], rollType: 'skill' })).rejects.toThrow(
      'skill is required for skill rolls'
    );
  });

  it('throws when a save/check roll has no ability', async () => {
    await expect(da.rollSavingThrows({ targets: ['Hero'], rollType: 'save' })).rejects.toThrow(
      'ability is required for save/check rolls'
    );
  });

  it('dnd5e v4+ save: dispatches rollSavingThrow(config, dialog, message) and reads isSuccess', async () => {
    // default harness systemVersion is the tested dnd5e version → major 6
    const actor = addActorWithHp('Hero', { value: 20 });
    actor.rollSavingThrow = vi.fn(() => Promise.resolve({ total: 18, isSuccess: true }));

    const result = await da.rollSavingThrows({
      targets: ['Hero'],
      rollType: 'save',
      ability: 'dex',
      dc: 15,
    });

    expect(actor.rollSavingThrow).toHaveBeenCalledWith(
      { ability: 'dex', target: 15 },
      { configure: false },
      { create: true, rollMode: 'gmroll' }
    );
    expect(result).toEqual({
      success: true,
      rollType: 'save',
      dc: 15,
      results: [{ target: 'Hero', total: 18, success: true }],
    });
  });

  it('on Foundry v14 a GM-only save passes the v14 message mode (dnd5e 6 passes it on unmapped)', async () => {
    (globalThis as any).CONFIG.ChatMessage = { modes: { public: {}, gm: {}, blind: {}, self: {} } };
    const actor = addActorWithHp('Hero', { value: 20 });
    actor.rollSavingThrow = vi.fn(() => Promise.resolve({ total: 18, isSuccess: true }));
    await da.rollSavingThrows({ targets: ['Hero'], rollType: 'save', ability: 'dex', dc: 15 });
    await da.rollSavingThrows({
      targets: ['Hero'],
      rollType: 'save',
      ability: 'dex',
      isPublic: true,
    });
    expect(actor.rollSavingThrow.mock.calls.map((c: any[]) => c[2])).toEqual([
      { create: true, rollMode: 'gm' },
      { create: true, rollMode: 'public' },
    ]);
  });

  it('v4+ skill: unwraps an array return and computes success from total vs dc when no isSuccess', async () => {
    const actor = addActorWithHp('Rogue', { value: 16 });
    actor.rollSkill = vi.fn(() => Promise.resolve([{ total: 22 }]));

    const result = await da.rollSavingThrows({
      targets: ['Rogue'],
      rollType: 'skill',
      skill: 'ste',
      dc: 15,
      isPublic: true,
    });

    expect(actor.rollSkill).toHaveBeenCalledWith(
      { skill: 'ste', target: 15 },
      { configure: false },
      { create: true, rollMode: 'publicroll' }
    );
    expect(result.results[0]).toEqual({ target: 'Rogue', total: 22, success: true });
  });

  it('success is null when no dc is supplied', async () => {
    const actor = addActorWithHp('Hero', { value: 20 });
    actor.rollAbilityCheck = vi.fn(() => Promise.resolve({ total: 11 }));

    const result = await da.rollSavingThrows({
      targets: ['Hero'],
      rollType: 'check',
      ability: 'str',
    });

    expect(result.results[0]).toEqual({ target: 'Hero', total: 11, success: null });
  });

  it('dnd5e v3 save: dispatches rollAbilitySave(ability, opts) with targetValue', async () => {
    (globalThis as any).game.system.version = '3.5.0';
    const actor = addActorWithHp('Knight', { value: 25 });
    actor.rollAbilitySave = vi.fn(() => Promise.resolve({ total: 9 }));

    const result = await da.rollSavingThrows({
      targets: ['Knight'],
      rollType: 'save',
      ability: 'con',
      dc: 12,
    });

    expect(actor.rollAbilitySave).toHaveBeenCalledWith('con', {
      fastForward: true,
      chatMessage: true,
      rollMode: 'gmroll',
      targetValue: 12,
    });
    expect(result.results[0]).toEqual({ target: 'Knight', total: 9, success: false });
  });
});

// ===========================================================================
// manageRest
// ===========================================================================

describe('FoundryDataAccess: manageRest', () => {
  it('throws when the system is not dnd5e', async () => {
    (globalThis as any).game.system.id = 'pf2e';
    await expect(da.manageRest({ targets: ['x'], restType: 'long' })).rejects.toThrow(
      'manage-rest requires the dnd5e game system'
    );
  });

  it('throws when targets is empty', async () => {
    await expect(da.manageRest({ targets: [], restType: 'long' })).rejects.toThrow(
      'targets array is required'
    );
  });

  it('long rest: calls longRest with newDay defaulting to true and reads deltas.hitPoints', async () => {
    const actor = addActorWithHp('Hero', { value: 10, max: 20 });
    actor.longRest = vi.fn(() => Promise.resolve({ deltas: { hitPoints: 10, hitDice: 2 } }));

    const result = await da.manageRest({ targets: ['Hero'], restType: 'long' });

    expect(actor.longRest).toHaveBeenCalledWith({
      dialog: false,
      chat: false,
      autoHD: true,
      newDay: true,
    });
    expect(result).toEqual({
      success: true,
      restType: 'long',
      results: [
        { target: 'Hero', hpRecovered: 10, hitDiceRecovered: 2, hp: { value: 10, max: 20 } },
      ],
    });
  });

  it('short rest: newDay defaults to false and falls back to dhp/dhd deltas', async () => {
    const actor = addActorWithHp('Fighter', { value: 12, max: 18 });
    actor.shortRest = vi.fn(() => Promise.resolve({ dhp: 4, dhd: 1 }));

    const result = await da.manageRest({ targets: ['Fighter'], restType: 'short' });

    expect(actor.shortRest).toHaveBeenCalledWith({
      dialog: false,
      chat: false,
      autoHD: true,
      newDay: false,
    });
    expect(result.results[0]).toEqual({
      target: 'Fighter',
      hpRecovered: 4,
      hitDiceRecovered: 1,
      hp: { value: 12, max: 18 },
    });
  });
});

// ===========================================================================
// suggestBalancedEncounter
// ===========================================================================

describe('FoundryDataAccess: suggestBalancedEncounter', () => {
  it('uses explicit partyLevels with the built-in 2014 DMG table (no CONFIG.DND5E)', async () => {
    // harness CONFIG.DND5E = {} → no ENCOUNTER_DIFFICULTY → model '2014'; CR_EXP_LEVELS absent → []
    const result = await da.suggestBalancedEncounter({ partyLevels: [5, 5, 5, 5] });

    expect(result.success).toBe(true);
    expect(result.model).toBe('2014');
    expect(result.difficulty).toBe('moderate');
    expect(result.partyLevels).toEqual([5, 5, 5, 5]);
    // T[5] moderate (col 1) = 500 each × 4
    expect(result.xpBudget).toBe(2000);
    // CR_EXP_LEVELS is empty in the harness → no creature suggestions resolve above 0
    expect(result.suggestions.singleCreatureMaxCR).toBe(0);
    expect(result.suggestions.mixes).toEqual([
      { count: 1, crEach: 0, xpEach: 0, totalXp: 0 },
      { count: 2, crEach: 0, xpEach: 0, totalXp: 0 },
      { count: 4, crEach: 0, xpEach: 0, totalXp: 0 },
      { count: 6, crEach: 0, xpEach: 0, totalXp: 0 },
    ]);
  });

  it('suggests the fractional CRs a low budget allows', async () => {
    const config = CONFIG as unknown as { DND5E: { CR_EXP_LEVELS?: number[] | undefined } };
    const before = config.DND5E.CR_EXP_LEVELS;
    config.DND5E.CR_EXP_LEVELS = [10, 200, 450, 700];
    try {
      // Level 1 moderate (2014 table) x 4 = 200 XP.
      const result = (await da.suggestBalancedEncounter({ partyLevels: [1, 1, 1, 1] })) as {
        xpBudget: number;
        suggestions: { singleCreatureMaxCR: number; mixes: unknown[] };
      };
      expect(result.xpBudget).toBe(200);
      expect(result.suggestions.singleCreatureMaxCR).toBe(1);
      expect(result.suggestions.mixes).toEqual([
        { count: 1, crEach: 1, xpEach: 200, totalXp: 200 },
        { count: 2, crEach: 0.5, xpEach: 100, totalXp: 200 },
        { count: 4, crEach: 0.25, xpEach: 50, totalXp: 200 },
        { count: 6, crEach: 0.125, xpEach: 25, totalXp: 150 },
      ]);
    } finally {
      config.DND5E.CR_EXP_LEVELS = before;
    }
  });

  it("maps difficulty 'high' to the 2014 'deadly' column", async () => {
    // T[5] deadly (col 3) = 1100
    const result = await da.suggestBalancedEncounter({ partyLevels: [5], difficulty: 'high' });

    expect(result.xpBudget).toBe(1100);
    expect(result.difficulty).toBe('high');
  });

  it('scales the budget by toughness, clamped to 0.5 to 2', async () => {
    type Budget = { xpBudget: number; baseXpBudget: number; toughness: number };
    const budget = async (toughness?: number): Promise<Budget> =>
      (await da.suggestBalancedEncounter(
        toughness === undefined ? { partyLevels: [5] } : { partyLevels: [5], toughness }
      )) as Budget;
    const base = await budget();
    const up = await budget(1.5);
    const capped = await budget(9);
    expect(base.xpBudget).toBe(500);
    expect(up.xpBudget).toBe(750);
    expect(up.baseXpBudget).toBe(500);
    expect(up.toughness).toBe(1.5);
    expect(capped.xpBudget).toBe(1000);
    expect(capped.toughness).toBe(2);
  });

  it('derives party levels from player-owned character actors when none are passed', async () => {
    world.addActor({
      name: 'PC1',
      type: 'character',
      hasPlayerOwner: true,
      system: { details: { level: 3 } },
    });
    world.addActor({
      name: 'PC2',
      type: 'character',
      hasPlayerOwner: true,
      system: { details: { level: 4 } },
    });
    world.addActor({
      name: 'NPC',
      type: 'npc',
      hasPlayerOwner: false,
      system: { details: { level: 9 } },
    });

    const result = await da.suggestBalancedEncounter({});

    // only the two player-owned characters contribute; NPC is excluded
    expect(result.partyLevels.sort()).toEqual([3, 4]);
    // T[3] + T[4] moderate (col 1) = 150 + 250 = 400
    expect(result.xpBudget).toBe(400);
  });

  it('throws when no party levels are available', async () => {
    // no partyLevels passed and no player-owned characters in the world
    await expect(da.suggestBalancedEncounter({})).rejects.toThrow(
      'No party levels available — pass partyLevels.'
    );
  });
});
