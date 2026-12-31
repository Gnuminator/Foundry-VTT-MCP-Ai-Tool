/**
 * The Discord bot, recorder part: `/record start | stop | status`.
 *
 * `start` joins the caller's voice channel and posts a recording notice there; `stop` leaves,
 * converts the session and replies with a short summary. Only one recording runs at a time.
 * The command is limited to members with Manage Server by default (the server owner can change
 * that under Server Settings > Integrations).
 *
 * The /record handlers and the memo download live in record-handlers.ts (testable without
 * Discord); this file wires them to the Discord client and runs the timers.
 */

import type { Server } from 'node:http';

import {
  Client,
  GatewayIntentBits,
  MessageFlags,
  type ChatInputCommandInteraction,
  Partials,
  type Message,
  type VoiceBasedChannel,
} from 'discord.js';
import { DEFAULT_STATUS_HOST, type BotConfig } from './config.js';
import * as log from './log.js';
import { convertSession } from './convert/convert.js';
import { hrtimeClock, type Clock, type SpeakerInfo } from './rec/session.js';
import { VoiceRecorder } from './rec/voice.js';
import { limitsFrom } from './rec/unattended.js';
import { RecordNudge } from './rec/record-nudge.js';
import { startStatusServer } from './status-server.js';
import { loginWithRetry } from './login-retry.js';
import { ReadyWatchdog, WATCHDOG_INTERVAL_MS } from './ready-watchdog.js';
import { LOOKUP_COMMANDS, LOOKUP_NAMES } from './lookup-commands.js';
import {
  MEMO_FAILED,
  MEMO_NO_AUDIO,
  MEMO_SAVED,
  MEMO_TOO_BIG,
  audioAttachments,
  saveMemos,
} from './memo.js';
import { ReplyLimiter, relayToOwner, routeDirectMessage } from './dm-relay.js';
import {
  CORRECTION_REPLY,
  PREFIX,
  correctionFor,
  correctionHeader,
  onRecapButton,
} from './recap-buttons.js';
import { dataFolder } from './sessions-dir.js';
import { alertTarget, isMuted, loginStatus, voiceAction } from './bot-health.js';
import {
  claimOnReady,
  destroyThenClear,
  markerPath,
  restartAfterCrashMessage,
} from './run-marker.js';
import { recoverMessage, recoverOrphans, startRecoverRetry } from './rec/recover.js';
import { LOOKUP_NOT_HERE, createPlayerStateReader, lookupAllowed, lookupReply } from './lookup.js';
import {
  SPACE_CHECK_INTERVAL_MS,
  LogThrottle,
  SpaceNotifier,
  resolveOwnerId,
  type ApplicationOwnerLike,
} from './space-notify.js';
import { createSpaceStatusReader } from './space-status.js';
import { DEFAULT_BACKUP_STALE_DAYS, createBackupPullReader } from './backup-pull-status.js';
import { BackupPullNotifier } from './backup-pull-notify.js';
import { UnpulledNotifier, findUnpulled } from './unpulled-notify.js';
import { startOmens, startRecordNudge, startSessionPost } from './bot-posts.js';
import {
  RECORD_COMMAND,
  RecordHandlers,
  memoDownloader,
  type RecordInteractionLike,
} from './record-handlers.js';

// Re-exported: other files and tests import these from here.
export {
  RECORD_COMMAND,
  sessionFolderName,
  stopSummary,
  uniqueSessionDir,
} from './record-handlers.js';

function createClient(): Client {
  return new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildVoiceStates,
      GatewayIntentBits.DirectMessages,
    ],
    partials: [Partials.Channel], // a DM channel is not cached until the first message
  });
}

