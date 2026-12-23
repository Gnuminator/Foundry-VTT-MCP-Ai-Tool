import type { PlayPlaylistRequest } from '@gnuminator/shared';
import * as shared from './shared.js';

/** The parts of a Playlist document this reads. */
interface PlaylistView {
  name?: string | null;
  mode?: number;
  playing?: boolean;
  sounds?: { size?: number; contents?: { playing?: boolean }[] };
  playAll(): Promise<unknown>;
  stopAll(): Promise<unknown>;
}

/** A soundboard (mode -1) plays its sounds one by one and can't be started as a whole. */
function isSoundboard(playlist: PlaylistView): boolean {
  const consts = (globalThis as { CONST?: { PLAYLIST_MODES?: { DISABLED?: number } } }).CONST;
  return playlist.mode === (consts?.PLAYLIST_MODES?.DISABLED ?? -1);
}

function isPlaying(playlist: PlaylistView): boolean {
  return Boolean(playlist.playing) || Boolean(playlist.sounds?.contents?.some(s => s.playing));
}

/**
 * Scene FX domain: the one scene-dressing write that stays direct, playing or
 * stopping a playlist. Everything else (templates, darkness and light, map
 * notes, loot) is planned by `scene-plan.ts` and applied through the guarded
 * write system (I-112); music leaves nothing to undo.
 */
export class SceneFxDataAccess {
  /**
   * Resolve a playlist by name and play or stop it (default: play). Playing changes the music:
   * other playing playlists are stopped first, soundboards are left alone. A playlist that does
   * not exist, has no sounds or is a soundboard is an error, not a success that stays silent.
   */
  async playPlaylist(data: PlayPlaylistRequest): Promise<{ success: true; playlist: string }> {
    shared.validateFoundryState();
    const playlistName = data.playlistName;
    if (!playlistName) {
      throw new Error('playlistName is required');
    }
    const all = Array.from((game.playlists ?? []) as unknown as Iterable<PlaylistView>);
    const wanted = playlistName.toLowerCase();
    const pl =
      all.find(p => p.name === playlistName) ?? all.find(p => p.name?.toLowerCase() === wanted);
    if (!pl) {
      const names = all.map(p => `"${p.name}"`).join(', ');
      throw new Error(`Playlist not found: ${playlistName}. Playlists: ${names || 'none'}.`);
    }

    if ((data.action ?? 'play') === 'stop') {
      await pl.stopAll();
      return { success: true, playlist: `stop "${pl.name}"` };
    }

    if (isSoundboard(pl)) {
      throw new Error(
        `Playlist "${pl.name}" is a soundboard: its sounds are played one by one, not as a playlist. Pick another playlist.`
      );
    }
    if ((pl.sounds?.size ?? pl.sounds?.contents?.length ?? 0) === 0) {
      throw new Error(`Playlist "${pl.name}" has no sounds, so nothing would play.`);
    }

    const stopped = all.filter(other => other !== pl && !isSoundboard(other) && isPlaying(other));
    for (const other of stopped) {
      await other.stopAll();
    }
    await pl.playAll();

    const note = stopped.length ? ` (stopped ${stopped.map(p => `"${p.name}"`).join(', ')})` : '';
    return { success: true, playlist: `play "${pl.name}"${note}` };
  }
}
