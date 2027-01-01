// The live stream (/api/stream, sse.ts on the server): one EventSource for the whole page.
// Each event the page uses lands in the TanStack Query cache under its own key,
// so a panel reads it like any other query and re-renders when it changes. EventSource reconnects
// by itself; the server replays what a new connection needs (status, recent errors, ...).
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { callTool } from './api';
import { streamUrl } from './auth';
import { bridgeAway, bridgeBlip, readCombat, type CombatState } from './combat';
import { EMPTY_FEED, addFeedEvents, hasNewGmChange, readFeedEvents, type FeedLog } from './feed';
import { onPrefs } from './prefs';
import { ROLLS_KEY } from './rolls-key';
import { PLAY_SESSION_KEY } from './session';
import type { SpeakerTime } from './spotlight';

/** One Foundry module error or warning (feed/types.ts ModuleError on the server). */
export interface ModuleError {
  id: string;
  timestampMs: number;
  level: 'error' | 'warn';
  message: string;
  stack: string | null;
  /** "module:<id>", "system:<id>" or "world:<id>" from the stack, or null. */
  module: string | null;
}

/** The errors this page has seen, newest first, with counts since the page loaded. */
export interface ModuleErrorLog {
  entries: ModuleError[];
  errors: number;
  warns: number;
}

/** The bridge link (feed/types.ts BridgeStatus on the server). */
export interface BridgeStatus {
  /** Just woken from the dashboard's nap: the reads are old until the next one answers. */
  waking?: boolean;
  controlChannel: 'connected' | 'disconnected';
  foundry: 'reachable' | 'unreachable' | 'unknown';
  lastError: string | null;
  lastPollAt: string | null;
  foundryDownSince: string | null;
  /** The server's clock when it sent this status (ISO); absent from an older server. */
  now?: string;
}

export const BRIDGE_STATUS_KEY = ['stream', 'status'] as const;

/** One extra dot of the health line (server recording-health.ts); absent when all is well. */
export interface RecordingDot {
  tone: 'warn' | 'bad' | 'unknown';
  text: string;
  detail: string;
}

/** The Recorder and Play log dots as the stream last sent them (null = hidden). */
export interface RecordingHealth {
  recorder: RecordingDot | null;
  playLog: RecordingDot | null;
  /** Speaking time per person while a recording runs (spotlight balance); absent otherwise. */
  speaking?: SpeakerTime[];
}

/** What each player character did, tallied from the log (src/spotlight.ts); GM only. */
const SPOTLIGHT_KEY = ['stream', 'spotlight'] as const;

export const RECORDING_HEALTH_KEY = ['stream', 'recording-health'] as const;

/** When the last status event (the server's heartbeat) arrived, ms since the epoch (lib/health.ts). */
export const STREAM_HEARD_KEY = ['stream', 'heard'] as const;

/** The dashboard's own settings (app.ts settingsPayload, GM only); fields the page uses so far. */
export interface DashboardSettings {
  gmActionsEnabled: boolean;
  /** The Obsidian vault the "Open in Obsidian" links point into; null when the mirror is off. */
  obsidian?: { vault: string } | null;
}

/** The world's theme in the query cache: /api/theme on load, the stream's `theme` event after. */
export const THEME_KEY = ['theme'] as const;
export interface WorldTheme {
  theme: string;
}

export const SETTINGS_KEY = ['stream', 'settings'] as const;

/** The Foundry world (app.ts world event, GM only); null while Foundry is not reachable. */
export interface StreamWorld {
  id: string;
  title?: string;
}

export const WORLD_KEY = ['stream', 'world'] as const;

/** The fight the stream last reported (`combat`, GM only, `{combat}`); null when none is active. */
export type { CombatState } from './combat';

export const COMBAT_KEY = ['stream', 'combat'] as const;

/**
 * The session events the stream brought (`events`, GM only), as the Live Feed shows them
 * (lib/feed.ts). Absent until the first `events` message, which the server sends on every
 * connect even when empty.
 */
export const FEED_KEY = ['stream', 'events'] as const;

/**
 * The stream itself (the EventSource), not the bridge behind it: 'open' while it is connected,
 * 'dropped' while the browser is trying to reconnect (the server restarted, the network blinked),
 * 'closed' when the browser gave up and the new connections (startStream) keep failing too, e.g. a
 * link that is no longer valid. Absent before the first answer. The header reads it for every panel at once.
 */
