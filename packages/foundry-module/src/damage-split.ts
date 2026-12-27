/**
 * A damage roll's parts by type ("9 piercing + 3 acid = 12") and what a
 * target's resistance, immunity or vulnerability took off. dnd5e's chat card
 * shows only the total, with the parts and the resistance behind popovers.
 *
 * The arithmetic is dnd5e's own `Actor5e#calculateDamage` (the one its Apply
 * tray runs), so nothing here reimplements the rules. It writes nothing.
 */

import { asRecord } from '@gnuminator/shared/browser';
import { isDamageRoll } from './systems/dnd5e/chat-roll-kind.js';

type Rec = Record<string, unknown>;

interface DamagePart {
  type: string;
  /** The full rolled value of this type, before any multiplier. */
  value: number;
  properties: Set<string>;
}

type AdjustmentKind = 'resisted' | 'immune' | 'vulnerable' | 'reduced';

interface DamageAdjustment {
  type: string;
  kind: AdjustmentKind;
  /** Positive: taken off. Negative: added (vulnerability). */
  off: number;
}

interface DamageOutcome {
  /** What `calculateDamage` says is applied. */
  amount: number;
  adjustments: DamageAdjustment[];
}

/** How far back a damage card may be for an HP change with no card named. */
const RECENT_ROLL_MS = 30_000;

function damageTypeConfig(type: string): Rec | null {
  const config = (globalThis as unknown as { CONFIG?: { DND5E?: { damageTypes?: Rec } } }).CONFIG;
  return asRecord(config?.DND5E?.damageTypes?.[type]);
}

function typeLabel(type: string): string {
  const label = damageTypeConfig(type)?.label;
  if (typeof label !== 'string' || !label) return type;
  const localized = (
    globalThis as unknown as { game?: { i18n?: { localize?: (k: string) => string } } }
  ).game?.i18n?.localize?.(label);
  return (localized ?? label).toLowerCase();
}

/** A message's rolled damage, one entry per damage type (healing and untyped rolls left out). */
export function damageParts(rawRolls: unknown): DamagePart[] {
  const parts = new Map<string, DamagePart>();
  for (const raw of Array.isArray(rawRolls) ? (rawRolls as unknown[]) : []) {
    const roll = asRecord(raw);
    const options = asRecord(roll?.options);
    const type = typeof options?.type === 'string' ? options.type : '';
    const total = typeof roll?.total === 'number' ? roll.total : NaN;
    if (!type || !damageTypeConfig(type) || !Number.isFinite(total)) continue;
    const part = parts.get(type) ?? { type, value: 0, properties: new Set<string>() };
    part.value += Math.max(0, total);
    const properties = options?.properties;
    if (properties && Symbol.iterator in Object(properties)) {
      for (const p of properties as Iterable<unknown>) {
        if (typeof p === 'string') part.properties.add(p);
      }
    }
    parts.set(type, part);
  }
  return [...parts.values()];
}

/** "9 piercing + 3 acid = 12", or '' when the damage has only one type. */
export function splitLine(parts: DamagePart[]): string {
  if (parts.length < 2) return '';
  const total = parts.reduce((sum, p) => sum + p.value, 0);
  return `${parts.map(p => `${p.value} ${typeLabel(p.type)}`).join(' + ')} = ${total}`;
}

/** "acid resisted (−2), fire immune (−7)". */
export function adjustmentText(adjustments: DamageAdjustment[]): string {
  return adjustments
    .map(a => {
      const amount = a.off > 0 ? `−${a.off}` : `+${-a.off}`;
      return `${typeLabel(a.type)} ${a.kind} (${amount})`;
    })
    .join(', ');
}

/** What this actor would take from the parts, or null when dnd5e cannot say. */
function damageOutcome(
  actor: unknown,
  message: unknown,
  parts: DamagePart[],
  multiplier: number
): DamageOutcome | null {
  const target = actor as {
    calculateDamage?: (damages: unknown[], options: Rec) => unknown;
  } | null;
  if (typeof target?.calculateDamage !== 'function' || parts.length === 0) return null;
  const system = asRecord((message as Rec | null)?.system) as {
    getDamageApplicationOptions?: (options: Rec) => Rec;
  } | null;
  const options = system?.getDamageApplicationOptions?.({ multiplier }) ?? { multiplier };
  const result = target.calculateDamage(
    parts.map(p => ({ type: p.type, value: p.value, properties: new Set(p.properties) })),
    { ...options, originatingMessage: message }
  ) as (unknown[] & { amount?: unknown }) | false | null | undefined;
  if (!result || typeof result.amount !== 'number') return null;

  const adjustments: DamageAdjustment[] = [];
  parts.forEach((part, index) => {
    const entry = asRecord(result[index]);
    const value = typeof entry?.value === 'number' ? entry.value : null;
    if (value === null) return;
    const off = Math.trunc(part.value * multiplier) - value;
    if (off === 0) return;
    const active = asRecord(entry?.active);
    const has = (change: string): boolean =>
      asRecord(active?.type)?.[change] === true || asRecord(active?.all)?.[change] === true;
    const kind: AdjustmentKind =
      off < 0
        ? 'vulnerable'
        : has('immunity')
          ? 'immune'
          : has('resistance')
            ? 'resisted'
            : 'reduced';
    adjustments.push({ type: part.type, kind, off });
  });
  return { amount: result.amount, adjustments };
}

function targetsOf(message: unknown): Rec[] {
  const targets = asRecord((message as Rec | null)?.system)?.targets;
  return Array.isArray(targets) ? (targets as unknown[]).map(t => asRecord(t) ?? {}) : [];
}

