/**
 * Who is in a fight (I-193, "Fight here"). Pure: the window hands in the tokens, the grid and a
 * line-of-sight test, and gets back the rows with their ticks and reasons.
 *
 * - Two or more tokens selected: exactly those are ticked.
 * - Else the party (player characters on the scene), plus every creature that is not hidden or
 *   invisible and that a party token can see within {@link SIGHT_FEET} feet (walls and closed
 *   doors block). The test is "can the party see it", not "same room".
 * - Everything else is listed below, unticked, with its reason.
 */

const SIGHT_FEET = 60;
const SIGHT_METRES = 18;

export interface FightToken {
  id: string;
  name: string;
  /** Top left corner in canvas pixels, and the size in grid squares. */
  x: number;
  y: number;
  width: number;
  height: number;
  elevation: number;
  level: string | null;
  hidden: boolean;
  invisible: boolean;
  /** A player character (a `character` with a player owner, or a practice hero). */
  isParty: boolean;
  /** 0 hit points or marked dead. */
  down: boolean;
}

export interface FightGrid {
  /** Pixels per square. */
  size: number;
  /** Feet (or metres) per square. */
  distance: number;
  /** The scene's unit; "m" makes the sight limit 18 instead of 60. */
  units?: string | undefined;
}

export interface Point {
  x: number;
  y: number;
}

export type FightReason =
  | 'hidden'
  | 'invisible'
  | 'wall'
  | 'far'
  | 'floor'
  | 'noParty'
  | 'down'
  | 'notSelected';

export interface FightRow {
  id: string;
  name: string;
  /** Ticked before the GM changes anything. */
  ticked: boolean;
  isParty: boolean;
  hidden: boolean;
  down: boolean;
  /** Why it is not ticked (null when it is). */
  reason: FightReason | null;
  /** Feet to the nearest party token, for sorting (Infinity with no party). */
  feet: number;
}

export const REASON_WORDS: Record<FightReason, string> = {
  hidden: 'hidden',
  invisible: 'invisible',
  wall: 'behind a wall or closed door',
  far: 'too far away',
  floor: 'on another floor',
  noParty: 'no hero on this scene',
  down: '0 hit points',
  notSelected: 'not selected',
};

/** The centres of the squares a token covers. */
export function squareCentres(token: FightToken, size: number): Point[] {
  const across = Math.max(1, Math.round(token.width));
  const down = Math.max(1, Math.round(token.height));
  const stepX = (token.width * size) / across;
  const stepY = (token.height * size) / down;
  const points: Point[] = [];
  for (let i = 0; i < across; i++) {
    for (let j = 0; j < down; j++) {
      points.push({ x: token.x + stepX * (i + 0.5), y: token.y + stepY * (j + 0.5) });
    }
  }
  return points;
}

/** The middle of a token. */
export function centreOf(token: FightToken, size: number): Point {
  return { x: token.x + (token.width * size) / 2, y: token.y + (token.height * size) / 2 };
}

/** Feet between two tokens, nearest square to nearest square, diagonals counting as one. */
export function feetBetween(a: FightToken, b: FightToken, grid: FightGrid): number {
  let nearest = Infinity;
  for (const p of squareCentres(a, grid.size)) {
    for (const q of squareCentres(b, grid.size)) {
      const squares = Math.max(Math.abs(p.x - q.x), Math.abs(p.y - q.y)) / grid.size;
      if (squares < nearest) nearest = squares;
    }
  }
  return Math.max(nearest * grid.distance, Math.abs(a.elevation - b.elevation));
}

interface FightInput {
  tokens: readonly FightToken[];
  /** The ids of the selected tokens (two or more decides the ticks alone). */
  selected: readonly string[];
  grid: FightGrid;
  /** Whether the party token `viewer` has a clear line to the point `to`. */
  sees(viewer: FightToken, to: Point): boolean;
}

type Judgement = { reason: FightReason | null; feet: number };

function judge(token: FightToken, party: FightToken[], input: FightInput): Judgement {
  const feet = party.length
    ? Math.min(...party.map(p => feetBetween(p, token, input.grid)))
    : Infinity;
  if (token.hidden) return { reason: 'hidden', feet };
  if (token.isParty) return { reason: null, feet };
  // A dead monster from an earlier fight is not rolled for.
  if (token.down) return { reason: 'down', feet };
  if (token.invisible) return { reason: 'invisible', feet };
  if (!party.length) return { reason: 'noParty', feet };
  const sameFloor = party.filter(p => p.level === token.level);
  if (!sameFloor.length) return { reason: 'floor', feet };
  const limit = /^m(et|$)/i.test(input.grid.units ?? '') ? SIGHT_METRES : SIGHT_FEET;
  const near = sameFloor.filter(p => feetBetween(p, token, input.grid) <= limit);
  if (!near.length) return { reason: 'far', feet };
  const squares = squareCentres(token, input.grid.size);
  const seen = near.some(p => squares.some(square => input.sees(p, square)));
  return { reason: seen ? null : 'wall', feet };
}

/** The rows: ticked ones first (heroes, then the others by name), then the rest, nearest first. */
export function fightRows(input: FightInput): FightRow[] {
  const bySelection = input.selected.length >= 2 ? new Set(input.selected) : null;
  // A hidden or invisible hero does not see for the party.
  const party = input.tokens.filter(t => t.isParty && !t.hidden);
  const rows = input.tokens.map((token): FightRow => {
    const judged = judge(token, party, input);
    let reason = judged.reason;
    if (bySelection) reason = bySelection.has(token.id) ? null : (reason ?? 'notSelected');
    return {
      id: token.id,
      name: token.name,
      ticked: reason === null,
      isParty: token.isParty,
      hidden: token.hidden,
      down: token.down,
      reason,
      feet: judged.feet,
    };
  });
  return rows.sort((a, b) => {
    if (a.ticked !== b.ticked) return a.ticked ? -1 : 1;
    if (a.ticked) {
      if (a.isParty !== b.isParty) return a.isParty ? -1 : 1;
    } else if (a.feet !== b.feet) {
      return a.feet - b.feet;
    }
    return a.name.localeCompare(b.name);
  });
}
