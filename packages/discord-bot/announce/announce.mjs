/**
 * Posts to the read-only channels on the game server: #changelog (one card per release, read by
 * the players), #dashboard-changelog (the GM-only card about the
 * dashboard) and #pr-log (one line per PR merged to main; `pr-note` lines from the merge runner).
 *
 * Plain Node with no dependencies and no build step, so the merge gate, the release steps and the Pi
 * stage can all run it as `node packages/discord-bot/announce/announce.mjs <kind> ...`. #pr-log posts
 * are sent with SUPPRESS_NOTIFICATIONS (flag 4096), so nobody gets a push or a desktop alert;
 * #changelog posts are normal (rare, and the server's notification setting decides). No post mentions
 * anyone (allowed_mentions parse is empty), except a `dashboard` post or card, which may mention the GM
 * role and nothing else (allowed_mentions roles is that one id). A failure never throws to the caller: the CLI prints one warning line and exits 1,
 * and callers treat that as a warning only.
 *
 * Settings: DISCORD_TOKEN, DISCORD_CHANGELOG_CHANNEL_ID, DISCORD_PRLOG_CHANNEL_ID,
 * DISCORD_DASHBOARD_CHANGELOG_CHANNEL_ID, DISCORD_GM_ROLE_ID, DISCORD_GM_BOT_CHANNEL_ID (the `gm-bot` kind: a
 * normal, mention-free post for the session-notes run tells; GAMENIGHT_WATCH_CHANNEL_ID when unset), from the real
 * environment first, then from discord-bot.env (PC: %APPDATA%\foundry-ai-tool\discord-bot.env, Pi:
 * /etc/foundry-ai-tool/discord-bot.env, or the file ANNOUNCE_ENV_FILE names).
 */
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const API = 'https://discord.com/api/v10';
export const SUPPRESS_NOTIFICATIONS = 4096;
export const REPO_URL = 'https://github.com/Gnuminator/Foundry-VTT-MCP-Ai-Tool';
export const MAX_CONTENT = 2000;
export const COMPONENTS_V2 = 32768;
export const MAX_CARD_TEXT = 4000;
const TIMEOUT_MS = 8000;
const CARD_TIMEOUT_MS = 30000;

