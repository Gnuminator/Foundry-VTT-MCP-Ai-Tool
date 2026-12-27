/**
 * Changing a user's role through a guarded write (D-135 part 3, "god-mode for setup"). Everything
 * else about a User (permissions, password) stays refused (`table-viewer-user.ts`). A role may be
 * changed only when:
 *
 * - the write comes from the "foundry-setup" feature, or from the undo or rollback of one,
 * - the new role is None, Player, Trusted Player or Assistant GM: the AI Tool never makes a
 *   Gamemaster and never touches one (so an undo never has to restore a GM either),
 * - the user is not the one the bridge runs as.
 *
 * The values are mirrored from `shared/src/foundry-setup.ts` (the browser cannot resolve
 * `@gnuminator/shared`) and pinned by `user-role.test.ts`.
 */
import { SETUP_FEATURE_ID } from './data-access/virtual-targets.js';
import { MODULE_ID } from './constants.js';
import {
  TABLE_VIEWER_FLAG,
  TABLE_VIEWER_ROLE,
  assertUserUpdateAllowed,
  isTableViewerUser,
} from './table-viewer-user.js';

/** Roles a plan may give or take: `CONST.USER_ROLES` names to numbers, without Gamemaster. */
export const SETTABLE_USER_ROLES: Record<string, number> = {
  NONE: 0,
  PLAYER: 1,
  TRUSTED: 2,
  ASSISTANT: 3,
};

const ROLE_FEATURES = new Set([SETUP_FEATURE_ID, 'change-undo', 'rollback']);

interface UserLike {
  id?: string;
  name?: string;
  role?: number;
  isGM?: boolean;
}

/** The role number in a set of changes, or undefined when it does not change the role. */
function newRole(changes: Record<string, unknown>): unknown {
  return changes.role;
}

/**
 * Throws unless `role` in `changes` is one a plan may set on this user. Called at plan time (no
 * feature) and again at apply (with the feature).
 */
export function assertUserRoleChange(
  user: UserLike,
  changes: Record<string, unknown>,
  feature?: string
): void {
  if (!('role' in changes)) return;
  if (feature !== undefined && !ROLE_FEATURES.has(feature)) {
    throw new Error(
      `A User's role is only changed by the "${SETUP_FEATURE_ID}" feature (got "${feature}")`
    );
  }
  const role = newRole(changes);
  if (typeof role !== 'number' || !Number.isInteger(role) || role < 0 || role > 3) {
    throw new Error('A role plan may only set None, Player, Trusted Player or Assistant GM');
  }
  if (role > TABLE_VIEWER_ROLE && isTableViewerUser(user)) {
    throw new Error(
      `${user.name ?? 'This user'} is the shared table viewer login (no password); it stays at Player or below`
    );
  }
  // No switch check here: an undo of a role lowering always works, on both undo routes. A redo
  // is gated by the server (`requireRedoSwitches`) on both routes.
  // `isGM` is true for an Assistant GM too (role 3), which a plan may change.
  if (typeof user.role === 'number' && user.role > 3) {
    throw new Error(
      `${user.name ?? 'This user'} is a Gamemaster; the AI Tool does not change them`
    );
  }
  const self = (game as unknown as { user?: { id?: string } }).user?.id;
  if (self !== undefined && user.id === self) {
    throw new Error('The user the bridge runs as cannot have its role changed by a plan');
  }
}

interface ActorLike {
  id?: string;
  name?: string;
  type?: string;
  ownership?: Record<string, number>;
}

/**
 * Whether the user can open the actor (Observer or better). An Assistant GM (role 3) opens every
 * actor in Foundry without an ownership entry.
 */
export function canOpenActor(actor: ActorLike, user: UserLike): boolean {
  if ((user.role ?? 0) >= 3) return true;
  return (actor.ownership?.[user.id ?? ''] ?? actor.ownership?.default ?? 0) >= 2;
}

/**
 * Throws unless `character` in `changes` is one a plan may set on this user (their assigned player
 * character, or null). A Gamemaster and the bridge user are never changed, and the value is an actor
 * id or null. Only a new change (the setup feature in `apply` mode) also needs a player character
 * the user can open and nobody else has: an undo, redo or rollback puts an earlier value back
 * whatever it was, and the plan-time probe (no feature) is also how those are snapshotted.
 */
