import { MODULE_ID } from './constants.js';
import {
  HealthWindow,
  SAMPLE_MS,
  SUMMARY_MS,
  SummaryCollector,
  noteText,
  readReport,
  type HealthReport,
  type HealthSample,
  type HealthStatus,
  type HealthSummary,
  OK_STATUS,
} from './player-health-model.js';
import { playRecorder } from './play-recorder.js';

/**
 * "Is it me or the server" (I-208), the wiring: each browser samples Foundry's own fps and delay
 * every few seconds (two property reads, no canvas work), tells the chosen user and the GMs over
 * the module socket, the GM's play recorder saves one row a minute, and the chosen user alone sees
 * an amber note beside a slow player's name. Nobody gets a message. Rules: `player-health-model.ts`.
 */

export const PLAYER_HEALTH_SETTING = 'playerHealthViewer';
const CHANNEL = `module.${MODULE_ID}`;
const NOTE_CLASS = 'mcp-health-note';
/** A tick this late means the machine slept: the old numbers and ages no longer count. */
const SLEPT_MS = 30_000;

export function registerPlayerHealthSettings(): void {
  game.settings.register(MODULE_ID, PLAYER_HEALTH_SETTING, {
    name: 'AI Tool: Who sees slow browsers',
    hint: "This one user sees a small note beside a player's name in the Players list when that player's map has been slow for a minute, or their connection for a few minutes. Nobody else sees anything.",
    scope: 'world',
    config: true,
    type: String,
    choices: { '': 'Nobody' },
    default: '',
    onChange: () => {
      if (!isViewer()) board.clear();
      paint();
    },
  });
}

const board = new Map<string, { receivedAt: number; report: HealthReport }>();
const sampleWindow = new HealthWindow();
let collector = new SummaryCollector(Date.now());
let sent: HealthStatus = OK_STATUS;
let lastSummaryAt = 0;
let lastTickAt = 0;
let lastFrameAt: number | null = null;
let justShown = false;

function viewerId(): string {
  const id: unknown = game.settings.get(MODULE_ID, PLAYER_HEALTH_SETTING);
  return typeof id === 'string' ? id : '';
}

function isViewer(): boolean {
  return !!game.user?.id && viewerId() === game.user.id;
}

/**
 * The assistant GM on the Pi is a browser with no map that stays logged in all day; saving its
 * own minutes would fill the night's file with rows nobody sat at.
 */
function isHeadlessGm(): boolean {
  return !!game.user?.isGM && game.settings.get('core', 'noCanvas') === true;
}

/** Foundry's own numbers. A map that is not drawing (no canvas) has no fps. */
export function readSample(now: number): HealthSample {
  let fps: number | null = null;
  let cap = 60;
  if (typeof canvas !== 'undefined' && canvas?.ready) {
    const values = (canvas as unknown as { fps?: { values?: number[] } }).fps?.values ?? [];
    const pixi = canvas as unknown as {
      app?: { ticker?: { maxFPS?: number; lastTime?: number } };
    };
    const ticker = pixi.app?.ticker;
    cap = ticker?.maxFPS || 60;
    // Unmoved since the last sample: these are old frames, not a new measurement.
    const frameAt = ticker?.lastTime ?? null;
    if (values.length && frameAt !== lastFrameAt) {
      fps = values.reduce((a, b) => a + b, 0) / values.length;
    }
    lastFrameAt = frameAt;
  }
  const delay: unknown = (game.time as unknown as { averageLatency?: unknown }).averageLatency;
  return { t: now, fps, delayMs: typeof delay === 'number' ? delay : null, cap };
}

/** The chosen user and the GMs (who save the numbers), without this browser. */
function recipients(): string[] {
  const ids = new Set<string>();
  const viewer = viewerId();
  if (viewer && game.users.get(viewer)?.active) ids.add(viewer);
  for (const user of game.users) if (user.isGM && user.active && user.id) ids.add(user.id);
  ids.delete(game.user?.id ?? '');
  return [...ids];
}

function send(now: number, hidden: boolean, status: HealthStatus, summary?: HealthSummary): void {
  const report: HealthReport = { type: 'playerHealth', t: now, hidden, status };
  if (summary && !isHeadlessGm()) report.summary = summary;
  sent = status;
  const own = game.user?.id;
  if (!own) return;
  take(own, report);
  const to = recipients();
  // Foundry's server relays a module message to the named users only.
  if (to.length) {
    (
      game.socket as unknown as {
        emit(event: string, data: unknown, options: { recipients: string[] }): void;
      }
    ).emit(CHANNEL, report, { recipients: to });
  }
}

