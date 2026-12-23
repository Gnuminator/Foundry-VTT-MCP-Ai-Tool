import { AMBIGUOUS_ACTOR_PREFIX, MODULE_ID, TOKEN_DISPOSITIONS } from '../constants.js';
import { rec } from '../character-sheet-fields.js';
import { effectDuration } from '../systems/core.js';
import { viewedScene } from '../viewed-scene.js';

/**
 * Cross-cutting data-access helpers, as stateless free functions.
 *
 * These were private methods on `FoundryDataAccess` but hold no instance state -
 * they read Foundry globals + their arguments and return values. Lifting them to
 * free functions lets every domain module import them directly instead of
 * reaching back through the facade. (`FoundryDataAccess` keeps thin wrappers that
 * delegate here so its existing call sites are unaffected.)
 */

/**
 * Deep-sanitize a Foundry data object for tool output: strip sensitive/problematic
 * fields and round-trip through a getter-safe JSON serializer. Returns `{}` on
 * failure rather than throwing.
 */
export function sanitizeData(data: unknown): Record<string, unknown> {
  // Typed as an object for the callers (a `system`, `flags`...); a null or primitive passes
  // through unchanged.
  if (data === null || data === undefined) {
    return data as unknown as Record<string, unknown>;
  }

  if (typeof data !== 'object') {
    return data as unknown as Record<string, unknown>;
  }

  try {
    // removeSensitiveFields returns a sanitized copy
    const sanitized = removeSensitiveFields(data);

    // Use custom JSON serializer to avoid deprecated property warnings
    const jsonString = safeJSONStringify(sanitized);
    return JSON.parse(jsonString) as Record<string, unknown>;
  } catch (error) {
    console.warn(`[${MODULE_ID}] Failed to sanitize data:`, error);
    return {};
  }
}

/** Most objects one sanitize call walks; guards against heavily shared reference graphs. */
const MAX_SANITIZE_NODES = 50000;

/**
 * Remove sensitive fields from a data object with circular-reference protection.
 * Returns a sanitized copy instead of modifying the original.
 */
