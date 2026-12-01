/**
 * Room setup plans (I-133): the module's read-only `planRoomSetup` query turns one
 * `plan-room-setup` request into guarded ops (Region and Token creates). Nothing is written
 * here; the backend stores the ops as a plan and `apply-planned-change` runs them, `undo-change`
 * deletes what they made.
 *
 * - teleport: a rectangle Region with Foundry 14's `teleportToken` behavior pointing at a second
 *   rectangle Region (same scene or another). Both are created in one plan with ids made now, so
 *   the behavior can name its destination; `twoWay` adds the way back on the arrival Region.
 * - spawn: Foundry 14 has no spawn-token Region behavior, so this creates a labelled room Region
 *   and the tokens, each set on a free square inside it (hidden unless asked otherwise).
 *
 * Sizes are in grid squares; the scene's own grid turns them into pixels. The wire contract is
 * `shared/src/room-setup.ts`; only its types are imported (the browser cannot resolve
 * `@gnuminator/shared` at runtime). The names are mirrored here and pinned by `room-setup.test.ts`.
 */
import type {
  GuardedOp,
  RoomArea,
  RoomRegionSummary,
  RoomSetupPlan,
  RoomHazardRequest,
  RoomLevelsRequest,
  RoomSetupRequest,
  RoomSpawnRequest,
  RoomStairsRequest,
  RoomTeleportRequest,
  RoomWhisperRequest,
} from '@gnuminator/shared';

import { MODULE_ID } from './constants.js';
import { cellBounds, parseGridLabels } from './grid-labels.js';
import { newId } from './new-id.js';
import { planPracticeRoom } from './practice-room.js';
import { findSpots, type GridLike, type Rect } from './party-place.js';
import { currentLevelId, sceneHasLevels } from './systems/core.js';
import { isDnd5eAtLeast61 } from './systems/dnd5e/version.js';
import { viewedScene } from './viewed-scene.js';

/** Query name (mirror of the shared `ROOM_SETUP_QUERY`). */
export const ROOM_SETUP_QUERY = 'planRoomSetup';

/** Feature id (mirror of the shared `ROOM_SETUP_FEATURE_ID`). */
export const ROOM_SETUP_FEATURE_ID = 'room-setup';

const MAX_SQUARES = 100;
const MAX_TOKENS = 40;
const PLACEMENTS = ['random', 'center', 'relative'];

type Rec = Record<string, unknown>;

/** The parts of a Scene this planner reads (the Foundry classes are typed for the full API). */
interface SceneLike {
  id: string;
  name: string;
  uuid: string;
  grid?: { size?: number; isGridless?: boolean; type?: number };
  dimensions?: { sceneRect?: { x?: number; y?: number; width?: number; height?: number } };
  tokens?: unknown;
  levels?: unknown;
}

/** The parts of an Actor the spawn reads. */
interface ActorLike {
  id: string;
  name?: string;
  prototypeToken?: { width?: number; height?: number };
  getTokenDocument?: (data: Rec, options: Rec) => Promise<{ toObject(): Rec }>;
}

interface Globals {
  foundry?: { utils?: { randomID?: (length: number) => string } };
  CONST?: { REGION_VISIBILITY?: { GAMEMASTER?: number } };
  CONFIG?: {
    Token?: { movement?: { actions?: unknown } };
    RegionBehavior?: { dataModels?: Record<string, unknown> };
  };
  game: {
    user?: { isGM?: boolean };
    actors?: { get?: (id: string) => ActorLike | undefined; contents?: ActorLike[] };
    scenes?: {
      get?: (id: string) => SceneLike | undefined;
      current?: SceneLike;
      contents?: SceneLike[];
    };
  };
}

const globals = (): Globals => globalThis as unknown as Globals;

function rec(value: unknown): Rec | null {
  return value !== null && typeof value === 'object' ? (value as Rec) : null;
}

function contentsOf(collection: unknown): Rec[] {
  if (Array.isArray(collection)) return collection as Rec[];
  const c = rec(collection);
  return c && Array.isArray(c.contents) ? (c.contents as Rec[]) : [];
}

function quoted(name: unknown): string {
  return `"${typeof name === 'string' ? name : ''}"`;
}

function requireGm(): void {
  if (globals().game.user?.isGM !== true) throw new Error('Only a GM can plan room setup');
}