/** One report, from this browser or another: show it (the chosen user) and save it (a GM). */
function take(userId: string, report: HealthReport): void {
  if (isViewer()) {
    board.set(userId, { receivedAt: Date.now(), report });
    paint();
  }
  if (report.summary && game.user?.isGM) {
    playRecorder.recordClientHealth(userId, report.summary);
  }
}

export function receivePlayerHealth(data: unknown, senderId: unknown): void {
  const report = readReport(data);
  if (!report || typeof senderId !== 'string' || !game.users.get(senderId)) return;
  take(senderId, report);
}

export function tick(now = Date.now()): void {
  if (lastTickAt && now - lastTickAt > SLEPT_MS && !document.hidden) {
    sampleWindow.clear();
    for (const entry of board.values()) entry.receivedAt = now;
  }
  lastTickAt = now;
  const hidden = document.hidden;
  if (!hidden) {
    if (justShown) justShown = false;
    else {
      const sample = readSample(now);
      sampleWindow.add(sample);
      collector.add(sample);
    }
  }
  const status = hidden ? OK_STATUS : sampleWindow.status();
  const changed =
    (status.slowMapFps === null) !== (sent.slowMapFps === null) ||
    (status.slowDelayMs === null) !== (sent.slowDelayMs === null);
  if (now - lastSummaryAt >= SUMMARY_MS) {
    lastSummaryAt = now;
    send(now, hidden, status, collector.drain(now));
  } else if (changed) {
    send(now, hidden, status);
  }
  paint();
}

export function onVisibility(): void {
  const now = Date.now();
  const hidden = document.hidden;
  // A hidden tab's timers are throttled; its late first tick must not read as a sleeping machine.
  lastTickAt = now;
  sampleWindow.clear();
  collector.setHidden(hidden, now);
  justShown = !hidden;
  // Say so at once, so the chosen user never reads a hidden tab as a slow or silent one.
  send(now, hidden, OK_STATUS);
}

/** Put the notes beside the names in Foundry's Players list (only for the chosen user). */
export function paint(): void {
  try {
    const element = (ui as unknown as { players?: { element?: HTMLElement } }).players?.element;
    if (!element) return;
    const show = isViewer();
    const now = Date.now();
    for (const row of element.querySelectorAll<HTMLElement>('#players-active li.player')) {
      const id = row.dataset.userId ?? '';
      const text = show && game.users.get(id)?.active ? noteText(board.get(id), now) : null;
      let note = row.querySelector<HTMLElement>(`.${NOTE_CLASS}`);
      if (text === null) {
        note?.remove();
        continue;
      }
      if (!note) {
        note = document.createElement('span');
        note.className = NOTE_CLASS;
        row.append(note);
      }
      if (note.textContent !== text) note.textContent = text;
    }
  } catch (error) {
    console.warn(`[${MODULE_ID}] Could not mark the Players list:`, error);
  }
}

/** Offer every user of the world in the setting's list. */
function fillViewerChoices(): void {
  const entry = (
    game.settings as unknown as { settings: Map<string, { choices?: unknown }> }
  ).settings.get(`${MODULE_ID}.${PLAYER_HEALTH_SETTING}`);
  if (!entry) return;
  const choices: Record<string, string> = { '': 'Nobody' };
  for (const user of game.users) if (user.id) choices[user.id] = user.name ?? user.id;
  entry.choices = choices;
}

/** Call once from the module `ready` hook, on every client. */
export function startPlayerHealth(): void {
  const now = Date.now();
  collector = new SummaryCollector(now, document.hidden);
  lastSummaryAt = now;
  fillViewerChoices();
  Hooks.on('renderSettingsConfig', () => fillViewerChoices());
  Hooks.on('renderPlayers', () => paint());
  Hooks.on('userConnected', (user: { id?: string }, connected: boolean) => {
    if (!connected && user?.id) board.delete(user.id);
  });
  game.socket?.on(CHANNEL, (data: unknown, senderId?: unknown) =>
    receivePlayerHealth(data, senderId)
  );
  document.addEventListener('visibilitychange', onVisibility);
  // The first report tells the chosen user this browser reports at all ("no answer" needs that).
  send(now, document.hidden, OK_STATUS);
  setInterval(() => {
    try {
      tick();
    } catch (error) {
      console.warn(`[${MODULE_ID}] Player health sample failed:`, error);
    }
  }, SAMPLE_MS);
}
