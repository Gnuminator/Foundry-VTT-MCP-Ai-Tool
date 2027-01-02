import { createHash } from 'crypto';
import { readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import {
  asRecord,
  errorMessage as errorText,
  type CharacterSheet,
  type PlayerHandout,
} from '@gnuminator/shared';

import type { SessionEvent } from '../feed/types.js';
import type { Logger } from '../logger.js';
import { projectEvent } from '../player/projection.js';
import type { ThemeId } from '../theme.js';

import { buildKeepsakeLedgers, type KeepsakeLedger, type KeepsakeStore } from './keepsake.js';
import { playedSessions, playedSpans, type PlayerLogStore } from './log-store.js';
import { renderPlayerVault } from './render.js';
import type { PlayerVaultInput, VaultPlayer, VaultSession } from './types.js';
import { projectPlayStats } from './stats.js';
import { writePlayerVault } from './writer.js';

/** The most events the one-time backfill asks the bridge for (`get-session-log`). */
const PLAYER_VAULT_BACKFILL_LIMIT = 1000;

/** Events seen before the world is known are held here, at most this many. */
const PENDING_LIMIT = 1000;

/** The design plugin's built theme snippets, next to this package in the repo and the installer. */
export const DEFAULT_SNIPPET_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
  'obsidian-plugin',
  'dist',
  'snippets'
);

/** The bridge calls the service needs (the MCP control client satisfies it). */
export interface PlayerVaultClient {
  callTool<T = unknown>(name: string, args?: Record<string, unknown>): Promise<T>;
  characterSheet?(userId: string): Promise<unknown>;
  readonly isConnected?: boolean;
}

export interface PlayerVaultServiceOptions {
  /** `FOUNDRY_AI_PLAYER_VAULTS_DIR`: one folder per player below it. */
  rootDir: string;
  intervalMs: number;
  /** Whether the timer's pass may run now (the nap, nap.ts); default always. */
  due?: () => boolean;
  client: PlayerVaultClient;
  logger: Logger;
  store: PlayerLogStore;
  /** The current world, or null while Foundry is not connected. */
  world: () => { id: string; title: string } | null;
  /** The world's players (non-GM users), e.g. `PlayerDirectory.list()`. */
  players: () => VaultPlayer[];
  /** Refresh the player list from the bridge when it is old. */
  refreshPlayers?: () => Promise<void>;
  /**
   * The revealed handouts one player may see, sanitized with links cleaned for that player
   * (`PlayerViewSource.handoutsFor`).
   */
  handouts: (userId: string) => PlayerHandout[];
  /**
   * False until the handout source has answered once (`PlayerViewSource.handoutsReady`); no vault
   * is written before that, so an early pass never writes vaults without their handouts.
   */
  handoutsReady?: () => boolean;
  theme: (worldId: string) => ThemeId;
  /** The players' keepsake rules; without it no keepsake notes are written. */
  keepsakes?: KeepsakeStore;
  /** Folder with `aitool-theme-<id>.css`; default {@link DEFAULT_SNIPPET_DIR}. */
  snippetDir?: string;
  /** How long one `get-play-stats` answer is reused (it rebuilds from the logs); default 5 min. */
  statsTtlMs?: number;
}

/** What one rebuild did, for logs and tests. */
export interface PlayerVaultRebuild {
  written: string[];
  unchanged: string[];
  failed: string[];
  /** True when the pass wrote nothing because the handouts were not loaded yet. */
  waiting?: boolean;
}

/** What the preflight needs to know about the player vaults (null fields until the first pass). */
export interface PlayerVaultHealth {
  /** Last pass that ran with Foundry connected and nobody failed, ms since epoch. */
  lastCleanPassAt: number | null;
  /** Players whose vault was not written in the last pass that ran. */
  failed: string[];
  /** Last time any player's folder was rewritten, ms since epoch. */
  lastWriteAt: number | null;
}

/**
 * O7 player vaults (vault `Design/O7 player vault design 2026-10-06.md`): keeps one Obsidian vault
 * per player current under `rootDir`, one way. Inputs are only what that player may already see:
 * revealed handouts (a recap is a revealed handout; the session-notes journal is never read),
 * the sheets of characters the player owns (`character_sheet`), and the public session log
 * (events through `projectEvent`, stored by {@link PlayerLogStore}). A player's folder is
 * rewritten only when its inputs changed.
 */
