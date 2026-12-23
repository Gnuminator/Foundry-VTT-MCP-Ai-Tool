import type { GetChatLogRequest, SendChatMessageRequest } from '@gnuminator/shared';
import * as shared from './shared.js';
import { actorSpeaker, findPlayerSceneToken } from './actor-speaker.js';
import { eventTracker, type ChatLogEntry } from '../session-events.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** The four optional filter dimensions accepted by `getChatLog`. */
interface ChatLogFilters {
  limit?: number;
  speakerName?: string;
  messageType?: string;
  sinceTimestamp?: string;
}

/** Numeric message-style constants, prefer CHAT_MESSAGE_STYLES (v11+), fall
 *  back to CHAT_MESSAGE_TYPES (v10). Defaults cover both. */
interface ChatMessageStyles {
  IC?: number;
  OOC?: number;
  EMOTE?: number;
  OTHER?: number;
  [key: string]: number | undefined;
}

// ---------------------------------------------------------------------------
// Private helpers
// ---------------------------------------------------------------------------

/** What `sendChatMessage` reports back. */
interface SendChatMessageResult {
  success: true;
  messageId: string | null;
  speaker: string | null;
  messageType: string;
  whisperedTo: string[];
  warning?: string;
}

/**
 * Resolve a speaker object for the chat message.
 *
 * An actor goes through {@link actorSpeaker}, so players read the token's name,
 * not the actor's. A message only the GM reads keeps Foundry's own lookup.
 * Without an actor (GM / world voice) we supply `{ alias: game.user?.name }`
 * so the current user's display name appears in chat, `getSpeaker` does NOT
 * accept a `user` key, only `{ scene, actor, token, alias }`.
 */
function resolveSpeaker(
  actor: Actor | null,
  pick: string | undefined,
  gmOnly: boolean
): ChatSpeakerData {
  if (!actor) return ChatMessage.getSpeaker({ alias: game.user?.name });
  return gmOnly ? ChatMessage.getSpeaker({ actor }) : actorSpeaker(actor, pick);
}

/**
 * The actor to speak as: by id, else by name. A token name or id on the scene players are on
 * comes before the actor lookup, so a token named unlike its actor can be picked. Null only when
 * no speaker was asked for; one that matches nothing throws, never posting as the GM instead.
 */
function resolveSpeakerActor(id: string | undefined, name: string | undefined): Actor | null {
  if (!id && !name) return null;
  const byId = id ? game.actors?.get(id) : undefined;
  if (byId) return byId;
  const token = name ? findPlayerSceneToken(name) : undefined;
  const byToken = token?.actorId ? game.actors?.get(token.actorId) : undefined;
  const actor = byToken ?? (name ? shared.findActorByIdentifier(name) : undefined);
  if (actor) return actor;
  throw new Error(
    `No speaker matches "${name || id}": no such actor, or token on the scene players are on. Nothing was posted. Leave the speaker out to post as the GM.`
  );
}

/**
 * Map a normalised message-type string to a Foundry style integer.
 *
 * Priority: CONST.CHAT_MESSAGE_STYLES (v11+) → CONST.CHAT_MESSAGE_TYPES (v10)
 * → hard-coded defaults so the mapping is never undefined.
 *
 * Defaults mirror Foundry's historical values:
 *   OTHER=0, OOC=1, IC=2, EMOTE=3
 */
function resolveStyle(type: string): number {
  const consts = CONST as unknown as {
    CHAT_MESSAGE_STYLES?: ChatMessageStyles;
    CHAT_MESSAGE_TYPES?: ChatMessageStyles;
  };
  let CMS: ChatMessageStyles = {};
  if (consts.CHAT_MESSAGE_STYLES) {
    CMS = consts.CHAT_MESSAGE_STYLES;
  } else if (consts.CHAT_MESSAGE_TYPES) {
    CMS = consts.CHAT_MESSAGE_TYPES;
  }

  switch (type) {
    case 'ooc':
      return CMS.OOC ?? 1;
    case 'emote':
      return CMS.EMOTE ?? 3;
    case 'whisper':
      return CMS.OTHER ?? 0;
    default:
      // 'ic' and any unknown type
      return CMS.IC ?? 2;
  }
}

/**
 * Resolve whisper target user ids from display names (case-insensitive).
 *
 * SAFETY CONTRACT: a "whisper" message must never become a public broadcast.
 * If no requested targets can be resolved to user ids, we fall back to all GM
 * user ids and signal the fallback via the returned `warning`. Callers must
 * include `warning` in the response when it is non-null.
 */
function resolveWhisperTargets(targets: string[]): { ids: string[]; warning: string | null } {
  const ids: string[] = [];

  for (const name of targets) {
    const user = game.users?.find(u => u.name?.toLowerCase() === String(name).toLowerCase());
    if (user?.id) ids.push(user.id);
  }

  if (ids.length === 0) {
    // No requested targets resolved, whisper to GM(s) to prevent public post.
    const gmIds = (game.users?.filter(u => u.isGM) ?? []).map(u => u.id).filter(Boolean);
    if (gmIds.length > 0) {
      return {
        ids: gmIds,
        warning:
          'No whisper targets resolved; message was whispered to the GM(s) to avoid posting it publicly.',
      };
    }

    // No GM user is registered either (a partial user list). An empty `whisper` array is a PUBLIC
    // message in every Foundry version, so whisper to the sending user instead: a whisper always
    // reaches its author. With no sender at all there is nobody to hold it, so refuse to post.
    const selfId = game.user?.id;
    if (!selfId) {
      throw new Error('Whisper has no recipient: no target, GM user or current user was found');
    }
    return {
      ids: [selfId],
      warning:
        'No whisper targets resolved and no GM user found; message was whispered to the sending user only to avoid posting it publicly.',
    };
  }

  return { ids, warning: null };
}

