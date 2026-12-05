import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { ChannelType, PermissionFlagsBits } from 'discord.js';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MAX_MEMO_BYTES, saveMemos } from './memo.js';
import { NO_TRACKS_ALERT, NO_TRACKS_REPLY, limitsFrom } from './rec/unattended.js';
import { findUnpulled } from './unpulled-notify.js';
import {
  NOT_RECORDING,
  NOTICE,
  RECORD_COMMAND,
  RecordHandlers,
  memoDownloader,
  stopSummary,
  type ConvertResult,
  type RecordDeps,
  type RecordInteractionLike,
  type RecorderLike,
  type VoiceChannelLike,
} from './record-handlers.js';

const dirs: string[] = [];
function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'discord-handlers-'));
  dirs.push(d);
  return d;
}
afterEach(() => {
  vi.useRealTimers();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const anna = { userId: '111', username: 'anna', displayName: 'Anna' };
const bo = { userId: '222', username: 'bo', displayName: 'Bo' };
const frame = (id: number): Buffer => Buffer.from([0xfc, id, 0, 0]);

function fakeChannel(): VoiceChannelLike {
  return {
    id: 'v1',
    name: 'Table',
    type: ChannelType.GuildVoice,
    send: vi.fn(() => Promise.resolve()),
    members: new Map([
      ['111', { user: { username: 'anna', bot: false }, displayName: 'Anna', voice: {} }],
    ]),
  };
}

function fakeInteraction(sub: string): RecordInteractionLike & {
  replies: string[];
  edits: string[];
  deferred: boolean;
} {
  const i = {
    options: { getSubcommand: (): string => sub },
    user: { id: '111' },
    guild: { id: 'g1' },
    replies: [] as string[],
    edits: [] as string[],
    deferred: false,
    reply: (o: { content: string }): Promise<void> => {
      i.replies.push(o.content);
      return Promise.resolve();
    },
    deferReply: (): Promise<void> => {
      i.deferred = true;
      return Promise.resolve();
    },
    editReply: (c: string): Promise<void> => {
      i.edits.push(c);
      return Promise.resolve();
    },
  };
  return i;
}

const converted: ConvertResult = {
  tracks: [{ file: '1-anna.ogg', seconds: 600, stats: { packets: 5 } }],
};

function setup(
  over: Partial<RecordDeps> = {},
  recorder?: Partial<RecorderLike>
): {
  handlers: RecordHandlers;
  sessionsDir: string;
  channel: VoiceChannelLike;
  rec: RecorderLike;
  notify: ReturnType<typeof vi.fn>;
  alertGm: ReturnType<typeof vi.fn>;
  convert: ReturnType<typeof vi.fn>;
  ticks: (() => void)[];
} {
  const ticks: (() => void)[] = [];
  const sessionsDir = join(tempDir(), 'sessions');
  const channel = fakeChannel();
  const rec: RecorderLike = {
    start: vi.fn(() => Promise.resolve()),
    stop: vi.fn(),
    rtpTapActive: true,
    connectionStatus: 'ready',
    ...recorder,
  };
  const notify = vi.fn(() => Promise.resolve(true));
  const alertGm = vi.fn(() => Promise.resolve());
  const convert = vi.fn(() => converted);
  const handlers = new RecordHandlers({
    sessionsDir,
    alertGm,
    notifyOwner: (): typeof notify => notify,
    voiceChannelOf: (): Promise<VoiceChannelLike> => Promise.resolve(channel),
    createRecorder: (): RecorderLike => rec,
    convert,
    makeClock: (): { now(): number } => ({ now: (): number => 0 }),
    freeBytes: (): number => 100 * 1024 ** 3,
    setIntervalFn: (fn): NodeJS.Timeout => {
      ticks.push(fn);
      return setInterval(() => undefined, 1_000_000);
    },
    ...over,
  });
  return { handlers, sessionsDir, channel, rec, notify, alertGm, convert, ticks };
}

describe('/record command', () => {
  it('is built for members with Manage Server by default', () => {
    expect(RECORD_COMMAND.toJSON().default_member_permissions).toBe(
      String(PermissionFlagsBits.ManageGuild)
    );
  });
});

describe('/record start', () => {
  it('joins, answers with the notice and reports status', async () => {
    const { handlers, rec } = setup();
    const start = fakeInteraction('start');
    await handlers.onRecord(start);
    expect(rec.start).toHaveBeenCalledOnce();
    expect(start.edits).toEqual([NOTICE]);
    expect(handlers.isRecording).toBe(true);

    const status = fakeInteraction('status');
    await handlers.onRecord(status);
    expect(status.replies[0]).toContain('Table');
  });

  it('says what went wrong when the voice join fails and leaves nothing running', async () => {
    const { handlers, rec, sessionsDir } = setup(
      {},
      { start: vi.fn(() => Promise.reject(new Error('no permission'))) }
    );
    const start = fakeInteraction('start');
    await handlers.onRecord(start);
    expect(start.edits).toHaveLength(1);
    expect(start.edits[0]).toContain('Could not join Table');
    expect(start.edits[0]).toContain('Kunne ikke komme ind i Table');
    expect(handlers.isRecording).toBe(false);
    expect(handlers.current).toBeUndefined();
    expect(rec.stop).toHaveBeenCalledOnce();
    // the folder was made, but the recorder is not marked as running
    expect(existsSync(sessionsDir)).toBe(true);
    const status = fakeInteraction('status');
    await handlers.onRecord(status);
    expect(status.replies).toEqual([NOT_RECORDING]);
    // a second try starts clean
    const again = fakeInteraction('start');
    (rec.start as ReturnType<typeof vi.fn>).mockResolvedValueOnce(undefined);
    await handlers.onRecord(again);
    expect(again.edits).toEqual([NOTICE]);
    expect(handlers.isRecording).toBe(true);
  });

  it('refuses a second recording and a caller outside a voice channel', async () => {
    const { handlers } = setup();
    await handlers.onRecord(fakeInteraction('start'));
    const second = fakeInteraction('start');
    await handlers.onRecord(second);
    expect(second.replies[0]).toContain('Already recording in Table');

    const none = setup({ voiceChannelOf: () => Promise.resolve(undefined) });
    const lonely = fakeInteraction('start');
    await none.handlers.onRecord(lonely);
    expect(lonely.replies[0]).toContain('Join a voice channel first');
    expect(none.handlers.isRecording).toBe(false);
  });
});

describe('/record stop', () => {
  it('says so when nothing is recording', async () => {
    const { handlers } = setup();
    const stop = fakeInteraction('stop');
    await handlers.onRecord(stop);
    expect(stop.replies).toEqual([NOT_RECORDING]);
  });

  it('finalises every file, converts and replies with the summary', async () => {
    const { handlers, convert, rec } = setup();
    await handlers.onRecord(fakeInteraction('start'));
    const session = handlers.current!.session;
    session.packet(anna, frame(1), undefined);
    session.packet(bo, frame(2), undefined);
    const dir = session.dir;

    const stop = fakeInteraction('stop');
    await handlers.onRecord(stop);
    expect(stop.deferred).toBe(true);
    expect(stop.edits).toEqual([stopSummary([600], false)]);
    expect(rec.stop).toHaveBeenCalledOnce();
    expect(convert).toHaveBeenCalledWith(dir);
    expect(handlers.isRecording).toBe(false);
    expect(handlers.stoppedDirs.has(dir)).toBe(true);
    const meta = JSON.parse(readFileSync(join(dir, 'raw', 'session.json'), 'utf8')) as {
      stopReason: string;
      tracks: { file: string; packets: number }[];
    };
    expect(meta.stopReason).toBe('command');
    expect(meta.tracks.map(t => [t.file, t.packets])).toEqual([
      ['1-anna.rec', 1],
      ['2-bo.rec', 1],
    ]);
    expect(existsSync(join(dir, 'raw', 'events.jsonl'))).toBe(true);
  });

  it('keeps the raw files and says so when the conversion fails', async () => {
    const { handlers } = setup({
      convert: () => {
        throw new Error('ffmpeg missing');
      },
    });
    await handlers.onRecord(fakeInteraction('start'));
    handlers.current!.session.packet(anna, frame(1), undefined);
    const stop = fakeInteraction('stop');
    await handlers.onRecord(stop);
    expect(stop.edits[0]).toContain('Råfilerne er gemt');
    expect(stop.edits[0]).toContain('raw files are kept');
  });

  it('tells the owner and the GM channel when people were there but no track exists', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(0);
    const { handlers, convert, alertGm, notify } = setup();
    await handlers.onRecord(fakeInteraction('start'));
    const dir = handlers.current!.session.dir;
    vi.setSystemTime(3 * 60_000);
    const stop = fakeInteraction('stop');
    await handlers.onRecord(stop);
    expect(stop.edits[0]).toBe(NO_TRACKS_REPLY);
    expect(alertGm).toHaveBeenCalledWith(NO_TRACKS_ALERT, expect.anything());
    expect(notify).toHaveBeenCalledOnce();
    expect(convert).not.toHaveBeenCalled();
    // the folder carries a convert report, so the pull and the unpulled-recordings DM see it
    const report = JSON.parse(readFileSync(join(dir, 'raw', 'convert-report.json'), 'utf8')) as {
      tracks: unknown[];
      noTracks: boolean;
    };
    expect(report).toMatchObject({ tracks: [], noTracks: true });
    expect(findUnpulled(join(dir, '..')).map(s => s.name)).toEqual([basename(dir)]);
  });

  it('keeps the plain message for a recording stopped within two minutes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(0);
    const { handlers, alertGm, notify } = setup();
    await handlers.onRecord(fakeInteraction('start'));
    vi.setSystemTime(60_000);
    const stop = fakeInteraction('stop');
    await handlers.onRecord(stop);
    expect(stop.edits[0]).toContain('Nobody spoke');
    expect(alertGm).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it('keeps the plain message when nobody was ever in the channel', async () => {
    const channel = fakeChannel();
    (channel as { members: unknown }).members = new Map();
    const { handlers, alertGm, notify } = setup({ voiceChannelOf: () => Promise.resolve(channel) });
    await handlers.onRecord(fakeInteraction('start'));
    const stop = fakeInteraction('stop');
    await handlers.onRecord(stop);
    expect(stop.edits[0]).toContain('Nobody spoke');
    expect(alertGm).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it('does not raise the no-track alarm when the voice join failed', async () => {
    const { handlers, alertGm } = setup({}, { start: vi.fn(() => Promise.reject(new Error('x'))) });
    await handlers.onRecord(fakeInteraction('start'));
    expect(alertGm).not.toHaveBeenCalled();
  });
});

describe('the unattended guards', () => {
  afterEach(() => vi.useRealTimers());

  it('refuses /record start below the free space minimum and says how much is free', async () => {
    const { handlers, rec } = setup({ freeBytes: () => 0.5 * 1024 ** 3 });
    const start = fakeInteraction('start');
    await handlers.onRecord(start);
    expect(start.replies[0]).toContain('0.5 GB');
    expect(start.deferred).toBe(false);
    expect(rec.start).not.toHaveBeenCalled();
    expect(handlers.isRecording).toBe(false);
  });

  it('starts when the free space is unknown', async () => {
    const { handlers } = setup({ freeBytes: () => undefined });
    await handlers.onRecord(fakeInteraction('start'));
    expect(handlers.isRecording).toBe(true);
  });

  it('stops by itself when the channel stays empty and posts why', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(0);
    const { handlers, ticks, alertGm, convert } = setup();
    await handlers.onRecord(fakeInteraction('start'));
    handlers.current!.session.packet(anna, frame(1), undefined);
    handlers.current!.health.leave('111');
    const tick = ticks[0];
    vi.setSystemTime(5 * 60_000);
    tick();
    expect(handlers.isRecording).toBe(true);
    vi.setSystemTime(26 * 60_000);
    tick();
    await vi.waitFor(() => expect(handlers.isRecording).toBe(false), { timeout: 5000 });
    await vi.waitFor(() => expect(alertGm).toHaveBeenCalled(), { timeout: 5000 });
    const text = (alertGm.mock.calls.at(-1) as unknown as [string])[0];
    expect(text).toContain('stops by itself');
    expect(text).toContain('20 minutes');
    expect(convert).toHaveBeenCalledOnce();
    const meta = JSON.parse(
      readFileSync(
        join(handlers.stoppedDirs.values().next().value as string, 'raw', 'session.json'),
        'utf8'
      )
    ) as { stopReason: string };
    expect(meta.stopReason).toBe('auto-empty');
  });

  it('stops at the hard cap with people still there', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(0);
    const { handlers, ticks, alertGm } = setup({
      limits: limitsFrom(20, 1, 2),
    });
    await handlers.onRecord(fakeInteraction('start'));
    handlers.current!.session.packet(anna, frame(1), undefined);
    vi.setSystemTime(3_600_000);
    ticks[0]();
    await vi.waitFor(() => expect(handlers.isRecording).toBe(false), { timeout: 5000 });
    await vi.waitFor(
      () => {
        const texts = alertGm.mock.calls.map(c => String((c as unknown[])[0]));
        expect(texts.some(t => t.includes('1 hours') && t.includes('stops by itself'))).toBe(true);
      },
      { timeout: 5000 }
    );
  });

  it('leaves no timer when the recorder cannot be made', async () => {
    const { handlers, ticks } = setup({
      createRecorder: () => {
        throw new Error('not in server');
      },
    });
    await expect(handlers.onRecord(fakeInteraction('start'))).rejects.toThrow('not in server');
    expect(ticks).toHaveLength(0);
    expect(handlers.isRecording).toBe(false);
  });
});

describe('a stream error for one speaker', () => {
  it('tells the channel and the owner once and keeps the other speakers recording', async () => {
    const { handlers, alertGm, notify, channel } = setup();
    await handlers.onRecord(fakeInteraction('start'));
    const session = handlers.current!.session;
    mkdirSync(join(session.dir, 'raw', '1-anna.rec')); // opening it fails (EISDIR)
    session.packet(anna, frame(1), undefined);
    session.packet(anna, frame(2), undefined);
    session.packet(bo, frame(3), undefined);
    await vi.waitFor(() => expect(alertGm).toHaveBeenCalledOnce(), { timeout: 5000 });
    expect(alertGm).toHaveBeenCalledWith(expect.stringContaining('Optageproblem'), channel);
    expect(notify).toHaveBeenCalledOnce();
    expect(session.failedFiles).toEqual(['1-anna.rec']);
    expect(handlers.isRecording).toBe(true);

    session.packet(bo, frame(4), undefined);
    const stop = fakeInteraction('stop');
    await handlers.onRecord(stop);
    expect(stop.edits[0]).toBe(stopSummary([600], true));
    expect(alertGm).toHaveBeenCalledOnce();
    const bo2 = session.summaries().find(t => t.file === '2-bo.rec');
    expect(bo2?.packets).toBe(2);
  });

  it('tells only the channel when no owner DM is set up', () => {
    const { handlers, alertGm, channel } = setup({ notifyOwner: () => undefined });
    const told = { value: false };
    handlers.onStreamError(channel, told, 'x.rec', new Error('disk full'));
    handlers.onStreamError(channel, told, 'y.rec', new Error('disk full'));
    expect(alertGm).toHaveBeenCalledOnce();
    expect(told.value).toBe(true);
  });
});

describe('the memo download', () => {
  type FetchLike = NonNullable<Parameters<typeof memoDownloader>[0]>;
  const reply =
    (okFlag: boolean, status: number, bytes: number): FetchLike =>
    () =>
      Promise.resolve({
        ok: okFlag,
        status,
        arrayBuffer: () => Promise.resolve(new ArrayBuffer(bytes)),
      });
  const ok = (bytes: number): FetchLike => reply(true, 200, bytes);

  it('returns the bytes of a small file', async () => {
    const bytes = await memoDownloader(ok(10))('https://cdn.example/a.ogg');
    expect(bytes.length).toBe(10);
  });

  it('fails on an HTTP error and on a file over the memo limit', async () => {
    await expect(memoDownloader(reply(false, 404, 0))('u')).rejects.toThrow('HTTP 404');
    await expect(memoDownloader(ok(MAX_MEMO_BYTES + 1))('u')).rejects.toThrow('bigger than a memo');
  });

  it('refuses an attachment over the size limit without downloading it', async () => {
    const download = vi.fn(() => Promise.resolve(new Uint8Array(1)));
    const result = await saveMemos(
      join(tempDir(), 'memos'),
      '123',
      new Date('2026-12-05T10:00:00'),
      [
        {
          name: 'big.ogg',
          contentType: 'audio/ogg',
          size: MAX_MEMO_BYTES + 1,
          url: 'https://cdn.example/big.ogg',
        },
      ],
      download
    );
    expect(result).toEqual({ saved: [], tooBig: 1 });
    expect(download).not.toHaveBeenCalled();
  });
});