export class PlayerVaultService {
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<PlayerVaultRebuild> | null = null;
  private readonly lastHash = new Map<string, string>();
  private readonly backfilled = new Set<string>();
  /** The last sheet read error per user id, so a failing player is named once, not each pass. */
  private readonly sheetErrors = new Map<string, string>();
  private pending: SessionEvent[] = [];
  private lastStats: { worldId: string; raw: unknown; at: number } | null = null;
  private health: PlayerVaultHealth = { lastCleanPassAt: null, failed: [], lastWriteAt: null };

  constructor(private readonly options: PlayerVaultServiceOptions) {}

  /** A copy of how the last passes went, for `get-preflight` on the dashboard. */
  healthSnapshot(): PlayerVaultHealth {
    return { ...this.health, failed: [...this.health.failed] };
  }

  /** Feed events (from the polling feed); only their player projection is kept. */
  onEvents(events: SessionEvent[]): void {
    const world = this.options.world();
    if (!world) {
      this.pending = [...this.pending, ...events].slice(-PENDING_LIMIT);
      return;
    }
    this.store(world.id, events);
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      if (this.options.due?.() ?? true) void this.rebuild();
    }, this.options.intervalMs);
    this.timer.unref();
    void this.rebuild();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** One pass over every player; concurrent calls share the pass in flight. */
  rebuild(): Promise<PlayerVaultRebuild> {
    this.running ??= this.rebuildOnce().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private store(worldId: string, events: SessionEvent[]): void {
    const projected = events.map(projectEvent).filter(e => e !== null);
    if (projected.length > 0) this.options.store.append(worldId, projected);
  }

  private async rebuildOnce(): Promise<PlayerVaultRebuild> {
    const result: PlayerVaultRebuild = { written: [], unchanged: [], failed: [] };
    const { client, logger } = this.options;
    const world = this.options.world();
    if (!world || client.isConnected === false) return result;

    if (this.pending.length > 0) {
      this.store(world.id, this.pending);
      this.pending = [];
    }
    await this.backfill(world.id);
    if (this.options.handoutsReady && !this.options.handoutsReady()) {
      result.waiting = true;
      return result;
    }
    await this.options.refreshPlayers?.().catch(() => undefined);

    const theme = this.options.theme(world.id);
    const css = this.snippet(theme);
    const players = this.options.players();
    const rawStats = players.length > 0 ? await this.playStats(world.id) : null;
    const sessions = this.playedSessions(world.id, rawStats);

    for (const player of players) {
      if (rawStats === undefined) {
        // No stats answer yet (fresh process, bridge busy): keep the folder, My stats.md included.
        result.failed.push(player.name);
        continue;
      }
      try {
        const sheets = await this.sheets(player.userId, player.name);
        if (sheets === null) {
          // Keep the folder as it is rather than write a vault without the character.
          result.failed.push(player.name);
          continue;
        }
        const stats = projectPlayStats(
          rawStats,
          world.id,
          sheets.map(s => ({ id: s.id, name: s.name }))
        );
        const input: PlayerVaultInput = {
          worldTitle: world.title,
          player,
          handouts: this.options
            .handouts(player.userId)
            .filter(h => !h.players || h.players.includes(player.userId)),
          sheets,
          sessions,
          stats,
          keepsakes: buildKeepsakeLedgers(
            this.options.keepsakes?.list(world.id, player.userId) ?? [],
            sessions,
            stats
          ),
          theme: { id: theme, css },
        };
        const hash = createHash('sha256').update(JSON.stringify(input)).digest('hex');
        const key = `${world.id}\u0000${player.userId}`;
        if (this.lastHash.get(key) === hash) {
          result.unchanged.push(player.name);
          continue;
        }
        await writePlayerVault(this.options.rootDir, player, renderPlayerVault(input), logger);
        this.lastHash.set(key, hash);
        result.written.push(player.name);
      } catch (error) {
        result.failed.push(player.name);
        logger.warn('Player vault not written', { player: player.name, error: errorText(error) });
      }
    }
    if (result.written.length > 0) {
      logger.info('Player vaults updated', { written: result.written.length });
    }
    const at = Date.now();
    this.health = {
      lastCleanPassAt: result.failed.length === 0 ? at : this.health.lastCleanPassAt,
      failed: [...result.failed],
      lastWriteAt: result.written.length > 0 ? at : this.health.lastWriteAt,
    };
    return result;
  }

  /** Once per world and process: the current session's events from the bridge. */
  private async backfill(worldId: string): Promise<void> {
    if (this.backfilled.has(worldId)) return;
    try {
      const raw = await this.options.client.callTool('get-session-log', {
        limit: PLAYER_VAULT_BACKFILL_LIMIT,
      });
      const events = asRecord(raw)?.events;
      if (Array.isArray(events)) this.store(worldId, events as SessionEvent[]);
      this.backfilled.add(worldId);
    } catch (error) {
      this.options.logger.warn('Player vault: session log backfill failed, retrying later', {
        error: errorText(error),
      });
    }
  }

  /**
   * The bridge's GM stats, once per pass; only `projectPlayStats` may read it. When the call
   * fails the last good answer for the world stays; with none (undefined) the pass skips the
   * vaults, so a failed call never drops the stats note.
   */
  private async playStats(worldId: string): Promise<unknown> {
    const ttl = this.options.statsTtlMs ?? 300_000;
    if (this.lastStats?.worldId === worldId && Date.now() - this.lastStats.at < ttl) {
      return this.lastStats.raw;
    }
    try {
      const raw = await this.options.client.callTool('get-play-stats', {});
      this.lastStats = { worldId, raw, at: Date.now() };
    } catch (error) {
      this.options.logger.warn('Player vault: play stats unavailable', { error: errorText(error) });
    }
    return this.lastStats?.worldId === worldId ? this.lastStats.raw : undefined;
  }

  /**
   * One player's keepsake ledgers for `/me`, built from the same public log and allowed stats as
   * the vault note. Without rules nothing is fetched.
   */
  async keepsakesFor(userId: string): Promise<KeepsakeLedger[]> {
    const world = this.options.world();
    const rules = world ? (this.options.keepsakes?.list(world.id, userId) ?? []) : [];
    if (!world || rules.length === 0) return [];
    let stats = null;
    const raw = await this.playStats(world.id);
    if (rules.some(r => r.kind === 'purse')) {
      const sheets = (await this.sheets(userId)) ?? [];
      stats = projectPlayStats(
        raw,
        world.id,
        sheets.map(s => ({ id: s.id, name: s.name }))
      );
    }
    return buildKeepsakeLedgers(rules, this.playedSessions(world.id, raw), stats);
  }

  private playedSessions(worldId: string, rawStats: unknown): VaultSession[] {
    return playedSessions(this.options.store.sessions(worldId), playedSpans(rawStats), Date.now());
  }

  /** The player's own sheets, or null when the bridge could not answer. */
  private async sheets(userId: string, name?: string): Promise<CharacterSheet[] | null> {
    const { client } = this.options;
    if (typeof client.characterSheet !== 'function') return [];
    try {
      const record = asRecord(await client.characterSheet(userId));
      if (record?.userId !== userId || !Array.isArray(record.sheets)) return null;
      this.sheetErrors.delete(userId);
      return record.sheets as CharacterSheet[];
    } catch (error) {
      const message = errorText(error);
      if (this.sheetErrors.get(userId) !== message) {
        this.sheetErrors.set(userId, message);
        this.options.logger.warn('Player vault: character sheet read failed', {
          player: name ?? userId,
          userId,
          error: message,
        });
      }
      return null;
    }
  }

  private snippet(theme: ThemeId): string | null {
    const dir = this.options.snippetDir ?? DEFAULT_SNIPPET_DIR;
    try {
      const css = readFileSync(path.join(dir, `aitool-theme-${theme}.css`), 'utf8');
      return css.trim() === '' ? null : css;
    } catch {
      return null;
    }
  }
}
