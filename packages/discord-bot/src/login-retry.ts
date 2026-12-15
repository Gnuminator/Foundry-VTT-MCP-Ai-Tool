/**
 * The bot's login at startup (incident 2026-12-15): the Pi rebooted, the bot container started before DNS
 * worked, `client.login()` rejected with `getaddrinfo EAI_AGAIN discord.com` and the bot never logged in
 * again, while the status server kept the process (and the container health check) alive for three days.
 *
 * A login that fails is one of two kinds:
 *
 * - permanent: Discord answered and refused (invalid token, missing or disallowed intents). Trying again
 *   with the same settings can never work, so `loginWithRetry` throws `LoginRefusedError` at once and the
 *   process exits non-zero (the restart policy and the watchers see it).
 * - transient: everything else (no DNS, connection reset, timeout, Discord 5xx, rate limit). Retried for
 *   ever with a growing wait, one log line per attempt.
 *
 * The split lists the permanent errors and treats every other error as transient. The cost of a wrong
 * guess is not symmetric: a transient error mistaken for permanent is this incident again (a new
 * network error code nobody listed ends the retries), while a permanent error mistaken for transient only
 * retries every minute with a log line, `loggedIn: false` on the status endpoint and the not-ready exit
 * in ready-watchdog.ts as the way out.
 */

import { describeError } from './log.js';

export const INITIAL_DELAY_MS = 5_000;
export const MAX_DELAY_MS = 60_000;

/** discord.js error codes (DiscordjsErrorCodes) for a login Discord will never accept. */
const PERMANENT_CODES: ReadonlySet<string> = new Set([
  'TokenInvalid',
  'TokenMissing',
  'InvalidIntents',
  'DisallowedIntents',
]);

/**
 * The gateway closes the connection with a code and @discordjs/ws throws a plain Error with these words
 * (no `code`): 4004 authentication failed, 4013 invalid intents, 4014 disallowed intents.
 */
const PERMANENT_MESSAGE = /^(authentication failed|used (invalid|disallowed) intents)$/i;

export type LoginFailureKind = 'permanent' | 'transient';

/** The error and its `cause` chain, outermost first (undici wraps the DNS error in "fetch failed"). */
function chain(err: unknown): unknown[] {
  const out: unknown[] = [];
  let cur: unknown = err;
  while (cur !== undefined && cur !== null && out.length < 5) {
    out.push(cur);
    cur = typeof cur === 'object' ? (cur as { cause?: unknown }).cause : undefined;
  }
  return out;
}

function codeOf(e: unknown): string | undefined {
  const code = typeof e === 'object' && e !== null ? (e as { code?: unknown }).code : undefined;
  return typeof code === 'string' ? code : undefined;
}

export function classifyLoginError(err: unknown): LoginFailureKind {
  for (const e of chain(err)) {
    const code = codeOf(e);
    if (code && PERMANENT_CODES.has(code)) return 'permanent';
    if (e instanceof Error && PERMANENT_MESSAGE.test(e.message.trim())) return 'permanent';
  }
  return 'transient';
}

/** One short line for the log and the status endpoint: "EAI_AGAIN: getaddrinfo EAI_AGAIN discord.com". */
export function loginErrorSummary(err: unknown): string {
  const parts = chain(err);
  const code = parts.map(codeOf).find((c): c is string => c !== undefined);
  // "fetch failed" says nothing; the cause has the reason.
  const message = parts
    .map(describeError)
    .find(m => m !== 'fetch failed' && !m.startsWith('unexpected error'));
  const text = (message ?? describeError(err)).replace(/\s+/g, ' ').trim().slice(0, 200);
  return code && !text.includes(code) ? `${code}: ${text}` : text;
}

/** The wait before attempt `attempt + 1`: 5 s, 10 s, 20 s, 40 s, then 60 s for ever. */
export function retryDelayMs(attempt: number): number {
  return Math.min(MAX_DELAY_MS, INITIAL_DELAY_MS * 2 ** Math.max(0, attempt - 1));
}

/** Discord refused the login for good; retrying cannot help. */
export class LoginRefusedError extends Error {
  constructor(readonly reason: string) {
    super(
      `Discord refused the login (${reason}). Not retrying: fix the bot token or the intents in the Discord developer portal, then restart the bot.`
    );
    this.name = 'LoginRefusedError';
  }
}

export interface LoginRetryOptions {
  /** One login attempt (1-based); it resolves once logged in. */
  attempt: (n: number) => Promise<void>;
  log: (line: string) => void;
  /** Called with every failure (for the status endpoint). */
  onFailure?: (summary: string, kind: LoginFailureKind) => void;
  sleep?: (ms: number) => Promise<void>;
}

const realSleep = (ms: number): Promise<void> =>
  new Promise(resolve => {
    setTimeout(resolve, ms);
  });

/** Retry a transient login failure for ever; throw `LoginRefusedError` on a permanent one. */
export async function loginWithRetry(opts: LoginRetryOptions): Promise<void> {
  const sleep = opts.sleep ?? realSleep;
  for (let n = 1; ; n++) {
    try {
      await opts.attempt(n);
      return;
    } catch (err) {
      const summary = loginErrorSummary(err);
      const kind = classifyLoginError(err);
      opts.onFailure?.(summary, kind);
      if (kind === 'permanent') throw new LoginRefusedError(summary);
      const wait = retryDelayMs(n);
      opts.log(
        `Discord login failed (attempt ${n}: ${summary}). Trying again in ${wait / 1000} s.`
      );
      await sleep(wait);
    }
  }
}