function targetActor(target: Rec): unknown {
  const resolve = (globalThis as unknown as { fromUuidSync?: (uuid: string) => unknown })
    .fromUuidSync;
  if (!resolve) return null;
  const token = typeof target.token === 'string' ? asRecord(resolve(target.token)) : null;
  if (token?.actor) return token.actor;
  return typeof target.actor === 'string' ? resolve(target.actor) : null;
}

function targets(actorUuid: unknown, message: unknown): boolean {
  return targetsOf(message).some(t => {
    const actor = asRecord(targetActor(t));
    return actor !== null && actor.uuid === actorUuid;
  });
}

/**
 * The resistance (or the like) behind an HP loss that just happened, for the
 * GM's feed. `messages` is newest first: the one the damage was applied from
 * when known, else the recent damage cards, of which the one whose outcome for
 * this actor equals the loss counts (those targeting the actor first). The
 * applying browser is often not this one, so there is no other record of it.
 */
export function appliedAdjustment(
  actor: unknown,
  messages: unknown[],
  lost: number,
  stoppedAtZero: boolean,
  named = false
): DamageAdjustment[] {
  const uuid = asRecord(actor)?.uuid;
  const ordered = [...messages].sort((a, b) => Number(targets(uuid, b)) - Number(targets(uuid, a)));
  for (const message of ordered) {
    const parts = damageParts((message as Rec | null)?.rolls);
    // A bigger roll than the loss only counts for a card that hit this actor: an HP
    // set to 0 by hand must not borrow someone else's big hit.
    const mayOvershoot = stoppedAtZero && (named || targets(uuid, message));
    for (const multiplier of [1, 0.5, 2]) {
      const outcome = damageOutcome(actor, message, parts, multiplier);
      if (!outcome) break;
      const fits = outcome.amount === lost || (mayOvershoot && outcome.amount > lost);
      if (fits) return outcome.adjustments;
    }
  }
  return [];
}

/** The damage cards from the last half minute in `chat` (newest first), or the named one. */
export function damageMessages(
  chat: ReadonlyArray<{ id: string; timestampMs: number; damage?: unknown }>,
  messageId: string | null,
  now: number
): unknown[] {
  const messages = (
    globalThis as unknown as { game?: { messages?: { get?: (id: string) => unknown } } }
  ).game?.messages;
  if (!messages?.get) return [];
  const ids = messageId
    ? [messageId]
    : chat
        .filter(e => e.damage && e.timestampMs >= now - RECENT_ROLL_MS)
        .map(e => e.id)
        .reverse();
  return ids.map(id => messages.get?.(id)).filter(Boolean);
}

/**
 * The end of an HP loss line in the GM's feed (", acid resisted (−2)") and the matching event
 * details. Empty for a dashboard apply (it has a change id and no card; its plan showed this).
 */
export function lossNote(
  actor: unknown,
  chat: ReadonlyArray<{ id: string; timestampMs: number; damage?: unknown }>,
  pending: { messageId: string | null } | undefined,
  changeId: string,
  lost: number,
  stoppedAtZero: boolean
): { suffix: string; details: { adjustments?: DamageAdjustment[] } } {
  const none = { suffix: '', details: {} };
  if (changeId) return none;
  try {
    const messages = damageMessages(chat, pending?.messageId ?? null, Date.now());
    const named = Boolean(pending?.messageId);
    const adjustments = appliedAdjustment(actor, messages, lost, stoppedAtZero, named);
    if (adjustments.length === 0) return none;
    return { suffix: `, ${adjustmentText(adjustments)}`, details: { adjustments } };
  } catch (error) {
    console.warn('[foundry-mcp-bridge] Damage adjustment failed:', error);
    return none;
  }
}

/**
 * The lines this user may read under a damage card: the split (the same numbers
 * the card's own total popover shows) and, for targets the user owns (the GM
 * owns all), what their resistance takes off.
 */
export function cardLines(message: unknown): string[] {
  const card = message as { isContentVisible?: boolean; rolls?: unknown } | null;
  if (!card || card.isContentVisible === false) return [];
  if (!isDamageRoll(message as Parameters<typeof isDamageRoll>[0])) return [];
  const parts = damageParts(card.rolls);
  const lines: string[] = [];
  const split = splitLine(parts);
  if (split) lines.push(split);
  const user = (globalThis as unknown as { game?: { user?: { isGM?: boolean } } }).game?.user;
  for (const target of targetsOf(message)) {
    const actor = targetActor(target) as {
      name?: string;
      testUserPermission?: (user: unknown, level: string) => boolean;
    } | null;
    if (!actor || !(user?.isGM || actor.testUserPermission?.(user, 'OWNER'))) continue;
    const outcome = damageOutcome(actor, message, parts, 1);
    if (!outcome || outcome.adjustments.length === 0) continue;
    const name = typeof target.name === 'string' && target.name ? target.name : actor.name;
    // With a save on the card (half damage), Apply uses less than the full roll.
    const ofFull = asRecord((message as Rec).system)?.onSave ? ', of the full damage' : '';
    lines.push(`${name ?? 'Target'}: ${adjustmentText(outcome.adjustments)}${ofFull}`);
  }
  return lines;
}

/** Puts `cardLines` under the total of a rendered damage card. */
export function decorateDamageCard(message: unknown, html: HTMLElement): void {
  const lines = cardLines(message);
  if (lines.length === 0) return;
  const total = html.querySelector('.message-content button.dice-roll');
  const anchor = total?.closest('section') ?? total;
  if (!anchor) return;
  const box = html.ownerDocument.createElement('div');
  box.className = 'fmb-damage-split';
  for (const line of lines) {
    const row = html.ownerDocument.createElement('div');
    row.textContent = line;
    box.appendChild(row);
  }
  anchor.after(box);
}
