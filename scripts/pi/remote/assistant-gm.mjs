// The Assistant GM: a headless Chromium logged into Foundry as a dedicated user, so the
// foundry-mcp-bridge module (which runs in a GM's browser) keeps its link to the bridge with no
// human GM online. Installed by stage 5 (scripts/pi/remote/5-tool.sh) and run by the
// foundry-ai-tool-gm-browser service as the foundry user.
//
//   node assistant-gm.mjs run        join and stay; exits on trouble so systemd restarts it
//   node assistant-gm.mjs provision  one time, in a fresh world: enable the module, create the
//                                    Assistant GM user and make it the bridge user
//   node assistant-gm.mjs script <file> [--dry-run] [--enable-module <id>]...
//                                    run one GM script (a local file) in the running world as the
//                                    Assistant GM; gm-script.sh is the way to call it on the Pi
//
// Environment: TOOL_APP (the built tool, for playwright-core), FOUNDRY_URL, CHROMIUM,
// GM_BROWSER_PROFILE, ASSISTANT_GM_USER, ASSISTANT_GM_PASSWORD; provision also reads
// PROVISION_GM_USER, PROVISION_GM_PASSWORD (empty for a fresh world's Gamemaster) and
// PROVISION_GM_NEW_PASSWORD (set on that user afterwards), and optionally PROVISION_EXTRA_GM_USER plus
// PROVISION_EXTRA_GM_PASSWORD (a second GM with its own password). Passwords are never printed.
//
// The next line tells the Pi stages what this driver can do (stage 11 checks it before it needs a feature).
// Add a word when a stage must tell a new driver from an old one; never remove one.
// assistant-gm features: extra-gm link-check page-ping page-armed-log

import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import net from 'node:net';
import {
  existsSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const env = (name, fallback) => {
  const value = process.env[name] ?? fallback;
  if (value === undefined) throw new Error(`${name} is not set`);
  return value;
};

// Loaded on first use, so the tests can import this file without the built tool.
let chromium;
function browserType() {
  if (!chromium)
    ({ chromium } = createRequire(join(env('TOOL_APP'), 'package.json'))('playwright-core'));
  return chromium;
}

const FOUNDRY_URL = env('FOUNDRY_URL', 'http://127.0.0.1:30000').replace(/\/$/, '');
const MODULE_ID = 'foundry-mcp-bridge';
const ASSISTANT_ROLE = 3; // CONST.USER_ROLES.ASSISTANT: a GM, but the human GM stays the primary GM
const CHECK_EVERY_MS = 60_000;
const WAIT_FOR_WORLD_MS = 30_000;

const LINK_POLL_MS = 15_000;
const LINK_GRACE_MS = 120_000;
// A link restart that does not bring the socket back (another GM is the bridge user, the module is broken) would
// repeat every few minutes all night. At most LINK_MAX_RESTARTS in LINK_WINDOW_MS; after that the watcher only logs.
const LINK_MAX_RESTARTS = 3;
const LINK_WINDOW_MS = 6 * 3_600_000;
// The page ping: a frozen page (renderer stuck, tab hung) keeps its module socket for a while and answers nothing, so the
// link check above never sees it. The driver asks the page for a trivial value every PAGE_POLL_MS; no answer within
// PAGE_PING_TIMEOUT_MS counts as silent, and PAGE_GRACE_MS of silence restarts the browser. GM_PAGE_WATCH=0 turns it off.
// The GM_PAGE_*_MS variables exist for the tests (a frozen-page run in seconds); a stage never sets them.
const envMs = (name, fallback) =>
  Number(process.env[name]) > 0 ? Number(process.env[name]) : fallback;
const PAGE_POLL_MS = envMs('GM_PAGE_POLL_MS', 15_000);
const PAGE_PING_TIMEOUT_MS = envMs('GM_PAGE_PING_TIMEOUT_MS', 10_000);
const PAGE_GRACE_MS = envMs('GM_PAGE_GRACE_MS', 120_000);
const PAGE_CLOSE_WAIT_MS = envMs('GM_PAGE_CLOSE_WAIT_MS', 5_000);

const log = msg => console.log(`[assistant-gm] ${msg}`);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Asks the bridge's control port whether the Foundry module's socket is connected (method link_status).
 * Resolves 'connected', 'disconnected' (the bridge answers, no module socket) or 'unreachable' (the bridge
 * does not answer: a browser restart cannot fix that, so it is never a reason to restart).
 */
export function probeLink(port, host = '127.0.0.1', timeoutMs = 5000) {
  return new Promise(resolve => {
    const socket = net.createConnection({ host, port });
    let buffer = '';
    const done = state => {
      socket.destroy();
      resolve(state);
    };
    socket.setTimeout(timeoutMs, () => done('unreachable'));
    socket.on('connect', () => socket.write('{"id":"link","method":"link_status"}\n'));
    socket.on('data', chunk => {
      buffer += chunk.toString('utf8');
      if (!buffer.includes('\n')) return;
      try {
        const reply = JSON.parse(buffer.split('\n')[0]);
        // Only an explicit answer counts: an older bridge or an error reply is "unreachable", never a reason to restart.
        const module = reply?.result?.module;
        done(module === 'connected' || module === 'disconnected' ? module : 'unreachable');
      } catch {
        done('unreachable');
      }
    });
    socket.on('error', () => done('unreachable'));
  });
}

/**
 * The link check's decision. `since` is when the module socket was first seen missing (null while it is
 * there or the bridge is down). Restart only when the bridge listens but has had no module socket for
 * graceMs, which covers a page reload or a short world restart.
 */
export function linkVerdict(state, since, now, graceMs = LINK_GRACE_MS) {
  if (state !== 'disconnected') return { restart: false, since: null };
  const first = since ?? now;
  return { restart: now - first >= graceMs, since: first };
}

/**
 * Whether another link restart is allowed. `history` is the times (ms) of earlier ones; returns the verdict and the
 * history to store (old entries dropped, `now` added when allowed).
 */
export function linkRestartBudget(
  history,
  now,
  max = LINK_MAX_RESTARTS,
  windowMs = LINK_WINDOW_MS
) {
  const recent = (Array.isArray(history) ? history : []).filter(
    t => Number.isFinite(t) && now - t < windowMs
  );
  if (recent.length >= max) return { allowed: false, history: recent };
  return { allowed: true, history: [...recent, now] };
}

// The restart times live in the browser profile (it survives a restart); a missing or broken file counts as empty.
function readRestartHistory(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return [];
  }
}

