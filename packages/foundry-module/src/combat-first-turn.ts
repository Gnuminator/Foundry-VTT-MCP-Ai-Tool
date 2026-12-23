/**
 * A planned fight (plan-combat-change start) is created already begun, at round 1, turn 0, before
 * anyone has initiative. Foundry keeps the turn on the same combatant when initiative arrives, so
 * the turn stayed on whoever sorted first by id and everyone rolling higher never acted in round 1.
 *
 * While the start is open (nobody has advanced), every initiative change puts the turn back on the
 * top of the order. The `preUpdateCombatant` hook runs on whichever client writes it (our tools,
 * the combat tracker, a player's own roll) and sets the `combatTurn` operation option, which the
 * server saves with the Combat. The active GM closes the start on the first real turn or round
 * change, so a late roll after that never moves the turn back.
 */
import { MODULE_ID } from './constants.js';

/** `flags.<module id>.firstTurnOpen`, set by the start plan's create op. */
export const FIRST_TURN_FLAG = 'firstTurnOpen';

interface CombatLike {
  round?: number;
  turn?: number | null;
  combatants?: Iterable<{ initiative?: number | null }>;
  flags?: Record<string, Record<string, unknown> | undefined>;
  update?(data: Record<string, unknown>): Promise<unknown>;
}

function startIsOpen(combat: CombatLike | null | undefined): boolean {
  return combat?.flags?.[MODULE_ID]?.[FIRST_TURN_FLAG] === true;
}

/** Whether the turn still follows the top of the order (a planned start nobody has advanced). */
export function firstTurnFollowsTop(combat: unknown): boolean {
  const doc = combat as CombatLike | null | undefined;
  if (!startIsOpen(doc) || doc?.round !== 1) return false;
  // The turn itself too: with no active GM open when somebody advanced, the flag is still set.
  // Before any initiative the index can move off 0 (added or reset combatants).
  return (
    (doc.turn ?? 0) === 0 ||
    Array.from(doc.combatants ?? []).every(c => (c.initiative ?? null) === null)
  );
}

/** preUpdateCombatant: keep the turn on the top of the order while the start is open. */
export function holdFirstTurn(combatant: unknown, changes: unknown, options: unknown): void {
  if ((changes as { initiative?: unknown } | null)?.initiative === undefined) return;
  const combat = (combatant as { parent?: CombatLike | null } | null)?.parent;
  if (!firstTurnFollowsTop(combat)) return;
  const operation = options as { combatTurn?: number; turnEvents?: boolean };
  operation.combatTurn = 0;
  // As Foundry does for an initiative change: nobody's turn starts or ends.
  operation.turnEvents = false;
}

/** updateCombat: the first real turn or round change closes the open start. */
export async function closeFirstTurn(combat: unknown, changed: unknown): Promise<void> {
  const change = changed as { turn?: unknown; round?: unknown; combatants?: unknown } | null;
  // Resetting all initiative rewrites the combatants and the turn: nobody has advanced.
  if (!change || change.combatants !== undefined) return;
  if (change.turn === undefined && change.round === undefined) return;
  const doc = combat as CombatLike;
  if (!startIsOpen(doc)) return;
  // Players may only write turn and round, so the active GM writes the flag.
  if ((game.user as { isActiveGM?: boolean } | null)?.isActiveGM !== true) return;
  await doc.update?.({ [`flags.${MODULE_ID}.${FIRST_TURN_FLAG}`]: false });
}

/** Register both hooks. Every client needs them: players roll their own initiative. */
export function installFirstTurnHooks(): void {
  Hooks.on('preUpdateCombatant', (combatant: unknown, changes: unknown, options: unknown) => {
    holdFirstTurn(combatant, changes, options);
  });
  Hooks.on('updateCombat', (combat: unknown, changed: unknown) => {
    void closeFirstTurn(combat, changed).catch(error => {
      console.warn(`[${MODULE_ID}] Could not close the fight's first turn:`, error);
    });
  });
}
