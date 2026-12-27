import type {
  AdvanceCombatTurnRequest,
  CombatantSnapshot,
  ManageRestRequest,
  RollInitiativeForNpcsRequest,
  RollSavingThrowsRequest,
} from '@gnuminator/shared';
import * as shared from './shared.js';
import { changeJournal } from '../change-journal.js';
import { firstTurnFollowsTop } from '../combat-first-turn.js';
import { resolveCombat } from '../combat-resolve.js';
import { encounterBudget } from '../encounter-budget.js';
import { eventTracker } from '../session-events.js';
import { turnCombatant } from '../summons.js';

/** The roll-shape fields `rollSavingThrows` forwards to the dnd5e roll dispatch. */
interface SaveRollRequest {
  rollType: 'save' | 'check' | 'skill';
  ability?: string | undefined;
  skill?: string | undefined;
  dc?: number | undefined;
}

/**
 * The combat members this domain reads or calls that the core `Combat` declaration lacks
 * (`turns`, the ordered combatants, and the initiative helpers). Optional where a partial
 * combat in the wild may omit them.
 */
interface TrackerCombat extends Combat {
  turns?: TrackerCombatant[];
  setInitiative(id: string, initiative: number): Promise<unknown>;
  rollNPC(): Promise<unknown>;
  rollAll(): Promise<unknown>;
}

/** A combatant as the tracker reads it: `isDefeated` is a core getter the declaration lacks. */
type TrackerCombatant = Combatant & { isDefeated?: boolean };

/** dnd5e config the encounter budget reads (`CONFIG.DND5E`); both entries may be absent. */
interface Dnd5eEncounterConfig {
  ENCOUNTER_DIFFICULTY?: unknown;
  CR_EXP_LEVELS?: number[];
}

/** What a dnd5e roll or rest returns, as far as this domain reads it. */
interface D20RollResult {
  total?: number | null;
  isSuccess?: unknown;
}
type RollOutcome = D20RollResult | null | undefined;

interface RestResult {
  deltas?: { hitPoints?: unknown; hitDice?: unknown };
  dhp?: unknown;
  dhd?: unknown;
}

/** dnd5e v4/v5 roll config: `{ ability|skill, target?: dc }`. */
interface Dnd5eRollConfig {
  skill?: string | undefined;
  ability?: string | undefined;
  target?: number;
}

/** dnd5e v3 flat roll options. */
interface Dnd5eV3RollOptions {
  fastForward: boolean;
  chatMessage: boolean;
  rollMode: string;
  targetValue?: number;
}

/** dnd5e v4/v5 actor roll methods (three config objects). */
interface Dnd5eV4Roller {
  rollSavingThrow(config: Dnd5eRollConfig, dialog: object, message: object): Promise<unknown>;
  rollSkill(config: Dnd5eRollConfig, dialog: object, message: object): Promise<unknown>;
  rollAbilityCheck(config: Dnd5eRollConfig, dialog: object, message: object): Promise<unknown>;
}

/** dnd5e v3 actor roll methods (positional key plus flat options). */
interface Dnd5eV3Roller {
  rollAbilitySave(ability: string | undefined, options: Dnd5eV3RollOptions): Promise<unknown>;
  rollSkill(skill: string | undefined, options: Dnd5eV3RollOptions): Promise<unknown>;
  rollAbilityTest(ability: string | undefined, options: Dnd5eV3RollOptions): Promise<unknown>;
}

/** dnd5e actor rests. */
interface Dnd5eRester {
  shortRest(config: object): Promise<unknown>;
  longRest(config: object): Promise<unknown>;
}

/** `getCombatState`: either "no encounter" or the full snapshot. */
export type CombatStateResult =
  | { success: true; active: false; message: string }
  | {
      success: true;
      active: boolean;
      round: number;
      turn: number;
      current: CombatantSnapshot | null;
      combatants: CombatantSnapshot[];
      downed: CombatantSnapshot[];
    };

/** A target that could not be resolved, or whose roll or rest threw. */
export interface TargetError {
  target: string;
  error: string;
}

/** A `{max, spent}` counter as the dashboard shows it; `remaining` is `max - spent`. */
export interface BossCounter {
  max: number;
  spent: number;
  remaining: number;
}

/** Legendary actions, legendary resistances and lair of an NPC (I-070). Read-only. */
export interface BossResources {
  legendary: BossCounter | null;
  resistances: BossCounter | null;
  /** The creature has a lair: `inside` is dnd5e's "in its lair" box, `initiative` the lair's count (null = 20). */
  lair: { inside: boolean; initiative: number | null } | null;
}