export class RecorderBot {
  /** Replaced by a fresh client after a failed login attempt (see `run`). */
  client: Client = createClient();
  /** The last failed login, one line; cleared when the client is ready. Shown on the status endpoint. */
  private loginError: string | undefined;
  private watchdogTimer: NodeJS.Timeout | undefined;
  /** The gateway shard dropped and has not come back (shardDisconnect without a later shardReady or shardResume). */
  private gatewayDown = false;
  /** Who the application's owner is, once known (the default memo sender). */
  private ownerId: string | undefined;
  private readonly dmReplyLimit = new ReplyLimiter();
  private spaceTimer: NodeJS.Timeout | undefined;
  private stopRecoverRetry: (() => void) | undefined;
  private sessionPostTimer: NodeJS.Timeout | undefined;
  private readonly nudge = new RecordNudge();
  private nudgeTimer: NodeJS.Timeout | undefined;
  private omensTimer: NodeJS.Timeout | undefined;
  private statusServer: Server | undefined;
  /** DM to the owner; set once the owner is known. */
  private notifyOwner: ((text: string) => Promise<boolean>) | undefined;

  private readonly alertFailureLog = new LogThrottle();
  private crashNotice: string | null = null;
  private readPlayerState: (() => Promise<unknown>) | undefined;
  private readonly recording: RecordHandlers;

  constructor(private readonly config: BotConfig) {
    this.recording = new RecordHandlers({
      sessionsDir: config.sessionsDir,
      alertGm: (text, fallback): Promise<void> => this.alertGm(text, fallback),
      notifyOwner: (): ((text: string) => Promise<boolean>) | undefined => this.notifyOwner,
      voiceChannelOf: async (guildId, userId): Promise<VoiceBasedChannel | undefined> => {
        const guild = await this.client.guilds.fetch(guildId);
        const member = await guild.members.fetch(userId);
        return member.voice.channel ?? undefined;
      },
      createRecorder: ({ guildId, channel, session, health }): VoiceRecorder => {
        const guild = this.client.guilds.cache.get(guildId);
        if (!guild) throw new Error(`The bot is not in server ${guildId}`);
        return new VoiceRecorder({
          target: { guildId, channelId: channel.id, adapterCreator: guild.voiceAdapterCreator },
          session,
          resolveSpeaker: this.speakerResolver(guildId),
          alert: (msg): void => void this.alertGm(msg, channel),
          health,
        });
      },
      convert: (dir): ReturnType<typeof convertSession> => convertSession(dir),
      makeClock: (): Clock => hrtimeClock(),
      limits: limitsFrom(config.recEmptyMinutes, config.recMaxHours, config.recMinFreeGb),
    });
  }

  /**
   * Post to the GM channel (DISCORD_GM_BOT_CHANNEL_ID, else GAMENIGHT_WATCH_CHANNEL_ID), or to
   * `fallback` (the voice channel) when none is set or the post fails. A failure is logged at most
   * once per 24 hours.
   */
  async alertGm(text: string, fallback?: { send(t: string): Promise<unknown> }): Promise<void> {
    const id = this.config.gmBotChannelId;
    const tryChannel = async (target: { send(t: string): Promise<unknown> }): Promise<void> => {
      await target.send(text);
      this.alertFailureLog.reset();
    };
    try {
      const target = alertTarget(id, Boolean(fallback));
      if (target === 'gm' && id) {
        const ch = await this.client.channels.fetch(id);
        if (!ch?.isSendable()) throw new Error('not a channel the bot can post in');
        await tryChannel(ch);
        return;
      }
      if (target === 'fallback' && fallback) {
        await tryChannel(fallback);
        return;
      }
      throw new Error('no GM channel configured (DISCORD_GM_BOT_CHANNEL_ID)');
    } catch (err) {
      if (this.alertFailureLog.shouldLog()) {
        log.error(
          `Could not post a recorder alert (logged at most once per 24 hours): ${text}`,
          err
        );
      }
      if (id && fallback) {
        try {
          await fallback.send(text);
        } catch {
          // already logged above
        }
      }
    }
  }

