/**
 * Table effects on real characters, as a GM gives them from the chat cards: Bless, Grappled and the
 * Sap mastery. Bless adds 1d4 to the blessed heroes' saving throws; Unarmed Strike's Grapple gives
 * Grappled and no speed. Neither dnd5e nor Automated Conditions applies Sap: the check is that a Sap
 * weapon's attack names the mastery to the table.
 *
 * Everything the scenario adds is removed again.
 */
import { monsterOf, tokenHeroes, waitFor } from '../lib/helpers.mjs';
import {
  ACTOR_STATE,
  APPLY_CARD,
  DELETE_MESSAGES,
  MESSAGE_IDS,
  TARGET,
  USE_ACTIVITY,
  VIEW_SCENE,
} from '../lib/table-pages.mjs';

/** Runs in the GM page: the formula of an attack roll by an actor's named weapon, and its card text. */
const ATTACK = async ({ actorId, itemName }) => {
  const known = new Set(game.messages.contents.map(m => m.id));
  const item = game.actors.get(actorId).items.getName(itemName);
  if (!item) return { error: `no item ${itemName}` };
  const activity = item.system.activities.contents.find(a => a.type === 'attack');
  const rolls = await activity.rollAttack({}, { configure: false }, {});
  await new Promise(r => setTimeout(r, 1500));
  const card = game.messages.contents.filter(m => !known.has(m.id)).pop();
  const li = card && document.querySelector(`li.chat-message[data-message-id="${card.id}"]`);
  return {
    formula: rolls?.[0]?.formula ?? card?.rolls?.[0]?.formula ?? '',
    text: `${card?.flavor ?? ''} ${li?.textContent ?? ''}`.replace(/\s+/g, ' ').trim(),
  };
};

/** Runs in the GM page: the formula of a Dexterity saving throw by an actor. */
const SAVE = async ({ actorId }) => {
  const rolls = await game.actors
    .get(actorId)
    .rollSavingThrow({ ability: 'dex' }, { configure: false }, {});
  return { formula: rolls?.[0]?.formula ?? '' };
};

/** Runs in the GM page: fill the actor's 1st-level spell slots; returns how many there were. */
const FILL_SLOTS = async ({ actorId }) => {
  const actor = game.actors.get(actorId);
  const slot = actor.system.spells.spell1;
  const was = slot.value;
  await actor.update({ 'system.spells.spell1.value': slot.max });
  return was;
};

/** Runs in the GM page: a Flail from the SRD pack on an actor with the flail mastery (Sap). */
const GIVE_FLAIL = async ({ actorIds }) => {
  const actor = actorIds
    .map(id => game.actors.get(id))
    .find(a => a.system.traits.weaponProf?.mastery?.value?.has('flail'));
  if (!actor) return { error: 'no hero has the flail mastery' };
  const pack = game.packs.get('dnd5e.equipment24');
  const entry = (await pack.getIndex()).find(e => e.name === 'Flail');
  const source = await pack.getDocument(entry._id);
  const [item] = await actor.createEmbeddedDocuments('Item', [
    { ...source.toObject(), system: { ...source.toObject().system, equipped: true } },
  ]);
  return { actorId: actor.id, itemId: item.id, mastery: item.system.mastery };
};

/** Runs in the GM page: take away what the scenario put on these actors. */
const CLEAN = async ({ actorIds, effects, flail }) => {
  for (const id of actorIds) {
    const actor = game.actors.get(id);
    const gone = actor.effects
      .filter(e => effects.includes(e.name) || e.statuses.has('concentrating'))
      .map(e => e.id);
    if (gone.length) await actor.deleteEmbeddedDocuments('ActiveEffect', gone);
  }
  if (flail) await game.actors.get(flail.actorId)?.items.get(flail.itemId)?.delete();
  for (const t of Array.from(game.user.targets)) t.setTarget(false, { releaseOthers: false });
};

