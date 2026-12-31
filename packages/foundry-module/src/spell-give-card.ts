/**
 * The faces on dnd5e's own cast card (I-196): who has the buff (gold), who can still get it.
 * The card reads the effects themselves, so every client shows the same truth, and it is redrawn
 * when an effect appears or goes.
 */
import { MODULE_ID } from './constants.js';
import { UNKNOWN_CREATURE } from './player-visibility.js';
import {
  BONUS_TEXT,
  GIVEN_FLAG,
  SPELL_GIVE_NOTE_SOCKET,
  SPELL_GIVE_SETTING,
  activityOf,
  clickFace,
  concentrationEnded,
  faceOf,
  friendsOf,
  givenEffects,
  holders,
  isEnabled,
  isGivableActivity,
  isFriend,
  isKnownHere,
  onCardCreated,
  onSpellGiveRequest,
  reachOf,
  type ActorDoc,
  type CardDoc,
} from './spell-give.js';

const SECTION = 'mcp-spell-give';

const firstName = (name: string): string =>
  name === UNKNOWN_CREATURE ? name : (name.split(' ')[0] ?? name);

/** "Gideon, Barnon and Jorr" */
export function listNames(names: string[]): string {
  if (names.length < 2) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

interface CardView {
  header: string;
  line: string;
  count: string | null;
  faces: Array<{ actor: ActorDoc; given: boolean; name: string; img: string }>;
  ended: boolean;
}

/** What the card says and shows for a cast, or null when it is not a buff for others. */
export function viewOf(card: CardDoc): CardView | null {
  if (card.type !== 'usage') return null;
  const activity = activityOf(card);
  if (!activity || !isGivableActivity(activity)) return null;
  const caster = card.getAssociatedActor?.();
  if (!caster || !isFriend(card, caster)) return null;
  const name = activity.item?.name ?? 'Spell';
  const ended = concentrationEnded(card);
  const holding = holders(card);
  const given = new Set(holding.map(a => a.uuid));
  const everyone = new Map([...friendsOf(card), ...holding].map(a => [a.uuid, a]));
  // A player sees no face for a creature they cannot see, unless it already has the buff.
  const faces = [...everyone.values()]
    .filter(actor => given.has(actor.uuid) || isKnownHere(card, actor))
    .map(actor => ({ actor, given: given.has(actor.uuid), ...faceOf(card, actor) }));
  const reach = reachOf(activity);
  const level = card.system?.level;
  const header = [
    name,
    firstName(faceOf(card, caster).name),
    ...(level ? [`level ${level}`] : []),
    ...(card.system?.concentration ? ['Concentration'] : []),
  ].join(' · ');
  const bonus = BONUS_TEXT[activity.item?.system?.identifier ?? ''];
  const names = faces.filter(f => f.given).map(f => firstName(f.name));
  const line = ended
    ? `Concentration ended. ${name} is off everyone.`
    : names.length
      ? `Given to ${listNames(names)}${bonus ? `: ${bonus}` : ''}.`
      : 'Who gets it?';
  return {
    header,
    line,
    count: ended ? null : reach === null ? null : `${names.length} of ${reach}`,
    faces,
    ended,
  };
}

function canChange(card: CardDoc): boolean {
  const user = game.user as unknown as { id: string; isGM?: boolean };
  return !!user.isGM || card.author?.id === user.id;
}

/** What would be drawn, so an unrelated effect change redraws nothing. */
function signatureOf(view: CardView): string {
  return JSON.stringify([
    view.header,
    view.line,
    view.count,
    view.faces.map(f => [f.actor.uuid, f.given, f.name, f.img]),
  ]);
}

/** Fill one section from the card's present state. */
function fill(section: HTMLElement, card: CardDoc, view: CardView): void {
  const signature = signatureOf(view);
  if (section.dataset.view === signature) return;
  // Only a face that just turned gold closes its ring; the first drawing closes none.
  const before = section.dataset.view ? new Set(section.dataset.given?.split(' ')) : null;
  // Restore focus only if it was inside this card, not on a face in another one.
  const active = section.ownerDocument.activeElement as HTMLElement | null;
  const focused = active && section.contains(active) ? active.dataset?.actor : undefined;
  section.dataset.view = signature;
  section.dataset.given = view.faces
    .filter(f => f.given)
    .map(f => f.actor.uuid)
    .join(' ');
  const make = (tag: string, cls: string, text?: string): HTMLElement => {
    const node = section.ownerDocument.createElement(tag);
    node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const head = make('div', `${SECTION}-head`);
  head.append(make('span', `${SECTION}-title`, view.header));
  if (view.count) head.append(make('span', `${SECTION}-count`, view.count));
  const parts: HTMLElement[] = [head, make('p', `${SECTION}-line`, view.line)];
  const mine = canChange(card);
  if (!view.ended) {
    if (mine && !view.faces.some(f => f.given)) {
      parts.push(make('p', `${SECTION}-hint`, 'Click the friends who get it.'));
    }
    const row = make('div', `${SECTION}-faces`);
    for (const face of view.faces) {
      const button = make('button', `${SECTION}-face`) as HTMLButtonElement;
      button.type = 'button';
      button.disabled = !mine;
      button.classList.toggle('given', face.given);
      button.classList.toggle('just', face.given && !!before && !before.has(face.actor.uuid));
      button.setAttribute('aria-pressed', String(face.given));
      button.title = face.given ? `Take it off ${face.name}` : `Give it to ${face.name}`;
      button.setAttribute('aria-label', button.title);
      button.dataset.actor = face.actor.uuid;
      const img = make('img', `${SECTION}-img`) as HTMLImageElement;
      img.src = face.img;
      img.alt = '';
      button.append(img, make('span', `${SECTION}-name`, firstName(face.name)));
      button.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        void clickFace(card, face.actor, givenEffects(card, face.actor).length > 0).catch(error => {
          console.warn(`[${MODULE_ID}] Could not change the effect:`, error);
        });
      });
      row.append(button);
    }
    parts.push(row);
  }
  section.replaceChildren(...parts);
  if (focused) {
    Array.from(section.querySelectorAll<HTMLElement>(`.${SECTION}-face`))
      .find(b => b.dataset.actor === focused)
      ?.focus();
  }
}