export interface StreamLink {
  state: 'open' | 'dropped' | 'closed';
  /** When the stream got into this state (ms since the epoch). */
  since: number;
}

export const STREAM_LINK_KEY = ['stream', 'link'] as const;

/** The page keeps 150 entries on screen; the server keeps the newest 100. */
const MAX_ERROR_ENTRIES = 150;

export const MODULE_ERRORS_KEY = ['stream', 'errors'] as const;
const EMPTY_LOG: ModuleErrorLog = { entries: [], errors: 0, warns: 0 };

/** Adds a batch to the log: unseen ids only, newest first, capped. */
function addModuleErrors(log: ModuleErrorLog, batch: ModuleError[]): ModuleErrorLog {
  const seen = new Set(log.entries.map(e => e.id));
  const fresh = batch.filter(e => {
    if (seen.has(e.id)) return false;
    seen.add(e.id);
    return true;
  });
  if (fresh.length === 0) return log;
  const warns = fresh.filter(e => e.level === 'warn').length;
  return {
    entries: [...fresh.reverse(), ...log.entries].slice(0, MAX_ERROR_ENTRIES),
    errors: log.errors + fresh.length - warns,
    warns: log.warns + warns,
  };
}

function onErrors(queryClient: QueryClient, data: unknown): void {
  const batch = (data as { errors?: unknown }).errors;
  if (!Array.isArray(batch)) return;
  queryClient.setQueryData<ModuleErrorLog>(MODULE_ERRORS_KEY, log =>
    addModuleErrors(log ?? EMPTY_LOG, batch as ModuleError[])
  );
}

/**
 * The Handouts drawer's data, under GAME_STATE_KEY (guarded.ts) so an apply or an undo refetches
 * it too. Spelled out here because guarded.ts imports this file.
 */
export const HANDOUTS_KEY = ['game', 'handouts'] as const;

/** The Tarokka drawer's reading, under GAME_STATE_KEY for the same reason. */
export const TAROKKA_KEY = ['game', 'tarokka'] as const;

/**
 * Recent Changes' lists (the AI tab and the Everyone tab are the two keys under it), under
 * GAME_STATE_KEY so an apply or an undo from this page reloads them, and the `gm-change` handler
 * below reloads them for a change made in Foundry.
 */
export const CHANGES_KEY = ['game', 'changes'] as const;

/** How long a burst of gm-change events waits before Recent Changes reloads once. */
export const CHANGES_RELOAD_MS = 400;
let changesReload: ReturnType<typeof setTimeout> | null = null;

/** Reloads the Recent Changes lists a panel is showing, once for a burst of changes. */
function scheduleChangesReload(queryClient: QueryClient): void {
  if (changesReload) clearTimeout(changesReload);
  changesReload = setTimeout(() => {
    changesReload = null;
    void queryClient.invalidateQueries({ queryKey: CHANGES_KEY });
  }, CHANGES_RELOAD_MS);
}

/**
 * The session events (oldest first; the same ones come again on a reconnect, and the log adds each
 * id once). A guarded change made in Foundry (the AI changes window, a token the GM moved, ...) is
 * a `gm-change` event: Recent Changes reloads. An event seen before, as the server replays on every
 * reconnect, does not.
 */
export function onEvents(queryClient: QueryClient, data: unknown): void {
  const batch = readFeedEvents((data as { events?: unknown } | null)?.events);
  const before = queryClient.getQueryData<FeedLog>(FEED_KEY);
  queryClient.setQueryData<FeedLog>(FEED_KEY, log => addFeedEvents(log ?? EMPTY_FEED, batch));
  if (hasNewGmChange(before ?? EMPTY_FEED, batch)) scheduleChangesReload(queryClient);
}

/**
 * The bridge link status. Foundry turning reachable again (a restart, a dropped link) reloads
 * Recent Changes: a change made while the link was down sent no `gm-change`,
 * and a load that failed meanwhile would stay failed.
 */
export function onStatus(queryClient: QueryClient, data: unknown): void {
  const before = queryClient.getQueryData<BridgeStatus>(BRIDGE_STATUS_KEY);
  const next = data as BridgeStatus;
  queryClient.setQueryData<BridgeStatus>(BRIDGE_STATUS_KEY, next);
  // The server repeats the status as a heartbeat: this is the watchdog's "last heard".
  queryClient.setQueryData<number>(STREAM_HEARD_KEY, Date.now());
  // `unknown` counts too: a dropped or restarted bridge link reports it, not `unreachable`.
  if (before !== undefined && before.foundry !== 'reachable' && next?.foundry === 'reachable') {
    scheduleChangesReload(queryClient);
  }
}

