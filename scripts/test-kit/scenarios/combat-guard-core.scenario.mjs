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
  window.addEventListener('unhandledrejection', onRejection);
  let combat = null;
  let rejected = null;
  try {
    if (off.inherited) delete proto._onCreate;
    else proto._onCreate = off.original;
    try {
      combat = await Combat.create({ active: false, round: 1, turn: 0 });
    } catch (e) {
      rejected = String(e?.message ?? e);
    }
    await new Promise(r => setTimeout(r, 500)); // the other clients and async hooks log late
  } finally {
    proto._onCreate = wrapped;
    console.error = origError;
    window.removeEventListener('unhandledrejection', onRejection);
    if (combat?.id && game.combats.get(combat.id)) await game.combats.get(combat.id).delete();
  }
  return {
    guarded: true,
    restored: proto._onCreate === wrapped,
    created: !!combat,
    rejected,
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
    await t.step('with the guard off, a begun Combat shows whether core still throws', async () => {
      const r = await page.evaluate(PROBE);
      t.attach('combat-guard-core', r);
      t.check(r.guarded, 'the module has not installed the combat guard on this world', r);
      t.check(r.restored, 'the guard was not put back', r);
      const threw = [r.rejected, ...r.messages].some(m => /reading 'round'|previous/.test(m ?? ''));
      t.check(
        threw,
        'core no longer throws on a begun Combat: remove the guard (combat-create-guard.ts, main.ts, its test and the changelog line)',
        r
      );
      return `core still throws (${r.rejected ?? r.messages[0]})`;
    });
    await t.step('no begun Combat is left behind', async () => {
      const left = await page.evaluate(
        () => game.combats.contents.filter(c => c.round === 1 && !c.combatants.size).length
      );
      t.check(left === 0, `${left} empty begun Combat left`, left);
    });
  },
};
