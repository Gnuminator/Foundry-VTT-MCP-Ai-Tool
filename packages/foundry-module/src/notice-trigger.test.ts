import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const server = vi.hoisted(() => ({
  listSpots: vi.fn(),
  claimSpot: vi.fn(),
  knownReady: vi.fn(),
}));
vi.mock('./notice-server.js', () => server);

import { cardForMessage, lowCardCorner } from './notice-card.js';
import { handleMove, type TriggerToken } from './notice-trigger.js';

const player = { id: 'player', isGM: false };
const gm = { id: 'gm', isGM: true };
const created = vi.fn();

function token(score: number, inside = ['region']): TriggerToken {
  return {
    id: 'token',
    actor: {
      id: 'hero',
      name: 'Hero',
      type: 'character',
      system: { skills: { prc: { passive: score }, inv: { passive: 10 } } },
      testUserPermission: (user: unknown) => (user as { id: string }).id === 'player',
    },
    parent: { id: 'scene', regions: [{ id: 'region' }, { id: 'other' }] },
    segmentizeRegionMovementPath: region => (inside.includes(region.id) ? [{ type: 1 }] : []),
  };
}

const movement = { origin: { x: 0, y: 0 }, passed: { waypoints: [{ x: 100, y: 0 }] } };

beforeEach(() => {
  vi.stubGlobal('game', {
    user: { id: 'gm', isGM: true },
    users: Object.assign([player, gm], { activeGM: gm }),
  });
  vi.stubGlobal('ChatMessage', { create: created });
  server.listSpots.mockResolvedValue([{ regionId: 'region', sceneId: 'scene' }]);
  server.claimSpot.mockResolvedValue({ claimed: true, text: 'A <draught>.' });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('the Notice trigger', () => {
  it('whispers the line to the mover and the GM, with the sheet score', async () => {
    await handleMove(token(14), movement, player);
    expect(server.claimSpot).toHaveBeenCalledWith(
      expect.objectContaining({ actorId: 'hero', prc: 14, inv: 10, regionId: 'region' })
    );
    const message = created.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(message.whisper).toEqual(['player', 'gm']);
    expect(message.content).toContain('A &lt;draught&gt;.');
    expect(cardForMessage(message as never, 'player')?.text).toBe('A <draught>.');
    expect(cardForMessage(message as never, 'gm')).toBeNull();
  });

  it('posts nothing when the server says no', async () => {
    server.claimSpot.mockResolvedValue({ claimed: false });
    await handleMove(token(10), movement, player);
    expect(created).not.toHaveBeenCalled();
  });

  it('warns about a silent server only for a spot known to be waiting', async () => {
    const warn = vi.fn();
    vi.stubGlobal('ui', { notifications: { warn } });
    server.listSpots.mockRejectedValue(new Error('down'));
    await handleMove(token(14), movement, player);
    expect(warn).not.toHaveBeenCalled();
    server.knownReady.mockReturnValue(true);
    await handleMove(token(14), movement, player);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('did not answer'));
  });

  it('gives the GM the line when the whisper cannot be posted', async () => {
    const warn = vi.fn();
    vi.stubGlobal('ui', { notifications: { warn } });
    created.mockRejectedValueOnce(new Error('no'));
    await handleMove(token(14), movement, player);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('A <draught>.'));
  });

  it('ignores a token the GM moves, and a player who does not own it', async () => {
    await handleMove(token(14), movement, gm);
    await handleMove(token(14), movement, { id: 'someone', isGM: false });
    expect(server.listSpots).not.toHaveBeenCalled();
  });

  it('does not ask the server when the move enters no Region', async () => {
    await handleMove(token(14, []), movement, player);
    expect(server.listSpots).not.toHaveBeenCalled();
  });

  it('does nothing on a GM browser that is not the active one', async () => {
    (globalThis as unknown as { game: { user: { id: string } } }).game.user.id = 'second';
    await handleMove(token(14), movement, player);
    expect(server.listSpots).not.toHaveBeenCalled();
  });
});

describe('the low card position', () => {
  const card = { width: 400, height: 100 };
  const screen = { width: 1600, height: 900 };

  it('sits under the token, never in the upper part or off the screen', () => {
    expect(lowCardCorner({ x: 800, y: 700 }, card, screen)).toEqual({ x: 600, y: 760 });
    expect(lowCardCorner({ x: 0, y: 100 }, card, screen)).toEqual({ x: 12, y: 540 });
    expect(lowCardCorner(null, card, screen)).toEqual({ x: 600, y: 648 });
  });
});