/** A scene by id or name; the viewed scene when none is given. */
function resolveScene(ref: string | undefined): SceneLike {
  const scenes = globals().game.scenes;
  let scene: SceneLike | undefined;
  if (ref) {
    const wanted = ref.toLowerCase();
    scene = scenes?.get?.(ref);
    if (!scene) {
      const all = Array.isArray(scenes?.contents)
        ? scenes.contents
        : (contentsOf(scenes) as unknown as SceneLike[]);
      const named = all.filter(s => String(s.name ?? '').toLowerCase() === wanted);
      if (named.length > 1) {
        throw new Error(`${named.length} scenes are named "${ref}": give the scene id instead`);
      }
      scene = named[0];
    }
    if (!scene) throw new Error(`No scene "${ref}"`);
  } else {
    scene = viewedScene(scenes);
    if (!scene) throw new Error('No scene is being viewed: open the scene in Foundry first');
  }
  return scene;
}

function sceneGrid(scene: SceneLike): GridLike & { isGridless?: boolean } {
  const grid = scene.grid;
  if (!grid || typeof grid.size !== 'number' || grid.size <= 0) {
    throw new Error(`The scene ${quoted(scene.name)} has no grid size`);
  }
  if (typeof grid.type === 'number' && grid.type > 1) {
    throw new Error(
      `${quoted(scene.name)} has a hex grid: room setup counts square grid cells, so it supports square and gridless scenes only`
    );
  }
  return grid as unknown as GridLike & { isGridless?: boolean };
}

/**
 * An actor by id, then exact name (any case), then a name that contains the text when only one
 * does. Several partial matches are listed instead of picking one ("wolf" must not become "Dire
 * Wolf" or "Werewolf" by luck).
 */
function resolveActor(ref: string): { actor: ActorLike } | { reason: string } {
  const actors = globals().game.actors;
  const byId = actors?.get?.(ref);
  if (byId) return { actor: byId };
  const all = Array.isArray(actors?.contents) ? actors.contents : [];
  const wanted = ref.toLowerCase();
  const exact = all.filter(a => (a.name ?? '').toLowerCase() === wanted);
  if (exact.length === 1) return { actor: exact[0] };
  if (exact.length > 1) {
    return { reason: `${exact.length} actors are named exactly that: give the actor id` };
  }
  const partial = all.filter(a => (a.name ?? '').toLowerCase().includes(wanted));
  if (partial.length === 1) return { actor: partial[0] };
  if (partial.length > 1) {
    const names = partial.map(a => a.name ?? a.id).slice(0, 5);
    return { reason: `several actors match (${names.join(', ')}): give the exact name or id` };
  }
  return { reason: 'no actor with that id or name' };
}

function checkArea(area: unknown, label: string): RoomArea {
  const a = rec(area);
  if (!a) throw new Error(`${label} needs x, y, width and height in grid squares`);
  for (const key of ['x', 'y', 'width', 'height'] as const) {
    if (!Number.isInteger(a[key]))
      throw new Error(`${label}.${key} must be a whole number of squares`);
  }
  const { x, y, width, height } = a as unknown as RoomArea;
  if (x < 0 || y < 0) throw new Error(`${label}: x and y count from 0 at the top left`);
  if (width < 1 || height < 1 || width > MAX_SQUARES || height > MAX_SQUARES) {
    throw new Error(`${label}: width and height must be 1 to ${MAX_SQUARES} squares`);
  }
  return a as unknown as RoomArea;
}

/** The pixel rectangle of an area on a scene, and a warning when it leaves the map. */
function areaRect(scene: SceneLike, area: RoomArea, label: string, warnings: string[]): Rect {
  const grid = sceneGrid(scene);
  const size = grid.size;
  // Square 0,0 is the top left of the map (the scene rectangle), not of Foundry's padded canvas.
  const sceneRect = scene.dimensions?.sceneRect;
  const origin = {
    x: (sceneRect?.x ?? 0) + area.x * size,
    y: (sceneRect?.y ?? 0) + area.y * size,
  };
  const rect: Rect = {
    x: Math.round(origin.x),
    y: Math.round(origin.y),
    w: area.width * size,
    h: area.height * size,
  };
  const sr = sceneRect;
  if (sr && typeof sr.width === 'number' && typeof sr.height === 'number') {
    const right = (sr.x ?? 0) + sr.width;
    const bottom = (sr.y ?? 0) + sr.height;
    if (rect.x + rect.w > right + 1 || rect.y + rect.h > bottom + 1) {
      warnings.push(`${label} reaches past the edge of ${quoted(scene.name)}`);
    }
  }
  if (grid.isGridless === true)
    warnings.push(`${quoted(scene.name)} has no grid; squares are ${size} px`);
  return rect;
}

/**
 * Where a hazard, whisper or stairs Region goes: a rectangle (`area`) or grid labels
 * (`squares`, "C4 to H9, without E6 to F7"). Labels become one Foundry 14 grid shape of exactly
 * those squares (a hole is simply a square left out), so an L-shaped room is one Region.
 * `rect` is the bounding box either way (what the edge check and the plan summary use).
 */
