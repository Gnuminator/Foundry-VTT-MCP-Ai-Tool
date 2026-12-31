/**
 * The strip's Ready (I-206): on your own turn, with the action unused, pick one of your weapon
 * attacks or cantrips and a trigger. The table gets a chat line, your token a gold hourglass, and
 * while the others act the strip offers "Now! Attack" (the normal attack window, counted as your
 * reaction) and "Let it go".
 *
 * The readied attack lives in a flag on that hourglass effect, so every client of the owner reads
 * the same thing and it survives a reload. `spent-actions.ts` reads the two message flags written
 * here (the chat line spends the action, the Now! card the reaction).
 */
import { escapeHtml } from './ai-changes-model.js';
import { MODULE_ID } from './constants.js';
import { canAct } from './my-turn-strip-model.js';
import { trackUsage } from './usage-recorder.js';

interface DialogApi {
  wait(options: Record<string, unknown>): Promise<unknown>;
}

const EFFECT_ICON = `modules/${MODULE_ID}/styles/ready-hourglass.svg`;

const READY_TRIGGERS = [
  'something comes within my reach',
  'something comes through the door',
  'someone attacks a friend',
];

interface Readied {
  itemName: string;
  activityUuid: string;
  trigger: string;
  combatId: string;
  round: number;
}

interface ActivityLike {
  uuid?: string;
  type?: string;
  use?: (usage: object, dialog: object, message: object) => Promise<unknown>;
}

interface ItemLike {
  name?: string;
  type?: string;
  system?: {
    level?: number;
    equipped?: boolean;
    activities?: { values(): Iterable<ActivityLike> };
  };
}

interface EffectLike {
  id?: string | null;
  flags?: Record<string, { ready?: Readied } | undefined>;
}

export interface ReadyActor {
  id?: string | null;
  /** Differs between unlinked tokens of one actor, which share the id. */
  uuid?: string;
  name?: string;
  isOwner?: boolean;
  items?: Iterable<ItemLike>;
  effects?: Iterable<EffectLike>;
  createEmbeddedDocuments?: (type: string, data: object[]) => Promise<unknown>;
  deleteEmbeddedDocuments?: (type: string, ids: string[]) => Promise<unknown>;
  testUserPermission?: (user: unknown, level: string) => boolean;
}

interface CombatLike {
  id?: string | null;
  started?: boolean;
  round?: number;
  combatant?: { actor?: ReadyActor | null } | null;
  combatants?: Iterable<{ name?: string; actor?: ReadyActor | null }>;
}

export interface ReadyOption {
  name: string;
  activity: ActivityLike & { uuid: string };
  equipped: boolean;
}

/** The actor's readied attack with its hourglass, or null. */
export function readiedOf(actor: ReadyActor | null | undefined): {
  effectId: string;
  data: Readied;
} | null {
  for (const effect of actor?.effects ?? []) {
    const data = effect.flags?.[MODULE_ID]?.ready;
    if (data && effect.id) return { effectId: effect.id, data };
  }
  return null;
}

/** Weapon attacks (equipped first) and cantrips that attack or ask a save. No levelled spells. */
export function readyOptions(actor: ReadyActor): ReadyOption[] {
  const options: ReadyOption[] = [];
  for (const item of actor.items ?? []) {
    const weapon = item.type === 'weapon';
    const cantrip = item.type === 'spell' && item.system?.level === 0;
    if (!weapon && !cantrip) continue;
    const activity = Array.from(item.system?.activities?.values() ?? []).find(
      a => a.uuid && (a.type === 'attack' || (cantrip && a.type === 'save'))
    );
    if (!activity?.uuid) continue;
    options.push({
      name: item.name ?? 'Attack',
      activity: activity as ActivityLike & { uuid: string },
      equipped: cantrip || item.system?.equipped === true,
    });
  }
  return options.sort((a, b) => Number(b.equipped) - Number(a.equipped));
}

/** "when the door opens" -> "the door opens": the line always starts with its own "when". */
export const triggerText = (raw: string): string =>
  raw
    .trim()
    .replace(/^when\s+/i, '')
    .replace(/[.!]+$/, '');

