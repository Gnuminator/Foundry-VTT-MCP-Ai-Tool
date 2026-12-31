import type { Request, Response } from 'express';

import type { DashboardClient } from '../dashboard-types.js';
import type { Config } from '../config.js';
import type { DashboardPrefsStore } from '../dashboard-prefs.js';
import type { PlayerViewSource } from '../player/source.js';
import type { ReadCache } from '../read-cache.js';
import type { ThemeStore } from '../theme.js';
import type { Logger } from '../logger.js';
import type { CombatState, BridgeStatus, FeedWorld } from '../feed/types.js';
import type { KeepsakeLedger, KeepsakeStore } from '../player-vault/keepsake.js';
import type { PlayerVaultHealth } from '../player-vault/service.js';
import type { RecordingHealth } from '../recording-health.js';
import type { SseHub } from '../sse.js';
import type { GameState } from '../state.js';
import type { buildPlayerState } from '../player/projection.js';
import type { buildRollRows, openRolls } from '../roll-status.js';

export interface RuntimeSettings {
  /** Master switch for the write surface (GM Actions). Off by default for safety. */
  gmActionsEnabled: boolean;
}

/**
 * What the route groups in this folder read from the dashboard's closure (app.ts). The state
 * stays in `createDashboard`; a route reads it through these accessors, so a route file never
 * holds a copy that could go stale.
 */
export interface RouteContext {
  config: Config;
  logger: Logger;
  /** The bridge calls the dashboard makes. */
  client: DashboardClient;
  settings: RuntimeSettings;
  readCache: ReadCache;
  themes: ThemeStore;
  prefs: DashboardPrefsStore;
  playerView: PlayerViewSource;
  /** Read the events now instead of at the next poll (set by server.ts once the feed exists). */
  pollEventsNow(): void;
  broadcastTheme(): void;
  broadcastSettings(): void;
  state: GameState;
  /** The GM stream hub; every broadcast on it is `gmOnly`. */
  sse: SseHub;
  world(): FeedWorld | null;
  status(): BridgeStatus;
  /** As the pages see it: "unknown" and no old combat while waking from the nap. */
  shownStatus(): BridgeStatus;
  shownCombat(): CombatState | null;
  /** Resolves once the reads of a wake are in (at once when not waking). */
  woken(): Promise<void>;
  recordingHealth(): RecordingHealth;
  /** Express middleware: 401/403 unless the caller resolves to the GM role. */
  requireGm: (req: Request, res: Response, next: () => void) => void;
  /** The status as the stream sends it, with the server's clock. */
  stamped<S extends object>(s: S): S & { now: string };
  currentPlayerState(): ReturnType<typeof buildPlayerState>;
  /** How the player vault passes went; null when the player vaults are off. Optional for fixtures. */
  playerVaultHealth?(): PlayerVaultHealth | null;
  /** Keepsake rules store and ledger builder (`ledgersFor` null while the player vaults are off). */
  keepsakes?: {
    store: KeepsakeStore;
    ledgersFor: ((userId: string) => Promise<KeepsakeLedger[]>) | null;
  };
  currentRolls(): { rows: ReturnType<typeof buildRollRows>; open: ReturnType<typeof openRolls> };
  attachPlayerStream(res: Response): void;
  themePayload(): { theme: string; themes: readonly string[] };
  prefsPayload(): Record<string, unknown>;
  settingsPayload(): Record<string, unknown>;
}