/**
 * The cap alert. The watcher runs in the gm-browser container and cannot post to Discord (the token lives on the host), so
 * when a cap stops the restarts it leaves a marker file in the browser profile, which the host's container guard
 * (32-crash-guard.sh) reads and turns into one line in #gm-bot. Written only when absent, so the line goes out once per
 * stretch of trouble; removed again when the thing it watches answers, which lets the guard say it is back and a later cap
 * alert once more.
 */
export function noteCapReached(markerFile, now = Date.now()) {
  if (existsSync(markerFile)) return false;
  try {
    writeFileSync(markerFile, JSON.stringify({ at: new Date(now).toISOString() }));
    return true;
  } catch {
    return false; // the profile is not writable: the log line still says it
  }
}

export function clearCapMarker(markerFile) {
  if (!existsSync(markerFile)) return;
  try {
    unlinkSync(markerFile);
  } catch {
    // a marker that stays only repeats nothing: the guard has posted already
  }
}

async function watchLink(port, context, historyFile) {
  const marker = join(dirname(historyFile), 'link-cap-alert.json');
  let since = null;
  for (;;) {
    await sleep(LINK_POLL_MS);
    const state = await probeLink(port);
    const verdict = linkVerdict(state, since, Date.now());
    since = verdict.since;
    // Only a live module socket clears it: a bridge that does not answer ('unreachable') says nothing about the link.
    if (state === 'connected') clearCapMarker(marker);
    if (verdict.restart) {
      const budget = linkRestartBudget(readRestartHistory(historyFile), Date.now());
      if (!budget.allowed) {
        log(
          `no module socket for ${LINK_GRACE_MS / 1000} s, but ${LINK_MAX_RESTARTS} link restarts happened in the last ${LINK_WINDOW_MS / 3_600_000} h: not restarting again (is this user the bridge user?)`
        );
        if (noteCapReached(marker)) log('cap alert marker written; the crash guard tells #gm-bot');
        since = Date.now(); // look again after another grace period
        continue;
      }
      try {
        writeFileSync(historyFile, JSON.stringify(budget.history));
      } catch {
        // the profile is not writable: restart anyway, the cap then cannot hold
      }
      log(
        `the bridge has had no module socket for ${LINK_GRACE_MS / 1000} s; restarting the browser`
      );
      await context.close().catch(() => {});
      process.exit(1);
    }
  }
}

/**
 * Asks the page for a trivial value. Resolves true when it answers within timeoutMs, false when it does not (a frozen page
 * never settles the evaluate, so the race is what ends the wait) or the call fails.
 */
