/**
 * Guards on Foundry's own way of starting a fight (I-193), so a wrong click cannot spoil a
 * surprise. Foundry's buttons keep working as they do; these only step in when something is off:
 *
 * - An empty encounter is used again instead of a second one being made (the tracker's "+" and
 *   the crossed swords on a token).
 * - **Start Combat** with nobody in the encounter does nothing and says so.
 * - Adding a hidden creature asks the GM once, before anyone rolls, whether to keep it.
 *
 * Everything here runs in the GM's browser and calls Foundry's own documents; nothing goes
 * through the AI Tool. The decisions are pure, so they are tested without Foundry.
 */
import { escapeHtml } from './ai-changes-model.js';
import { MODULE_ID } from './constants.js';
import { SUMMON_OF_FLAG } from './summons.js';

export const NOBODY_MESSAGE = 'Nobody is in this fight yet.';
const EMPTY_REUSED_MESSAGE =
  'There was already an empty encounter, so it is used again instead of making a second one.';

interface CombatLike {
  id?: string;
  active?: boolean;
  round?: number;
  combatants?: { size?: number };
  activate?(options?: Record<string, unknown>): Promise<unknown>;
  deleteEmbeddedDocuments?(type: string, ids: string[]): Promise<unknown>;
}

interface CombatantLike {
  id?: string;
  name?: string | null;
  hidden?: boolean;
  parent?: CombatLike | null;
  actor?: { type?: string; hasPlayerOwner?: boolean } | null;
  flags?: Record<string, Record<string, unknown> | undefined>;
}

/** The first encounter of those given that has nobody in it and has not started. */
export function findEmptyEncounter<T extends CombatLike>(combats: Iterable<T>): T | null {
  const empty = Array.from(combats).filter(
    c => (c.combatants?.size ?? 0) === 0 && Number(c.round ?? 0) === 0
  );
  return empty.find(c => c.active === true) ?? empty[0] ?? null;
}

/** Whether this add is a hidden creature the GM should be asked about. */
export function asksAboutHidden(combatant: unknown, options: unknown): boolean {
  const c = combatant as CombatantLike | null;
  if (c?.hidden !== true) return false;
  // A hidden player character is not the surprise this is about.
  if (c.actor?.type === 'character' && c.actor.hasPlayerOwner === true) return false;
  // Added by the summons sync, not by the GM's click.
  if (c.flags?.[MODULE_ID]?.[SUMMON_OF_FLAG] !== undefined) return false;
  const ns = (options as Record<string, Record<string, unknown> | undefined> | null)?.[MODULE_ID];
  // The GM already decided (the Fight here window), or an undo or rollback puts it back.
  if (ns?.hiddenAsked === true) return false;
  return ns?.changeMode !== 'undo' && ns?.changeMode !== 'rollback';
}

/** The dialog's words for one or more hidden creatures. */
export function hiddenQuestion(names: string[]): {
  content: string;
  takeOut: string;
  keep: string;
} {
  const who = names.map(n => `<strong>${escapeHtml(n)}</strong>`);
  const one = who.length === 1;
  const list = one ? who[0] : `${who.slice(0, -1).join(', ')} and ${who[who.length - 1]}`;
  return {
    content: `<p>${list} ${one ? 'is' : 'are'} hidden. Keep ${one ? 'it' : 'them'} in the fight?</p>`,
    takeOut: one ? 'Take it out' : 'Take them out',
    keep: one ? 'Keep it, hidden' : 'Keep them, hidden',
  };
}

interface DialogApi {
  wait(options: Record<string, unknown>): Promise<unknown>;
}

async function askAboutHidden(combat: CombatLike, added: CombatantLike[]): Promise<void> {
  const api = (foundry.applications as { api?: { DialogV2?: DialogApi } }).api;
  if (!api?.DialogV2) return;
  const words = hiddenQuestion(added.map(c => c.name || 'A creature'));
  const answer = await api.DialogV2.wait({
    window: { title: 'Hidden creature' },
    content: words.content,
    buttons: [
      { action: 'keep', label: words.keep, default: true },
      { action: 'takeOut', label: words.takeOut },
    ],
    // Closing the window keeps the creature, which is what Foundry had done already.
    rejectClose: false,
  });
  if (answer !== 'takeOut') return;
  const ids = added.map(c => c.id).filter((id): id is string => typeof id === 'string');
  const still = combat.combatants as { has?(id: string): boolean } | undefined;
  const present = ids.filter(id => still?.has?.(id) !== false);
  if (present.length > 0) await combat.deleteEmbeddedDocuments?.('Combatant', present);
}

/**
 * createCombatant: collect the hidden creatures of one click (Foundry calls the hook once per
 * creature) and ask about them in one dialog.
 */
