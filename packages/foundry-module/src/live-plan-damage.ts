/**
 * The dnd5e 6.1 damage options of `plan-actor-change` (`ignore`, `downgrade`), built dark (D-146):
 * they exist only when the world runs dnd5e 6.1.0 or newer.
 */
import type { LiveActorRequest } from '@gnuminator/shared';

import { rec } from './live-plan.js';
import { isDnd5eAtLeast61 } from './systems/dnd5e/version.js';

/**
 * The `downgrade` names as dnd5e matches them (lowercase damage type or resistance keys, or "all").
 * dnd5e compares them exactly and ignores a name it does not know, so an unknown one is refused
 * here instead of showing up in the plan as a downgrade that never happens. Refuses `ignore` and
 * `downgrade` altogether on a world older than dnd5e 6.1.
 */
export function damageDowngradeTypes(request: LiveActorRequest): string[] {
  if ((request.ignore?.length || request.downgrade?.length) && !isDnd5eAtLeast61()) {
    throw new Error('ignore and downgrade need dnd5e 6.1 or newer; this world runs an older dnd5e');
  }
  const names = request.downgrade;
  if (!names?.length) return [];
  const config = rec(rec((globalThis as Record<string, unknown>).CONFIG)?.DND5E);
  const known = new Set([
    'all',
    ...Object.keys(rec(config?.damageTypes) ?? {}),
    ...Object.keys(rec(config?.damageResistanceTypes) ?? {}),
  ]);
  const wanted = [...new Set(names.map(n => n.trim().toLowerCase()))];
  const unknown = wanted.filter(n => !known.has(n));
  if (unknown.length > 0) {
    throw new Error(
      `Unknown downgrade type ${unknown.join(', ')}. Use "all" or a damage type: ${[...known].join(', ')}`
    );
  }
  return wanted;
}