export async function pingPage(page, timeoutMs = PAGE_PING_TIMEOUT_MS) {
  let timer;
  const silent = new Promise(resolve => {
    timer = setTimeout(() => resolve(false), timeoutMs);
  });
  try {
    return await Promise.race([
      page
        .evaluate(() => 1)
        .then(
          v => v === 1,
          () => false
        ),
      silent,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The page ping's decision. `since` is when the page was first seen silent (null while it answers). Restart once it has
 * been silent for graceMs.
 */
export function pageVerdict(answered, since, now, graceMs = PAGE_GRACE_MS) {
  if (answered) return { restart: false, since: null };
  const first = since ?? now;
  return { restart: now - first >= graceMs, since: first };
}

async function watchPage(page, context, historyFile) {
  const marker = join(dirname(historyFile), 'page-cap-alert.json');
  let since = null;
  for (;;) {
    await sleep(PAGE_POLL_MS);
    const verdict = pageVerdict(await pingPage(page), since, Date.now());
    since = verdict.since;
    if (since === null) clearCapMarker(marker);
    if (!verdict.restart) continue;
    const budget = linkRestartBudget(readRestartHistory(historyFile), Date.now());
    if (!budget.allowed) {
      log(
        `the page has not answered for ${PAGE_GRACE_MS / 1000} s, but ${LINK_MAX_RESTARTS} restarts happened in the last ${LINK_WINDOW_MS / 3_600_000} h: not restarting again`
      );
      if (noteCapReached(marker)) log('cap alert marker written; the crash guard tells #gm-bot');
      since = Date.now();
      continue;
    }
    try {
      writeFileSync(historyFile, JSON.stringify(budget.history));
    } catch {
      // the profile is not writable: restart anyway, the cap then cannot hold
    }
    log(`the page has not answered a ping for ${PAGE_GRACE_MS / 1000} s; restarting the browser`);
    // A frozen browser may not close: give it a moment, then exit anyway (the service manager restarts the driver).
    await Promise.race([context.close().catch(() => {}), sleep(PAGE_CLOSE_WAIT_MS)]);
    process.exit(1);
  }
}

/**
 * Whether the signed-in user is the module's bridge user, by the module's own rule (isBridgeUser in
 * packages/foundry-module/src/settings.ts): an empty setting ("Any GM", the default) or a non-string means every GM
 * connects, otherwise only the user it names.
 */
export function isBridgeUser(bridgeUserId, userId) {
  return typeof bridgeUserId !== 'string' || bridgeUserId === '' || bridgeUserId === userId;
}

const PROFILE_LOCKS = ['SingletonLock', 'SingletonCookie', 'SingletonSocket'];

/**
 * Chromium leaves SingletonLock, SingletonCookie and SingletonSocket (symbolic links tied to the host name and the process
 * id) in the profile; a container killed mid-run keeps them in the persistent profile, and a restarted container (new
 * host name, same fixed process ids under tini) can then refuse to start the browser. Only one browser ever uses the
 * profile, so removing them before the launch is safe. Returns the names it removed.
 */
export function clearProfileLocks(profile) {
  const removed = [];
  if (!profile) return removed;
  for (const name of PROFILE_LOCKS) {
    const file = join(profile, name);
    try {
      lstatSync(file);
    } catch {
      continue; // not there
    }
    try {
      rmSync(file, { force: true });
      removed.push(name);
    } catch {
      // not removable: the launch then fails and says so
    }
  }
  return removed;
}

async function launch(profile, extra = {}) {
  if (process.env.GM_CLEAR_PROFILE_LOCKS === '1') {
    const removed = clearProfileLocks(profile);
    if (removed.length) log(`removed the stale browser profile lock(s): ${removed.join(', ')}`);
  }
  const context = await browserType().launchPersistentContext(profile, {
    executablePath: env('CHROMIUM', '/usr/bin/chromium'),
    headless: true,
    args: ['--disable-gpu', '--disable-dev-shm-usage', '--mute-audio', '--no-first-run'],
    viewport: { width: 1280, height: 800 },
    ...extra,
  });
  // Even with no canvas, a paused world shows the "Game Paused" banner, whose CSS animation never
  // ends: the browser redraws it 60 times a second in software, which kept the gpu process busy
  // (measured on the PC: 15 % of a core down to 0.2 %; about 90 % on the Pi). Let every CSS
  // animation run once and stop (animationend still fires). An init script, so it also applies
  // after each reload and navigation; a constructable style sheet, so it needs no <head> yet.
  await context.addInitScript(() => {
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync('*, *::before, *::after { animation-iteration-count: 1 !important; }');
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    } catch {
      // an engine without adoptedStyleSheets: the CPU stays high, nothing breaks
    }
  });
  return context;
}

// True when a world is running; false while Foundry shows setup, has no active world or is down.
// /join answers 200 even with no world ("There is currently no active game session"), so the
// status is not enough: a running world's join page carries <template id="join-game">
// (Foundry draws the form from it in the browser); the error page does not.
async function worldIsActive(page) {
  try {
    const res = await page.goto(`${FOUNDRY_URL}/join`, { waitUntil: 'domcontentloaded' });
    if (!res?.ok()) return false;
    const path = new URL(page.url()).pathname;
    if (path.endsWith('/game')) return true;
    return path.endsWith('/join') && (await page.locator('template#join-game').count()) > 0;
  } catch {
    return false;
  }
}

// Foundry 14.368 types the user name into a text field; 14.369 picks it from a list (same as the kit's joinGame).
// Returns 'ok', or on 14.369 'online' (the option is disabled) or 'missing' without touching the form, so a caller can
// say why instead of waiting out a select timeout.
async function typeJoinUser(page, user) {
  const name = page.locator('#join-username');
  const state = await name.evaluate((el, u) => {
    if (el.tagName !== 'SELECT') return 'input';
    const option = Array.from(el.options).find(o => o.textContent.trim() === u);
    return !option ? 'missing' : option.disabled ? 'online' : 'select';
  }, user);
  if (state === 'select') {
    await name.selectOption({ label: user });
  } else if (state === 'input') {
    await name.fill(user);
    await page.keyboard.press('Escape'); // closes the name autocomplete
  } else {
    return state;
  }
  return 'ok';
}

async function joinWorld(page, user, password) {
  if (new URL(page.url()).pathname.endsWith('/game')) return;
  const typed = await typeJoinUser(page, user);
  if (typed !== 'ok') {
    throw new Error(
      `could not join as ${user}: that user is ${typed === 'online' ? 'already online' : 'not in the world'}`
    );
  }
  await page.locator('#join-password').fill(password);
  await page.locator('button[name="join"]').click();
  await page.waitForURL(/\/game$/, { timeout: 60_000 });
}

async function waitForGame(page) {
  await page.waitForFunction(() => globalThis.game?.ready === true, null, { timeout: 120_000 });
}

/**
 * Waits for the game to be ready, and joins again when the page lands on the join screen. A reload that
 * Foundry does by itself (enabling a module) can end a session, so the page comes back at /join and
 * game.ready never turns true there. rejoin() is called each time the page is seen at /join.
 */
export async function waitForGameOrJoin(
  page,
  rejoin,
  { timeoutMs = 120_000, pollMs = 1000, say = log } = {}
) {
  let deadline = Date.now() + timeoutMs;
  let rejoins = 0;
  let lastError = '';
  for (;;) {
    // Raced against the deadline, so a stuck renderer cannot hang the wait.
    const left = Math.max(0, deadline - Date.now());
    let guard;
    const ready = await Promise.race([
      page.evaluate(() => globalThis.game?.ready === true).catch(() => false),
      new Promise(resolve => (guard = setTimeout(resolve, left + pollMs, false))),
    ]);
    // A timer left running would hold the process for up to the whole timeout after the game is ready.
    clearTimeout(guard);
    if (ready) return;
    const path = new URL(page.url()).pathname;
    if (path.endsWith('/join') && rejoins < 3) {
      rejoins++;
      say(`the page came back at the join screen; joining again (${rejoins}/3)`);
      await page.waitForLoadState('domcontentloaded').catch(() => {});
      try {
        await rejoin();
        deadline = Date.now() + timeoutMs; // each join gets the full time for the game to start
      } catch (err) {
        lastError = String(err?.message ?? err);
        say(`joining again failed: ${lastError}`);
        await sleep(pollMs);
      }
    } else if (Date.now() >= deadline) {
      throw new Error(
        `the game was not ready after ${timeoutMs / 1000} s (page at ${path})${lastError ? `; last join error: ${lastError}` : ''}`
      );
    } else {
      await sleep(pollMs);
    }
  }
}

const RELOAD_ERROR = /execution context was destroyed|most likely because of a navigation/i;
const RELOAD_RETRIES = 3;

/**
 * page.evaluate for a function that is safe to run twice. Foundry reloads the page by itself in places
 * (a world migration after the first launch, a module or setting change that asks for a reload), and
 * an evaluate caught in it fails with "Execution context was destroyed". That one error, and only it,
 * waits for the new page to be ready and runs the function again, at most RELOAD_RETRIES times;
 * any other error, or the same reload error after the last retry, goes up unchanged.
 */
export async function evaluateAcrossReload(page, fn, arg, { ready = waitForGame, say = log } = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await page.evaluate(fn, arg);
    } catch (err) {
      if (attempt >= RELOAD_RETRIES || !RELOAD_ERROR.test(String(err?.message ?? err))) throw err;
      say(
        `the page reloaded during a step; waiting for it and running the step again (${attempt + 1}/${RELOAD_RETRIES})`
      );
      await page.waitForLoadState('domcontentloaded').catch(() => {});
      try {
        await ready(page);
      } catch (waitErr) {
        const where = new URL(page.url()).pathname;
        throw new Error(
          `after the page reloaded (${String(err?.message ?? err)}) the game was not ready, page at ${where}: ${String(waitErr?.message ?? waitErr)}`,
          { cause: waitErr }
        );
      }
    }
  }
}

// No map canvas in this browser: it saves the Pi's CPU, and the bridge reads documents, not the
// canvas (it falls back where it would pan or measure). A client setting, so only this browser.
async function noCanvas(page) {
  const changed = await page.evaluate(async () => {
    if (game.settings.get('core', 'noCanvas')) return false;
    await game.settings.set('core', 'noCanvas', true);
    return true;
  });
  if (changed) {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForGame(page);
  }
}

async function enter(page, user, password) {
  while (!(await worldIsActive(page))) {
    log(`no world is running at ${FOUNDRY_URL}; trying again in ${WAIT_FOR_WORLD_MS / 1000} s`);
    await sleep(WAIT_FOR_WORLD_MS);
  }
  await joinWorld(page, user, password);
  await waitForGame(page);
  await noCanvas(page);
}

async function run() {
  const user = env('ASSISTANT_GM_USER', 'Assistant GM');
  const context = await launch(env('GM_BROWSER_PROFILE'));
  const page = context.pages()[0] ?? (await context.newPage());
  page.on('crash', () => {
    log('the page crashed');
    process.exit(1);
  });
  await enter(page, user, env('ASSISTANT_GM_PASSWORD'));
  const info = await page.evaluate(
    id => ({
      world: game.world.id,
      user: game.user.name,
      isGM: game.user.isGM,
      module: game.modules.get(id)?.active ?? false,
      userId: game.user.id,
      // The module dials the bridge only from the browser of the user in its bridgeUserId setting (empty: any GM).
      bridgeUserSetting: game.modules.get(id)?.active
        ? game.settings.get(id, 'bridgeUserId')
        : undefined,
    }),
    MODULE_ID
  );
  info.bridgeUser = info.module && isBridgeUser(info.bridgeUserSetting, info.userId);
  log(
    `joined world ${info.world} as ${info.user} (GM: ${info.isGM}, module active: ${info.module}, bridge user: ${info.bridgeUser})`
  );
  if (!info.module) log(`the ${MODULE_ID} module is not active in this world; enable it as a GM`);
  // The link check runs only where GM_LINK_WATCH=1 (the compose service sets it; the systemd unit does not, it is
  // left as it was), only when the module is active in this world (a kit or trial world without it would loop) and
  // only as the module's bridge user (any other user cannot fix the socket by restarting). Restarts are capped
  // (linkRestartBudget): Docker's unless-stopped policy has no start limit either.
  const linkPort = Number(process.env.MCP_CONTROL_PORT);
  if (process.env.GM_LINK_WATCH === '1' && linkPort > 0 && info.module && info.bridgeUser) {
    watchLink(linkPort, context, join(env('GM_BROWSER_PROFILE'), 'link-restarts.json'));
  }
  if (process.env.GM_PAGE_WATCH !== '0') {
    // Stage 28 reads this line from the journal to prove the watchdog is armed, not only that the browser joined.
    log(
      `page watchdog armed (ping every ${PAGE_POLL_MS / 1000} s, restart after ${PAGE_GRACE_MS / 1000} s of silence)`
    );
    watchPage(page, context, join(env('GM_BROWSER_PROFILE'), 'page-restarts.json'));
  }
  // Stay. Foundry sends a client back to /join when the world stops or the user is kicked;
  // exit then and let systemd start a fresh browser.
  for (;;) {
    await sleep(CHECK_EVERY_MS);
    // A frozen page never settles this evaluate; the page ping (watchPage) restarts it, so a hang here is not an answer.
    const ok = await Promise.race([
      page
        .evaluate(() => globalThis.game?.ready === true && location.pathname.endsWith('/game'))
        .catch(() => false),
      sleep(PAGE_PING_TIMEOUT_MS).then(() => true),
    ]);
    if (!ok) {
      log('left the game (world stopped, kicked or the page broke); restarting');
      await context.close().catch(() => {});
      process.exit(1);
    }
  }
}

/**
 * The extra GM that provision creates (PROVISION_EXTRA_GM_USER and PROVISION_EXTRA_GM_PASSWORD, both or neither;
 * stage 11's EXTRA_GM_USER, D-118), or null. Never a GM without a password, never one of the other two users.
 */
export function extraGm(environment, taken) {
  const name = (environment.PROVISION_EXTRA_GM_USER ?? '').trim();
  const password = environment.PROVISION_EXTRA_GM_PASSWORD ?? '';
  if (!name && !password) return null;
  if (!name || !password) {
    throw new Error('PROVISION_EXTRA_GM_USER and PROVISION_EXTRA_GM_PASSWORD go together');
  }
  if (taken.includes(name)) throw new Error(`the extra GM must differ from ${taken.join(' and ')}`);
  return { name, password };
}

async function provision() {
  const gmUser = env('PROVISION_GM_USER', 'Gamemaster');
  const gmPassword = env('PROVISION_GM_PASSWORD', '');
  const gmNewPassword = env('PROVISION_GM_NEW_PASSWORD', '');
  const assistant = env('ASSISTANT_GM_USER', 'Assistant GM');
  const assistantPassword = env('ASSISTANT_GM_PASSWORD');
  const extra = extraGm(process.env, [gmUser, assistant]);
  // A throwaway profile, so the Gamemaster's session never lands in the Assistant GM's profile.
  const profile = mkdtempSync(join(tmpdir(), 'assistant-gm-provision-'));
  const context = await launch(profile);
  const page = context.pages()[0] ?? (await context.newPage());
  try {
    // A fresh world's Gamemaster has no password; after a first run it has the new one.
    if (!(await worldIsActive(page))) throw new Error(`no world is running at ${FOUNDRY_URL}`);
    try {
      await joinWorld(page, gmUser, gmNewPassword || gmPassword);
    } catch {
      await worldIsActive(page);
      await joinWorld(page, gmUser, gmPassword);
    }
    // Any reload below can end the session; the wait joins again when the page is back at /join.
    const joinAgain = async () => {
      try {
        await joinWorld(page, gmUser, gmNewPassword || gmPassword);
      } catch {
        await worldIsActive(page);
        await joinWorld(page, gmUser, gmPassword);
      }
    };
    const ready = p => waitForGameOrJoin(p, joinAgain);
    await waitForGame(page);

    const enabled = await evaluateAcrossReload(
      page,
      async id => {
        const config = game.settings.get('core', 'moduleConfiguration') ?? {};
        if (config[id]) return false;
        await game.settings.set('core', 'moduleConfiguration', { ...config, [id]: true });
        return true;
      },
      MODULE_ID,
      { ready }
    );
    if (enabled) {
      log(`enabled ${MODULE_ID}; reloading`);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await ready(page);
    }

    const result = await evaluateAcrossReload(
      page,
      async ({ id, name, password, role, gmPassword, extra }) => {
        if (!game.modules.get(id)?.active) throw new Error(`${id} is not active after enabling it`);
        let user = game.users.getName(name);
        if (user) await user.update({ role, password });
        else user = await User.implementation.create({ name, role, password });
        await game.settings.set(id, 'bridgeUserId', user.id);
        if (extra) {
          // A second full GM (D-118), with its own password: never one without a password.
          const gm = CONST.USER_ROLES.GAMEMASTER;
          const other = game.users.getName(extra.name);
          if (other) await other.update({ role: gm, password: extra.password });
          else
            await User.implementation.create({
              name: extra.name,
              role: gm,
              password: extra.password,
            });
        }
        if (gmPassword) await game.user.update({ password: gmPassword });
        return {
          bridgeUser: game.settings.get(id, 'bridgeUserId') === user.id,
          users: game.users.map(u => `${u.name} (role ${u.role})`),
        };
      },
      {
        id: MODULE_ID,
        name: assistant,
        password: assistantPassword,
        role: ASSISTANT_ROLE,
        gmPassword: gmNewPassword,
        extra,
      },
      { ready }
    );
    log(`module active; bridge user is ${assistant}: ${result.bridgeUser}`);
    log(`users: ${result.users.join(', ')}`);
    if (!result.bridgeUser) throw new Error('the bridge user setting did not stick');
  } finally {
    await context.close().catch(() => {});
    rmSync(profile, { recursive: true, force: true });
  }
}

// --- GM scripts --------------------------------------------------------------------------------
// One GM script per call, from a local file given on this machine's command line: there is no
// network endpoint, no listening port, and nothing the bridge or the dashboard can trigger. The
// file is the body of an async function that gets `args` ({ dryRun, log }) and returns something
// JSON can hold. Every run logs the file, its sha256, the mode and the result (gm-script.sh runs
// it as a systemd unit, so all of it lands in the journal). The script's browser never opens the
// bridge link (scriptNetwork), and a dry run lets only known reads through (isReadEvent).

const SCRIPT_MAX_BYTES = 1_000_000;
const RESULT_LOG_MAX = 4000;
const MODULE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** Parses `script <file> [--dry-run] [--enable-module <id>]...` (the words after `script`). */
export function parseScriptArgs(words) {
  const options = { file: null, dryRun: false, enableModules: [] };
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    if (word === '--dry-run') options.dryRun = true;
    else if (word === '--enable-module') {
      const id = words[++i];
      if (!id || !MODULE_ID_PATTERN.test(id)) throw new Error('--enable-module needs a module id');
      options.enableModules.push(id);
    } else if (word.startsWith('-')) throw new Error(`unknown option ${word}`);
    else if (options.file) throw new Error('give one script file');
    else options.file = word;
  }
  if (!options.file) throw new Error('give the script file');
  if (!isAbsolute(options.file))
    throw new Error(`the script file must be an absolute path: ${options.file}`);
  return options;
}