function resolvePlace(
  request: { area?: RoomArea; squares?: string; scene?: string; level?: string },
  warnings: string[]
): { area: RoomArea; scene: SceneLike; rect: Rect; shapes?: Rec[] } {
  if (request.squares === undefined) {
    if (request.scene !== undefined || request.level !== undefined) {
      throw new Error('scene and level go inside area (they are top level only with squares)');
    }
    const area = checkArea(request.area, 'area');
    const scene = resolveScene(area.scene);
    return { area, scene, rect: areaRect(scene, area, 'area', warnings) };
  }
  if (request.area !== undefined) throw new Error('Give either area or squares, not both');
  const scene = resolveScene(request.scene);
  const grid = sceneGrid(scene);
  if (grid.isGridless === true) {
    throw new Error(`${quoted(scene.name)} has no grid: grid squares need a square grid`);
  }
  const cells = parseGridLabels(request.squares);
  const [x, y, width, height] = cellBounds(cells);
  if (width > MAX_SQUARES || height > MAX_SQUARES) {
    throw new Error(`The squares span more than ${MAX_SQUARES} columns or rows`);
  }
  const area: RoomArea = { x, y, width, height };
  if (request.scene !== undefined) area.scene = request.scene;
  if (request.level !== undefined) area.level = request.level;
  const rect = areaRect(scene, area, 'squares', warnings);
  warnings.push(
    `The Region is the ${cells.length} squares of "${request.squares.trim()}", not the whole box: the squares in the summary (${x}, ${y}, ${width} x ${height}) are only its bounding box`
  );
  // Foundry's grid offsets count from the padded canvas corner: shift by the map's own origin.
  const sceneRect = scene.dimensions?.sceneRect;
  const shiftJ = Math.round((sceneRect?.x ?? 0) / grid.size);
  const shiftI = Math.round((sceneRect?.y ?? 0) / grid.size);
  const shapes: Rec[] = [
    {
      type: 'grid',
      hole: false,
      offsets: cells.map(c => ({ i: c.i + shiftI, j: c.j + shiftJ })),
      origin: null,
    },
  ];
  return { area, scene, rect, shapes };
}

/** The Levels of a scene as plain records (empty on a world without Scene Levels). */
function sceneLevels(
  scene: SceneLike
): { id: string; name: string; bottom: number; top: number }[] {
  return contentsOf(scene.levels).map(l => {
    const elevation = rec(l.elevation);
    return {
      id: typeof l.id === 'string' ? l.id : '',
      name: typeof l.name === 'string' ? l.name : '',
      bottom: typeof elevation?.bottom === 'number' ? elevation.bottom : -Infinity,
      top: typeof elevation?.top === 'number' ? elevation.top : Infinity,
    };
  });
}

/** A Level of the scene by id or name (any case). Throws on none or several. */
function resolveLevel(scene: SceneLike, ref: string): string {
  const all = sceneLevels(scene);
  const byId = all.find(l => l.id === ref);
  if (byId) return byId.id;
  const named = all.filter(l => l.name.toLowerCase() === ref.toLowerCase());
  if (named.length === 1) return named[0].id;
  if (named.length > 1)
    throw new Error(`${named.length} levels are named "${ref}": give the level id`);
  const have = all.map(l => l.name).join(', ');
  throw new Error(`No level "${ref}" on ${quoted(scene.name)}${have ? ` (it has: ${have})` : ''}`);
}

function levelsFor(scene: SceneLike, levelRef?: string): string[] | undefined {
  if (!sceneHasLevels(scene as unknown as Scene)) {
    if (levelRef) throw new Error(`${quoted(scene.name)} has no Scene Levels`);
    return undefined;
  }
  if (levelRef) return [resolveLevel(scene, levelRef)];
  if (globals().game.scenes?.current?.id !== scene.id) return undefined; // every level
  const id = currentLevelId(scene as unknown as Scene);
  return id ? [id] : undefined;
}

/** Room and teleport regions are for the GM: players must not see a box round hidden monsters. */
function visibilityGm(): number {
  return globals().CONST?.REGION_VISIBILITY?.GAMEMASTER ?? 1;
}