function removeSensitiveFields(
  obj: unknown,
  visited: WeakSet<object> = new WeakSet(),
  depth: number = 0,
  budget: { left: number } = { left: MAX_SANITIZE_NODES }
): unknown {
  // Handle primitives
  if (obj === null || typeof obj !== 'object') {
    return obj;
  }

  // Safety depth limit to prevent extremely deep recursion
  if (depth > 50) {
    console.warn(`[${MODULE_ID}] Sanitization depth limit reached at depth ${depth}`);
    return '[Max depth reached]';
  }

  // Check for circular reference
  if (visited.has(obj)) {
    return '[Circular Reference]';
  }

  // Shared references are walked once per path, so cap the total work of one call.
  if (--budget.left < 0) {
    return '[Truncated]';
  }

  // Mark this object as visited
  visited.add(obj);

  try {
    // Handle arrays
    if (Array.isArray(obj)) {
      return (obj as unknown[]).map((item): unknown =>
        removeSensitiveFields(item, visited, depth + 1, budget)
      );
    }

    // dnd5e 6 keeps item `properties` in a Set and `activities` in a Collection (a Map), which
    // JSON turns into `{}`: a Set becomes an array, a Map the array of its values (their
    // `toJSON()`, so a document's parent links are never walked).
    if (obj instanceof Set) {
      return [...(obj as Set<unknown>)].map((item): unknown =>
        removeSensitiveFields(item, visited, depth + 1, budget)
      );
    }
    if (obj instanceof Map) {
      return [...(obj as Map<unknown, unknown>).values()].map((item): unknown =>
        removeSensitiveFields(toJSONOrSelf(item), visited, depth + 1, budget)
      );
    }

    // Create a new sanitized object
    const sanitized: Record<string, unknown> = {};

    // Use Object.keys (does not invoke getters) so we can filter deprecated
    // accessor properties before reading their values.
    const keys = Object.keys(obj);
    const source = obj as Record<string, unknown>;

    // dnd5e 5.3 moved senses.darkvision/blindsight/tremorsense/truesight to
    // senses.ranges.*. The legacy keys remain as deprecated getters that
    // log a warning when read. Detect this shape and skip the legacy keys.
    const DEPRECATED_DND5E_SENSE_KEYS = ['darkvision', 'blindsight', 'tremorsense', 'truesight'];
    const isDnd5eSensesShape =
      keys.includes('ranges') && keys.some(k => DEPRECATED_DND5E_SENSE_KEYS.includes(k));
    const skipAbilitySave = isAbilityShape(obj);

    for (const key of keys) {
      // Skip sensitive and problematic fields entirely
      if (isSensitiveOrProblematicField(key)) {
        continue;
      }

      // Skip most private properties except essential ones.
      // _stats (Foundry document audit metadata) and _source (raw stored data
      // duplicate) are bloat in tool output; we keep only _id.
      if (key.startsWith('_') && key !== '_id') {
        continue;
      }

      if (isDnd5eSensesShape && DEPRECATED_DND5E_SENSE_KEYS.includes(key)) {
        continue;
      }

      if (skipAbilitySave && key === 'save') {
        continue;
      }

      // Recursively sanitize the value (read only after filter to avoid getter-triggered warnings)
      sanitized[key] = removeSensitiveFields(source[key], visited, depth + 1, budget);
    }

    return sanitized;
  } catch (error) {
    console.warn(`[${MODULE_ID}] Error during sanitization at depth ${depth}:`, error);
    return '[Sanitization failed]';
  } finally {
    // Only the ancestors of the current node count as a cycle. An object reached twice by
    // different paths (a species item in both `details.race` and `items`) is not circular.
    visited.delete(obj);
  }
}

/**
 * Whether a field should be excluded from sanitized output (sensitive,
 * cycle-prone, or a deprecated dnd5e accessor).
 */
function isSensitiveOrProblematicField(key: string): boolean {
  const sensitiveKeys = [
    'password',
    'token',
    'secret',
    'key',
    'auth',
    'credential',
    'session',
    'cookie',
    'private',
  ];

  const problematicKeys = [
    'parent',
    '_parent',
    'collection',
    'apps',
    'document',
    '_document',
    'constructor',
    'prototype',
    '__proto__',
    'valueOf',
    'toString',
    // dnd5e item leveling metadata; full of cycles back to the actor and other items.
    // Not gameplay-relevant for LLM consumers.
    'advancement',
  ];

  return sensitiveKeys.includes(key) || problematicKeys.includes(key);
}

/**
 * Whether an object is an actor ability entry (`abilities.str`: `value`, `proficient` and
 * `save`), whose legacy `save` accessor warned when read. Only that `save` is skipped; an
 * activity's `save` ({ ability, dc }) is kept.
 */
function isAbilityShape(obj: unknown): boolean {
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) return false;
  const keys = Object.keys(obj);
  return keys.includes('save') && keys.includes('value') && keys.includes('proficient');
}

/**
 * Custom JSON serializer that drops deprecated Foundry accessor properties
 * (e.g. the legacy ability `save`) so reading them never logs warnings.
 */
function safeJSONStringify(obj: unknown): string {
  try {
    return JSON.stringify(obj, function (this: unknown, key: string, value: unknown) {
      // Skip the legacy ability `save` (the holder is an ability entry), keep every other `save`
      if (key === 'save' && isAbilityShape(this)) return undefined;
      return value;
    });
  } catch (error) {
    console.warn(`[${MODULE_ID}] JSON stringify failed, using fallback:`, error);
    return '{}';
  }
}