function finite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * dnd5e 6 stores `system.resources.legact` and `legres` as `{max, spent}` (verified live on
 * dnd5e 6.0.5: the 2024 Aboleth has `{max: 3, spent: 0, value: 3}`, `value` derived) and
 * `lair` as `{value, inside, initiative}`. Older data may carry only `value` (uses left).
 */
function bossCounter(raw: unknown): BossCounter | null {
  const r = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  const max = finite(r?.max) ?? 0;
  if (max <= 0) return null;
  const spentRaw = finite(r?.spent);
  const value = finite(r?.value);
  const spent = Math.min(max, Math.max(0, spentRaw ?? (value !== null ? max - value : 0)));
  return { max, spent, remaining: max - spent };
}

/** Boss resources of an actor, or null when it has none of them (every PC, most NPCs). */
export function bossResources(actor: unknown): BossResources | null {
  const a = actor !== null && typeof actor === 'object' ? (actor as Record<string, unknown>) : null;
  const system = a?.system as { resources?: Record<string, unknown> } | undefined;
  const resources = system?.resources;
  if (!resources) return null;
  const legendary = bossCounter(resources.legact);
  const resistances = bossCounter(resources.legres);
  const lairRaw = resources.lair as
    | { value?: unknown; inside?: unknown; initiative?: unknown }
    | undefined;
  const lair =
    lairRaw?.value === true
      ? { inside: lairRaw.inside === true, initiative: finite(lairRaw.initiative) }
      : null;
  if (!legendary && !resistances && !lair) return null;
  return { legendary, resistances, lair };
}

/**
 * The combatant `identifier` means: a combatant or token id, else its name, else its actor's name
 * or id. Several fits are refused with their combatant ids.
 */
function findCombatant(combatants: TrackerCombatant[], identifier: string): TrackerCombatant {
  const lower = identifier.toLowerCase();
  const tiers: ((c: TrackerCombatant) => boolean)[] = [
    (c): boolean => c.id === identifier,
    (c): boolean => ((c as { tokenId?: string | null }).tokenId ?? c.token?.id) === identifier,
    (c): boolean => c.name?.toLowerCase() === lower,
    (c): boolean => c.actor?.id === identifier || c.actor?.name?.toLowerCase() === lower,
  ];
  for (const fits of tiers) {
    const found = combatants.filter(fits);
    if (found.length > 1) {
      const ids = found.map(c => `${c.name}: ${c.id}`).join(', ');
      throw new Error(`Several combatants match "${identifier}": use the id (${ids})`);
    }
    if (found[0]) return found[0];
  }
  throw new Error(`Combatant not found: ${identifier}`);
}

/** Combat tracker + resolution domain, extracted from FoundryDataAccess. */
export class CombatDataAccess {
  /**
   * Build a structured, human-readable play-by-play of the current/most-recent
   * combat. The narrative synthesis lives in the pure, separately-tested
   * EventTracker; this method only resolves the combat document and forwards the
   * lightweight `{ round, started }` descriptor (or null when there is none).
   */
  async getCombatPlayByPlay(): Promise<ReturnType<typeof eventTracker.buildPlayByPlay>> {
    shared.validateFoundryState();

    const combat = this.resolveActiveOrRecentCombat();
    return eventTracker.buildPlayByPlay(
      combat ? { round: combat.round, started: combat.started } : null
    );
  }

  /**
   * Snapshot of the current/most-recent encounter for the co-GM dashboard:
   * per-combatant turn state, HP, conditions, defeat/death-save status, and
   * category (pc / enemy / npc). Returns `{ active: false }` with a message when
   * no encounter exists.
   */
  async getCombatState(): Promise<CombatStateResult> {
    shared.validateFoundryState();

    const combat = this.resolveActiveOrRecentCombat();
    if (!combat) {
      return { success: true, active: false, message: 'No active or recent combat encounter.' };
    }

    const turns = combat.turns ?? [];
    const currentIndex = combat.turn ?? 0;
    const started = combat.started ?? false;

    const timedCombat = started
      ? {
          combatId: (combat as { id?: string | null }).id ?? null,
          round: combat.round ?? 0,
          turnIds: turns.map(t => t.id),
        }
      : null;
    const combatants = turns.map((c, idx) =>
      this.summarizeCombatant(c, idx, currentIndex, started, timedCombat)
    );

    return {
      success: true,
      active: started,
      round: combat.round ?? 0,
      turn: currentIndex,
      current: combatants[currentIndex] ?? null,
      combatants,
      downed: combatants.filter(c => c.defeated),
    };
  }

