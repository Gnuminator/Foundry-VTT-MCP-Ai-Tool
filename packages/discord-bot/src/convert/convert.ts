/**
 * Turn a recording session's `raw/` folder into the layout the transcriber reads:
 * `<session>/<n>-<username>.ogg` (Craig naming), every track starting at session start, plus a
 * `speakers.json` for the session pipeline (kept if one already exists, so hand edits survive)
 * and `raw/convert-report.json` with the numbers worth checking.
 */

import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { decodeTrack } from '../rec/format.js';
import type { TrackSummary } from '../rec/session.js';
import { OggOpusWriter } from './ogg.js';
import { buildTimeline, type TimelineStats } from './timeline.js';

export interface ConvertedTrack {
  file: string;
  userId: string;
  track: number;
  seconds: number;
  truncatedBytes: number;
  stats: TimelineStats;
}

export interface ConvertResult {
  dir: string;
  tracks: ConvertedTrack[];
  speakersWritten: boolean;
}

interface SessionJson {
  tracks?: TrackSummary[];
}

function readSessionJson(rawDir: string): SessionJson {
  const p = join(rawDir, 'session.json');
  if (!existsSync(p)) return {}; // a crashed session: the .rec headers still carry the ids
  return JSON.parse(readFileSync(p, 'utf8')) as SessionJson;
}

/** What `events.jsonl` says about the session, for a recovered `session.json`; empty when unreadable. */
interface EventFacts {
  meta: Record<string, unknown>;
  usernames: Map<string, string>;
}

function readEventFacts(rawDir: string): EventFacts {
  const facts: EventFacts = { meta: {}, usernames: new Map() };
  const p = join(rawDir, 'events.jsonl');
  if (!existsSync(p)) return facts;
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      const e = JSON.parse(line) as Record<string, unknown>;
      if (e.type === 'session_start') {
        for (const k of ['guildId', 'channelId', 'channelName', 'startedBy']) {
          if (e[k] !== undefined) facts.meta[k] = e[k];
        }
      } else if (
        (e.type === 'subscribe' || e.type === 'present') &&
        typeof e.userId === 'string' &&
        typeof e.username === 'string'
      ) {
        facts.usernames.set(e.userId, e.username);
      }
    } catch {
      // a line cut off by the crash
    }
  }
  return facts;
}

/**
 * A session that was never stopped has no `session.json`, and the consent step and the notes run
 * need one. Build it from what is on disk: the `.rec` headers, the track files and `events.jsonl`.
 */
function writeRecoveredSessionJson(
  rawDir: string,
  tracks: TrackSummary[],
  startedAt: string,
  endSamples: number
): void {
  const facts = readEventFacts(rawDir);
  let stoppedAt = new Date().toISOString();
  try {
    stoppedAt = statSync(join(rawDir, 'events.jsonl')).mtime.toISOString();
  } catch {
    // no event log: the conversion time stands in
  }
  const named = tracks.map(t => {
    const username = facts.usernames.get(t.userId) ?? t.username;
    return { ...t, username, displayName: username };
  });
  writeFileSync(
    join(rawDir, 'session.json'),
    `${JSON.stringify(
      {
        v: 1,
        startedAt,
        stoppedAt,
        endSamples,
        sampleRate: 48000,
        stopReason: 'recovered',
        ...facts.meta,
        tracks: named,
      },
      null,
      2
    )}\n`
  );
}

export function convertSession(dir: string): ConvertResult {
  const rawDir = join(dir, 'raw');
  if (!existsSync(rawDir)) throw new Error(`No raw/ folder in ${dir}`);
  const hadSessionJson = existsSync(join(rawDir, 'session.json'));
  const session = readSessionJson(rawDir);
  const recovered: TrackSummary[] = [];
  let startedAt = '';
  let endSamples = 0;
  const byUser = new Map((session.tracks ?? []).map(t => [t.userId, t]));

  const recFiles = readdirSync(rawDir)
    .filter(f => f.endsWith('.rec'))
    .sort((a, b) => parseInt(a, 10) - parseInt(b, 10));

  const tracks: ConvertedTrack[] = [];
  const speakers: Record<string, { player: string }> = {};
  for (const recFile of recFiles) {
    const decoded = decodeTrack(readFileSync(join(rawDir, recFile)));
    const stem = basename(recFile, '.rec');
    const writer = new OggOpusWriter(decoded.header.track, 2, [
      `DISCORD_USER_ID=${decoded.header.userId}`,
      `SESSION_START=${decoded.header.sessionStart}`,
    ]);
    const stats = buildTimeline(decoded.records, p => writer.write(p.packet, p.samples));
    const file = `${stem}.ogg`;
    writeFileSync(join(dir, file), writer.finish());

    if (!hadSessionJson) {
      const username = stem.replace(/^\d+-/, '');
      recovered.push({
        userId: decoded.header.userId,
        username,
        displayName: username,
        track: decoded.header.track,
        file: recFile,
        packets: decoded.records.length,
        bytes: statSync(join(rawDir, recFile)).size,
      });
      if (!startedAt || decoded.header.sessionStart < startedAt) {
        startedAt = decoded.header.sessionStart;
      }
      endSamples = Math.max(endSamples, stats.endSamples);
    }
    const info = byUser.get(decoded.header.userId);
    // The transcriber names a Craig track `1-anna` as speaker `anna`; key speakers.json the same.
    const speakerId = stem.replace(/^\d+-/, '');
    speakers[speakerId] = { player: info?.displayName ?? speakerId };
    tracks.push({
      file,
      userId: decoded.header.userId,
      track: decoded.header.track,
      seconds: Math.round(stats.endSamples / 480) / 100,
      truncatedBytes: decoded.truncatedBytes,
      stats,
    });
  }

  if (!hadSessionJson && recovered.length > 0) {
    writeRecoveredSessionJson(rawDir, recovered, startedAt, endSamples);
  }

  const speakersPath = join(dir, 'speakers.json');
  const speakersWritten = !existsSync(speakersPath);
  if (speakersWritten) writeFileSync(speakersPath, `${JSON.stringify(speakers, null, 2)}\n`);
  writeFileSync(
    join(rawDir, 'convert-report.json'),
    `${JSON.stringify({ convertedAt: new Date().toISOString(), tracks }, null, 2)}\n`
  );
  return { dir, tracks, speakersWritten };
}
