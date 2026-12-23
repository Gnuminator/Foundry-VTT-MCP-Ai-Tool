/**
 * exerciseActor's restore with a stub Foundry page (gm-actions.mjs runs only inside the page, so the
 * globals it reads are set up here).
 */
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { GM_ACTION_FUNCTIONS } from '../lib/gm-actions.mjs';
import { settleEffects } from '../lib/settle-effects.mjs';

const DELETE = Symbol('ForcedDeletion');
const GLOBALS = ['game', 'foundry', '_del'];
afterEach(() => {
  for (const name of GLOBALS) delete globalThis[name];
});

function flatten(obj, prefix = '', out = {}) {
  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object' && !Array.isArray(value)) flatten(value, path, out);
    else out[path] = value;
  }
  return out;
}

/** An actor whose rest writes a new spell slot key into its source, as a book module's method does. */
function stubActor() {
  const source = {
    spells: { spell1: { value: 2, override: null } },
    attributes: { hp: { value: 10, temp: 0 }, exhaustion: 0 },
  };
  const actor = {
    _source: { system: source },
    system: {
      get spells() {
        return source.spells;
      },
      get attributes() {
        return source.attributes;
      },
    },
    items: Object.assign([], { get: () => undefined }),
    itemTypes: { class: [] },
    effects: [],
    async update(changes) {
      for (const [path, value] of Object.entries(changes)) {
        const keys = path.replace(/^system\./, '').split('.');
        const last = keys.pop();
        let node = source;
        for (const key of keys) node = node[key] ??= {};
        if (value === DELETE) delete node[last];
        else node[last] = value;
      }
    },
    async shortRest() {
      source.spells.dragonmarked = { value: 0, override: null };
      source.spells.spell1.value = 4;
    },
    async deleteEmbeddedDocuments() {},
  };
  return actor;
}

test('restore removes a spell slot key that a rest added', async () => {
  const actor = stubActor();
  globalThis.game = { actors: new Map([['a', actor]]), messages: [] };
  globalThis.foundry = { utils: { flattenObject: obj => flatten(obj) } };
  globalThis._del = DELETE;

  const out = await GM_ACTION_FUNCTIONS.exerciseActor({
    actorId: 'a',
    op: 'rest',
    type: 'short',
    _helpers: { settleEffects: settleEffects.toString() },
  });

  assert.deepEqual(out.drift, []);
  assert.equal(out.restored, true);
  assert.deepEqual(actor._source.system.spells, { spell1: { value: 2, override: null } });
});
