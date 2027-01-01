/**
 * "Place the party here" (I-097): the read-only `planPartyPlacement` query. On the scene the GM
 * is viewing it works out where each party member without a token there would go and returns
 * the token data; the bridge's `plan-party-change` action `place` turns that into a guarded plan
 * of token creates (Undo deletes them). Nothing is written here.
 *
 * - The spot: the centre of the GM's view (default), a token or map note by name, or a grid
 *   square. Without a drawn canvas the view falls back to the middle of the scene.
 * - Squares: the scene's own grid (`scene.grid`), so square, hex and gridless scenes all work
 *   (gridless steps one grid size at a time for tokens of a square or more); grid sizes vary,
 *   nothing assumes 100 px.
 * - Scale (place-party-scale): on a scene whose grid is not 5 ft per square a token is sized like
 *   `fit-scale` (creature footprint in feet over the grid distance, `fitSquares`), so a party on a
 *   40 ft town map is not house-sized; a 5 ft scene keeps each prototype token as it is.
 * - Packing: tokens of a square or more take grid squares; smaller ones (0.25 squares on a 40 ft
 *   map) step by their own size from the spot, so the party stands close together.
 * - Room: each token at its own width and height, inside the scene rectangle, never over another
 *   token or an earlier member; when the map is drawn, not behind a wall from the spot (maps
 *   without walls simply never block).
 *
 * The query and type names mirror `@gnuminator/shared` (`PARTY_PLACE_QUERY`, `PartyPlacement`);
 * the browser cannot import runtime values from it.
 */
import type { PartyPlacement, PartyPlaceRequest } from '@gnuminator/shared';
import { SIZE_FEET, fitSquares, isFeetUnit } from './live-plan-token.js';
import { viewedScene as viewedSceneOf } from './viewed-scene.js';

/** Query name (prefixed with the module id on the wire). GM client only. */
export const PARTY_PLACE_QUERY = 'planPartyPlacement';

/** How many rings of squares around the spot are searched for room. */
const MAX_RINGS = 12;

/** The smallest step, in squares, when small tokens are packed by their own size. */
const MIN_STEP_SQUARES = 0.05;

type Rec = Record<string, unknown>;

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The parts of Foundry's BaseGrid the search needs. */
export interface GridLike {
  size: number;
  isGridless: boolean;
  getOffset(point: Point): { i: number; j: number };
  getTopLeftPoint(offset: { i: number; j: number }): Point;
}

/** A token to place: its size in grid units. */
export interface Footprint {
  w: number;
  h: number;
}

