/**
 * The trigger of Notice (I-231). The active GM's browser does the comparing: when a player moves
 * their own character into a marked Region, the spots of that scene are read from the AI Tool
 * server, the passive score is read from the sheet, and the first character who qualifies gets the
 * line as a whisper. A token the GM moves triggers nothing.
 */
import type { NoticeSpot } from '@gnuminator/shared';

import { escapeHtml } from './ai-changes-model.js';
import { MODULE_ID } from './constants.js';
import { claimSpot, knownReady, listSpots } from './notice-server.js';

interface TriggerActor {
  id?: string | null;
  name?: string | null;
  type?: string;
  system?: { skills?: { prc?: { passive?: unknown }; inv?: { passive?: unknown } } };
  testUserPermission?(user: unknown, level: string): boolean;
}

interface TriggerRegion {
  id: string;
}

export interface TriggerToken {
  id: string;
  actor?: TriggerActor | null;
  parent?: {
    id: string;
    regions?: Iterable<TriggerRegion> | { contents: TriggerRegion[] };
  } | null;
  segmentizeRegionMovementPath?(
    region: TriggerRegion,
    waypoints: unknown[]
  ): Array<{ type: number }>;
}

interface TriggerMovement {
  origin?: unknown;
  passed?: { waypoints?: unknown[] };
}

interface TriggerUser {
  id: string;
  isGM: boolean;
}

/** `CONST.REGION_MOVEMENT_SEGMENTS.ENTER`. */
const ENTER = 1;

function enterSegment(): number {
  const segments = (
    globalThis as unknown as {
      CONST?: { REGION_MOVEMENT_SEGMENTS?: { ENTER?: number } };
    }
  ).CONST?.REGION_MOVEMENT_SEGMENTS;
  return segments?.ENTER ?? ENTER;
}

/** A player character moved by one of its own players: the only move that counts. */
function isOwnMove(token: TriggerToken, user: TriggerUser): boolean {
  if (user.isGM) return false;
  const actor = token.actor;
  return actor?.type === 'character' && actor.testUserPermission?.(user, 'OWNER') === true;
}

/** The ids of the scene's Regions this move walked into. */
function enteredRegions(token: TriggerToken, movement: TriggerMovement): string[] {
  const list = token.parent?.regions;
  if (!list || !token.segmentizeRegionMovementPath) return [];
  const regions = 'contents' in list ? list.contents : Array.from(list);
  const path = [movement.origin, ...(movement.passed?.waypoints ?? [])].filter(Boolean);
  if (path.length < 2) return [];
  const enter = enterSegment();
  return regions
    .filter(region =>
      token.segmentizeRegionMovementPath!(region, path).some(segment => segment.type === enter)
    )
    .map(region => region.id);
}

function passive(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/** Post the line to that player and the GMs; the card is drawn from this message. */
async function postNotice(text: string, userId: string, tokenId: string): Promise<void> {
  const gms = (game.users as unknown as { filter(f: (u: TriggerUser) => boolean): TriggerUser[] })
    .filter(u => u.isGM)
    .map(u => u.id);
  await (
    ChatMessage as unknown as { create(data: Record<string, unknown>): Promise<unknown> }
  ).create({
    whisper: [userId, ...gms],
    speaker: { alias: 'You notice' },
    content: `<p class="fmb-notice-line-chat"><em>${escapeHtml(text)}</em></p>`,
    flags: { [MODULE_ID]: { notice: { userId, tokenId }, line: text } },
  });
}

/** Moves are handled one after another, so two arrivals at once cannot both be first. */
let queue: Promise<void> = Promise.resolve();

export function handleMove(
  token: TriggerToken,
  movement: TriggerMovement,
  user: TriggerUser
): Promise<void> {
  if (game.users?.activeGM?.id !== game.user?.id || !isOwnMove(token, user)) {
    return Promise.resolve();
  }
  const sceneId = token.parent?.id;
  const regionIds = enteredRegions(token, movement);
  if (!sceneId || !regionIds.length) return Promise.resolve();
  const actor = token.actor!;
  queue = queue.then(async () => {
    try {
      const spots: NoticeSpot[] = await listSpots(sceneId);
      for (const spot of spots.filter(s => !s.used && regionIds.includes(s.regionId))) {
        const reply = await claimSpot({
          sceneId,
          regionId: spot.regionId,
          actorId: actor.id ?? '',
          actorName: actor.name ?? '',
          prc: passive(actor.system?.skills?.prc?.passive),
          inv: passive(actor.system?.skills?.inv?.passive),
        });
        if (!reply.claimed) continue;
        await postNotice(reply.text, user.id, token.id).catch((error: unknown) => {
          console.warn(`[${MODULE_ID}] Could not post the Notice line:`, error);
          ui.notifications.warn(
            `Notice: ${actor.name ?? 'A character'} noticed something, but the line could not be sent. The spot is now used. The line: ${reply.text}`
          );
        });
      }
    } catch (error) {
      console.warn(`[${MODULE_ID}] Could not check a move against the Notice spots:`, error);
      // Most Regions are not Notice spots: warn only about one that is known to be waiting.
      if (regionIds.some(regionId => knownReady(sceneId, regionId))) {
        ui.notifications.warn(
          'Notice: a character walked into a marked spot, but the AI Tool server did not answer.'
        );
      }
    }
  });
  return queue;
}

export function installNoticeTrigger(): void {
  Hooks.on('moveToken', (token: unknown, movement: unknown, _operation: unknown, user: unknown) => {
    void handleMove(token as TriggerToken, movement as TriggerMovement, user as TriggerUser);
  });
}
