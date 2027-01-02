/**
 * Helpers for scenarios that play at the table through real Foundry pages (a player's browser, a
 * second GM): seeing a scene, real mouse drags of a token, and clicking the Apply buttons of chat
 * cards the way the people at the table do. The functions in capitals run inside a Foundry page
 * (Playwright serialises them), so each is self-contained.
 */
import { readFileSync } from 'node:fs';

/** The recorded module settings of the live world (`scripts/modules/strahd-modules.json`). */
export function recordedWorldSettings(moduleId) {
  const file = new URL('../../modules/strahd-modules.json', import.meta.url);
  const list = JSON.parse(readFileSync(file, 'utf8'));
  const entry = (list.modules ?? list).find(m => m.id === moduleId);
  return entry?.worldSettings ?? {};
}

/** Runs in a Foundry page: view a scene and wait until the canvas shows it. */
export const VIEW_SCENE = async ({ sceneId }) => {
  if (canvas.scene?.id !== sceneId) await game.scenes.get(sceneId).view();
  for (let i = 0; i < 100 && !(canvas.ready && canvas.scene?.id === sceneId); i++) {
    await new Promise(r => setTimeout(r, 100));
  }
  if (game.paused) game.togglePause(false, { broadcast: true });
  return canvas.ready && canvas.scene?.id === sceneId;
};

/**
 * Runs in a Foundry page: close the windows lying over the map (a settings-sync question, the
 * calendar, a popped-out tracker). The far-move question is the one to answer, so it is kept.
 */
export const CLOSE_WINDOWS = async () => {
  for (const app of Array.from(foundry.applications.instances.values())) {
    if (
      app.element?.matches?.('.application') &&
      !app.element.textContent.includes('Move player')
    ) {
      if (app.hasFrame) await app.close({ animate: false }).catch(() => {});
    }
  }
  for (const app of Object.values(ui.windows)) await app.close().catch(() => {});
};

/** Runs in a Foundry page: pan so the two scene points are on screen; their browser coordinates. */
export const SCREEN_POINTS = async ({ from, to }) => {
  canvas.tokens.activate();
  await canvas.pan({ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2, scale: 0.5 });
  await new Promise(r => setTimeout(r, 300));
  const at = p => canvas.clientCoordinatesFromCanvas(p);
  return { from: at(from), to: at(to) };
};

/** Runs in a Foundry page: where a token is (top left, and its centre in scene pixels). */
export const TOKEN_AT = ({ tokenId }) => {
  const doc = canvas.scene.tokens.get(tokenId);
  const size = canvas.grid.size;
  return {
    x: doc.x,
    y: doc.y,
    centre: { x: doc.x + (doc.width * size) / 2, y: doc.y + (doc.height * size) / 2 },
    grid: size,
    width: canvas.scene.dimensions.sceneWidth,
    offset: canvas.scene.dimensions.sceneX,
  };
};

/**
 * Drags a token with the mouse, `squares` to the side (towards the middle of the scene), as a person
 * would. Returns where it started and where it was dropped (scene pixels, top left).
 * @param {import('playwright-core').Page} page
 * @param {string} tokenId
 * @param {number} squares
 */
export async function dragToken(page, tokenId, squares) {
  await page.evaluate(CLOSE_WINDOWS);
  const at = await page.evaluate(TOKEN_AT, { tokenId });
  const sign = at.x - at.offset + squares * at.grid < at.width - at.grid * 2 ? 1 : -1;
  const to = { x: at.centre.x + sign * squares * at.grid, y: at.centre.y };
  // Foundry now and then misses a whole drag (no preview token under the pointer): then it goes
  // again. A move the game itself refuses still ends with the token where it was.
  let attempts = 0;
  while (attempts < 3) {
    attempts++;
    const screen = await page.evaluate(SCREEN_POINTS, { from: at.centre, to });
    // Pauses between the events: Foundry drops a drag whose pointer jumps in the same frame.
    await page.mouse.move(screen.from.x, screen.from.y);
    await page.waitForTimeout(300);
    await page.mouse.down();
    await page.waitForTimeout(100);
    for (let i = 1; i <= 8; i++) {
      await page.mouse.move(
        screen.from.x + ((screen.to.x - screen.from.x) * i) / 8,
        screen.from.y + ((screen.to.y - screen.from.y) * i) / 8
      );
      await page.waitForTimeout(50);
    }
    await page.waitForTimeout(200);
    const dragging = await page.evaluate(() => canvas.tokens.preview.children.length > 0);
    await page.mouse.up();
    if (dragging) break;
    console.log(`drag of token ${tokenId}: Foundry saw no drag (attempt ${attempts})`);
    // Long enough that the next press is not read as a double click, which opens the sheet.
    await page.waitForTimeout(800);
    await page.evaluate(CLOSE_WINDOWS);
  }
  return {
    from: { x: at.x, y: at.y },
    to: { x: at.x + sign * squares * at.grid, y: at.y },
    attempts,
  };
}