/** Add the faces to a rendered cast card. */
function decorate(card: CardDoc, html: HTMLElement): void {
  if (!isEnabled()) return;
  const view = viewOf(card);
  if (!view || html.querySelector(`.${SECTION}`)) return;
  const section = html.ownerDocument.createElement('section');
  section.className = SECTION;
  section.dataset.cardId = card.id;
  fill(section, card, view);
  (html.querySelector('.message-content') ?? html).append(section);
}

/** Redraw every card on screen. */
function redraw(): void {
  const messages = (game as unknown as { messages?: { get(id: string): CardDoc | undefined } })
    .messages;
  for (const section of Array.from(document.querySelectorAll<HTMLElement>(`.${SECTION}`))) {
    const card = messages?.get(section.dataset.cardId ?? '');
    const view = card ? viewOf(card) : null;
    if (card && view) fill(section, card, view);
  }
}

interface PlacedToken {
  actor?: { uuid?: string } | null;
  w?: number;
  h?: number;
  addChild?(child: unknown): void;
}

/** The parts of a PIXI graphic the ring uses. */
interface Ring {
  lineStyle(width: number, color: number, alpha: number): Ring;
  drawCircle(x: number, y: number, radius: number): Ring;
  destroy(): void;
  destroyed?: boolean;
  alpha: number;
}

/** A short gold ring on the token when a buff lands. Decoration only. */
function shimmer(actorUuid: string): void {
  const cv = (globalThis as { canvas?: { tokens?: { placeables?: PlacedToken[] } } }).canvas;
  const pixi = (globalThis as { PIXI?: { Graphics: new () => Ring } }).PIXI;
  if (!pixi) return;
  for (const token of cv?.tokens?.placeables ?? []) {
    if (token.actor?.uuid !== actorUuid || !token.addChild) continue;
    const ring = new pixi.Graphics();
    const w = token.w ?? 100;
    const h = token.h ?? 100;
    ring.lineStyle(6, 0xf2d88a, 1).drawCircle(w / 2, h / 2, Math.max(w, h) / 2);
    token.addChild(ring);
    const started = Date.now();
    const timer = setInterval(() => {
      const left = 1 - (Date.now() - started) / 1200;
      if (left <= 0 || ring.destroyed) {
        clearInterval(timer);
        if (!ring.destroyed) ring.destroy();
        return;
      }
      ring.alpha = left;
    }, 50);
  }
}

/** Settings and hooks, on every client. */
export function installSpellGive(): void {
  const settings = game.settings as unknown as {
    register(ns: string, key: string, data: Record<string, unknown>): void;
  };
  settings.register(MODULE_ID, SPELL_GIVE_SETTING, {
    name: 'Spell buffs: give them from the cast card',
    hint: "When a player casts Bless or another buff with friends targeted, they get the effect with no Apply and no GM click; with nobody targeted the card shows the party's faces.",
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
  });
  const warn = (what: string, error: unknown): void => {
    console.warn(`[${MODULE_ID}] ${what}:`, error);
  };
  Hooks.on('dnd5e.renderChatMessage', (message: unknown, html: unknown) => {
    try {
      decorate(message as CardDoc, html as HTMLElement);
    } catch (error) {
      warn('Could not add the faces to a cast card', error);
    }
  });
  // NPC faces need to know what the player sees, which settles after the canvas draws and changes
  // as tokens move. Debounced: vision refreshes often, and an unchanged card is not redrawn.
  let pending: ReturnType<typeof setTimeout> | undefined;
  const schedule = (): void => {
    clearTimeout(pending);
    pending = setTimeout(() => redraw(), 100);
  };
  Hooks.on('sightRefresh', schedule);
  // A creature without sight or light moving into view refreshes only its own visibility.
  Hooks.on('refreshToken', (_token: unknown, flags: unknown) => {
    if ((flags as { refreshVisibility?: boolean } | undefined)?.refreshVisibility) schedule();
  });
  Hooks.on('createChatMessage', (message: unknown) => {
    void onCardCreated(message as CardDoc).catch(error => warn('Could not give a buff', error));
  });
  for (const hook of ['createActiveEffect', 'updateActiveEffect', 'deleteActiveEffect']) {
    Hooks.on(hook, () => redraw());
  }
  Hooks.on('createActiveEffect', (effect: unknown) => {
    const e = effect as {
      flags?: Record<string, Record<string, unknown> | undefined>;
      parent?: { uuid?: string } | null;
    };
    if (e.flags?.[MODULE_ID]?.[GIVEN_FLAG] && e.parent?.uuid) shimmer(e.parent.uuid);
  });
  const socket = (
    game as unknown as {
      socket?: {
        on(channel: string, fn: (data: unknown, senderId?: unknown) => void): void;
      } | null;
    }
  ).socket;
  socket?.on(`module.${MODULE_ID}`, (data, senderId) => {
    const note = data as { type?: unknown; userId?: unknown; text?: unknown } | null;
    if (note?.type === SPELL_GIVE_NOTE_SOCKET) {
      if (note.userId === game.user?.id && typeof note.text === 'string') {
        ui.notifications?.warn(note.text);
      }
      return;
    }
    void onSpellGiveRequest(data, senderId).catch(error => warn('Could not give a buff', error));
  });
}
