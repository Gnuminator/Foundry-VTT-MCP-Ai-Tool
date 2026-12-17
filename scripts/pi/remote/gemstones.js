// Adds the Gemstones pack: a player-visible world Item pack (world.gemstones, "Gemstones") with the 52 PHB 2014 gems and
// the diamonds and diamond dust that spell components ask for (Revivify, Raise Dead, Resurrection, Greater Restoration,
// Stoneskin). Backlog gem-pack (the user, 2026-12-17): DDB Importer's gem items came from PHB 2014, which the seven-book
// trim keeps out, so Danni found no Diamond. A GM script: the body of an async function that gets `args` ({ dryRun, log }),
// run by gm-script.sh through stage 38 (scripts/pi/remote/38-gemstones.sh) in the running world as the Assistant GM.
// Names, prices and icons only; no book text. The gems match DDB Importer's items: type loot, subtype gem, weight 0, no
// rarity, a core Foundry icon.
// A second run changes nothing: an item is matched by name (and carries flags.foundry-ai-tool.gemstone) and is never
// overwritten, so a price the GM changed by hand stays. The pack is opened to Player and Trusted (like world.player-items).
// The seven-book trim and baseline only ever touch aitool-content, dnd5e and world.player-*/linked-srd-*/legacy packs.
// The check mode (stage 38 MODE=check puts `const CHECK_ONLY = true;` in front of this file) is a dry run that throws when
// the pack or an item is missing.
if (typeof CHECK_ONLY !== 'undefined' && CHECK_ONLY && !args.dryRun)
  throw new Error('check only: this file is never a real run');
