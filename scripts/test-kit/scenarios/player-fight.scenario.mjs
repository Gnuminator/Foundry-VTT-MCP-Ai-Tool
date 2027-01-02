/**
 * A fight with a real player at the table: the player in their own browser, a second GM in another,
 * and the kit's GM page (which holds the bridge link). Most of the December game-night faults only
 * showed with that mix.
 *
 *  1. The player uses a Self feature (Rage) while targeting a monster: the card, and the effect its
 *     Apply button gives, must land on the player (PR 1534).
 *  2. The player summons a creature from their own feature and places it on the map: it joins the
 *     fight under its owner and shares their turn, and the player can move it (PR 1537).
 *  3. The second GM damages the player from the monster's attack card: Rage halves it.
 *  4. The fight is ended while an empty fight is left over, then the player drags their token with
 *     the mouse (PR 1539, with the live world's recorded module settings).
 *  5. A GM drags the player's token far by mouse: Foundry asks first, and after Cancel the player
 *     sees nothing new (PR 1541).
 *
 * Everything the scenario adds or changes is put back. The fight is begun by the second GM, so the
 * kit GM's page sees it only through the update, as the recorder does at the table (PR 1535).
 */
import { monsterOf, playerHero, waitFor } from '../lib/helpers.mjs';
import {
  ACTOR_STATE,
  APPLY_CARD,
  clickMap,
  DELETE_MESSAGES,
  dragToken,
  MESSAGE_IDS,
  recordedWorldSettings,
  TARGET,
  TOKEN_AT,
  USE_ACTIVITY,
  VIEW_SCENE,
} from '../lib/table-pages.mjs';
import { blamedOnBridge } from '../lib/console-errors.mjs';

const SECOND_GM = 'Claude';
const SUMMON_ITEM = 'Kit Table Summon';
const FLAG_SCOPE = 'foundry-mcp-bridge';
const TOKENBAR = 'monks-tokenbar';
const NYT = 'NotYourTurn';

const sleep = ms => new Promise(r => setTimeout(r, ms));

/**
 * Runs in the kit GM page: what `SET_UP` is about to change, read before it changes anything, so the
 * cleanup can restore it even if the set-up stops half way.
 */
const READ_BEFORE = ({ playerName, actorId, tokenId, sceneId, monsterActorId, wanted }) => {
  const user = game.users.getName(playerName);
  const actor = game.actors.get(actorId);
  const scene = game.scenes.get(sceneId);
  const token = scene.tokens.get(tokenId);
  const settings = [];
  const inactive = [];
  for (const [moduleId, values] of Object.entries(wanted)) {
    if (!game.modules.get(moduleId)?.active) inactive.push(moduleId);
    else {
      for (const key of Object.keys(values)) {
        settings.push([moduleId, key, game.settings.get(moduleId, key)]);
      }
    }
  }
  return {
    allowSummoning: game.settings.get('dnd5e', 'allowSummoning'),
    tokenCreate: [...(game.permissions.TOKEN_CREATE ?? [])],
    character: user.character?.id ?? null,
    settings,
    inactive,
    hp: actor.system.attributes.hp.value,
    rageSpent: actor.items.getName('Rage')?.system.uses?.spent ?? 0,
    sight: token.sight.enabled,
    position: { x: token.x, y: token.y },
    summonLevel: game.actors.get(monsterActorId).ownership[user.id] ?? 0,
    actorIds: game.actors.map(a => a.id),
    tokenIds: scene.tokens.map(t => t.id),
  };
};

/**
 * Runs in the kit GM page: everything the fight needs that a kit world lacks: summoning allowed,
 * players may create tokens, the player's character, the recorded module settings, a summon feature
 * on the player's hero and the hero's token with vision.
 */