/** Coerce a token disposition to a number, defaulting to neutral. */
export function getTokenDisposition(disposition: unknown): number {
  if (typeof disposition === 'number') {
    return disposition;
  }

  // Default to neutral if unknown
  return TOKEN_DISPOSITIONS.NEUTRAL;
}

/** Assert Foundry is ready with an active world + user, else throw. */
export function validateFoundryState(): void {
  if (!game?.ready) {
    throw new Error('Foundry VTT is not ready');
  }

  if (!game.world) {
    throw new Error('No active world');
  }

  if (!game.user) {
    throw new Error('No active user');
  }
}

/**
 * Resolve an actor by id, exact name (case-insensitive, the first wins when names repeat) or a
 * unique partial name. Several partial matches throw, listing name and id, so a write never
 * lands on the wrong actor; `undefined` when nothing matches.
 */
export function findActorByIdentifier(identifier: string): Actor | undefined {
  const byId = game.actors?.get(identifier);
  if (byId) return byId;
  const needle = identifier.toLowerCase();
  const actors = Array.from(game.actors || []);
  const exact = actors.find(a => a.name?.toLowerCase() === needle);
  if (exact) return exact;
  const partial = actors.filter(a => a.name?.toLowerCase().includes(needle));
  if (partial.length <= 1) return partial[0];
  throw new Error(ambiguousActorMessage(identifier, partial));
}

/** "Multiple characters match ...": up to ten candidates with their ids. */
function ambiguousActorMessage(identifier: string, actors: Actor[]): string {
  const shown = actors
    .slice(0, 10)
    .map(a => `${a.name} (${a.id})`)
    .join(', ');
  const more = actors.length > 10 ? `, ...(+${actors.length - 10} more)` : '';
  return `${AMBIGUOUS_ACTOR_PREFIX} "${identifier}": ${shown}${more}. Use the exact name or the 16-character id.`;
}

/** What the token lookups read of a scene token. */
export interface PlacedToken {
  id?: string | null;
  name?: string | null;
  actorId?: string | null;
  actor?: unknown;
}

/** One token per actor: linked tokens share the world actor, an unlinked one has its own. */
function onePerActor<T extends PlacedToken>(tokens: T[]): T[] {
  const seen = new Set<unknown>();
  return tokens.filter(t => {
    const key = (t.actor as { uuid?: string } | null | undefined)?.uuid ?? t.actor ?? t;
    return !seen.has(key) && seen.add(key);
  });
}

/** "Several tokens on ... match": differently named candidates, each with its id. */
function severalMatch(
  tokens: PlacedToken[],
  identifier: string,
  sceneName: string | null | undefined,
  also = ''
): Error {
  const ids = tokens.map(t => `${t.name}: ${t.id}`).join(', ');
  return new Error(
    `Several tokens on ${sceneName || 'the current scene'} match "${identifier}": use the id (${ids})${also}`
  );
}

/**
 * The token `identifier` means: by id, else by name (case-insensitive). Same-named tokens with
 * their own actors are refused with their ids, so nothing lands on the first one by chance.
 */
export function tokenByIdOrName<T extends PlacedToken>(
  tokens: T[],
  identifier: string,
  sceneName?: string | null
): T | undefined {
  const byId = tokens.find(t => t.id === identifier);
  if (byId) return byId;
  const lower = identifier.toLowerCase();
  const matches = tokens.filter(t => t.name?.toLowerCase() === lower);
  // A token without an actor only counts when no same-named one has an actor.
  const withActor = matches.filter(t => t.actor);
  const named = onePerActor(withActor.length > 0 ? withActor : matches);
  if (named.length > 1) {
    const ids = named.map(t => String(t.id)).join(', ');
    throw new Error(
      `Several tokens are named "${identifier}" on ${sceneName || 'the current scene'}: use the id (${ids})`
    );
  }
  return named[0];
}

/**
 * The token placed from the world actor `actorId`, which `identifier` named. Several with their
 * own actors: the actor's own id still means the sidebar actor (`undefined`), a name is refused.
 */