const PACK = 'world.gemstones';
const OPEN = { PLAYER: 'OBSERVER', TRUSTED: 'OBSERVER', ASSISTANT: 'OWNER', GAMEMASTER: 'OWNER' };
// [name, price in gp, icon below icons/commodities/, type.value (default gem), one plain line (default none)]
const ROWS = [
  ['Blue quartz', 10, 'stone/ore-chunk-blue.webp'],
  ['Jade', 100, 'stone/geode-raw-green.webp'],
  ['Blue Sapphire', 1000, 'gems/gem-faceted-diamond-blue.webp'],
  ['Black Sapphire', 5000, 'gems/gem-faceted-round-black.webp'],
  ['Citrine', 50, 'gems/gem-amber-insect-orange.webp'],
  ['Star Sapphire', 1000, 'gems/gem-rough-cushion-purple.webp'],
  ['Azurite', 10, 'stone/geode-raw-purple.webp'],
  ['Jasper', 50, 'gems/gem-oval-red.webp'],
  ['Jet', 100, 'stone/geode-raw-black.webp'],
  ['Alexandrite', 500, 'gems/gem-rough-tapered-purple.webp'],
  ['Chrysoprase', 50, 'gems/gem-fragments-rough-green.webp'],
  ['Lapis Lazuli', 10, 'gems/gem-rough-pendeloque-blue.webp'],
  ['Garnet', 100, 'gems/gem-cluster-red.webp'],
  ['Banded Agate', 10, 'gems/gem-rough-can-orange-red.webp'],
  ['Spinel', 100, 'gems/gem-cut-faceted-princess-purple.webp'],
  ['Diamond', 5000, 'gems/gem-faceted-round-white.webp'],
  ['Rhodochrosite', 10, 'gems/gem-fragments-pink.webp'],
  ['Coral', 100, 'stone/rock-chunk-pumice-white.webp'],
  ['Yellow sapphire', 1000, 'gems/gem-faceted-octagon-yellow.webp'],
  ['Pearl', 100, 'gems/pearl-natural.webp'],
  ['Eye agate', 10, 'gems/gem-rough-oval-orange.webp'],
  ['Onyx', 50, 'gems/gem-faceted-round-black.webp'],
  ['Fire Opal', 1000, 'gems/pearl-fire-swirl.webp'],
  ['Emerald', 1000, 'gems/gem-faceted-diamond-green.webp'],
  ['Bloodstone', 50, 'stone/geode-raw-red.webp'],
  ['Amber', 100, 'gems/gem-amber-insect-orange.webp'],
  ['Peridot', 500, 'gems/gem-cut-table-green.webp'],
  ['Opal', 1000, 'stone/clay-orange.webp'],
  ['Quartz', 50, 'stone/ore-chunk-white.webp'],
  ['Blue spinel', 500, 'stone/ore-chunk-blue.webp'],
  ['Topaz', 500, 'gems/gem-faceted-round-black.webp'],
  ['Black Opal', 1000, 'stone/geode-raw-black.webp'],
  ['Aquamarine', 500, 'stone/ore-chunk-blue.webp'],
  ['Black Pearl', 500, 'gems/pearl-purple-dark.webp'],
  ['Zircon', 50, 'gems/gem-faceted-diamond-blue.webp'],
  ['Malachite', 10, 'gems/gem-raw-rough-green-yellow.webp'],
  ['Carnelian', 50, 'gems/gem-faceted-radiant-red.webp'],
  ['Hematite', 10, 'gems/pearl-brown.webp'],
  ['Chalcedony', 50, 'gems/gem-cluster-blue-white.webp'],
  ['Ruby', 5000, 'gems/gem-cluster-red.webp'],
  ['Obsidian', 10, 'stone/geode-raw-black.webp'],
  ['Amethyst', 100, 'stone/geode-raw-purple.webp'],
  ['Jacinth', 5000, 'gems/gem-shattered-orange.webp'],
  ['Chrysoberyl', 100, 'gems/gem-rough-brilliant-green.webp'],
  ['Tiger Eye', 10, 'gems/gem-faceted-trillion-orange.webp'],
  ['Star Rose Quartz', 50, 'gems/pearl-natural.webp'],
  ['Moonstone', 50, 'gems/pearl-swirl-blue.webp'],
  ['Sardonyx', 50, 'gems/gem-rough-pendeloque-blue.webp'],
  ['Star Ruby', 1000, 'gems/gem-rough-square-red.webp'],
  ['Turquoise', 10, 'gems/gem-fragments-turquoise.webp'],
  ['Tourmaline', 100, 'gems/gem-faceted-radiant-teal.webp'],
  ['Moss agate', 10, 'materials/glass-orb-green.webp'],
  [
    'Diamond (300 gp)',
    300,
    'gems/gem-faceted-round-white.webp',
    'gem',
    'A diamond worth 300 gp, for the Revivify spell.',
  ],
  [
    'Diamond (500 gp)',
    500,
    'gems/gem-faceted-round-white.webp',
    'gem',
    'A diamond worth 500 gp, for the Raise Dead spell.',
  ],
  [
    'Diamond (1,000 gp)',
    1000,
    'gems/gem-faceted-round-white.webp',
    'gem',
    'A diamond worth 1,000 gp, for the Resurrection spell.',
  ],
  [
    'Diamond dust (100 gp)',
    100,
    'materials/powder-grey.webp',
    'material',
    'Diamond dust worth 100 gp, for the Stoneskin and Greater Restoration spells.',
  ],
];
// A stable 16-character id from the name, so a rerun and every world get the same ids (Foundry ids are [A-Za-z0-9]{16}).
const ALNUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const idOf = name => {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  let out = '';
  const s = `gemstones:${name.toLowerCase()}`;
  for (let i = 0; i < 16; i++) {
    for (const ch of s) {
      h1 = Math.imul(h1 ^ ch.charCodeAt(0) ^ i, 2654435761);
      h2 = Math.imul(h2 ^ ch.charCodeAt(0) ^ i, 1597334677);
    }
    out += ALNUM[((h1 ^ h2) >>> 0) % ALNUM.length];
  }
  return out;
};
const sorted = o =>
  JSON.stringify(Object.fromEntries(Object.entries(o ?? {}).sort(([a], [b]) => (a < b ? -1 : 1))));
