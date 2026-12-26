/**
 * Where new creature tokens go on a scene. Positions are canvas pixels inside the map itself (the
 * scene rectangle), never in Foundry's padding around it, and never on a token that is already
 * there. Pure, so it is tested without Foundry.
 */

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type Layout = 'random' | 'grid' | 'center' | 'coordinates';

export interface LayoutRequest {
  layout: Layout;
  /** The map in canvas pixels (`scene.dimensions.sceneRect`). */
  map: Box;
  gridSize: number;
  /** One per new token, in grid squares. */
  sizes: { width: number; height: number }[];
  /** Pixel boxes already taken by tokens on the scene. */
  taken: Box[];
  /** Explicit points for `coordinates`; an index without one falls back to the grid layout. */
  coordinates?: { x: number; y: number }[];
  random?: () => number;
}

function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** The free grid square of the map nearest to `want`, or `want` clamped into the map when full. */
function freeSpot(
  want: { x: number; y: number },
  size: { width: number; height: number },
  map: Box,
  gridSize: number,
  taken: Box[]
): { x: number; y: number } {
  const w = size.width * gridSize;
  const h = size.height * gridSize;
  const maxX = map.x + Math.max(0, map.width - w);
  const maxY = map.y + Math.max(0, map.height - h);
  const fits = (x: number, y: number): boolean =>
    x >= map.x &&
    y >= map.y &&
    x <= maxX &&
    y <= maxY &&
    !taken.some(box => overlaps(box, { x, y, width: w, height: h }));

  if (fits(want.x, want.y)) return want;

  let best: { x: number; y: number } | null = null;
  let bestDistance = Infinity;
  for (let y = map.y; y <= maxY; y += gridSize) {
    for (let x = map.x; x <= maxX; x += gridSize) {
      const distance = (x - want.x) ** 2 + (y - want.y) ** 2;
      if (distance < bestDistance && fits(x, y)) {
        best = { x, y };
        bestDistance = distance;
      }
    }
  }
  return (
    best ?? {
      x: Math.min(Math.max(want.x, map.x), maxX),
      y: Math.min(Math.max(want.y, map.y), maxY),
    }
  );
}

/**
 * The part of the map that lies on whole grid squares. Grid lines count from the canvas origin,
 * while a map with a background offset starts between them.
 */
function onGrid(map: Box, gridSize: number): Box {
  const x = Math.ceil(map.x / gridSize) * gridSize;
  const y = Math.ceil(map.y / gridSize) * gridSize;
  return { x, y, width: map.width - (x - map.x), height: map.height - (y - map.y) };
}

export function layoutTokens(request: LayoutRequest): { x: number; y: number }[] {
  const { layout, gridSize, sizes, coordinates } = request;
  const map = onGrid(request.map, gridSize);
  const random = request.random ?? Math.random;
  const taken = [...request.taken];
  // Counted once: a column count that grew per token put the fifth one on top of another.
  const columns = Math.max(1, Math.ceil(Math.sqrt(sizes.length)));
  // One free square between tokens, counted from the largest creature.
  const pitch = (Math.max(1, ...sizes.map(s => Math.max(s.width, s.height))) + 1) * gridSize;

  const preferred = (index: number): { x: number; y: number } => {
    if (layout === 'center') {
      return {
        x: map.x + Math.floor(map.width / 2 / gridSize) * gridSize + index * pitch,
        y: map.y + Math.floor(map.height / 2 / gridSize) * gridSize,
      };
    }
    if (layout === 'random') {
      return {
        x: map.x + Math.floor((random() * map.width) / gridSize) * gridSize,
        y: map.y + Math.floor((random() * map.height) / gridSize) * gridSize,
      };
    }
    return {
      x: map.x + gridSize + (index % columns) * pitch,
      y: map.y + gridSize + Math.floor(index / columns) * pitch,
    };
  };

  return sizes.map((size, index) => {
    const given = layout === 'coordinates' ? coordinates?.[index] : undefined;
    const position = given ?? freeSpot(preferred(index), size, map, gridSize, taken);
    taken.push({ ...position, width: size.width * gridSize, height: size.height * gridSize });
    return position;
  });
}
