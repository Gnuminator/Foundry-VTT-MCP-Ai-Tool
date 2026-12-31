import type { Logger } from '../logger.js';
import {
  ChannelError,
  type McpControlClient,
  TimeoutError,
  ToolError,
} from './mcp-control-client.js';
import type {
  BridgeStatus,
  Combatant,
  CombatState,
  FoundryReachability,
  GameFeed,
  GameFeedHandlers,
  ModuleError,
  SessionEvent,
} from './types.js';

/**
 * Polling implementation of `GameFeed`.
 *
 * - Polls `get-recent-events` every `pollIntervalMs`, using the returned
 *   `latestTimestamp` as the incremental cursor so only new events come back.
 * - Polls `get-combat-state` every `combatPollIntervalMs` for the tracker.
 *
 * Hardened for a backend that cycles/half-opens and is contended by multiple
 * clients:
 *  - Re-entrancy guards so a slow poll never overlaps itself.
 *  - Cursor + backfill reset on every (re)connect so a restarted/cleared event
 *    log is re-read instead of silently skipped.
 *  - Monotonic, boundary-safe cursor advance (out-of-order replies can't rewind
 *    it; a quiet first poll never seeds an exclusive boundary that drops events).
 *  - Typed-error classification with hysteresis so a transient/contended failure
 *    or a dead transport doesn't flap the Foundry-reachability badge.
 *
 * A failed poll never throws out of the feed: it downgrades the reported status
 * and retries on the next tick.
 */

/**
 * Every Nth event poll ignores the cursor and reads the newest events again, so an event that
 * landed behind the cursor (a Foundry clock that stepped back, a second GM browser whose clock is
 * behind) still shows within a few polls. Events already passed on are skipped by id.
 */
const RESYNC_EVERY_POLLS = 8;

/** While asleep: new events once a minute (the light check), the rest every ten minutes. */
const SLEEPING_EVENTS_MS = 60_000;
const SLEEPING_SLOW_MS = 10 * 60_000;

/** How many events a resync reads: as many as one cursor read, so a burst is not cut. */
const RESYNC_LIMIT = 100;

/** How many delivered event ids the feed remembers to skip a re-read. */
const MAX_DELIVERED_IDS = 500;

/** Consecutive unexplained tool failures before declaring Foundry unreachable. */
const FOUNDRY_FAILURE_THRESHOLD = 3;

interface RecentEventsResponse {
  success?: boolean;
  events?: SessionEvent[];
  latestTimestamp?: string | null;
  serverTime?: string;
}

interface RawCombatResponse {
  success?: boolean;
  active?: boolean;
  round?: number;
  turn?: number;
  current?: Combatant | null;
  combatants?: Combatant[];
}

interface RawModuleErrorsResponse {
  success?: boolean;
  count?: number;
  errors?: ModuleError[];
}

export interface PollingFeedOptions {
  pollIntervalMs: number;
  combatPollIntervalMs: number;
  /** How often to poll module diagnostics, in ms. */
  errorPollIntervalMs: number;
  /**
   * May a timer read now? The nap (nap.ts) slows each read while nobody is there, to the given
   * interval. Default: always.
   */
  due?: ((key: string, sleepingEveryMs: number) => boolean) | undefined;
  /** How many recent events/errors to backfill on first connect. */
  backfillLimit?: number;
  logger: Logger;
}

