/**
 * Telling practice apart from the game (idea 2.14, I-193): the play log drops what comes from a
 * practice scene, actor or token, so it never reaches fight stats.
 */
import { asRecord } from '@gnuminator/shared/browser';

import { MODULE_ID } from './constants.js';

/**
 * A document that carries `flags.<module>.practice`, or sits under one that does. A combat also
 * counts when one of its combatants does: Foundry's own crossed swords and "+" make an encounter
 * with no scene.
 */
export function hasPracticeFlag(value: unknown, depth = 0): boolean {
  const doc = asRecord(value);
  if (!doc || depth > 3) return false;
  if (asRecord(asRecord(doc.flags)?.[MODULE_ID])?.practice === true) return true;
  const contents = asRecord(doc.combatants)?.contents;
  const members = Array.isArray(contents)
    ? contents.flatMap(c => [asRecord(c)?.token, asRecord(c)?.actor])
    : [];
  return [doc.parent, doc.actor, doc.token, doc.scene, ...members].some(next =>
    hasPracticeFlag(next, depth + 1)
  );
}

/** A hook argument from practice: a practice document, or a chat message spoken by one. */
export function isPractice(value: unknown): boolean {
  if (hasPracticeFlag(value)) return true;
  const speaker = asRecord(asRecord(value)?.speaker);
  if (!speaker) return false;
  const { scene, actor } = speaker;
  if (typeof scene === 'string' && hasPracticeFlag(game.scenes.get(scene))) return true;
  return typeof actor === 'string' && hasPracticeFlag(game.actors.get(actor));
}
