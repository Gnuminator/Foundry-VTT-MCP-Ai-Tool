/**
 * Join a voice channel and feed every speaker's Opus packets into a {@link RecordingSession}.
 *
 * - The bot joins self-muted and not deafened (it has to hear to record).
 * - One `Manual` subscription per user for the whole session: `AfterSilence` would end and
 *   restart streams between sentences and lose the first packets of each one.
 * - A stream the library destroys (a decrypt error) is subscribed again at once.
 * - A dropped connection is rejoined with backoff; the session clock keeps running, so the gap
 *   becomes silence in the converted audio and a `disconnected` event in the log.
 */

import {
  EndBehaviorType,
  VoiceConnectionStatus,
  entersState,
  joinVoiceChannel,
  type DiscordGatewayAdapterCreator,
  type VoiceConnection,
} from '@discordjs/voice';
import { bi } from '../i18n.js';
import type { RecorderHealth } from './health.js';
import { installRtpTap, type RtpTap } from './rtp-tap.js';
import type { RecordingSession, SpeakerInfo } from './session.js';

export interface VoiceTarget {
  guildId: string;
  channelId: string;
  adapterCreator: DiscordGatewayAdapterCreator;
}

export interface VoiceRecorderOptions {
  target: VoiceTarget;
  session: RecordingSession;
  resolveSpeaker(userId: string): SpeakerInfo;
  /** Something the GM should know about (connection lost, rejoin failed). */
  alert?(message: string): void;
  /** Last-packet times and report de-duplication (rec/health.ts); absent in tests. */
  health?: RecorderHealth;
  /** The clock for `health` in ms; default Date.now. */
  nowMs?: () => number;
}

/** A connection not Ready this long after it began reconnecting is destroyed so the rejoin path runs. */
export const READY_WATCHDOG_MS = 30_000;

const REJOIN_DELAYS_MS = [1_000, 2_000, 5_000, 10_000, 30_000];

/**
 * Remove secrets from a `@discordjs/voice` debug line: the voice encryption key (op 4
 * `secret_key`, and `secretKey` in state dumps, as an array or an index object), the voice
 * session `token`, the `session_id`, the `endpoint`, any `nonceBuffer` contents, and the same
 * names written as `name=value`.
 */
export function redactVoiceDebug(message: string): string {
  return (
    message
      .replace(/"secret_?[kK]ey"\s*:\s*(\[[^\]]*\]|\{[^}]*\})/g, '"secretKey":"[redacted]"')
      .replace(/"token"\s*:\s*"[^"]*"/g, '"token":"[redacted]"')
      .replace(/"nonceBuffer"\s*:\s*\{[^}]*\}/g, '"nonceBuffer":"[redacted]"')
      // The voice session id and the server address identify the live session (item recorder-heartbeat).
      .replace(/"(session_?[iI]d|endpoint)"\s*:\s*"[^"]*"/g, '"$1":"[redacted]"')
      // Other shapes: key=value in a URL or a plain log line.
      .replace(/\b(token|session_?id)=[^\s&,;"']+/gi, '$1=[redacted]')
      // The key written as a list (`secret_key=9,8,7`, `= 9, 8`, `: [9, 8, 7]`) or a quoted string must not stop at the first comma.
      .replace(
        /\b(secret_?key)\s*[:=]\s*(?:\[[^\]]*\]|"[^"]*"|'[^']*'|[^\s&,;"'\]]+(?:\s*,\s*[^\s&,;"'\]]+)*)/gi,
        '$1=[redacted]'
      )
  );
}

export class VoiceRecorder {
  private connection: VoiceConnection | undefined;
  private tap: RtpTap | undefined;
  private readonly subscribed = new Set<string>();
  private readonly skippedBots = new Set<string>();
  private stopping = false;
  private rejoinAttempt = 0;

  constructor(private readonly opts: VoiceRecorderOptions) {}

  get rtpTapActive(): boolean {
    return this.tap?.active ?? false;
  }

  /** The voice connection's state for /record status ("ready", "signalling", ...). */
  get connectionStatus(): string {
    return this.connection?.state.status ?? 'none';
  }

  private now(): number {
    return (this.opts.nowMs ?? Date.now)();
  }

  private report(message: string | null | undefined): void {
    if (message) this.opts.alert?.(message);
  }

  /** Join and resolve once the connection is ready (or reject after `timeoutMs`). */
  async start(timeoutMs = 20_000): Promise<void> {
    this.connect();
    await entersState(this.connection!, VoiceConnectionStatus.Ready, timeoutMs);
  }

