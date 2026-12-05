/**
 * Settings come from `%APPDATA%\foundry-ai-tool\discord-bot.env` (the token never lives in the
 * repo or in chat), overridden by real environment variables of the same name.
 *
 * | Key                  | Meaning                                                     |
 * | -------------------- | ----------------------------------------------------------- |
 * | `DISCORD_TOKEN`      | the bot token (required to run the bot)                     |
 * | `DISCORD_GUILD_ID`   | register the slash commands in this server only (instant)   |
 * | `FVTT_SESSIONS_DIR`  | where recordings go; default `FoundrySessions` in `FVTT_DATA_DIR`, else `Documents` |
 * | `DISCORD_OWNER_ID`   | who gets the storage space DMs; default the bot application's owner |
 * | `FOUNDRY_AI_SPACE_STATUS` | the space check's status file (the Pi writes it)       |
 * | `FOUNDRY_AI_BACKUP_PULLS` | folder with the Pi's record of the PC's last backup copies |
 * | `FOUNDRY_AI_BACKUP_STALE_DAYS` | DM when a kind of copy is older than this; default 3  |
 * | `DISCORD_SESSION_POST_CHANNEL_ID` | channel for the "session is over" link post; unset = off |
 * | `DISCORD_GM_BOT_CHANNEL_ID` | #gm-bot: recorder alerts go here (else `GAMENIGHT_WATCH_CHANNEL_ID`, else the voice channel chat) |
 * | `FOUNDRY_AI_DASHBOARD_URL` | where the bot reads the session state; default `http://127.0.0.1:3000` |
 * | `FOUNDRY_AI_BOT_STATUS_PORT` | port of the read-only status endpoint the dashboard's health line asks; unset = off |
 * | `FOUNDRY_AI_BOT_STATUS_HOST` | its listen address; default `127.0.0.1` (the Pi network address to share it, never the internet) |
 * | `FOUNDRY_AI_PLAYER_PAGE_URL` | the player page link in the post (required for the post; no default) |
 * | `FOUNDRY_AI_PLAYER_TOKEN` | the dashboard's player token, if the deployment sets one |
 * | `DISCORD_OMENS` | `1` sends the omens the GM approved in the dashboard as private messages (I-181); unset = off |
 * | `FOUNDRY_AI_GM_TOKEN` | the dashboard's GM token, for the omens (blank when the dashboard has no token split) |
 * | `FOUNDRY_AI_REC_EMPTY_MINUTES` | stop a recording after this long with nobody in the voice channel; default 20 |
 * | `FOUNDRY_AI_REC_MAX_HOURS` | stop a recording at this length; default 8                |
 * | `FOUNDRY_AI_REC_MIN_FREE_GB` | `/record start` refuses below this much free disk; default 2 |
 * | `FVTT_MEMOS_DIR`     | where voice memos sent to the bot in a DM are saved; default `FoundryMemos` in `FVTT_DATA_DIR`, else `Documents` |
 * | `DISCORD_MEMO_USER_IDS` | comma separated user ids allowed to send memos; default the owner only |
 * | `REHEARSAL_TOKEN_1` to `_3` | speaker bot tokens for `rehearse` (one bot application each) |
 * | `REHEARSAL_CHANNEL_ID` | the voice channel rehearsals use                          |
 * | `FVTT_REHEARSAL_DIR` | where rehearsals go; default `FoundryRehearsals` in `FVTT_DATA_DIR`, else `Documents` |
 */

import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { parseStaleDays } from './backup-pull-status.js';
import { parsePositive } from './rec/unattended.js';
import { dataFolder, sessionsDirFrom } from './sessions-dir.js';

export interface BotConfig {
  token: string;
  guildId: string | undefined;
  sessionsDir: string;
  envFile: string;
  /** Who gets the storage space DMs; unset means the bot application's owner. */
  ownerId?: string | undefined;
  /** The space check's status file; unset means the default path (see space-status.ts). */
  spaceStatusFile?: string | undefined;
  /** The folder with the record of the PC's backup copies; unset means the default (backup-pull-status.ts). */
  backupPullsDir?: string | undefined;
  /** Days before a copy counts as stale; unset or invalid means 3. */
  backupStaleDays?: number | undefined;
  /** I-111: the channel for the "session is over" post; unset means the post is off. */
  sessionPostChannelId?: string | undefined;
  /** Where the bot reads the session state; default `http://127.0.0.1:3000`. */
  dashboardUrl?: string | undefined;
  /** Port of the small status endpoint the dashboard's health line reads; unset means it is off. */
  statusPort?: number | undefined;
  /** The setting as written, so the bot can warn when it is set but not a usable port. */
  statusPortRaw?: string | undefined;
  /** Address the status endpoint listens on; default 127.0.0.1 (set the Pi-network address to share it). */
  statusHost?: string | undefined;
  /** The player page link in the post; without it the post stays off (127.0.0.1 is no link for players). */
  playerPageUrl?: string | undefined;
  /** The dashboard's player token, when the deployment sets one. */
  playerToken?: string | undefined;
  /** I-181: true sends the omens the GM approved. */
  omensOn?: boolean | undefined;
  /** The dashboard's GM token (the omens outbox is GM only). */
  gmToken?: string | undefined;
  /**
   * The #gm-bot channel for recorder alerts (silent speaker, stream error, rejoin trouble, restart
   * after a crash). `DISCORD_GM_BOT_CHANNEL_ID`, else `GAMENIGHT_WATCH_CHANNEL_ID` (the same
   * channel); unset means alerts go to the voice channel's text chat as before.
   */
  gmBotChannelId?: string | undefined;
  /** Voice memos: where the inbox lives; unset means `FoundryMemos` in the data folder. */
  memosDir?: string | undefined;
  /** Voice memos: who may send them in a DM; empty means the owner only. */
  memoUserIds?: string[] | undefined;
  /** Stop a recording after this many minutes with nobody in the voice channel; unset means 20. */
  recEmptyMinutes?: number | undefined;
  /** Stop a recording at this many hours whatever happens; unset means 8. */
  recMaxHours?: number | undefined;
  /** /record start refuses below this many GB free; unset means 2. */
  recMinFreeGb?: number | undefined;
}

