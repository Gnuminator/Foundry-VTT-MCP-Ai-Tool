import { describe, expect, it } from 'vitest';

import {
  INITIAL_DELAY_MS,
  LoginRefusedError,
  MAX_DELAY_MS,
  classifyLoginError,
  loginErrorSummary,
  loginWithRetry,
  retryDelayMs,
  type LoginRetryOptions,
} from './login-retry.js';

/** What undici throws when DNS is not up yet: "fetch failed" with the system error as its cause. */
function dnsFailure(code = 'EAI_AGAIN'): Error {
  const cause = Object.assign(new Error(`getaddrinfo ${code} discord.com`), {
    code,
    syscall: 'getaddrinfo',
    hostname: 'discord.com',
  });
  return new TypeError('fetch failed', { cause });
}

function discordError(code: string, message: string): Error {
  return Object.assign(new Error(message), { code });
}

describe('classifyLoginError', () => {
  it('treats network errors as transient, whatever the code and wherever it sits', () => {
    for (const code of [
      'EAI_AGAIN',
      'ENOTFOUND',
      'ECONNRESET',
      'ETIMEDOUT',
      'ECONNREFUSED',
      'EHOSTUNREACH',
      'ENETUNREACH',
      'EAI_FAIL',
      'SOMETHING_NEW',
    ]) {
      expect(classifyLoginError(dnsFailure(code))).toBe('transient');
      expect(classifyLoginError(Object.assign(new Error('x'), { code }))).toBe('transient');
    }
  });

  it('treats an error it knows nothing about as transient (a wrong guess must not end the retries)', () => {
    expect(classifyLoginError(new Error('Something odd happened'))).toBe('transient');
    expect(classifyLoginError('a string')).toBe('transient');
    expect(classifyLoginError(undefined)).toBe('transient');
    expect(classifyLoginError(new Error('Internal Server Error'))).toBe('transient');
  });

  it('treats an invalid token and bad intents as permanent', () => {
    expect(classifyLoginError(discordError('TokenInvalid', 'An invalid token was provided.'))).toBe(
      'permanent'
    );
    expect(classifyLoginError(discordError('TokenMissing', 'Request to use token'))).toBe(
      'permanent'
    );
    expect(classifyLoginError(discordError('DisallowedIntents', 'Privileged intent'))).toBe(
      'permanent'
    );
    expect(classifyLoginError(discordError('InvalidIntents', 'Invalid intent'))).toBe('permanent');
  });

  it('knows the gateway closes that @discordjs/ws reports without a code', () => {
    expect(classifyLoginError(new Error('Authentication failed'))).toBe('permanent');
    expect(classifyLoginError(new Error('Used disallowed intents'))).toBe('permanent');
    expect(classifyLoginError(new Error('Used invalid intents'))).toBe('permanent');
  });

  it('finds a permanent code in the cause chain', () => {
    const wrapped = new Error('login failed', {
      cause: discordError('TokenInvalid', 'An invalid token was provided.'),
    });
    expect(classifyLoginError(wrapped)).toBe('permanent');
  });
});

describe('loginErrorSummary', () => {
  it('names the code and the reason in one line, not "fetch failed"', () => {
    // the message already holds the code, so it is not said twice
    expect(loginErrorSummary(dnsFailure())).toBe('getaddrinfo EAI_AGAIN discord.com');
    // a code the message lacks goes in front
    expect(loginErrorSummary(discordError('TokenInvalid', 'An invalid token was provided.'))).toBe(
      'TokenInvalid: An invalid token was provided.'
    );
  });
  it('keeps a plain message, and cuts a long or multi-line one', () => {
    expect(loginErrorSummary(new Error('boom'))).toBe('boom');
    const long = loginErrorSummary(new Error(`a\n${'b'.repeat(500)}`));
    expect(long).not.toContain('\n');
    expect(long.length).toBeLessThanOrEqual(200);
    expect(loginErrorSummary(undefined)).toContain('unexpected error');
  });
});

