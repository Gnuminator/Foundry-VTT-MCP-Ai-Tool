/**
 * "Bring the party here" (I-197): who comes along, where each of them lands, and the write and its
 * undo. The canvas side (faded copies, ticks, clicks) is in `bring-party-tool.ts`.
 *
 * - The party is dnd5e's primary party (`game.actors.party`), else the first group with members.
 * - A member with a token on the scene moves it; one without gets a new token, sized and packed as
 *   "Place the party here" does it. A member's summons on the scene come along.
 * - The moves are one token update with `displace` waypoints (a teleport: the player's vision does
 *   not sweep the way there, and Teleport Token regions ignore it); Undo takes back that update and
 *   deletes the added tokens.
 */
import {
  findSpots,
  memberSizer,
  tokenRect,
  wallTest,
  type Footprint,
  type GridLike,
  type Point,
  type Rect,
} from './party-place.js';
import { summonerOf } from './summons.js';

type Rec = Record<string, unknown>;

const rec = (value: unknown): Rec | null =>
  value !== null && typeof value === 'object' ? (value as Rec) : null;

const contents = (collection: unknown): Rec[] => {
  const list = Array.isArray(collection) ? collection : (rec(collection)?.contents ?? []);
  return (list as unknown[]).map(rec).filter((entry): entry is Rec => entry !== null);
};

const text = (value: unknown, fallback: string): string =>
  typeof value === 'string' && value.trim() ? value : fallback;

const number = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

/** One line of the tool's list: a token that will move, or a member who will get one. */
export interface PartyEntry {
  /** The token's id, or `add:<actor id>` for a member without a token on this scene. */
  key: string;
  name: string;
  /** Set when the token is already on the scene. */
  tokenId?: string;
  /** The member actor, for one that will be added. */
  actor?: Rec;
  /** The owner's key, for a summon. */
  ownerKey?: string;
  footprint: Footprint;
  image: string;
  ticked: boolean;
}

/** The party group: the primary party, else the first group actor with members. */
export function partyGroup(): Rec | null {
  const actors = rec((game as unknown as Rec).actors);
  const members = (group: Rec | null): Rec[] => contents(rec(group?.system)?.members);
  const primary = rec(actors?.party);
  if (members(primary).length > 0) return primary;
  return contents(actors).find(a => a.type === 'group' && members(a).length > 0) ?? null;
}

const imageOfToken = (token: Rec): string =>
  text(rec(token.texture)?.src, 'icons/svg/mystery-man.svg');

const footprintOfToken = (token: Rec): Footprint => {
  const src = rec(token._source) ?? token;
  return { w: number(src.width, 1), h: number(src.height, 1) };
};

/**
 * Everyone the tool can bring, each member followed by their summons. With party tokens selected
 * only those (and the summons of the selected owners) start ticked; otherwise everyone does.
 */
export function partyEntries(
  scene: Rec,
  grid: GridLike,
  selected: readonly string[],
  warnings: string[]
): PartyEntry[] {
  const group = partyGroup();
  if (!group) return [];
  const tokens = contents(scene.tokens);
  const sizer = memberSizer(scene, grid, warnings);
  const out: PartyEntry[] = [];
  for (const member of contents(rec(group.system)?.members)) {
    const actor = rec(member.actor);
    if (!actor || typeof actor.id !== 'string') continue;
    const own = tokens.filter(t => t.actorId === actor.id);
    const first = own[0];
    const owner: PartyEntry = first
      ? {
          key: String(first.id),
          tokenId: String(first.id),
          name: text(first.name, text(actor.name, actor.id)),
          footprint: footprintOfToken(first),
          image: imageOfToken(first),
          ticked: true,
        }
      : {
          key: `add:${actor.id}`,
          actor,
          name: text(actor.name, actor.id),
          footprint: sizer.footprint(actor),
          image: text(rec(rec(actor.prototypeToken)?.texture)?.src, text(actor.img, '')),
          ticked: true,
        };
    out.push(owner);
    for (const token of tokens) {
      const summoner = summonerOf(token.actor as Parameters<typeof summonerOf>[0]) as Rec | null;
      if (summoner?.id !== actor.id || token.actorId === actor.id) continue;
      out.push({
        key: String(token.id),
        tokenId: String(token.id),
        ownerKey: owner.key,
        name: text(token.name, 'Summon'),
        footprint: footprintOfToken(token),
        image: imageOfToken(token),
        ticked: true,
      });
    }
  }
  // A summon that is also a group member is listed once, as the summon, so it follows its owner.
  const summoned = new Set(out.filter(e => e.ownerKey).map(e => e.key));
  const listed = out.filter(e => e.ownerKey || !summoned.has(e.key));
  const picked = new Set(selected);
  if (listed.some(e => e.tokenId && picked.has(e.tokenId))) {
    for (const entry of listed) entry.ticked = !!entry.tokenId && picked.has(entry.tokenId);
    for (const entry of listed) {
      if (entry.ownerKey && listed.find(e => e.key === entry.ownerKey)?.ticked) entry.ticked = true;
    }
  }
  return listed;
}

/** Tick or untick one line; an owner takes their summons with them. */
export function setTicked(entries: PartyEntry[], key: string, ticked: boolean): void {
  for (const entry of entries) {
    if (entry.key === key || entry.ownerKey === key) entry.ticked = ticked;
  }
}