  /** The live combat, else the most recently registered encounter, else null. */
  private resolveActiveOrRecentCombat(): TrackerCombat | null {
    return resolveCombat() ?? null;
  }

  /**
   * Build one combatant's snapshot. `defeated` honours an explicit `isDefeated`,
   * otherwise treats 0-or-less HP as down; `deathSaves` surface only while a
   * combatant is at 0 HP. `actedThisRound` is index-based, the turn index
   * resets to 0 each round, so any combatant before the current index has
   * already acted. `hidden` mirrors the tracker's GM-hidden flag (falling back
   * to the token) so the dashboard can drop it from the player view (Phase 6).
   * `tokenId`/`actorId`/`sceneId`/`statuses` (M2) let the dashboard name a
   * combatant the way players see it, via the player-visibility domain.
   * `boss` (I-070) carries legendary actions, resistances and lair for NPCs.
   */
  private summarizeCombatant(
    c: TrackerCombatant,
    idx: number,
    currentIndex: number,
    started: boolean,
    timedCombat: {
      combatId: string | null;
      round: number;
      turnIds?: (string | null | undefined)[];
    } | null = null
  ): CombatantSnapshot {
    const actor = c.actor;
    const hp = actor?.system?.attributes?.hp;
    const isPC = !!actor?.hasPlayerOwner && actor?.type === 'character';
    const death = actor?.system?.attributes?.death;
    // The M2 fields are read through narrow shapes: a combatant in the wild may carry
    // only some of them.
    const cExtra = c as {
      tokenId?: string | null;
      token?: { id?: string | null; uuid?: string | null } | null;
      sceneId?: string | null;
      img?: string | null;
    };
    const actorExtra = actor as { id?: string | null; statuses?: Iterable<unknown> } | null;
    const turn = turnCombatant(c);
    return {
      id: c.id,
      name: c.name,
      initiative: c.initiative,
      isCurrentTurn: idx === currentIndex,
      ...(turn !== c && turn.id ? { turnOf: turn.id } : {}),
      actedThisRound: started ? idx < currentIndex : false,
      tokenId: cExtra.tokenId ?? cExtra.token?.id ?? null,
      actorId: actorExtra?.id ?? null,
      sceneId: cExtra.sceneId ?? null,
      tokenUuid: cExtra.token?.uuid || null,
      img: cExtra.img || null,
      hp: hp ? { value: hp.value ?? null, max: hp.max ?? null, temp: hp.temp ?? 0 } : null,
      conditions: shared.actorConditionNames(actor),
      timed: shared.actorTimedConditions(
        actor,
        timedCombat ? { ...timedCombat, turn: currentIndex, ownerIdx: idx } : null
      ),
      statuses: Array.from(actorExtra?.statuses ?? []).filter(
        (s: unknown): s is string => typeof s === 'string'
      ),
      isPC,
      category: isPC ? 'pc' : c.token?.disposition === -1 ? 'enemy' : 'npc',
      defeated: c.isDefeated ?? (hp ? (hp.value ?? 0) <= 0 : false),
      deathSaves:
        hp && (hp.value ?? 1) <= 0
          ? { successes: death?.success ?? 0, failures: death?.failure ?? 0 }
          : null,
      hidden: c.hidden ?? c.token?.hidden ?? false,
      // I-070: GM-only (the /player projection copies an allowlist of fields).
      boss: isPC ? null : bossResources(actor),
    };
  }

  /**
   * Advance the encounter. With `skipTo`, jump straight to that combatant (see
   * `findCombatant`); otherwise step to the next turn and let Foundry handle round
   * rollover.
   */
  async advanceCombatTurn(
    data: AdvanceCombatTurnRequest
  ): Promise<{ success: true; round: number; turn: number; current: string | null }> {
    shared.validateFoundryState();
    const combat = this.requireActiveCombat();

    if (data.skipTo) {
      const turns = combat.turns ?? [];
      // A summon has no turn of its own: go to its owner's.
      const target = turns.indexOf(turnCombatant(findCombatant(turns, data.skipTo)));
      await combat.update({ turn: target });
      return {
        success: true,
        round: combat.round ?? 0,
        turn: target,
        current: combat.turns?.[target]?.name ?? null,
      };
    }

    await combat.nextTurn();
    return {
      success: true,
      round: combat.round ?? 0,
      turn: combat.turn ?? 0,
      current: combat.combatant?.name ?? null,
    };
  }