const SET_UP = async ({ playerName, actorId, tokenId, sceneId, monsterActorId, name, wanted }) => {
  const user = game.users.getName(playerName);
  const actor = game.actors.get(actorId);
  const token = game.scenes.get(sceneId).tokens.get(tokenId);
  await game.settings.set('dnd5e', 'allowSummoning', true);
  const role = CONST.USER_ROLES.PLAYER;
  await game.settings.set('core', 'permissions', {
    ...game.permissions,
    TOKEN_CREATE: [...new Set([...(game.permissions.TOKEN_CREATE ?? []), role])],
  });
  await user.update({ character: actorId });
  for (const [moduleId, settings] of Object.entries(wanted)) {
    if (!game.modules.get(moduleId)?.active) continue;
    for (const [key, value] of Object.entries(settings)) {
      await game.settings.set(moduleId, key, value);
    }
  }
  await token.update({ 'sight.enabled': true });
  // The player owns what they summon, as with a real Find Familiar or cannon actor.
  await game.actors
    .get(monsterActorId)
    .update({ [`ownership.${user.id}`]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER });
  await actor.update({ 'system.attributes.hp.value': actor.system.attributes.hp.max });
  const rage = actor.items.getName('Rage');
  if (rage) await rage.update({ 'system.uses.spent': 0 });
  const activityId = foundry.utils.randomID();
  await actor.createEmbeddedDocuments('Item', [
    {
      name,
      type: 'feat',
      system: {
        activities: {
          [activityId]: {
            _id: activityId,
            type: 'summon',
            activation: { type: 'action' },
            profiles: [
              {
                _id: foundry.utils.randomID(),
                count: '1',
                uuid: game.actors.get(monsterActorId).uuid,
              },
            ],
          },
        },
      },
    },
  ]);
};

/**
 * Runs in the kit GM page: put everything `READ_BEFORE` recorded back and remove what the run added.
 * Each restore runs on its own, so one that fails does not skip the rest.
 */
const TEAR_DOWN = async ({
  playerName,
  actorId,
  tokenId,
  sceneId,
  monsterActorId,
  itemName,
  before,
}) => {
  const actor = game.actors.get(actorId);
  const scene = game.scenes.get(sceneId);
  const errors = [];
  const restore = async (what, work) => {
    try {
      await work();
    } catch (error) {
      errors.push(`${what}: ${error.message}`);
    }
  };
  await restore('summon ownership', async () => {
    const userId = game.users.getName(playerName).id;
    await game.actors.get(monsterActorId)?.update({ [`ownership.${userId}`]: before.summonLevel });
  });
  await restore('fights', async () => {
    const combats = game.combats.map(c => c.id);
    if (combats.length) await Combat.deleteDocuments(combats);
  });
  await restore('added tokens', async () => {
    const added = scene.tokens.filter(t => !before.tokenIds.includes(t.id)).map(t => t.id);
    if (added.length) await scene.deleteEmbeddedDocuments('Token', added);
  });
  await restore('added actors', async () => {
    for (const a of game.actors.filter(a => !before.actorIds.includes(a.id))) await a.delete();
  });
  await restore('summon feature', async () => {
    await actor.items.getName(itemName)?.delete();
  });
  await restore('rage', async () => {
    const effects = actor.effects.filter(e => ['Rage', 'Raging'].includes(e.name)).map(e => e.id);
    if (effects.length) await actor.deleteEmbeddedDocuments('ActiveEffect', effects);
    await actor.items.getName('Rage')?.update({ 'system.uses.spent': before.rageSpent });
  });
  await restore('hit points', () => actor.update({ 'system.attributes.hp.value': before.hp }));
  await restore('hero token', async () => {
    await scene.tokens
      .get(tokenId)
      ?.update(
        { 'sight.enabled': before.sight, ...before.position },
        { animate: false, teleport: true }
      );
  });
  for (const [moduleId, key, value] of before.settings) {
    await restore(`${moduleId}.${key}`, () => game.settings.set(moduleId, key, value));
  }
  await restore('summoning', () =>
    game.settings.set('dnd5e', 'allowSummoning', before.allowSummoning)
  );
  await restore('permissions', () =>
    game.settings.set('core', 'permissions', {
      ...game.permissions,
      TOKEN_CREATE: before.tokenCreate,
    })
  );
  await restore('player character', () =>
    game.users.getName(playerName).update({ character: before.character })
  );
  if (errors.length) throw new Error(`tear down: ${errors.join('; ')}`);
};

