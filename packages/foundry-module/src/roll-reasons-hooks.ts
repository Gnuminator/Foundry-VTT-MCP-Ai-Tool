/**
 * The Foundry side of roll-reasons.ts (I-209): one line per reason above the formula in the roll
 * window, and the same lines under the roll's chat card. It reads documents and writes only its own
 * message flag; no roll is changed. On a roll of a creature no player owns, the lines show to the
 * GM only, because a reason can be a spoiler.
 */

import { asRecord } from '@gnuminator/shared/browser';
import { MODULE_ID } from './constants.js';
import {
  cardLines,
  collectReasons,
  conditionKeys,
  rollPaths,
  windowLines,
  type EffectInput,
  type Mode,
  type ReasonInput,
  type Reasons,
  type RollKind,
  type RollWhy,
} from './roll-reasons.js';

type Rec = Record<string, unknown>;

const AC5E_ID = 'automated-conditions-5e';
const FLAG = 'rollWhy';
const STASH = 'mcpRollWhy';

interface CardFlag {
  lines: string[];
  gmOnly: boolean;
}

interface Globals {
  CONFIG?: {
    statusEffects?: Record<string, { name?: string }>;
    DND5E?: {
      conditionEffects?: Record<string, Set<string>>;
      conditionTypes?: Record<string, { label?: string }>;
    };
  };
  game?: {
    user?: { isGM?: boolean };
    i18n?: { localize?: (key: string) => string; translations?: unknown };
  };
  Hooks?: { on: (name: string, fn: (...args: unknown[]) => void) => void };
}

const globals = (): Globals => globalThis as unknown as Globals;
const isGM = (): boolean => globals().game?.user?.isGM === true;
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** Which d20 test this roll is, from the message data dnd5e prepared, or null for other rolls. */
function rollKindOf(data: unknown, abilityId: unknown, config: Rec): RollKind | null {
  const record = asRecord(data);
  const system = asRecord(record?.system);
  const type = record?.type;
  const ability = text(abilityId) || text(system?.ability);
  if (!ability) return null;
  if (type === 'save') {
    return { type: 'save', ability, concentration: config.isConcentration === true };
  }
  if (type !== 'check') return null;
  if (text(system?.skill)) return { type: 'skill', ability, skill: text(system?.skill) };
  if (text(system?.tool)) return { type: 'tool', ability, tool: text(system?.tool) };
  return { type: 'check', ability };
}

/** Anything iterable (arrays, sets, Foundry collections) as an array. */
function listOf(value: unknown): unknown[] {
  return value && typeof value === 'object' && Symbol.iterator in value
    ? Array.from(value as Iterable<unknown>)
    : [];
}

/** The roll data dnd5e checks effect and change conditions against. */
function rollDataOf(actor: Rec, roll: RollKind): Rec {
  const getRollData = actor.getRollData as ((options: unknown) => unknown) | undefined;
  const data = { ...asRecord(getRollData?.call(actor, { roll: true })) };
  const system = asRecord(actor.system);
  const ability = asRecord(asRecord(system?.abilities)?.[roll.ability]);
  const source =
    roll.type === 'skill'
      ? asRecord(asRecord(system?.skills)?.[roll.skill ?? ''])
      : roll.type === 'tool'
        ? asRecord(asRecord(system?.tools)?.[roll.tool ?? ''])
        : asRecord(ability?.[roll.type]);
  const multiplier = Number(asRecord(source?.prof)?.multiplier ?? 0);
  data.roll = {
    ...asRecord(data.roll),
    ability: roll.ability,
    type: roll.type === 'skill' || roll.type === 'tool' ? roll.type : 'ability',
    proficient: multiplier >= 1,
    ...(roll.skill ? { skill: roll.skill } : {}),
    ...(roll.tool ? { tool: roll.tool } : {}),
  };
  return data;
}

/** True unless these conditions (dnd5e's condition field) fail for the roll. */
function holds(conditions: unknown, data: unknown): boolean {
  const check = asRecord(conditions)?.check as ((data: unknown) => boolean) | undefined;
  return check?.call(conditions, data) !== false;
}