  private connect(): void {
    const { target, session } = this.opts;
    const connection = joinVoiceChannel({
      guildId: target.guildId,
      channelId: target.channelId,
      adapterCreator: target.adapterCreator,
      selfDeaf: false,
      selfMute: true,
      daveEncryption: true,
      debug: true,
    });
    this.connection = connection;
    this.subscribed.clear();
    const { receiver } = connection;
    // Must happen before the networking layer attaches the UDP listener (see rtp-tap.ts).
    this.tap = installRtpTap(receiver, (ssrc, pt) => {
      const userId = receiver.ssrcMap.get(ssrc)?.userId;
      session.log({ type: 'udp_ssrc', ssrc, payloadType: pt, userId: userId ?? null });
    });
    session.log({ type: 'connect', channelId: target.channelId, rtpTap: this.tap.active });
    receiver.ssrcMap.on('create', (data: { userId: string; audioSSRC: number }) =>
      session.log({ type: 'ssrc_mapped', userId: data.userId, ssrc: data.audioSSRC })
    );

    const { speaking } = receiver;
    speaking.on('start', (userId: string) => {
      session.log({ type: 'speaking_start', userId });
      this.subscribe(userId);
    });
    speaking.on('end', (userId: string) => session.log({ type: 'speaking_end', userId }));

    connection.on('stateChange', (from, to) => {
      if (from.status === to.status) return;
      session.log({ type: 'connection_state', from: from.status, to: to.status });
      if (to.status === VoiceConnectionStatus.Ready) this.rejoinAttempt = 0;
      if (to.status === VoiceConnectionStatus.Disconnected) void this.onDisconnected(connection);
      const current = this.connection === connection;
      if (to.status === VoiceConnectionStatus.Destroyed && current && !this.stopping) {
        void this.reconnect();
      }
    });
    connection.on('error', err => {
      session.log({ type: 'connection_error', message: err.message });
      this.report(this.opts.health?.connectionError(err.message, this.now()));
    });
    connection.on('debug', (message: string) => {
      // The full stream goes to voice-debug.log with keys and tokens removed; the event log
      // only gets the library's own DAVE and decrypt lines, never raw gateway payloads.
      const clean = redactVoiceDebug(message);
      session.debug(clean);
      if (/^\[NW\] \[DAVE\]|decrypt/i.test(message)) session.log({ type: 'debug', message: clean });
    });
  }

  private subscribe(userId: string): void {
    const connection = this.connection;
    if (!connection || this.stopping || this.subscribed.has(userId)) return;
    const { receiver } = connection;
    const speaker = this.opts.resolveSpeaker(userId);
    if (speaker.bot) {
      // Another bot (music, a dice bot) is not a player: no track, no consent question.
      if (!this.skippedBots.has(userId)) {
        this.skippedBots.add(userId);
        this.opts.session.log({ type: 'skip_bot', userId, username: speaker.username });
      }
      return;
    }
    const stream = receiver.subscribe(userId, { end: { behavior: EndBehaviorType.Manual } });
    this.subscribed.add(userId);
    this.opts.session.log({ type: 'subscribe', userId, username: speaker.username });

    stream.on('data', (packet: Buffer) => {
      const rtp = this.tap?.current(receiver.ssrcMap.get(userId)?.audioSSRC);
      this.opts.session.packet(speaker, packet, rtp);
      this.opts.health?.packet(userId, speaker.displayName, this.now());
    });
    stream.on('error', (err: Error) => {
      this.opts.session.log({ type: 'stream_error', userId, message: err.message });
      this.report(
        this.opts.health?.streamError(userId, speaker.displayName, err.message, this.now())
      );
    });
    stream.once('close', () => {
      this.subscribed.delete(userId);
      this.opts.session.log({ type: 'stream_closed', userId });
      if (!this.stopping && this.connection === connection)
        setImmediate(() => this.subscribe(userId));
    });
  }

  private async onDisconnected(connection: VoiceConnection): Promise<void> {
    this.opts.session.log({ type: 'disconnected' });
    try {
      // Moving channels or a short network hiccup: the library reconnects by itself.
      await Promise.race([
        entersState(connection, VoiceConnectionStatus.Signalling, 5_000),
        entersState(connection, VoiceConnectionStatus.Connecting, 5_000),
      ]);
      // Watchdog: a self-heal that hangs in Signalling or Connecting must not stay there forever.
      await entersState(connection, VoiceConnectionStatus.Ready, READY_WATCHDOG_MS);
    } catch {
      if (this.stopping || this.connection !== connection) return;
      if (connection.state.status === VoiceConnectionStatus.Destroyed) return; // already on its way
      this.opts.alert?.(
        bi(
          'Optagebotten mistede voice-forbindelsen og prøver at komme ind igen.',
          'Recording bot lost the voice connection; trying to rejoin.'
        )
      );
      this.destroyConnection(); // the Destroyed handler rejoins
    }
  }

  private async reconnect(): Promise<void> {
    const delay = REJOIN_DELAYS_MS[Math.min(this.rejoinAttempt, REJOIN_DELAYS_MS.length - 1)];
    this.rejoinAttempt++;
    this.opts.session.log({ type: 'rejoin_wait', attempt: this.rejoinAttempt, delayMs: delay });
    await new Promise(r => setTimeout(r, delay));
    if (this.stopping) return;
    try {
      await this.start();
      this.opts.session.log({ type: 'rejoined', attempt: this.rejoinAttempt });
      this.opts.health?.rejoined();
      this.opts.alert?.(
        bi(
          'Optagebotten er tilbage i voice channel.',
          'Recording bot is back in the voice channel.'
        )
      );
    } catch (err) {
      this.opts.session.log({ type: 'rejoin_failed', message: (err as Error).message });
      // From attempt 3 on, repeated every 5 minutes (it used to say so once and then go quiet).
      this.report(this.opts.health?.rejoinFailed(this.rejoinAttempt, this.now()));
      // Destroying the half-open connection schedules the next try through its Destroyed event.
      this.destroyConnection();
    }
  }

  private destroyConnection(): void {
    const connection = this.connection;
    if (connection && connection.state.status !== VoiceConnectionStatus.Destroyed) {
      connection.destroy();
    }
  }

  /**
   * Rehearsals only: drop the voice connection as if it failed, so the normal rejoin path
   * (backoff, rejoin, alerts) runs.
   */
  simulateDrop(): void {
    this.opts.session.log({ type: 'simulated_drop' });
    this.destroyConnection();
  }

  stop(): void {
    this.stopping = true;
    this.destroyConnection();
  }
}
