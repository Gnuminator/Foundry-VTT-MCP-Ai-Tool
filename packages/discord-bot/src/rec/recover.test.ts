import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sessionFolderName, uniqueSessionDir } from '../bot.js';
import { convertSession } from '../convert/convert.js';
import { RecordingSession, type Clock } from './session.js';
import { findOrphans, recoverMessage, recoverOrphans, startRecoverRetry } from './recover.js';

const dirs: string[] = [];
function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'discord-recover-'));
  dirs.push(d);
  return d;
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const clock: Clock = { now: () => 0 };
const anna = { userId: '111', username: 'anna', displayName: 'Anna' };

/** A session that was never stopped: tracks on disk, no session.json, no convert report. */
async function crashedSession(parent: string, name: string): Promise<string> {
  const dir = join(parent, name);
  const s = new RecordingSession(dir, clock, {}, new Date('2026-10-04T17:30:00Z'));
  s.packet(anna, Buffer.from([0xfc, 1, 0, 0]), undefined);
  await s.stop('test'); // closes the files; the crash is simulated by removing session.json
  rmSync(join(dir, 'raw', 'session.json'));
  return dir;
}

function age(dir: string, ms: number): void {
  const t = new Date(Date.now() - ms);
  for (const f of ['1-anna.rec', 'events.jsonl']) utimesSync(join(dir, 'raw', f), t, t);
}

describe('uniqueSessionDir', () => {
  it('does not reuse a folder from the same minute', () => {
    const parent = tempDir();
    const d = new Date(2026, 9, 4, 19, 30, 15);
    const first = uniqueSessionDir(parent, d);
    expect(first.endsWith(`${sessionFolderName(d)}`)).toBe(true);
    mkdirSync(first);
    const second = uniqueSessionDir(parent, d);
    expect(second).not.toBe(first);
    expect(second.endsWith('-discord-2')).toBe(true);
    mkdirSync(second);
    expect(uniqueSessionDir(parent, d).endsWith('-discord-3')).toBe(true);
  });
});

