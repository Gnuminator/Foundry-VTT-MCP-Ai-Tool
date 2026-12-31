// Start combat (David's GM test): the tokens the picker lists and which of them are ticked at the
// start. The rule is the module's (combat-plan.ts, no tokenIds): player characters and Hostile
// tokens fight, Neutral and Friendly ones stay out until the GM ticks them. get-token-positions
// gives the side as `category` (pc, enemy for Hostile, npc for the rest).
import { createContext } from 'react';

import { SIDE_LABEL, type Side } from './combat';

/**
 * True where Start combat also rolls initiative for the non-player combatants (live screen A, so
 * the start is two clicks). Players roll their own. The default dashboard leaves it false.
 */
export const RollNpcInitiativeContext = createContext(false);

/** One token of the viewed scene as get-token-positions lists it (the fields the picker reads). */
export interface SceneToken {
  tokenId: string;
  name: string;
  actorId: string | null;
  category: Side;
  hidden: boolean;
}

/** The answer of get-token-positions, as far as the picker reads it. */
export interface TokenPositionsAnswer {
  sceneId?: string;
  sceneName?: string;
  tokens?: SceneToken[];
}

const ORDER: Record<Side, number> = { pc: 0, enemy: 1, npc: 2 };

/** The tokens in the picker's order: player characters, then Hostile, then the rest; by name. */
export function pickerRows(tokens: readonly SceneToken[] | undefined): SceneToken[] {
  return [...(tokens ?? [])].sort(
    (a, b) => ORDER[a.category] - ORDER[b.category] || a.name.localeCompare(b.name)
  );
}

/** A token with no actor cannot be a combatant. */
export function canFight(token: SceneToken): boolean {
  return token.actorId !== null && token.actorId !== '';
}

/**
 * The ids ticked at the start: player characters and Hostile tokens that can fight. A hidden
 * Hostile one is left unticked, so a creature the players have not met is never pulled in.
 */
export function defaultTicks(rows: readonly SceneToken[]): Set<string> {
  return new Set(
    rows
      .filter(t => canFight(t) && (t.category === 'pc' || (t.category === 'enemy' && !t.hidden)))
      .map(t => t.tokenId)
  );
}

/** What a row says about its side: Hostile is the Foundry word for the enemies. */
export function sideWords(token: SceneToken): string {
  if (token.category === 'enemy') return 'Hostile';
  return token.category === 'pc' ? SIDE_LABEL.pc : 'Neutral or Friendly';
}

/** The tokens of a start that are not player characters: the ones that roll for initiative. */
export function npcTokenIds(rows: readonly SceneToken[], ticked: ReadonlySet<string>): Set<string> {
  return new Set(
    rows
      .filter(t => ticked.has(t.tokenId) && canFight(t) && t.category !== 'pc')
      .map(t => t.tokenId)
  );
}

/**
 * The ids of the combatants in `state` (get-combat-state) made from `tokenIds`, player characters
 * left out. Empty when the fight the bridge resolves is not the one just started (an older
 * encounter on another scene), so initiative is never rolled in the wrong fight.
 */
export function newNpcCombatantIds(state: unknown, tokenIds: ReadonlySet<string>): string[] {
  const list = (state as { combatants?: unknown } | null)?.combatants;
  if (!Array.isArray(list)) return [];
  const ids: string[] = [];
  for (const c of list as { id?: unknown; tokenId?: unknown; isPC?: unknown }[]) {
    if (
      typeof c?.id === 'string' &&
      typeof c.tokenId === 'string' &&
      tokenIds.has(c.tokenId) &&
      c.isPC !== true
    ) {
      ids.push(c.id);
    }
  }
  return ids;
}

/** The names of the ticked player characters, to ask each for initiative. */
export function pcNames(rows: readonly SceneToken[], ticked: ReadonlySet<string>): string[] {
  return rows
    .filter(t => ticked.has(t.tokenId) && canFight(t) && t.category === 'pc')
    .map(t => t.name);
}

/** request-player-rolls for one player character's initiative: a public roll, as at the table. */
export function initiativeRequestArgs(name: string): Record<string, unknown> {
  return {
    rollType: 'initiative',
    rollTarget: 'initiative',
    targetPlayer: name,
    isPublic: true,
    userConfirmedVisibility: true,
  };
}

/** The plan request for the ticked tokens, in the picker's order. */
export function startArgs(
  rows: readonly SceneToken[],
  ticked: ReadonlySet<string>,
  sceneId?: string
): { action: 'start'; tokenIds: string[]; sceneId?: string } {
  return {
    action: 'start',
    ...(sceneId ? { sceneId } : {}),
    tokenIds: rows.filter(t => ticked.has(t.tokenId) && canFight(t)).map(t => t.tokenId),
  };
}