export interface RehearsalConfig {
  speakerTokens: string[];
  channelId: string;
  dir: string;
}

/** Where the status endpoint listens unless `FOUNDRY_AI_BOT_STATUS_HOST` says otherwise: this PC only. */
export const DEFAULT_STATUS_HOST = '127.0.0.1';

/** A usable TCP port, or undefined (the status endpoint stays off). */
export function parseStatusPort(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const n = Number(value);
  return Number.isInteger(n) && n > 0 && n < 65536 ? n : undefined;
}

export function defaultEnvFile(): string {
  const appData = process.env['APPDATA'] ?? join(homedir(), '.config');
  return join(appData, 'foundry-ai-tool', 'discord-bot.env');
}

/** Parse `KEY=value` lines; `#` comments and blank lines are skipped, quotes are stripped. */
export function parseEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (value.length >= 2 && /^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
    out[key] = value;
  }
  return out;
}

export function loadConfig(envFile = defaultEnvFile(), requireToken = true): BotConfig {
  const fromFile = existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')) : {};
  // An empty environment variable does not hide the value in the file.
  const get = (key: string): string | undefined => {
    for (const value of [process.env[key], fromFile[key]]) if (value) return value;
    return undefined;
  };
  const token = get('DISCORD_TOKEN') ?? '';
  if (requireToken && !token) {
    throw new Error(`DISCORD_TOKEN is not set. Put it in ${envFile} as DISCORD_TOKEN=...`);
  }
  return {
    token,
    guildId: get('DISCORD_GUILD_ID'),
    sessionsDir: sessionsDirFrom(get('FVTT_SESSIONS_DIR'), undefined, get('FVTT_DATA_DIR')),
    envFile,
    ownerId: get('DISCORD_OWNER_ID'),
    spaceStatusFile: get('FOUNDRY_AI_SPACE_STATUS'),
    backupPullsDir: get('FOUNDRY_AI_BACKUP_PULLS'),
    backupStaleDays: parseStaleDays(get('FOUNDRY_AI_BACKUP_STALE_DAYS')),
    sessionPostChannelId: get('DISCORD_SESSION_POST_CHANNEL_ID'),
    dashboardUrl: get('FOUNDRY_AI_DASHBOARD_URL'),
    statusPort: parseStatusPort(get('FOUNDRY_AI_BOT_STATUS_PORT')),
    statusPortRaw: get('FOUNDRY_AI_BOT_STATUS_PORT'),
    statusHost: get('FOUNDRY_AI_BOT_STATUS_HOST'),
    playerPageUrl: get('FOUNDRY_AI_PLAYER_PAGE_URL'),
    playerToken: get('FOUNDRY_AI_PLAYER_TOKEN'),
    omensOn: ['1', 'true', 'on'].includes((get('DISCORD_OMENS') ?? '').toLowerCase()),
    gmToken: get('FOUNDRY_AI_GM_TOKEN'),
    gmBotChannelId: get('DISCORD_GM_BOT_CHANNEL_ID') ?? get('GAMENIGHT_WATCH_CHANNEL_ID'),
    recEmptyMinutes: parsePositive(get('FOUNDRY_AI_REC_EMPTY_MINUTES')),
    recMaxHours: parsePositive(get('FOUNDRY_AI_REC_MAX_HOURS')),
    recMinFreeGb: parsePositive(get('FOUNDRY_AI_REC_MIN_FREE_GB')),
    memosDir: get('FVTT_MEMOS_DIR'),
    memoUserIds: (get('DISCORD_MEMO_USER_IDS') ?? '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean),
  };
}

/** Settings for `rehearse`: the speaker bot tokens and the voice channel. */
export function loadRehearsalConfig(envFile = defaultEnvFile()): RehearsalConfig {
  const fromFile = existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')) : {};
  // An empty value counts as unset, as in loadConfig.
  const get = (key: string): string | undefined =>
    [process.env[key], fromFile[key]].find(v => v !== undefined && v !== '');
  const speakerTokens = [1, 2, 3, 4, 5]
    .map(n => get(`REHEARSAL_TOKEN_${n}`))
    .filter((t): t is string => !!t);
  const channelId = get('REHEARSAL_CHANNEL_ID') ?? '';
  if (speakerTokens.length === 0 || !channelId) {
    throw new Error(
      `rehearse needs REHEARSAL_TOKEN_1 (and _2, _3) and REHEARSAL_CHANNEL_ID in ${envFile}`
    );
  }
  return {
    speakerTokens,
    channelId,
    dir: get('FVTT_REHEARSAL_DIR') ?? dataFolder('FoundryRehearsals', get('FVTT_DATA_DIR')),
  };
}
