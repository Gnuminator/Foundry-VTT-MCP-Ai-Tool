/**
 * Ask before a GM drags a player's token far.
 *
 * On a map with several floors side by side, a token dropped in the wrong place shows its player the
 * rooms around it, and fog of war remembers them. Foundry gives no warning, so the GM client holds
 * a long drag of a player's token and asks first; Cancel leaves the token where it was, and the
 * player sees nothing. Only mouse drags are held (`movement.method === 'dragging'`): moves from the
 * AI Tool, macros, teleport regions, the keyboard and undo go through as before.
 */
import { MODULE_ID } from './constants.js';

export const FAR_MOVE_SETTING = 'askBeforeFarGmMove';

/** Grid squares a drag may cross before the GM is asked (30 ft at 5 ft a square). */
export const FAR_MOVE_DEFAULT_SQUARES = 6;

/** Tokens dragged together are asked about in one dialog. */
const BATCH_MS = 50;

interface Point {
  x: number;
  y: number;
}

interface MoveToken {
  name?: string;
  hidden?: boolean;
  sight?: { enabled?: boolean };
  actor?: { hasPlayerOwner?: boolean } | null;
  parent?: { tokenVision?: boolean; grid?: { size?: number } } | null;
  move(waypoints: unknown[], options: Record<string, unknown>): Promise<unknown>;
}

type Waypoint = Point & { intermediate?: boolean };

interface Movement {
  method?: string;
  origin?: Point;
  destination?: Point;
  passed?: { waypoints?: Waypoint[] };
  pending?: { waypoints?: Waypoint[] };
  constrainOptions?: unknown;
  autoRotate?: boolean;
  showRuler?: boolean;
}

/** The distance of a move in grid squares, straight from start to end. */
export function squaresMoved(origin: Point, destination: Point, gridSize: number): number {
  if (!(gridSize > 0)) return 0;
  return (
    Math.max(Math.abs(destination.x - origin.x), Math.abs(destination.y - origin.y)) / gridSize
  );
}

/** Whether this move of this token by this user should wait for the GM's answer. */
export function shouldAsk(
  token: MoveToken,
  movement: Movement,
  isGM: boolean,
  limit: number
): boolean {
  if (!isGM || !(limit > 0) || movement.method !== 'dragging') return false;
  if (token.hidden || token.sight?.enabled !== true) return false;
  if (token.actor?.hasPlayerOwner !== true) return false;
  const scene = token.parent;
  if (scene?.tokenVision !== true) return false;
  return farthestSquares(movement, scene.grid?.size ?? 0) > limit;
}

/**
 * The farthest any point of a move is from its start, in grid squares. A drag with Ctrl+click
 * waypoints (or one split at a region) stops at each checkpoint: `destination` is only the end of
 * the first leg, the rest sits in `pending`.
 */
function farthestSquares(movement: Movement, gridSize: number): number {
  const { origin } = movement;
  if (!origin) return 0;
  const points = [
    ...(movement.passed?.waypoints ?? []),
    ...(movement.pending?.waypoints ?? []),
    movement.destination,
  ] as (Point | undefined)[];
  return Math.max(0, ...points.map(point => (point ? squaresMoved(origin, point, gridSize) : 0)));
}

interface Held {
  token: MoveToken;
  movement: Movement;
}

let held: Held[] = [];

/** The dialog text for the held tokens. Names are escaped. */
export function confirmContent(names: string[]): string {
  const escape = (value: string): string =>
    value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const who = names.map(name => `<strong>${escape(name)}</strong>`).join(', ');
  return (
    `<p>Move ${who} that far?</p>` +
    '<p>The player sees everything around the new spot, and the map remembers it.</p>'
  );
}

async function askAndMove(batch: Held[]): Promise<void> {
  const api = (
    foundry.applications as {
      api?: { DialogV2?: { confirm(options: Record<string, unknown>): Promise<unknown> } };
    }
  ).api;
  const answer = await api?.DialogV2?.confirm({
    window: { title: 'Move player token' },
    content: confirmContent(batch.map(h => h.token.name ?? 'the token')),
    yes: { label: 'Move', default: false },
    no: { label: 'Cancel', default: true },
    rejectClose: false,
  });
  if (answer !== true) return;
  // All at once, so a slow or failed move does not hold back the others. Foundry's own
  // continuation drops the filled-in (intermediate) steps too.
  const results = await Promise.allSettled(
    batch.map(async ({ token, movement }) => {
      const waypoints = [
        ...(movement.passed?.waypoints ?? []),
        ...(movement.pending?.waypoints ?? []),
      ].filter(waypoint => !waypoint.intermediate);
      await token.move(waypoints, {
        method: 'api',
        constrainOptions: movement.constrainOptions,
        autoRotate: movement.autoRotate,
        showRuler: movement.showRuler,
      });
    })
  );
  for (const result of results) {
    if (result.status === 'rejected') {
      console.warn(`[${MODULE_ID}] Could not move a token after asking:`, result.reason);
    }
  }
}

/** The `preMoveToken` handler: returns false to hold the move until the GM answers. */
export function onPreMoveToken(
  token: MoveToken,
  movement: Movement,
  isGM: boolean,
  limit: number
): boolean | undefined {
  if (!shouldAsk(token, movement, isGM, limit)) return undefined;
  held.push({ token, movement });
  if (held.length === 1) {
    setTimeout(() => {
      const batch = held;
      held = [];
      askAndMove(batch).catch(error => {
        console.warn(`[${MODULE_ID}] Could not move the token after asking:`, error);
      });
    }, BATCH_MS);
  }
  return false;
}

/** Register the hook. The setting is read on every drag, so a change applies at once. */
export function installFarMoveGuard(): void {
  Hooks.on('preMoveToken', (token: unknown, movement: unknown) => {
    try {
      const settings = game.settings as unknown as { get(scope: string, key: string): unknown };
      return onPreMoveToken(
        token as MoveToken,
        movement as Movement,
        game.user?.isGM === true,
        Number(settings.get(MODULE_ID, FAR_MOVE_SETTING))
      );
    } catch (error) {
      // A broken guard must never stop a token from moving.
      console.warn(`[${MODULE_ID}] Could not check a token drag:`, error);
      return undefined;
    }
  });
}
