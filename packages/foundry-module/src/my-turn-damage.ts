/**
 * The strip's damage button (I-204): after your own attack roll, or a save spell's card, one big
 * "roll damage" button in the "my turn" strip. It never says or hints whether the attack hit.
 *
 * The click runs the handler of the chat card's own Damage button, so ability, ammunition, attack
 * mode, spell scaling and a natural 20 are exactly what the card would use. Everything is local to
 * the player's client; the strip (`my-turn-strip.ts`) draws what `damageRow` returns.
 */
import { MODULE_ID } from './constants.js';
import { trackUsage } from './usage-recorder.js';

/** A reload keeps the buttons of this turn. */
const STORAGE_KEY = `${MODULE_ID}.turnDamage`;

interface Pending {
  kind: 'attack' | 'save';
  /** The item's name: "Flail". */
  name: string;
  activityUuid: string;
  /** The usage card, when the attack came from one. */
  cardId: string | null;
  attackId: string | null;
  /** The fight's turn it was made in; the button leaves with that turn. */
  turnKey: string;
}

interface CombatLike {
  id?: string | null;
  started?: boolean;
  round?: number;
  combatant?: { id?: string | null } | null;
}

interface AttackRollLike {
  total?: number;
  isCritical?: boolean;
}

interface MessageLike {
  id?: string;
  type?: string;
  blind?: boolean;
  author?: { id?: string } | null;
  speaker?: { actor?: string | null };
  rolls?: AttackRollLike[];
  system?: {
    activity?: { uuid?: string; type?: string };
    item?: { name?: string };
    origin?: string | { id?: string } | null;
    buttons?: Array<{ action?: string }>;
    ability?: string;
    mode?: string;
    ammunitionItem?: unknown;
  };
  getAssociatedActivity?: () => ActivityLike | null | undefined;
  getAssociatedRolls?: (type: string) => unknown[];
}

interface ActivityLike {
  damage?: { parts?: unknown[] };
  item?: { system?: { properties?: { has(p: string): boolean } } };
  onChatAction?: (event: unknown, target: unknown, message: unknown) => Promise<unknown>;
  rollDamage?: (config: object, dialog: object, message: object) => Promise<unknown>;
}

let pending: Pending[] = [];
/** The button just pressed: the damage roll that follows takes this one, not the newest. */
let pressed: Pending | null = null;
/** Attack messages whose dice are still rolling: their button is kept back. */
const rolling = new Set<string>();

const shown = (): Pending[] => pending.filter(p => !rolling.has(p.attackId ?? ''));

/** Keep this attack's button back until its dice have landed, then redraw. */
export function holdDamage(attackId: string, dice: unknown, redraw: () => void): void {
  rolling.add(attackId);
  void Promise.resolve(dice)
    .catch(() => undefined)
    .then(() => {
      rolling.delete(attackId);
      redraw();
    });
}

const turnKeyOf = (combat: CombatLike | null | undefined): string | null =>
  combat?.started ? `${combat.id}:${combat.round}:${combat.combatant?.id}` : null;

function save(): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(pending));
  } catch {
    // Storage full or blocked: the buttons just do not survive a reload.
  }
}

export function loadDamage(): void {
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? '[]') as unknown;
    pending = Array.isArray(saved) ? (saved as Pending[]) : [];
  } catch {
    pending = [];
  }
}

/** Buttons of another turn, or of a fight that is over, are gone. */
export function pruneDamage(combat: CombatLike | null | undefined): void {
  const key = turnKeyOf(combat);
  const kept = pending.filter(p => p.turnKey === key);
  if (kept.length === pending.length) return;
  pending = kept;
  save();
}

export const hasDamage = (): boolean => shown().length > 0;

/** The message id behind `system.origin`, which dnd5e reads back as a document. */
function originId(message: MessageLike): string | null {
  const origin = message.system?.origin;
  return (typeof origin === 'string' ? origin : origin?.id) ?? null;
}

function cardOf(message: MessageLike): MessageLike | null {
  if (message.type === 'usage') return message;
  const id = originId(message);
  return id ? ((game.messages?.get(id) as MessageLike | undefined) ?? null) : null;
}

/** As the card decides whether it has a Damage button. */
function dealsDamage(card: MessageLike | null, activityUuid: string): boolean {
  if (card?.system?.buttons) return card.system.buttons.some(b => b.action === 'rollDamage');
  const activity = fromUuidSync(activityUuid) as ActivityLike | null;
  return Boolean(activity?.damage?.parts?.length || activity?.item?.system?.properties?.has('amm'));
}

/** A damage roll made by anyone, from anywhere, takes its button away. */
function settle(message: MessageLike, uuid: string): boolean {
  const card = originId(message);
  const matches = pending.filter(p => p.activityUuid === uuid);
  // Only for the same card: a closed damage window must not take another card's button.
  const own = pressed?.cardId === card ? pressed : null;
  const done =
    (own && matches.includes(own) ? own : null) ??
    matches.filter(p => p.cardId === card).at(-1) ??
    matches.at(-1);
  pressed = null;
  if (!done) return false;
  pending = pending.filter(p => p !== done);
  save();
  return true;
}

/**
 * Read a new chat message. True when the buttons changed. Only this player's own attack and save
 * spell messages add one; a damage or healing roll of the same activity removes it.
 */