/** `create` data of a rectangle room Region (id fixed so a teleport can name it). */
function regionData(
  scene: SceneLike,
  id: string,
  name: string,
  where: Rect | Rec[],
  color: string,
  behaviors: Rec[],
  levelRef?: string,
  levelIds?: string[]
): Rec {
  const data: Rec = {
    _id: id,
    name,
    color,
    shapes: Array.isArray(where)
      ? where
      : [
          {
            type: 'rectangle',
            x: where.x,
            y: where.y,
            width: where.w,
            height: where.h,
            rotation: 0,
          },
        ],
    elevation: { bottom: null, top: null },
    restriction: { enabled: false, type: 'move', priority: 0 },
    visibility: visibilityGm(),
    highlightMode: 'shapes',
    displayMeasurements: false,
    hidden: false,
    locked: false,
    behaviors,
    flags: { [MODULE_ID]: { roomSetup: true } },
  };
  const levels = levelIds ?? levelsFor(scene, levelRef);
  if (levels) data.levels = levels;
  return data;
}

function teleportBehavior(
  destinationUuids: string[],
  request: RoomTeleportRequest,
  name: string
): Rec {
  return {
    _id: newId(),
    type: 'teleportToken',
    name,
    system: {
      destinations: destinationUuids,
      placement: request.placement ?? 'center',
      snap: true,
      choice: request.choice === true,
      revealed: false,
    },
  };
}

function planTeleport(request: RoomTeleportRequest): RoomSetupPlan {
  const from = checkArea(request.from, 'from');
  const to = checkArea(request.to, 'to');
  if (request.placement !== undefined && !PLACEMENTS.includes(request.placement)) {
    throw new Error(`placement must be one of ${PLACEMENTS.join(', ')}`);
  }
  const fromScene = resolveScene(from.scene);
  const toScene = resolveScene(to.scene);
  const warnings: string[] = [];
  const fromRect = areaRect(fromScene, from, 'from', warnings);
  const toRect = areaRect(toScene, to, 'to', warnings);
  if (
    fromScene.id === toScene.id &&
    fromRect.x < toRect.x + toRect.w &&
    toRect.x < fromRect.x + fromRect.w &&
    fromRect.y < toRect.y + toRect.h &&
    toRect.y < fromRect.y + fromRect.h
  ) {
    throw new Error('The entry and the arrival overlap: a token would be teleported again at once');
  }

  const name = (request.name ?? '').trim() || 'Teleport';
  const entryId = newId();
  const arrivalId = newId();
  const entryUuid = `${String(fromScene.uuid)}.Region.${entryId}`;
  const arrivalUuid = `${String(toScene.uuid)}.Region.${arrivalId}`;

  const entry = regionData(
    fromScene,
    entryId,
    name,
    fromRect,
    '#4488ff',
    [teleportBehavior([arrivalUuid], request, `${name} (teleport)`)],
    from.level
  );
  const arrival = regionData(
    toScene,
    arrivalId,
    `${name} (arrival)`,
    toRect,
    '#44cc88',
    request.twoWay ? [teleportBehavior([entryUuid], request, `${name} (back)`)] : [],
    to.level
  );
  if (request.twoWay) {
    warnings.push(
      'Two-way: a token that arrives lands inside the other region; Foundry does not teleport it again until it moves in from outside'
    );
  }

  const ops: GuardedOp[] = [
    {
      kind: 'create',
      documentName: 'Region',
      parentUuid: String(fromScene.uuid),
      data: entry,
      keepId: true,
    },
    {
      kind: 'create',
      documentName: 'Region',
      parentUuid: String(toScene.uuid),
      data: arrival,
      keepId: true,
    },
  ];
  const regions: RoomRegionSummary[] = [
    {
      name,
      sceneName: String(fromScene.name),
      squares: [from.x, from.y, from.width, from.height],
      role: 'entry',
    },
    {
      name: `${name} (arrival)`,
      sceneName: String(toScene.name),
      squares: [to.x, to.y, to.width, to.height],
      role: 'arrival',
    },
  ];
  const where =
    fromScene.id === toScene.id
      ? `on ${quoted(fromScene.name)}`
      : `from ${quoted(fromScene.name)} to ${quoted(toScene.name)}`;
  return {
    summary: `Add a ${request.twoWay ? 'two-way ' : ''}teleport ${quoted(name)} ${where}`,
    ops,
    regions,
    warnings,
  };
}

