/**
 * The private Notice card (I-231): a dark card with a lamp-yellow edge that rises softly on the
 * player's own screen, stays about 12 seconds and makes no sound. It is drawn from the whisper
 * the trigger posts, so only the player it was sent to (and, for a test, the GM) sees it.
 * Where it sits is one world setting, to be picked after a live night.
 */
import { MODULE_ID } from './constants.js';

export const NOTICE_CARD_SETTING = 'noticeCardPosition';
export const NOTICE_CARD_MS = 12_000;

export type NoticeCardPosition = 'centre' | 'token';

export interface NoticeMessageFlag {
  /** The user the card is for. */
  userId: string;
  tokenId: string;
}

export function registerNoticeCardSetting(): void {
  game.settings.register(MODULE_ID, NOTICE_CARD_SETTING, {
    name: 'AI Tool: Notice card position',
    hint: "Where the private Notice card shows on a player's screen.",
    scope: 'world',
    config: true,
    type: String,
    choices: { centre: 'Middle of the screen', token: 'Low, near the token' },
    default: 'centre',
  });
}

export function noticeCardPosition(): NoticeCardPosition {
  try {
    return game.settings.get(MODULE_ID, NOTICE_CARD_SETTING) === 'token' ? 'token' : 'centre';
  } catch {
    return 'centre';
  }
}

export interface Point {
  x: number;
  y: number;
}

/**
 * The card's top left corner for "low, near the token": centred under the token, but never above
 * the lower half of the screen and never outside it. With no token on screen it sits low in the
 * middle.
 */
export function lowCardCorner(
  token: Point | null,
  card: { width: number; height: number },
  screen: { width: number; height: number }
): Point {
  const margin = 12;
  const x = (token?.x ?? screen.width / 2) - card.width / 2;
  const y = token ? Math.max(screen.height * 0.6, token.y + 60) : screen.height * 0.72;
  return {
    x: Math.round(Math.max(margin, Math.min(x, screen.width - card.width - margin))),
    y: Math.round(Math.max(margin, Math.min(y, screen.height - card.height - margin))),
  };
}

function tokenOnScreen(tokenId: string): Point | null {
  const c = (globalThis as unknown as { canvas?: Record<string, unknown> }).canvas as
    | {
        tokens?: { get(id: string): { center?: Point } | undefined };
        clientCoordinatesFromCanvas?(p: Point): Point;
      }
    | undefined;
  const centre = c?.tokens?.get(tokenId)?.center;
  return centre && c?.clientCoordinatesFromCanvas ? c.clientCoordinatesFromCanvas(centre) : null;
}

let current: { element: HTMLElement; timers: Array<ReturnType<typeof setTimeout>> } | null = null;

export function removeNoticeCard(): void {
  if (!current) return;
  current.timers.forEach(clearTimeout);
  current.element.remove();
  current = null;
}

/** Show the line on this screen. `html` is already escaped by whoever made the message. */
export function showNoticeCard(text: string, tokenId: string): void {
  removeNoticeCard();
  const doc = globalThis.document;
  const element = doc.createElement('div');
  const position = noticeCardPosition();
  element.className = `fmb-notice-card fmb-notice-card-${position}`;
  element.setAttribute('role', 'status');
  const line = doc.createElement('p');
  line.textContent = text;
  element.appendChild(line);
  element.addEventListener('click', () => removeNoticeCard());
  doc.body.appendChild(element);
  if (position === 'token') {
    const corner = lowCardCorner(
      tokenOnScreen(tokenId),
      { width: element.offsetWidth, height: element.offsetHeight },
      { width: window.innerWidth, height: window.innerHeight }
    );
    element.style.left = `${corner.x}px`;
    element.style.top = `${corner.y}px`;
  }
  current = {
    element,
    timers: [
      setTimeout(() => element.classList.add('fmb-notice-card-leaving'), NOTICE_CARD_MS - 800),
      setTimeout(() => removeNoticeCard(), NOTICE_CARD_MS),
    ],
  };
}

interface NoticeMessage {
  flags?: Record<string, { notice?: NoticeMessageFlag; line?: string } | undefined>;
}

/** The card for this message, if it is a Notice whisper for this user. */
export function cardForMessage(
  message: NoticeMessage,
  userId: string
): { text: string; tokenId: string } | null {
  const flags = message.flags?.[MODULE_ID];
  if (!flags?.notice || flags.notice.userId !== userId || !flags.line) return null;
  return { text: flags.line, tokenId: flags.notice.tokenId };
}

export function installNoticeCard(): void {
  Hooks.on('createChatMessage', (message: unknown) => {
    try {
      const card = cardForMessage(message as NoticeMessage, game.user?.id ?? '');
      if (card) showNoticeCard(card.text, card.tokenId);
    } catch (error) {
      console.warn(`[${MODULE_ID}] Could not show the Notice card:`, error);
    }
  });
}