/** Runs in the second GM's page: an empty fight left over, then the real one, and Begin Combat. */
const BEGIN_FIGHT = async ({ sceneId, tokenIds }) => {
  const scene = game.scenes.get(sceneId);
  // As on the night: the tracker's + pressed twice, each new fight activated.
  const leftover = await Combat.create({ scene: sceneId });
  await leftover.activate();
  const combat = await Combat.create({ scene: sceneId });
  const created = await combat.createEmbeddedDocuments(
    'Combatant',
    tokenIds.map(id => ({ tokenId: id, sceneId, actorId: scene.tokens.get(id).actorId }))
  );
  await combat.updateEmbeddedDocuments(
    'Combatant',
    created.map(c => ({ _id: c.id, initiative: c.tokenId === tokenIds[0] ? 30 : 10 }))
  );
  await combat.activate();
  await combat.startCombat();
  return { id: combat.id, leftoverId: leftover.id };
};

/** Runs in a Foundry page: the fight's rows in order, and whose turn it is. */
const FIGHT = ({ combatId, flagScope }) => {
  const combat = game.combats.get(combatId);
  if (!combat) return null;
  return {
    round: combat.round,
    current: combat.combatant?.tokenId ?? null,
    turns: combat.turns.map(c => ({
      id: c.id,
      tokenId: c.tokenId,
      initiative: c.initiative,
      summonOf: c.flags?.[flagScope]?.summonOf ?? null,
    })),
  };
};

/** Runs in the second GM's page: next turn, as the button in the tracker does. */
const NEXT_TURN = async ({ combatId }) => {
  await game.combats.get(combatId).nextTurn();
};

/** Runs in the second GM's page: roll the monster's attack damage on the player's token. */
const MONSTER_DAMAGE = async ({ tokenId }) => {
  const known = new Set(game.messages.contents.map(m => m.id));
  const attacker = canvas.tokens.get(tokenId).actor;
  const activity = attacker.items
    .filter(i => i.type === 'weapon' || i.type === 'feat')
    .flatMap(i => i.system.activities?.contents ?? [])
    .find(a => a.type === 'attack' && a.damage?.parts?.length);
  if (!activity) return { error: `no attack with damage on ${attacker.name}` };
  await activity.rollDamage({}, { configure: false }, {});
  await new Promise(r => setTimeout(r, 1500));
  const card = game.messages.contents.filter(m => !known.has(m.id)).pop();
  const total = card?.rolls?.reduce((sum, r) => sum + r.total, 0);
  return { messageId: card?.id, total, types: card?.rolls?.map(r => r.options?.type) };
};

/** Runs in the second GM's page: end the fight, leaving the empty one behind. */
const END_FIGHT = async ({ combatId }) => {
  await game.combats.get(combatId).delete();
  return { left: game.combats.map(c => ({ id: c.id, started: c.started })) };
};

/** Runs in the GM page: the answer dialog of the far-move guard, and press one of its buttons. */
const ANSWER_MOVE_DIALOG = async ({ action }) => {
  const find = () =>
    [...document.querySelectorAll('dialog.application')].find(d =>
      d.textContent.includes('Move player token')
    );
  for (let i = 0; i < 40 && !find(); i++) await new Promise(r => setTimeout(r, 200));
  const dialog = find();
  if (!dialog) return { asked: false };
  dialog.querySelector(`button[data-action="${action}"]`).click();
  await new Promise(r => setTimeout(r, 1000));
  return { asked: true };
};

