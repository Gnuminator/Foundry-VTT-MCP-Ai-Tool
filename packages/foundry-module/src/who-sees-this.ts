/**
 * "Who sees this" (I-194): the GM right-clicks a creature and sees one face per player, saying
 * whether that player's own browser shows it now, showed it earlier, or never did.
 *
 * No sight is calculated here. The GM's client asks each player's client (`user.query`), and each
 * answers with what it drew for its own player. A client that cannot answer honestly (tab in the
 * background, another scene, offline, no reply in time) counts as "No answer", never as a guess.
 */
import { escapeHtml } from './ai-changes-model.js';
import { MODULE_ID } from './constants.js';
import { coreSupportsQuerySender } from './systems/core.js';
import { isTablePlayer } from './table-viewer-user.js';
import { trackUsage } from './usage-recorder.js';

/** Query name, registered in `gm-helper-queries.ts` next to the other helpers. */
export const WHO_SEES_QUERY = `${MODULE_ID}.gm.whoSees`;

type SightAnswer = 'now' | 'earlier' | 'never' | 'unknown';

const SIGHT_TEXT: Record<SightAnswer, string> = {
  now: 'Sees it now',
  earlier: 'Saw it earlier',
  never: 'Has not seen it',
  unknown: 'No answer',
};

/** How long the GM waits for one player's browser. */
const ANSWER_TIMEOUT_MS = 2000;

/** How long a player's browser waits for its own draw loop, under the GM's 2 seconds. */
const DRAW_LIMIT_MS = 1500;

const ID_PATTERN = /^[A-Za-z0-9]{16}$/;

/* The narrow parts of the canvas, token and user this file reads. */
interface SightToken {
  id?: string | null;
  visible?: boolean;
  isPreview?: boolean;
  document?: { id?: string | null; hidden?: boolean; parent?: { id?: string | null } | null };
  actor?: { type?: string; img?: string | null } | null;
}
interface SightTicker {
  addOnce(fn: () => void, context: undefined, priority: number): unknown;
}
interface SightCanvas {
  ready?: boolean;
  app?: { ticker?: SightTicker };
  scene?: { id?: string | null } | null;
  tokens?: { get(id: string): SightToken | undefined; placeables?: SightToken[] };
}
interface SightUser {
  id: string;
  name: string;
  isGM: boolean;
  active: boolean;
  avatar?: string | null;
  character?: { name?: string; img?: string | null } | null;
  query(name: string, data: unknown, options: { timeout: number }): Promise<unknown>;
}
interface SightActor {
  type?: string;
  name?: string;
  img?: string | null;
  testUserPermission?(user: SightUser, permission: string): boolean;
}
interface SightGlobals {
  canvas?: SightCanvas;
  game?: {
    user?: { id?: string; isGM?: boolean };
    world?: { id?: string };
    users?: { filter(test: (u: SightUser) => boolean): SightUser[] };
    actors?: { filter(test: (a: SightActor) => boolean): SightActor[] };
  };
}

const g = (): SightGlobals => globalThis as unknown as SightGlobals;

/* ------------------------------------------------------------------------- */
/*  On the player's client: what this browser has shown                      */
/* ------------------------------------------------------------------------- */

const seenKey = (): string =>
  `${MODULE_ID}.seenTokens.${g().game?.world?.id ?? ''}.${g().game?.user?.id ?? ''}`;

/** Read from `sessionStorage`, so a page reload keeps what was seen and closing the tab does not. */
let seen: { key: string; ids: Set<string> } | null = null;

function seenIds(): Set<string> {
  const key = seenKey();
  if (seen?.key === key) return seen.ids;
  let stored: unknown = null;
  try {
    stored = JSON.parse(sessionStorage.getItem(key) ?? '[]');
  } catch {
    // A broken or unavailable store: start empty.
  }
  seen = { key, ids: new Set(Array.isArray(stored) ? (stored as string[]) : []) };
  return seen.ids;
}

/** Note that this browser has shown the token. */
function rememberSeen(sceneId: string, tokenId: string): void {
  const ids = seenIds();
  const entry = `${sceneId}.${tokenId}`;
  if (ids.has(entry)) return;
  ids.add(entry);
  try {
    sessionStorage.setItem(seenKey(), JSON.stringify([...ids]));
  } catch {
    // Kept in memory for this page only.
  }
}