export function createHiddenAsker(
  ask: (combat: CombatLike, added: CombatantLike[]) => Promise<void> = askAboutHidden
): (combatant: unknown, options: unknown, userId: unknown) => void {
  const waiting = new Map<CombatLike, CombatantLike[]>();
  return (combatant, options, userId): void => {
    const user = game.user as { id?: string; isGM?: boolean } | null;
    // Only the browser of the GM who added it, so one person is asked once.
    if (!user?.isGM || user.id !== userId) return;
    if (!asksAboutHidden(combatant, options)) return;
    const added = combatant as CombatantLike;
    const combat = added.parent;
    if (!combat) return;
    const queued = waiting.get(combat);
    if (queued) {
      queued.push(added);
      return;
    }
    waiting.set(combat, [added]);
    setTimeout(() => {
      const batch = waiting.get(combat) ?? [];
      waiting.delete(combat);
      void ask(combat, batch).catch(error => {
        console.warn(`[${MODULE_ID}] Could not ask about the hidden creature:`, error);
      });
    }, 0);
  };
}

const GUARDED = Symbol.for(`${MODULE_ID}.fightGuard`);

type AnyFn = (this: unknown, ...args: unknown[]) => unknown;

/** Replace `target[name]` once with what `make` builds around the original. */
function wrap(target: unknown, name: string, make: (original: AnyFn) => AnyFn): boolean {
  const holder = target as Record<string, unknown> | null | undefined;
  const original = holder?.[name];
  if (!holder || typeof original !== 'function') return false;
  if ((original as unknown as Record<symbol, unknown>)[GUARDED]) return true;
  const wrapped = make(original as AnyFn);
  (wrapped as unknown as Record<symbol, unknown>)[GUARDED] = true;
  holder[name] = wrapped;
  return true;
}

/** Start Combat on an empty encounter says so and does nothing. */
export function guardEmptyStart(combatClass: unknown): boolean {
  const proto = (combatClass as { prototype?: unknown } | undefined)?.prototype;
  return wrap(
    proto,
    'startCombat',
    original =>
      function (this: unknown, ...args: unknown[]) {
        const combat = this as CombatLike;
        if ((combat.combatants?.size ?? 0) === 0) {
          ui.notifications?.warn(NOBODY_MESSAGE);
          return Promise.resolve(combat);
        }
        return original.apply(this, args);
      }
  );
}

/** The encounters the tracker shows for the scene in view (Foundry's `game.combats.combats`). */
function sceneEncounters(): CombatLike[] {
  return (game.combats as unknown as { combats?: CombatLike[] } | undefined)?.combats ?? [];
}

interface TrackerLike {
  render(options?: Record<string, unknown>): unknown;
}

/** The tracker's "+": show the empty encounter that is there instead of making another. */
export function guardTrackerCreate(trackerClass: unknown): boolean {
  const proto = (trackerClass as { prototype?: unknown } | undefined)?.prototype;
  return wrap(
    proto,
    '_onCombatCreate',
    original =>
      function (this: unknown, ...args: unknown[]) {
        const empty = findEmptyEncounter(sceneEncounters());
        if (!empty) return original.apply(this, args);
        return (async (): Promise<void> => {
          await empty.activate?.({ render: false });
          (this as TrackerLike).render({ combat: empty });
          ui.notifications?.info(EMPTY_REUSED_MESSAGE);
        })();
      }
  );
}

/**
 * The crossed swords on a token: with no encounter in view but an empty one there (the tracker has
 * not drawn it yet), add to that one.
 */
export function guardAddTokens(tokenClass: unknown): boolean {
  return wrap(
    tokenClass,
    'createCombatants',
    original =>
      function (this: unknown, ...args: unknown[]) {
        const [tokens, options] = args as [unknown, { combat?: unknown } | undefined];
        const viewed = (game.combats as unknown as { viewed?: unknown } | undefined)?.viewed;
        const empty = options?.combat || viewed ? null : findEmptyEncounter(sceneEncounters());
        if (!empty) return original.apply(this, args);
        return original.call(this, tokens, { ...options, combat: empty });
      }
  );
}

/** Install every guard (at ready; a class that cannot be wrapped is named in the console). */
export function installFightGuards(): void {
  const config = (
    globalThis as {
      CONFIG?: {
        Combat?: { documentClass?: unknown };
        Token?: { documentClass?: unknown };
        ui?: { combat?: unknown };
      };
    }
  ).CONFIG;
  const results: Array<[string, boolean]> = [
    ['Start Combat', guardEmptyStart(config?.Combat?.documentClass)],
    ['new encounter', guardTrackerCreate(config?.ui?.combat)],
    ['adding tokens', guardAddTokens(config?.Token?.documentClass)],
  ];
  for (const [name, ok] of results) {
    if (!ok) console.warn(`[${MODULE_ID}] Could not guard ${name}: Foundry has changed it`);
  }
  const asker = createHiddenAsker();
  Hooks.on('createCombatant', (combatant: unknown, options: unknown, userId: unknown) => {
    asker(combatant, options, userId);
  });
}
