// The live strip's words and small rules (item live-strip-component): numbered duplicate names, how
// a creature at 0 hit points reads, the pick bar's label and the condition plan, the End combat
// question, the Undo button's label. Pure; components/LiveStrip.tsx draws it and sends nothing from
// here.
import { createContext } from 'react';

import type { AiChange } from './changes';
import { metaText } from './combat';
import type { Combatant, CombatState } from './combat';

/** False where the page has its own Undo (live screen A's header): the strip then leaves its own out. */
export const StripUndoContext = createContext(true);

/**
 * The names the strip shows, by combatant id: a name two or more creatures share gets a number in
 * the bridge's order ("Bandit 1", "Bandit 2"); a name that is alone stays as it is. Names the world
 * already numbered are unique and so unchanged.
 */
export function displayNames(combatants: readonly Combatant[]): Map<string, string> {
  const counts = new Map<string, number>();
  for (const c of combatants) counts.set(c.name, (counts.get(c.name) ?? 0) + 1);
  const seen = new Map<string, number>();
  const names = new Map<string, string>();
  for (const c of combatants) {
    if ((counts.get(c.name) ?? 0) < 2) {
      names.set(c.id, c.name);
      continue;
    }
    const n = (seen.get(c.name) ?? 0) + 1;
    seen.set(c.name, n);
    names.set(c.id, `${c.name} ${n}`);
  }
  return names;
}

/** "dead" for a creature at 0 hit points, "down, death saves" for a player character; else null. */
export function downWords(c: Pick<Combatant, 'hp' | 'defeated' | 'isPC'>): string | null {
  if (c.hp.value > 0 && !c.defeated) return null;
  return c.isPC ? 'down, death saves' : 'dead';
}

/** The pick bar's line: "pick a creature" when nobody is picked, else who. */
export function pickText(names: readonly string[]): string {
  if (names.length === 0) return 'pick a creature';
  if (names.length <= 2) return names.join(' and ');
  return `${names.length} creatures`;
}

/** The one line a map selection shows: "Mimic selected", or "3 selected". */
export function quietText(names: readonly string[]): string {
  return `${names.length === 1 ? names[0] : names.length} selected`;
}

/** The button that opens a map selection's controls: "Act on Mimic", or "Act on 3". */
export function actLabel(names: readonly string[]): string {
  return `Act on ${names.length === 1 ? names[0] : names.length}`;
}

/**
 * The combat strip's confirm question for a condition: "Set prone on Brannoc and Mira? Undo stays
 * in Recent Changes." The names are worded as the pick bar words them.
 */
export function conditionQuestion(condition: string, names: readonly string[]): string {
  return `Set ${condition} on ${pickText(names)}? Undo stays in Recent Changes.`;
}

/** The conditions the chips offer, most used first (dnd5e's own names). */
export const CONDITIONS = [
  'prone',
  'poisoned',
  'frightened',
  'restrained',
  'stunned',
  'blinded',
  'charmed',
  'grappled',
  'incapacitated',
  'invisible',
  'paralyzed',
  'unconscious',
] as const;

/**
 * The plan-actor-change arguments that put a condition on the picked tokens: on, with no duration
 * unless `rounds` is given.
 */
export function conditionArgs(
  targets: string[],
  condition: string,
  rounds?: number
): Record<string, unknown> {
  const args = { action: 'condition', targets, condition, active: true };
  return rounds === undefined ? args : { ...args, rounds };
}

/** The plan-actor-change arguments that take a condition off one creature (`active: false`). */
export function removeConditionArgs(target: string, condition: string): Record<string, unknown> {
  return { action: 'condition', targets: [target], condition, active: false };
}

/** A condition chip's tooltip: it removes the condition, and for an ended one it says why it is still there. */
export function chipTitle(name: string, left: unknown): string {
  return typeof left === 'number' && left <= 0
    ? `Time is up. Click to take ${name} off.`
    : `Click to take ${name} off.`;
}

/** The header's line: "Round 3 · Wolf 2's turn", or the plain round line when nobody has the turn. */
export function turnText(combat: CombatState, names: ReadonlyMap<string, string>): string {
  const now = combat.combatants.find(c => c.isCurrentTurn);
  if (!now) return metaText(combat);
  return `Round ${combat.round} · ${names.get(now.id) ?? now.name}'s turn`;
}

/**
 * A condition chip's words: the name, and for a timed one the rounds left ("Prone, 1 round") or
 * "ended" once its time is up. `left` is what the module sent for that name (nothing: untimed).
 */
export function chipText(name: string, left: unknown): string {
  if (typeof left !== 'number') return name;
  if (left <= 0) return `${name}, ended`;
  return `${name}, ${left} ${left === 1 ? 'round' : 'rounds'}`;
}

/**
 * The End combat question, from the plan's own words (it names the scene and the round, never an
 * id) and the plan's warning about what Undo does not bring back.
 */
export function endQuestion(summary: string | null, warning: string | null): string {
  const head = summary ? `${summary}?` : 'End the fight?';
  return [head, 'Undo stays in Recent Changes.', warning].filter(Boolean).join(' ');
}

/**
 * The newest change, if the GM can undo it: not an undo entry, not already undone. Only the newest
 * counts: after an undo the button says "Nothing to undo" instead of reaching for an older change.
 */
export function lastUndoable(changes: readonly AiChange[]): AiChange | null {
  const newest = changes[0];
  return newest &&
    newest.mode !== 'undo' &&
    !newest.undoneBy &&
    newest.canUndo &&
    !refusedUndos.has(newest.changeId)
    ? newest
    : null;
}

/** Changes whose Undo the bridge refused as a conflict: the strip stops offering them. */
const refusedUndos = new Set<string>();

export function markUndoRefused(changeId: string): void {
  refusedUndos.add(changeId);
}

/** For tests. */
export function clearRefusedUndos(): void {
  refusedUndos.clear();
}

/** "Undo: Wolf 2: 12 fire damage": the button's words, cut so the header does not grow. */
export function undoLabel(change: Pick<AiChange, 'summary'> | null): string {
  if (!change) return 'Nothing to undo';
  const text = change.summary.trim();
  const short = text.length > 48 ? `${text.slice(0, 47).trimEnd()}…` : text;
  return short ? `Undo: ${short}` : 'Undo last change';
}
