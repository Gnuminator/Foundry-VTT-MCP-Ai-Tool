import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  DEFAULT_STATUS_HOST,
  loadConfig,
  loadRehearsalConfig,
  parseEnv,
  parseStatusPort,
} from './config.js';

const KEYS = [
  'DISCORD_TOKEN',
  'DISCORD_GUILD_ID',
  'DISCORD_OWNER_ID',
  'DISCORD_GM_BOT_CHANNEL_ID',
  'GAMENIGHT_WATCH_CHANNEL_ID',
  'DISCORD_OMENS',
  'DISCORD_MEMO_USER_IDS',
  'FOUNDRY_AI_BOT_STATUS_PORT',
  'FVTT_SESSIONS_DIR',
  'FVTT_DATA_DIR',
  'REHEARSAL_TOKEN_1',
  'REHEARSAL_CHANNEL_ID',
];
const saved: Record<string, string | undefined> = {};
const dirs: string[] = [];

function envFile(text: string): string {
  const d = mkdtempSync(join(tmpdir(), 'discord-config-'));
  dirs.push(d);
  const f = join(d, 'discord-bot.env');
  writeFileSync(f, text);
  return f;
}

beforeEach(() => {
  for (const k of KEYS) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
});
afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('parseEnv', () => {
  it('skips comments and blanks, strips matching quotes', () => {
    expect(parseEnv('# c\n\nA=1\r\nB="two words"\nC=\'x\'\nnoequals\n=bad\nD = spaced ')).toEqual({
      A: '1',
      B: 'two words',
      C: 'x',
      D: 'spaced',
    });
  });
});

describe('parseStatusPort', () => {
  it('accepts 1 to 65535 and nothing else', () => {
    expect(parseStatusPort('3101')).toBe(3101);
    expect(parseStatusPort('65535')).toBe(65535);
    for (const bad of [undefined, '', '0', '65536', '-1', '3.5', 'abc']) {
      expect(parseStatusPort(bad)).toBeUndefined();
    }
  });
});

describe('loadConfig', () => {
  it('refuses to run without a token, naming the file', () => {
    const file = envFile('DISCORD_GUILD_ID=1\n');
    expect(() => loadConfig(file)).toThrow(/DISCORD_TOKEN is not set/);
    expect(() => loadConfig(file)).toThrow(file);
  });

  it('allows a missing token when the caller does not need one', () => {
    expect(loadConfig(envFile(''), false).token).toBe('');
  });

  it('takes the guild id as written and leaves it unset when missing', () => {
    expect(loadConfig(envFile('DISCORD_TOKEN=t\nDISCORD_GUILD_ID=12345\n')).guildId).toBe('12345');
    expect(loadConfig(envFile('DISCORD_TOKEN=t\n')).guildId).toBeUndefined();
  });

  it('turns a bad status port into "off" and keeps the raw text for the warning', () => {
    const c = loadConfig(envFile('DISCORD_TOKEN=t\nFOUNDRY_AI_BOT_STATUS_PORT=99999\n'));
    expect(c.statusPort).toBeUndefined();
    expect(c.statusPortRaw).toBe('99999');
    expect(DEFAULT_STATUS_HOST).toBe('127.0.0.1');
  });

  it('has safe defaults: omens off, no memo senders, no alert channel', () => {
    const c = loadConfig(envFile('DISCORD_TOKEN=t\n'));
    expect(c.omensOn).toBe(false);
    expect(c.memoUserIds).toEqual([]);
    expect(c.gmBotChannelId).toBeUndefined();
    expect(c.sessionsDir).toBeTruthy();
  });

  it('reads switches, lists and the alert channel fallback', () => {
    const c = loadConfig(
      envFile(
        'DISCORD_TOKEN=t\nDISCORD_OMENS=ON\nDISCORD_MEMO_USER_IDS= 1, 2 ,,3\nGAMENIGHT_WATCH_CHANNEL_ID=77\n'
      )
    );
    expect(c.omensOn).toBe(true);
    expect(c.memoUserIds).toEqual(['1', '2', '3']);
    expect(c.gmBotChannelId).toBe('77');
    const own = loadConfig(
      envFile('DISCORD_TOKEN=t\nDISCORD_GM_BOT_CHANNEL_ID=5\nGAMENIGHT_WATCH_CHANNEL_ID=77\n')
    );
    expect(own.gmBotChannelId).toBe('5');
  });

  it('lets a real environment variable win, but not an empty one', () => {
    const file = envFile('DISCORD_TOKEN=fromfile\nDISCORD_GUILD_ID=file\n');
    process.env['DISCORD_TOKEN'] = 'fromenv';
    process.env['DISCORD_GUILD_ID'] = '';
    const c = loadConfig(file);
    expect(c.token).toBe('fromenv');
    expect(c.guildId).toBe('file');
  });

  it('puts recordings where FVTT_SESSIONS_DIR says', () => {
    const c = loadConfig(envFile('DISCORD_TOKEN=t\nFVTT_SESSIONS_DIR=D:/rec\n'));
    expect(c.sessionsDir).toBe('D:/rec');
  });
});

describe('loadRehearsalConfig', () => {
  it('needs a speaker token and a channel', () => {
    expect(() => loadRehearsalConfig(envFile('REHEARSAL_TOKEN_1=a\n'))).toThrow(
      /REHEARSAL_CHANNEL_ID/
    );
    const c = loadRehearsalConfig(envFile('REHEARSAL_TOKEN_1=a\nREHEARSAL_CHANNEL_ID=9\n'));
    expect(c.speakerTokens).toEqual(['a']);
    expect(c.channelId).toBe('9');
  });
});
