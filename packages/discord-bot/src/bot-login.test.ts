/**
 * The bot's startup login against a stubbed discord.js Client (incident 2026-12-15): a failed login
 * is retried on a fresh client, a refused one rejects, and a bot that stays not ready asks to exit.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { Client } from 'discord.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RecorderBot } from './bot.js';
import type { BotConfig } from './config.js';
import { LoginRefusedError } from './login-retry.js';
import { NOT_READY_EXIT_MS } from './ready-watchdog.js';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'bot-login-'));
  vi.useFakeTimers();
  vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

function bot(): RecorderBot {
  const config: BotConfig = {
    token: 'test-token',
    guildId: undefined,
    sessionsDir: dir,
    envFile: '',
  };
  return new RecorderBot(config);
}

function dnsFailure(): Error {
  return new TypeError('fetch failed', {
    cause: Object.assign(new Error('getaddrinfo EAI_AGAIN discord.com'), { code: 'EAI_AGAIN' }),
  });
}

describe('RecorderBot.run login', () => {
  it('retries a DNS failure on a fresh client and resolves once logged in', async () => {
    const login = vi
      .spyOn(Client.prototype, 'login')
      .mockRejectedValueOnce(dnsFailure())
      .mockRejectedValueOnce(dnsFailure())
      .mockResolvedValue('test-token');
    const b = bot();
    const first = b.client;
    let done = false;
    const running = b.run().then(() => (done = true));

    await vi.advanceTimersByTimeAsync(0);
    expect(login).toHaveBeenCalledTimes(1);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(login).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(login).toHaveBeenCalledTimes(3);
    await running;
    expect(done).toBe(true);
    // a client whose login failed is destroyed by discord.js: every retry got a new one
    expect(b.client).not.toBe(first);
    const logins = login.mock.contexts as Client[];
    expect(new Set(logins).size).toBe(3);
  });

  it('rejects at once with LoginRefusedError when Discord refuses the token', async () => {
    const login = vi
      .spyOn(Client.prototype, 'login')
      .mockRejectedValue(
        Object.assign(new Error('An invalid token was provided.'), { code: 'TokenInvalid' })
      );
    await expect(bot().run()).rejects.toBeInstanceOf(LoginRefusedError);
    expect(login).toHaveBeenCalledTimes(1);
  });

  it('counts a gateway that gave up after login as not logged in (isReady stays true in discord.js)', async () => {
    vi.spyOn(Client.prototype, 'login').mockResolvedValue('test-token');
    vi.spyOn(Client.prototype, 'isReady').mockReturnValue(true);
    const onStuck = vi.fn();
    const b = bot();
    await b.run({ onStuck });
    await vi.advanceTimersByTimeAsync(NOT_READY_EXIT_MS + 60_000);
    expect(onStuck).not.toHaveBeenCalled(); // ready and connected: fine for ever

    // a brief drop that resumes does not add up
    b.client.emit('shardDisconnect', { code: 1006 } as never, 0);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    b.client.emit('shardResume', 0, 1 as never);
    await vi.advanceTimersByTimeAsync(NOT_READY_EXIT_MS);
    expect(onStuck).not.toHaveBeenCalled();

    // a drop that never comes back (a reset token: close code 4004) ends in an exit
    b.client.emit('shardDisconnect', { code: 4004 } as never, 0);
    await vi.advanceTimersByTimeAsync(NOT_READY_EXIT_MS + 60_000);
    expect(onStuck).toHaveBeenCalledTimes(1);
    expect(onStuck.mock.calls[0]?.[0]).toMatch(/close code 4004/);
  });

  it('asks to exit when the client has not been ready for 10 minutes, with the last login error', async () => {
    vi.spyOn(Client.prototype, 'login').mockRejectedValue(dnsFailure());
    const onStuck = vi.fn();
    void bot().run({ onStuck });
    await vi.advanceTimersByTimeAsync(NOT_READY_EXIT_MS - 60_000);
    expect(onStuck).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2 * 60_000);
    expect(onStuck).toHaveBeenCalledTimes(1);
    expect(onStuck.mock.calls[0]?.[0]).toMatch(/not been ready for 10 minutes.*EAI_AGAIN/);
  });
});
