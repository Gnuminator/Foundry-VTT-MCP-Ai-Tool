/**
 * Why a save, ability check or skill check has advantage, disadvantage or a bonus die (I-209).
 * dnd5e keeps only counts, so the names are collected again here from the sheet's effects, the
 * conditions and armor dnd5e applies in code, and Automated Conditions 5e's own lists.
 *
 * It only explains. A reason line is shown only when the reasons add up to what the window lights
 * (and a bonus die only when the formula holds it), so the line never claims what the dice do not.
 * Pure: the Foundry side (roll-reasons-hooks.ts) turns documents into these plain shapes.
 */

export type Mode = -1 | 0 | 1;

export interface RollKind {
  type: 'save' | 'check' | 'skill' | 'tool';
  ability: string;
  skill?: string;
  tool?: string;
  /** A concentration save also reads its own mode keys (War Caster). */
  concentration?: boolean;
}

export interface EffectChange {
  key: string;
  type: string;
  value: string;
}

export interface EffectInput {
  name: string;
  changes: EffectChange[];
}

export interface ReasonInput {
  roll: RollKind;
  /** Active effects on the actor and its items (not disabled or suppressed). */
  effects: EffectInput[];
  /** A sheet-side advantage mode set by hand, keyed like the effect change keys. */
  sheetModes: Record<string, number>;
  /** Conditions that dnd5e applies in code: the `CONFIG.DND5E.conditionEffects` key and its name. */
  conditions: { effect: string; name: string }[];
  /** Equipped armor with the stealth disadvantage property. */
  stealthArmor?: string | undefined;
  /** Automated Conditions 5e's config for this roll, as stored on the roll. */
  ac5e?: unknown;
  /** AC5e's own "System mode" label and dnd5e's armor property name, in the client's language. */
  labels?: { systemMode: string; stealthArmor: string };
}

export interface Reasons {
  adv: string[];
  dis: string[];
  bonus: { die: string; name: string }[];
  /** A reason came from the other side of the roll, so it may not be shown to players. */
  fromOpponent: boolean;
}

const ENGLISH_LABELS = { systemMode: 'System mode', stealthArmor: 'Imposes Stealth Disadvantage' };

export interface RollWhy {
  reasons: Reasons;
  /** The button the window lit, or null when there was no window. */
  lit: Mode | null;
}

const PHYSICAL = new Set(['str', 'dex', 'con']);

/** The roll paths whose `mode` and `bonus` keys apply to this roll. */
export function rollPaths({ type, ability, skill, tool, concentration }: RollKind): string[] {
  if (type === 'save') {
    const save = [`abilities.${ability}.save.roll`, 'rolls.ability.save'];
    if (concentration) save.push('attributes.concentration.roll');
    return save;
  }
  const paths = [`abilities.${ability}.check.roll`, 'rolls.ability.check'];
  if (type === 'skill' && skill) paths.push('rolls.ability.skill', `skills.${skill}.roll`);
  if (type === 'tool' && tool) paths.push('rolls.ability.tool', `tools.${tool}.roll`);
  return paths;
}

function bonusKeys(roll: RollKind): Set<string> {
  const keys = rollPaths(roll).map(p => `system.${p}.bonus`);
  const { type, ability, skill, tool } = roll;
  if (type === 'save') {
    keys.push('system.bonuses.abilities.save', `system.abilities.${ability}.bonuses.save`);
  } else {
    keys.push('system.bonuses.abilities.check', `system.abilities.${ability}.bonuses.check`);
    if (type === 'skill' && skill) {
      keys.push('system.bonuses.abilities.skill', `system.skills.${skill}.bonuses.check`);
    }
    if (type === 'tool' && tool) keys.push(`system.tools.${tool}.bonuses.check`);
  }
  return new Set(keys);
}

function changeMode(change: EffectChange): Mode {
  const value = String(change.value).trim().replace(/^\+/, '');
  if (value !== '1' && value !== '-1') return 0;
  const mode = Number(value) as Mode;
  if (change.type === 'upgrade') return mode === 1 ? 1 : 0;
  if (change.type === 'downgrade') return mode === -1 ? -1 : 0;
  return mode;
}