/** @param {string} text @returns {Record<string, string>} */
export function parseEnv(text) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf('=');
    if (i < 1) continue;
    let value = line.slice(i + 1).trim();
    if (/^(["']).*\1$/.test(value)) value = value.slice(1, -1);
    out[line.slice(0, i).trim()] = value;
  }
  return out;
}

/** @param {Record<string, string | undefined>} env */
export function defaultEnvFile(env = process.env) {
  if (env.ANNOUNCE_ENV_FILE) return env.ANNOUNCE_ENV_FILE;
  if (process.platform === 'win32') {
    return join(env.APPDATA ?? join(homedir(), '.config'), 'foundry-ai-tool', 'discord-bot.env');
  }
  return '/etc/foundry-ai-tool/discord-bot.env';
}

/**
 * @param {Record<string, string | undefined>} env
 * @param {string} [envFile]
 * @returns {{ token: string, changelogChannel: string, prLogChannel: string,
 *   dashboardChannel: string, gmRoleId: string, gmBotChannel: string }}
 */
export function loadSettings(env = process.env, envFile = defaultEnvFile(env)) {
  let fromFile = {};
  try {
    if (existsSync(envFile)) fromFile = parseEnv(readFileSync(envFile, 'utf8'));
  } catch {
    // An unreadable file is the same as no settings.
  }
  /** @param {string} key */
  const pick = key =>
    (env[key] || '').trim() || /** @type {Record<string, string>} */ (fromFile[key] || '').trim();
  return {
    token: pick('DISCORD_TOKEN'),
    changelogChannel: pick('DISCORD_CHANGELOG_CHANNEL_ID'),
    prLogChannel: pick('DISCORD_PRLOG_CHANNEL_ID'),
    dashboardChannel: pick('DISCORD_DASHBOARD_CHANGELOG_CHANNEL_ID'),
    gmRoleId: pick('DISCORD_GM_ROLE_ID'),
    // The GM bot channel (session-notes run tells); the game night watch channel when none is set.
    gmBotChannel: pick('DISCORD_GM_BOT_CHANNEL_ID') || pick('GAMENIGHT_WATCH_CHANNEL_ID'),
  };
}

/** One line for #pr-log: the PR number as a link, then the title. @param {number|string} n @param {string} title */
export function prLine(n, title) {
  const clean = String(title).replace(/\s+/g, ' ').trim().slice(0, 300);
  return `[#${n}](<${REPO_URL}/pull/${n}>) ${clean}`;
}

/**
 * A card is a Discord Components V2 message: one box with an accent colour and, in order, text,
 * dividing lines, pictures and link buttons. The file is JSON:
 * `{ "accent": "#c9a227", "blocks": [ {"text": "..."}, {"line": true},
 *   {"image": "strip.png", "alt": "..."}, {"button": {"label": "...", "url": "https://..."}} ] }`.
 * Picture paths are read relative to the file. `{gm}` in a text block stands for the GM role
 * mention. Buttons next to each other share one row. Throws with a plain reason when Discord would
 * refuse the card. Pictures are read by the caller (`files` are their names, in upload order).
 *
 * @param {any} card
 * @param {{ gm?: string }} [o] what `{gm}` becomes
 * @returns {{ components: any[], files: string[] }}
 */
export function buildCard(card, { gm = '' } = {}) {
  const blocks = card?.blocks;
  if (!Array.isArray(blocks) || blocks.length === 0) throw new Error('the card has no blocks');
  /** @type {any[]} */
  const parts = [];
  /** @type {string[]} */
  const files = [];
  let characters = 0;
  for (const b of blocks) {
    if (typeof b?.text === 'string') {
      const content = b.text.replace(/\{gm\}/g, gm).trim();
      if (!content) throw new Error('a text block is empty');
      characters += content.length;
      parts.push({ type: 10, content });
    } else if (b?.line) {
      parts.push({ type: 14, divider: true, spacing: 2 });
    } else if (typeof b?.image === 'string') {
      const name = basename(b.image);
      if (!/^[\w.-]+\.(png|jpe?g|webp|gif)$/i.test(name) || files.some(f => basename(f) === name)) {
        throw new Error(
          `picture "${name}" needs its own plain name ending in png, jpg, webp or gif`
        );
      }
      files.push(b.image);
      const media = { url: `attachment://${name}` };
      parts.push({ type: 12, items: [{ media, ...(b.alt ? { description: b.alt } : {}) }] });
    } else if (b?.button) {
      const { label, url } = b.button;
      if (!label || label.length > 80 || !/^https?:\/\/\S+$/.test(url ?? '')) {
        throw new Error('a button needs a label of up to 80 characters and an http(s) url');
      }
      const button = { type: 2, style: 5, label, url };
      const last = parts.at(-1);
      if (last?.type === 1 && last.components.length < 5) last.components.push(button);
      else parts.push({ type: 1, components: [button] });
    } else {
      throw new Error('a block is none of text, line, image or button');
    }
  }
  if (characters > MAX_CARD_TEXT) {
    throw new Error(`the card has ${characters} characters of text; the limit is ${MAX_CARD_TEXT}`);
  }
  const count = parts.reduce((n, p) => n + 1 + (p.type === 1 ? p.components.length : 0), 1);
  if (count > 40) throw new Error(`the card has ${count} components; the limit is 40`);
  const accent = /^#[0-9a-f]{6}$/i.test(card.accent ?? '')
    ? parseInt(card.accent.slice(1), 16)
    : null;
  return {
    components: [
      { type: 17, ...(accent === null ? {} : { accent_color: accent }), components: parts },
    ],
    files,
  };
}

/**
 * Send a card file to a channel. Mentions nobody, unless `mentionRoleId` is a role id: then `{gm}`
 * in the text pings that role. Never throws.
 * @param {{ token: string, channelId: string, file: string, mentionRoleId?: string, gmText?: string,
 *   fetchImpl?: typeof fetch, timeoutMs?: number }} o
 * @returns {Promise<{ ok: true, id: string } | { ok: false, reason: string }>}
 */
export async function postCard({
  token,
  channelId,
  file,
  mentionRoleId = '',
  gmText = '',
  fetchImpl = globalThis.fetch,
  timeoutMs = CARD_TIMEOUT_MS,
}) {
  if (!token || !channelId) return { ok: false, reason: 'not configured' };
  if (!/^[\w.-]+$/.test(token)) return { ok: false, reason: 'token has invalid characters' };
  try {
    const ping = /^\d+$/.test(mentionRoleId);
    const card = buildCard(JSON.parse(readFileSync(file, 'utf8')), {
      gm: ping ? `<@&${mentionRoleId}>` : gmText,
    });
    const form = new FormData();
    form.append(
      'payload_json',
      JSON.stringify({
        flags: COMPONENTS_V2,
        components: card.components,
        allowed_mentions: ping ? { parse: [], roles: [mentionRoleId] } : { parse: [] },
        ...(card.files.length
          ? { attachments: card.files.map((f, id) => ({ id, filename: basename(f) })) }
          : {}),
      })
    );
    card.files.forEach((f, i) => {
      const bytes = readFileSync(resolve(dirname(file), f));
      form.append(`files[${i}]`, new Blob([bytes]), basename(f));
    });
    const res = await fetchImpl(`${API}/channels/${channelId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bot ${token}` },
      body: form,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return { ok: false, reason: `Discord answered ${res.status}` };
    const body = /** @type {{ id?: string }} */ (await res.json().catch(() => ({})));
    return { ok: true, id: body.id ?? '' };
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    return { ok: false, reason: reason.split(token).join('[token]') };
  }
}

/**
 * The DM channel with the bot's owner (the team owner when a team owns it), for card previews.
 * @param {{ token: string, fetchImpl?: typeof fetch, timeoutMs?: number }} o
 * @returns {Promise<string>} the channel id, or '' when Discord does not give one
 */
export async function ownerDmChannel({
  token,
  fetchImpl = globalThis.fetch,
  timeoutMs = TIMEOUT_MS,
}) {
  if (!/^[\w.-]+$/.test(token)) return '';
  const headers = { Authorization: `Bot ${token}`, 'Content-Type': 'application/json' };
  try {
    const app = await fetchImpl(`${API}/oauth2/applications/@me`, {
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!app.ok) return '';
    const info = /** @type {any} */ (await app.json());
    const owner = info.team?.owner_user_id ?? info.owner?.id;
    if (!owner) return '';
    const dm = await fetchImpl(`${API}/users/@me/channels`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ recipient_id: owner }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!dm.ok) return '';
    return /** @type {{ id?: string }} */ (await dm.json()).id ?? '';
  } catch {
    return '';
  }
}

/**
 * Post one message; silent (no push or desktop alert) unless `silent` is false. Mentions nobody,
 * unless `mentionRoleId` (a numeric role id) is given: then only that role can be pinged. Never throws.
 * @param {{ token: string, channelId: string, content: string, silent?: boolean, mentionRoleId?: string,
 *   fetchImpl?: typeof fetch, timeoutMs?: number }} o
 * @returns {Promise<{ ok: true, id: string } | { ok: false, reason: string }>}
 */
export async function postMessage({
  token,
  channelId,
  content,
  silent = true,
  mentionRoleId = '',
  fetchImpl = globalThis.fetch,
  timeoutMs = TIMEOUT_MS,
}) {
  if (!token || !channelId) return { ok: false, reason: 'not configured' };
  // A token with a stray newline makes fetch quote it in its error; refuse before it gets that far.
  if (!/^[\w.-]+$/.test(token)) return { ok: false, reason: 'token has invalid characters' };
  const text = String(content).trim().slice(0, MAX_CONTENT);
  if (!text) return { ok: false, reason: 'empty message' };
  try {
    const res = await fetchImpl(`${API}/channels/${channelId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bot ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: text,
        ...(silent ? { flags: SUPPRESS_NOTIFICATIONS } : {}),
        allowed_mentions: /^\d+$/.test(mentionRoleId)
          ? { parse: [], roles: [mentionRoleId] }
          : { parse: [] },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return { ok: false, reason: `Discord answered ${res.status}` };
    const body = /** @type {{ id?: string }} */ (await res.json().catch(() => ({})));
    return { ok: true, id: body.id ?? '' };
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    return { ok: false, reason: reason.split(token).join('[token]') };
  }
}

const USAGE =
  'usage: announce.mjs card preview|changelog|dashboard <file.json> | pr <number> <title...> | pr-note <text...> | changelog <text...> | dashboard <text...> | gm-bot <text...> | deploy <version>';

/** `card <where> <file>`: preview goes to the bot owner's own DM and pings nobody. */
async function runCard([where, file], { env, envFile, fetchImpl, log, timeoutMs }) {
  const s = loadSettings(env, envFile);
  const net = { ...(fetchImpl ? { fetchImpl } : {}), ...(timeoutMs ? { timeoutMs } : {}) };
  let channelId = where === 'dashboard' ? s.dashboardChannel : s.changelogChannel;
  if (where === 'preview') channelId = await ownerDmChannel({ token: s.token, ...net });
  // Unlike a short line, a card is sent by hand for a reason: not sending it is a failure.
  const r = await postCard({
    token: s.token,
    channelId,
    file,
    ...(where === 'dashboard' ? { mentionRoleId: s.gmRoleId } : {}),
    ...(where === 'preview' ? { gmText: '@GM' } : {}),
    ...net,
  });
  if (r.ok) {
    log(`announce: posted card to ${where} (message ${r.id})`);
    return 0;
  }
  log(`announce: WARNING card not posted to ${where} (${r.reason})`);
  return 1;
}

/**
 * @param {string[]} argv
 * @param {{ env?: Record<string, string | undefined>, envFile?: string, fetchImpl?: typeof fetch,
 *   log?: (line: string) => void, timeoutMs?: number }} [o]
 * @returns {Promise<number>} the exit code: 0 posted or not configured, 1 failed, 2 usage
 */
export async function runCli(argv, o = {}) {
  const { env = process.env, fetchImpl, log = console.log, timeoutMs } = o;
  const [kind, ...rest] = argv;
  /** @type {'prLog' | 'changelog' | 'dashboard' | 'gmBot'} */
  let target = 'changelog';
  let content;
  if (kind === 'card' && rest.length === 2 && /^(preview|changelog|dashboard)$/.test(rest[0])) {
    return runCard(rest, { env, envFile: o.envFile, fetchImpl, log, timeoutMs });
  }
  if (kind === 'pr' && rest.length >= 2 && /^\d+$/.test(rest[0])) {
    target = 'prLog';
    content = prLine(rest[0], rest.slice(1).join(' '));
  } else if (kind === 'changelog' && rest.length >= 1) {
    content = rest.join(' ');
  } else if (kind === 'dashboard' && rest.length >= 1) {
    target = 'dashboard';
    // `{gm}` stands for the GM role mention; it is filled in below, once the settings are known.
    content = rest.join(' ');
  } else if (kind === 'pr-note' && rest.length >= 1) {
    // A plain line in #pr-log (the merge runner's refusals and stops), silent like `pr`.
    target = 'prLog';
    content = rest.join(' ');
  } else if (kind === 'gm-bot' && rest.length >= 1) {
    target = 'gmBot';
    content = rest.join(' ');
  } else if (kind === 'deploy' && rest.length === 1) {
    // Pi stage 5 still calls this. The release card says which version the server runs.
    log(`announce: no separate post for ${rest[0]}; the release card says it`);
    return 0;
  } else {
    log(`announce: ${USAGE}`);
    return 2;
  }
  const s = loadSettings(env, o.envFile);
  const channelId =
    target === 'prLog'
      ? s.prLogChannel
      : target === 'dashboard'
        ? s.dashboardChannel
        : target === 'gmBot'
          ? s.gmBotChannel
          : s.changelogChannel;
  if (!s.token || !channelId) {
    log(`announce: no Discord settings for ${kind}; nothing posted`);
    return 0;
  }
  if (target === 'dashboard') {
    // Without a numeric role id the placeholder is dropped, so the post stays a plain one.
    content = content
      .replace(/\{gm\}/g, /^\d+$/.test(s.gmRoleId) ? `<@&${s.gmRoleId}>` : '')
      .trim();
  }
  // #pr-log is chatty, so it is silent; #changelog is rare and follows the server's notification setting.
  const r = await postMessage({
    token: s.token,
    channelId,
    content,
    silent: target === 'prLog',
    // Only the GM post may ping, and only the GM role; without the id it is a plain post.
    ...(target === 'dashboard' ? { mentionRoleId: s.gmRoleId } : {}),
    ...(fetchImpl ? { fetchImpl } : {}),
    ...(timeoutMs ? { timeoutMs } : {}),
  });
  if (r.ok) {
    log(`announce: posted ${kind} (message ${r.id})`);
    return 0;
  }
  log(`announce: WARNING ${kind} not posted (${r.reason})`);
  return 1;
}

/** Same file? Real paths, lowercased on Windows, so a junction or a drive letter case is no silent exit 0. */
export function isEntry(argv1, self = fileURLToPath(import.meta.url)) {
  if (!argv1) return false;
  const norm = p => {
    let r;
    try {
      r = realpathSync(p);
    } catch {
      r = resolve(p);
    }
    return process.platform === 'win32' ? r.toLowerCase() : r;
  };
  return norm(argv1) === norm(self);
}

if (isEntry(process.argv[1])) {
  // exitCode, not process.exit: exiting with a socket still closing trips a libuv assertion on Windows.
  runCli(process.argv.slice(2)).then(
    code => {
      process.exitCode = code;
    },
    () => {
      process.exitCode = 1;
    }
  );
}