function sceneBounds(scene: Rec): Rect | null {
  const sr = rec(rec(scene.dimensions)?.sceneRect);
  if (!sr) return null;
  return {
    x: number(sr.x, 0),
    y: number(sr.y, 0),
    w: number(sr.width, 0),
    h: number(sr.height, 0),
  };
}

/**
 * Where each ticked entry lands for a spot: a free square inside the map, not behind a wall from the
 * spot, never on a token that stays. An entry with no room gets no spot.
 */
export function spotsFor(
  scene: Rec,
  entries: readonly PartyEntry[],
  at: Point
): Map<string, Point> {
  const grid = scene.grid as GridLike;
  const bounds = sceneBounds(scene);
  const out = new Map<string, Point>();
  if (!bounds || !grid) return out;
  const moving = entries.filter(e => e.ticked);
  const leaving = new Set(moving.map(e => e.tokenId).filter(Boolean));
  const occupied = contents(scene.tokens)
    .filter(t => !leaving.has(String(t.id)))
    .map(t => tokenRect(t, grid.size))
    .filter((r): r is Rect => r !== null);
  const spots = findSpots(
    grid,
    bounds,
    occupied,
    at,
    moving.map(e => e.footprint),
    wallTest(scene, [])
  );
  moving.forEach((entry, index) => {
    const spot = spots[index];
    if (spot) out.set(entry.key, spot);
  });
  return out;
}

/** What Undo needs: where the moved tokens were, and which tokens were added. */
export interface Placed {
  sceneId: string;
  moved: Rec[];
  added: string[];
  /** Ticked names that had no free room. */
  left: string[];
}

interface SceneDoc {
  id: string;
  tokens: { get(id: string): Rec | undefined };
  updateEmbeddedDocuments(type: 'Token', updates: Rec[], options?: Rec): Promise<unknown>;
  createEmbeddedDocuments(type: 'Token', data: Rec[]): Promise<unknown>;
  deleteEmbeddedDocuments(type: 'Token', ids: string[]): Promise<unknown>;
}

/** One write that teleports these tokens to these positions. */
async function displace(scene: SceneDoc, updates: Rec[]): Promise<void> {
  if (updates.length === 0) return;
  const movement: Rec = {};
  for (const update of updates) {
    const { _id, ...waypoint } = update;
    movement[String(_id)] = {
      waypoints: [{ ...waypoint, action: 'displace' }],
      constrainOptions: { ignoreWalls: true, ignoreCost: true, ignoreTokens: true },
    };
  }
  await scene.updateEmbeddedDocuments('Token', updates, { movement });
}

const positionOf = (token: Rec): Rec => {
  const src = rec(token._source) ?? token;
  const out: Rec = { _id: token.id, x: src.x, y: src.y, elevation: src.elevation };
  if (src.level !== undefined) out.level = src.level;
  return out;
};

/** The GM's viewed level, so a token from another level of the scene arrives on this one. */
export interface Level {
  id: string;
  elevation: number;
}

/** Move and add the ticked entries around `at`. */
export async function placeParty(
  scene: Rec,
  entries: readonly PartyEntry[],
  at: Point,
  level: Level | null
): Promise<Placed> {
  const doc = scene as unknown as SceneDoc;
  const spots = spotsFor(scene, entries, at);
  const placed: Placed = { sceneId: doc.id, moved: [], added: [], left: [] };
  const sizer = memberSizer(scene, scene.grid as GridLike, []);
  const updates: Rec[] = [];
  const creates: Rec[] = [];
  for (const entry of entries.filter(e => e.ticked)) {
    const spot = spots.get(entry.key);
    if (!spot) {
      placed.left.push(entry.name);
      continue;
    }
    if (entry.tokenId) {
      const token = doc.tokens.get(entry.tokenId);
      if (!token) continue;
      const before = positionOf(token);
      placed.moved.push(before);
      const changes: Rec = { _id: entry.tokenId, x: spot.x, y: spot.y };
      if (level && before.level !== undefined && before.level !== level.id) {
        changes.level = level.id;
        changes.elevation = level.elevation;
      }
      updates.push(changes);
    } else if (entry.actor) {
      const data = await sizer.tokenData(
        entry.actor,
        spot,
        level ? { level: level.id, elevation: level.elevation } : {}
      );
      if (data) creates.push(data);
      else placed.left.push(entry.name);
    }
  }
  await displace(doc, updates);
  if (creates.length > 0) {
    try {
      const made = contents(await doc.createEmbeddedDocuments('Token', creates));
      placed.added = made.map(t => String(t.id));
    } catch (error) {
      // No Undo would be offered for the tokens already moved, so put them back now.
      await undoPlacement(placed);
      throw error;
    }
  }
  return placed;
}

/** Take a placement back: the moved tokens to their old spots, the added ones gone. */
export async function undoPlacement(placed: Placed): Promise<void> {
  const scenes = rec((game as unknown as Rec).scenes) as { get?: (id: string) => unknown } | null;
  const scene = scenes?.get?.(placed.sceneId) as SceneDoc | undefined;
  if (!scene) throw new Error('The scene is gone');
  await displace(
    scene,
    placed.moved.filter(before => scene.tokens.get(String(before._id)))
  );
  const added = placed.added.filter(id => scene.tokens.get(id));
  if (added.length > 0) await scene.deleteEmbeddedDocuments('Token', added);
}
