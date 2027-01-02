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

const SECOND_GM = 'Claude';
const SUMMON_ITEM = 'Kit Table Summon';
const FLAG_SCOPE = 'foundry-mcp-bridge';
const TOKENBAR = 'monks-tokenbar';
const NYT = 'NotYourTurn';

const sleep = ms => new Promise(r => setTimeout(r, ms));

/**
 * Runs in the kit GM page: everything the fight needs that a kit world lacks, and what it was before:
 * summoning allowed, players may create tokens, the player's character, the recorded module settings,
 * a summon feature on the player's hero and the hero's token with vision.
 */
const SET_UP = async ({ playerName, actorId, tokenId, sceneId, monsterActorId, name, wanted }) => {
  const user = game.users.getName(playerName);
  const actor = game.actors.get(actorId);
  const scene = game.scenes.get(sceneId);
  const token = scene.tokens.get(tokenId);
  const before = {
    allowSummoning: game.settings.get('dnd5e', 'allowSummoning'),
    tokenCreate: [...(game.permissions.TOKEN_CREATE ?? [])],
    character: user.character?.id ?? null,
    settings: [],
    hp: actor.system.attributes.hp.value,
    rageSpent: actor.items.getName('Rage')?.system.uses?.spent ?? 0,
    sight: token.sight.enabled,
    position: { x: token.x, y: token.y },
    actorIds: game.actors.map(a => a.id),
    tokenIds: scene.tokens.map(t => t.id),
  };
  await game.settings.set('dnd5e', 'allowSummoning', true);
  const role = CONST.USER_ROLES.PLAYER;
  await game.settings.set('core', 'permissions', {
    ...game.permissions,
    TOKEN_CREATE: [...new Set([...before.tokenCreate, role])],
  });
  await user.update({ character: actorId });
  for (const [moduleId, settings] of Object.entries(wanted)) {
    if (!game.modules.get(moduleId)?.active) continue;
    for (const [key, value] of Object.entries(settings)) {
      before.settings.push([moduleId, key, game.settings.get(moduleId, key)]);
      await game.settings.set(moduleId, key, value);
    }
  }
  await token.update({ 'sight.enabled': true });
  // The player owns what they summon, as with a real Find Familiar or cannon actor.
  const summoned = game.actors.get(monsterActorId);
  before.summonLevel = summoned.ownership[user.id] ?? 0;
  await summoned.update({ [`ownership.${user.id}`]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER });
  await actor.update({ 'system.attributes.hp.value': actor.system.attributes.hp.max });
  const rage = actor.items.getName('Rage');
  if (rage) await rage.update({ 'system.uses.spent': 0 });
  const activityId = foundry.utils.randomID();
  const [item] = await actor.createEmbeddedDocuments('Item', [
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
  return { ...before, itemId: item.id };
};

/** Runs in the kit GM page: put everything `SET_UP` recorded back and remove what the run added. */
const TEAR_DOWN = async ({ playerName, actorId, tokenId, sceneId, monsterActorId, before }) => {
  const actor = game.actors.get(actorId);
  const userId = game.users.getName(playerName).id;
  await game.actors.get(monsterActorId)?.update({ [`ownership.${userId}`]: before.summonLevel });
  const scene = game.scenes.get(sceneId);
  const combats = game.combats.map(c => c.id);
  if (combats.length) await Combat.deleteDocuments(combats);
  const added = scene.tokens.filter(t => !before.tokenIds.includes(t.id)).map(t => t.id);
  if (added.length) await scene.deleteEmbeddedDocuments('Token', added);
  for (const a of game.actors.filter(a => !before.actorIds.includes(a.id))) await a.delete();
  await actor.items.get(before.itemId)?.delete();
  const effects = actor.effects.filter(e => ['Rage', 'Raging'].includes(e.name)).map(e => e.id);
  if (effects.length) await actor.deleteEmbeddedDocuments('ActiveEffect', effects);
  await actor.update({ 'system.attributes.hp.value': before.hp });
  await actor.items.getName('Rage')?.update({ 'system.uses.spent': before.rageSpent });
  await scene.tokens
    .get(tokenId)
    ?.update(
      { 'sight.enabled': before.sight, ...before.position },
      { animate: false, teleport: true }
    );
  for (const [moduleId, key, value] of before.settings) {
    await game.settings.set(moduleId, key, value);
  }
  await game.settings.set('dnd5e', 'allowSummoning', before.allowSummoning);
  await game.settings.set('core', 'permissions', {
    ...game.permissions,
    TOKEN_CREATE: before.tokenCreate,
  });
  await game.users.getName(playerName).update({ character: before.character });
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
      await t.step('needs a real browser', async () => t.skip('needs real Foundry pages'));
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
    const before = await gmPage.evaluate(SET_UP, {
      playerName,
      actorId: hero.actorId,
      tokenId: hero.tokenId,
      sceneId,
      monsterActorId: summonActor.actorId,
      name: SUMMON_ITEM,
      wanted: {
        [TOKENBAR]: recordedWorldSettings(TOKENBAR),
        [NYT]: recordedWorldSettings(NYT),
      },
    });
    t.cleanup(async () => {
      await gmPage.evaluate(TEAR_DOWN, {
        playerName,
        actorId: hero.actorId,
        tokenId: hero.tokenId,
        sceneId,
        monsterActorId: summonActor.actorId,
        before,
      });
      await gmPage.evaluate(DELETE_MESSAGES, { known });
    });

    /** @type {import('playwright-core').Page} */
    let player;
    /** @type {import('playwright-core').Page} */
    let gm2;
    await t.step('the player and a second GM are at the table, on the kit scene', async () => {
      player = (await t.joinFoundry(playerName)).page;
      gm2 = (await t.joinFoundry(SECOND_GM)).page;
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
      const now = await gmPage.evaluate(FIGHT, { combatId: fight.id, flagScope: FLAG_SCOPE });
      t.equal(now.current, hero.tokenId, 'the player is up first');
      await waitFor(
        async () => {
          const events = await t.tool('get-recent-events', { limit: 20 });
          return JSON.stringify(events).includes('combat-start');
        },
        { label: 'the fight start in the recorded events', timeoutMs: 10000 }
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
      const moved = await dragToken(player, summonTokenId, 2);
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
      await sleep(1000);
      let now = await gmPage.evaluate(FIGHT, { combatId: fight.id, flagScope: FLAG_SCOPE });
      t.equal(now.current, monster.tokenId, "the monster's turn");
      await gm2.evaluate(NEXT_TURN, { combatId: fight.id });
      await sleep(1000);
      now = await gmPage.evaluate(FIGHT, { combatId: fight.id, flagScope: FLAG_SCOPE });
      t.equal(now.current, hero.tokenId, "the player's turn again");
    });

    await t.step('after the fight ends, the player moves freely', async () => {
      const ended = await gm2.evaluate(END_FIGHT, { combatId: fight.id });
      t.equal(
        ended.left.map(c => c.id),
        [fight.leftoverId],
        'only the empty fight is left'
      );
      await sleep(2000);
      const moved = await dragToken(player, hero.tokenId, 3);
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
        await dragToken(gmPage, hero.tokenId, 9);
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
  },
};