  /**
   * Start the status endpoint and the not-ready watchdog, then log in. A transient login failure (no DNS
   * yet after a reboot, a dropped connection) is retried for ever with a growing wait; a permanent one
   * (invalid token, disallowed intents) rejects with `LoginRefusedError` (login-retry.ts). Resolves once
   * logged in. `onStuck` is called when the client has been not ready for too long (ready-watchdog.ts).
   */
  async run(opts: { onStuck?: (reason: string) => void } = {}): Promise<void> {
    this.startStatusEndpoint();
    this.startReadyWatchdog(opts.onStuck);
    await loginWithRetry({
      attempt: async n => {
        // A client whose login failed is destroyed by discord.js and cannot be logged in again: each attempt
        // after the first gets a fresh one with the same handlers.
        if (n > 1) this.client = createClient();
        this.wire(this.client);
        await this.client.login(this.config.token);
      },
      log: log.info,
      onFailure: summary => {
        this.loginError = summary;
      },
    });
  }

  /** Logged in and the gateway connected: the client is ready and its shard has not dropped (see `wire`). */
  private loggedIn(): boolean {
    return this.client.isReady() && !this.gatewayDown;
  }

  /** Exit (through `onStuck`) when the client stays not ready for NOT_READY_EXIT_MS and nothing records. */
  private startReadyWatchdog(onStuck: ((reason: string) => void) | undefined): void {
    if (!onStuck) return;
    const dog = new ReadyWatchdog(Date.now());
    this.watchdogTimer = setInterval(() => {
      const now = Date.now();
      if (!dog.check(now, this.loggedIn(), this.recording.isRecording)) return;
      clearInterval(this.watchdogTimer); // once: the caller exits the process
      const lastError = this.loginError ? ` (last login error: ${this.loginError})` : '';
      onStuck(
        `The Discord client has not been ready for ${dog.minutesNotReady(now)} minutes${lastError}. Exiting so the service manager starts a fresh bot.`
      );
    }, WATCHDOG_INTERVAL_MS);
    this.watchdogTimer.unref();
  }

  /** Register every Discord event handler on `client` (once per login attempt, see `run`). */
  private wire(client: Client): void {
    client.on('error', err => log.error('Discord client error', err));
    // Registered before the handler below, so the notice is set when it reads it.
    claimOnReady(
      cb => client.once('clientReady', () => cb()),
      markerPath(this.config.sessionsDir),
      previous => (this.crashNotice = previous)
    );
    // discord.js keeps `isReady()` true after the gateway gave up for good (a reset token, a switched-off intent): only
    // the shard events say so. Down on a disconnect, up again on a ready or resume; discord.js reconnects by itself.
    this.gatewayDown = false;
    client.on('shardDisconnect', (event: { code: number }) => {
      this.gatewayDown = true;
      this.loginError = `the Discord gateway disconnected (close code ${event.code})`;
    });
    const gatewayBack = (): void => {
      this.gatewayDown = false;
      this.loginError = undefined;
    };
    client.on('shardReady', gatewayBack);
    client.on('shardResume', gatewayBack);
    client.once('clientReady', c => {
      this.loginError = undefined;
      log.info(`Logged in as ${c.user.tag}`);
      if (this.crashNotice) {
        const text = restartAfterCrashMessage(this.crashNotice);
        log.info(text);
        void this.alertGm(text);
      }
      const body = [RECORD_COMMAND.toJSON(), ...LOOKUP_COMMANDS.map(c => c.toJSON())];
      const guildId = this.config.guildId;
      const registered = guildId
        ? c.application.commands.set(body, guildId).then(() => `in server ${guildId}`)
        : c.application.commands.set(body).then(() => 'globally (can take up to an hour to show)');
      registered.then(
        where => log.info(`Registered /record ${where}`),
        (err: unknown) => log.error('Registering /record failed', err)
      );
      this.sessionPostTimer = startSessionPost(c, this.config, this.dashboardUrl());
      this.nudgeTimer = startRecordNudge({
        dashboardUrl: this.dashboardUrl(),
        playerToken: this.config.playerToken,
        nudge: this.nudge,
        isRecording: () => this.recording.isRecording,
        alert: line => void this.alertGm(line),
      });
      this.omensTimer = startOmens(c, this.config, this.dashboardUrl());
      void this.startSpaceNotices(c)
        .catch((err: unknown) => log.error('Space notices could not start', err))
        .then(() => this.recoverOrphans())
        .then(() => {
          this.stopRecoverRetry?.();
          this.stopRecoverRetry = startRecoverRetry(() => this.recoverOrphans());
        });
    });
    client.on('interactionCreate', i => {
      if (i.isChatInputCommand() && i.commandName === 'record') {
        this.recording
          .onRecord(i as RecordInteractionLike)
          .catch((err: unknown) => log.error('record command failed', err));
      } else if (i.isChatInputCommand() && LOOKUP_NAMES.has(i.commandName)) {
        this.onLookup(i).catch((err: unknown) => log.error('lookup command failed', err));
      } else if (i.isButton() && i.customId.startsWith(PREFIX)) {
        onRecapButton(i, {
          sessionsDir: this.config.sessionsDir,
          now: () => new Date(),
          tellOwner: text => this.tellOwner(text),
          log: (line, err) => log.error(line, err),
        }).catch((err: unknown) => log.error('recap button failed', err));
      }
    });
    client.on('messageCreate', m => {
      this.onDirectMessage(m).catch((err: unknown) => {
        log.error('voice memo failed', err);
        m.reply(MEMO_FAILED).catch(() => undefined);
      });
    });
    client.on('voiceStateUpdate', (before, after) => {
      const a = this.recording.current;
      if (!a) return;
      const id = after.id;
      const human = !after.member?.user.bot;
      const muted = isMuted(after);
      const action = voiceAction(before, after, a.channel.id);
      if (action === 'join') {
        a.session.log({ type: 'join', userId: id, username: after.member?.user.username });
        if (human) a.health.join(id, after.member?.displayName ?? id, muted, Date.now());
      } else if (action === 'leave') {
        a.session.log({ type: 'leave', userId: id });
        a.health.leave(id);
      } else if (action === 'mute-change' && human) {
        a.health.setMuted(id, muted, Date.now());
      }
    });
  }