/** Counts the `combat` events of the stream, so a direct read can tell a newer push arrived. */
let combatSeq = 0;

/** One handler per event this page uses; each puts the event into the query cache. */
const HANDLERS: Record<string, (queryClient: QueryClient, data: unknown) => void> = {
  errors: onErrors,
  // Oldest first; the same events come again on a reconnect, and the log adds each id once.
  events: onEvents,
  // A player opened a handout for the first time (GM only, no payload): the drawer reloads its
  // seen ticks when it is open. A closed drawer loads afresh on its next opening anyway.
  'handouts-seen': queryClient => void queryClient.invalidateQueries({ queryKey: HANDOUTS_KEY }),
  // The session was started or ended from a dashboard window (GM only, no payload): read it again,
  // so another open window follows without waiting for its minute poll.
  'play-session': queryClient => void queryClient.invalidateQueries({ queryKey: PLAY_SESSION_KEY }),
  status: onStatus,
  'recording-health': (queryClient, data) =>
    queryClient.setQueryData<RecordingHealth>(RECORDING_HEALTH_KEY, data as RecordingHealth),
  spotlight: (queryClient, data) => queryClient.setQueryData<unknown>(SPOTLIGHT_KEY, data),
  // A different world opened (GM only, no payload): the old world's events, errors and fight go,
  // and everything read from the game (handouts, changes, ...) is read again.
  reset: queryClient => {
    queryClient.setQueryData<unknown>(SPOTLIGHT_KEY, null);
    // A direct fight read still out is about the old world: it must not put the old fight back.
    combatSeq += 1;
    queryClient.setQueryData<FeedLog>(FEED_KEY, EMPTY_FEED);
    queryClient.setQueryData<ModuleErrorLog>(MODULE_ERRORS_KEY, EMPTY_LOG);
    queryClient.setQueryData<CombatState | null>(COMBAT_KEY, null);
    void queryClient.invalidateQueries({ queryKey: ['game'] });
  },
  settings: (queryClient, data) =>
    queryClient.setQueryData<DashboardSettings>(SETTINGS_KEY, data as DashboardSettings),
  world: (queryClient, data) =>
    queryClient.setQueryData<StreamWorld | null>(WORLD_KEY, (data as StreamWorld | null) ?? null),
  // The world's theme, sent on connect and whenever any page changes it (lib/theme.ts applies it).
  theme: (queryClient, data) => {
    const theme = (data as { theme?: unknown } | null)?.theme;
    if (typeof theme !== 'string') return;
    queryClient.setQueryData<WorldTheme>(THEME_KEY, { theme });
    // A load of /api/theme still on its way is older than this event: it must not overwrite it.
    // Cancelled after the set, so the revert goes back to the event's theme, not to the old state.
    void queryClient.cancelQueries({ queryKey: THEME_KEY });
  },
  // The GM's screen choices for this world (lib/prefs.ts).
  prefs: onPrefs,
  // Who was asked for a roll and who rolled it, newest first (lib/roll-status.ts).
  rolls: (queryClient, data) =>
    queryClient.setQueryData<unknown>(ROLLS_KEY, (data as { rows?: unknown } | null)?.rows),
  // The whole fight (lib/combat.ts), null when none runs: the During layouts and the strip read it.
  combat: (queryClient, data) => {
    combatSeq += 1;
    const combat = readCombat((data as { combat?: unknown } | null)?.combat);
    queryClient.setQueryData<CombatState | null>(COMBAT_KEY, () => combat);
  },
};

/** The wait before the first new connection after the browser gave up on the stream, then doubling. */
const STREAM_RETRY_MIN_MS = 2000;
/** The longest wait between two new connections. */
export const STREAM_RETRY_MAX_MS = 10_000;
/**
 * How many answers in a row the browser must give up on before the header says to reload. A
 * dashboard restart or a tunnel 502 ends in one or two (the retry lands in the gap) and the next
 * new connection gets through; a link that is no longer valid fails every time.
 */
export const STREAM_GIVE_UP_AFTER = 3;

/** The wait before new connection number `failures` (1 is the first): 2, 4, 8, 10, 10, ... s. */
export function streamRetryDelay(failures: number): number {
  return Math.min(STREAM_RETRY_MAX_MS, STREAM_RETRY_MIN_MS * 2 ** Math.max(0, failures - 1));
}