export function noteDamageMessage(raw: unknown, combat: CombatLike | null | undefined): boolean {
  const message = raw as MessageLike;
  const uuid = message?.system?.activity?.uuid;
  const key = turnKeyOf(combat);
  if (!uuid || !key) return false;
  if (message.type === 'damage' || message.type === 'healing') return settle(message, uuid);

  const attack = message.type === 'attack';
  const saveCard = message.type === 'usage' && message.system?.activity?.type === 'save';
  if (!attack && !saveCard) return false;
  if (message.author?.id !== game.user?.id) return false;
  const actor = game.actors?.get(message.speaker?.actor ?? '') as { isOwner?: boolean } | undefined;
  if (!actor?.isOwner) return false;
  const card = cardOf(message);
  if (!dealsDamage(card, uuid)) return false;
  pending = pending.filter(p => p.turnKey === key);
  pending.push({
    kind: attack ? 'attack' : 'save',
    name: message.system?.item?.name ?? 'Attack',
    activityUuid: uuid,
    cardId: card?.id ?? null,
    attackId: attack ? (message.id ?? null) : null,
    turnKey: key,
  });
  trackUsage('action', 'module.turn-strip.damage-shown');
  save();
  return true;
}

/** A deleted card or attack roll (a misclick) takes its button with it. */
export function forgetDamageMessage(messageId: string): void {
  pending = pending.filter(p => p.cardId !== messageId && p.attackId !== messageId);
  save();
}

const messageById = (id: string | null): MessageLike | null =>
  id ? ((game.messages?.get(id) as MessageLike | undefined) ?? null) : null;

/**
 * Do what the card's Damage button does. The event carries the card's id the way a click inside
 * the card would, so dnd5e links the damage to it; the card is wrapped so "the last attack roll"
 * is this button's own attack.
 */
async function rollDamage(entry: Pending, click: MouseEvent): Promise<void> {
  const card = messageById(entry.cardId);
  const attack = messageById(entry.attackId);
  // dnd5e opens the window just above the click; the strip sits at the bottom of the screen, so
  // the height is capped to keep the window's buttons on screen.
  const lowest = typeof innerHeight === 'number' ? Math.max(80, innerHeight - 400) : Infinity;
  const event = {
    type: 'click',
    clientY: Math.min(click.clientY, lowest),
    shiftKey: click.shiftKey,
    altKey: click.altKey,
    ctrlKey: click.ctrlKey,
    metaKey: click.metaKey,
    target: {
      closest: (): object | null => (card ? { dataset: { messageId: card.id } } : null),
    },
    preventDefault: (): void => {},
  };
  const activity = card?.getAssociatedActivity?.();
  if (card && activity?.onChatAction) {
    const own = new Proxy(card, {
      get(target, property): unknown {
        if (property === 'getAssociatedRolls') {
          return (type: string) =>
            type === 'attack' && attack ? [attack] : (target.getAssociatedRolls?.(type) ?? []);
        }
        const value = Reflect.get(target, property, target) as unknown;
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    await activity.onChatAction(event, { dataset: { action: 'rollDamage' } }, own);
    return;
  }
  // No card (switched off or deleted): the same values straight from the attack roll.
  const bare = fromUuidSync(entry.activityUuid) as ActivityLike | null;
  const isCritical = attack?.rolls?.[0]?.isCritical;
  await bare?.rollDamage?.(
    {
      event,
      ability: attack?.system?.ability,
      ammunition: attack?.system?.ammunitionItem,
      attackMode: attack?.system?.mode,
      isCritical,
    },
    isCritical ? { options: { defaultButton: 'critical' } } : {},
    {}
  );
}

function element(tag: 'div' | 'span', className: string, value = ''): HTMLElement {
  const el = document.createElement(tag);
  el.className = className;
  if (value) el.textContent = value;
  return el;
}

function button(label: string, className: string, onClick: (e: MouseEvent) => void): HTMLElement {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = `mcp-turn-strip-button ${className}`.trim();
  el.textContent = label;
  el.addEventListener('click', onClick);
  return el;
}

function press(entry: Pending): (click: MouseEvent) => void {
  return click => {
    pressed = entry;
    trackUsage('action', 'module.turn-strip.damage-roll');
    rollDamage(entry, click).catch(error => {
      console.warn(`[${MODULE_ID}] Turn strip could not roll damage:`, error);
    });
  };
}

/** "Flail: 17 to hit". A blind roll keeps its number to itself. */
function caption(entry: Pending): string {
  const attack = messageById(entry.attackId);
  const total = attack?.blind ? undefined : attack?.rolls?.[0]?.total;
  return typeof total === 'number' ? `${entry.name}: ${total} to hit` : entry.name;
}

/**
 * The strip's damage row, or null with nothing to roll. The newest attack has the big button; an
 * older one that still waits sits beside it, smaller.
 */
export function damageRow(redraw: () => void): HTMLElement | null {
  const waiting = shown();
  const newest = waiting.at(-1);
  if (!newest) return null;
  const row = element('div', 'mcp-turn-damage');
  for (const older of waiting.slice(0, -1)) {
    row.append(button(`Roll damage: ${caption(older)}`, 'mcp-turn-damage-older', press(older)));
  }
  // A blind natural 20 stays secret, like its total; the click still rolls what the card would.
  const attack = messageById(newest.attackId);
  const critical = !attack?.blind && Boolean(attack?.rolls?.[0]?.isCritical);
  const label =
    newest.kind === 'save'
      ? 'Roll damage'
      : critical
        ? 'Roll critical damage'
        : 'If it hits: roll damage';
  row.append(
    element('span', 'mcp-turn-strip-title', caption(newest)),
    button(label, 'mcp-turn-strip-primary mcp-turn-damage-big', press(newest)),
    button(newest.kind === 'save' ? 'Clear' : 'It missed', '', () => {
      pending = pending.filter(p => p !== newest);
      trackUsage('action', 'module.turn-strip.damage-cleared');
      save();
      redraw();
    })
  );
  return row;
}
