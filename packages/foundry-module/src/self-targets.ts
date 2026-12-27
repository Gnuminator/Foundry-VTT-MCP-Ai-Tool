/**
 * A Self feature's chat card records its user's own token as the target (trouble 11 of the first
 * online night: Rage was applied to the monster the player had targeted).
 *
 * dnd5e 6 fills a card's target list with whatever the user had targeted when they used the item,
 * whatever the activity says. The card's Apply button (effects, temp HP) then acts on that list, so
 * "target: Self" did not keep a Rage, Shield or False Life on its user. This runs before the message
 * is stored, on the creating client, and only for utility and heal activities that affect Self:
 * an attack or save activity can inherit Self from its item (Alter Self's claws) and still hits
 * other creatures.
 */
import { MODULE_ID } from './constants.js';

const CARD_TYPES = new Set(['usage', 'damage', 'healing']);
const ACTIVITY_TYPES = new Set(['utility', 'heal']);

interface ActorLike {
  uuid: string;
  name?: string;
  img?: string;
  statuses?: ReadonlySet<string>;
  system?: { attributes?: { ac?: { value?: number } } };
  getActiveTokens?: () => { document?: TokenLike }[];
  token?: TokenLike | null;
}

interface TokenLike {
  uuid: string;
  name?: string;
  texture?: { src?: string };
  actor?: ActorLike | null;
}

interface SelfMessageLike {
  type?: string;
  speaker?: { scene?: string | null; token?: string | null };
  getAssociatedActivity?: () =>
    | { type?: string; target?: { affects?: { type?: string } }; actor?: ActorLike | null }
    | null
    | undefined;
  updateSource: (changes: Record<string, unknown>) => unknown;
}

type ScenesLike = {
  get: (id: string) => { tokens?: { get: (id: string) => TokenLike | undefined } } | undefined;
};

/** The user's own token: the speaker's, else the actor's own or first on the viewed scene. */
function ownToken(
  message: SelfMessageLike,
  actor: ActorLike,
  scenes: ScenesLike | undefined
): TokenLike | undefined {
  const { scene, token } = message.speaker ?? {};
  const spoken = scene && token ? scenes?.get(scene)?.tokens?.get(token) : undefined;
  if (spoken?.actor?.uuid === actor.uuid) return spoken;
  return actor.token ?? actor.getActiveTokens?.()[0]?.document;
}

/** The stored form of one target, as dnd5e's `TargetsField` writes it. */
export function selfDescriptor(actor: ActorLike, token?: TokenLike): Record<string, unknown> {
  const ac = actor.statuses?.has('coverTotal') ? null : actor.system?.attributes?.ac?.value;
  return {
    actor: actor.uuid,
    ac: ac ?? null,
    img: token?.texture?.src ?? actor.img,
    name: token?.name ?? actor.name,
    ...(token ? { token: token.uuid } : {}),
  };
}

/** Point a Self activity's card at its user. Returns false when the message is not one. */
export function targetSelf(message: SelfMessageLike, scenes: ScenesLike | undefined): boolean {
  if (!CARD_TYPES.has(message.type ?? '')) return false;
  const activity = message.getAssociatedActivity?.();
  if (!ACTIVITY_TYPES.has(activity?.type ?? '')) return false;
  if (activity?.target?.affects?.type !== 'self' || !activity.actor) return false;
  const token = ownToken(message, activity.actor, scenes);
  message.updateSource({ 'system.targets': [selfDescriptor(activity.actor, token)] });
  return true;
}

/** Register the hook on this client (any role: the creating client writes the message). */
export function installSelfTargets(): void {
  Hooks.on('preCreateChatMessage', (message: unknown) => {
    try {
      targetSelf(message as SelfMessageLike, (game as unknown as { scenes?: ScenesLike }).scenes);
    } catch (error) {
      console.warn(`[${MODULE_ID}] Could not set a Self feature's target:`, error);
    }
  });
}
