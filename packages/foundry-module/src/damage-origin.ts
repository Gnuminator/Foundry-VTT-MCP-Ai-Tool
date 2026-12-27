/**
 * Which chat card an HP change was applied from, told to every client.
 *
 * `dnd5e.preApplyDamage` fires only in the browser that clicks Apply, so a recorder running in
 * another GM's browser never saw the card. The applying client therefore writes the card's message
 * id into the actor update's operation options (the server sends them to every client).
 */
import { asRecord } from '@gnuminator/shared/browser';
import { MODULE_ID } from './constants.js';
import { originatingMessageId } from './hp-credit.js';

const TTL_MS = 5_000;

const pending = new Map<string, { messageId: string; t: number }>();

/** The card the update in these operation options was applied from, or null. */
export function damageOriginOf(options: unknown): string | null {
  const id = asRecord(asRecord(options)?.[MODULE_ID])?.damageMessageId;
  return typeof id === 'string' && id.length > 0 ? id : null;
}

function touchesHp(changes: unknown): boolean {
  const record = asRecord(changes);
  if (!record) return false;
  if (Object.keys(record).some(key => key.startsWith('system.attributes.hp.'))) return true;
  return asRecord(asRecord(record.system)?.attributes)?.hp !== undefined;
}

export function noteDamageApply(actor: unknown, options: unknown): void {
  const uuid = asRecord(actor)?.uuid;
  if (typeof uuid !== 'string') return;
  const messageId = originatingMessageId(options);
  if (messageId) pending.set(uuid, { messageId, t: Date.now() });
  else pending.delete(uuid);
}

function dropDamageApply(actor: unknown): void {
  const uuid = asRecord(actor)?.uuid;
  if (typeof uuid === 'string') pending.delete(uuid);
}

export function stampDamageOrigin(actor: unknown, changes: unknown, options: unknown): void {
  const uuid = asRecord(actor)?.uuid;
  if (typeof uuid !== 'string') return;
  const note = pending.get(uuid);
  if (!note || !touchesHp(changes)) return;
  pending.delete(uuid);
  if (Date.now() - note.t > TTL_MS) return;
  const operation = options as Record<string, unknown>;
  operation[MODULE_ID] = { ...asRecord(operation[MODULE_ID]), damageMessageId: note.messageId };
}

/** Every client needs these: any GM or player can click Apply on a damage card. */
export function installDamageOriginHooks(): void {
  Hooks.on('dnd5e.preApplyDamage', (actor: unknown, _amount: unknown, _u: unknown, o: unknown) => {
    noteDamageApply(actor, o);
  });
  Hooks.on('preUpdateActor', (actor: unknown, changes: unknown, options: unknown) => {
    stampDamageOrigin(actor, changes, options);
  });
  // An application whose update was blocked must not be credited to a later hand edit.
  Hooks.on('dnd5e.applyDamage', (actor: unknown) => {
    dropDamageApply(actor);
  });
}