export function tokenOfActor<T extends PlacedToken>(
  tokens: T[],
  actorId: string,
  identifier: string,
  sceneName?: string | null
): T | undefined {
  const placed = onePerActor(tokens.filter(t => t.actorId === actorId && t.actor));
  if (placed.length <= 1) return placed[0];
  if (identifier === actorId) return undefined;
  throw severalMatch(placed, identifier, sceneName, `, or ${actorId} for the sidebar actor`);
}

/** The token whose actor is named `identifier`; several with their own actors are refused. */
export function tokenByActorName<T extends PlacedToken>(
  tokens: T[],
  identifier: string,
  sceneName?: string | null
): T | undefined {
  const lower = identifier.toLowerCase();
  const found = onePerActor(
    tokens.filter(t => (t.actor as { name?: string } | null)?.name?.toLowerCase() === lower)
  );
  if (found.length > 1) throw severalMatch(found, identifier, sceneName);
  return found[0];
}

/**
 * Resolve a damage/roll/use target to an Actor. A token on the current scene by id or name wins
 * (so unlinked NPC tokens use their own synthetic actor/HP), then the one token on that scene
 * made from the world actor named or id'd (the dashboard's actor picker sends ids), then that
 * world actor. A name that fits several tokens with their own actors throws, listing ids.
 * `findWorld` is how the world actor is looked up.
 */
export function resolveTargetActor(
  identifier: string,
  findWorld: (identifier: string) => Actor | undefined = findActorByIdentifier
): Actor | undefined {
  // `?.`: test mocks may have no scenes collection.
  const scene = viewedScene(game.scenes);
  const tokens = scene?.tokens.contents ?? [];
  const named = tokenByIdOrName(tokens, identifier, scene?.name);
  if (named?.actor) return named.actor;
  const world = findWorld(identifier);
  const placed = tokenOfActor(tokens, world?.id ?? identifier, identifier, scene?.name);
  return placed?.actor ?? world;
}

/** The name the table sees: an unlinked token's own ("Wolf 3"), else the actor's. */
export function actorLabel(actor: { name: string }): string {
  return (actor as { token?: { name?: string | null } | null }).token?.name || actor.name;
}

/**
 * Find an existing folder of the given type by name, or create one (with an
 * MCP-generated flag + sensible default description/color). Returns the folder
 * id, or `null` if creation fails (so callers can fall back to no folder).
 */
export async function getOrCreateFolder(
  folderName: string,
  type: 'Actor' | 'JournalEntry'
): Promise<string | null> {
  try {
    // Look for existing folder
    const existingFolder = game.folders?.find(f => f.name === folderName && f.type === type);

    if (existingFolder) {
      return existingFolder.id;
    }

    // Create appropriate descriptions
    let description = '';
    if (type === 'Actor') {
      if (folderName === 'Foundry MCP Creatures') {
        description = 'Creatures and monsters created via Foundry AI Tool';
      } else {
        description = `NPCs and creatures related to: ${folderName}`;
      }
    } else {
      description = `Quest and content for: ${folderName}`;
    }

    // Create new folder
    const folderData = {
      name: folderName,
      type,
      description,
      color: type === 'Actor' ? '#4a90e2' : '#f39c12', // Blue for actors, orange for journals
      sort: 0,
      parent: null,
      flags: {
        'foundry-mcp-bridge': {
          mcpGenerated: true,
          createdAt: new Date().toISOString(),
          questContext: type === 'JournalEntry' ? folderName : undefined,
        },
      },
    };

    const folder = await Folder.create(folderData);
    return folder?.id ?? null;
  } catch (error) {
    console.warn(`[${MODULE_ID}] Failed to create folder "${folderName}":`, error);
    // Return null so items are created without folders rather than failing
    return null;
  }
}