  /**
   * Set a combatant's initiative. The combatant is found by `findCombatant`,
   * preferring the live `combatants` collection and falling back to the ordered
   * `turns`.
   */
  async setInitiative(data: {
    combatantName: string;
    initiative: number;
  }): Promise<{ success: true; combatant: string; initiative: number; firstTurn?: string }> {
    shared.validateFoundryState();
    const combat = this.requireActiveCombat();

    const combatant = findCombatant(
      combat.combatants?.contents ?? combat.turns ?? [],
      data.combatantName
    );

    await combat.setInitiative(combatant.id, data.initiative);
    const up = firstTurnFollowsTop(combat) ? combat.combatant?.name : undefined;

    return {
      success: true,
      combatant: combatant.name,
      initiative: data.initiative,
      ...(up ? { firstTurn: up } : {}),
    };
  }

  /**
   * Roll initiative for combatants in the active combat. scope:
   *  - 'npcs' (default): non-player combatants (Combat#rollNPC)
   *  - 'all': everyone (Combat#rollAll)
   *  - 'missing': only combatants without an initiative value
   */
  async rollInitiativeForNpcs(data: RollInitiativeForNpcsRequest): Promise<{
    success: true;
    scope: string;
    round: number;
    order: { name: string; initiative: number | null; isPC: boolean }[];
  }> {
    shared.validateFoundryState();
    const combat = this.requireActiveCombat();

    // `combatants` is a collection in Foundry (its `contents` array); a partial combat may
    // hand over the plain array itself.
    const rawCombatants: unknown = combat.combatants;
    const all: Combatant[] =
      (rawCombatants as { contents?: Combatant[] } | undefined)?.contents ??
      (rawCombatants as Combatant[] | undefined) ??
      [];
    let scope: string;

    if (data.combatantIds && data.combatantIds.length > 0) {
      // Explicit selection (the dashboard's "Roll init" on picked combatants)
      // takes precedence over scope: roll separate initiative for just those.
      const present = new Set(all.map(c => c.id));
      const ids = data.combatantIds.filter(id => present.has(id));
      if (ids.length > 0) await combat.rollInitiative(ids);
      scope = 'selected';
    } else {
      scope = data.scope || 'npcs';
      if (scope === 'all') {
        await combat.rollAll();
      } else if (scope === 'missing') {
        const ids = all
          .filter(c => c.initiative === null || c.initiative === undefined)
          .map(c => c.id);
        if (ids.length > 0) await combat.rollInitiative(ids);
      } else {
        // 'npcs', Foundry core rolls initiative for all non-player-owned combatants
        await combat.rollNPC();
      }
    }

    const turns = combat.turns ?? [];
    return {
      success: true,
      scope,
      round: combat.round ?? 0,
      order: turns.map(c => ({
        name: c.name,
        initiative: c.initiative,
        isPC: !!c.actor?.hasPlayerOwner,
      })),
    };
  }

  /**
   * Roll saving throws / ability checks / skill checks for one or more NPC
   * actors using the dnd5e system rules, optionally vs a DC, reporting pass/fail.
   * Handles dnd5e v3 (positional id + flat options, single roll, no isSuccess)
   * and v4/v5 (three config objects, array return, roll.isSuccess).
   */
  async rollSavingThrows(data: RollSavingThrowsRequest): Promise<{
    success: true;
    rollType: 'save' | 'check' | 'skill';
    dc: number | null;
    results: ({ target: string; total: number | null; success: boolean | null } | TargetError)[];
  }> {
    shared.validateFoundryState();
    shared.requireDnd5e('roll-saving-throws');

    if (!Array.isArray(data.targets) || data.targets.length === 0) {
      throw new Error('targets array is required');
    }
    if (data.rollType === 'skill' && !data.skill)
      throw new Error('skill is required for skill rolls');
    if (data.rollType !== 'skill' && !data.ability) {
      throw new Error('ability is required for save/check rolls');
    }

    const major = shared.systemMajor();
    const rollMode = shared.rollModeFor(data.isPublic);

    const results = await this.forEachTarget(data.targets, async actor => {
      const roll =
        major >= 4
          ? await this.rollDnd5eV4(actor, data, rollMode)
          : await this.rollDnd5eV3(actor, data, rollMode);
      const total = roll?.total ?? null;
      // Prefer the system's own pass/fail verdict; otherwise compare to the DC.
      let success: boolean | null = null;
      if (data.dc != null && total != null) {
        success = typeof roll?.isSuccess === 'boolean' ? roll.isSuccess : total >= data.dc;
      }
      return { target: shared.actorLabel(actor), total, success };
    });

    return {
      success: true,
      rollType: data.rollType,
      dc: data.dc ?? null,
      results,
    };
  }

