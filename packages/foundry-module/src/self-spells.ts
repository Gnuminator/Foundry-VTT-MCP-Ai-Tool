/**
 * Spells that only ever affect their caster put their effect on the caster when cast (I-203: a
 * player casts Shield and their AC goes up, with no Apply button and no GM click).
 *
 * The effect is created on the casting client the way the card's Apply button makes it: the same
 * source key, so pressing Apply afterwards refreshes this effect instead of adding a second +5.
 * Refunding the card's cost takes the effect away again. When it ends is the spell's own effect
 * (dnd5e: until the start of the caster's next turn).
 *
 * Matched on the spell's identifier, never on the name alone: an item called Shield is untouched.
 */
import { MODULE_ID } from './constants.js';

const SELF_APPLIED_SPELLS: ReadonlySet<string> = new Set(['shield']);
const TURN_EXPIRIES: ReadonlySet<string> = new Set([
  'sourceStart',
  'sourceEnd',
  'targetStart',
  'targetEnd',
]);

interface EffectLike {
  id: string;
  uuid: string;
  inCompendium?: boolean;
  duration?: { expiry?: string | null };
  _stats?: Record<string, unknown>;
  system?: { origin?: { message?: string | null } };
  toObject: () => Record<string, unknown>;
  update: (changes: Record<string, unknown>) => Promise<unknown>;
  constructor: { getEffectStart?: () => unknown };
}

interface ActorLike {
  isOwner?: boolean;
  effects: Iterable<EffectLike>;
  createEmbeddedDocuments: (type: string, data: Record<string, unknown>[]) => Promise<unknown>;
  deleteEmbeddedDocuments: (type: string, ids: string[]) => Promise<unknown>;
}

interface SpellActivityLike {
  uuid?: string;
  type?: string;
  actor?: ActorLike | null;
  item?: { type?: string; system?: { identifier?: string } } | null;
  applicableEffects?: Array<{ _id?: string; getEffect: () => Promise<EffectLike | null> }> | null;
}

interface CardLike {
  uuid?: string;
  system?: { deltas?: unknown; level?: number; scaling?: number };
  getAssociatedActivity?: () => SpellActivityLike | null | undefined;
}

interface UsageResultsLike {
  message?: CardLike | null;
}

export function isSelfAppliedSpell(activity: SpellActivityLike | null | undefined): boolean {
  const item = activity?.item;
  return (
    activity?.type === 'utility' &&
    item?.type === 'spell' &&
    SELF_APPLIED_SPELLS.has(item.system?.identifier ?? '')
  );
}

/** Put the spell's effects on its caster. Returns how many effects were made or refreshed. */
export async function applyToCaster(
  activity: SpellActivityLike,
  results?: UsageResultsLike
): Promise<number> {
  const actor = activity.actor;
  if (!isSelfAppliedSpell(activity) || !actor?.isOwner) return 0;
  const card = results?.message;
  let count = 0;
  for (const entry of activity.applicableEffects ?? []) {
    const effect = await entry.getEffect();
    if (!effect) continue;
    const sourceKey = effect.inCompendium ? 'compendiumSource' : 'duplicateSource';
    const origin = { activity: activity.uuid, message: card?.uuid, profile: entry._id };
    const flags = {
      dnd5e: { scaling: card?.system?.scaling, spellLevel: card?.system?.level },
    };
    // Without a "start of the caster's turn" expiry (the old SRD copy counts a round from whoever
    // was acting), count from the caster's next turn.
    const expiry = effect.duration?.expiry ?? '';
    const duration = TURN_EXPIRIES.has(expiry) ? {} : { expiry: 'sourceStart', value: null };
    const start = effect.constructor.getEffectStart?.();
    const existing = [...actor.effects].find(e => e._stats?.[sourceKey] === effect.uuid);
    if (existing) {
      await existing.update({
        disabled: false,
        duration: { expired: false, ...duration },
        start,
        system: { origin },
        flags,
      });
    } else {
      const data = effect.toObject();
      await actor.createEmbeddedDocuments('ActiveEffect', [
        {
          ...data,
          disabled: false,
          transfer: false,
          duration: { ...(data.duration as object), ...duration },
          system: { ...(data.system as object), origin },
          flags: {
            ...(data.flags as object),
            dnd5e: { ...(data.flags as { dnd5e?: object } | undefined)?.dnd5e, ...flags.dnd5e },
          },
          _stats: {
            [sourceKey]: effect.uuid,
            [effect.inCompendium ? 'duplicateSource' : 'compendiumSource']: null,
          },
        },
      ]);
    }
    count += 1;
  }
  return count;
}

/** The card's cost was given back: take away the effects that came from this card. */
export async function removeRefunded(
  message: CardLike,
  changes: { system?: Record<string, unknown> } | undefined
): Promise<number> {
  const system = changes?.system;
  if (!system || !('deltas' in system) || message.system?.deltas || !message.uuid) return 0;
  const activity = message.getAssociatedActivity?.();
  const actor = activity?.actor;
  if (!isSelfAppliedSpell(activity) || !actor?.isOwner) return 0;
  const ids = [...actor.effects]
    .filter(e => e.system?.origin?.message === message.uuid)
    .map(e => e.id);
  if (ids.length) await actor.deleteEmbeddedDocuments('ActiveEffect', ids);
  return ids.length;
}

/** Register the hooks on this client (any role: the casting client makes the effect). */
export function installSelfSpells(): void {
  const warn = (what: string, error: unknown): void => {
    console.warn(`[${MODULE_ID}] ${what}:`, error);
  };
  Hooks.on('dnd5e.postUseActivity', (activity: unknown, _config: unknown, results: unknown) => {
    void applyToCaster(activity as SpellActivityLike, results as UsageResultsLike).catch(error =>
      warn("Could not put a spell's effect on its caster", error)
    );
  });
  Hooks.on(
    'updateChatMessage',
    (message: unknown, changes: unknown, _options: unknown, userId: unknown) => {
      // Only the client that pressed Refund removes the effect, so it is removed once.
      if (userId !== game.user?.id) return;
      void removeRefunded(
        message as CardLike,
        changes as { system?: Record<string, unknown> }
      ).catch(error => warn('Could not remove a refunded spell effect', error));
    }
  );
}
