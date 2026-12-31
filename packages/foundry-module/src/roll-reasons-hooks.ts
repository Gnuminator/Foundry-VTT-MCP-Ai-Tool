/**
 * The Foundry side of roll-reasons.ts (I-209): one line per reason above the formula in the roll
 * window, and the same lines under the roll's chat card. It reads documents and writes only its own
 * message flag; no roll is changed. On a roll of a creature no player owns, the lines show to the
 * GM only, because a reason can be a spoiler.
 */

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

const AC5E_ID = 'automated-conditions-5e';
const FLAG = 'rollWhy';
const STASH = 'mcpRollWhy';

interface CardFlag {
  lines: string[];
  gmOnly: boolean;
}

// Foundry documents and dnd5e's dialog are untyped here.
/* eslint-disable @typescript-eslint/no-explicit-any */

/** Which d20 test this roll is, from the message data dnd5e prepared, or null for other rolls. */
export function rollKindOf(data: any, abilityId?: string): RollKind | null {
  const type = data?.type;
  const system = data?.system ?? {};
  const ability = abilityId ?? system.ability;
  if (typeof ability !== 'string' || !ability) return null;
  if (type === 'save') return { type: 'save', ability };
  if (type !== 'check') return null;
  if (system.skill) return { type: 'skill', ability, skill: system.skill };
  if (system.tool) return { type: 'tool', ability, tool: system.tool };
  return { type: 'check', ability };
}

function effectsOf(actor: any): EffectInput[] {
  const rollData = actor.getRollData?.() ?? {};
  const effects: EffectInput[] = [];
  for (const effect of actor.allApplicableEffects?.() ?? []) {
    if (effect.active === false) continue;
    if (effect.system?.conditions?.check?.(rollData) === false) continue;
    const changes = effect.system?.changes ?? effect.changes ?? [];
    effects.push({
      name: effect.name,
      changes: Array.from(changes as any[], c => ({
        key: String(c.key),
        type: String(c.type ?? 'add').replace(/^dnd5e\./, ''),
        value: String(c.value),
      })),
    });
  }
  return effects;
}

/** The names of the conditions that dnd5e applies in code for this roll. */
function conditionsOf(actor: any, roll: RollKind): ReasonInput['conditions'] {
  const config = (globalThis as any).CONFIG;
  const found: ReasonInput['conditions'] = [];
  for (const key of conditionKeys(roll)) {
    for (const status of config?.DND5E?.conditionEffects?.[key] ?? []) {
      const exhaustion = /^exhaustion-(\d+)$/.exec(status);
      const id = exhaustion ? 'exhaustion' : status;
      const active = exhaustion
        ? (actor.system?.attributes?.exhaustion ?? 0) >= Number(exhaustion[1])
        : actor.statuses?.has(status);
      if (!active) continue;
      const label = config.statusEffects?.[id]?.name ?? config.DND5E.conditionTypes?.[id]?.label;
      found.push({ effect: key, name: label ? (game as any).i18n.localize(label) : id });
    }
  }
  return found;
}

function inputFor(actor: any, roll: RollKind, ac5e: unknown): ReasonInput {
  const sheetModes: Record<string, number> = {};
  for (const path of rollPaths(roll)) {
    const value = (foundry as any).utils.getProperty(actor._source?.system ?? {}, `${path}.mode`);
    if (value) sheetModes[`system.${path}.mode`] = value;
  }
  const armor = actor.system?.attributes?.ac?.equippedArmor;
  return {
    roll,
    effects: effectsOf(actor),
    sheetModes,
    conditions: conditionsOf(actor, roll),
    stealthArmor: armor?.system?.properties?.has('stealthDisadvantage') ? armor.name : undefined,
    ac5e,
  };
}

function ac5eOf(config: any, roll: any): unknown {
  return (
    config?.options?.[AC5E_ID] ??
    config?.[AC5E_ID] ??
    roll?.options?.[AC5E_ID] ??
    config?.rolls?.[0]?.options?.[AC5E_ID]
  );
}

function reasonsFor(config: any, roll: any, kind: RollKind): Reasons {
  return collectReasons(inputFor(config.subject, kind, ac5eOf(config, roll)));
}

