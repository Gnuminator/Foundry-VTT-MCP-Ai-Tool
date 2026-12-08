/**
 * The last step of exerciseActor's restore, in a file of its own so kit:test can run it with a stub
 * actor (gm-actions.mjs runs only inside the Foundry page).
 *
 * Using an activity can add an effect to the actor a little after the use has returned (a
 * concentration effect, an effect a chat card applies, a status the system adds on its own). A
 * restore that deletes the new effects once can run just before that write lands, and the compare
 * then reports "the monster was not put back: effects" (licensed full 2026-12-06, Faerie Dragon
 * (Older), 1 of 339 monsters, and the same scenario passed on a rerun). So the sweep repeats until
 * nothing new has appeared for `quietMs`: every new effect is deleted, and what was there before
 * and is gone is an error, since the kit cannot recreate a system effect.
 *
 * exerciseActor calls it as the very last step of the restore (after the chat messages are gone) and
 * waits up to 400 ms for a quiet moment after a use and after a recharge roll, which can add an effect late (the likely cause, not proven)
 * (Faerie Dragon (Older), the recharge probe, licensed full 2026-12-06 on dnd5e 6.1.1).
 *
 * Self-contained like a GM action: gm.mjs sends its source into the page with exerciseActor
 * (`args._helpers.settleEffects`), so it may not close over module scope. Everything that touches
 * Foundry arrives in `deps`.
 *
 * @param {{effects: Iterable<{id: string, name?: string}>,
 *   deleteEmbeddedDocuments: (type: string, ids: string[]) => Promise<unknown>}} actor
 * @param {string[]} wasIds the ids of the actor's effects before the run
 * @param {{sleep?: (ms: number) => Promise<void>, now?: () => number, quietMs?: number,
 *   timeoutMs?: number, intervalMs?: number}} deps quietMs is how long no new effect may appear
 *   (0: one sweep and no wait); timeoutMs bounds the whole wait
 * @returns {Promise<{deleted: string[]}>} the names of the effects deleted
 * @throws when a delete failed or an effect that was there before is gone (exerciseActor's restore
 *   turns that into "restore failed, new effects: ...")
 */
export async function settleEffects(actor, wasIds, deps) {
  const sleep = deps.sleep ?? (ms => new Promise(resolve => setTimeout(resolve, ms)));
  const now = deps.now ?? (() => Date.now());
  const quietMs = deps.quietMs ?? 0;
  const timeoutMs = deps.timeoutMs ?? 2500;
  const intervalMs = deps.intervalMs ?? 50;
  const was = new Set(wasIds);
  const deleted = [];
  const errors = [];
  const started = now();
  let quietSince = started;
  for (;;) {
    const extra = Array.from(actor.effects).filter(e => !was.has(e.id));
    if (extra.length) {
      try {
        await actor.deleteEmbeddedDocuments(
          'ActiveEffect',
          extra.map(e => e.id)
        );
        deleted.push(...extra.map(e => e.name ?? e.id));
      } catch (err) {
        errors.push(String(err?.message ?? err));
      }
      quietSince = now();
    }
    if (now() - quietSince >= quietMs || now() - started >= timeoutMs) break;
    await sleep(intervalMs);
  }
  const have = new Set(Array.from(actor.effects).map(e => e.id));
  const missing = wasIds.filter(id => !have.has(id));
  if (errors.length || missing.length)
    throw new Error(
      [
        ...errors,
        ...(missing.length ? [`effects that were there are gone: ${missing.join(', ')}`] : []),
      ].join('; ')
    );
  return { deleted };
}