function effectsOf(actor: Rec, roll: RollKind): EffectInput[] {
  const rollData = rollDataOf(actor, roll);
  const applicable = actor.allApplicableEffects as (() => Iterable<unknown>) | undefined;
  const effects: EffectInput[] = [];
  for (const raw of applicable ? applicable.call(actor) : []) {
    const effect = asRecord(raw);
    if (!effect || effect.active === false) continue;
    const system = asRecord(effect.system);
    const ruleData = effect.getRuleConditionData as ((data: unknown) => unknown) | undefined;
    const data = ruleData?.call(effect, rollData) ?? rollData;
    if (!holds(system?.conditions, data)) continue;
    effects.push({
      name: text(effect.name),
      changes: listOf(system?.changes ?? effect.changes)
        .map(entry => asRecord(entry) ?? {})
        .filter(change => holds(change.conditions, data))
        .map(change => ({
          key: String(change.key),
          type: (text(change.type) || 'add').replace(/^dnd5e\./, ''),
          value: String(change.value),
        })),
    });
  }
  return effects;
}

/** The names of the conditions that dnd5e applies in code for this roll. */
function conditionsOf(actor: Rec, roll: RollKind): ReasonInput['conditions'] {
  const config = globals().CONFIG;
  const statuses = actor.statuses as Set<string> | undefined;
  const attributes = asRecord(asRecord(actor.system)?.attributes);
  const exhaustionLevel = Number(attributes?.exhaustion ?? 0);
  const found: ReasonInput['conditions'] = [];
  const affected = actor.hasConditionEffect as ((key: string) => boolean) | undefined;
  const immune = asRecord(asRecord(asRecord(actor.system)?.traits)?.ci)?.value as
    | Set<string>
    | undefined;
  for (const key of conditionKeys(roll)) {
    // dnd5e's own test: immunities, and dodging while unable to move, do not count.
    if (affected && !affected.call(actor, key)) continue;
    for (const status of config?.DND5E?.conditionEffects?.[key] ?? []) {
      const exhaustion = /^exhaustion-(\d+)$/.exec(status);
      const id = exhaustion ? 'exhaustion' : status;
      if (immune?.has(id)) continue;
      const active = exhaustion
        ? exhaustionLevel >= Number(exhaustion[1])
        : (statuses?.has(status) ?? false);
      if (!active) continue;
      const label = config?.statusEffects?.[id]?.name ?? config?.DND5E?.conditionTypes?.[id]?.label;
      const name = label ? (globals().game?.i18n?.localize?.(label) ?? label) : id;
      found.push({ effect: key, name });
    }
  }
  return found;
}

function inputFor(actor: Rec, roll: RollKind, ac5e: unknown): ReasonInput {
  const source = asRecord(asRecord(actor._source)?.system);
  const sheetModes: Record<string, number> = {};
  for (const path of rollPaths(roll)) {
    const value = [...path.split('.'), 'mode'].reduce<unknown>(
      (node, part) => asRecord(node)?.[part],
      source
    );
    if (typeof value === 'number' && value) sheetModes[`system.${path}.mode`] = value;
  }
  const ac = asRecord(asRecord(asRecord(actor.system)?.attributes)?.ac);
  const armor = asRecord(ac?.equippedArmor);
  const properties = asRecord(armor?.system)?.properties as Set<string> | undefined;
  // The lookup AC5e makes its labels with: dnd5e's translations first.
  const localize = (key: string): string => {
    const i18n = globals().game?.i18n;
    const dnd5e = asRecord(asRecord(i18n?.translations)?.DND5E)?.[key];
    return text(dnd5e) || (i18n?.localize?.(key) ?? key);
  };
  return {
    roll,
    effects: effectsOf(actor, roll),
    sheetModes,
    conditions: conditionsOf(actor, roll),
    stealthArmor: properties?.has('stealthDisadvantage') ? text(armor?.name) : undefined,
    ac5e,
    labels: {
      systemMode: localize('AC5E.SystemMode'),
      stealthArmor: localize('ItemEquipmentStealthDisav'),
    },
  };
}

function ac5eOf(config: Rec, roll: Rec): unknown {
  const first = asRecord(listOf(config.rolls)[0]);
  return (
    asRecord(config.options)?.[AC5E_ID] ??
    config[AC5E_ID] ??
    asRecord(roll.options)?.[AC5E_ID] ??
    asRecord(first?.options)?.[AC5E_ID]
  );
}

function reasonsFor(actor: Rec, config: Rec, roll: Rec, kind: RollKind): Reasons {
  return collectReasons(inputFor(actor, kind, ac5eOf(config, roll)));
}

/** The GM owns it: no player owner. */
function isGmCreature(actor: Rec): boolean {
  return actor.hasPlayerOwner !== true;
}