/** The GM owns it: no player owner. */
function isGmCreature(actor: any): boolean {
  return actor?.hasPlayerOwner !== true;
}

/** Which button the window lit. */
function litButton(app: any, element: HTMLElement): Mode {
  const action =
    app.config?.options?.defaultButton ??
    app.options?.defaultButton ??
    element.querySelector<HTMLElement>('button[data-action][autofocus]')?.dataset.action;
  return action === 'advantage' ? 1 : action === 'disadvantage' ? -1 : 0;
}

function lineBlock(lines: string[], extra: string): HTMLElement {
  const block = document.createElement('div');
  block.className = `mcp-roll-why ${extra}`;
  for (const text of lines) {
    const line = document.createElement('p');
    line.textContent = text;
    block.append(line);
  }
  return block;
}

function decorateWindow(app: any): void {
  const element: HTMLElement | undefined = app.element;
  const config = app.config;
  if (!element?.isConnected || !config?.subject) return;
  const roll = app.rolls?.[0];
  const kind = rollKindOf(app.message?.data, roll?.data?.abilityId);
  if (!kind) return;
  const why: RollWhy = { reasons: reasonsFor(config, roll, kind), lit: litButton(app, element) };
  config[STASH] = why;
  element.querySelectorAll('.mcp-roll-why').forEach(node => node.remove());
  if (isGmCreature(config.subject) && !(game as any).user?.isGM) return;
  const lines = windowLines(why, roll?.formula ?? '');
  const formulas = element.querySelector('[data-application-part="formulas"]');
  if (lines.length && formulas) formulas.prepend(lineBlock(lines, 'mcp-roll-why-window'));
}

/** After the roll is configured (with or without the window): put the card lines on the message. */
export function flagRollMessage(rolls: any[], config: any, message: any): void {
  const roll = rolls?.[0];
  if (!roll || !config?.subject || !message) return;
  const kind = rollKindOf(message.data, roll.data?.abilityId);
  if (!kind) return;
  const why: RollWhy = config[STASH] ?? {
    reasons: reasonsFor(config, roll, kind),
    lit: null,
  };
  const chosen = (roll.options?.advantageMode ?? 0) as Mode;
  const lines = cardLines(why, chosen, roll.formula ?? '');
  if (!lines.length) return;
  const flag: CardFlag = { lines, gmOnly: isGmCreature(config.subject) };
  message.data ??= {};
  (foundry as any).utils.setProperty(message.data, `flags.${MODULE_ID}.${FLAG}`, flag);
}

export function decorateRollCard(message: any, html: HTMLElement): void {
  const flag = message?.flags?.[MODULE_ID]?.[FLAG] as CardFlag | undefined;
  if (!flag?.lines?.length) return;
  if (flag.gmOnly && !(game as any).user?.isGM) return;
  if (message.isContentVisible === false) return;
  if (html.querySelector('.mcp-roll-why')) return;
  const rolls = html.querySelectorAll('.dice-roll');
  const block = lineBlock(flag.lines, 'mcp-roll-why-card');
  const last = rolls[rolls.length - 1];
  if (last) last.after(block);
  else html.querySelector('.message-content')?.append(block);
}

export function installRollReasons(): void {
  const hooks = Hooks as any;
  const safely = (what: string, run: () => void): void => {
    try {
      run();
    } catch (error) {
      console.warn(`[${MODULE_ID}] Roll reason ${what} failed:`, error);
    }
  };
  // After other modules (Automated Conditions 5e) have settled the dialog.
  hooks.on('renderD20RollConfigurationDialog', (app: any) => {
    setTimeout(() => safely('window line', () => decorateWindow(app)), 0);
  });
  hooks.on(
    'dnd5e.postRollConfiguration',
    (rolls: any[], config: any, _dialog: unknown, message: any) => {
      safely('card flag', () => flagRollMessage(rolls, config, message));
    }
  );
  hooks.on('dnd5e.renderChatMessage', (message: unknown, html: HTMLElement) => {
    safely('card line', () => decorateRollCard(message, html));
  });
}