async function planSpawn(request: RoomSpawnRequest): Promise<RoomSetupPlan> {
  const name = (request.name ?? '').trim();
  if (!name) throw new Error('A spawn needs a room name');
  const area = checkArea(request.area, 'area');
  if (!Array.isArray(request.creatures) || request.creatures.length === 0) {
    throw new Error('A spawn needs at least one creature: { actor, count }');
  }
  const scene = resolveScene(area.scene);
  const warnings: string[] = [];
  const rect = areaRect(scene, area, 'area', warnings);
  const grid = sceneGrid(scene);

  const wanted: { actor: ActorLike; name: string }[] = [];
  const skipped: NonNullable<RoomSetupPlan['skipped']> = [];
  for (const entry of request.creatures) {
    const ref = String(entry?.actor ?? '').trim();
    const count = entry?.count ?? 1;
    if (!ref) throw new Error('Each creature needs an actor id or name');
    if (!Number.isInteger(count) || count < 1 || count > 20) {
      throw new Error(`Creature "${ref}": count must be 1 to 20`);
    }
    const found = resolveActor(ref);
    if (!('actor' in found)) {
      skipped.push({ name: ref, reason: found.reason });
      continue;
    }
    const actor = found.actor;
    for (let i = 0; i < count; i++) wanted.push({ actor, name: actor.name ?? ref });
  }
  if (wanted.length === 0)
    throw new Error(`None of the creatures exist: ${skipped.map(s => s.name).join(', ')}`);
  if (wanted.length > MAX_TOKENS) throw new Error(`One plan places at most ${MAX_TOKENS} tokens`);

  const occupied: Rect[] = contentsOf(scene.tokens).flatMap(t => {
    const src = (rec(t._source) ?? t) as {
      x?: unknown;
      y?: unknown;
      width?: number;
      height?: number;
    };
    return typeof src.x === 'number' && typeof src.y === 'number'
      ? [{ x: src.x, y: src.y, w: (src.width ?? 1) * grid.size, h: (src.height ?? 1) * grid.size }]
      : [];
  });
  const footprints = wanted.map(w => ({
    w: Number(w.actor.prototypeToken?.width) || 1,
    h: Number(w.actor.prototypeToken?.height) || 1,
  }));
  const anchor = { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 };
  const spots = findSpots(grid, rect, occupied, anchor, footprints);

  const asScene = scene as unknown as Scene;
  const level = area.level
    ? levelsFor(scene, area.level)?.[0]
    : sceneHasLevels(asScene)
      ? currentLevelId(asScene)
      : undefined;
  const hidden = request.hidden !== false;
  const roomId = newId();
  const ops: GuardedOp[] = [
    {
      kind: 'create',
      documentName: 'Region',
      parentUuid: String(scene.uuid),
      data: regionData(scene, roomId, name, rect, '#cc8844', [], area.level),
      keepId: true,
    },
  ];
  const tokens: NonNullable<RoomSetupPlan['tokens']> = [];
  for (const [index, entry] of wanted.entries()) {
    const spot = spots[index];
    if (!spot) {
      skipped.push({ name: entry.name, reason: 'no free square left in the room' });
      continue;
    }
    const getDoc = entry.actor.getTokenDocument;
    if (typeof getDoc !== 'function') {
      skipped.push({ name: entry.name, reason: 'Foundry gave no token for this actor' });
      continue;
    }
    const doc = await getDoc.call(entry.actor, { x: spot.x, y: spot.y, hidden }, { parent: scene });
    const data = doc.toObject();
    delete data._id;
    if (level) data.level = level;
    ops.push({ kind: 'create', documentName: 'Token', parentUuid: String(scene.uuid), data });
    tokens.push({ name: entry.name, actorId: entry.actor.id, x: spot.x, y: spot.y });
  }
  if (tokens.length === 0) {
    throw new Error('No creature fits in the room: make the area bigger or clear some tokens');
  }
  if (skipped.length > 0) warnings.push(`${skipped.length} creature(s) left out, see skipped`);

  return {
    summary: `Set up the room ${quoted(name)} on ${quoted(scene.name)} with ${tokens.length} ${hidden ? 'hidden ' : ''}token${tokens.length === 1 ? '' : 's'}`,
    ops,
    regions: [
      {
        name,
        sceneName: String(scene.name),
        squares: [area.x, area.y, area.width, area.height],
        role: 'room',
      },
    ],
    tokens,
    ...(skipped.length > 0 ? { skipped } : {}),
    warnings,
  };
}

const MAX_LEVELS = 10;
const DIFFICULT_TERRAIN = 'dnd5e.difficultTerrain';
const ANTIMAGIC_BEHAVIOR = 'dnd5e.antimagic';
const DARKNESS_MODES = ['override', 'brighten', 'darken'];

