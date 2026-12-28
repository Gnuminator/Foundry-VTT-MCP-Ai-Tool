import { afterEach, describe, expect, it, vi } from 'vitest';
import { confirmContent, onPreMoveToken, shouldAsk, squaresMoved } from './far-move-guard.js';

type Fake = Parameters<typeof shouldAsk>[0] & Parameters<typeof shouldAsk>[1];

const token = (over: Record<string, unknown> = {}): Fake => ({
  name: 'Gideon',
  hidden: false,
  sight: { enabled: true },
  actor: { hasPlayerOwner: true },
  parent: { tokenVision: true, grid: { size: 100 } },
  move: vi.fn(async () => true),
  ...over,
});

const drag = (dx: number, over: Record<string, unknown> = {}): Record<string, unknown> => ({
  method: 'dragging',
  origin: { x: 0, y: 0 },
  destination: { x: dx, y: 0 },
  passed: { waypoints: [{ x: dx, y: 0 }] },
  pending: { waypoints: [] },
  ...over,
});

describe('far move guard', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('measures squares straight, the longer side', () => {
    expect(squaresMoved({ x: 0, y: 0 }, { x: 300, y: -900 }, 100)).toBe(9);
    expect(squaresMoved({ x: 0, y: 0 }, { x: 300, y: 0 }, 0)).toBe(0);
  });

  it('asks only for a GM mouse drag past the limit of a seeing player token', () => {
    expect(shouldAsk(token(), drag(700), true, 6)).toBe(true);
    expect(shouldAsk(token(), drag(600), true, 6)).toBe(false);
    expect(shouldAsk(token(), drag(700), false, 6)).toBe(false);
    expect(shouldAsk(token(), drag(700), true, 0)).toBe(false);
    expect(shouldAsk(token(), drag(700, { method: 'api' }), true, 6)).toBe(false);
    expect(shouldAsk(token({ hidden: true }), drag(700), true, 6)).toBe(false);
    expect(shouldAsk(token({ sight: { enabled: false } }), drag(700), true, 6)).toBe(false);
    expect(shouldAsk(token({ actor: { hasPlayerOwner: false } }), drag(700), true, 6)).toBe(false);
    expect(
      shouldAsk(token({ parent: { tokenVision: false, grid: { size: 100 } } }), drag(700), true, 6)
    ).toBe(false);
  });

  it('measures the whole path, not only the first leg of a waypoint drag', () => {
    const legs = drag(300, { pending: { waypoints: [{ x: 2000, y: 0 }] } });
    expect(shouldAsk(token(), legs, true, 6)).toBe(true);
    // out and back again
    const back = drag(0, { passed: { waypoints: [{ x: 900, y: 0 }] } });
    expect(shouldAsk(token(), back, true, 6)).toBe(true);
  });

  it('escapes names in the dialog', () => {
    expect(confirmContent(['<b>&'])).toContain('&lt;b&gt;&amp;');
  });

  const run = async (answer: unknown, tokens = [token()]): Promise<ReturnType<typeof vi.fn>> => {
    vi.useFakeTimers();
    const confirm = vi.fn(async () => answer);
    vi.stubGlobal('foundry', { applications: { api: { DialogV2: { confirm } } } });
    for (const t of tokens) expect(onPreMoveToken(t, drag(900), true, 6)).toBe(false);
    await vi.runAllTimersAsync();
    return confirm;
  };

  it('leaves the token when the GM cancels', async () => {
    const t = token();
    await run(false, [t]);
    expect(t.move).not.toHaveBeenCalled();
  });

  it('moves once, as an api move, after one question for the whole group', async () => {
    const a = token();
    const b = token({ name: 'Ask' });
    const confirm = await run(true, [a, b]);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(a.move).toHaveBeenCalledWith(
      [{ x: 900, y: 0 }],
      expect.objectContaining({ method: 'api' })
    );
    expect(b.move).toHaveBeenCalledTimes(1);
  });

  it('replays every leg without the filled-in steps, with the drag options', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('foundry', {
      applications: { api: { DialogV2: { confirm: vi.fn(async () => true) } } },
    });
    const t = token();
    const move = drag(300, {
      passed: {
        waypoints: [
          { x: 100, y: 0, intermediate: true },
          { x: 300, y: 0 },
        ],
      },
      pending: { waypoints: [{ x: 2000, y: 0 }] },
      constrainOptions: { ignoreWalls: true },
    });
    expect(onPreMoveToken(t, move, true, 6)).toBe(false);
    await vi.runAllTimersAsync();
    expect(t.move).toHaveBeenCalledWith(
      [
        { x: 300, y: 0 },
        { x: 2000, y: 0 },
      ],
      expect.objectContaining({ constrainOptions: { ignoreWalls: true } })
    );
  });

  it('lets other moves through', () => {
    expect(onPreMoveToken(token(), drag(100), true, 6)).toBeUndefined();
  });
});