  /**
   * Run a short or long rest for one or more characters (HP, hit dice, spell
   * slots, limited-use features) without opening dialogs.
   */
  async manageRest(data: ManageRestRequest): Promise<{
    success: true;
    restType: 'short' | 'long';
    results: (
      | {
          target: string;
          hpRecovered: unknown;
          hitDiceRecovered: unknown;
          hp: { value: number | null; max: number | null } | null;
        }
      | TargetError
    )[];
  }> {
    shared.validateFoundryState();
    shared.requireDnd5e('manage-rest');

    if (!Array.isArray(data.targets) || data.targets.length === 0) {
      throw new Error('targets array is required');
    }
    const restType = data.restType === 'short' ? 'short' : 'long';

    const results = await this.forEachTarget(data.targets, async actor => {
      const cfg = {
        dialog: false,
        chat: false,
        autoHD: true,
        // Default a long rest to a new day (recovers daily uses); honor an explicit flag.
        newDay: data.newDay ?? restType === 'long',
      };
      const rester = actor as Actor & Dnd5eRester;
      const res = (
        restType === 'short' ? await rester.shortRest(cfg) : await rester.longRest(cfg)
      ) as RestResult | null | undefined;
      const hp = actor.system?.attributes?.hp;
      return {
        target: shared.actorLabel(actor),
        // dnd5e v4+ reports recovery under `deltas`; v3 used `dhp`/`dhd`.
        hpRecovered: res?.deltas?.hitPoints ?? res?.dhp ?? null,
        hitDiceRecovered: res?.deltas?.hitDice ?? res?.dhd ?? null,
        hp: hp ? { value: hp.value ?? null, max: hp.max ?? null } : null,
      };
    });

    return { success: true, restType, results };
  }

  // --- Mutation internals ----------------------------------------------------

  /**
   * The fight the combat strip shows (this browser's live combat, else the latest encounter), or
   * throw. A fight started on the dashboard can belong to a scene this GM browser does not view,
   * where `game.combat` is null.
   */
  private requireActiveCombat(): TrackerCombat {
    const combat = this.resolveActiveOrRecentCombat();
    if (!combat) throw new Error('No active combat encounter.');
    // Only the turn and initiative writes come here: they are no follow-up of a guarded write
    // that ended a moment ago (the journal's long gap would else file them under it).
    changeJournal.breakGroup();
    return combat;
  }