  /** The dashboard health line's read-only status endpoint (status-server.ts), when configured. */
  private startStatusEndpoint(): void {
    const port = this.config.statusPort;
    if (port === undefined) {
      if (this.config.statusPortRaw) {
        log.error(
          `FOUNDRY_AI_BOT_STATUS_PORT is "${this.config.statusPortRaw}", not a port from 1 to 65535: the status endpoint stays off, and the Recorder dot will show unknown.`
        );
      }
      return;
    }
    const host = this.config.statusHost ?? DEFAULT_STATUS_HOST;
    this.statusServer = startStatusServer(
      host,
      port,
      () => {
        const snap = this.recording.healthSnapshot(Date.now());
        return {
          ...loginStatus(this.loggedIn(), this.loginError),
          recording: this.recording.isRecording,
          problems: [
            ...snap.problems,
            ...this.nudge.problems(Date.now(), this.recording.isRecording),
          ],
          speaking: snap.speaking,
        };
      },
      err =>
        log.error(
          (err as NodeJS.ErrnoException).code === 'EADDRINUSE'
            ? `Status endpoint: port ${port} on ${host} is already in use, so the endpoint is NOT running and the Recorder dot will show unknown. Change FOUNDRY_AI_BOT_STATUS_PORT.`
            : 'Status endpoint error',
          err
        )
    );
    log.info(`Status endpoint: http://${host}:${port}/status`);
  }

