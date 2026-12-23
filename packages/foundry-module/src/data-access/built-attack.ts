/** What the caller chose for a built attack (`dnd5e-add-feature`, attack and attack-with-save). */
export interface BuiltAttackChoice {
  /** Set only when the caller picked an ability. */
  abilityModifier?: string | undefined;
  /** The mode's default ability as the server works it out (STR melee, DEX ranged). */
  effectiveAbility?: string | undefined;
  proficient?: boolean | undefined;
}

/**
 * The attack activity's ability, on 2014 and 2024 items alike: the caller's choice, else ''
 * so dnd5e picks it (STR for melee, the better of STR and DEX with finesse). dnd5e reads a
 * natural weapon as melee, so a ranged attack without finesse gets the DEX default.
 */
export function builtAttackAbility(
  data: BuiltAttackChoice & { attackType?: string | undefined; properties?: string[] | undefined }
): string {
  if (data.abilityModifier) return data.abilityModifier;
  if (data.attackType !== 'ranged' || data.properties?.includes('fin')) return '';
  return data.effectiveAbility ?? 'dex';
}

/** The weapon's `system.proficient`: 0 only when the caller said no. */
export function builtProficiency(data: BuiltAttackChoice): number {
  return data.proficient === false ? 0 : 1;
}
