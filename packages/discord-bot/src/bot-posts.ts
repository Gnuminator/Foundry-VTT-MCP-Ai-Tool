/**
 * The two timed posts the bot makes besides recording: the "session is over" link post and the
 * omens as private messages. Moved out of bot.ts unchanged; each returns its timer (or undefined
 * when the feature is off) so `RecorderBot.shutdown` can stop it.
 */

import type { Client } from 'discord.js';

import type { BotConfig } from './config.js';
import * as log from './log.js';
import { OMENS_POST_INTERVAL_MS, createOmensPoster } from './omens-post.js';
import type { RecordNudge } from './rec/record-nudge.js';
import { LogThrottle } from './space-notify.js';
import {
  SESSION_POST_INTERVAL_MS,
  SessionPostNotifier,
  createSessionFlagReader,
} from './session-post.js';

/**
 * I-111: when a play session ends, post a link to the player page in the configured channel
 * (session-post.ts). Off unless DISCORD_SESSION_POST_CHANNEL_ID is set.
 */
export function startSessionPost(
  c: Client<true>,
  config: BotConfig,
  dashboardUrl: string
): NodeJS.Timeout | undefined {
  const channelId = config.sessionPostChannelId;
  if (!channelId) return undefined;
  const pageUrl = config.playerPageUrl;
  if (!pageUrl) {
    log.info(
      'Session post: off, because FOUNDRY_AI_PLAYER_PAGE_URL is not set (the link players can open).'
    );
    return undefined;
  }
  const read = createSessionFlagReader({
    dashboardUrl,
    token: config.playerToken,
    log: log.info,
  });
  const failureLog = new LogThrottle();
  const notifier = new SessionPostNotifier({
    pageUrl,
    send: async (text): Promise<boolean> => {
      try {
        const channel = await c.channels.fetch(channelId);
        if (!channel?.isSendable()) throw new Error('not a channel the bot can post in');
        await channel.send(text);
        failureLog.reset();
        return true;
      } catch (err) {
        if (failureLog.shouldLog()) {
          log.error(
            'Session post: could not post in the channel (will retry; logged at most once per 24 hours)',
            err
          );
        }
        return false;
      }
    },
  });
  const tick = (): void => {
    void read()
      .then(flag => notifier.check(flag))
      .catch((err: unknown) => log.error('Session post check failed', err));
  };
  tick();
  const timer = setInterval(tick, SESSION_POST_INTERVAL_MS);
  timer.unref();
  log.info(
    `Session post: on, checking ${dashboardUrl} every ${SESSION_POST_INTERVAL_MS / 60000} minutes.`
  );
  return timer;
}

/**
 * Record-start nudge (rec/record-nudge.ts): a play session open for 5 minutes with no
 * recording, or a recording still running 30 minutes after the session ended, gives one line
 * in #gm-bot and a dot on the health line. Independent of the session post channel.
 */
export function startRecordNudge(o: {
  dashboardUrl: string;
  playerToken: string | undefined;
  nudge: RecordNudge;
  isRecording(): boolean;
  alert(line: string): void;
}): NodeJS.Timeout {
  const read = createSessionFlagReader({
    dashboardUrl: o.dashboardUrl,
    token: o.playerToken,
    log: log.info,
  });
  const tick = (): void => {
    void read()
      .then(flag => {
        for (const line of o.nudge.check(flag, o.isRecording(), Date.now())) o.alert(line);
      })
      .catch((err: unknown) => log.error('Record nudge check failed', err));
  };
  tick();
  const timer = setInterval(tick, SESSION_POST_INTERVAL_MS);
  timer.unref();
  return timer;
}

/**
 * I-181: send the omens the GM approved in the dashboard, each as a private message to its
 * player (omens-post.ts). Off unless DISCORD_OMENS=1.
 */
export function startOmens(
  c: Client<true>,
  config: BotConfig,
  dashboardUrl: string
): NodeJS.Timeout | undefined {
  if (!config.omensOn) return undefined;
  const check = createOmensPoster({
    dashboardUrl,
    gmToken: config.gmToken ?? '',
    log: log.info,
    send: async (discordId, text): Promise<boolean> => {
      const user = await c.users.fetch(discordId);
      await user.send(text);
      return true;
    },
  });
  const tick = (): void => {
    void check().then(sent => {
      if (sent > 0) log.info(`Omens: sent ${sent} private message${sent === 1 ? '' : 's'}.`);
    });
  };
  tick();
  const timer = setInterval(tick, OMENS_POST_INTERVAL_MS);
  timer.unref();
  log.info(`Omens: on, checking ${dashboardUrl} every ${OMENS_POST_INTERVAL_MS / 60000} minutes.`);
  return timer;
}