/** `refreshToken` on a player's client: remember every token that is drawn visible. */
export function noteVisibleToken(token: unknown): void {
  const t = token as SightToken | null;
  if (g().game?.user?.isGM !== false || !t?.visible || t.isPreview) return;
  const sceneId = t.document?.parent?.id;
  const tokenId = t.document?.id ?? t.id;
  if (sceneId && tokenId) rememberSeen(sceneId, tokenId);
}

/** Forget what was seen (tests). */
export function resetWhoSeesForTests(): void {
  seen = null;
}

/**
 * Wait for two ticks of Foundry's own draw loop, so the changes that arrived before the question
 * are on screen (a change to vision or light takes two). Browser frames are not enough: Foundry
 * caps its ticks (`maxFPS`), so it skips frames on a fast screen. False when it stopped drawing.
 */
async function drawn(ticker: SightTicker | undefined): Promise<boolean> {
  if (!ticker) return false;
  // Below every priority Foundry uses, so this runs after the tick has drawn. The second one is
  // added after an `await`: added from inside the callback, PIXI would run it in the same tick.
  const tick = (): Promise<void> =>
    new Promise(resolve => void ticker.addOnce(() => resolve(), undefined, -100));
  const twice = async (): Promise<boolean> => {
    await tick();
    await tick();
    return true;
  };
  let late: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<boolean>(resolve => {
    late = setTimeout(() => resolve(false), DRAW_LIMIT_MS);
  });
  const result = await Promise.race([twice(), limit]);
  clearTimeout(late);
  return result;
}

/**
 * This client's answer to "do you see this token?". Reads `token.visible`, the state last drawn,
 * not the `isVisible` getter, which clears the token's detection filter.
 */
export async function answerWhoSees(data: unknown): Promise<SightAnswer> {
  const { sceneId, tokenId } = (data ?? {}) as { sceneId?: unknown; tokenId?: unknown };
  if (
    typeof sceneId !== 'string' ||
    typeof tokenId !== 'string' ||
    !ID_PATTERN.test(sceneId) ||
    !ID_PATTERN.test(tokenId)
  ) {
    throw new Error('Invalid payload: expected {sceneId, tokenId}');
  }
  // A tab in the background stops drawing, so what it last drew may be old.
  const hiddenTab = (): boolean =>
    (globalThis as { document?: { hidden?: boolean } }).document?.hidden === true;
  if (hiddenTab()) return 'unknown';
  if (!(await drawn(g().canvas?.app?.ticker))) return 'unknown';
  if (hiddenTab()) return 'unknown';
  const canvas = g().canvas;
  if (!canvas?.ready || canvas.scene?.id !== sceneId) return 'unknown';
  const token = canvas.tokens?.get(tokenId);
  if (!token) return 'unknown';
  if (token.visible) {
    rememberSeen(sceneId, tokenId);
    return 'now';
  }
  return seenIds().has(`${sceneId}.${tokenId}`) ? 'earlier' : 'never';
}

/* ------------------------------------------------------------------------- */
/*  On the GM's client: the faces under the token menu                       */
/* ------------------------------------------------------------------------- */

interface Face {
  userId: string;
  name: string;
  img: string;
  answer: SightAnswer | 'asking';
}

/** The character a player plays: the assigned one, else one they own. */
function characterOf(user: SightUser): SightActor | null {
  if (user.character) return user.character;
  const owned = g().game?.actors?.filter(
    a => a.type === 'character' && a.testUserPermission?.(user, 'OWNER') === true
  );
  return owned?.[0] ?? null;
}

/**
 * The people at the table with a character (not the TV's user); everyone else when none has one.
 * One face each, asked or not.
 */
export function tablePlayers(): { user: SightUser; img: string; name: string }[] {
  const players = g().game?.users?.filter(u => isTablePlayer(u)) ?? [];
  const withCharacter = players.filter(u => characterOf(u) !== null);
  return (withCharacter.length ? withCharacter : players).map(user => {
    const character = characterOf(user);
    return {
      user,
      img: character?.img || user.avatar || 'icons/svg/mystery-man.svg',
      name: character?.name ? `${character.name} (${user.name})` : user.name,
    };
  });
}

/** Ask one player's browser. Offline, late or odd answers are "No answer". */
export async function askPlayer(
  user: SightUser,
  payload: { sceneId: string; tokenId: string }
): Promise<SightAnswer> {
  if (!user.active) return 'unknown';
  try {
    const answer = await user.query(WHO_SEES_QUERY, payload, { timeout: ANSWER_TIMEOUT_MS });
    return answer === 'now' || answer === 'earlier' || answer === 'never' ? answer : 'unknown';
  } catch {
    return 'unknown';
  }
}