  /**
   * Notices by DM to the owner, every 15 minutes: storage space (space-notify.ts, from the Pi's
   * status file) and stale backup copies on the PC (backup-pull-notify.ts, from the Pi's record of
   * the PC's last pulls). The owner is DISCORD_OWNER_ID, else the Discord application's owner.
   */
  private async startSpaceNotices(c: Client<true>): Promise<void> {
    const app = await c.application.fetch();
    const owner = app.owner as ApplicationOwnerLike | null;
    const ownerId = resolveOwnerId(this.config.ownerId, owner);
    this.ownerId = ownerId ?? undefined;
    if (!ownerId) {
      log.info(
        'Space notices: no owner user found (a team owner id is needed), so storage space DMs are off. Set DISCORD_OWNER_ID in the bot settings to turn them on.'
      );
      return;
    }
    const readStatus = createSpaceStatusReader({
      ...(this.config.spaceStatusFile ? { path: this.config.spaceStatusFile } : {}),
      log: log.info,
    });
    const dmFailureLog = new LogThrottle();
    const send = async (text: string): Promise<boolean> => {
      try {
        const user = await c.users.fetch(ownerId);
        await user.send(text);
        dmFailureLog.reset();
        return true;
      } catch (err) {
        if (dmFailureLog.shouldLog()) {
          log.error(
            'Notices: the DM to the owner failed (will retry; logged at most once per 24 hours)',
            err
          );
        }
        return false;
      }
    };
    this.notifyOwner = send;
    const notifier = new SpaceNotifier({ send });
    const readPulls = createBackupPullReader({
      ...(this.config.backupPullsDir ? { dir: this.config.backupPullsDir } : {}),
      ...(this.config.backupStaleDays ? { staleDays: this.config.backupStaleDays } : {}),
      log: log.info,
    });
    const pullNotifier = new BackupPullNotifier({ send });
    const unpulledNotifier = new UnpulledNotifier({ send });
    const tick = (withBackupCheck: boolean): void => {
      notifier.check(readStatus()).catch((err: unknown) => log.error('Space check failed', err));
      if (!withBackupCheck) return;
      unpulledNotifier
        .check(findUnpulled(this.config.sessionsDir))
        .catch((err: unknown) => log.error('Unpulled recording check failed', err));
      pullNotifier
        .check(readPulls())
        .catch((err: unknown) => log.error('Backup copy check failed', err));
    };
    // The first backup check waits one interval: the notice state lives in memory, so a restart (or a
    // crash loop) would otherwise repeat the stale DM at every start. The space check runs at once.
    tick(false);
    this.spaceTimer = setInterval(() => tick(true), SPACE_CHECK_INTERVAL_MS);
    this.spaceTimer.unref();
    log.info(
      `Space and backup copy notices: checking every ${SPACE_CHECK_INTERVAL_MS / 60000} minutes (backup copies are stale after ${this.config.backupStaleDays ?? DEFAULT_BACKUP_STALE_DAYS} days).`
    );
  }

  /** Convert raw recordings a crashed run left behind and tell the owner (or the log). */
  private async recoverOrphans(): Promise<void> {
    try {
      const outcomes = await recoverOrphans(this.config.sessionsDir, {
        isActive: dir => this.recording.activeDir === dir || this.recording.stoppedDirs.has(dir),
      });
      const text = recoverMessage(outcomes);
      if (!text) return;
      log.info(text);
      if (this.notifyOwner) await this.notifyOwner(text);
    } catch (err) {
      log.error('Looking for unconverted recordings failed', err);
    }
  }

  private speakerResolver(guildId: string): (userId: string) => SpeakerInfo {
    return userId => {
      const member = this.client.guilds.cache.get(guildId)?.members.cache.get(userId);
      const user = member?.user ?? this.client.users.cache.get(userId);
      return {
        userId,
        username: user?.username ?? userId,
        displayName: member?.displayName ?? user?.globalName ?? user?.username ?? userId,
        bot: user?.bot === true,
      };
    };
  }

  /** Where the bot reads the player state: the setting, else the local dashboard. */
  private dashboardUrl(): string {
    return this.config.dashboardUrl ?? 'http://127.0.0.1:3000';
  }