function planLevels(request: RoomLevelsRequest): RoomSetupPlan {
  const scene = resolveScene(request.scene);
  if (!sceneHasLevels(scene as unknown as Scene)) {
    throw new Error(
      `${quoted(scene.name)} has no Scene Levels (Foundry 14 scenes do; is this an older world?)`
    );
  }
  const specs = request.levels;
  if (!Array.isArray(specs) || specs.length === 0 || specs.length > MAX_LEVELS) {
    throw new Error(`Give 1 to ${MAX_LEVELS} levels: { name, bottom, top }`);
  }
  const existing = sceneLevels(scene);
  const warnings: string[] = [];
  const names = new Set(existing.map(l => l.name.toLowerCase()));
  const made: NonNullable<RoomSetupPlan['levels']> = [];
  const ops: GuardedOp[] = [];
  for (const spec of specs) {
    const name = String(spec?.name ?? '').trim();
    if (!name) throw new Error('Each level needs a name');
    if (names.has(name.toLowerCase())) {
      throw new Error(`There is already a level named "${name}" (or it is listed twice)`);
    }
    names.add(name.toLowerCase());
    const bottom = spec.bottom;
    const top = spec.top ?? null;
    if (typeof bottom !== 'number' || !Number.isFinite(bottom)) {
      throw new Error(`Level "${name}": bottom must be a number (the floor's elevation)`);
    }
    if (top !== null && (typeof top !== 'number' || !Number.isFinite(top) || top < bottom)) {
      throw new Error(`Level "${name}": top must be a number that is not below bottom`);
    }
    for (const other of [...existing, ...made.map(m => ({ ...m, top: m.top ?? Infinity }))]) {
      const otherName = (other as { name: string }).name;
      if (bottom < other.top && (top ?? Infinity) > other.bottom) {
        warnings.push(`"${name}" overlaps the elevation range of "${otherName}"`);
      }
    }
    const data: Rec = { name, elevation: { bottom, top } };
    if (spec.background) {
      const src = String(spec.background).trim();
      if (!/\.(webp|png|jpe?g|avif|gif|svg|webm|mp4)$/i.test(src)) {
        throw new Error(
          `Level "${name}": background must be an image or video path (.webp, .png, .jpg, .webm)`
        );
      }
      data.background = { src };
    } else {
      warnings.push(`"${name}" has no background image; set one in Foundry`);
    }
    ops.push({ kind: 'create', documentName: 'Level', parentUuid: String(scene.uuid), data });
    made.push({ name, bottom, top });
  }
  if (existing.length > 0) {
    warnings.push(
      `${quoted(scene.name)} already has ${existing.length} level(s): ${existing.map(l => l.name).join(', ')}. The new ones are added, none are changed`
    );
  }
  return {
    summary: `Add ${made.length} Scene Level${made.length === 1 ? '' : 's'} (${made.map(m => m.name).join(', ')}) to ${quoted(scene.name)}`,
    ops,
    regions: [],
    levels: made,
    warnings,
  };
}

function planStairs(request: RoomStairsRequest): RoomSetupPlan {
  const name = (request.name ?? '').trim();
  if (!name) throw new Error('Stairs need a name');
  const warnings: string[] = [];
  if (request.level !== undefined || request.area?.level !== undefined) {
    throw new Error('Stairs join the levels in "levels": leave level out');
  }
  const { area, scene, rect, shapes } = resolvePlace(request, warnings);
  if (!sceneHasLevels(scene as unknown as Scene) || sceneLevels(scene).length < 2) {
    throw new Error(`${quoted(scene.name)} has fewer than two levels: plan the levels first`);
  }
  const ids = request.levels?.length
    ? [...new Set(request.levels.map(ref => resolveLevel(scene, String(ref))))]
    : sceneLevels(scene).map(l => l.id);
  if (ids.length < 2) throw new Error('Stairs join at least two different levels');
  const actions = request.movementActions ?? [];
  const known = Object.keys(
    (globals().CONFIG?.Token?.movement?.actions as Rec | undefined) ?? {}
  ).filter(a => a !== 'displace');
  for (const action of actions) {
    if (known.length > 0 && !known.includes(action)) {
      throw new Error(`Unknown movement action "${action}" (${known.join(', ')})`);
    }
  }
  const behavior: Rec = {
    _id: newId(),
    type: 'changeLevel',
    name: `${name} (change level)`,
    system: { movementActions: actions },
  };
  const levelNames = sceneLevels(scene)
    .filter(l => ids.includes(l.id))
    .map(l => l.name);
  warnings.push(
    `Players see these level names (${levelNames.join(', ')}) in the stairs dialog when they step on it`
  );
  return {
    summary: `Add stairs ${quoted(name)} on ${quoted(scene.name)} joining ${levelNames.join(', ')}`,
    ops: [
      {
        kind: 'create',
        documentName: 'Region',
        parentUuid: String(scene.uuid),
        data: regionData(
          scene,
          newId(),
          name,
          shapes ?? rect,
          '#aa66ff',
          [behavior],
          undefined,
          ids
        ),
        keepId: true,
      },
    ],
    regions: [
      {
        name,
        sceneName: String(scene.name),
        squares: [area.x, area.y, area.width, area.height],
        role: 'stairs',
      },
    ],
    warnings,
  };
}