export class PollingGameFeed implements GameFeed {
  private readonly logger: Logger;
  private cursor: string | null = null;
  private firstEventPoll = true;
  private pollsSinceResync = 0;
  private readonly delivered = new Set<string>();
  /**
   * Bumped by every reconnect and resync. A poll that began before the bump answers about the old
   * world or cursor: it must not write cursors or hand events on.
   */
  private generation = 0;
  private eventPollInFlight = false;
  private eventPollQueued = false;
  private combatPollInFlight = false;
  private combatPoll: Promise<void> = Promise.resolve();
  private errorCursor: string | null = null;
  private firstErrorPoll = true;
  private errorPollInFlight = false;
  private errorPollQueued = false;
  private eventTimer: NodeJS.Timeout | null = null;
  private combatTimer: NodeJS.Timeout | null = null;
  private errorTimer: NodeJS.Timeout | null = null;
  private started = false;
  private foundry: FoundryReachability = 'unknown';
  private consecutiveFailures = 0;
  private lastError: string | null = null;
  private lastPollAt: string | null = null;
  private foundryDownSince: string | null = null;
  private lastStatusKey = '';
  private readonly backfillLimit: number;

  constructor(
    private readonly client: McpControlClient,
    private readonly handlers: GameFeedHandlers,
    private readonly options: PollingFeedOptions
  ) {
    this.logger = options.logger.child('feed');
    this.backfillLimit = options.backfillLimit ?? 25;
  }

  start(): void {
    if (this.started) return;
    this.started = true;

    this.client.on('connected', () => {
      // A reconnect may mean a restarted/cleared backend event buffer, so re-seed
      // so a stale cursor can't suppress live events, and re-backfill history.
      this.foundry = 'unknown';
      this.generation += 1;
      this.cursor = null;
      this.firstEventPoll = true;
      this.pollsSinceResync = 0;
      this.errorCursor = null;
      this.firstErrorPoll = true;
      this.consecutiveFailures = 0;
      this.publishStatus();
      // Kick an immediate poll so the UI populates without waiting a full tick.
      void this.pollEvents();
      this.combatPoll = this.pollCombat();
      void this.pollErrors();
    });

    this.client.on('disconnected', (error: Error) => {
      this.foundry = 'unknown';
      this.lastError = error.message;
      this.publishStatus();
    });

    this.client.start();

    const due = this.options.due ?? ((): boolean => true);
    this.eventTimer = setInterval(() => {
      if (due('events', SLEEPING_EVENTS_MS)) void this.pollEvents();
    }, this.options.pollIntervalMs);
    this.combatTimer = setInterval(() => {
      if (due('combat', SLEEPING_SLOW_MS) && !this.combatPollInFlight) {
        this.combatPoll = this.pollCombat();
      }
    }, this.options.combatPollIntervalMs);
    this.errorTimer = setInterval(() => {
      if (due('errors', SLEEPING_SLOW_MS)) void this.pollErrors();
    }, this.options.errorPollIntervalMs);
    this.publishStatus();
  }

  stop(): void {
    if (this.eventTimer) clearInterval(this.eventTimer);
    if (this.combatTimer) clearInterval(this.combatTimer);
    if (this.errorTimer) clearInterval(this.errorTimer);
    this.eventTimer = null;
    this.combatTimer = null;
    this.errorTimer = null;
    this.client.close();
    this.started = false;
  }

  // ---------------------------------------------------------------------------

  /**
   * Read the events now instead of at the next tick (a roll request the dashboard just sent). A
   * poll already running may have read before the new event, so one more follows it.
   */
  pollNow(): void {
    if (this.eventPollInFlight) this.eventPollQueued = true;
    else void this.pollEvents();
  }

  /** Just woken: read events, combat and module errors now. Resolves once the combat read answered. */
  wake(): Promise<void> {
    this.pollNow();
    void this.pollErrors();
    if (this.combatPollInFlight) return this.combatPoll;
    this.combatPoll = this.pollCombat();
    return this.combatPoll;
  }

  /**
   * Read the events and module errors again from the start, forgetting the ids already passed on:
   * a world switch cleared the dashboard's copy, and the new world's first reads may have landed
   * before it did.
   */
  resync(): void {
    this.generation += 1;
    this.delivered.clear();
    this.cursor = null;
    this.firstEventPoll = true;
    this.pollsSinceResync = 0;
    this.errorCursor = null;
    this.firstErrorPoll = true;
    this.pollNow();
    // Like pollNow: a read already out may answer (or fail) about the old world, so one follows it.
    if (this.errorPollInFlight) this.errorPollQueued = true;
    else void this.pollErrors();
  }

