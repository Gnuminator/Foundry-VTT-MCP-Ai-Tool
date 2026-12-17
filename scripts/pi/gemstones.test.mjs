// Tests for the Gemstones pack (scripts/pi/remote/gemstones.js and stage 38, scripts/pi/remote/38-gemstones.sh):
//   node --test scripts/pi/gemstones.test.mjs
// - the GM script against a fake `game`: the pack, the 56 items and their attributes, players able to open the pack, a
//   second run changing nothing, a price the GM changed staying, the check mode;
// - the seven-book trim and baseline leaving the pack alone;
// - the stage as text: it asks for the snapshot, never takes APPLY from anything but 1, and bash -n parses it.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const remote = path.join(repo, 'scripts', 'pi', 'remote');
const source = readFileSync(path.join(remote, 'gemstones.js'), 'utf8');
const stage = readFileSync(path.join(remote, '38-gemstones.sh'), 'utf8');
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

const OPEN = { PLAYER: 'OBSERVER', TRUSTED: 'OBSERVER', ASSISTANT: 'OWNER', GAMEMASTER: 'OWNER' };

function fakeWorld({ withPack = false, ownership = OPEN } = {}) {
  const packs = new Map();
  const makePack = (name, own) => {
    const docs = new Map();
    const pack = {
      collection: `world.${name}`,
      locked: false,
      ownership: own,
      docs,
      relocks: 0,
      get index() {
        return { size: docs.size };
      },
      async getIndex() {
        return [...docs.values()].map(d => ({ _id: d._id, name: d.name, system: d.system }));
      },
      async configure(change) {
        if ('locked' in change) pack.locked = change.locked;
        if (change.ownership) pack.ownership = { ...change.ownership };
      },
    };
    packs.set(pack.collection, pack);
    return pack;
  };
  if (withPack) makePack('gemstones', ownership);
  const game = { packs: { get: id => packs.get(id) } };
  const Item = {
    async createDocuments(data, { pack, keepId }) {
      assert.equal(keepId, true);
      const target = packs.get(pack);
      assert.equal(target.locked, false, 'the pack is unlocked while writing');
      for (const d of data) target.docs.set(d._id, structuredClone(d));
      return data;
    },
  };
  const CompendiumCollection = {
    async createCompendium({ type, label, name, package: pkg }) {
      assert.deepEqual([type, label, name, pkg], ['Item', 'Gemstones', 'gemstones', 'world']);
      const p = makePack(name, {});
      p.locked = true; // prove that a locked pack is unlocked for the write and locked again
      return p;
    },
  };
  return { packs, game, Item, CompendiumCollection };
}

async function run(world, dryRun, prefix = '') {
  const lines = [];
  const fn = new AsyncFunction(
    'args',
    'game',
    'Item',
    'CompendiumCollection',
    `${prefix}${source}`
  );
  const result = await fn(
    { dryRun, log: t => lines.push(t) },
    world.game,
    world.Item,
    world.CompendiumCollection
  );
  return { result, lines };
}

