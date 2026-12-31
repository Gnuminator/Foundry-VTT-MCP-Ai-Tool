/**
 * The test world of the table cases for `npm run tool-eval -- --live` (see docs/dev/DEV-SETUP.md).
 * Paste this whole file into the browser console of a GM on a test server (never a real world);
 * it refuses anything but the world ai-tool-test on localhost ports 30001 to 30003.
 * It makes the invented party, a Specter and a Mimic, the scene "Table Test" and one damage roll,
 * and resets them when run again. `tableWorld.startFight()` leaves a finished fight running.
 */
/* global Actor, ChatMessage, CONFIG, CONST, Combat, Folder, Scene, game, location */
(() => {
  // It deletes chat and scenes: refuse anything but the test world on a local test server.
  const testServer =
    ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname) &&
    ['30001', '30002', '30003'].includes(location.port);
  if (!game.user.isGM || !testServer || game.world.id !== 'ai-tool-test') {
    throw new Error('table-world.js runs only for a GM in ai-tool-test on a local test server');
  }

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

  async function character(folderId, name, className, hp, extra = {}) {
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
      {
        name: className,
        type: 'class',
        system: { identifier: className.toLowerCase(), levels: 5 },
      },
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

    const aldric = await character(f, 'Aldric', 'Cleric', 38);
    await aldric.createEmbeddedDocuments('Item', [
      (await fromPack('dnd5e.spells24', 'Bless')).toObject(),
    ]);
    const vex = await character(f, 'Vex', 'Rogue', 27);
    const thorn = await character(f, 'Thorn', 'Fighter', 44);
    const brakka = await character(f, 'Brakka', 'Barbarian', 52);
    await brakka.createEmbeddedDocuments('ActiveEffect', [
      {
        name: 'Raging',
        img: 'icons/svg/aura.svg',
        changes: ['bludgeoning', 'piercing', 'slashing'].map(value => ({
          key: 'system.traits.dr.value',
          mode: CONST.ACTIVE_EFFECT_MODES.ADD,
          value,
        })),
      },
    ]);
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
    // The Mimic stands next to Thorn, so a grab is possible without moving.
    const places = [
      [aldric, 3, 6],
      [vex, 5, 6],
      [thorn, 9, 6],
      [mimic, 10, 6],
      [brakka, 9, 8],
      [specter, 13, 4],
    ];
    const tokens = [];
    for (const [actor, gx, gy] of places) {
      tokens.push((await actor.getTokenDocument({ x: gx * 100, y: gy * 100 })).toObject());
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
    // Only the tokens of this scene: a same-named actor elsewhere in the world stays untouched.
    for (const t of scene.tokens) {
      if (['Specter', 'Mimic'].includes(t.name))
        await t.actor.update({ 'system.attributes.hp.value': 0 });
    }
    console.log('A finished fight is still running.');
  }

  globalThis.tableWorld = { build, startFight };
  return build();
})();