  private async pollEvents(): Promise<void> {
    if (!this.client.isConnected || this.eventPollInFlight) return;
    this.eventPollInFlight = true;
    const generation = this.generation;
    try {
      const resync = this.cursor !== null && this.pollsSinceResync >= RESYNC_EVERY_POLLS;
      const args: Record<string, unknown> =
        this.cursor !== null && !resync
          ? { sinceTimestamp: this.cursor, limit: 100 }
          : { limit: resync ? RESYNC_LIMIT : this.backfillLimit };
      this.pollsSinceResync = resync ? 0 : this.pollsSinceResync + 1;

      const response = await this.client.callTool<RecentEventsResponse>('get-recent-events', args);
      if (generation !== this.generation) {
        // A resync or reconnect came while this read was out: its answer is about the old
        // cursor, so drop it and read again from the start.
        this.eventPollQueued = true;
        return;
      }
      const read = Array.isArray(response.events) ? response.events : [];
      const events = read.filter(e => !this.delivered.has(e.id));

      // While Foundry is unreachable only the event poll runs, as the probe: the combat and
      // module-error reads would fail the same way. Once it answers, read them at once.
      const wasUnreachable = this.foundry === 'unreachable';
      this.onPollSuccess();
      if (wasUnreachable) {
        void this.pollCombat();
        void this.pollErrors();
      }

      if (events.length > 0) {
        for (const e of events) this.delivered.add(e.id);
        // Sets keep insertion order: the oldest ids go first.
        for (const id of this.delivered) {
          if (this.delivered.size <= MAX_DELIVERED_IDS) break;
          this.delivered.delete(id);
        }
        this.handlers.onEvents(events, { initial: this.firstEventPoll });
      }

      // Advance the cursor monotonically: never let an out-of-order reply rewind
      // it. On a quiet first poll we leave it null (re-backfill next time) rather
      // than seeding from the exclusive serverTime boundary, which would drop any
      // event recorded at that instant. GameState de-dups by id, so re-reads are
      // free.
      this.cursor = this.maxTimestamp(this.cursor, response.latestTimestamp ?? null);
      // The module stamps events with its own clock. A cursor ahead of that clock (it stepped
      // back) would hide every new event until the clock catches up: hold it at that clock.
      const serverMs = Date.parse(response.serverTime ?? '');
      if (this.cursor !== null && Number.isFinite(serverMs) && Date.parse(this.cursor) > serverMs) {
        this.cursor = response.serverTime ?? this.cursor;
      }
      this.firstEventPoll = false;
      this.publishStatus();
    } catch (error) {
      this.handlePollError('get-recent-events', error);
    } finally {
      this.eventPollInFlight = false;
      if (this.eventPollQueued) {
        this.eventPollQueued = false;
        void this.pollEvents();
      }
    }
  }

  private async pollCombat(): Promise<void> {
    if (!this.client.isConnected || this.combatPollInFlight || this.foundry === 'unreachable')
      return;
    this.combatPollInFlight = true;
    try {
      const response = await this.client.callTool<RawCombatResponse>('get-combat-state');
      const combat = this.mapCombat(response);

      this.onPollSuccess();
      this.handlers.onCombat(combat);
      this.publishStatus();
    } catch (error) {
      this.handlePollError('get-combat-state', error);
    } finally {
      this.combatPollInFlight = false;
    }
  }