/** @type {import('../lib/contract.mjs').Scenario} */
export default {
  id: 'player-fight',
  title:
    'A fight with a real player and a second GM: self feature, summon, damage, moving after the fight, a far GM drag',
  sizes: ['smoke', 'full'],
  tags: ['module', 'playlog'],
  needs: ['heroes', 'monsters', 'scene'],
  tools: ['get-world-info', 'get-recent-events'],
  gmActions: ['endCombats'],
  timeoutMs: 420000,

  async run(t) {
    if (t.fake || !t.page || !t.joinFoundry) {
      await t.step('needs a real browser', async () =>
        t.skip('needs a real browser: real Foundry pages')
      );
      return;
    }
    const gmPage = t.page;
    const sceneId = t.kit.scene.sceneId;
    const hero = playerHero(t.kit);
    const monster = monsterOf(t.kit, 'beast');
    const summonActor = monsterOf(t.kit, 'cr0');
    const playerName = /** @type {string} */ (hero.owner);

    await gmPage.evaluate(VIEW_SCENE, { sceneId });
    await t.gm('endCombats');
    const known = await gmPage.evaluate(MESSAGE_IDS);
    const wanted = {
      [TOKENBAR]: recordedWorldSettings(TOKENBAR),
      [NYT]: recordedWorldSettings(NYT),
    };
    for (const [moduleId, values] of Object.entries(wanted)) {
      if (!Object.keys(values).length) throw new Error(`no recorded settings for ${moduleId}`);
    }
    const args = {
      playerName,
      actorId: hero.actorId,
      tokenId: hero.tokenId,
      sceneId,
      monsterActorId: summonActor.actorId,
    };
    const before = await gmPage.evaluate(READ_BEFORE, { ...args, wanted });
    t.cleanup(async () => {
      await gmPage.evaluate(DELETE_MESSAGES, { known });
      await gmPage.evaluate(TEAR_DOWN, { ...args, itemName: SUMMON_ITEM, before });
    });
    for (const moduleId of before.inactive) {
      t.log(`${moduleId} is not active here: its recorded settings are not under test`);
    }
    await gmPage.evaluate(SET_UP, { ...args, name: SUMMON_ITEM, wanted });

    /** Foundry now and then misses a drag; say so in the report when it did. */
    const noteDrag = drag => {
      if (drag.attempts > 1) t.log(`the drag took ${drag.attempts} attempts`);
      return drag;
    };
    /** Waits for the kit GM's page to show whose turn it is: other pages' changes arrive later. */
    const turnOf = async (tokenId, label) =>
      await waitFor(
        async () => {
          const now = await gmPage.evaluate(FIGHT, { combatId: fight.id, flagScope: FLAG_SCOPE });
          return now?.current === tokenId;
        },
        { label, timeoutMs: 8000, intervalMs: 300 }
      );

    /** @type {import('playwright-core').Page} */
    let player;
    /** @type {import('playwright-core').Page} */
    let gm2;
    /** @type {{consoleErrors: () => Array<{message: string, source: string}>}[]} */
    let joins = [];
    await t.step('the player and a second GM are at the table, on the kit scene', async () => {
      joins = [await t.joinFoundry(playerName), await t.joinFoundry(SECOND_GM)];
      [player, gm2] = joins.map(j => j.page);
      for (const page of [player, gm2]) {
        t.check(await page.evaluate(VIEW_SCENE, { sceneId }), 'the scene is shown');
      }
    });

    /** @type {{id: string, leftoverId: string}} */
    let fight;
    await t.step('the second GM begins the fight, with an empty one left over', async () => {
      fight = await gm2.evaluate(BEGIN_FIGHT, {
        sceneId,
        tokenIds: [hero.tokenId, monster.tokenId],
      });
      await turnOf(hero.tokenId, 'the player is up first');
      // This fight's own record: earlier fights leave theirs in the log.
      await waitFor(
        async () => {
          const reply = await t.tool('get-recent-events', {
            eventType: 'combat-start',
            limit: 20,
          });
          return reply.events?.some(e => e.details?.combatId === fight.id);
        },
        { label: "this fight's start in the recorded events", timeoutMs: 10000 }
      );
    });

    const own = async () => await player.evaluate(TOKEN_AT, { tokenId: hero.tokenId });

    await t.step('a Self feature lands on the player, not on the target (Rage)', async () => {
      t.equal(
        await player.evaluate(TARGET, { tokenIds: [monster.tokenId] }),
        [monster.tokenId],
        'the player targets the monster'
      );
      const used = await player.evaluate(USE_ACTIVITY, {
        actorId: hero.actorId,
        itemName: 'Rage',
        type: 'utility',
      });
      t.check(used.messageId, 'Rage made a chat card', used);
      const ownUuid = `Scene.${sceneId}.Token.${hero.tokenId}`;
      t.equal(used.targets, [ownUuid], "the card's targets");
      const applied = await gm2.evaluate(APPLY_CARD, {
        messageId: used.messageId,
        tray: 'effect-application',
      });
      t.check(applied.applied, "the GM pressed the card's Apply", applied);
      const mine = await gmPage.evaluate(ACTOR_STATE, { tokenId: hero.tokenId });
      const theirs = await gmPage.evaluate(ACTOR_STATE, { tokenId: monster.tokenId });
      t.check(
        mine.effects.some(n => /rag/i.test(n)),
        'the player is raging',
        mine.effects
      );
      t.check(!theirs.effects.some(n => /rag/i.test(n)), 'the monster is not', theirs.effects);
      await player.evaluate(TARGET, { tokenIds: [] });
    });

    /** @type {string} */
    let summonTokenId;
    await t.step(
      "the player's summon is placed, joins the fight under them and shares the turn",
      async () => {
        const beforeIds = await gmPage.evaluate(
          id => game.scenes.get(id).tokens.map(x => x.id),
          sceneId
        );
        const using = player.evaluate(USE_ACTIVITY, {
          actorId: hero.actorId,
          itemName: SUMMON_ITEM,
          type: 'summon',
        });
        const at = await own();
        // The map takes the click only once dnd5e shows the placement preview; click until used.
        let done = false;
        using.then(
          () => (done = true),
          () => (done = true)
        );
        for (let i = 0; i < 8 && !done; i++) {
          await sleep(1500);
          await clickMap(player, { x: at.centre.x, y: at.centre.y + at.grid * 2 });
          await sleep(1000);
        }
        t.check(done, 'the player placed the summon');
        await using;
        summonTokenId = await waitFor(
          async () =>
            await gmPage.evaluate(
              ({ id, beforeIds }) =>
                game.scenes
                  .get(id)
                  .tokens.find(x => !beforeIds.includes(x.id) && x.actor?.flags?.dnd5e?.summon)?.id,
              { id: sceneId, beforeIds }
            ),
          { label: "the summon's token", timeoutMs: 15000, intervalMs: 500 }
        );
        const now = await waitFor(
          async () => {
            const state = await gmPage.evaluate(FIGHT, {
              combatId: fight.id,
              flagScope: FLAG_SCOPE,
            });
            return state.turns.some(c => c.tokenId === summonTokenId) ? state : null;
          },
          { label: 'the summon in the fight', timeoutMs: 10000, intervalMs: 500 }
        );
        const i = now.turns.findIndex(c => c.tokenId === summonTokenId);
        t.equal(now.turns[i - 1]?.tokenId, hero.tokenId, 'the summon sits right under its owner');
        t.equal(now.turns[i].summonOf, now.turns[i - 1].id, 'and shares their turn');
        const landed = await player.evaluate(TOKEN_AT, { tokenId: summonTokenId });
        t.log(
          `summon placed at ${landed.x},${landed.y}; clicked at ${at.centre.x},${at.centre.y + at.grid * 2}`
        );
        // The placement click now and then lands squares away, even half off the map, where
        // Foundry refuses every move: put the summon on free floor two squares below its owner.
        await gmPage.evaluate(
          async ({ sceneId, summonTokenId, heroTokenId }) => {
            const scene = game.scenes.get(sceneId);
            const owner = scene.tokens.get(heroTokenId);
            await scene.tokens
              .get(summonTokenId)
              .update(
                { x: owner.x, y: owner.y + 2 * scene.grid.size },
                { animate: false, teleport: true }
              );
          },
          { sceneId, summonTokenId, heroTokenId: hero.tokenId }
        );
        await waitFor(
          async () =>
            (await player.evaluate(TOKEN_AT, { tokenId: summonTokenId })).x === (await own()).x,
          { label: 'the summon below its owner', timeoutMs: 8000, intervalMs: 500 }
        );
      }
    );

    await t.step('the player moves their summon on their turn', async () => {
      const moved = noteDrag(await dragToken(player, summonTokenId, 2));
      await waitFor(
        async () => (await player.evaluate(TOKEN_AT, { tokenId: summonTokenId })).x === moved.to.x,
        { label: `the summon at x ${moved.to.x}`, timeoutMs: 8000, intervalMs: 500 }
      );
    });

    await t.step('damage from the second GM reaches the player, halved by Rage', async () => {
      const full = await player.evaluate(ACTOR_STATE, { actorId: hero.actorId });
      await gm2.evaluate(TARGET, { tokenIds: [hero.tokenId] });
      const roll = await gm2.evaluate(MONSTER_DAMAGE, { tokenId: monster.tokenId });
      t.check(roll.messageId, 'the damage card', roll);
      const applied = await gm2.evaluate(APPLY_CARD, {
        messageId: roll.messageId,
        tray: 'damage-application',
      });
      t.check(applied.applied, 'the GM pressed Apply', applied);
      await gm2.evaluate(TARGET, { tokenIds: [] });
      const expected = full.hp - Math.floor(roll.total / 2);
      await waitFor(
        async () => (await player.evaluate(ACTOR_STATE, { actorId: hero.actorId })).hp === expected,
        {
          label: `the player's own sheet at ${expected} HP (rolled ${roll.total} ${roll.types})`,
          timeoutMs: 8000,
          intervalMs: 500,
        }
      );
    });

    await t.step('the next turn passes over the summon, then returns to the player', async () => {
      await gm2.evaluate(NEXT_TURN, { combatId: fight.id });
      await turnOf(monster.tokenId, "the monster's turn");
      await gm2.evaluate(NEXT_TURN, { combatId: fight.id });
      await turnOf(hero.tokenId, "the player's turn again");
    });

    await t.step('after the fight ends, the player moves freely', async () => {
      const ended = await gm2.evaluate(END_FIGHT, { combatId: fight.id });
      t.equal(
        ended.left.map(c => c.id),
        [fight.leftoverId],
        'only the empty fight is left'
      );
      await sleep(2000);
      const moved = noteDrag(await dragToken(player, hero.tokenId, 3));
      await waitFor(async () => (await own()).x === moved.to.x, {
        label: `the player's token at x ${moved.to.x}`,
        timeoutMs: 8000,
        intervalMs: 500,
      });
    });

    await t.step(
      "a GM's far drag of the player's token asks first; Cancel shows nothing",
      async () => {
        await gmPage.evaluate(id => game.scenes.get(id).activate(), sceneId);
        await sleep(1500);
        const start = await own();
        noteDrag(await dragToken(gmPage, hero.tokenId, 9));
        const answer = await gmPage.evaluate(ANSWER_MOVE_DIALOG, { action: 'cancel' });
        t.check(answer.asked, 'Foundry asked before moving it', {
          ...answer,
          start,
          now: await own(),
        });
        await sleep(2000);
        const after = await own();
        t.equal({ x: after.x, y: after.y }, { x: start.x, y: start.y }, 'what the player sees');
      }
    );

    await t.step("no module errors on the player's or the second GM's page", async () => {
      // Token Action HUD's own socket handler can fail on a second GM's page. Its one-line message
      // has no stack, so it is taken for ours (the module's console wrapper is its source).
      const theirs = /executing handler 'getData'/;
      const ours = joins
        .flatMap(j => j.consoleErrors())
        .filter(e => blamedOnBridge(e, FLAG_SCOPE) && !theirs.test(e.message));
      t.equal(
        ours.map(e => e.message),
        [],
        'module errors'
      );
    });
  },
};