const actorKey = (actor: ReadyActor | null | undefined): string | undefined =>
  actor?.uuid ?? actor?.id ?? undefined;

/** Deletes on their way, so two quick combat updates do not delete the same hourglass twice. */
const dropping = new Set<string>();
/** Actors with a Now! attack or a Ready window in progress: a second click does nothing. */
const attacking = new Set<string>();
const asking = new Set<string>();

async function dropEffect(actor: ReadyActor, effectId: string): Promise<void> {
  if (dropping.has(effectId)) return;
  dropping.add(effectId);
  try {
    await actor.deleteEmbeddedDocuments?.('ActiveEffect', [effectId]);
  } catch (error) {
    // Already gone (the GM's client cleaned it up first): nothing left to do.
    console.warn(`[${MODULE_ID}] Ready hourglass already gone:`, error);
  } finally {
    dropping.delete(effectId);
  }
}

/** Chat line, hourglass, and the action counted as used. */
export async function readyIt(
  actor: ReadyActor,
  option: ReadyOption,
  rawTrigger: string,
  combat: CombatLike
): Promise<void> {
  const trigger = triggerText(rawTrigger);
  if (!trigger || !combat.id) return;
  const data: Readied = {
    itemName: option.name,
    activityUuid: option.activity.uuid,
    trigger,
    combatId: combat.id,
    round: combat.round ?? 0,
  };
  await actor.createEmbeddedDocuments?.('ActiveEffect', [
    {
      name: `Ready: ${option.name}`,
      img: EFFECT_ICON,
      description: `When ${escapeHtml(trigger)}.`,
      // ActiveEffect show icon "always", so the hourglass is on the token for everyone.
      showIcon:
        (CONST as { ACTIVE_EFFECT_SHOW_ICON?: { ALWAYS?: number } }).ACTIVE_EFFECT_SHOW_ICON
          ?.ALWAYS ?? 2,
      flags: { [MODULE_ID]: { ready: data } },
    },
  ]);
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor: actor as never }),
    content:
      `<p><strong>${escapeHtml(actor.name)} readies ${escapeHtml(option.name)}</strong><br>` +
      `When ${escapeHtml(trigger)}.</p>`,
    flags: {
      [MODULE_ID]: {
        readyUse: { actorId: actor.id, item: `Ready: ${option.name}`, activation: 'action' },
      },
    },
  });
  trackUsage('action', 'module.turn-strip.ready');
}

/** The normal attack window; the usage card is marked as the reaction. */
export async function attackNow(actor: ReadyActor): Promise<void> {
  const readied = readiedOf(actor);
  const id = actor.id ?? '';
  if (!readied || attacking.has(id)) return;
  attacking.add(id);
  try {
    const activity = (await fromUuid(readied.data.activityUuid)) as ActivityLike | null;
    if (!activity?.use) {
      ui.notifications?.warn(`AI Tool: ${readied.data.itemName} is no longer on this character.`);
      await dropEffect(actor, readied.effectId);
      return;
    }
    trackUsage('action', 'module.turn-strip.ready-now');
    const result = await activity.use(
      {},
      {},
      { data: { flags: { [MODULE_ID]: { readyReaction: true } } } }
    );
    // A closed use window uses nothing, so the attack stays readied.
    if (result) await dropEffect(actor, readied.effectId);
  } finally {
    attacking.delete(id);
  }
}

async function letGo(actor: ReadyActor): Promise<void> {
  const readied = readiedOf(actor);
  if (!readied) return;
  trackUsage('action', 'module.turn-strip.ready-let-go');
  await dropEffect(actor, readied.effectId);
}

/** The window behind the strip's Ready button. One at a time per character. */
export async function openReadyDialog(actor: ReadyActor, combat: CombatLike): Promise<void> {
  const id = actor.id ?? '';
  if (asking.has(id)) return;
  asking.add(id);
  try {
    await askReady(actor, combat);
  } finally {
    asking.delete(id);
  }
}