  private async pollErrors(): Promise<void> {
    if (!this.client.isConnected || this.errorPollInFlight || this.foundry === 'unreachable')
      return;
    this.errorPollInFlight = true;
    const generation = this.generation;
    try {
      const args: Record<string, unknown> =
        this.errorCursor !== null
          ? { sinceTimestamp: this.errorCursor, limit: 100 }
          : { limit: this.backfillLimit };

      const response = await this.client.callTool<RawModuleErrorsResponse>(
        'get-module-errors',
        args
      );
      if (generation !== this.generation) {
        // See pollEvents: the resync's own call was dropped by the in-flight guard, so read again.
        this.errorPollQueued = true;
        return;
      }
      const errors = Array.isArray(response.errors) ? response.errors : [];

      this.onPollSuccess();

      if (errors.length > 0) {
        this.handlers.onErrors(errors, { initial: this.firstErrorPoll });
        // get-module-errors returns no latestTimestamp, so cursor on the newest
        // entry's timestamp (monotonic; out-of-order replies can't rewind it).
        for (const e of errors) this.errorCursor = this.maxTimestamp(this.errorCursor, e.timestamp);
      }
      this.firstErrorPoll = false;
      this.publishStatus();
    } catch (error) {
      this.handlePollError('get-module-errors', error);
    } finally {
      this.errorPollInFlight = false;
      if (this.errorPollQueued) {
        this.errorPollQueued = false;
        void this.pollErrors();
      }
    }
  }

  private onPollSuccess(): void {
    this.consecutiveFailures = 0;
    this.foundry = 'reachable';
    this.lastError = null;
    this.lastPollAt = new Date().toISOString();
    // publishStatus skips unchanged status, so the held copy would keep the first poll time.
    this.handlers.onPoll?.(this.lastPollAt);
  }

  private maxTimestamp(a: string | null, b: string | null): string | null {
    if (a === null) return b;
    if (b === null) return a;
    return Date.parse(b) > Date.parse(a) ? b : a;
  }

  private mapCombat(response: RawCombatResponse): CombatState | null {
    if (!response.active) return null;
    return {
      active: true,
      round: response.round ?? 0,
      turn: response.turn ?? 0,
      current: response.current ?? null,
      combatants: Array.isArray(response.combatants) ? response.combatants : [],
    };
  }

  private handlePollError(tool: string, error: unknown): void {
    const message = error instanceof Error ? error.message : 'Unknown poll error';
    this.lastError = message;

    if (error instanceof ChannelError || error instanceof TimeoutError) {
      // The control channel/transport is the problem: we know nothing about
      // Foundry, so report 'unknown' rather than blaming the game.
      this.foundry = 'unknown';
      this.consecutiveFailures = 0;
    } else if (error instanceof ToolError && /module not connected/i.test(message)) {
      // The backend is up but Foundry's module link is down, so it is genuinely unreachable.
      this.foundry = 'unreachable';
      this.consecutiveFailures = 0;
    } else {
      // Transient/unknown tool error: keep the last verdict sticky and only
      // downgrade after sustained failures, to avoid flapping on one bad tick.
      this.consecutiveFailures += 1;
      if (this.consecutiveFailures >= FOUNDRY_FAILURE_THRESHOLD) {
        this.foundry = 'unreachable';
      }
    }

    this.logger.debug(`Poll failed: ${tool}`, { error: message });
    this.publishStatus();
  }

  /** Publish status only when a meaningful field changes (lastPollAt excluded). */
  private publishStatus(): void {
    const controlChannel = this.client.isConnected ? 'connected' : 'disconnected';
    // Remember when the Foundry link first went down; any other verdict clears it.
    if (this.foundry !== 'unreachable') this.foundryDownSince = null;
    else this.foundryDownSince ??= new Date().toISOString();
    const key = `${controlChannel}|${this.foundry}|${this.lastError ?? ''}|${this.foundryDownSince ?? ''}`;
    if (key === this.lastStatusKey) return;
    this.lastStatusKey = key;

    const status: BridgeStatus = {
      controlChannel,
      foundry: this.foundry,
      lastError: this.lastError,
      lastPollAt: this.lastPollAt,
      foundryDownSince: this.foundryDownSince,
    };
    this.handlers.onStatus(status);
  }
}