  /** A direct message with audio from the GM: save it in the memos inbox (memo.ts). */
  private async onDirectMessage(m: Message): Promise<void> {
    const correcting =
      m.guildId === null && audioAttachments(m.attachments.values()).length === 0
        ? correctionFor(this.config.sessionsDir, m.author.id, Date.now())
        : null;
    const route = routeDirectMessage(
      { authorId: m.author.id, authorIsBot: m.author.bot, inGuild: m.guildId !== null },
      this.config.memoUserIds ?? [],
      this.ownerId,
      correcting !== null
    );
    if (route === 'ignore') return;
    if (route === 'relay') {
      await this.relayDirectMessage(m, correcting);
      return;
    }
    if (audioAttachments(m.attachments.values()).length === 0) {
      await m.reply(MEMO_NO_AUDIO);
      return;
    }
    const memosDir =
      this.config.memosDir ?? dataFolder('FoundryMemos', process.env['FVTT_DATA_DIR']);
    const result = await saveMemos(
      memosDir,
      m.id,
      new Date(),
      [...m.attachments.values()].map(a => ({
        name: a.name,
        contentType: a.contentType,
        size: a.size,
        url: a.url,
      })),
      memoDownloader()
    );
    log.info(`Voice memo: saved ${result.saved.join(', ') || 'nothing'} in ${memosDir}`);
    const lines = [
      ...(result.saved.length > 0 ? [MEMO_SAVED] : []),
      ...(result.tooBig > 0 ? [MEMO_TOO_BIG] : []),
    ];
    await m.reply(lines.join('\n\n'));
  }

  /** A DM from anyone but a memo sender: forward it to the owner, and reply once an hour. */
  private async relayDirectMessage(m: Message, correcting: string | null = null): Promise<void> {
    if (!this.ownerId) return;
    const ownerId = this.ownerId;
    await relayToOwner({
      limiter: this.dmReplyLimit,
      now: Date.now(),
      // A correction has its own reply limit, so an earlier relay reply does not swallow the thanks.
      senderId: correcting ? `recap:${correcting}:${m.author.id}` : m.author.id,
      ...(correcting ? { replyText: CORRECTION_REPLY } : {}),
      message: () => ({
        senderName: m.author.globalName ?? m.author.username,
        senderUsername: m.author.username,
        at: new Date(),
        text: m.content,
        attachmentNames: [...m.attachments.values()].map(a => a.name ?? 'fil'),
        ...(correcting ? { about: correctionHeader(correcting) } : {}),
      }),
      forward: async text => {
        const owner = await this.client.users.fetch(ownerId);
        await owner.send({ content: text, allowedMentions: { parse: [] } });
        log.info(`DM relay: forwarded a message from ${m.author.username} to the owner`);
      },
      reply: async text => {
        await m.reply({ content: text, allowedMentions: { parse: [] } });
      },
      log: (line, err) => log.error(line, err),
    });
  }

  /** A DM to the owner; nothing when the owner is not known. */
  private async tellOwner(text: string): Promise<void> {
    if (!this.ownerId) return;
    const owner = await this.client.users.fetch(this.ownerId);
    await owner.send({ content: text, allowedMentions: { parse: [] } });
  }

  /** `/recap`, `/npc`, `/rule` and `/handouts`: one read of the player state, answered only to the asker. */
  private async onLookup(i: ChatInputCommandInteraction): Promise<void> {
    this.readPlayerState ??= createPlayerStateReader({
      dashboardUrl: this.dashboardUrl(),
      token: this.config.playerToken,
      log: log.info,
    });
    const text = !lookupAllowed(i.guildId, this.config.guildId)
      ? LOOKUP_NOT_HERE
      : lookupReply(
          i.commandName,
          i.commandName === 'npc'
            ? i.options.getString('name', true)
            : i.commandName === 'rule'
              ? i.options.getString('words', true)
              : '',
          await this.readPlayerState()
        );
    await i.reply({
      content: text,
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] },
    });
  }

  /** Stop the active recording, convert it and return a short summary. */
  stop(reason: string): Promise<string> {
    return this.recording.stop(reason);
  }

  async shutdown(): Promise<void> {
    if (this.spaceTimer) clearInterval(this.spaceTimer);
    this.stopRecoverRetry?.();
    if (this.sessionPostTimer) clearInterval(this.sessionPostTimer);
    if (this.nudgeTimer) clearInterval(this.nudgeTimer);
    if (this.omensTimer) clearInterval(this.omensTimer);
    if (this.watchdogTimer) clearInterval(this.watchdogTimer);
    this.statusServer?.close();
    if (this.recording.isRecording) log.info(await this.stop('shutdown'));
    await destroyThenClear(() => this.client.destroy(), markerPath(this.config.sessionsDir));
  }
}
