/**
 * Reply of the bridge query `foundry-mcp-bridge.getCharacterEntity` (`get-character-entity`):
 * one item of a character with its dnd5e 6 details, or one active effect, in full. The module
 * builds it (`data-access/item-entity.ts`); the tool flattens it for the model.
 */

import type { SheetUses } from './character-sheet.js';
import type { CharacterItem } from './types.js';

/** One activity (attack, save, damage, heal, cast, utility...) as its labels show it. */
export interface ActivitySummary {
  id: string;
  name: string;
  type: string;
  activation?: string;
  range?: string;
  target?: string;
  toHit?: string;
  save?: string;
  damage?: string;
  uses?: SheetUses;
}

/** One active effect that sits on an item (Reckless on Reckless Attack, Bless on the spell). */
export interface ItemEffectDetails {
  id: string;
  name: string;
  disabled: boolean;
  /** True when the effect applies to the actor just by owning the item; false when applied by use. */
  transfer: boolean;
  duration: { value: number | null; units: string | null; expired: boolean };
  changes: Array<{ key: string; mode: string; type: string; value: unknown }>;
  /** Conditions the effect puts on its target ("frightened"); absent when none. */
  statuses?: string[];
}

/** The dnd5e 6 details of an item, read from the live item (derived values already computed). */
export interface ItemEntityDetails {
  /** Spell level (0 for cantrips). */
  level?: number;
  /** Spell school key ("evo"). */
  school?: string;
  rarity?: string;
  quantity?: number;
  equipped?: boolean;
  /** "required" or "optional" when the item can be attuned. */
  attunement?: string;
  attuned?: boolean;
  uses?: SheetUses;
  activities?: ActivitySummary[];
  /** The effects on the item; absent when it has none. */
  effects?: ItemEffectDetails[];
}

/** `getCharacterEntity`: one item (with its dnd5e 6 details) or one effect, in full. */
export type CharacterEntityResult =
  | {
      success: true;
      entityType: 'item';
      entity: CharacterItem & ItemEntityDetails & { description: string };
    }
  | { success: true; entityType: 'effect'; entity: Record<string, unknown> };