/**
 * The tokens targeted in Foundry. The bridge may run in another GM's browser (`bridgeUserId`,
 * "Any GM"): Foundry syncs every user's targets to all clients, so when this user has none, take
 * the active GMs' (the same scene only, as Foundry itself only holds targets for the viewed one).
 */
export function currentTargetTokens<T extends { id: string }>(): T[] {
  let targets = Array.from((game.user as { targets?: Iterable<T> } | undefined)?.targets ?? []);
  if (targets.length === 0) {
    const gms = (game.users?.filter(u => u.isGM && u.active && u.id !== game.user?.id) ??
      []) as Array<{ targets?: Iterable<T> }>;
    const seen = new Set<string>();
    targets = gms
      .flatMap(u => Array.from(u.targets ?? []))
      .filter(t => !seen.has(t.id) && seen.add(t.id));
  }
  return targets;
}

/** Major version number of the active game system (0 if unparseable). */
export function systemMajor(): number {
  return parseInt(String(game.system?.version || '0').split('.')[0], 10) || 0;
}

/** Throw unless the active game system is dnd5e. */
export function requireDnd5e(toolName: string): void {
  if (game.system?.id !== 'dnd5e') {
    throw new Error(`${toolName} requires the dnd5e game system`);
  }
}

/** Whether this Foundry names chat visibility by message mode (v14 `CONFIG.ChatMessage.modes`). */
export function usesMessageModes(): boolean {
  const config = (globalThis as { CONFIG?: { ChatMessage?: { modes?: unknown } } }).CONFIG;
  const modes = config?.ChatMessage?.modes;
  return !!modes && typeof modes === 'object' && 'public' in modes && 'gm' in modes;
}

/**
 * A public or GM-only roll's chat visibility, in the running Foundry's own terms: v14 message
 * modes (`public`/`gm`), v13 roll modes (`publicroll`/`gmroll`). Pass it as dnd5e's message-config
 * `rollMode`: dnd5e 6 hands that to v14's `ChatMessage.create` as `messageMode` unmapped, where a
 * legacy value falls back to the user's default mode (public), so a "GM-only" roll went public.
 */
export function rollModeFor(isPublic: boolean | undefined): string {
  if (usesMessageModes()) return isPublic ? 'public' : 'gm';
  return isPublic ? 'publicroll' : 'gmroll';
}

/** `Roll#toMessage` options for that visibility: v14 takes `messageMode` (`rollMode` is deprecated there). */
export function rollToMessageOptions(
  isPublic: boolean | undefined
): { messageMode: string } | { rollMode: string } {
  const mode = rollModeFor(isPublic);
  return usesMessageModes() ? { messageMode: mode } : { rollMode: mode };
}

/** Names of an actor's active, status-bearing (non-disabled) condition effects. */
export function actorConditionNames(actor: Actor | null | undefined): string[] {
  if (!actor) return [];
  try {
    const effs = actor.effects?.contents ?? actor.effects ?? [];
    return effs
      .filter(e => (e.statuses?.size ?? 0) > 0 && !e.disabled)
      .map((e): unknown => e.name || rec(e).label)
      .filter((n): n is string => typeof n === 'string');
  } catch {
    return [];
  }
}

/** The running combat as the timed-condition rule needs it, for one combatant. */
export interface TimedCombatContext {
  combatId: string | null;
  round: number;
  /** The index of the current turn. */
  turn: number;
  /** This combatant's own index in the turn order (an unlinked token shares its actor's id). */
  ownerIdx: number;
  /** The combatant ids in turn order, to find the one an effect was stamped on. */
  turnIds?: (string | null | undefined)[];
}

/**
 * The rounds left on an actor's timed condition effects, by the same name `actorConditionNames`
 * gives: whole rounds (0 once the time is up). Only effects with a duration in rounds get a key;
 * a condition without one is not listed.
 *
 * With the running combat and the effect's stored start round the count is worked out here
 * (duration minus rounds gone), so it is right after a reload and does not depend on a browser
 * having prepared the effect during the fight. Without them it falls back to the values Foundry
 * prepared (`duration.remaining`, `duration.expired`). An overdue effect is 0, never 1.
 */