/** "+1d4" or "-1d4" for a plain die bonus, else null (flat bonuses are not explained). */
export function dieOf(value: string): string | null {
  const match = /^\s*([+-])?\s*(\d*)d(\d+)\s*$/i.exec(value);
  if (!match) return null;
  return `${match[1] === '-' ? '-' : '+'}${match[2] || '1'}d${match[3]}`;
}

const CONDITION_EFFECTS: Record<string, { mode: Mode; applies: (roll: RollKind) => boolean }> = {
  abilitySaveDisadvantage: { mode: -1, applies: r => r.type === 'save' },
  physicalSaveDisadvantage: {
    mode: -1,
    applies: r => r.type === 'save' && PHYSICAL.has(r.ability),
  },
  dexteritySaveDisadvantage: { mode: -1, applies: r => r.type === 'save' && r.ability === 'dex' },
  dexteritySaveAdvantage: { mode: 1, applies: r => r.type === 'save' && r.ability === 'dex' },
  abilityCheckDisadvantage: { mode: -1, applies: r => r.type !== 'save' },
  physicalCheckDisadvantage: {
    mode: -1,
    applies: r => r.type !== 'save' && PHYSICAL.has(r.ability),
  },
};

/** The `conditionEffects` keys that can touch this roll. */
export function conditionKeys(roll: RollKind): string[] {
  return Object.entries(CONDITION_EFFECTS)
    .filter(([, rule]) => rule.applies(roll))
    .map(([key]) => key);
}