function rec(value: unknown): Rec | null {
  return value !== null && typeof value === 'object' ? (value as Rec) : null;
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

function contentsOf(collection: unknown): unknown[] {
  const c = rec(collection);
  if (Array.isArray(collection)) return collection as unknown[];
  if (c && Array.isArray(c.contents)) return c.contents as unknown[];
  return [];
}

/** Two rectangles overlap (touching edges do not count). */
export function overlaps(a: Rect, b: Rect): boolean {
  const eps = 0.5;
  return (
    a.x < b.x + b.w - eps && a.x + a.w > b.x + eps && a.y < b.y + b.h - eps && a.y + a.h > b.y + eps
  );
}

function inside(r: Rect, bounds: Rect): boolean {
  return (
    r.x >= bounds.x &&
    r.y >= bounds.y &&
    r.x + r.w <= bounds.x + bounds.w &&
    r.y + r.h <= bounds.y + bounds.h
  );
}

function centre(r: Rect): Point {
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

/** A footprint smaller than a square on both sides (a token on a 40 ft map). */
function isSmall(foot: Footprint): boolean {
  return foot.w < 1 && foot.h < 1;
}

/**
 * The candidate rectangles for one footprint, nearest the spot first. A token of a square or more
 * snaps to the grid squares around the spot. A smaller one steps by its own size from the spot
 * instead (the first token centred on it), so a party on a 40 ft map stands close together
 * rather than one token per 100 px square.
 */
function candidates(grid: GridLike, anchor: Point, foot: Footprint): Rect[] {
  const w = foot.w * grid.size;
  const h = foot.h * grid.size;
  const out: Rect[] = [];
  if (isSmall(foot)) {
    // The step is the token's size, but never under 5% of a square, so a tiny or zero footprint
    // cannot make the list huge. Rings reach as far as MAX_RINGS squares would at that step.
    const stepX = Math.max(w, grid.size * MIN_STEP_SQUARES);
    const stepY = Math.max(h, grid.size * MIN_STEP_SQUARES);
    const rings = Math.ceil((MAX_RINGS * grid.size) / Math.min(stepX, stepY));
    for (let di = -rings; di <= rings; di++) {
      for (let dj = -rings; dj <= rings; dj++) {
        out.push({ x: anchor.x - w / 2 + dj * stepX, y: anchor.y - h / 2 + di * stepY, w, h });
      }
    }
  } else {
    const origin = grid.isGridless ? null : grid.getOffset(anchor);
    for (let r = 0; r <= MAX_RINGS; r++) {
      for (let di = -r; di <= r; di++) {
        for (let dj = -r; dj <= r; dj++) {
          if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
          if (origin) {
            const tl = grid.getTopLeftPoint({ i: origin.i + di, j: origin.j + dj });
            out.push({ x: tl.x, y: tl.y, w, h });
          } else {
            const cx = anchor.x + dj * grid.size;
            const cy = anchor.y + di * grid.size;
            out.push({ x: cx - w / 2, y: cy - h / 2, w, h });
          }
        }
      }
    }
  }
  const dist = (r: Rect): number => Math.hypot(centre(r).x - anchor.x, centre(r).y - anchor.y);
  return out.sort((a, b) => dist(a) - dist(b));
}

/**
 * Free spots for each footprint, nearest the spot first (larger tokens are packed first, so a
 * Large mount does not end up squeezed out). `null` where there was no room within
 * {@link MAX_RINGS} rings. `blocked(from, to)` reports a wall between the spot and a candidate.
 */
export function findSpots(
  grid: GridLike,
  bounds: Rect,
  occupied: Rect[],
  anchor: Point,
  footprints: Footprint[],
  blocked: (from: Point, to: Point) => boolean = (): boolean => false
): (Point | null)[] {
  const taken = [...occupied];
  const result: (Point | null)[] = footprints.map(() => null);
  const order = footprints
    .map((foot, index) => ({ foot, index }))
    .sort((a, b) => b.foot.w * b.foot.h - a.foot.w * a.foot.h || a.index - b.index);
  for (const { foot, index } of order) {
    for (const candidate of candidates(grid, anchor, foot)) {
      // Whole pixels, as they are written, so the checks see the rect that will exist.
      const rect = { ...candidate, x: Math.round(candidate.x), y: Math.round(candidate.y) };
      if (!inside(rect, bounds)) continue;
      if (taken.some(t => overlaps(rect, t))) continue;
      if (blocked(anchor, centre(rect))) continue;
      taken.push(rect);
      result[index] = { x: rect.x, y: rect.y };
      break;
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Foundry glue (GM client)

function viewedScene(): Rec | null {
  const scenes = rec((game as unknown as Rec).scenes);
  return rec(viewedSceneOf(scenes)) ?? null;
}

function canvasFor(scene: Rec): Rec | null {
  const c = rec((globalThis as Rec).canvas);
  return c?.ready === true && rec(c.scene)?.id === scene.id ? c : null;
}

export function tokenRect(token: Rec, size: number): Rect | null {
  const src = rec(token._source) ?? token;
  const x = num(src.x);
  const y = num(src.y);
  if (x === null || y === null) return null;
  return { x, y, w: (num(src.width) ?? 1) * size, h: (num(src.height) ?? 1) * size };
}

function labelOfNote(note: Rec): string | null {
  const entry = rec(note.entry);
  const page = rec(note.page);
  return str(note.text) ?? str(page?.name) ?? str(entry?.name);
}

function resolveAnchor(
  scene: Rec,
  grid: GridLike & { getCenterPoint(offset: { i: number; j: number }): Point },
  bounds: Rect,
  request: PartyPlaceRequest,
  warnings: string[]
): { x: number; y: number; label: string } {
  const at = request.at ?? 'view';
  const middle = { x: bounds.x + bounds.w / 2, y: bounds.y + bounds.h / 2 };
  if (at === 'view') {
    const c = canvasFor(scene);
    const pivot = rec(rec(c?.stage)?.pivot);
    const x = num(pivot?.x);
    const y = num(pivot?.y);
    if (x !== null && y !== null) return { x, y, label: 'around the centre of your view' };
    warnings.push("Foundry's map is not drawn, so the party goes to the middle of the scene");
    return { ...middle, label: 'in the middle of the scene' };
  }
  const target = (request.target ?? '').trim().toLowerCase();
  if (at === 'token') {
    if (!target) throw new Error('"at": "token" needs "target", the token\'s name');
    const token = contentsOf(scene.tokens)
      .map(rec)
      .find(t => (str(t?.name) ?? '').toLowerCase() === target);
    const rect = token ? tokenRect(token, grid.size) : null;
    if (!token || !rect) throw new Error(`No token named "${request.target}" on this scene`);
    return { ...centre(rect), label: `next to ${str(token.name) ?? 'the token'}` };
  }
  if (at === 'note') {
    if (!target) throw new Error('"at": "note" needs "target", the map note\'s label');
    const note = contentsOf(scene.notes)
      .map(rec)
      .find(n => n !== null && (labelOfNote(n) ?? '').toLowerCase() === target);
    const x = num(note?.x);
    const y = num(note?.y);
    if (!note || x === null || y === null) {
      throw new Error(`No map note "${request.target}" on this scene`);
    }
    return { x, y, label: `at the note "${labelOfNote(note) ?? request.target}"` };
  }
  const gx = num(request.gridX);
  const gy = num(request.gridY);
  if (gx === null || gy === null) throw new Error('"at": "grid" needs gridX and gridY');
  const point = grid.isGridless
    ? { x: (gx + 0.5) * grid.size, y: (gy + 0.5) * grid.size }
    : grid.getCenterPoint({ i: gy, j: gx });
  return { ...point, label: `around square ${gx}, ${gy}` };
}

export function wallTest(scene: Rec, warnings: string[]): (from: Point, to: Point) => boolean {
  const hasWalls = contentsOf(scene.walls).length > 0;
  if (!hasWalls) return (): boolean => false;
  const backend = rec(rec(rec((globalThis as Rec).CONFIG)?.Canvas)?.polygonBackends)?.move as
    | { testCollision?: (a: Point, b: Point, o: Rec) => unknown }
    | undefined;
  if (!canvasFor(scene) || typeof backend?.testCollision !== 'function') {
    warnings.push("Walls were not checked (Foundry's map is not drawn)");
    return (): boolean => false;
  }
  return (from: Point, to: Point): boolean => {
    try {
      return Boolean(backend.testCollision?.(from, to, { type: 'move', mode: 'any' }));
    } catch {
      return false;
    }
  };
}

/**
 * How big a party member's token is on this scene, and its token data. Shared with the Bring the
 * party here tool, so both place members the same way.
 */
export function memberSizer(
  scene: Rec,
  grid: GridLike,
  warnings: string[]
): {
  footprint(actor: Rec): Footprint;
  tokenData(actor: Rec, at: Point, extra?: Rec): Promise<Rec | null>;
} {
  const distance = num(rec(scene.grid)?.distance) ?? 5;
  const units = str(rec(scene.grid)?.units) ?? 'ft';
  const feetScene = isFeetUnit(units);
  const scaled = distance !== 5 && distance > 0 && grid.size > 0 && feetScene;
  if (distance !== 5 && !feetScene) {
    warnings.push(`The scene measures in "${units}", not feet, so tokens keep their own size`);
  }
  const edgeOf = (actor: Rec): number | null => {
    if (!scaled) return null;
    const sizeKey = str(rec(rec(rec(actor.system)?.traits))?.size);
    return fitSquares((sizeKey ? SIZE_FEET[sizeKey] : undefined) ?? 5, distance, grid.size);
  };
  return {
    footprint(actor: Rec): Footprint {
      const edge = edgeOf(actor);
      if (edge !== null) return { w: edge, h: edge };
      const proto = rec(actor.prototypeToken);
      return { w: num(proto?.width) ?? 1, h: num(proto?.height) ?? 1 };
    },
    async tokenData(actor: Rec, at: Point, extra: Rec = {}): Promise<Rec | null> {
      const getDoc = actor.getTokenDocument as
        | ((d: Rec, o: Rec) => Promise<{ toObject(): Rec }>)
        | undefined;
      if (typeof getDoc !== 'function') return null;
      const edge = edgeOf(actor);
      // lockSize: dnd5e's Autosize would otherwise write the actor's size back on create.
      const scale: Rec =
        edge !== null
          ? { width: edge, height: edge, depth: edge, 'flags.dnd5e.lockSize': true }
          : {};
      const doc = await getDoc.call(
        actor,
        { x: at.x, y: at.y, ...scale, ...extra },
        { parent: scene }
      );
      const data = doc.toObject();
      delete data._id;
      return data;
    },
  };
}

/** The query handler: `{ groupId, at?, target?, gridX?, gridY?, hidden? }`. */
export async function planPartyPlacement(data: unknown): Promise<PartyPlacement> {
  const request = (rec(data) ?? {}) as unknown as PartyPlaceRequest;
  const user = rec((game as unknown as Rec).user);
  if (user?.isGM !== true) throw new Error('Only a GM can place the party');
  const actors = rec((game as unknown as Rec).actors) as { get?: (id: string) => unknown } | null;
  const group = rec(actors?.get?.(String(request.groupId ?? '')));
  if (group?.type !== 'group') throw new Error(`No group actor with id "${request.groupId}"`);
  const scene = viewedScene();
  if (!scene) throw new Error('No scene is being viewed: open the scene in Foundry first');
  const grid = scene.grid as GridLike & {
    getCenterPoint(offset: { i: number; j: number }): Point;
  };
  const dims = rec(scene.dimensions);
  const sr = rec(dims?.sceneRect);
  if (!grid || typeof grid.size !== 'number' || !sr) throw new Error('The scene has no dimensions');
  const bounds: Rect = {
    x: num(sr.x) ?? 0,
    y: num(sr.y) ?? 0,
    w: num(sr.width) ?? 0,
    h: num(sr.height) ?? 0,
  };
  const warnings: string[] = [];
  const anchor = resolveAnchor(scene, grid, bounds, request, warnings);

  const sceneTokens = contentsOf(scene.tokens)
    .map(rec)
    .filter((t): t is Rec => t !== null);
  const onScene = new Set(
    sceneTokens.map(t => str(t.actorId)).filter((id): id is string => id !== null)
  );
  const occupied = sceneTokens
    .map(t => tokenRect(t, grid.size))
    .filter((r): r is Rect => r !== null);

  const toPlace: Rec[] = [];
  const skipped: PartyPlacement['skipped'] = [];
  for (const entry of contentsOf(rec(group.system)?.members)) {
    const actor = rec(rec(entry)?.actor);
    if (!actor || typeof actor.id !== 'string') continue;
    const name = str(actor.name) ?? actor.id;
    if (onScene.has(actor.id)) skipped.push({ name, reason: 'already on this scene' });
    else toPlace.push(actor);
  }

  const sizer = memberSizer(scene, grid, warnings);
  const footprints = toPlace.map(actor => sizer.footprint(actor));
  const spots = findSpots(grid, bounds, occupied, anchor, footprints, wallTest(scene, warnings));

  const tokens: PartyPlacement['tokens'] = [];
  for (const [index, actor] of toPlace.entries()) {
    const name = str(actor.name) ?? String(actor.id);
    const spot = spots[index];
    if (!spot) {
      skipped.push({ name, reason: 'no free room near the spot' });
      continue;
    }
    const tokenData = await sizer.tokenData(actor, spot, { hidden: request.hidden === true });
    if (!tokenData) {
      skipped.push({ name, reason: 'Foundry gave no token for this actor' });
      continue;
    }
    tokens.push({ actorId: String(actor.id), name, data: tokenData });
  }

  return {
    scene: {
      sceneId: String(scene.id),
      uuid: String(scene.uuid),
      name: str(scene.name) ?? String(scene.id),
    },
    anchor,
    tokens,
    skipped,
    warnings,
  };
}