/** No event (the server repeats the status every ~17 s) for this long: the page calls itself not live. */
export const STREAM_WATCHDOG_MS = 45_000;
/** How often the watchdog looks. */
const WATCHDOG_CHECK_MS = 5000;

/** What startStream needs from the page; the tests give it fakes. */
export interface StreamEnv {
  create: () => EventSource;
  schedule: (fn: () => void, ms: number) => () => void;
}

const realEnv = (): StreamEnv => ({
  create: () => new EventSource(streamUrl()),
  schedule: (fn, ms) => {
    const timer = setTimeout(fn, ms);
    return (): void => clearTimeout(timer);
  },
});

/**
 * Opens the stream and keeps it open. The browser reconnects by itself after a network error, but
 * an answer that is not 200 (a 502 from the tunnel, a dashboard that is restarting) sets the source
 * to CLOSED for good. A closed source is dropped and a new one made after a growing wait. Returns
 * what stops it.
 */
export function startStream(queryClient: QueryClient, env: StreamEnv = realEnv()): () => void {
  let source: EventSource | null = null;
  let cancelRetry: (() => void) | null = null;
  let stopped = false;
  let failures = 0;
  let cancelWatch: (() => void) | null = null;
  // Any message from the server counts: the status heartbeat, but also events.
  let lastHeard = Date.now();
  const setLink = (state: StreamLink['state']): void => {
    queryClient.setQueryData<StreamLink>(STREAM_LINK_KEY, link =>
      // A second error while still down keeps the time the stream first went down.
      link?.state === state ? link : { state, since: Date.now() }
    );
  };
  const connect = (): void => {
    cancelRetry = null;
    lastHeard = Date.now();
    const current = env.create();
    source = current;
    current.onopen = (): void => {
      failures = 0;
      setLink('open');
    };
    // The browser reconnects by itself while the source is CONNECTING; CLOSED means it gave up.
    current.onerror = (): void => {
      if (stopped || source !== current) return;
      if (current.readyState !== EventSource.CLOSED) {
        setLink('dropped');
        return;
      }
      failures += 1;
      current.close();
      // Down for a moment is a drop; a link that keeps failing is closed (reload the page).
      setLink(failures >= STREAM_GIVE_UP_AFTER ? 'closed' : 'dropped');
      cancelRetry = env.schedule(connect, streamRetryDelay(failures));
    };
    for (const [event, handle] of Object.entries(HANDLERS)) {
      current.addEventListener(event, e => {
        if (source === current) lastHeard = Date.now();
        try {
          handle(queryClient, JSON.parse((e as MessageEvent<string>).data));
        } catch {
          // A broken event is skipped; the next one carries on.
        }
      });
    }
  };
  // A half-open stream (the laptop slept, a tunnel stalled) never fires onerror. After the
  // watchdog's silence the source is closed and a new one opened, so the page recovers by itself.
  const watch = (): void => {
    cancelWatch = env.schedule(() => {
      if (stopped) return;
      if (cancelRetry === null && Date.now() - lastHeard > STREAM_WATCHDOG_MS) {
        source?.close();
        connect();
      }
      watch();
    }, WATCHDOG_CHECK_MS);
  };
  connect();
  watch();
  return () => {
    stopped = true;
    cancelWatch?.();
    cancelRetry?.();
    source?.close();
  };
}

/** Opens the stream while the page is open. Mounted once, in App. */
export function useDashboardStream(): void {
  const queryClient = useQueryClient();
  useEffect(() => startStream(queryClient), [queryClient]);
}

/**
 * The module errors the stream has brought so far. They live only in the query cache (the server
 * replays its buffer on connect, not on demand), so a queryClient.clear() empties the pane until
 * the next errors event or reconnect.
 */
export function useModuleErrors(): ModuleErrorLog {
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: MODULE_ERRORS_KEY,
    // Filled by the stream, never fetched: read what is there.
    queryFn: () => queryClient.getQueryData<ModuleErrorLog>(MODULE_ERRORS_KEY) ?? EMPTY_LOG,
    staleTime: Infinity,
    gcTime: Infinity,
  });
  return data ?? EMPTY_LOG;
}

/** The events the stream has brought so far; null until its first `events` message. */
export function useFeed(): FeedLog | null {
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: FEED_KEY,
    queryFn: () => queryClient.getQueryData<FeedLog>(FEED_KEY) ?? null,
    staleTime: Infinity,
    gcTime: Infinity,
  });
  return data ?? null;
}