describe('retryDelayMs', () => {
  it('grows from 5 s and stops at 60 s', () => {
    expect([1, 2, 3, 4, 5, 6, 50].map(retryDelayMs)).toEqual([
      5_000, 10_000, 20_000, 40_000, 60_000, 60_000, 60_000,
    ]);
    expect(retryDelayMs(1)).toBe(INITIAL_DELAY_MS);
    expect(retryDelayMs(99)).toBe(MAX_DELAY_MS);
  });
});

describe('loginWithRetry', () => {
  interface Harness {
    lines: string[];
    waits: number[];
    failures: Array<[string, string]>;
    base: Pick<LoginRetryOptions, 'log' | 'sleep' | 'onFailure'>;
  }
  function harness(): Harness {
    const lines: string[] = [];
    const waits: number[] = [];
    const failures: Array<[string, string]> = [];
    return {
      lines,
      waits,
      failures,
      base: {
        log: l => lines.push(l),
        sleep: (ms): Promise<void> => {
          waits.push(ms);
          return Promise.resolve();
        },
        onFailure: (summary, kind) => failures.push([summary, kind]),
      },
    };
  }

  it('logs in at once with no wait when the first attempt works', async () => {
    const h = harness();
    await loginWithRetry({ ...h.base, attempt: () => Promise.resolve() });
    expect(h.lines).toEqual([]);
    expect(h.waits).toEqual([]);
  });

  it('retries a DNS failure at boot with a growing wait, one log line each, then logs in', async () => {
    const h = harness();
    const seen: number[] = [];
    await loginWithRetry({
      ...h.base,
      attempt: n => {
        seen.push(n);
        return n < 4 ? Promise.reject(dnsFailure()) : Promise.resolve();
      },
    });
    expect(seen).toEqual([1, 2, 3, 4]);
    expect(h.waits).toEqual([5_000, 10_000, 20_000]);
    expect(h.lines).toEqual([
      'Discord login failed (attempt 1: getaddrinfo EAI_AGAIN discord.com). Trying again in 5 s.',
      'Discord login failed (attempt 2: getaddrinfo EAI_AGAIN discord.com). Trying again in 10 s.',
      'Discord login failed (attempt 3: getaddrinfo EAI_AGAIN discord.com). Trying again in 20 s.',
    ]);
    expect(h.failures).toHaveLength(3);
    expect(h.failures[0]).toEqual(['getaddrinfo EAI_AGAIN discord.com', 'transient']);
  });

  it('keeps going on a transient error, at 60 s from the fifth wait on', async () => {
    const h = harness();
    await loginWithRetry({
      ...h.base,
      attempt: n => (n < 12 ? Promise.reject(dnsFailure('ETIMEDOUT')) : Promise.resolve()),
    });
    expect(h.waits).toEqual([
      5_000, 10_000, 20_000, 40_000, 60_000, 60_000, 60_000, 60_000, 60_000, 60_000, 60_000,
    ]);
  });

  it('does not loop on a permanent error: one attempt, no wait, a clear error', async () => {
    const h = harness();
    let attempts = 0;
    const result = loginWithRetry({
      ...h.base,
      attempt: () => {
        attempts++;
        return Promise.reject(discordError('TokenInvalid', 'An invalid token was provided.'));
      },
    });
    await expect(result).rejects.toBeInstanceOf(LoginRefusedError);
    await expect(result).rejects.toThrow(
      /Discord refused the login \(.*invalid token.*\)\. Not retrying/
    );
    expect(attempts).toBe(1);
    expect(h.waits).toEqual([]);
    expect(h.lines).toEqual([]);
    expect(h.failures).toEqual([['TokenInvalid: An invalid token was provided.', 'permanent']]);
  });

  it('stops at a permanent error that follows transient ones', async () => {
    const h = harness();
    const result = loginWithRetry({
      ...h.base,
      attempt: n => Promise.reject(n < 3 ? dnsFailure() : new Error('Used disallowed intents')),
    });
    await expect(result).rejects.toBeInstanceOf(LoginRefusedError);
    expect(h.waits).toEqual([5_000, 10_000]);
  });
});
