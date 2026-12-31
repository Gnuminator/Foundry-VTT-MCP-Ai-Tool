/**
 * The test world of the table cases for `npm run tool-eval -- --live` (see docs/dev/DEV-SETUP.md).
 * Paste this whole file into the browser console of a GM on a test server (never a real world).
 * It makes the invented party, a Specter and a Mimic, the scene "Table Test" and one damage roll,
 * and resets them when run again. `tableWorld.startFight()` leaves a finished fight running.
 */
/* global Actor, ChatMessage, CONFIG, Combat, Folder, Scene, game */
(() => {
  const FOLDER = 'Tool eval table';
  const SCENE = 'Table Test';

  async function folder() {
    return (
      game.folders.find(f => f.type === 'Actor' && f.name === FOLDER) ??
      Folder.create({ name: FOLDER, type: 'Actor' })
    );
  }

  async function fromPack(packId, name) {
    const pack = game.packs.get(packId);
    const entry = (await pack.getIndex()).find(e => e.name === name);
    if (!entry) throw new Error(`No "${name}" in ${packId}`);
    return pack.getDocument(entry._id);
  }

  async function character(folderId, name, level, hp, extra = {}) {
    const [actor] = await Actor.createDocuments([
      {
        name,
        type: 'character',
        folder: folderId,
        system: {
          attributes: { hp: { value: hp, max: hp } },
          abilities: {
            str: { value: 16 },
            dex: { value: 14 },
            con: { value: 14 },
            wis: { value: 16 },
          },
          ...extra,
        },
        flags: { world: { tableEval: true } },
        prototypeToken: { actorLink: true, disposition: 1 },
      },
    ]);
    await actor.createEmbeddedDocuments('Item', [
      { name: `Level ${level}`, type: 'class', system: { identifier: 'level', levels: level } },
    ]);
    return actor;
  }

  async function monster(folderId, name) {
    const doc = await fromPack('dnd5e.actors24', name);
    const data = game.actors.fromCompendium(doc);
    data.folder = folderId;
    data.flags = { ...data.flags, world: { tableEval: true } };
    return Actor.create(data);
  }

  async function build() {
    const old = game.actors.filter(a => a.flags.world?.tableEval);
    for (const c of game.combats.filter(c => c.scene?.name === SCENE)) await c.delete();
    const oldScene = game.scenes.getName(SCENE);
    if (oldScene) await oldScene.delete();
    if (old.length) await Actor.deleteDocuments(old.map(a => a.id));
    await ChatMessage.deleteDocuments(game.messages.map(m => m.id));
    const f = (await folder()).id;

    const aldric = await character(f, 'Aldric', 5, 38);
    await aldric.createEmbeddedDocuments('Item', [
      (await fromPack('dnd5e.spells24', 'Bless')).toObject(),
    ]);
    const vex = await character(f, 'Vex', 5, 27);
    const thorn = await character(f, 'Thorn', 5, 44);
    const brakka = await character(f, 'Brakka', 5, 52, {
      traits: { dr: { value: ['bludgeoning', 'piercing', 'slashing'] } },
    });
    await brakka.createEmbeddedDocuments('Item', [
      {
        name: 'Rage',
        type: 'feat',
        system: { uses: { max: '3', spent: 2, recovery: [{ period: 'lr', type: 'recoverAll' }] } },
      },
    ]);
    const specter = await monster(f, 'Specter');
    const mimic = await monster(f, 'Mimic');

    const scene = await Scene.create({
      name: SCENE,
      width: 2000,
      height: 1500,
      grid: { size: 100 },
      tokenVision: false,
    });
    const actors = [aldric, vex, thorn, brakka, specter, mimic];
    const tokens = [];
    for (const [i, actor] of actors.entries()) {
      tokens.push((await actor.getTokenDocument({ x: 300 + i * 200, y: 600 })).toObject());
    }
    await scene.createEmbeddedDocuments('Token', tokens);
    await scene.activate();

    // The Mimic bit Brakka: 8 piercing and 7 acid; piercing is resisted, so 11 came off.
    const parts = [
      { formula: '8', type: 'piercing' },
      { formula: '7', type: 'acid' },
    ];
    const rolls = [];
    for (const p of parts) {
      const roll = new CONFIG.Dice.DamageRoll(p.formula, {}, { type: p.type });
      await roll.evaluate();
      rolls.push(roll);
    }
    await ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor: mimic }),
      flavor: 'Bite damage against Brakka',
      rolls,
    });
    await brakka.applyDamage(parts.map(p => ({ value: Number(p.formula), type: p.type })));
    console.log('Table world ready.', { hpOfBrakka: brakka.system.attributes.hp.value });
  }

  async function startFight() {
    const scene = game.scenes.getName(SCENE);
    const combat = await Combat.create({ scene: scene.id, active: true });
    await combat.createEmbeddedDocuments(
      'Combatant',
      scene.tokens.map(t => ({ tokenId: t.id, sceneId: scene.id, actorId: t.actorId }))
    );
    await combat.rollAll();
    await combat.startCombat();
    for (const name of ['Specter', 'Mimic']) {
      await game.actors.getName(name)?.update({ 'system.attributes.hp.value': 0 });
    }
    for (const t of scene.tokens) {
      if (['Specter', 'Mimic'].includes(t.name))
        await t.actor.update({ 'system.attributes.hp.value': 0 });
    }
    console.log('A finished fight is still running.');
  }

  globalThis.tableWorld = { build, startFight };
  return build();
})();
