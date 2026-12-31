// @ts-check
/**
 * Makes sure the train's world has Test Arena as its active, viewed scene before the live steps
 * run. Another lane's testing can leave no scene active on `ai-tool-test`; the sweep then fails
 * 8 steps for a reason that has nothing to do with main (red train 2026-11-26).
 */
export const TEST_SCENE = 'Test Arena';

/**
 * @param {{ evaluate: (fn: (name: string) => Promise<any>, arg: string) => Promise<any> }} page
 *   a GM page that has joined the game
 * @param {string} [name]
 * @returns {Promise<string>} one line saying what was done
 * @throws {Error} one clear line when the scene is missing or would not activate
 */
export async function ensureTestScene(page, name = TEST_SCENE) {
  const state = await page.evaluate(async sceneName => {
    const game = /** @type {any} */ (globalThis).game;
    const scene = game.scenes.getName(sceneName);
    if (!scene) return { found: false };
    const wasActive = scene.active === true;
    if (!wasActive) await scene.activate();
    if (game.canvas?.scene?.id !== scene.id) await scene.view();
    return {
      found: true,
      wasActive,
      active: scene.active === true,
      viewed: game.canvas?.scene?.id === scene.id,
    };
  }, name);
  if (!state?.found) throw new Error(`the scene "${name}" does not exist in the world`);
  if (!state.active) throw new Error(`the scene "${name}" would not become the active scene`);
  if (!state.viewed) throw new Error(`the scene "${name}" would not become the viewed scene`);
  return state.wasActive ? `${name} is already active` : `activated ${name}`;
}

/**
 * Deletes every fight in the test world. A lane that leaves its fight running on Test Arena makes
 * the sweep's combat tools act on that fight instead of the sweep's own (red train 2026-12-31).
 * Only for the train's world, with server A's lock held.
 *
 * @param {{ evaluate: (fn: () => Promise<any>) => Promise<any> }} page a GM page that has joined
 * @returns {Promise<string>} one line saying what was done
 * @throws {Error} one clear line when a fight is still there afterwards
 */
export async function clearFights(page) {
  const { removed, left } = await page.evaluate(async () => {
    const game = /** @type {any} */ (globalThis).game;
    const names = [];
    for (const combat of [...game.combats]) {
      names.push([...combat.combatants].map(c => c.name).join(', ') || 'empty');
      await combat.delete();
    }
    return { removed: names, left: [...game.combats].length };
  });
  if (left > 0) throw new Error(`${left} leftover fight(s) could not be deleted`);
  return removed.length > 0
    ? `deleted ${removed.length} leftover fight(s): ${removed.join('; ')}`
    : 'no leftover fights';
}