function asObject(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

/** AC5e's labels for one list: plain strings or entries; an opt-in counts only when ticked. */
function ac5eLabels(list: unknown, selected: Record<string, unknown> | null): string[] {
  if (!list) return [];
  const entries =
    typeof list === 'object' && Symbol.iterator in Object(list)
      ? Array.from(list as Iterable<unknown>)
      : [];
  const names: string[] = [];
  for (const entry of entries) {
    if (typeof entry === 'string') {
      names.push(entry);
      continue;
    }
    const object = asObject(entry);
    if (!object) continue;
    if (object.optin && !selected?.[String(object.optinId ?? object.id)]) continue;
    const label = object.tooltipLabel ?? object.label ?? object.name;
    if (typeof label === 'string') names.push(label);
  }
  return names.map(n => n.trim()).filter(Boolean);
}

function ac5eModes(
  ac5e: unknown,
  side: 'subject' | 'opponent',
  kind: 'advantage' | 'disadvantage'
): string[] {
  const config = asObject(ac5e);
  const lists = asObject(config?.[side]);
  const selected = asObject(config?.optinSelected);
  return [...ac5eLabels(lists?.[kind], selected), ...ac5eLabels(lists?.[`${kind}Names`], selected)];
}

/** One entry per name, ignoring case. */
function unique(names: string[]): string[] {
  const seen = new Map<string, string>();
  for (const name of names) {
    const key = name.toLowerCase();
    if (!seen.has(key)) seen.set(key, name);
  }
  return [...seen.values()];
}

export function collectReasons(input: ReasonInput): Reasons {
  const { roll } = input;
  const modeKeys = new Set(rollPaths(roll).map(p => `system.${p}.mode`));
  const bonuses = bonusKeys(roll);
  const category = roll.type === 'save' ? 'save' : 'check';
  const adv: string[] = [];
  const dis: string[] = [];
  const bonus: Reasons['bonus'] = [];

  const add = (mode: Mode, name: string): void => {
    if (mode === 1) adv.push(name);
    else if (mode === -1) dis.push(name);
  };

  for (const effect of input.effects) {
    for (const change of effect.changes) {
      const rule =
        change.type.endsWith('advantage') && (change.key === category || change.key === 'd20');
      if (rule || modeKeys.has(change.key)) add(changeMode(change), effect.name);
      else if (bonuses.has(change.key)) {
        const die = dieOf(change.value);
        if (die && !bonus.some(b => b.die === die && b.name === effect.name)) {
          bonus.push({ die, name: effect.name });
        }
      }
    }
  }
  for (const [key, value] of Object.entries(input.sheetModes)) {
    if (modeKeys.has(key)) add(value === 1 ? 1 : value === -1 ? -1 : 0, 'set on the sheet');
  }
  for (const { effect, name } of input.conditions) {
    const rule = CONDITION_EFFECTS[effect];
    if (rule?.applies(roll)) add(rule.mode, name);
  }
  if (input.stealthArmor && roll.type === 'skill' && roll.skill === 'ste') {
    dis.push(input.stealthArmor);
  }
  // AC5e also lists what dnd5e did itself: "System mode" (with or without a detail) says nothing,
  // and its stealth armor entry repeats the armor named above. "Not Proficient" armor stays.
  const { systemMode, stealthArmor } = input.labels ?? ENGLISH_LABELS;
  const stealth = roll.type === 'skill' && roll.skill === 'ste' && !!input.stealthArmor;
  const echo = (name: string): boolean =>
    name === systemMode ||
    name.startsWith(`${systemMode} (`) ||
    (stealth && name.endsWith(`(${stealthArmor})`));
  let fromOpponent = false;
  for (const side of ['subject', 'opponent'] as const) {
    const advantage = ac5eModes(input.ac5e, side, 'advantage').filter(n => !echo(n));
    const disadvantage = ac5eModes(input.ac5e, side, 'disadvantage').filter(n => !echo(n));
    if (side === 'opponent' && advantage.length + disadvantage.length) fromOpponent = true;
    adv.push(...advantage);
    dis.push(...disadvantage);
  }

  return { adv: unique(adv), dis: unique(dis), bonus, fromOpponent };
}

export function expectedMode({ adv, dis }: Reasons): Mode {
  if (adv.length && !dis.length) return 1;
  if (dis.length && !adv.length) return -1;
  return 0;
}

const MODE_LABEL: Record<string, string> = {
  '1': 'Advantage',
  '0': 'Normal',
  '-1': 'Disadvantage',
};

function joinNames(names: string[]): string {
  if (names.length < 2) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** The advantage or disadvantage line, or null when no reason was found. */
function modeLine({ adv, dis }: Reasons): string | null {
  if (adv.length && dis.length) return `Normal: ${joinNames([...adv, ...dis])} cancel out`;
  if (adv.length) return `Advantage: ${adv.join(', ')}`;
  if (dis.length) return `Disadvantage: ${dis.join(', ')}`;
  return null;
}

/** What the sheet gives, said in the brackets after "picked in the window". */
function sheetSays({ adv, dis }: Reasons): string | null {
  const names = [...adv, ...dis];
  if (!names.length) return null;
  const many = names.length > 1;
  if (adv.length && dis.length) return `${joinNames(names)} cancel out`;
  return `${joinNames(names)} ${many ? 'give' : 'gives'} ${adv.length ? 'advantage' : 'disadvantage'}`;
}

/** One line per die, only when the formula really holds that many of it. */
export function bonusLines({ bonus }: Reasons, formula: string): string[] {
  const flat = formula.replace(/\s+/g, '');
  const byDie = new Map<string, string[]>();
  for (const { die, name } of bonus) byDie.set(die, [...(byDie.get(die) ?? []), name]);
  const lines: string[] = [];
  for (const [die, names] of byDie) {
    const term = new RegExp(`(?<![\\d])${die.slice(1)}(?![\\d])`, 'g');
    if ((flat.match(term)?.length ?? 0) >= names.length) {
      lines.push(`${die}: ${names.join(', ')}`);
    }
  }
  return lines;
}

/** The lines above the formula in the roll window. */
export function windowLines({ reasons, lit }: RollWhy, formula: string): string[] {
  const lines: string[] = [];
  const mode = modeLine(reasons);
  if (mode && lit !== null && expectedMode(reasons) === lit) lines.push(mode);
  return [...lines, ...bonusLines(reasons, formula)];
}

/** The lines under the chat card. `chosen` is the mode the roll was made with. */
export function cardLines({ reasons, lit }: RollWhy, chosen: Mode, formula: string): string[] {
  const lines: string[] = [];
  const expected = expectedMode(reasons);
  if (lit !== null && chosen !== lit) {
    const why = expected === lit ? sheetSays(reasons) : null;
    lines.push(`${MODE_LABEL[chosen]}: picked in the window${why ? ` (${why})` : ''}`);
  } else {
    const mode = modeLine(reasons);
    if (mode && expected === chosen) lines.push(mode);
  }
  return [...lines, ...bonusLines(reasons, formula)];
}
