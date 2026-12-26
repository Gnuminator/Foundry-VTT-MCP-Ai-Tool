/**
 * Game System Detection Utilities
 *
 * Detects whether the active Foundry VTT world is D&D 5e (the only system this
 * tool supports) and provides D&D 5e data-path mappings for creature/actor stats.
 * Any non-dnd5e world is reported as 'other' so tools can refuse it cleanly.
 */

import { isBridgeRefusal } from '@gnuminator/shared';

import { isLostAnswerMessage } from '../direct-write-timeout.js';
import { FoundryClient } from '../foundry-client.js';
import { Logger } from '../logger.js';

/**
 * Supported game systems. This build targets D&D 5e only; every other system
 * is reported as 'other'.
 */
export type GameSystem = 'dnd5e' | 'other';

/**
 * Cache for system detection (avoid repeated queries)
 */
let cachedSystem: GameSystem | null = null;
let cachedSystemId: string | null = null;

/**
 * Detect the active Foundry game system.
 * Results are cached to avoid repeated queries.
 *
 * A query that fails or is refused throws its own reason (not connected, no GM holds the link):
 * reporting that as 'other' told Claude "requires D&D 5e". Nothing is cached then (P-060), so the
 * next call asks again.
 */
export async function detectGameSystem(
  foundryClient: FoundryClient,
  logger?: Logger
): Promise<GameSystem> {
  if (cachedSystem) {
    return cachedSystem;
  }

  const worldInfo = (await readWorldInfo(foundryClient, logger)) as { system?: unknown } | null;
  const systemId = typeof worldInfo?.system === 'string' ? worldInfo.system.toLowerCase() : '';

  cachedSystemId = systemId;
  cachedSystem = systemId === 'dnd5e' ? 'dnd5e' : 'other';

  logger?.info('Game system detected', { systemId, detectedAs: cachedSystem });

  return cachedSystem;
}

/**
 * The world's D&D rules edition as the module reports it, asked every time (the GM can change
 * the setting). Undefined when the module does not say (an older one). Fails like
 * {@link detectGameSystem}, before anything is written.
 */
export async function detectWorldRules(
  foundryClient: FoundryClient,
  logger?: Logger
): Promise<'2014' | '2024' | undefined> {
  const info = (await readWorldInfo(foundryClient, logger)) as { rulesVersion?: unknown } | null;
  return info?.rulesVersion === '2014' || info?.rulesVersion === '2024'
    ? info.rulesVersion
    : undefined;
}

/** `getWorldInfo` for a check before a write; a refusal or failure throws its own reason. */
async function readWorldInfo(foundryClient: FoundryClient, logger?: Logger): Promise<unknown> {
  let reply: unknown;
  try {
    reply = await foundryClient.query('foundry-mcp-bridge.getWorldInfo');
  } catch (error) {
    logger?.warn('Game system not detected: the world query failed', { error });
    // A lost answer to this read must not reach the direct-write wrapper as "it may have
    // happened": nothing was sent yet.
    const message = error instanceof Error ? error.message : String(error);
    if (isLostAnswerMessage(message)) {
      // No `cause` on purpose: runDirectWrite walks the chain for the timeout text.
      // eslint-disable-next-line preserve-caught-error
      throw new Error('Foundry did not answer the world check, so nothing was changed. Try again.');
    }
    throw error;
  }
  if (isBridgeRefusal(reply)) {
    // The GM gate refused (a non-GM client holds the bridge). Warn, not error: every call asks
    // again until a GM joins.
    logger?.warn('World info refused, game system not detected yet', { error: reply.error });
    throw new Error(reply.error);
  }

  return reply;
}

/**
 * Get the raw system ID string (e.g., "dnd5e", "pf2e", "coc7")
 */
export function getCachedSystemId(): string | null {
  return cachedSystemId;
}

/**
 * Clear cached system detection (useful for testing or world switches)
 */
export function clearSystemCache(): void {
  cachedSystem = null;
  cachedSystemId = null;
}

/**
 * D&D 5e data paths for creature/actor stats
 */
const SystemPaths = {
  dnd5e: {
    challengeRating: 'system.details.cr',
    creatureType: 'system.details.type.value',
    size: 'system.traits.size',
    alignment: 'system.details.alignment',
    level: 'system.details.level.value', // For NPCs/characters
    hitPoints: 'system.attributes.hp',
    armorClass: 'system.attributes.ac.value',
    abilities: 'system.abilities',
    skills: 'system.skills',
    spells: 'system.spells',
    legendaryActions: 'system.resources.legact',
    legendaryResistances: 'system.resources.legres',
  },
} as const;

/**
 * Extract a value from system data using a path string
 * Handles both simple and nested paths (e.g., "system.details.cr")
 */
function extractSystemValue(data: unknown, path: string | null): unknown {
  if (!path || !data) {
    return undefined;
  }

  const parts = path.split('.');
  let value: unknown = data;

  for (const part of parts) {
    if (value === undefined || value === null) {
      return undefined;
    }
    value = (value as Record<string, unknown>)[part];
  }

  return value;
}

/**
 * Get creature level/CR (D&D 5e: CR first, then level).
 */
export function getCreatureLevel(actorData: unknown, system: GameSystem): number | undefined {
  if (system === 'dnd5e') {
    const cr = extractSystemValue(actorData, SystemPaths.dnd5e.challengeRating);
    if (cr !== undefined) return Number(cr);

    const level = extractSystemValue(actorData, SystemPaths.dnd5e.level);
    if (level !== undefined) return Number(level);
  }

  return undefined;
}

/**
 * Get creature type (D&D 5e: single creature-type string).
 */
export function getCreatureType(
  actorData: unknown,
  system: GameSystem
): string | string[] | undefined {
  if (system === 'dnd5e') {
    return extractSystemValue(actorData, SystemPaths.dnd5e.creatureType) as
      | string
      | string[]
      | undefined;
  }

  return undefined;
}

/**
 * Check if a creature has spellcasting (D&D 5e: spells object or spellcasting level).
 */
export function hasSpellcasting(actorData: unknown, system: GameSystem): boolean {
  if (system === 'dnd5e') {
    const spells = extractSystemValue(actorData, SystemPaths.dnd5e.spells);
    const spellLevel = extractSystemValue(actorData, 'system.details.spellLevel');
    return !!(spells || spellLevel);
  }

  return false;
}
