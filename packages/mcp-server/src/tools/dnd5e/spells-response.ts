/** The reply of `dnd5e-add-feature` with featureType "spells". */
import type { SpellsResult } from './types.js';

export function formatSpellsResponse(
  result: SpellsResult,
  params: { spellNames: string[] },
  rules: string
): Record<string, unknown> {
  const { added, skipped, notFound, failed, warnings } = result;
  const total = params.spellNames.length;

  const parts: string[] = [];
  if (added.length > 0) parts.push(`${added.length} added`);
  if (skipped.length > 0) parts.push(`${skipped.length} skipped`);
  if (notFound.length > 0) parts.push(`${notFound.length} not found`);
  if (failed.length > 0) parts.push(`${failed.length} failed`);

  const icon = failed.length > 0 ? '⚠️' : notFound.length > 0 ? '🔍' : '✅';
  const summary = `${icon} Spells imported to "${result.actor.name}", ${parts.length > 0 ? parts.join(', ') : 'nothing changed'}`;

  const lines: string[] = [
    `**Actor:** ${result.actor.name} (id: \`${result.actor.id}\`)`,
    `**Requested:** ${total}, Added: ${added.length}, Skipped: ${skipped.length}, Not found: ${notFound.length}${failed.length > 0 ? `, Failed: ${failed.length}` : ''}`,
    `**Rules:** ${rules}`,
  ];
  if (added.length > 0) {
    lines.push('\n✅ **Added:**');
    for (const s of added) lines.push(`  - ${s.name} *(${s.packLabel}, item \`${s.itemId}\`)*`);
  }
  if (skipped.length > 0) {
    lines.push('\n⏭️ **Skipped:**');
    for (const s of skipped) lines.push(`  - ${s.name}, *${s.reason}*`);
  }
  if (notFound.length > 0) {
    lines.push('\n❌ **Not found in compendium:**');
    for (const name of notFound) lines.push(`  - ${name}`);
  }
  if (failed.length > 0) {
    lines.push('\n⚠️ **Failed during import:**');
    for (const f of failed) lines.push(`  - ${f.name}, *${f.error}*`);
  }
  if (warnings.length > 0) {
    lines.push('\n⚠️ **Warnings:**');
    for (const w of warnings) lines.push(`  - ${w}`);
  }
  return {
    summary,
    success: added.length > 0 || (notFound.length === 0 && failed.length === 0),
    actor: result.actor,
    rules,
    added,
    skipped,
    notFound,
    failed,
    warnings,
    message: `${summary}\n\n${lines.join('\n')}`,
  };
}
