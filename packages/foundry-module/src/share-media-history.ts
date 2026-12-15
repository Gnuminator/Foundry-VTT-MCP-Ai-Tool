/**
 * Share Media (third-party) compat: players saw an empty "Media History" tab.
 *
 * Share Media stores, per shared picture, the ids of the non-GM players who were ONLINE when the
 * GM shared it, and a player's history shows only entries that list their own id. A picture shared
 * to "all users" while nobody (or only some of the players) was online therefore never shows for
 * the others, so the history looked empty to players.
 *
 * Fix, on a GM client only: every entry that was shared to all users lists every player (a user
 * who is not a GM and is not on Share Media's blacklist). It runs once when the GM loads and after
 * every share (Share Media's own `shareMedia.storeMedia` hook). Entries shared to chosen users are
 * left alone. A player sees the history as it was stored when the page loaded, so players who are
 * online reload to see an older share.
 */
import { MODULE_ID } from './constants.js';

const SHARE_MEDIA_ID = 'share-media';
const HISTORY_SETTING = 'mediaHistory';
const BLACKLIST_SETTING = 'blacklistSettings';
/** Share Media's `LAYERS_OPTIONS.usersAll.value`: the entry was shared to all users. */
const ALL_USERS = 'all';

/** One stored history entry, as far as this module reads it. */
export interface MediaHistoryEntry {
  id?: string;
  settings?: { optionValue?: string; targetUsers?: string[]; [key: string]: unknown };
  [key: string]: unknown;
}

/**
 * The history with every "shared to all users" entry listing all of `playerIds`. Returns null when
 * nothing needs to change (so the caller writes nothing); the input is never changed.
 */
export function widenHistory(
  history: Record<string, MediaHistoryEntry>,
  playerIds: readonly string[]
): Record<string, MediaHistoryEntry> | null {
  let changed = false;
  const result: Record<string, MediaHistoryEntry> = {};
  for (const [key, entry] of Object.entries(history)) {
    const settings = entry?.settings;
    if (settings?.optionValue !== ALL_USERS) {
      result[key] = entry;
      continue;
    }
    const current = Array.isArray(settings.targetUsers) ? settings.targetUsers : [];
    const merged = [...new Set([...current, ...playerIds])];
    if (merged.length === current.length) {
      result[key] = entry;
      continue;
    }
    changed = true;
    result[key] = { ...entry, settings: { ...settings, targetUsers: merged } };
  }
  return changed ? result : null;
}

interface SettingsLike {
  get(scope: string, key: string): unknown;
  set(scope: string, key: string, value: unknown): Promise<unknown>;
}

interface UserLike {
  id: string;
  isGM: boolean;
}

interface CollectionLike {
  set(key: string, value: unknown): unknown;
}

/** Widen the stored Share Media history now. Resolves true when it wrote something. */
async function widenShareMediaHistory(): Promise<boolean> {
  const g = game as unknown as {
    user?: UserLike;
    users?: Iterable<UserLike>;
    settings: SettingsLike;
    modules: { get(id: string): { active?: boolean } | undefined };
    [key: string]: unknown;
  };
  if (!g.user?.isGM || !g.modules.get(SHARE_MEDIA_ID)?.active) return false;

  const stored = g.settings.get(SHARE_MEDIA_ID, HISTORY_SETTING);
  if (stored === null || typeof stored !== 'object') return false;

  let blacklist: string[] = [];
  try {
    const raw = g.settings.get(SHARE_MEDIA_ID, BLACKLIST_SETTING);
    if (Array.isArray(raw)) blacklist = raw.filter((id): id is string => typeof id === 'string');
  } catch {
    // An older Share Media without the blacklist: nobody is excluded.
  }
  const playerIds = [...(g.users ?? [])]
    .filter(u => !u.isGM && !blacklist.includes(u.id))
    .map(u => u.id);
  if (playerIds.length === 0) return false;

  const widened = widenHistory(stored as Record<string, MediaHistoryEntry>, playerIds);
  if (!widened) return false;
  await g.settings.set(SHARE_MEDIA_ID, HISTORY_SETTING, widened);

  // Share Media keeps its own copy and writes it back on the next share: keep that copy current.
  const collection = g['shm-media-collection'] as CollectionLike | undefined;
  if (collection && typeof collection.set === 'function') {
    for (const [key, entry] of Object.entries(widened)) collection.set(key, entry);
  }
  return true;
}

/** Run the widening on a GM client, now and after every share. Never throws. */
export function installShareMediaHistoryFix(): void {
  if (!(game as unknown as { user?: UserLike }).user?.isGM) return;
  const run = (): void => {
    widenShareMediaHistory().catch(error => {
      console.warn(`[${MODULE_ID}] Could not widen the Share Media history:`, error);
    });
  };
  run();
  Hooks.on('shareMedia.storeMedia', run);
}
