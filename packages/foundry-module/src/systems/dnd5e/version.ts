/**
 * dnd5e system version detection (plan step 0.4).
 *
 * dnd5e 5.3.x runs on Foundry 13 and 14; dnd5e 6.0.x needs Foundry 14.367+.
 * The switch is feature-detected, not version-compared: dnd5e 6 registers an
 * ActiveEffect subtype `condition` (conditions become typed effects with
 * `system.type` and `system.level`).
 */

/** Whether the running game system is dnd5e. */
export function isDnd5e(): boolean {
  return game.system?.id === 'dnd5e';
}

/** Whether dnd5e 6-style data is in use (typed `condition` ActiveEffects). */
export function isDnd5eV6(): boolean {
  if (!isDnd5e()) return false;
  const effectTypes = game.system.documentTypes?.ActiveEffect;
  return (
    effectTypes !== undefined && Object.prototype.hasOwnProperty.call(effectTypes, 'condition')
  );
}

/** True when a dnd5e version string is 6.1.0 or newer. */
function versionAtLeast61(version: unknown): boolean {
  if (typeof version !== 'string') return false;
  const m = /^(\d+)\.(\d+)/.exec(version);
  if (!m) return false;
  const major = Number(m[1]);
  const minor = Number(m[2]);
  return major > 6 || (major === 6 && minor >= 1);
}

/**
 * Whether the world runs dnd5e 6.1.0 or newer. Every dnd5e 6.1 path of the tools is gated on this
 * (built dark, D-146): on 6.0.x the tools, descriptions and answers stay as they were.
 */
export function isDnd5eAtLeast61(): boolean {
  return isDnd5e() && versionAtLeast61(game.system?.version);
}