/** The fight may have moved on while the window was open. */
function stillMyTurn(actor: ReadyActor, combat: CombatLike): boolean {
  const now = combat.id ? (game.combats?.get(combat.id) as CombatLike | undefined) : undefined;
  return Boolean(now?.started) && now?.combatant?.actor?.id === actor.id;
}

async function askReady(actor: ReadyActor, combat: CombatLike): Promise<void> {
  const options = readyOptions(actor);
  if (!options.length) {
    ui.notifications?.warn('AI Tool: no weapon attack or cantrip to ready.');
    return;
  }
  const api = (foundry.applications as { api?: { DialogV2?: DialogApi } }).api;
  if (!api?.DialogV2) return;
  const attacks = options
    .map((o, i) => `<option value="${i}">${escapeHtml(o.name)}</option>`)
    .join('');
  const lines = READY_TRIGGERS.map(
    t => `<button type="button" data-line="${escapeHtml(t)}">${escapeHtml(t)}</button>`
  ).join('');
  const content = [
    '<p>One attack, also if you normally make two. It uses your reaction.',
    'Levelled spells are not offered: the slot is spent at once and they need Concentration.</p>',
    `<div class="form-group"><label>Attack</label><select name="attack">${attacks}</select></div>`,
    '<div class="form-group"><label>when</label>',
    '<input type="text" name="trigger" autocomplete="off"></div>',
    `<div class="mcp-ready-lines">${lines}</div>`,
  ].join(' ');
  const chosen = (await api.DialogV2.wait({
    window: { title: 'Ready' },
    position: { width: 420 },
    content,
    rejectClose: false,
    render: (_event: unknown, dialog: { element: HTMLElement }): void => {
      const input = dialog.element.querySelector<HTMLInputElement>('input[name="trigger"]');
      for (const line of dialog.element.querySelectorAll<HTMLButtonElement>('[data-line]')) {
        line.addEventListener('click', () => {
          if (input) input.value = line.dataset.line ?? '';
        });
      }
    },
    buttons: [
      {
        action: 'ready',
        label: 'Ready it',
        default: true,
        callback: (_event: unknown, button: { form: HTMLFormElement }): object => {
          const data = new FormData(button.form);
          const field = (name: string): string => {
            const value = data.get(name);
            return typeof value === 'string' ? value : '';
          };
          return { attack: field('attack'), trigger: field('trigger') };
        },
      },
    ],
  })) as { attack: string; trigger: string } | null;
  const option = chosen ? options[Number(chosen.attack)] : undefined;
  if (!chosen || !option) return;
  if (!triggerText(chosen.trigger)) {
    ui.notifications?.warn('AI Tool: say when you attack. Nothing was readied.');
    return;
  }
  if (readiedOf(actor) || !stillMyTurn(actor, combat)) {
    ui.notifications?.warn('AI Tool: your turn has passed. Nothing was readied.');
    return;
  }
  await readyIt(actor, option, chosen.trigger, combat);
}

/** Owned characters in this fight that are holding an attack. */
export function readiedActors(
  combat: CombatLike | null | undefined
): Array<{ actor: ReadyActor; name: string; data: Readied }> {
  if (!combat?.started) return [];
  const found = new Map<string, { actor: ReadyActor; name: string; data: Readied }>();
  for (const combatant of combat.combatants ?? []) {
    const actor = combatant.actor;
    const key = actorKey(actor);
    if (!actor || !key || !actor.isOwner) continue;
    const readied = readiedOf(actor);
    if (!readied || readied.data.combatId !== combat.id) continue;
    found.set(key, { actor, name: combatant.name ?? actor.name ?? '', data: readied.data });
  }
  return [...found.values()];
}

/**
 * Drop what is over: the owner's next turn has started, or its fight is gone. The owner's client
 * does it; the active GM's client only for an owner who is not logged in.
 */
