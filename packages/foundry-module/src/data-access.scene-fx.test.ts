/**
 * Tests for the one direct scene-dressing write left in the `scene-fx` domain of
 * `FoundryDataAccess`: `playPlaylist` (I-112). Templates, darkness and light, map
 * notes and loot are planned by `scene-plan.ts` (`scene-plan.test.ts`).
 *
 * Harness gap worked around locally: `game.playlists` is empty, so playlists with
 * `playAll`/`stopAll` stubs are pushed onto `world.playlists`.
 */

import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { createTestWorld, type TestWorld } from './test-support/foundry-mock/index.js';
import { FoundryDataAccess } from './data-access.js';

let world: TestWorld;
let restore: () => void;
let da: FoundryDataAccess;

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  world = createTestWorld();
  restore = world.install();
  da = new FoundryDataAccess();
});

afterEach(() => {
  restore();
  vi.restoreAllMocks();
});

function addPlaylist(
  name: string,
  extra: { mode?: number; playing?: boolean; sounds?: { playing?: boolean }[] } = {}
): {
  playAll: Mock;
  stopAll: Mock;
} {
  const playAll = vi.fn(() => Promise.resolve());
  const stopAll = vi.fn(() => Promise.resolve());
  const sounds = extra.sounds ?? [{ playing: false }];
  world.playlists.add({
    id: name,
    name,
    mode: extra.mode ?? 0,
    playing: extra.playing ?? false,
    sounds: { size: sounds.length, contents: sounds },
    playAll,
    stopAll,
  } as any);
  return { playAll, stopAll };
}

describe('FoundryDataAccess: playPlaylist', () => {
  it('plays a named playlist (case-insensitive) and reports the action', async () => {
    const { playAll, stopAll } = addPlaylist('Tavern');

    const result = await da.playPlaylist({ playlistName: 'tavern' });

    expect(playAll).toHaveBeenCalledTimes(1);
    expect(stopAll).not.toHaveBeenCalled();
    expect(result).toEqual({ success: true, playlist: 'play "Tavern"' });
  });

  it('stops a named playlist when the action is stop', async () => {
    const { playAll, stopAll } = addPlaylist('Battle');

    const result = await da.playPlaylist({ playlistName: 'Battle', action: 'stop' });

    expect(stopAll).toHaveBeenCalledTimes(1);
    expect(playAll).not.toHaveBeenCalled();
    expect(result.playlist).toBe('stop "Battle"');
  });

  it('stops the other playing playlists, but not soundboards or idle ones', async () => {
    const tavern = addPlaylist('Tavern', { playing: true });
    const rain = addPlaylist('Rain', { sounds: [{ playing: true }] });
    const soundboard = addPlaylist('Doors', { mode: -1, sounds: [{ playing: true }] });
    const idle = addPlaylist('Idle');
    const battle = addPlaylist('Battle');

    const result = await da.playPlaylist({ playlistName: 'Battle' });

    expect(tavern.stopAll).toHaveBeenCalledTimes(1);
    expect(rain.stopAll).toHaveBeenCalledTimes(1);
    expect(soundboard.stopAll).not.toHaveBeenCalled();
    expect(idle.stopAll).not.toHaveBeenCalled();
    expect(battle.playAll).toHaveBeenCalledTimes(1);
    expect(result.playlist).toBe('play "Battle" (stopped "Tavern", "Rain")');
  });

  it('fails for a playlist that does not exist and names the ones that do', async () => {
    addPlaylist('Tavern');

    await expect(da.playPlaylist({ playlistName: 'Nonexistent' })).rejects.toThrow(
      'Playlist not found: Nonexistent. Playlists: "Tavern".'
    );
  });

  it('fails for an empty playlist and for a soundboard, and stops nothing', async () => {
    const tavern = addPlaylist('Tavern', { playing: true });
    const empty = addPlaylist('Empty', { sounds: [] });
    const board = addPlaylist('Doors', { mode: -1 });

    await expect(da.playPlaylist({ playlistName: 'Empty' })).rejects.toThrow('has no sounds');
    await expect(da.playPlaylist({ playlistName: 'Doors' })).rejects.toThrow('is a soundboard');
    expect(tavern.stopAll).not.toHaveBeenCalled();
    expect(empty.playAll).not.toHaveBeenCalled();
    expect(board.playAll).not.toHaveBeenCalled();
  });

  it('throws when no playlist name is given', async () => {
    await expect(da.playPlaylist({})).rejects.toThrow('playlistName is required');
  });
});