/** Which button the window lit. */
function litButton(app: Rec, config: Rec, element: HTMLElement): Mode {
  const action =
    asRecord(config.options)?.defaultButton ??
    asRecord(app.options)?.defaultButton ??
    element.querySelector<HTMLElement>('button[data-action][autofocus]')?.dataset.action;
  return action === 'advantage' ? 1 : action === 'disadvantage' ? -1 : 0;
}

function lineBlock(lines: string[], extra: string): HTMLElement {
  const block = document.createElement('div');
  block.className = `mcp-roll-why ${extra}`;
  for (const content of lines) {
    const line = document.createElement('p');
    line.textContent = content;
    block.append(line);
  }
  return block;
}

function decorateWindow(app: Rec): void {
  const element = app.element as HTMLElement | undefined;
  const config = asRecord(app.config);
  const actor = asRecord(config?.subject);
  if (!element?.isConnected || !config || !actor) return;
  const roll = asRecord(listOf(app.rolls)[0]);
  const kind = rollKindOf(asRecord(app.message)?.data, asRecord(roll?.data)?.abilityId, config);
  if (!roll || !kind) return;
  const why: RollWhy = {
    reasons: reasonsFor(actor, config, roll, kind),
    lit: litButton(app, config, element),
  };
  config[STASH] = why;
  element.querySelectorAll('.mcp-roll-why').forEach(node => node.remove());
  if ((isGmCreature(actor) || why.reasons.fromOpponent) && !isGM()) return;
  const lines = windowLines(why, text(roll.formula));
  const formulas = element.querySelector('[data-application-part="formulas"]');
  if (lines.length && formulas) formulas.prepend(lineBlock(lines, 'mcp-roll-why-window'));
}

/** After the roll is configured (with or without the window): put the card lines on the message. */
function flagRollMessage(rolls: unknown, config: unknown, message: unknown): void {
  const roll = asRecord(listOf(rolls)[0]);
  const process = asRecord(config);
  const actor = asRecord(process?.subject);
  const target = asRecord(message);
  if (!roll || !process || !actor || !target) return;
  const data = asRecord(target.data) ?? {};
  const kind = rollKindOf(data, asRecord(roll.data)?.abilityId, process);
  if (!kind) return;
  const why = (process[STASH] as RollWhy | undefined) ?? {
    reasons: reasonsFor(actor, process, roll, kind),
    lit: null,
  };
  const mode = asRecord(roll.options)?.advantageMode;
  const chosen: Mode = mode === 1 || mode === -1 ? mode : 0;
  const lines = cardLines(why, chosen, text(roll.formula));
  if (!lines.length) return;
  const flag: CardFlag = { lines, gmOnly: isGmCreature(actor) || why.reasons.fromOpponent };
  // `data` is expanded before the message is created, so a nested flag is safe here.
  const flags = asRecord(data.flags) ?? {};
  data.flags = { ...flags, [MODULE_ID]: { ...asRecord(flags[MODULE_ID]), [FLAG]: flag } };
  target.data = data;
}

function decorateRollCard(message: unknown, html: HTMLElement): void {
  const record = asRecord(message);
  const flag = asRecord(asRecord(record?.flags)?.[MODULE_ID])?.[FLAG] as CardFlag | undefined;
  if (!record || !flag?.lines?.length) return;
  if (flag.gmOnly && !isGM()) return;
  if (record.isContentVisible === false) return;
  if (html.querySelector('.mcp-roll-why')) return;
  const rolls = html.querySelectorAll('.dice-roll');
  const block = lineBlock(flag.lines, 'mcp-roll-why-card');
  const last = rolls[rolls.length - 1];
  if (last) last.after(block);
  else html.querySelector('.message-content')?.append(block);
}

export function installRollReasons(): void {
  const hooks = globals().Hooks;
  const safely = (what: string, run: () => void): void => {
    try {
      run();
    } catch (error) {
      console.warn(`[${MODULE_ID}] Roll reason ${what} failed:`, error);
    }
  };
  // After other modules (Automated Conditions 5e) have settled the dialog.
  hooks?.on('renderD20RollConfigurationDialog', app => {
    setTimeout(() => safely('window line', () => decorateWindow(app as Rec)), 0);
  });
  hooks?.on('dnd5e.postRollConfiguration', (rolls, config, _dialog, message) => {
    safely('card flag', () => flagRollMessage(rolls, config, message));
  });
  hooks?.on('dnd5e.renderChatMessage', (message, html) => {
    safely('card line', () => decorateRollCard(message, html as HTMLElement));
  });
}