export async function expireReady(
  actors: Iterable<ReadyActor>,
  combats: Iterable<CombatLike>
): Promise<void> {
  const running = new Map<string, CombatLike>();
  for (const combat of combats) if (combat.id) running.set(combat.id, combat);
  for (const actor of actors) {
    const readied = readiedOf(actor);
    if (!readied || !mayExpire(actor)) continue;
    const combat = running.get(readied.data.combatId);
    const myTurnAgain =
      actorKey(combat?.combatant?.actor) === actorKey(actor) &&
      (combat?.round ?? 0) > readied.data.round;
    if (!combat || myTurnAgain) await dropEffect(actor, readied.effectId);
  }
}

function mayExpire(actor: ReadyActor): boolean {
  const user = game.user;
  if (!user) return false;
  if (!user.isGM) return actor.isOwner === true;
  if (game.users?.activeGM?.id !== user.id) return false;
  return !Array.from(game.users as Iterable<{ active?: boolean; isGM?: boolean }>).some(
    u => u.active && !u.isGM && actor.testUserPermission?.(u, 'OWNER')
  );
}

/** Every client: the hourglass leaves with the owner's next turn and with the fight. */
export function installReadyExpiry(): void {
  const list = <T>(value: unknown): T[] =>
    typeof (value as { [Symbol.iterator]?: unknown } | null | undefined)?.[Symbol.iterator] ===
    'function'
      ? Array.from(value as Iterable<T>)
      : [];
  // A deleted fight is already out of game.combats, so its combatants come from the hook.
  const expire = (deleted?: CombatLike): void => {
    const combats = list<CombatLike>(game.combats).filter(c => !deleted || c.id !== deleted.id);
    const actors = new Map<string, ReadyActor>();
    const add = (actor: ReadyActor | null | undefined): void => {
      const key = actorKey(actor);
      if (actor && key) actors.set(key, actor);
    };
    for (const actor of list<ReadyActor>(game.actors)) add(actor);
    for (const combat of deleted ? [...combats, deleted] : combats) {
      for (const c of list<{ actor?: ReadyActor | null }>(combat.combatants)) add(c.actor);
    }
    expireReady(actors.values(), combats).catch(error => {
      console.warn(`[${MODULE_ID}] Ready could not clean up:`, error);
    });
  };
  Hooks.on('updateCombat', () => expire());
  Hooks.on('deleteCombat', (combat: unknown) => expire(combat as CombatLike));
  expire();
}

function element(tag: 'div' | 'span', className: string, value = ''): HTMLElement {
  const el = document.createElement(tag);
  el.className = className;
  if (value) el.textContent = value;
  return el;
}

function button(label: string, className: string, onClick: () => void): HTMLButtonElement {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = `mcp-turn-strip-button ${className}`.trim();
  el.textContent = label;
  el.addEventListener('click', onClick);
  return el;
}

const report = (error: unknown): void => {
  console.warn(`[${MODULE_ID}] Ready failed:`, error);
};

/**
 * One row per readied character. "Now! Attack" is for the others' turns and needs the reaction.
 */
export function readyRows(
  combat: CombatLike | null | undefined,
  reactionSpent: (actorId: string) => boolean
): HTMLElement[] {
  return readiedActors(combat).map(({ actor, name, data }) => {
    const row = element('div', 'mcp-turn-ready');
    const own = combat?.combatant?.actor?.id === actor.id;
    const who = readiedActors(combat).length > 1 ? `${name}: ` : '';
    row.append(
      element(
        'span',
        'mcp-turn-strip-title',
        `${who}${data.itemName} is ready. When ${data.trigger}`
      )
    );
    if (!own) {
      const now = button('Now! Attack', 'mcp-turn-strip-primary mcp-turn-ready-now', () => {
        attackNow(actor).catch(report);
      });
      if (actor.id && reactionSpent(actor.id)) {
        now.disabled = true;
        now.title = 'Your reaction is used';
      } else if (!canAct(actor)) {
        now.disabled = true;
        now.title = 'You cannot take reactions now';
      }
      row.append(now);
    }
    row.append(button('Let it go', '', () => void letGo(actor).catch(report)));
    return row;
  });
}