/** Runs in a Foundry page: click on the map at a scene point (a summon's placement). */
export async function clickMap(page, point) {
  const screen = await page.evaluate(SCREEN_POINTS, { from: point, to: point });
  await page.mouse.move(screen.from.x, screen.from.y);
  await page.waitForTimeout(300);
  await page.mouse.down();
  await page.mouse.up();
}

/** Runs in a Foundry page: target these tokens (releasing others), or none. */
export const TARGET = ({ tokenIds }) => {
  for (const t of Array.from(game.user.targets)) t.setTarget(false, { releaseOthers: false });
  for (const id of tokenIds) canvas.tokens.get(id).setTarget(true, { releaseOthers: false });
  return Array.from(game.user.targets).map(t => t.id);
};

/** Runs in a Foundry page: ids of the chat messages there are now. */
export const MESSAGE_IDS = () => game.messages.contents.map(m => m.id);

/** Runs in a Foundry page: delete the chat messages made since `known`. */
export const DELETE_MESSAGES = async ({ known }) => {
  const seen = new Set(known);
  for (const m of game.messages.contents) if (!seen.has(m.id)) await m.delete();
};

/**
 * Runs in a Foundry page: use an item's activity as its sheet button does, and return the card it
 * made (id and its recorded targets). `itemName` and `activity` (a type) pick the activity.
 */
export const USE_ACTIVITY = async ({ actorId, itemName, type }) => {
  const known = new Set(game.messages.contents.map(m => m.id));
  const item = game.actors.get(actorId).items.getName(itemName);
  if (!item) return { error: `no item ${itemName}` };
  const activity = item.system.activities.contents.find(a => !type || a.type === type);
  if (!activity) return { error: `no ${type} activity on ${itemName}` };
  await activity.use({ create: { measuredTemplate: false } }, { configure: false }, {});
  await new Promise(r => setTimeout(r, 1500));
  const card = game.messages.contents.filter(m => !known.has(m.id)).pop();
  return {
    messageId: card?.id ?? null,
    targets: card?.system?.targets?.map(t => t.token ?? t.actor) ?? [],
  };
};

/**
 * Runs in a Foundry page: press the Apply button of a card's effect or damage tray, as a GM would.
 * `only` keeps just the named effects switched on.
 */
export const APPLY_CARD = async ({ messageId, tray, only }) => {
  const find = () =>
    document.querySelector(`li.chat-message[data-message-id="${messageId}"] ${tray}`);
  for (let i = 0; i < 30 && !find(); i++) await new Promise(r => setTimeout(r, 200));
  const el = find();
  if (!el) return { error: `no ${tray} on the card` };
  // dnd5e lists a card's targets only once the card is on screen (and a damage tray open); Apply
  // with an empty list does nothing.
  ui.sidebar?.expand();
  ui.sidebar?.changeTab?.('chat', 'primary');
  if (!el.hasAttribute('open')) el.querySelector('.card-tray > label')?.click();
  const card = el.closest('li.chat-message');
  const targets = () => card.querySelector('ul.targets');
  for (let i = 0; i < 25 && targets() && !targets().children.length; i++) {
    card.scrollIntoView({ block: 'center' });
    await new Promise(r => setTimeout(r, 200));
  }
  if (targets() && !targets().children.length) return { error: 'the card lists no targets' };
  if (only) {
    for (const row of el.querySelectorAll('li.effect')) {
      const title = row.querySelector('.title')?.textContent.trim();
      const button = row.querySelector('button[aria-pressed]');
      if (button && (button.getAttribute('aria-pressed') === 'true') !== only.includes(title)) {
        button.click();
      }
    }
  }
  const apply = el.querySelector('button[data-action="apply"], button.apply-button');
  if (!apply) return { error: 'no Apply button' };
  apply.click();
  await new Promise(r => setTimeout(r, 1500));
  return { applied: true };
};

/** Runs in a Foundry page: an actor's HP, statuses and effect names. */
export const ACTOR_STATE = ({ actorId, tokenId }) => {
  const actor = tokenId ? canvas.scene.tokens.get(tokenId)?.actor : game.actors.get(actorId);
  if (!actor) return null;
  const hp = actor.system.attributes.hp;
  return {
    hp: hp.value,
    max: hp.max,
    statuses: [...actor.statuses].sort(),
    effects: actor.appliedEffects.map(e => e.name).sort(),
    walk: actor.system.attributes.movement?.walk ?? null,
  };
};