/** The spotlight event as it arrived (null before the first); the lazy card parses it (lib/spotlight.ts), so the entry stays small. */
export function useSpotlight(): unknown {
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: SPOTLIGHT_KEY,
    queryFn: () => queryClient.getQueryData<unknown>(SPOTLIGHT_KEY) ?? null,
    staleTime: Infinity,
    gcTime: Infinity,
  });
  return data ?? null;
}

/** The stream's own state; undefined before it first connects. */
export function useStreamLink(): StreamLink | undefined {
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: STREAM_LINK_KEY,
    queryFn: () => queryClient.getQueryData<StreamLink>(STREAM_LINK_KEY) ?? null,
    staleTime: Infinity,
    gcTime: Infinity,
  });
  return data ?? undefined;
}

/**
 * How long the stream has to stay down before the header says so: a restart of the dashboard
 * server or a blink of the network reconnects within a few seconds, and a mark that comes and
 * goes in that time only worries the GM. A stream the browser gave up on shows at once.
 */
export const STREAM_DROP_GRACE_MS = 5000;

/**
 * What the header shows about the stream at `now`: null while it is fine or has not answered yet,
 * 'dropped' once it has been down for STREAM_DROP_GRACE_MS, 'closed' at once.
 */
export function streamTrouble(
  link: StreamLink | undefined,
  now: number
): 'dropped' | 'closed' | null {
  if (!link || link.state === 'open') return null;
  if (link.state === 'closed') return 'closed';
  return now - link.since >= STREAM_DROP_GRACE_MS ? 'dropped' : null;
}

/** What the header shows about the stream; back is shown at once, down after the grace. */
export function useStreamTrouble(): 'dropped' | 'closed' | null {
  const link = useStreamLink();
  const since = link?.state === 'dropped' ? link.since : null;
  // The `since` of the drop whose grace is over. A timer that fires a millisecond early would
  // find the clock still short, so the timer itself says when the grace is over.
  const [over, setOver] = useState<number | null>(null);
  useEffect(() => {
    if (since === null) return;
    const wait = since + STREAM_DROP_GRACE_MS - Date.now();
    if (wait <= 0) return;
    const timer = setTimeout(() => setOver(since), wait);
    return (): void => clearTimeout(timer);
  }, [since]);
  return streamTrouble(link, over === since ? Number.MAX_SAFE_INTEGER : Date.now());
}

/** The bridge link as the stream last reported it; undefined until the first status event. */
export function useBridgeStatus(): BridgeStatus | undefined {
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: BRIDGE_STATUS_KEY,
    queryFn: () => queryClient.getQueryData<BridgeStatus>(BRIDGE_STATUS_KEY) ?? null,
    staleTime: Infinity,
    gcTime: Infinity,
  });
  return data ?? undefined;
}

/** The Recorder and Play log dots; undefined until the first event. */
export function useRecordingHealth(): RecordingHealth | undefined {
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: RECORDING_HEALTH_KEY,
    queryFn: () => queryClient.getQueryData<RecordingHealth>(RECORDING_HEALTH_KEY) ?? null,
    staleTime: Infinity,
    gcTime: Infinity,
  });
  return data ?? undefined;
}

/** When the stream last brought a status (the heartbeat); null before the first. */
export function useStreamHeardAt(): number | null {
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: STREAM_HEARD_KEY,
    queryFn: () => queryClient.getQueryData<number>(STREAM_HEARD_KEY) ?? null,
    staleTime: Infinity,
    gcTime: Infinity,
  });
  return data ?? null;
}

/** The dashboard settings as the stream last sent them; undefined until the first one. */
export function useDashboardSettings(): DashboardSettings | undefined {
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: SETTINGS_KEY,
    queryFn: () => queryClient.getQueryData<DashboardSettings>(SETTINGS_KEY) ?? null,
    staleTime: Infinity,
    gcTime: Infinity,
  });
  return data ?? undefined;
}

/** The world as the stream last reported it; null until the first world event or while away. */
function useWorld(): StreamWorld | null {
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: WORLD_KEY,
    queryFn: () => queryClient.getQueryData<StreamWorld | null>(WORLD_KEY) ?? null,
    staleTime: Infinity,
    gcTime: Infinity,
  });
  return data ?? null;
}