export function actorTimedConditions(
  actor: Actor | null | undefined,
  combat?: TimedCombatContext | null
): Record<string, number> {
  const timed: Record<string, number> = {};
  if (!actor) return timed;
  try {
    const effs = actor.effects?.contents ?? actor.effects ?? [];
    for (const e of effs) {
      if ((e.statuses?.size ?? 0) === 0 || e.disabled) continue;
      const name = e.name || rec(e).label;
      if (typeof name !== 'string') continue;
      const d = effectDuration(e);
      if (d.units !== 'rounds' || d.value === null) continue;
      const left = timedLeft(e, d.value, rec(rec(e).duration).expired === true, combat ?? null);
      // Two effects of one name: a live one wins over an ended one.
      timed[name] = Math.max(timed[name] ?? 0, left);
    }
  } catch {
    return {};
  }
  return timed;
}

function timedLeft(
  e: ActiveEffect,
  value: number,
  expired: boolean,
  combat: TimedCombatContext | null
): number {
  const duration = rec(rec(e).duration);
  // The stored ids, not the live document: `start.combat` and `start.combatant` resolve to
  // documents (null once the fight is deleted), the source keeps the id strings.
  const sourceStart = rec(rec(rec(e)._source).start);
  const docStart = rec(rec(e).start);
  const idOf = (source: unknown, live: unknown): string | null => {
    if (typeof source === 'string') return source;
    const id = rec(live).id ?? live;
    return typeof id === 'string' ? id : null;
  };
  const startRound = sourceStart.round ?? docStart.round;
  const startCombat = idOf(sourceStart.combat, docStart.combat);
  const startCombatant = idOf(sourceStart.combatant, docStart.combatant);
  // Foundry counts from the start stamp only inside the combat that stamped it.
  const sameCombat = startCombat === null || startCombat === combat?.combatId;
  let remaining: unknown = duration.remaining;
  if (combat && sameCombat && typeof startRound === 'number' && Number.isFinite(startRound)) {
    remaining = value - (combat.round - startRound);
    if ((remaining as number) < 0) return 0;
    // At 0 the round has changed but the effect still applies until its expiry point: the
    // holder's turn start (the default) or end. Foundry's own flag counts when it is set. The
    // holder is the combatant the effect was stamped on, else this one (Foundry's rule).
    if (remaining === 0) {
      if (expired) return 0;
      const expiry = duration.expiry;
      // No expiry event at all: the duration alone decides, so it is over at once.
      if (expiry === null) return 0;
      const stamped = startCombatant ? (combat.turnIds?.indexOf(startCombatant) ?? -1) : -1;
      const holderIdx = stamped >= 0 ? stamped : combat.ownerIdx;
      if (expiry === undefined || expiry === 'turnStart') return combat.turn >= holderIdx ? 0 : 1;
      if (expiry === 'turnEnd') return combat.turn > holderIdx ? 0 : 1;
      return 1;
    }
    return Math.ceil(remaining as number);
  }
  // Foundry's prepared values: "remaining" reaches 0 as the round changes, but the effect still
  // applies until Foundry flags it expired: 0 only for that flag, or once it is overdue.
  if (expired) return 0;
  if (typeof remaining === 'number' && Number.isFinite(remaining)) {
    return remaining < 0 ? 0 : Math.max(1, Math.ceil(remaining));
  }
  return value;
}

/** A document or data model as its `toJSON()` (plain data, no parent links), else the value. */
function toJSONOrSelf(value: unknown): unknown {
  const toJSON = (value as { toJSON?: unknown } | null)?.toJSON;
  return typeof toJSON === 'function' ? (toJSON as () => unknown).call(value) : value;
}