describe('gemstones.js', () => {
  test('a dry run changes nothing', async () => {
    const w = fakeWorld();
    const { result } = await run(w, true);
    assert.deepEqual(result, { createPack: 1, add: 56, open: 0 });
    assert.equal(w.packs.size, 0);
  });

  test('the real run makes the open pack with 52 gems, 3 diamonds and the dust', async () => {
    const w = fakeWorld();
    const { result } = await run(w, false);
    assert.deepEqual(result, { createPack: 1, add: 56, open: 1 });
    const pack = w.packs.get('world.gemstones');
    assert.deepEqual(pack.ownership, OPEN);
    assert.equal(pack.locked, true, 'locked again afterwards');
    assert.equal(pack.docs.size, 56);
    const docs = [...pack.docs.values()];
    for (const d of docs) {
      assert.match(d._id, /^[A-Za-z0-9]{16}$/);
      assert.equal(d.type, 'loot');
      assert.match(d.img, /^icons\/commodities\/[a-z]+\/[\w-]+\.webp$/);
      assert.equal(d.system.weight.value, 0);
      assert.equal(d.system.rarity, '');
      assert.equal(d.system.price.denomination, 'gp');
    }
    const gems = docs.filter(d => !d.system.description.value);
    assert.equal(gems.length, 52, 'the DDB gems carry no text at all');
    for (const d of gems) assert.equal(d.system.type.value, 'gem');
    const byName = Object.fromEntries(docs.map(d => [d.name, d]));
    assert.equal(byName['Diamond'].system.price.value, 5000);
    assert.equal(byName['Diamond (300 gp)'].system.price.value, 300);
    assert.equal(byName['Diamond (500 gp)'].system.price.value, 500);
    assert.equal(byName['Diamond (1,000 gp)'].system.price.value, 1000);
    assert.equal(byName['Diamond dust (100 gp)'].system.price.value, 100);
    assert.equal(byName['Diamond dust (100 gp)'].system.type.value, 'material');
    const prices = new Set(gems.map(d => d.system.price.value));
    assert.deepEqual(
      [...prices].sort((a, b) => a - b),
      [10, 50, 100, 500, 1000, 5000]
    );
  });

  test('a second run changes nothing and keeps a price the GM changed', async () => {
    const w = fakeWorld();
    await run(w, false);
    const pack = w.packs.get('world.gemstones');
    const ruby = [...pack.docs.values()].find(d => d.name === 'Ruby');
    ruby.system.price.value = 4000;
    const before = JSON.stringify([...pack.docs.values()]);
    const { result, lines } = await run(w, false);
    assert.deepEqual(result, { createPack: 0, add: 0, open: 0 });
    assert.equal(JSON.stringify([...pack.docs.values()]), before);
    assert.ok(lines.some(l => l.includes('PRICE differs') && l.includes('Ruby')));
  });

  test('an item the GM renamed still counts as there', async () => {
    const w = fakeWorld();
    await run(w, false);
    const pack = w.packs.get('world.gemstones');
    [...pack.docs.values()].find(d => d.name === 'Ruby').name = 'Ruby (flawless)';
    const { result } = await run(w, false);
    assert.deepEqual(result, { createPack: 0, add: 0, open: 0 });
    await run(w, true, 'const CHECK_ONLY = true;\n');
  });

  test('a pack that players cannot open is opened, a missing item is added', async () => {
    const w = fakeWorld({ withPack: true, ownership: { PLAYER: 'NONE' } });
    const { result } = await run(w, false);
    assert.deepEqual(result, { createPack: 0, add: 56, open: 1 });
    assert.deepEqual(w.packs.get('world.gemstones').ownership, OPEN);
  });

  test('the check mode passes on a complete pack and names drift otherwise', async () => {
    const w = fakeWorld();
    await assert.rejects(run(w, true, 'const CHECK_ONLY = true;\n'), /DRIFT/);
    await run(w, false);
    const { lines } = await run(w, true, 'const CHECK_ONLY = true;\n');
    assert.ok(lines.at(-1).startsWith('no drift'));
    w.packs.get('world.gemstones').docs.delete([...w.packs.get('world.gemstones').docs.keys()][3]);
    await assert.rejects(run(w, true, 'const CHECK_ONLY = true;\n'), /DRIFT/);
  });

  test('the check mode never runs for real', async () => {
    await assert.rejects(run(fakeWorld(), false, 'const CHECK_ONLY = true;\n'), /check only/);
  });
});

describe('the seven-book scripts leave the pack alone', () => {
  for (const file of [
    'seven-books-trim.js',
    'seven-books-baseline.js',
    'seven-books-delete-legacy.js',
  ]) {
    test(file, () => {
      const text = readFileSync(path.join(remote, file), 'utf8');
      assert.ok(!/gemstones/i.test(text), 'never names the pack');
    });
  }
  test('the trim hides only dnd5e packs', () => {
    const text = readFileSync(path.join(remote, 'seven-books-trim.js'), 'utf8');
    assert.match(text, /p\.collection\.startsWith\('dnd5e\.'\)/);
  });
});

describe('stage 38', () => {
  const code = stage
    .split('\n')
    .filter(l => !l.trim().startsWith('#'))
    .join('\n');
  test('parses with bash -n', () => {
    const r = spawnSync('bash', ['-n', path.join(remote, '38-gemstones.sh')], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
  });
  test('a real run needs a recent snapshot; only the read-only check does not', () => {
    assert.match(code, /\[ "\$MODE" = check \] \|\| require_recent_snapshot/);
  });
  test('APPLY is exactly 1 and a GM_SCRIPT in the environment is ignored', () => {
    assert.match(code, /case "\$\{APPLY:-\}" in "" \| 1\) ;; \*\) die/);
    assert.match(code, /unset GM_SCRIPT/);
  });
  test('it needs the right world running and a quiet table before it exports the script', () => {
    const i = code.indexOf('require_quiet');
    assert.ok(i > 0);
    assert.ok(i < code.indexOf('export GM_SCRIPT DRY_RUN'));
    assert.match(code, /"\$running" = "\$WORLD"/);
  });
  test('it deletes nothing', () => {
    assert.ok(!/\brm\b|rm -|deleteCompendium|systemctl|docker (stop|rm|restart)/.test(code));
  });
});