/** @type {import('../lib/contract.mjs').Scenario} */
export default {
  id: 'table-effects',
  title: 'Table effects on real characters: Bless, Grappled and the Sap mastery from chat cards',
  sizes: ['smoke', 'full'],
  tags: ['module'],
  needs: ['heroes', 'monsters', 'scene'],
  tools: ['get-world-info'],
  timeoutMs: 240000,

  async run(t) {
    if (t.fake || !t.page) {
      await t.step('needs a real browser', async () =>
        t.skip('needs a real browser: a real Foundry GM page')
      );
      return;
    }
    const page = t.page;
    const sceneId = t.kit.scene.sceneId;
    const heroes = tokenHeroes(t.kit);
    const all = t.kit.heroes.filter(h => h.actorId && !h.buildError);
    const caster = heroes.find(h => /cleric/i.test(h.name));
    const grappler = heroes.find(h => /barbarian/i.test(h.name)) ?? heroes[0];
    if (!caster || heroes.length < 3) t.skip('needs three heroes with tokens and a cleric');
    const blessed = heroes.filter(h => h.actorId !== caster.actorId).slice(0, 3);
    const victim = monsterOf(t.kit, 'beast');

    await page.evaluate(VIEW_SCENE, { sceneId });
    const known = await page.evaluate(MESSAGE_IDS);
    // Bless spends a spell slot: fill the caster's, and give the old value back afterwards.
    const slots = await page.evaluate(FILL_SLOTS, { actorId: caster.actorId });
    t.cleanup(async () => {
      await page.evaluate(
        ([id, value]) => game.actors.get(id).update({ 'system.spells.spell1.value': value }),
        [caster.actorId, slots]
      );
    });
    /** @type {any} */
    let flail = null;
    t.cleanup(async () => {
      await page.evaluate(CLEAN, {
        actorIds: heroes.map(h => h.actorId),
        effects: ['Blessed', 'Grappled', 'Prone'],
        flail,
      });
      await page.evaluate(DELETE_MESSAGES, { known });
    });

    await t.step('Bless, applied from its card, adds 1d4 to each blessed save', async () => {
      const plain = await page.evaluate(SAVE, { actorId: blessed[0].actorId });
      t.check(plain.formula && !/1d4/.test(plain.formula), 'a save without Bless', plain);
      await page.evaluate(TARGET, { tokenIds: blessed.map(h => h.tokenId) });
      const used = await page.evaluate(USE_ACTIVITY, {
        actorId: caster.actorId,
        itemName: 'Bless',
        type: 'utility',
      });
      t.check(used.messageId, 'Bless made a card', used);
      const applied = await page.evaluate(APPLY_CARD, {
        messageId: used.messageId,
        tray: 'effect-application',
      });
      t.check(applied.applied, 'Apply was pressed', applied);
      for (const hero of blessed) {
        const state = await page.evaluate(ACTOR_STATE, { actorId: hero.actorId });
        t.check(state.effects.includes('Blessed'), `${hero.name} is blessed`, state.effects);
        const save = await page.evaluate(SAVE, { actorId: hero.actorId });
        t.check(/1d4/.test(save.formula), `${hero.name}'s save adds 1d4`, save);
      }
    });

    await t.step(
      "Grapple from Unarmed Strike's card leaves a hero Grappled with no speed",
      async () => {
        const hero = caster;
        const free = await page.evaluate(ACTOR_STATE, { actorId: hero.actorId });
        t.check(free.walk > 0, 'the hero can walk before', free);
        await page.evaluate(TARGET, { tokenIds: [hero.tokenId] });
        const used = await page.evaluate(USE_ACTIVITY, {
          actorId: grappler.actorId,
          itemName: 'Unarmed Strike',
          type: 'save',
        });
        t.check(used.messageId, 'Grapple made a card', used);
        const applied = await page.evaluate(APPLY_CARD, {
          messageId: used.messageId,
          tray: 'effect-application',
          only: ['Grappled'],
        });
        t.check(applied.applied, 'Apply was pressed', applied);
        const held = await waitFor(
          async () => {
            const state = await page.evaluate(ACTOR_STATE, { actorId: hero.actorId });
            return state.statuses.includes('grappled') ? state : null;
          },
          { label: 'Grappled on the hero', timeoutMs: 8000, intervalMs: 500 }
        );
        t.check(!held.statuses.includes('prone'), 'only Grappled was applied', held.statuses);
        t.equal(held.walk, 0, 'no speed while grappled');
      }
    );

    await t.step('a Sap weapon names its mastery when it attacks', async () => {
      flail = await page.evaluate(GIVE_FLAIL, { actorIds: all.map(h => h.actorId) });
      if (flail.error) t.skip(flail.error);
      t.equal(flail.mastery, 'sap', "the Flail's mastery");
      await page.evaluate(TARGET, { tokenIds: [victim.tokenId] });
      const hit = await page.evaluate(ATTACK, { actorId: flail.actorId, itemName: 'Flail' });
      t.check(/\bsap\b/i.test(hit.text), 'the attack card says Sap', hit);
    });
  },
};