async function planHazard(request: RoomHazardRequest): Promise<RoomSetupPlan> {
  const name = (request.name ?? '').trim();
  if (!name) throw new Error('A hazard needs a name');
  const warnings: string[] = [];
  const { area, scene, rect, shapes } = resolvePlace(request, warnings);
  // Options that belong to another kind are not used; say so instead of dropping them silently.
  const unused: string[] = [];
  if (request.kind !== 'difficult' && request.magical !== undefined) unused.push('magical');
  if (request.kind !== 'darkness') {
    if (request.darknessMode !== undefined) unused.push('darknessMode');
    if (request.modifier !== undefined) unused.push('modifier');
  }
  if (request.kind !== 'effect' && request.effectUuid !== undefined) unused.push('effectUuid');
  if (unused.length > 0) {
    warnings.push(`${unused.join(', ')} not used for kind ${request.kind}`);
  }
  let behavior: Rec;
  let what: string;
  switch (request.kind) {
    case 'difficult': {
      // Foundry's own movement cost behavior cannot be built next to dnd5e (its schema comes up
      // empty when walk has no terrain rule, seen live on 14.368 + dnd5e 6.0.5), so this uses the
      // system's own difficult terrain behavior (x2 cost, the magical flag decides which creatures can ignore it).
      const models = globals().CONFIG?.RegionBehavior?.dataModels;
      if (models && !(DIFFICULT_TERRAIN in models)) {
        throw new Error(
          'Difficult terrain needs the dnd5e system (its Region behavior is missing)'
        );
      }
      behavior = {
        _id: newId(),
        type: DIFFICULT_TERRAIN,
        name: `${name} (difficult terrain)`,
        system: { magical: request.magical === true },
      };
      what = request.magical === true ? 'magical difficult terrain' : 'difficult terrain';
      break;
    }
    case 'darkness': {
      const mode = request.darknessMode ?? 'darken';
      const index = DARKNESS_MODES.indexOf(mode);
      if (index < 0) throw new Error(`darknessMode must be one of ${DARKNESS_MODES.join(', ')}`);
      const modifier = request.modifier ?? 0.5;
      if (typeof modifier !== 'number' || modifier < 0 || modifier > 1) {
        throw new Error('modifier must be 0 to 1');
      }
      behavior = {
        _id: newId(),
        type: 'adjustDarknessLevel',
        name: `${name} (darkness)`,
        system: { mode: index, modifier },
      };
      what = `darkness (${mode} ${modifier})`;
      break;
    }
    case 'effect': {
      const uuid = String(request.effectUuid ?? '').trim();
      if (!uuid)
        throw new Error('kind effect needs effectUuid: the uuid of an existing ActiveEffect');
      const fromUuid = (globalThis as unknown as { fromUuid?: (u: string) => Promise<Rec | null> })
        .fromUuid;
      const found = fromUuid ? await fromUuid(uuid).catch(() => null) : null;
      if (found?.documentName !== 'ActiveEffect') {
        throw new Error(`No ActiveEffect at ${uuid}`);
      }
      behavior = {
        _id: newId(),
        type: 'applyActiveEffect',
        name: `${name} (effect)`,
        system: { effects: [uuid] },
      };
      what = `effect ${quoted(found.name)}`;
      break;
    }
    case 'antimagic': {
      // dnd5e 6.1 ships an Antimagic status effect and a region behavior that applies it to every
      // token inside (no settings). The system's behavior type must exist.
      // Built dark (D-146): only on a world running dnd5e 6.1.0 or newer.
      const models = globals().CONFIG?.RegionBehavior?.dataModels;
      if (!isDnd5eAtLeast61() || (models && !(ANTIMAGIC_BEHAVIOR in models))) {
        throw new Error(
          'Antimagic needs dnd5e 6.1 or later (its antimagic Region behavior is missing)'
        );
      }
      behavior = {
        _id: newId(),
        type: ANTIMAGIC_BEHAVIOR,
        name: `${name} (antimagic)`,
        system: {},
      };
      what = 'antimagic field';
      warnings.push(
        'Tokens inside get the Antimagic status: their magic items and spells stop working, as in the antimagic field rules'
      );
      break;
    }
    default:
      throw new Error(`kind must be one of difficult, darkness, effect, antimagic`);
  }
  return {
    summary: `Add the hazard ${quoted(name)} (${what}) on ${quoted(scene.name)}`,
    ops: [
      {
        kind: 'create',
        documentName: 'Region',
        parentUuid: String(scene.uuid),
        data: regionData(scene, newId(), name, shapes ?? rect, '#dd4444', [behavior], area.level),
        keepId: true,
      },
    ],
    regions: [
      {
        name,
        sceneName: String(scene.name),
        squares: [area.x, area.y, area.width, area.height],
        role: 'hazard',
      },
    ],
    warnings,
  };
}