/** Reads the script: a regular file (not a link or folder) of at most SCRIPT_MAX_BYTES. */
export function readScript(file) {
  const stat = lstatSync(file);
  if (!stat.isFile()) throw new Error(`${file} is not a regular file`);
  if (stat.size > SCRIPT_MAX_BYTES)
    throw new Error(`${file} is larger than ${SCRIPT_MAX_BYTES} bytes`);
  const source = readFileSync(file, 'utf8');
  return { source, sha256: createHash('sha256').update(source).digest('hex') };
}

/**
 * The socket events a dry run lets through: known reads only (an allow list). Everything else is
 * held back and listed, also events this list does not know (a module's own channel, a
 * broadcast such as userActivity, anything a later Foundry adds). Checked against the client
 * code of Foundry 14.368. Used in the page by the dry-run guard (as source text) and in Node by
 * the socket filter, so both agree.
 */
export function isReadEvent(event, request) {
  switch (event) {
    // Foundry reads documents and compendium indexes over modifyDocument with action "get".
    case 'modifyDocument':
      return request?.action === 'get';
    case 'modifyDocumentBatch':
      return (
        Array.isArray(request) && request.length > 0 && request.every(r => r?.action === 'get')
      );
    // FilePicker.browse lists a folder; every other manageFiles action writes.
    case 'manageFiles':
      return request?.action === 'browseFiles';
    // getTemplate loads a Handlebars template the client has not cached yet.
    case 'template':
      return typeof request === 'string';
    // Plain questions to the server: its clock, the world data and status, who is active, the
    // world's size, an actor's wildcard token images.
    case 'time':
    case 'world':
    case 'getWorldStatus':
    case 'getUserActivity':
    case 'sizeInfo':
    case 'requestTokenImages':
      return true;
    default:
      return false;
  }
}