/** The fight as the stream last said, in the bridge's order; null when none runs. */
export function useCombat(): CombatState | null {
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: COMBAT_KEY,
    queryFn: () => queryClient.getQueryData<CombatState | null>(COMBAT_KEY) ?? null,
    staleTime: Infinity,
    gcTime: Infinity,
  });
  return data ?? null;
}

/**
 * A fight read straight from `get-combat-state`, with the portrait addresses the server already
 * made for the same creatures (the server rewrites them before it streams; a direct read has the
 * raw path, which `readCombat` drops).
 */
export function withKnownPortraits(
  fresh: CombatState | null,
  known: CombatState | null
): CombatState | null {
  if (!fresh) return fresh;
  const imgs = new Map((known?.combatants ?? []).map(c => [c.id, c.img]));
  const fix = (c: CombatState['combatants'][number]): CombatState['combatants'][number] => ({
    ...c,
    img: c.img ?? imgs.get(c.id) ?? null,
  });
  return {
    ...fresh,
    current: fresh.current ? fix(fresh.current) : null,
    combatants: fresh.combatants.map(fix),
  };
}

/** Counts the direct reads, so only the newest one's answer is used. */
let combatReads = 0;

/** The longest a strip write waits for the fight to be read back. */
export const REFRESH_COMBAT_MAX_MS = 2500;

/**
 * Reads the fight now instead of waiting for the server's next poll (item live-strip-instant): a
 * strip write calls this when it lands. A failed read changes nothing; the stream catches up.
 */
export async function refreshCombat(queryClient: QueryClient): Promise<void> {
  const seq = combatSeq;
  const read = ++combatReads;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // Bounded: a slow bridge must not hold the strip's buttons; the poll catches up.
    const raw = await Promise.race([
      callTool<unknown>('get-combat-state', {}),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('slow')), REFRESH_COMBAT_MAX_MS);
      }),
    ]);
    // Only an answer that says whether a fight runs counts; anything else must not end the fight.
    if (typeof (raw as { active?: unknown } | null)?.active !== 'boolean') return;
    // A fight the stream pushed while this read was out is newer than the read: keep the stream's.
    // Nor may an older read land after a newer one (apply, then Undo).
    if (combatSeq !== seq || combatReads !== read) return;
    const known = queryClient.getQueryData<CombatState | null>(COMBAT_KEY) ?? null;
    queryClient.setQueryData<CombatState | null>(
      COMBAT_KEY,
      withKnownPortraits(readCombat(raw), known)
    );
  } catch {
    // The 4 s poll shows it.
  } finally {
    clearTimeout(timer);
  }
}

/** Whether a fight is running, as the stream last said; false until it says. */
export function useCombatActive(): boolean {
  return useCombat()?.active === true;
}

/**
 * How long a failed poll has to keep the bridge in doubt before the panels say it is away: a bit
 * over the 4 s poll interval, so one failed poll that the next one clears is never shown (the
 * status stays `unknown` until a poll succeeds). Only that doubt waits (bridgeBlip): a dropped
 * channel or an unreachable Foundry shows at once, and so does back, and so does a status the
 * panel mounts with.
 */
const AWAY_AFTER_MS = 5000;

/** Whether the bridge is away, as the stream last said (false before the first status). */
export function useBridgeAway(): boolean {
  const status = useBridgeStatus();
  const away = bridgeAway(status);
  const blip = away && bridgeBlip(status);
  const [shown, setShown] = useState(blip);
  // Once shown it stays until the bridge is back: after a dropped link the status goes to
  // "connected, not sure" (a blip by itself) and must not take the mark off the old fight.
  useEffect(() => {
    if (!away) {
      setShown(false);
      return;
    }
    if (!blip) {
      setShown(true);
      return;
    }
    const timer = setTimeout(() => setShown(true), AWAY_AFTER_MS);
    return (): void => clearTimeout(timer);
  }, [away, blip]);
  return away && (!blip || shown);
}

/**
 * An obsidian:// link to a note in this world's folder of the vault,
 * or null until both the vault name and the world id are known.
 */
export function useObsidianFileUrl(relativePath: string): string | null {
  const vault = useDashboardSettings()?.obsidian?.vault;
  const worldId = useWorld()?.id;
  if (!vault || !worldId) return null;
  const file = `Campaigns/${worldId}/${relativePath}`;
  return `obsidian://open?vault=${encodeURIComponent(vault)}&file=${encodeURIComponent(file)}`;
}
