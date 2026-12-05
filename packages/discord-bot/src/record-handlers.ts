/**
 * The `/record start | stop | status` handlers and the memo download, moved out of bot.ts so they
 * can be tested without Discord or a live voice connection. Everything that touches Discord or the
 * voice library comes in as an argument (`RecordDeps`); the file system parts (the recording
 * session, the session folder) are real, so a test can look at what ends up on disk.
 */

import { ChannelType, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { statusText } from './bot-health.js';
import { da, bi, plural } from './i18n.js';
import * as log from './log.js';
import { MAX_MEMO_BYTES } from './memo.js';
import { RecorderHealth } from './rec/health.js';
import { RecordingSession } from './rec/session.js';
import {
  NO_TRACKS_ALERT,
  NO_TRACKS_REPLY,
  UnattendedGuard,
  freeBytes,
  limitsFrom,
  lowSpaceMessage,
  type AutoStop,
  type UnattendedLimits,
} from './rec/unattended.js';

export const RECORD_COMMAND = new SlashCommandBuilder()
  .setName('record')
  .setDescription('Record the voice channel, one track per speaker')
  .setDescriptionLocalizations(da('Optag voice channel, ét spor pr. person'))
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addSubcommand(s =>
    s
      .setName('start')
      .setDescription('Join your voice channel and record')
      .setDescriptionLocalizations(da('Kom ind i din voice channel og optag'))
  )
  .addSubcommand(s =>
    s
      .setName('stop')
      .setDescription('Stop recording and prepare the audio')
      .setDescriptionLocalizations(da('Stop optagelsen og gør lyden klar'))
  )
  .addSubcommand(s =>
    s
      .setName('status')
      .setDescription('Show what is being recorded')
      .setDescriptionLocalizations(da('Vis, hvad der bliver optaget'))
  );

export const NOTICE = bi(
  'Optagelsen er startet: denne voice channel bliver optaget, ét spor pr. person, til session notes. ' +
    'Dit spor ligger på arrangørens pc, også som træningsdata, indtil du beder om at få det slettet.',
  'Recording started: this voice channel is recorded, one track per person, for the session ' +
    "notes. Your track is kept on the organiser's PC, also as training data, until you ask to " +
    'have it deleted.'
);
export const NOT_RECORDING = bi('Der optages ikke.', 'Not recording.');

/** How often the recorder checks for members it has heard nothing from. */
const HEALTH_CHECK_INTERVAL_MS = 30_000;

/** `2026-10-04_1930-discord` in local time. */
export function sessionFolderName(d: Date): string {
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}-discord`;
}

/** A folder under `sessionsDir` that does not exist yet: the base name, then `-2`, `-3` and so on. */
export function uniqueSessionDir(sessionsDir: string, d: Date): string {
  const base = sessionFolderName(d);
  let name = base;
  for (let n = 2; existsSync(join(sessionsDir, name)); n++) name = `${base}-${n}`;
  return join(sessionsDir, name);
}

/** The public reply to `/record stop`: tracks and minutes only, no paths or packet counts. */
export function stopSummary(trackSeconds: number[], incomplete: boolean): string {
  const minutes = Math.max(1, Math.round(Math.max(0, ...trackSeconds) / 60));
  const n = trackSeconds.length;
  const daText = `Optagelsen er stoppet og gemt: ${n} spor, cirka ${minutes} ${plural(minutes, 'minut', 'minutter')}.`;
  const enText = `Recording stopped and saved: ${n} ${plural(n, 'track', 'tracks')}, about ${minutes} ${plural(minutes, 'minute', 'minutes')}.`;
  return incomplete
    ? bi(
        `${daText} Dele af optagelsen mangler måske. Sig det til ejeren før næste session.`,
        `${enText} Part of the recording may be missing. Tell the owner before the next session.`
      )
    : bi(daText, enText);
}

/** What the handlers need from a voice channel (a discord.js `VoiceBasedChannel` fits). */
export interface VoiceChannelLike {
  id: string;
  name: string;
  type: ChannelType;
  send(text: string): Promise<unknown>;
  members: Iterable<
    [
      string,
      {
        user: { username: string; bot: boolean };
        displayName: string;
        voice: { selfMute?: boolean | null; serverMute?: boolean | null };
      },
    ]
  >;
}

/** A voice recorder as the handlers use it (the real one is `VoiceRecorder`). */
export interface RecorderLike {
  start(): Promise<void>;
  stop(): void;
  readonly rtpTapActive: boolean;
  readonly connectionStatus: string;
}

/** What `convertSession` returns, as far as the stop reply needs it. */
export interface ConvertResult {
  tracks: { file: string; seconds: number; stats: { packets: number; droppedDave?: number } }[];
}

/** The part of a `/record` interaction the handlers use. */
export interface RecordInteractionLike {
  options: { getSubcommand(): string };
  user: { id: string };
  guild: { id: string } | null;
  reply(o: { content: string; flags?: number }): Promise<unknown>;
  deferReply(): Promise<unknown>;
  editReply(content: string): Promise<unknown>;
}

export interface RecordDeps {
  sessionsDir: string;
  /** Post to the GM channel, else to `fallback` (the voice channel). */
  alertGm(text: string, fallback?: VoiceChannelLike): Promise<void>;
  /** DM to the owner, once the owner is known. */
  notifyOwner(): ((text: string) => Promise<boolean>) | undefined;
  /** The voice channel of a member of the guild, or undefined when they are in none. */
  voiceChannelOf(guildId: string, userId: string): Promise<VoiceChannelLike | undefined>;
  /** Build the recorder for a channel; the real one joins the channel in `start()`. */
  createRecorder(args: {
    guildId: string;
    channel: VoiceChannelLike;
    session: RecordingSession;
    health: RecorderHealth;
  }): RecorderLike;
  convert(dir: string): ConvertResult;
  /** Bind the clock the session uses (`hrtimeClock` in production). */
  makeClock(): ConstructorParameters<typeof RecordingSession>[1];
  /** Stop and space limits; the defaults when absent. */
  limits?: UnattendedLimits;
  /** Free bytes where recordings go (a test passes a fake); the real disk when absent. */
  freeBytes?: (dir: string) => number | undefined;
  now?: () => Date;
  setIntervalFn?: (fn: () => void, ms: number) => NodeJS.Timeout;
}

interface Active {
  session: RecordingSession;
  recorder: RecorderLike;
  channel: VoiceChannelLike;
  health: RecorderHealth;
  healthTimer: NodeJS.Timeout;
  /** Wall clock in ms when the recording started. */
  startedAtMs: number;
}

/** A recording shorter than this with no tracks is a test or a mistake, not a failure worth an alarm. */
const MIN_ALARM_MS = 2 * 60_000;

export class RecordHandlers {
  private active: Active | undefined;
  /** Folders of recordings this run stopped itself (stop() converts them). */
  readonly stoppedDirs = new Set<string>();

  constructor(private readonly deps: RecordDeps) {}

  get isRecording(): boolean {
    return this.active !== undefined;
  }

  /** The running recording, for the voice state events. */
  get current(): Pick<Active, 'session' | 'channel' | 'health'> | undefined {
    return this.active;
  }

  get activeDir(): string | undefined {
    return this.active?.session.dir;
  }

  /** The dashboard's problems and speaking lists for the health line. */
  healthSnapshot(now: number): {
    problems: ReturnType<RecorderHealth['problems']>;
    speaking: ReturnType<RecorderHealth['speaking']>;
  } {
    return {
      problems: this.active?.health.problems(now) ?? [],
      speaking: this.active?.health.speaking() ?? [],
    };
  }

  /**
   * A recording file could not be written (disk full, no permission): log every one, but tell the
   * channel and the owner only once per recording (`told` is that recording's flag).
   */
  onStreamError(
    channel: VoiceChannelLike,
    told: { value: boolean },
    what: string,
    err: Error
  ): void {
    const detail = `Recording problem: ${what} could not be written (${err.message}). Check the disk space on the recorder host; other files of this recording may be affected too.`;
    log.error(detail, err);
    const daDetail = `Optageproblem: ${what} kunne ikke skrives (${err.message}). Tjek diskpladsen på recorder-værten; andre filer i optagelsen kan også være ramt.`;
    if (told.value) return;
    told.value = true;
    const text = bi(
      'Optageproblem: en del af optagelsen kunne ikke gemmes. Sig det til ejeren, som skal tjekke diskpladsen på recorder-værten.',
      'Recording problem: part of the recording could not be saved. Tell the owner, who should check the disk space on the recorder host.'
    );
    void this.deps.alertGm(text, channel);
    const notify = this.deps.notifyOwner();
    if (notify) void notify(bi(daDetail, detail));
  }

  async onRecord(i: RecordInteractionLike): Promise<void> {
    const sub = i.options.getSubcommand();
    if (sub === 'status') {
      const a = this.active;
      const text = a
        ? statusText(
            a.channel.name,
            a.session.summaries().length,
            a.recorder.rtpTapActive,
            a.recorder.connectionStatus,
            a.health.speakerLines(Date.now())
          )
        : NOT_RECORDING;
      await i.reply({ content: text, flags: MessageFlags.Ephemeral });
      return;
    }
    if (sub === 'stop') {
      if (!this.active) {
        await i.reply({ content: NOT_RECORDING, flags: MessageFlags.Ephemeral });
        return;
      }
      await i.deferReply();
      const summary = await this.stop('command');
      await i.editReply(summary);
      return;
    }
    await this.start(i);
  }

  private async start(i: RecordInteractionLike): Promise<void> {
    if (this.active) {
      await i.reply({
        content: bi(
          `Der optages allerede i ${this.active.channel.name}.`,
          `Already recording in ${this.active.channel.name}.`
        ),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    const guild = i.guild;
    const channel = guild ? await this.deps.voiceChannelOf(guild.id, i.user.id) : undefined;
    if (!guild || channel?.type !== ChannelType.GuildVoice) {
      await i.reply({
        content: bi('Kom ind i en voice channel først.', 'Join a voice channel first.'),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    const limits = this.deps.limits ?? limitsFrom(undefined, undefined, undefined);
    const free = (this.deps.freeBytes ?? freeBytes)(this.deps.sessionsDir);
    if (free !== undefined && free < limits.minFreeBytes) {
      log.error(`/record start refused: ${free} bytes free, minimum ${limits.minFreeBytes}`);
      await i.reply({
        content: lowSpaceMessage(free, limits.minFreeBytes),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    await i.deferReply();
    const now = this.deps.now ?? ((): Date => new Date());
    mkdirSync(this.deps.sessionsDir, { recursive: true });
    const dir = uniqueSessionDir(this.deps.sessionsDir, now());
    mkdirSync(dir);
    const told = { value: false };
    const session = new RecordingSession(
      dir,
      this.deps.makeClock(),
      {
        guildId: guild.id,
        channelId: channel.id,
        channelName: channel.name,
        startedBy: i.user.id,
      },
      now(),
      (what, err) => this.onStreamError(channel, told, what, err)
    );
    for (const [id, m] of channel.members) {
      session.log({ type: 'present', userId: id, username: m.user.username, bot: m.user.bot });
    }
    const health = new RecorderHealth();
    const startedAt = Date.now();
    for (const [id, m] of channel.members) {
      if (!m.user.bot) {
        health.join(id, m.displayName, Boolean(m.voice.selfMute || m.voice.serverMute), startedAt);
      }
    }
    // Built before the timer, so a recorder that cannot be made leaves no timer running.
    const recorder = this.deps.createRecorder({ guildId: guild.id, channel, session, health });
    const guard = new UnattendedGuard(limits, startedAt);
    const every = this.deps.setIntervalFn ?? setInterval;
    const healthTimer = every(() => {
      const up = recorder.connectionStatus === 'ready';
      for (const line of health.silent(Date.now(), up)) void this.deps.alertGm(line, channel);
      const auto = guard.check(Date.now(), health.humanCount());
      if (auto) void this.autoStop(auto, channel);
    }, HEALTH_CHECK_INTERVAL_MS);
    healthTimer.unref();
    this.active = { session, recorder, channel, health, healthTimer, startedAtMs: startedAt };
    try {
      await recorder.start();
    } catch (err) {
      log.error(`Could not join ${channel.name}`, err);
      await this.stop('join failed');
      await i.editReply(
        bi(
          `Kunne ikke komme ind i ${channel.name}. Tjek, at botten må komme ind i den channel, og prøv /record start igen.`,
          `Could not join ${channel.name}. Check that the bot may join that channel, then try /record start again.`
        )
      );
      return;
    }
    await i.editReply(NOTICE);
  }

  /** A guard stopped the recording (nobody there, or the length cap): stop it and say why in the channel. */
  private async autoStop(auto: AutoStop, channel: VoiceChannelLike): Promise<void> {
    log.info(`Recording stopped by itself: ${auto.reason}`);
    const summary = await this.stop(auto.reason);
    if (summary === NOT_RECORDING) return; // a manual /record stop won the race and has said it
    await this.deps.alertGm(`${auto.text}\n\n${summary}`, channel);
  }

  /**
   * People were in the channel but not one track exists: tell the owner and the GM channel, and
   * leave a convert report so the pull and the unpulled-recordings DM see the folder.
   */
  private noTracks(a: Active): string {
    log.error(`Recording produced no tracks although people were present: ${a.session.dir}`);
    try {
      writeFileSync(
        join(a.session.dir, 'raw', 'convert-report.json'),
        `${JSON.stringify({ v: 1, tracks: [], noTracks: true }, null, 2)}\n`
      );
    } catch (err) {
      log.error('Could not write the empty convert report', err);
    }
    void this.deps.alertGm(NO_TRACKS_ALERT, a.channel);
    const notify = this.deps.notifyOwner();
    if (notify) void notify(`${NO_TRACKS_ALERT}\n${a.session.dir}`);
    return NO_TRACKS_REPLY;
  }

  /** Stop the active recording, convert it and return a short summary. */
  async stop(reason: string): Promise<string> {
    const a = this.active;
    if (!a) return NOT_RECORDING;
    this.active = undefined;
    this.stoppedDirs.add(a.session.dir); // stop() converts it itself; the retry pass leaves it alone
    clearInterval(a.healthTimer);
    a.recorder.stop();
    const tracks = await a.session.stop(reason);
    if (
      tracks.length === 0 &&
      a.health.hadHumans() &&
      reason !== 'join failed' &&
      Date.now() - a.startedAtMs >= MIN_ALARM_MS
    ) {
      return this.noTracks(a);
    }
    if (tracks.length === 0)
      return bi(
        'Optagelsen er stoppet. Ingen sagde noget, så der er intet at konvertere.',
        'Recording stopped. Nobody spoke, so there is nothing to convert.'
      );
    try {
      const result = this.deps.convert(a.session.dir);
      // Paths, packet counts and per-file detail stay in the log; the channel gets the short form.
      log.info(
        `Recording converted (${a.session.dir}): ${result.tracks
          .map(
            t =>
              `${t.file}: ${Math.round(t.seconds / 60)} min, ${t.stats.packets} packets${
                t.stats.droppedDave ? `, ${t.stats.droppedDave} undecrypted dropped` : ''
              }`
          )
          .join('; ')}`
      );
      const failed = a.session.failedFiles;
      if (failed.length) log.error(`Files that could not be written: ${failed.join(', ')}`);
      return stopSummary(
        result.tracks.map(t => t.seconds),
        failed.length > 0
      );
    } catch (err) {
      log.error(`Converting the recording failed; raw files kept in ${a.session.dir}`, err);
      return bi(
        'Optagelsen er stoppet, men lyden kunne ikke gøres klar. Råfilerne er gemt. Bed ejeren se i recorder-loggen.',
        'Recording stopped, but the audio could not be prepared. The raw files are kept. Ask the owner to look at the recorder log.'
      );
    }
  }
}

/**
 * The memo download for `saveMemos`: one fetch with a 60 second limit; a file over the memo limit
 * is an error (Discord's own `size` is checked before, this catches a wrong one).
 */
export function memoDownloader(
  fetchFn: (
    url: string,
    init: { signal: AbortSignal }
  ) => Promise<{
    ok: boolean;
    status: number;
    arrayBuffer(): Promise<ArrayBuffer>;
  }> = fetch
): (url: string) => Promise<Uint8Array> {
  return async url => {
    const res = await fetchFn(url, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length > MAX_MEMO_BYTES) throw new Error('download is bigger than a memo');
    return bytes;
  };
}