/** How a held-back socket event shows in the log. */
const socketLabel = (event, request) =>
  `socket ${event}${typeof request?.action === 'string' ? ` ${request.action}` : ''}`;

/**
 * Runs in the page before a dry run, with isReadEvent's source. Every write the page would send
 * is recorded in globalThis.__gmScriptBlocked and never reaches the server: document writes (the
 * database backend), every socket event isReadEvent does not allow (answered with an error, so
 * nothing waits forever) and every fetch that is not GET or HEAD (uploads). Reads still work, so a
 * script can report what it would change. The socket filter in Node (dryRunFrame) checks the same
 * list again on the wire, for whatever goes around this page-side layer.
 */
export function installDryRunGuard(isReadSource) {
  const isRead = new Function(`return (${isReadSource});`)();
  const blocked = [];
  globalThis.__gmScriptBlocked = blocked;
  const backend = CONFIG.DatabaseBackend;
  const describe = (action, documentClass, operation) => {
    const items = operation?.data ?? operation?.updates ?? operation?.ids ?? [];
    const parent = operation?.parentUuid ?? operation?.parent?.uuid;
    return `${action} ${documentClass?.documentName ?? 'document'} x${items.length}${parent ? ` in ${parent}` : ''}`;
  };
  backend._createDocuments = async (documentClass, operation) => {
    blocked.push(describe('create', documentClass, operation));
    return [];
  };
  backend._updateDocuments = async (documentClass, operation) => {
    blocked.push(describe('update', documentClass, operation));
    return [];
  };
  backend._deleteDocuments = async (documentClass, operation) => {
    blocked.push(describe('delete', documentClass, operation));
    return [];
  };
  backend.modifyDocumentBatch = async operations => {
    blocked.push(`batch of ${operations?.length ?? 0} operations`);
    return (operations ?? []).map(() => []);
  };
  const emit = game.socket.emit.bind(game.socket);
  game.socket.emit = (event, ...rest) => {
    if (isRead(event, rest[0])) return emit(event, ...rest);
    const action = typeof rest[0]?.action === 'string' ? ` ${rest[0].action}` : '';
    blocked.push(`socket ${event}${action}`);
    const ack = rest.findLast(arg => typeof arg === 'function');
    if (ack) ack({ error: 'dry run' });
    return game.socket;
  };
  const realFetch = globalThis.fetch.bind(globalThis);
  globalThis.fetch = (input, init = {}) => {
    const method = String(init.method ?? input?.method ?? 'GET').toUpperCase();
    if (method === 'GET' || method === 'HEAD') return realFetch(input, init);
    blocked.push(`${method} ${typeof input === 'string' ? input : (input?.url ?? input)}`);
    return Promise.resolve(
      new Response('{"status":"dry run"}', {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
  };
  return true;
}

// engine.io 4 packet types the page may send that carry no socket.io data: close, ping, pong,
// upgrade, noop (the "2probe" and "3probe" of an upgrade start with 2 and 3).
const ENGINE_CONTROL = new Set(['1', '2', '3', '5', '6']);

/**
 * One frame the page sends on Foundry's socket (socket.io 4 over engine.io 4), checked in Node
 * during a dry run, a second check behind the page's guard: engine.io's own packets, socket.io
 * connect and disconnect and acks (the page answering the server) pass, an event passes only when
 * isReadEvent allows it, and anything else is held back, binary frames and frames that do not
 * parse included. Returns { pass, label, reply }: reply is the ack frame to send the page for a
 * held-back event that waits for an answer, so the caller sees an error instead of hanging.
 */
export function dryRunFrame(frame) {
  if (typeof frame !== 'string' || frame === '')
    return { pass: false, label: 'socket binary frame', reply: null };
  if (ENGINE_CONTROL.has(frame[0])) return { pass: true, label: '', reply: null };
  if (frame[0] !== '4') return { pass: false, label: `socket frame type ${frame[0]}`, reply: null };
  const type = frame[1];
  if (type === '0' || type === '1' || type === '3') return { pass: true, label: '', reply: null };
  if (type !== '2')
    return { pass: false, label: `socket packet type ${type ?? 'none'}`, reply: null };
  let i = 2;
  let nsp = '';
  if (frame[i] === '/') {
    const comma = frame.indexOf(',', i);
    if (comma < 0) return { pass: false, label: 'socket frame that does not parse', reply: null };
    nsp = frame.slice(i, comma + 1);
    i = comma + 1;
  }
  const idStart = i;
  while (i < frame.length && frame[i] >= '0' && frame[i] <= '9') i++;
  const ackId = frame.slice(idStart, i);
  let data;
  try {
    data = JSON.parse(frame.slice(i));
  } catch {
    data = null;
  }
  if (!Array.isArray(data) || typeof data[0] !== 'string') {
    return { pass: false, label: 'socket frame that does not parse', reply: null };
  }
  const [event, request] = data;
  if (isReadEvent(event, request)) return { pass: true, label: '', reply: null };
  const reply = ackId ? `43${nsp}${ackId}${JSON.stringify([{ error: 'dry run' }])}` : null;
  return { pass: false, label: socketLabel(event, request), reply };
}

/**
 * Network rules for the script's browser, set before it opens Foundry. They guard against a
 * script's mistakes, not against a script that sets out to get around them: Playwright routes
 * WebSockets by replacing WebSocket inside the page (a Worker could still open a native one);
 * only the HTTP rule runs outside the page.
 * - every WebSocket that does not go to Foundry is closed at once: the bridge link (the
 *   foundry-mcp-bridge module dials it in the bridge user's browser) never opens in script mode,
 *   so no AI tool call runs in the script's browser while the script runs;
 * - in a dry run, once `armDryRun()` is called (after the join, before the script), Foundry's socket
 *   passes only what dryRunFrame allows, and every HTTP request that is not GET or HEAD gets a
 *   stand-in answer (fetch, XMLHttpRequest, forms and beacons alike). A real run leaves Foundry's
 *   socket alone.
 * Returns { held, refusedLinks, armDryRun }: `held` lists what the network held back.
 */
export async function scriptNetwork(context, { dryRun }) {
  const foundryHost = new URL(FOUNDRY_URL).host;
  const held = [];
  const net = { held, refusedLinks: 0, armDryRun: null };
  let armed = false;
  await context.routeWebSocket(
    url => dryRun || url.host !== foundryHost,
    ws => {
      if (new URL(ws.url()).host !== foundryHost) {
        if (net.refusedLinks++ === 0)
          log(
            `script mode: closed the link to ${ws.url()} (no bridge link while a GM script runs)`
          );
        ws.close({ code: 1008, reason: 'GM script mode: no bridge link' });
        return;
      }
      const server = ws.connectToServer();
      ws.onMessage(message => {
        if (!armed) return server.send(message);
        const verdict = dryRunFrame(typeof message === 'string' ? message : null);
        if (verdict.pass) return server.send(message);
        held.push(verdict.label);
        if (verdict.reply) ws.send(verdict.reply);
      });
    }
  );
  net.armDryRun = async () => {
    armed = true;
    await context.route('**/*', route => {
      const request = route.request();
      const method = request.method();
      if (method === 'GET' || method === 'HEAD') return route.fallback();
      held.push(`${method} ${request.url()}`);
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: '{"status":"dry run"}',
      });
    });
  };
  return net;
}

/** Runs in the page: the script source as the body of an async function with `args`. */
export async function runScriptSource({ source, dryRun }) {
  const lines = [];
  const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
  const body = new AsyncFunction('args', source);
  const value = await body({ dryRun, log: msg => lines.push(String(msg)) });
  return {
    value: value === undefined ? null : JSON.parse(JSON.stringify(value)),
    lines,
    blocked: globalThis.__gmScriptBlocked ?? [],
  };
}

/** A held-back list for the log: the same entry once, with a count ("socket userActivity (12 times)"). */
export function summarize(entries) {
  const counts = new Map();
  for (const entry of entries) counts.set(entry, (counts.get(entry) ?? 0) + 1);
  return [...counts].map(([entry, n]) => (n > 1 ? `${entry} (${n} times)` : entry)).join('; ');
}

const clip = text =>
  text.length > RESULT_LOG_MAX
    ? `${text.slice(0, RESULT_LOG_MAX)} ... (${text.length} characters)`
    : text;

async function script(words) {
  const options = parseScriptArgs(words);
  const { source, sha256 } = readScript(options.file);
  const mode = options.dryRun ? 'dry run' : 'for real';
  log(`script ${options.file} sha256 ${sha256} (${mode})`);
  const user = env('ASSISTANT_GM_USER', 'Assistant GM');
  // A throwaway profile: the service's profile stays as it is (and keeps its no-canvas setting).
  const profile = mkdtempSync(join(tmpdir(), 'assistant-gm-script-'));
  // No service workers: Playwright's routes do not see their requests.
  const context = await launch(profile, { serviceWorkers: 'block' });
  try {
    const net = await scriptNetwork(context, { dryRun: options.dryRun });
    const page = context.pages()[0] ?? (await context.newPage());
    if (!(await worldIsActive(page))) throw new Error(`no world is running at ${FOUNDRY_URL}`);
    await joinWorld(page, user, env('ASSISTANT_GM_PASSWORD'));
    await waitForGame(page);
    const info = await page.evaluate(() => ({
      world: game.world.id,
      user: game.user.name,
      isGM: game.user.isGM,
    }));
    log(`joined world ${info.world} as ${info.user} (GM: ${info.isGM})`);
    if (!info.isGM) throw new Error(`${info.user} is not a GM in ${info.world}`);

    const toEnable = await page.evaluate(
      ids => ids.filter(id => !game.settings.get('core', 'moduleConfiguration')?.[id]),
      options.enableModules
    );
    const missing = await page.evaluate(ids => ids.filter(id => !game.modules.has(id)), toEnable);
    if (missing.length) throw new Error(`not installed on this server: ${missing.join(', ')}`);
    if (toEnable.length && options.dryRun)
      log(`dry run: would enable ${toEnable.join(', ')} (the script runs without them)`);
    else if (toEnable.length) {
      await evaluateAcrossReload(
        page,
        async ids => {
          const config = game.settings.get('core', 'moduleConfiguration') ?? {};
          await game.settings.set('core', 'moduleConfiguration', {
            ...config,
            ...Object.fromEntries(ids.map(id => [id, true])),
          });
        },
        toEnable
      );
      log(`enabled ${toEnable.join(', ')}; reloading`);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitForGame(page);
    }

    if (options.dryRun) {
      await net.armDryRun();
      await page.evaluate(installDryRunGuard, isReadEvent.toString());
    }
    const result = await page.evaluate(runScriptSource, { source, dryRun: options.dryRun });
    for (const line of result.lines) log(`script: ${line}`);
    if (options.dryRun) {
      log(
        `dry run: ${result.blocked.length} writes held back${result.blocked.length ? `: ${summarize(result.blocked)}` : ''}`
      );
      // Only what went around the page's guard reaches the network rules.
      if (net.held.length)
        log(`dry run: ${net.held.length} more held back on the network: ${summarize(net.held)}`);
    }
    if (net.refusedLinks) log(`script mode: closed ${net.refusedLinks} bridge link attempts`);
    log(`result ok sha256 ${sha256}: ${clip(JSON.stringify(result.value))}`);
  } catch (err) {
    log(`result error sha256 ${sha256}: ${err?.message ?? err}`);
    throw err;
  } finally {
    await context.close().catch(() => {});
    rmSync(profile, { recursive: true, force: true });
  }
}

const MODES = { run, provision, script };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const main = MODES[process.argv[2]];
  if (!main) {
    console.error(
      'usage: node assistant-gm.mjs run|provision|script <file> [--dry-run] [--enable-module <id>]'
    );
    process.exit(2);
  }
  main(process.argv.slice(3)).catch(err => {
    log(`error: ${err?.message ?? err}`);
    process.exit(1);
  });
}