  /**
   * Resolve each target id/name to an actor (via {@link shared.resolveTargetActor})
   * and run `fn`, collecting one result per target. Unresolved targets become
   * `{ target, error: 'actor/token not found' }` and a thrown `fn` becomes
   * `{ target, error }`, so one bad target never aborts the batch.
   */
  private async forEachTarget<T>(
    targets: string[],
    fn: (actor: Actor) => Promise<T>
  ): Promise<(T | TargetError)[]> {
    const results: (T | TargetError)[] = [];
    for (const id of targets) {
      let actor: Actor | undefined;
      try {
        actor = shared.resolveTargetActor(id);
      } catch (err) {
        results.push({ target: id, error: err instanceof Error ? err.message : String(err) });
        continue;
      }
      if (!actor) {
        results.push({ target: id, error: 'actor/token not found' });
        continue;
      }
      try {
        results.push(await fn(actor));
      } catch (err) {
        results.push({
          target: shared.actorLabel(actor),
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
    return results;
  }

  /**
   * dnd5e v4/v5 roll dispatch: three config objects, with a possible array
   * return. `config = { ability|skill, target?: dc }`, `dialog = { configure:
   * false }`, `message = { create: true, rollMode }`.
   */
  private async rollDnd5eV4(
    actor: Actor,
    data: SaveRollRequest,
    rollMode: string
  ): Promise<RollOutcome> {
    const roller = actor as Actor & Dnd5eV4Roller;
    const config: Dnd5eRollConfig = {};
    if (data.rollType === 'skill') config.skill = data.skill;
    else config.ability = data.ability;
    if (data.dc != null) config.target = data.dc;
    const dialog = { configure: false };
    const message = { create: true, rollMode };
    const out =
      data.rollType === 'save'
        ? await roller.rollSavingThrow(config, dialog, message)
        : data.rollType === 'skill'
          ? await roller.rollSkill(config, dialog, message)
          : await roller.rollAbilityCheck(config, dialog, message);
    return (Array.isArray(out) ? (out as unknown[])[0] : out) as RollOutcome;
  }

  /**
   * dnd5e v3 roll dispatch: a positional ability/skill key plus one flat options
   * object (`{ fastForward, chatMessage, rollMode, targetValue? }`); single roll.
   */
  private async rollDnd5eV3(
    actor: Actor,
    data: SaveRollRequest,
    rollMode: string
  ): Promise<RollOutcome> {
    const roller = actor as Actor & Dnd5eV3Roller;
    const opts: Dnd5eV3RollOptions = { fastForward: true, chatMessage: true, rollMode };
    if (data.dc != null) opts.targetValue = data.dc;
    return (
      data.rollType === 'save'
        ? await roller.rollAbilitySave(data.ability, opts)
        : data.rollType === 'skill'
          ? await roller.rollSkill(data.skill, opts)
          : await roller.rollAbilityTest(data.ability, opts)
    ) as RollOutcome;
  }

  /**
   * Compute an XP budget for the party and suggest creature CRs to fill it.
   * Uses dnd5e's 2024 CONFIG.DND5E.ENCOUNTER_DIFFICULTY when present, otherwise
   * a built-in 2014 DMG threshold table. Returns the budget; use the existing
   * search/list-creatures tools to pick actual creatures near the suggested CRs.
   */
  async suggestBalancedEncounter(data: {
    partyLevels?: number[];
    difficulty?: 'low' | 'moderate' | 'high';
    toughness?: number;
  }): Promise<{
    success: true;
    model: string;
    difficulty: 'low' | 'moderate' | 'high';
    partyLevels: number[];
    xpBudget: number;
    baseXpBudget: number;
    toughness: number;
    suggestions: {
      singleCreatureMaxCR: number;
      mixes: { count: number; crEach: number; xpEach: number; totalXp: number }[];
    };
    note: string;
  }> {
    shared.validateFoundryState();
    shared.requireDnd5e('suggest-balanced-encounter');

    const dnd5eConfig: unknown = CONFIG.DND5E;
    const cfg = (dnd5eConfig as Dnd5eEncounterConfig) || {};
    let levels = data.partyLevels;
    if (!levels || levels.length === 0) {
      levels = Array.from(game.actors || [])
        .filter(a => a.hasPlayerOwner && a.type === 'character')
        .map(a => a.system?.details?.level ?? 1);
    }
    if (!levels || levels.length === 0) {
      throw new Error('No party levels available — pass partyLevels.');
    }

    const difficulty = data.difficulty || 'moderate';
    const toughness = data.toughness !== undefined ? Math.min(2, Math.max(0.5, data.toughness)) : 1;
    const table2024: unknown = cfg.ENCOUNTER_DIFFICULTY;
    const base = encounterBudget(table2024, levels, difficulty);
    const model: string = base.model;
    // Toughness above 1: the party shrugged off its fights, so the budget grows; below 1 it shrinks.
    const xpBudget = Math.round(base.xpBudget * toughness);

    const crExp = cfg.CR_EXP_LEVELS ?? [];
    // The table holds whole CRs only; dnd5e values a fraction at 200 x CR.
    const ratings = crExp.length
      ? [
          { cr: 0, xp: crExp[0] ?? 0 },
          ...[0.125, 0.25, 0.5].map(cr => ({ cr, xp: 200 * cr })),
          ...crExp.slice(1).map((xp, i) => ({ cr: i + 1, xp })),
        ]
      : [];
    const bestWithin = (budget: number): { cr: number; xp: number } =>
      ratings.filter(r => r.xp <= budget).at(-1) ?? { cr: 0, xp: crExp[0] ?? 0 };
    const singleCreatureMaxCR = bestWithin(xpBudget).cr;
    const mixes = [1, 2, 4, 6].map(n => {
      const best = bestWithin(xpBudget / n);
      return { count: n, crEach: best.cr, xpEach: best.xp, totalXp: best.xp * n };
    });

    return {
      success: true,
      model,
      difficulty,
      partyLevels: levels,
      xpBudget,
      baseXpBudget: base.xpBudget,
      toughness,
      suggestions: { singleCreatureMaxCR, mixes },
      note: 'Use list-creatures-by-criteria / search-compendium to pick creatures near these CRs.',
    };
  }
}