const ownershipOf = p => JSON.parse(JSON.stringify(p.ownership ?? p.config?.ownership ?? {}));
const done = []; // the progress lines, so a failure can say how far the run got
const log = t => {
  done.push(t);
  args.log(t);
};
const check = typeof CHECK_ONLY !== 'undefined' && CHECK_ONLY;

const names = new Set(ROWS.map(r => r[0].toLowerCase()));
if (names.size !== ROWS.length) throw new Error('duplicate names in ROWS');
const ids = new Set(ROWS.map(r => idOf(r[0])));
if (ids.size !== ROWS.length) throw new Error('two names got the same id');
let pack = game.packs.get(PACK);
log(
  `PACK ${PACK}: ${pack ? `exists (${pack.index.size} items)` : 'missing, the real run creates it'}`
);
const have = new Map();
if (pack) for (const e of await pack.getIndex({ fields: ['system.price'] })) have.set(e._id, e);
// Present when the id is ours (a renamed item still counts) or the name matches.
const find = r =>
  have.get(idOf(r[0])) ?? [...have.values()].find(e => e.name.toLowerCase() === r[0].toLowerCase());
const missing = ROWS.filter(r => !find(r));
const drift = ROWS.filter(r => {
  const e = find(r);
  return e && e.system?.price?.value !== r[1];
}).map(r => r[0]);
const closed = Boolean(pack) && sorted(ownershipOf(pack)) !== sorted(OPEN);
log(
  `ITEMS: ${ROWS.length - missing.length} of ${ROWS.length} there, ${missing.length} to add${missing.length ? ` (${missing.map(r => r[0]).join(', ')})` : ''}`
);
if (drift.length) log(`PRICE differs from the list (left as it is): ${drift.join(', ')}`);
if (closed) log('OWNERSHIP: players cannot open the pack yet, the real run opens it');

if (args.dryRun) {
  const result = { createPack: pack ? 0 : 1, add: missing.length, open: closed ? 1 : 0 };
  if (check && (result.createPack || result.add || result.open))
    throw new Error(
      `DRIFT: the Gemstones pack is not complete ${JSON.stringify(result)}; run stage 38 (dry run first)\n${done.join('\n')}`
    );
  log(check ? 'no drift: the Gemstones pack is complete' : 'DRY RUN: nothing changed');
  return result;
}

const made = { createPack: 0, add: 0, open: 0 };
if (!pack) {
  pack = await CompendiumCollection.createCompendium({
    type: 'Item',
    label: 'Gemstones',
    name: 'gemstones',
    package: 'world',
  });
  made.createPack = 1;
  log(`CREATED ${pack.collection}`);
}
if (sorted(ownershipOf(pack)) !== sorted(OPEN)) {
  await pack.configure({ ownership: OPEN });
  made.open = 1;
  log('OPENED to Player and Trusted (observer)');
}
if (missing.length) {
  const docs = missing.map(([name, gp, icon, kind = 'gem', line = '']) => ({
    _id: idOf(name),
    name,
    type: 'loot',
    img: `icons/commodities/${icon}`,
    system: {
      description: { value: line ? `<p>${line}</p>` : '', chat: '' },
      quantity: 1,
      weight: { value: 0, units: 'lb' },
      price: { value: gp, denomination: 'gp' },
      rarity: '',
      identified: true,
      type: { value: kind, subtype: '' },
    },
    flags: { 'foundry-ai-tool': { gemstone: name } },
  }));
  const wasLocked = pack.locked;
  if (wasLocked) await pack.configure({ locked: false });
  try {
    const created = await Item.createDocuments(docs, { pack: pack.collection, keepId: true });
    if (created.length !== docs.length)
      throw new Error(`created ${created.length} of ${docs.length}`);
  } finally {
    if (wasLocked) await pack.configure({ locked: true });
  }
  made.add = docs.length;
  log(`ADDED ${docs.length} items (now ${pack.index.size})`);
}
return made;