function assertUserCharacterChange(
  user: UserLike,
  changes: Record<string, unknown>,
  feature?: string,
  mode?: 'apply' | 'undo'
): void {
  if (!('character' in changes)) return;
  if (feature !== undefined && !ROLE_FEATURES.has(feature)) {
    throw new Error(
      `A User's character is only changed by the "${SETUP_FEATURE_ID}" feature (got "${feature}")`
    );
  }
  if (typeof user.role === 'number' && user.role > 3) {
    throw new Error(
      `${user.name ?? 'This user'} is a Gamemaster; the AI Tool does not change them`
    );
  }
  const g = game as unknown as {
    user?: { id?: string };
    actors?: { get(id: string): ActorLike | undefined };
    users?: Iterable<{ id?: string; name?: string; character?: { id?: string } | null }>;
  };
  if (g.user?.id !== undefined && user.id === g.user.id) {
    throw new Error('The user the bridge runs as cannot have its character changed by a plan');
  }
  const character = changes.character;
  if (character === null) return;
  if (typeof character !== 'string') {
    throw new Error("A User's character is an actor id or null");
  }
  if (feature !== SETUP_FEATURE_ID || mode !== 'apply') return;
  const actor = g.actors?.get(character);
  if (actor?.type !== 'character') {
    throw new Error('Only a player character of this world can be assigned to a user');
  }
  if (!canOpenActor(actor, user)) {
    throw new Error(
      `${user.name ?? 'This user'} cannot open ${actor.name ?? 'that character'}: give them ownership first`
    );
  }
  const holder = [...(g.users ?? [])].find(u => u.id !== user.id && u.character?.id === character);
  if (holder) {
    throw new Error(
      `${actor.name ?? 'That character'} is already ${holder.name ?? 'another user'}'s`
    );
  }
}

/** The plan-time check of a user update: its role and its character. */
export function assertUserPlan(user: UserLike, changes: Record<string, unknown>): void {
  assertUserRoleChange(user, changes);
  assertUserCharacterChange(user, changes);
}

/**
 * The User-update check of a guarded write: a role or character change passes when the rules above
 * hold; every other refusal of `assertUserUpdateAllowed` (permissions, password) stays.
 */
export function assertUserUpdate(
  user: UserLike,
  changePaths: readonly string[],
  unsetPaths: readonly string[],
  changes: Record<string, unknown>,
  feature: string,
  mode: 'apply' | 'undo' = 'apply'
): void {
  const roleChange = changePaths.includes('role');
  if (roleChange) assertUserRoleChange(user, changes, feature);
  if (unsetPaths.some(path => path.replace(/^[-=]=/, '').split('.')[0] === 'role')) {
    throw new Error("A User's role cannot be unset");
  }
  // `character` is only ever written whole: no "-=", "==", sub-path or unset.
  const touchesCharacter = [...changePaths, ...unsetPaths].filter(
    path => path.replace(/^[-=]=/, '').split('.')[0] === 'character'
  );
  if (touchesCharacter.some(path => path !== 'character' || unsetPaths.includes(path))) {
    throw new Error("A User's character can only be set to an actor id or null");
  }
  if (touchesCharacter.length > 0) assertUserCharacterChange(user, changes, feature, mode);
  // The table viewer flag is what caps the shared login at Player: it cannot be changed or removed
  // first and the role raised in a second step.
  if (isTableViewerUser(user)) {
    const flagRoot = `flags.${MODULE_ID}`;
    const touchesFlag = [...changePaths, ...unsetPaths]
      // Foundry reads "==" and "-=" on any segment of an update path: strip them everywhere.
      .map(path => path.replace(/(^|\.)[-=]=/g, '$1'))
      .some(
        path =>
          path === 'flags' ||
          path === flagRoot ||
          path === `${flagRoot}.${TABLE_VIEWER_FLAG}` ||
          path.startsWith(`${flagRoot}.${TABLE_VIEWER_FLAG}.`)
      );
    if (touchesFlag) {
      throw new Error(
        `${user.name ?? 'This user'} is the shared table viewer login; its table viewer flag cannot be changed through a guarded write`
      );
    }
  }
  assertUserUpdateAllowed(
    changePaths.filter(path => path !== 'role'),
    unsetPaths
  );
}