const MAX_WHISPER_TEXT = 2000;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** The card text as HTML paragraphs, escaped (stored on the GM-only journal page). */
function cardHtml(text: string): string {
  return escapeHtml(text.replace(/\r\n?/g, '\n'))
    .split(/\n{2,}/)
    .map(p => `<p>${p.replace(/\n/g, '<br>')}</p>`)
    .join('');
}

/**
 * The `executeScript` source of a room card. Foundry loads a Region's behavior source on every
 * client (`gmOnly` only blocks writes), so the card text is NOT in it: the script holds only the
 * uuid of a GM-only journal entry (ownership none, never sent to players). Only the active GM's
 * client reads it and posts a whisper to the GM users.
 */
function whisperScript(journalUuid: string, once: boolean): string {
  return [
    'if (!game.user.isActiveGM) return;',
    `const card = await fromUuid(${JSON.stringify(journalUuid)});`,
    'if (!card) return;',
    'const esc = t => String(t).replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",\'"\':"&quot;"})[c]);',
    'const who = esc(event.data?.token?.name ?? "A token");',
    'const body = card.pages.contents.map(p => p.text?.content ?? "").join("");',
    'await ChatMessage.create({',
    '  whisper: ChatMessage.getWhisperRecipients("GM").map(u => u.id),',
    '  speaker: { alias: "Room card" },',
    '  content: "<h3>" + esc(card.name) + "</h3><p><em>" + who + " entered.</em></p>" + body',
    '});',
    ...(once ? ['await behavior.update({ disabled: true });'] : []),
  ].join('\n');
}

function planWhisper(request: RoomWhisperRequest): RoomSetupPlan {
  const name = (request.name ?? '').trim();
  if (!name) throw new Error('A room whisper needs a name');
  if (name.length > 120) throw new Error('The room name is 120 characters at most');
  const text = (request.text ?? '').trim();
  if (!text) throw new Error('A room whisper needs the card text');
  if (text.length > MAX_WHISPER_TEXT) {
    throw new Error(`The card text is ${text.length} characters: ${MAX_WHISPER_TEXT} at most`);
  }
  const warnings: string[] = [];
  const { area, scene, rect, shapes } = resolvePlace(request, warnings);
  const once = request.once === true;
  const journalId = newId();
  const behavior: Rec = {
    _id: newId(),
    type: 'executeScript',
    name: `${name} (whisper to GM)`,
    system: {
      events: ['tokenMoveIn'],
      source: whisperScript(`JournalEntry.${journalId}`, once),
    },
  };
  warnings.push(
    'Only GMs receive the card (a whisper from the active GM client); it does not post while no GM is logged in',
    'The card text is kept in a GM-only journal entry; the Region name and the entry name are readable by players, so choose a neutral name'
  );
  return {
    summary: `Add the room card ${quoted(name)} (whispered to the GM when a token enters${once ? ', first time only' : ''}) on ${quoted(scene.name)}`,
    ops: [
      {
        kind: 'create',
        documentName: 'JournalEntry',
        data: {
          _id: journalId,
          name: `${name} (room card)`,
          ownership: { default: 0 },
          pages: [
            {
              _id: newId(),
              name: 'Room card',
              type: 'text',
              text: { content: cardHtml(text), format: 1 },
            },
          ],
          flags: { [MODULE_ID]: { roomSetup: true } },
        },
        keepId: true,
      },
      {
        kind: 'create',
        documentName: 'Region',
        parentUuid: String(scene.uuid),
        data: regionData(scene, newId(), name, shapes ?? rect, '#44aadd', [behavior], area.level),
        keepId: true,
      },
    ],
    regions: [
      {
        name,
        sceneName: String(scene.name),
        squares: [area.x, area.y, area.width, area.height],
        role: 'whisper',
      },
    ],
    warnings,
  };
}

/** Build the plan for one request. Throws when nothing would change. */
export async function planRoomSetup(data: unknown): Promise<RoomSetupPlan> {
  requireGm();
  const request = data as RoomSetupRequest | null | undefined;
  switch (request?.action) {
    case 'teleport':
      return planTeleport(request);
    case 'spawn':
      return await planSpawn(request);
    case 'levels':
      return planLevels(request);
    case 'stairs':
      return planStairs(request);
    case 'hazard':
      return await planHazard(request);
    case 'whisper':
      return planWhisper(request);
    case 'practice':
      return planPracticeRoom(request);
    default:
      throw new Error(`Unknown action "${String(rec(data)?.action)}"`);
  }
}
