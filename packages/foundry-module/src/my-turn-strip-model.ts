/**
 * The player's own "my turn" strip (I-201), pure part: what the player's client knows about its
 * character's action, bonus action and reaction, and when ending a turn should ask first.
 *
 * The client keeps its own count from dnd5e's usage chat cards (see `spent-actions.ts`, whose
 * ledger runs on GM clients only). It starts fresh when the character's own turn begins, which is
 * also when the reaction comes back, and it only ever moves forward by round, so a GM stepping
 * the fight back does not hand the player a new action. Only uses made through Foundry are seen:
 * Dodge, Help and anything said aloud stay invisible, which is why the question can be answered.
 */

type Slot = 'action' | 'bonus' | 'reaction';

interface StripUse {
  activation: Slot;
  /** The usage card: deleting it takes the use back out. */
  messageId: string | null;
}

export interface ActorTurn {
  /** The last round this actor's turn was seen to begin. */
  round: number;
  uses: StripUse[];
}

export interface StripState {
  combatId: string | null;
  actors: Record<string, ActorTurn>;
}

export const emptyState = (combatId: string | null = null): StripState => ({
  combatId,
  actors: {},
});

/** A new combat drops everything the old one counted. */
export function forCombat(state: StripState, combatId: string | null): StripState {
  return state.combatId === combatId ? state : emptyState(combatId);
}

/** The actor's turn is running in `round`: reset the count the first time that round is seen. */
export function beginTurn(state: StripState, actorId: string, round: number): void {
  const entry = state.actors[actorId];
  if (!entry) state.actors[actorId] = { round, uses: [] };
  else if (round > entry.round) state.actors[actorId] = { round, uses: [] };
}

export function addUse(state: StripState, actorId: string, use: StripUse): void {
  const entry = (state.actors[actorId] ??= { round: 0, uses: [] });
  if (use.messageId && entry.uses.some(u => u.messageId === use.messageId)) return;
  entry.uses.push(use);
}

export function removeMessage(state: StripState, messageId: string): void {
  for (const entry of Object.values(state.actors)) {
    entry.uses = entry.uses.filter(u => u.messageId !== messageId);
  }
}

export function spentOf(state: StripState, actorId: string): Record<Slot, boolean> {
  const uses = state.actors[actorId]?.uses ?? [];
  const has = (slot: Slot): boolean => uses.some(u => u.activation === slot);
  return { action: has('action'), bonus: has('bonus'), reaction: has('reaction') };
}

export function isSlot(activation: string): activation is Slot {
  return activation === 'action' || activation === 'bonus' || activation === 'reaction';
}

const CANNOT_ACT = [
  'dead',
  'incapacitated',
  'paralyzed',
  'petrified',
  'sleeping',
  'stunned',
  'unconscious',
];

/** False at 0 hit points or under a condition that takes actions away: nothing to ask about. */
export function canAct(actor: unknown): boolean {
  const a = actor as {
    statuses?: { has(id: string): boolean };
    system?: { attributes?: { hp?: { value?: unknown } } };
  } | null;
  const hp = a?.system?.attributes?.hp?.value;
  if (typeof hp === 'number' && hp <= 0) return false;
  return !CANNOT_ACT.some(id => a?.statuses?.has(id));
}