// ---------------------------------------------------------------------------
// Class
// ---------------------------------------------------------------------------

/**
 * Chat log read + chat message send domain, extracted from FoundryDataAccess.
 *
 * `getChatLog` reads the ring-buffer maintained by the EventTracker (it does
 * NOT query `game.messages` directly), forwarding only the filters that were
 * explicitly supplied, undefined keys are omitted from the filter object so
 * EventTracker can distinguish "no filter" from "filter to undefined".
 *
 * `sendChatMessage` is a thin orchestration layer: it resolves an optional
 * speaker actor, maps the caller-supplied message-type string to a Foundry
 * style integer, enforces the whisper-safety invariant, and delegates the
 * actual document creation to `ChatMessage.create`.
 */
export class ChatDataAccess {
  /**
   * Return the buffered chat log captured by the EventTracker, with filters.
   *
   * Only keys whose incoming value is not `undefined` are forwarded, this lets
   * EventTracker distinguish "caller did not mention limit" from "caller passed
   * limit: undefined".
   */
  async getChatLog(
    data: GetChatLogRequest
  ): Promise<{ success: true; count: number; messages: ChatLogEntry[] }> {
    shared.validateFoundryState();

    // Build the filters object by hand, omitting any key that is undefined.
    // Using an explicit conditional per key (rather than Object.entries) keeps
    // TypeScript happy with the typed intermediate.
    const filters: ChatLogFilters = {};
    if (data.limit !== undefined) filters.limit = data.limit;
    if (data.speakerName !== undefined) filters.speakerName = data.speakerName;
    if (data.messageType !== undefined) filters.messageType = data.messageType;
    if (data.sinceTimestamp !== undefined) filters.sinceTimestamp = data.sinceTimestamp;

    const messages = eventTracker.getChatLog(filters);
    return { success: true, count: messages.length, messages };
  }

  /**
   * Post a chat message as a specific actor (or the GM/world voice).
   *
   * Speaker resolution order:
   *   1. `speakerActorId` → `game.actors.get(id)`
   *   2. `speakerActorName` → a token name or id on the players' scene, else
   *      `shared.findActorByIdentifier(name)` (fuzzy match)
   *   3. Neither supplied → current user name as alias (world/GM voice). A speaker that was
   *      supplied but matches nothing is refused.
   *
   * An NPC speaks as its token on the players' scene ({@link actorSpeaker}); the call is
   * refused when that name is not clear.
   *
   * Whisper safety: if `messageType` is `'whisper'` but none of the requested
   * `whisperTargets` can be matched to a game user, the message is routed to
   * all GM users instead (or, with no GM user registered, to the sending user)
   * and a `warning` is included in the response. The message is NEVER posted
   * publicly when whisper semantics were requested.
   *
   * Foundry v14: the message is created with an explicit `whisper` id array (what core's own
   * `/w` command does), not a `messageMode`/`rollMode`, so it stays whispered. An unknown mode
   * name would fall back to the user's default (public) mode, which is why none is passed.
   */
  async sendChatMessage(data: SendChatMessageRequest): Promise<SendChatMessageResult> {
    shared.validateFoundryState();

    // Validate early, empty string is also invalid.
    if (!data.message || typeof data.message !== 'string') {
      throw new Error('message is required');
    }

    // --- Resolve speaker actor ---
    const actor = resolveSpeakerActor(data.speakerActorId, data.speakerActorName);

    // --- Normalize message type and derive Foundry style integer ---
    const type = (data.messageType || 'ic').toLowerCase();
    const style = resolveStyle(type);

    // Emotes wrap the content in italics; all other types pass through verbatim.
    const content = type === 'emote' ? `<em>${data.message}</em>` : data.message;

    // --- Whisper target resolution (only for whisper type) ---
    let warning: string | null = null;
    const whisper: string[] = [];

    if (type === 'whisper') {
      const targets = Array.isArray(data.whisperTargets) ? data.whisperTargets : [];
      const resolved = resolveWhisperTargets(targets);
      whisper.push(...resolved.ids);
      warning = resolved.warning;
    }

    // May refuse (an NPC whose public name is not clear), so it runs before anything is posted.
    const gmOnly = whisper.length > 0 && whisper.every(id => game.users?.get(id)?.isGM === true);
    const speaker = resolveSpeaker(actor, data.speakerActorName, gmOnly);

    // --- Create the ChatMessage document ---
    const messageData: Record<string, unknown> = { content, speaker, style };
    if (type === 'whisper') {
      // Never post a whisper without recipients (an empty array is public).
      if (whisper.length === 0) throw new Error('Refusing to post a whisper with no recipient');
      messageData.whisper = whisper;
    }

    const created = await ChatMessage.create(messageData);

    return {
      success: true,
      messageId: created?.id ?? null,
      speaker: speaker?.alias ?? null,
      messageType: type,
      whisperedTo: whisper.length > 0 ? (data.whisperTargets ?? []) : [],
      ...(warning ? { warning } : {}),
    };
  }
}
