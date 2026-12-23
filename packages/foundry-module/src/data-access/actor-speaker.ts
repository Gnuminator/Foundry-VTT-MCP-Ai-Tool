/**
 * Who a chat line or a roll is from, as players read it.
 *
 * Foundry's `getSpeaker({ actor })` puts the ACTOR's name on the message, also when the token on
 * the scene is named differently (a creature type behind a named character). An NPC therefore
 * speaks as its token on the scene players are on. Chat has no undo, so when the name players know
 * cannot be told apart, the call is refused.
 */

import { playerScene } from '../viewed-scene.js';

/** The token fields a speaker needs. */
interface SpeakerToken {
  id: string;
  name: string;
  actorId?: string | null;
  hidden?: boolean;
  parent?: { id?: string | null } | null;
}

interface SpeakerScene {
  id: string;
  tokens: { contents: SpeakerToken[] };
}

/** How many names a refusal lists. */
const LIST_LIMIT = 10;

function playersScene(): SpeakerScene | undefined {
  return playerScene(game.scenes);
}

function matchToken(tokens: SpeakerToken[], identifier: string): SpeakerToken | undefined {
  const lower = identifier.toLowerCase();
  return tokens.find(t => t.id === identifier) ?? tokens.find(t => t.name?.toLowerCase() === lower);
}

/** The token with this id or exact name (any case) on the scene players are on. */
export function findPlayerSceneToken(
  identifier: string
): { id: string; name: string; actorId?: string | null } | undefined {
  return matchToken(playersScene()?.tokens.contents ?? [], identifier);
}

function speakAs(
  actor: Actor,
  alias: string,
  sceneId: string | null,
  tokenId: string | null
): ChatSpeakerData {
  return { scene: sceneId, actor: actor.id, token: tokenId, alias };
}

function shortList(entries: string[]): string {
  const more = entries.length > LIST_LIMIT ? `, ...(+${entries.length - LIST_LIMIT} more)` : '';
  return `${entries.slice(0, LIST_LIMIT).join(', ')}${more}`;
}

/**
 * The speaker for a message players may see. A player character keeps its own name. An NPC speaks
 * as `pick` (a token name or id) when it names one of its tokens, else as the token it was
 * resolved from (an unlinked token's actor), else as its token on the players' scene. Without a
 * token there, the actor name is used only when no token of this actor is named otherwise.
 *
 * Throws when the name is not clear. Call it BEFORE anything is rolled or spent. Messages only
 * the GM reads do not need it.
 */
export function actorSpeaker(actor: Actor, pick?: string | null): ChatSpeakerData {
  if (actor.type === 'character' && actor.hasPlayerOwner) {
    return ChatMessage.getSpeaker({ actor });
  }

  const scene = playersScene();
  const here = (scene?.tokens.contents ?? []).filter(t => t.actorId === actor.id);
  const picked = pick ? matchToken(here, pick) : undefined;
  if (scene && picked) return speakAs(actor, picked.name, scene.id, picked.id);

  const own = actor as unknown as { isToken?: boolean; token?: SpeakerToken | null };
  if (own.isToken && own.token) {
    return speakAs(actor, own.token.name, own.token.parent?.id ?? null, own.token.id);
  }

  const first = here[0];
  if (scene && first) {
    if (new Set(here.map(t => t.name)).size > 1) {
      const listed = here.map(t => `"${t.name}" (${t.id}${t.hidden ? ', hidden' : ''})`);
      throw new Error(
        `"${actor.name}" has tokens with different names on the scene players are on: ${shortList(listed)}. Nothing was posted. Pass the token's name or id as the speaker name (speakerActorName).`
      );
    }
    return speakAs(actor, first.name, scene.id, first.id);
  }

  // No token where the players are: a token elsewhere, or the prototype, may carry another name.
  const scenes = (game.scenes?.contents ?? []) as unknown as SpeakerScene[];
  const prototype = (actor as unknown as { prototypeToken?: { name?: string } }).prototypeToken;
  // The actor's own name is never a pick here: the caller also identifies the actor by it.
  const otherNames = [
    ...new Set(
      [
        prototype?.name,
        ...scenes.flatMap(s =>
          s.tokens.contents.filter(t => t.actorId === actor.id).map(t => t.name)
        ),
      ].filter((n): n is string => Boolean(n) && n !== actor.name)
    ),
  ];
  const chosen = pick ? otherNames.find(n => n.toLowerCase() === pick.toLowerCase()) : undefined;
  if (chosen) return speakAs(actor, chosen, scene?.id ?? null, null);
  if (otherNames.length > 0) {
    throw new Error(
      `"${actor.name}" has no token on the scene players are on, and its token is named differently elsewhere: ${shortList(otherNames.map(n => `"${n}"`))}. Nothing was posted. Place the token on the active scene to make its name usable, or pass speakerActorId "${actor.id}" with one of the listed names as speakerActorName.`
    );
  }
  return speakAs(actor, actor.name, scene?.id ?? null, null);
}
