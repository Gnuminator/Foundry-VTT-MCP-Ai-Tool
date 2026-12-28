/**
 * dnd5e 6 item details for `get-character-entity` (G0 fixes batch 6): the fields a model asks
 * about first, read from the live item so derived values (uses left, to-hit, save DC, damage
 * formulas) are already computed by the system. The full `system` still travels next to them.
 */
import type { ActivitySummary, ItemEffectDetails, ItemEntityDetails } from '@gnuminator/shared';
import { contentsOf } from '../doc-read.js';
import { effectChanges, effectDuration } from '../systems/core.js';
import {
  labelText,
  num,
  rec,
  str,
  strOrNull,
  usesOf,
  type Rec,
} from '../character-sheet-fields.js';

export type { ActivitySummary, ItemEntityDetails };

/** An effect's changes as `get-character-entity` shows them (`mode` kept next to v14's `type`). */
export function effectChangeList(effect: ActiveEffect): ItemEffectDetails['changes'] {
  return effectChanges(effect).map(c => ({
    key: c.key,
    mode: c.type,
    type: c.type,
    value: c.value,
  }));
}

/** The effects that sit on an item (`item.effects`). */
export function itemEffects(item: Item): ActiveEffect[] {
  return contentsOf(rec(item).effects) as unknown as ActiveEffect[];
}

/** An effect's status ids (a `Set` on the live document), spread in only when it has any. */
export function effectStatuses(effect: ActiveEffect): { statuses?: string[] } {
  const raw = rec(effect).statuses;
  const statuses = raw instanceof Set || Array.isArray(raw) ? [...raw].map(String) : [];
  return statuses.length > 0 ? { statuses } : {};
}

/** One effect on an item, in the fields the model needs to check what it does. */
export function itemEffectDetails(effect: ActiveEffect): ItemEffectDetails {
  const { value, units, expired } = effectDuration(effect);
  return {
    id: effect.id ?? '',
    name: effect.name ?? '',
    disabled: effect.disabled === true,
    transfer: rec(effect).transfer === true,
    duration: { value, units, expired },
    changes: effectChangeList(effect),
    ...effectStatuses(effect),
  };
}

/** The activities of a dnd5e 6 item: a live Collection, or a plain object keyed by id (source). */
function activityList(activities: unknown): Rec[] {
  const fromCollection = contentsOf(activities);
  if (fromCollection.length > 0 || Array.isArray(rec(activities).contents)) return fromCollection;
  const values = Array.isArray(activities) ? activities : Object.values(rec(activities));
  return values.filter((v): v is Rec => v !== null && typeof v === 'object');
}

/** An optional string field, spread in only when present (`exactOptionalPropertyTypes`). */
function opt<K extends string>(key: K, value: string | null): { [P in K]?: string } {
  return (value ? { [key]: value } : {}) as { [P in K]?: string };
}

/** Summary of one activity from its prepared `labels`, falling back to the raw activation type. */
export function activitySummary(activity: Rec): ActivitySummary {
  const labels = rec(activity.labels);
  const uses = usesOf(activity);
  return {
    id: str(activity.id) || str(activity._id),
    name: str(activity.name),
    type: str(activity.type),
    ...opt('activation', labelText(labels.activation) ?? strOrNull(rec(activity.activation).type)),
    ...opt('range', labelText(labels.range)),
    ...opt('target', labelText(labels.target)),
    ...opt('toHit', labelText(labels.toHit)),
    ...opt('save', labelText(labels.save)),
    ...opt('damage', labelText(labels.damages ?? labels.damage)),
    ...(uses ? { uses } : {}),
  };
}

/** The dnd5e 6 details of an item's `system` (spells add level and school). */
export function itemEntityDetails(type: string, system: Rec): ItemEntityDetails {
  const details: ItemEntityDetails = {};
  if (type === 'spell') {
    details.level = num(system.level, 0);
    const school = strOrNull(system.school);
    if (school) details.school = school;
  }
  const rarity = strOrNull(system.rarity);
  if (rarity) details.rarity = rarity;
  if (system.quantity !== undefined) details.quantity = num(system.quantity, 1);
  if (typeof system.equipped === 'boolean') details.equipped = system.equipped;
  const attunement = strOrNull(system.attunement);
  if (attunement) {
    details.attunement = attunement;
    details.attuned = system.attuned === true;
  }
  const uses = usesOf(system);
  if (uses) details.uses = uses;
  const activities = activityList(system.activities).map(activitySummary);
  if (activities.length > 0) details.activities = activities;
  return details;
}
