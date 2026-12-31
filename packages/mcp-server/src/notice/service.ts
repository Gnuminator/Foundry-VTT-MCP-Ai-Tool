/**
 * Notice spots (I-231), bridge vault side: `gm/notice-spots.json`, `spots.<sceneId>.<regionId>`.
 *
 * GM prep like the handout queue: nothing in Foundry changes and nothing players see, so it is
 * written directly, not as a guarded plan. It is kept here and not in the world because a player's
 * browser receives every world document and setting, even a GM-only one. Reached only through the
 * `notice-spots` module request from a GM's browser; it is not an MCP tool.
 */
import {
  NOTICE_DC_MAX,
  NOTICE_TEXT_MAX,
  type NoticeClaimReply,
  type NoticeRequest,
  type NoticeSense,
  type NoticeSpot,
} from '@gnuminator/shared';

import type { VaultStore } from '../vault/store.js';
import type { WorldIdResolver } from '../vault/world-id.js';

const NOTICE_FILE = 'notice-spots.json';
/** A Foundry document id (scenes, regions, actors). */
const DOCUMENT_ID = /^[A-Za-z0-9]{16}$/;
const MAX_SPOTS_PER_SCENE = 100;
const MAX_NAME = 80;

interface NoticeFile {
  spots?: Record<string, Record<string, NoticeSpot>>;
}

interface NoticeServiceOptions {
  store: VaultStore;
  worldIds: Pick<WorldIdResolver, 'current'>;
  now?: () => number;
}

function id(value: unknown, field: string): string {
  if (typeof value !== 'string' || !DOCUMENT_ID.test(value)) {
    throw new Error(`${field} must be a Foundry document id`);
  }
  return value;
}

function name(value: unknown): string {
  return (typeof value === 'string' ? value : '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
}

/** Check a spot from a GM's window and keep only the known fields. */
export function parseSpot(input: unknown): Omit<NoticeSpot, 'used'> {
  const s = (input ?? {}) as Record<string, unknown>;
  const sense: NoticeSense = s.sense === 'inv' ? 'inv' : 'prc';
  const dc = Number(s.dc);
  if (!Number.isInteger(dc) || dc < 1 || dc > NOTICE_DC_MAX) {
    throw new Error(`The difficulty must be a whole number from 1 to ${NOTICE_DC_MAX}`);
  }
  const text = typeof s.text === 'string' ? s.text.trim() : '';
  if (!text) throw new Error('Write what they notice first');
  if (text.length > NOTICE_TEXT_MAX) {
    throw new Error(`The line is ${text.length} characters: ${NOTICE_TEXT_MAX} at most`);
  }
  const only = s.only === undefined || s.only === '' ? undefined : id(s.only, 'only');
  return {
    sceneId: id(s.sceneId, 'sceneId'),
    regionId: id(s.regionId, 'regionId'),
    sense,
    dc,
    text,
    ...(only ? { only, onlyName: name(s.onlyName) } : {}),
  };
}

export class NoticeService {
  private readonly store: VaultStore;
  private readonly worldIds: NoticeServiceOptions['worldIds'];
  private readonly now: () => number;

  constructor(options: NoticeServiceOptions) {
    this.store = options.store;
    this.worldIds = options.worldIds;
    this.now = options.now ?? ((): number => Date.now());
  }

  /** Run one `notice-spots` request. */
  async handle(args: unknown): Promise<unknown> {
    const request = (args ?? {}) as NoticeRequest;
    switch (request.action) {
      case 'list':
        return { spots: await this.list(id(request.sceneId, 'sceneId')) };
      case 'save':
        return { spot: await this.save(parseSpot(request.spot), request.live) };
      case 'remove':
        return this.remove(id(request.sceneId, 'sceneId'), id(request.regionId, 'regionId'));
      case 'claim':
        return this.claim(request);
      default:
        throw new Error('notice-spots needs action "list", "save", "remove" or "claim"');
    }
  }

  async list(sceneId: string): Promise<NoticeSpot[]> {
    const worldId = await this.worldIds.current();
    const file = (await this.store.read<NoticeFile>(worldId, 'gm', NOTICE_FILE))?.data;
    return Object.values(file?.spots?.[sceneId] ?? {});
  }

  /**
   * Keep a spot (a new one, or a changed one). Saving makes a used spot ready again. A deleted box
   * keeps its spot, so Undo brings both back; only a full scene drops those not in `live`.
   */
  async save(spot: Omit<NoticeSpot, 'used'>, live?: unknown): Promise<NoticeSpot> {
    await this.change(spot.sceneId, scene => {
      const full = (): boolean =>
        !scene[spot.regionId] && Object.keys(scene).length >= MAX_SPOTS_PER_SCENE;
      if (full() && Array.isArray(live)) {
        for (const regionId of Object.keys(scene)) {
          if (!live.includes(regionId)) delete scene[regionId];
        }
      }
      if (full()) {
        throw new Error(`A scene holds ${MAX_SPOTS_PER_SCENE} spots at most`);
      }
      scene[spot.regionId] = spot;
    });
    return spot;
  }

  async remove(sceneId: string, regionId: string): Promise<{ removed: boolean }> {
    let removed = false;
    await this.change(sceneId, scene => {
      removed = regionId in scene;
      delete scene[regionId];
    });
    return { removed };
  }

  /**
   * A character walked in. When the spot is ready and they qualify, mark it used and give back the
   * line; a character who does not qualify changes nothing and the spot stays ready.
   */
  async claim(request: Extract<NoticeRequest, { action: 'claim' }>): Promise<NoticeClaimReply> {
    const sceneId = id(request.sceneId, 'sceneId');
    const regionId = id(request.regionId, 'regionId');
    const actorId = id(request.actorId, 'actorId');
    let reply: NoticeClaimReply = { claimed: false };
    await this.change(sceneId, scene => {
      const spot = scene[regionId];
      if (!spot || spot.used) return;
      const score = Number(spot.sense === 'inv' ? request.inv : request.prc);
      const qualifies = spot.only ? spot.only === actorId : score >= spot.dc;
      if (!qualifies) return;
      scene[regionId] = {
        ...spot,
        used: {
          actorId,
          actorName: name(request.actorName),
          at: new Date(this.now()).toISOString(),
        },
      };
      reply = { claimed: true, text: spot.text };
    });
    return reply;
  }

  private async change(
    sceneId: string,
    edit: (scene: Record<string, NoticeSpot>) => void
  ): Promise<void> {
    const worldId = await this.worldIds.current();
    await this.store.update<NoticeFile>(worldId, 'gm', NOTICE_FILE, 1, current => {
      const spots = { ...(current?.data?.spots ?? {}) };
      const scene = { ...(spots[sceneId] ?? {}) };
      edit(scene);
      spots[sceneId] = scene;
      return { ...(current?.data ?? {}), spots };
    });
  }
}
