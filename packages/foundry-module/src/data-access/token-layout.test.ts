import { describe, expect, it } from 'vitest';

import { layoutTokens, type Box, type LayoutRequest } from './token-layout.js';

// A 1000 by 800 map with 200 px of padding around it, as Foundry adds.
const map: Box = { x: 200, y: 200, width: 1000, height: 800 };
const medium = { width: 1, height: 1 };

type Point = { x: number; y: number };
type Size = { width: number; height: number };

const layout = (over: Partial<LayoutRequest>): Point[] =>
  layoutTokens({ layout: 'grid', map, gridSize: 100, sizes: [medium], taken: [], ...over });

const boxes = (positions: Point[], sizes: Size[] = positions.map(() => medium)): Box[] =>
  positions.map((p, i) => ({
    ...p,
    width: (sizes[i] ?? medium).width * 100,
    height: (sizes[i] ?? medium).height * 100,
  }));

const inside = (b: Box): boolean =>
  b.x >= map.x && b.y >= map.y && b.x + b.width <= 1200 && b.y + b.height <= 1000;

const overlapping = (list: Box[]): boolean =>
  list.some((a, i) =>
    list
      .slice(i + 1)
      .some(
        b =>
          a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
      )
  );

describe('layoutTokens', () => {
  it('starts inside the map, not in the padding around it', () => {
    expect(layout({})).toEqual([{ x: 300, y: 300 }]);
  });

  it.each(['grid', 'center', 'random'] as const)(
    'puts twelve %s tokens in the map with none on another',
    kind => {
      const sizes = Array.from({ length: 12 }, () => medium);
      const placed = boxes(layout({ layout: kind, sizes }));
      expect(placed.every(inside)).toBe(true);
      expect(overlapping(placed)).toBe(false);
    }
  );

  it('keeps large creatures apart', () => {
    const large = { width: 2, height: 2 };
    const sizes = [large, large, large, large, large];
    const placed = boxes(layout({ sizes }), sizes);
    expect(placed.every(inside)).toBe(true);
    expect(overlapping(placed)).toBe(false);
  });

  it('moves off a token that is already there', () => {
    const taken = [{ x: 300, y: 300, width: 100, height: 100 }];
    expect(overlapping([...taken, ...boxes(layout({ taken }))])).toBe(false);
  });

  it('keeps explicit coordinates and lays out the rest', () => {
    const placed = layout({
      layout: 'coordinates',
      sizes: [medium, medium],
      coordinates: [{ x: 777, y: 888 }],
    });
    expect(placed[0]).toEqual({ x: 777, y: 888 });
    expect(boxes(placed.slice(1)).every(inside)).toBe(true);
  });

  it.each(['grid', 'center', 'random'] as const)(
    'keeps %s tokens on grid squares when the map starts between them',
    kind => {
      const offset = { x: 163, y: 188, width: 1000, height: 800 };
      const sizes = Array.from({ length: 5 }, () => medium);
      for (const p of layout({ layout: kind, map: offset, sizes })) {
        expect([p.x % 100, p.y % 100]).toEqual([0, 0]);
        expect(p.x).toBeGreaterThanOrEqual(offset.x);
        expect(p.y).toBeGreaterThanOrEqual(offset.y);
      }
    }
  );

  it('still answers when the map is full', () => {
    const tiny = { x: 0, y: 0, width: 100, height: 100 };
    const placed = layoutTokens({
      layout: 'grid',
      map: tiny,
      gridSize: 100,
      sizes: [medium, medium],
      taken: [],
    });
    expect(placed).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 0 },
    ]);
  });
});