const MARKS: Record<Face['answer'], string> = {
  now: 'now',
  earlier: 'earlier',
  never: 'never',
  unknown: 'unknown',
  asking: 'asking',
};

/** The strip under the token menu. Pure. */
export function renderFaces(faces: Face[], hidden: boolean): string {
  const items = faces
    .map(face => {
      const text = face.answer === 'asking' ? 'Asking' : SIGHT_TEXT[face.answer];
      const mark =
        face.answer === 'unknown'
          ? '<span class="fmb-who-question" aria-hidden="true">?</span>'
          : '';
      return (
        `<li class="fmb-who-face fmb-who-${MARKS[face.answer]}" data-user-id="${escapeHtml(face.userId)}"` +
        ` title="${escapeHtml(face.name)}: ${text}" aria-label="${escapeHtml(face.name)}: ${text}">` +
        `<span class="fmb-who-ring"><img src="${escapeHtml(face.img)}" alt="">${mark}</span>` +
        `<span class="fmb-who-label">${text}</span></li>`
      );
    })
    .join('');
  const tag = hidden ? '<span class="fmb-who-hidden">Hidden</span>' : '';
  return `${tag}<ul class="fmb-who-list">${items}</ul>`;
}

let lastCounted = { tokenId: '', at: 0 };

/** Count one look per creature, not every redraw of the same menu. */
function countLook(tokenId: string): void {
  const now = Date.now();
  if (lastCounted.tokenId === tokenId && now - lastCounted.at < 30_000) return;
  lastCounted = { tokenId, at: now };
  trackUsage('view', 'module.who-sees-this');
}

/**
 * The button columns reach below the menu's own box, so the strip goes under the lowest thing in
 * the menu, not under the box. Done after the next frame, when the menu is laid out; until then the
 * stylesheet puts it under the box.
 */
function placeBelow(menu: HTMLElement, strip: HTMLElement): void {
  globalThis.requestAnimationFrame?.(() => {
    if (!strip.isConnected) return;
    const box = menu.getBoundingClientRect();
    const scale = box.width / menu.offsetWidth;
    if (!scale) return;
    let bottom = box.bottom;
    for (const part of Array.from(menu.querySelectorAll('*'))) {
      // Closed palettes (status effects) are laid out but not shown.
      const shown =
        part.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) ?? true;
      if (shown && !strip.contains(part)) {
        bottom = Math.max(bottom, part.getBoundingClientRect().bottom);
      }
    }
    strip.style.top = `${(bottom - box.top) / scale + 8}px`;
  });
}

/** Draw the faces on the token menu (`renderTokenHUD`) and fill them as the answers come in. */
async function showWhoSees(hud: unknown, element: HTMLElement): Promise<void> {
  if (g().game?.user?.isGM !== true || !coreSupportsQuerySender()) return;
  const app = hud as { object?: SightToken; document?: SightToken['document'] } | null;
  const doc = app?.object?.document ?? app?.document;
  const actorType = app?.object?.actor?.type;
  const sceneId = doc?.parent?.id;
  const tokenId = doc?.id;
  if (!sceneId || !tokenId || (actorType !== 'npc' && actorType !== 'character')) return;
  const players = tablePlayers();
  if (!players.length) return;

  element.querySelector('.fmb-who')?.remove();
  const strip = element.ownerDocument.createElement('div');
  strip.className = 'fmb-who';
  const faces: Face[] = players.map(p => ({
    userId: p.user.id,
    name: p.name,
    img: p.img,
    answer: 'asking',
  }));
  const draw = (): void => {
    strip.innerHTML = renderFaces(faces, doc.hidden === true);
  };
  draw();
  // A click on the strip must not reach the map behind the menu.
  strip.addEventListener('pointerdown', event => event.stopPropagation());
  element.appendChild(strip);
  placeBelow(element, strip);
  countLook(tokenId);

  await Promise.all(
    players.map(async (player, i) => {
      faces[i].answer = await askPlayer(player.user, { sceneId, tokenId });
      draw();
    })
  );
}

/**
 * On every client, at init (before the first canvas is drawn): players note what they are shown,
 * the GM gets the faces on the token menu.
 */
export function registerWhoSeesThis(): void {
  Hooks.on('refreshToken', noteVisibleToken);
  Hooks.on('renderTokenHUD', (hud: unknown, element: unknown) => {
    if (element instanceof HTMLElement) {
      void showWhoSees(hud, element).catch(error => {
        console.warn(`[${MODULE_ID}] Could not show who sees the creature:`, error);
      });
    }
  });
}
