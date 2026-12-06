/**
 * settleEffects (the effect sweep at the end of exerciseActor's restore) with a stub actor and a
 * fake clock. Also checks that its source survives the trip into the page (gm.mjs helperSources,
 * rebuilt with `new Function` in exerciseActor).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { settleEffects } from '../lib/settle-effects.mjs';
import { helperSources } from '../lib/gm.mjs';

/** A fake clock: `sleep` moves time and runs the writes scheduled for it. */
function fakeClock() {
  const clock = {
    t: 0,
    /** @type {Array<{at: number, fn: () => void}>} */
    due: [],
    now: () => clock.t,
    at: (/** @type {number} */ at, /** @type {() => void} */ fn) => clock.due.push({ at, fn }),
    sleep: async (/** @type {number} */ ms) => {
      clock.t += ms;
      for (const d of clock.due.filter(x => x.at <= clock.t)) d.fn();
      clock.due = clock.due.filter(x => x.at > clock.t);
    },
  };
  return clock;
}

/** @param {Array<{id: string, name: string}>} start */
function stubActor(start) {
  const actor = {
    effects: [...start],
    /** @type {string[][]} */
    deletes: [],
    failDelete: false,
    add: (/** @type {string} */ id, name = id) => actor.effects.push({ id, name }),
    deleteEmbeddedDocuments: async (/** @type {string} */ type, /** @type {string[]} */ ids) => {
      assert.equal(type, 'ActiveEffect');
      if (actor.failDelete) throw new Error('refused');
      actor.deletes.push(ids);
      actor.effects = actor.effects.filter(e => !ids.includes(e.id));
    },
  };
  return actor;
}

test('an effect that is already there is deleted, one that was there before stays', async () => {
  const actor = stubActor([
    { id: 'old', name: 'Bloodied' },
    { id: 'new', name: 'Concentrating' },
  ]);
  const clock = fakeClock();
  const out = await settleEffects(actor, ['old'], { sleep: clock.sleep, now: clock.now });
  assert.deepEqual(out, { deleted: ['Concentrating'] });
  assert.deepEqual(
    actor.effects.map(e => e.id),
    ['old']
  );
  assert.equal(clock.t, 0, 'with no quiet time it sweeps once and does not wait');
});

test('an effect that lands after the use returned is deleted too (the 2026-12-06 Faerie Dragon race)', async () => {
  const actor = stubActor([{ id: 'old', name: 'Bloodied' }]);
  const clock = fakeClock();
  clock.at(100, () => actor.add('late', 'Invisible'));
  // A restore that swept only once would end here with the late effect still on the actor.
  const out = await settleEffects(actor, ['old'], {
    sleep: clock.sleep,
    now: clock.now,
    quietMs: 150,
  });
  assert.deepEqual(out.deleted, ['Invisible']);
  assert.deepEqual(
    actor.effects.map(e => e.id),
    ['old']
  );
  // 100 ms until it landed, then 150 ms quiet.
  assert.ok(clock.t >= 250, `waited ${clock.t} ms`);
});

test('an effect the system removed is an error, not recreated', async () => {
  const actor = stubActor([]);
  const clock = fakeClock();
  await assert.rejects(
    settleEffects(actor, ['gone'], { sleep: clock.sleep, now: clock.now }),
    /effects that were there are gone: gone/
  );
});

test('a delete that fails is an error and the wait still ends', async () => {
  const actor = stubActor([{ id: 'new', name: 'Stuck' }]);
  actor.failDelete = true;
  const clock = fakeClock();
  await assert.rejects(
    settleEffects(actor, [], { sleep: clock.sleep, now: clock.now, quietMs: 100, timeoutMs: 400 }),
    /refused/
  );
  assert.ok(clock.t <= 500, `waited ${clock.t} ms`);
});

test('an effect that keeps coming back ends at the timeout', async () => {
  const actor = stubActor([]);
  const clock = fakeClock();
  const origSleep = clock.sleep;
  clock.sleep = async ms => {
    actor.add(`e${clock.t}`);
    await origSleep(ms);
  };
  const out = await settleEffects(actor, [], {
    sleep: clock.sleep,
    now: clock.now,
    quietMs: 150,
    timeoutMs: 600,
  });
  assert.ok(out.deleted.length > 1);
  assert.ok(clock.t >= 600 && clock.t < 700, `waited ${clock.t} ms`);
});

test('helperSources sends exerciseActor a settleEffects that works rebuilt from its source', async () => {
  const sources = helperSources('exerciseActor');
  assert.deepEqual(Object.keys(sources), ['settleEffects']);
  // What exerciseActor does in the page: no module scope is reachable from the rebuilt function.
  const rebuilt = new Function(`return (${sources.settleEffects});`)();
  const actor = stubActor([{ id: 'x', name: 'X' }]);
  const clock = fakeClock();
  const out = await rebuilt(actor, [], { sleep: clock.sleep, now: clock.now });
  assert.deepEqual(out.deleted, ['X']);
});