describe('orphan recovery', () => {
  it('converts a crash half younger than the guard on a later pass and tells the owner', async () => {
    const parent = tempDir();
    const dir = await crashedSession(parent, '2026-10-04_1930-discord');
    age(dir, 10_000); // crash, restart within 10 s
    expect(await recoverOrphans(parent)).toEqual([]); // startup pass: too fresh
    const later = Date.now() + 11 * 60 * 1000;
    const outcomes = await recoverOrphans(parent, { now: later });
    expect(outcomes).toEqual([{ dir, ok: true, tracks: 1 }]);
    expect(recoverMessage(outcomes)).toContain('converted 1 track');
  });

  it('writes a session.json for a recovered session, with what the consent step reads', async () => {
    const parent = tempDir();
    const dir = await crashedSession(parent, '2026-10-04_1930-discord');
    expect(existsSync(join(dir, 'raw', 'session.json'))).toBe(false);
    // what the live recorder logged, plus a last line cut off by the crash
    appendFileSync(
      join(dir, 'raw', 'events.jsonl'),
      `${JSON.stringify({ t: 1, type: 'session_start', guildId: 'g1', channelId: 'c1', channelName: 'Table', startedBy: '111' })}\n` +
        `${JSON.stringify({ t: 2, type: 'subscribe', userId: '111', username: 'Anna_Real' })}\n{"t":3,"ty`
    );
    await recoverOrphans(parent, { now: Date.now() + 11 * 60 * 1000 });
    const path = join(dir, 'raw', 'session.json');
    const text = readFileSync(path, 'utf8');
    const meta = JSON.parse(text) as {
      stopReason: string;
      startedAt: string;
      sampleRate: number;
      guildId: string;
      channelName: string;
      tracks: { userId: string; username: string; displayName: string; file: string }[];
    };
    expect(meta.stopReason).toBe('recovered');
    expect(meta.startedAt).toBe('2026-10-04T17:30:00.000Z');
    expect(meta.sampleRate).toBe(48000);
    expect(meta).toMatchObject({ guildId: 'g1', channelName: 'Table' });
    expect(meta.tracks).toMatchObject([
      {
        userId: '111',
        username: 'Anna_Real',
        displayName: 'Anna_Real',
        file: '1-anna.rec',
        track: 1,
      },
    ]);
    // converting again leaves the recovered file alone
    convertSession(dir);
    expect(readFileSync(path, 'utf8')).toBe(text);
  });

  it('writes no session.json for a folder without tracks', () => {
    const dir = join(tempDir(), '2026-10-04_2100-discord');
    mkdirSync(join(dir, 'raw'), { recursive: true });
    convertSession(dir);
    expect(existsSync(join(dir, 'raw', 'session.json'))).toBe(false);
  });

  it('keeps the session.json of a session that was stopped cleanly', async () => {
    const parent = tempDir();
    const dir = join(parent, '2026-10-04_2000-discord');
    const s = new RecordingSession(dir, clock, {}, new Date('2026-10-04T18:00:00Z'));
    s.packet(anna, Buffer.from([0xfc, 1, 0, 0]), undefined);
    await s.stop('command');
    const before = readFileSync(join(dir, 'raw', 'session.json'), 'utf8');
    convertSession(dir);
    expect(readFileSync(join(dir, 'raw', 'session.json'), 'utf8')).toBe(before);
  });

  it('startRecoverRetry runs the pass on every tick, never twice at once, until stopped', async () => {
    vi.useFakeTimers();
    try {
      let calls = 0;
      let release: () => void = () => undefined;
      const stop = startRecoverRetry(() => {
        calls += 1;
        return new Promise<void>(r => {
          release = r;
        });
      }, 1000);
      await vi.advanceTimersByTimeAsync(3000);
      expect(calls).toBe(1); // first pass still running
      release();
      await vi.advanceTimersByTimeAsync(1000);
      expect(calls).toBe(2);
      release();
      stop();
      await vi.advanceTimersByTimeAsync(5000);
      expect(calls).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('converts an old unconverted run and reports it', async () => {
    const parent = tempDir();
    const dir = await crashedSession(parent, '2026-10-04_1930-discord');
    age(dir, 3_600_000);
    expect(findOrphans(parent)).toEqual([dir]);
    const outcomes = await recoverOrphans(parent);
    expect(outcomes).toEqual([{ dir, ok: true, tracks: 1 }]);
    expect(existsSync(join(dir, '1-anna.ogg'))).toBe(true);
    expect(recoverMessage(outcomes)).toContain('converted 1 track');
    expect(findOrphans(parent)).toEqual([]); // convert-report.json now exists
  });

  it('leaves a fresh run, the active run and folders without tracks alone', async () => {
    const parent = tempDir();
    const fresh = await crashedSession(parent, 'fresh');
    const old = await crashedSession(parent, 'old');
    age(old, 3_600_000);
    mkdirSync(join(parent, 'empty', 'raw'), { recursive: true });
    writeFileSync(join(parent, 'note.txt'), 'x');
    expect(findOrphans(parent)).toEqual([old]);
    expect(findOrphans(parent, { isActive: dir => dir === old })).toEqual([]);
    expect(fresh).toBeTruthy();
  });

  it('reports a folder that fails and still handles the others', async () => {
    const parent = tempDir();
    const a = await crashedSession(parent, 'a');
    const b = await crashedSession(parent, 'b');
    age(a, 3_600_000);
    age(b, 3_600_000);
    const outcomes = await recoverOrphans(parent, {}, dir => {
      if (dir === a) throw new Error('bad track');
      return { dir, tracks: [], speakersWritten: false };
    });
    expect(outcomes.map(o => o.ok)).toEqual([false, true]);
    expect(recoverMessage(outcomes)).toContain('could not convert (bad track)');
    expect(recoverMessage([])).toBeUndefined();
    // The failed one is not tried (and reported) again at the next start.
    expect(findOrphans(parent)).toEqual([b]);
  });

  it('skips a folder that became the active recording while it waited', async () => {
    const parent = tempDir();
    const a = await crashedSession(parent, 'a');
    age(a, 3_600_000);
    const outcomes = await recoverOrphans(parent, { isActive: () => true });
    expect(outcomes).toEqual([]);
  });
});
