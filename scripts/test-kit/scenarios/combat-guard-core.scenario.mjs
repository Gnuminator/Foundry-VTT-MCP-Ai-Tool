/**
 * Does Foundry core still throw on a begun Combat? The module's combat-create guard exists because
 * a Combat created already begun (round 1) made `Combat#_onCreate` read `previous.round` of
 * undefined. This step takes the guard off in the GM page, creates such a Combat, records whether the
 * error still comes, puts the guard back and deletes the Combat. When core no longer throws, the
 * guard can go (packages/foundry-module/src/combat-create-guard.ts): the step fails with that advice.
 * Run it on each new Foundry build.
 */

/** Page code: runs with the guard off and always puts it back. */
const PROBE = async () => {
  const proto = CONFIG.Combat.documentClass.prototype;
  const wrapped = proto._onCreate;
  const off = wrapped?.[Symbol.for('foundry-mcp-bridge.combatCreateGuardOff')];
  if (!off) return { guarded: false };
  const messages = [];
  const origError = console.error;
  console.error = (...a) => {
    messages.push(a.map(x => String(x?.message ?? x)).join(' '));
    origError.apply(console, a);
  };
  const onRejection = e => messages.push(String(e.reason?.message ?? e.reason));
  const onError = e => messages.push(String(e.error?.message ?? e.message));
  window.addEventListener('unhandledrejection', onRejection);
  window.addEventListener('error', onError);
  const before = new Set(game.combats.map(c => c.id));
  let created = false;
  let rejected = null;
  let guardOff = false;
  let cleanup = null;
  try {
    if (off.inherited) delete proto._onCreate;
    else proto._onCreate = off.original;
    guardOff = proto._onCreate !== wrapped;
    try {
      await Combat.create({ active: false, round: 1, turn: 0 });
      created = true;
    } catch (e) {
      rejected = String(e?.message ?? e);
    }
    await new Promise(r => setTimeout(r, 500)); // the other clients and async hooks log late
  } finally {
    proto._onCreate = wrapped;
    console.error = origError;
    window.removeEventListener('unhandledrejection', onRejection);
    window.removeEventListener('error', onError);
    // A Combat the server made before core threw is not in the rejection: delete every new one.
    for (const c of game.combats.filter(x => !before.has(x.id))) {
      try {
        await c.delete();
      } catch (e) {
        cleanup = String(e?.message ?? e);
      }
    }
  }
  return {
    guarded: true,
    guardOff,
    restored: proto._onCreate === wrapped,
    created,
    rejected,
    cleanup,
    left: game.combats.filter(x => !before.has(x.id)).length,
    messages,
  };
};

/** @type {import('../lib/contract.mjs').Scenario} */
export default {
  id: 'combat-guard-core',
  title: 'Foundry core still throws on a Combat created already begun (the guard is still needed)',
  sizes: ['full'],
  tags: ['module'],
  needs: [],
  tools: [],
  timeoutMs: 60000,
  knownConsoleErrors: ["reading 'round'"],

  async run(t) {
    if (t.fake || !t.page) {
      await t.step('needs a real browser', async () =>
        t.skip('needs a real browser (the real Foundry GM page)')
      );
      return;
    }
    const page = t.page;
    let probe = null;
    await t.step('with the guard off, a begun Combat shows whether core still throws', async () => {
      const r = await page.evaluate(PROBE);
      probe = r;
      t.attach('combat-guard-core', r);
      t.check(
        r.guarded,
        'the module has not installed the combat guard on this world (see the install-failure log in main.ts)',
        r
      );
      t.check(r.guardOff, 'the guard could not be taken off, so the probe proves nothing', r);
      t.check(r.restored, 'the guard was not put back', r);
      const threw = [r.rejected, ...r.messages].some(m => /reading 'round'/.test(m ?? ''));
      t.check(
        threw,
        'core no longer throws on a begun Combat: remove the guard (combat-create-guard.ts, main.ts, its test and the changelog line)',
        r
      );
      return `core still throws (${r.rejected ?? r.messages[0]})`;
    });
    await t.step('the probe Combat is gone again', async () => {
      t.check(probe, 'the probe did not run');
      const r = probe;
      t.check(!r.cleanup && r.left === 0, `probe Combat left behind: ${r.cleanup ?? r.left}`, r);
    });
  },
};
