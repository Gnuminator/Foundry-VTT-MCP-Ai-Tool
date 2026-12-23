/**
 * Which compendium packs a spell or feature import reads, and what the built-attack and
 * spell replies say about it. An explicit choice from the caller wins; else the world's
 * rules edition decides.
 */
import type { FoundryClient } from '../../foundry-client.js';
import type { Logger } from '../../logger.js';
import { detectWorldRules } from '../../utils/system-detection.js';

export type RulesEdition = '2014' | '2024';

const PACKS: Record<'spells' | 'features', Record<RulesEdition, string[]>> = {
  spells: { '2014': ['dnd5e.spells'], '2024': ['dnd5e.spells24'] },
  features: {
    '2014': ['dnd5e.monsterfeatures', 'dnd5e.classfeatures'],
    // dnd5e 6 keeps the 2024 class features as feats in the class pack
    '2024': ['dnd5e.monsterfeatures24', 'dnd5e.classes24'],
  },
};

export interface PackChoice {
  packs: string[];
  /** For the reply: which version was used and why. */
  rules: string;
}

export async function choosePacks(
  kind: 'spells' | 'features',
  chosen: { compendiumPacks?: string[] | undefined; sourceRules?: RulesEdition | undefined },
  foundryClient: FoundryClient,
  logger: Logger
): Promise<PackChoice> {
  if (chosen.compendiumPacks) {
    return {
      packs: chosen.compendiumPacks,
      rules: `the packs you gave (${chosen.compendiumPacks.join(', ')})`,
    };
  }
  if (chosen.sourceRules) {
    const edition = chosen.sourceRules;
    return { packs: PACKS[kind][edition], rules: `${edition} (your choice)` };
  }
  const world = await detectWorldRules(foundryClient, logger);
  const edition = world ?? '2014';
  return {
    packs: PACKS[kind][edition],
    rules: world
      ? `${edition} (the world's rules)`
      : '2014 (the module did not report the world rules)',
  };
}

/** The ability line of a built attack: what dnd5e will use, and whether it is proficient. */
export function attackAbilityLabel(params: {
  attackType: string;
  abilityModifier?: string | undefined;
  effectiveAbility: string;
  properties: string[];
  proficient: boolean;
}): string {
  const ability =
    !params.abilityModifier && params.properties.includes('fin')
      ? 'better of STR and DEX (finesse)'
      : `${(params.abilityModifier ?? params.effectiveAbility).toUpperCase()} modifier`;
  return params.proficient ? ability : `${ability}, not proficient`;
}
