// Lets players make their own level-1 characters in Actor Studio (decisions D-112 and D-113). Run by stage 13
// (scripts/pi/remote/13-player-creation.sh) once per world, while Foundry runs that world; it can also be run
// by hand with the same environment. A headless Chromium joins the world as its GM (the same way
// assistant-gm.mjs does) and sets, through Foundry's own settings API:
//   - core.permissions: ACTOR_CREATE includes the Player and Trusted Player roles (the roles already there stay);
//   - Actor Studio, world settings: enableEquipmentSelection = true, and compendiumSources as the seven-book trim
//     leaves them (the user, 2026-11-03; stage 22): species, backgrounds, classes, subclasses, feats and spells list
//     the Player's Handbook pack plus the matching aitool-content pack, items and equipment list the Player's Handbook
//     equipment plus aitool-content.items, and no list holds a dnd5e.* pack (a pack that is not in the world is left
//     out of the list; every key not named here keeps its value). Once the seven-book baseline is applied (stage 22
//     MODE=baseline: the six world.player-* packs exist and Player can open them) every kind lists the one world pack
//     for its type instead; hidden again (baseline-undo), the next run goes back to the module packs;
//   - Actor Studio, world settings: the ability score methods our table uses (the user, 2026-11-02): allowStandardArray
//     and allowPointBuy on, allowManualInput and allowRolling off (David saw only manual entry offered);
//   - Actor Studio's per-user usage-tracking: every saved value that is not false becomes false.
// It prints the values before and after, reloads the world and reads them back, and exits 1 on any mismatch.
// A second run changes nothing. Passwords are never printed.
//
// Environment: TOOL_APP (the built tool, for playwright-core), FOUNDRY_URL (default http://127.0.0.1:30000),
// CHROMIUM (default /usr/bin/chromium), GM_USER, GM_PASSWORD, WORLD (the world id that must be running).

import { createRequire } from 'node:module';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const env = (name, fallback) => {
  const value = process.env[name] ?? fallback;
  if (value === undefined) throw new Error(`${name} is not set`);
  return value;
};

// Foundry 14.368 types the user name into a text field; 14.369 picks it from a list (same as the kit's joinGame).
// Returns 'ok', or on 14.369 'online' (the option is disabled) or 'missing' without touching the form, so a caller can
// say why instead of waiting out a select timeout.
async function typeJoinUser(page, user) {
  const name = page.locator('#join-username');
  const state = await name.evaluate((el, u) => {
    if (el.tagName !== 'SELECT') return 'input';
    const option = Array.from(el.options).find(o => o.textContent.trim() === u);
    return !option ? 'missing' : option.disabled ? 'online' : 'select';
  }, user);
  if (state === 'select') {
    await name.selectOption({ label: user });
  } else if (state === 'input') {
    await name.fill(user);
    await page.keyboard.press('Escape'); // closes the name autocomplete
  } else {
    return state;
  }
  return 'ok';
}

const FOUNDRY_URL = env('FOUNDRY_URL', 'http://127.0.0.1:30000').replace(/\/$/, '');
const MODULE_ID = 'foundryvtt-actor-studio';
const EQUIPMENT_PACK = 'dnd-players-handbook.equipment';
const PHB = 'dnd-players-handbook';
const CONTENT = 'aitool-content';
const FORGE = 'dnd-forge-artificer'; // Eberron: Forge of the Artificer (2026-12-19): the 2024 Artificer and its options
// Actor Studio's compendiumSources, by kind, for the seven-book trim. A pack that the world lacks is left out of its list.
export const SOURCE_TARGETS = {
  races: [`${PHB}.origins`, `${FORGE}.options`, `${CONTENT}.species`],
  racialFeatures: [`${PHB}.origins`, `${FORGE}.options`, `${CONTENT}.species`],
  backgrounds: [`${PHB}.origins`, `${FORGE}.options`, `${CONTENT}.backgrounds`],
  classes: [`${PHB}.classes`, `${FORGE}.options`, `${CONTENT}.classes`],
  subclasses: [`${PHB}.classes`, `${FORGE}.options`, `${CONTENT}.classes`],
  feats: [`${PHB}.feats`, `${FORGE}.options`, `${CONTENT}.feats`],
  spells: [`${PHB}.spells`, `${FORGE}.options`, `${CONTENT}.spells`],
  items: [EQUIPMENT_PACK, `${FORGE}.items`, `${CONTENT}.items`],
  equipment: [EQUIPMENT_PACK, `${FORGE}.items`, `${CONTENT}.items`],
};
// After the seven-book baseline (stage 22 MODE=baseline) every kind lists the one world pack for its item type instead.
// Used only when all six packs exist and players can open them (readState's baselineReady); undo hides them, and the
// next run of this stage then goes back to SOURCE_TARGETS.
const wp = n => `world.player-${n}`;
export const BASELINE_TARGETS = {
  races: [wp('species')],
  racialFeatures: [wp('species'), wp('items')], // species traits are feat-type entries, which the baseline puts in items
  backgrounds: [wp('backgrounds')],
  classes: [wp('classes')],
  subclasses: [wp('classes')],
  feats: [wp('feats')],
  spells: [wp('spells')],
  items: [wp('items')],
  equipment: [wp('items')],
};
export const BASELINE_PACKS = [...new Set(Object.values(BASELINE_TARGETS).flat())];
// CONST.USER_ROLES.PLAYER and TRUSTED: the roles that may create actors (and so open Actor Studio).
const PLAYER_ROLES = [1, 2];
// Actor Studio's ability score methods: standard array and point buy only.
export const ABILITY_METHODS = {
  allowStandardArray: true,
  allowPointBuy: true,
  allowManualInput: false,
  allowRolling: false,
};

const log = msg => console.log(`[player-creation] ${msg}`);

// Runs in the browser: the values this script cares about, plus what must exist for them to work.
// trackingOn: how many users have Actor Studio's usage-tracking saved as anything but false (a saved
// per-user value overrides the off default); null when the module does not register the setting.
export function readState({ moduleId, pack, methods, targets }) {
  const settings = game.settings;
  const registered = key => settings.settings.has(`${moduleId}.${key}`);
  const permissions = settings.get('core', 'permissions');
  const trackingKey = `${moduleId}.usage-tracking`;
  const trackingOn = settings.settings.has(trackingKey)
    ? settings.storage
        .get('user')
        .contents.filter(doc => doc.key === trackingKey && doc.user && doc.value !== false).length
    : null;
  return {
    trackingOn,
    world: game.world.id,
    user: game.user.name,
    isGM: game.user.isGM,
    moduleActive: game.modules.get(moduleId)?.active === true,
    packExists: game.packs.has(pack),
    sourcePacks: Object.fromEntries(
      [...new Set(Object.values(targets).flat())].map(id => [id, game.packs.has(id)])
    ),
    // The baseline is applied: all six world packs exist and Player can open them, and the kept module packs that exist
    // in this world are hidden from Player (the baseline opens the world packs and hides the old ones in one last step, so
    // a half-finished run, with the world packs hidden or the old packs still open, is not ready).
    baselineReady:
      [
        'world.player-classes',
        'world.player-species',
        'world.player-backgrounds',
        'world.player-feats',
        'world.player-spells',
        'world.player-items',
      ].every(id => {
        const own = game.packs.get(id)?.ownership ?? game.packs.get(id)?.config?.ownership;
        return game.packs.has(id) && own?.PLAYER !== undefined && own.PLAYER !== 'NONE';
      }) &&
      [
        'dnd-players-handbook.classes',
        'dnd-players-handbook.origins',
        'dnd-players-handbook.feats',
        'dnd-players-handbook.spells',
        'dnd-players-handbook.equipment',
        'dnd-forge-artificer.options',
        'dnd-forge-artificer.items',
        'aitool-content.classes',
        'aitool-content.species',
        'aitool-content.backgrounds',
        'aitool-content.feats',
        'aitool-content.spells',
        'aitool-content.items',
      ]
        .filter(id => game.packs.has(id))
        .every(id => {
          const own = game.packs.get(id)?.ownership ?? game.packs.get(id)?.config?.ownership;
          return own?.PLAYER === 'NONE';
        }),
    studioSettingsRegistered:
      registered('enableEquipmentSelection') &&
      registered('compendiumSources') &&
      Object.keys(methods).every(registered),
    actorCreate: permissions?.ACTOR_CREATE ?? null,
    enableEquipmentSelection: registered('enableEquipmentSelection')
      ? settings.get(moduleId, 'enableEquipmentSelection')
      : null,
    abilityMethods: Object.fromEntries(
      Object.keys(methods).map(key => [key, registered(key) ? settings.get(moduleId, key) : null])
    ),
    compendiumSources: registered('compendiumSources')
      ? JSON.parse(JSON.stringify(settings.get(moduleId, 'compendiumSources')))
      : null,
  };
}

// Runs in the browser: changes only what differs; returns what it changed.
export async function applyState({ moduleId, pack: _pack, roles, methods, targets }) {
  const changed = [];
  if (roles.join() !== [CONST.USER_ROLES.PLAYER, CONST.USER_ROLES.TRUSTED].join()) {
    throw new Error(`the player roles are ${JSON.stringify(CONST.USER_ROLES)} in this Foundry`);
  }

  const permissions = JSON.parse(JSON.stringify(game.settings.get('core', 'permissions')));
  const current = permissions.ACTOR_CREATE;
  if (!Array.isArray(current)) throw new Error('core.permissions has no ACTOR_CREATE list');
  const wanted = [...new Set([...current, ...roles])].sort((a, b) => a - b);
  if (wanted.length !== current.length) {
    await game.settings.set('core', 'permissions', { ...permissions, ACTOR_CREATE: wanted });
    changed.push('core.permissions ACTOR_CREATE');
  }

  if (game.settings.get(moduleId, 'enableEquipmentSelection') !== true) {
    await game.settings.set(moduleId, 'enableEquipmentSelection', true);
    changed.push('enableEquipmentSelection');
  }

  const sources = JSON.parse(JSON.stringify(game.settings.get(moduleId, 'compendiumSources')));
  if (!sources || typeof sources !== 'object' || Array.isArray(sources)) {
    throw new Error('compendiumSources is not an object');
  }
  // No dnd5e.* pack in any list; the kinds in targets list the packs this world has, in the targets' order.
  const wantedSources = {};
  for (const [kind, list] of Object.entries(sources)) {
    wantedSources[kind] = Array.isArray(list)
      ? list.filter(id => !String(id).startsWith('dnd5e.'))
      : list;
  }
  for (const [kind, packs] of Object.entries(targets)) {
    const present = packs.filter(id => game.packs.has(id));
    if (present.length) wantedSources[kind] = present;
  }
  const differing = Object.keys(wantedSources).filter(
    kind => JSON.stringify(wantedSources[kind]) !== JSON.stringify(sources[kind])
  );
  if (differing.length) {
    await game.settings.set(moduleId, 'compendiumSources', wantedSources);
    changed.push(`compendiumSources (${differing.join(', ')})`);
  }

  for (const [key, wanted] of Object.entries(methods)) {
    if (game.settings.get(moduleId, key) !== wanted) {
      await game.settings.set(moduleId, key, wanted);
      changed.push(key);
    }
  }

  // Usage tracking stays off for every user (D-113): each saved per-user value that is not false is
  // set to false, the same way the test kit's turnOffTrackingFor does it.
  const trackingKey = `${moduleId}.usage-tracking`;
  if (game.settings.settings.has(trackingKey)) {
    const on = game.settings.storage
      .get('user')
      .contents.filter(doc => doc.key === trackingKey && doc.user && doc.value !== false);
    for (const doc of on) await doc.update({ value: 'false' });
    if (on.length) changed.push(`usage-tracking off for ${on.length} user(s)`);
  }
  return changed;
}

const show = state =>
  JSON.stringify({
    ACTOR_CREATE: state.actorCreate,
    enableEquipmentSelection: state.enableEquipmentSelection,
    compendiumSources: state.compendiumSources,
    abilityMethods: state.abilityMethods,
    'usage-tracking on (users)': state.trackingOn,
  });

// The problems that stop the settings from working, as a list of plain sentences.
export function blockers(state, world) {
  const problems = [];
  if (state.world !== world) problems.push(`joined world ${state.world}, expected ${world}`);
  if (!state.isGM) problems.push(`${state.user} is not a GM`);
  if (!state.moduleActive) {
    problems.push(`the ${MODULE_ID} module is not active in this world (enable it as a GM first)`);
  } else if (!state.studioSettingsRegistered) {
    problems.push(
      `${MODULE_ID} did not register enableEquipmentSelection, compendiumSources and the ability method settings`
    );
  }
  if (!state.packExists) problems.push(`the compendium ${EQUIPMENT_PACK} is not in this world`);
  if (!Array.isArray(state.actorCreate)) problems.push('core.permissions has no ACTOR_CREATE list');
  return problems;
}

// What the settings must look like at the end, checked against what they were at the start.
export function mismatches(before, after, targets = SOURCE_TARGETS) {
  const problems = [];
  const roles = after.actorCreate ?? [];
  for (const role of PLAYER_ROLES) {
    if (!roles.includes(role))
      problems.push(`ACTOR_CREATE lacks role ${role}: ${JSON.stringify(roles)}`);
  }
  for (const role of before.actorCreate ?? []) {
    if (!roles.includes(role)) problems.push(`ACTOR_CREATE lost role ${role}`);
  }
  if (after.trackingOn) problems.push(`usage-tracking is still on for ${after.trackingOn} user(s)`);
  if (after.enableEquipmentSelection !== true)
    problems.push('enableEquipmentSelection is not true');
  for (const [key, wanted] of Object.entries(ABILITY_METHODS)) {
    if (after.abilityMethods?.[key] !== wanted) {
      problems.push(`${key} is ${JSON.stringify(after.abilityMethods?.[key])}, expected ${wanted}`);
    }
  }
  const sources = after.compendiumSources ?? {};
  for (const [kind, packs] of Object.entries(targets)) {
    const wanted = packs.filter(id => after.sourcePacks?.[id]);
    if (wanted.length && JSON.stringify(sources[kind]) !== JSON.stringify(wanted)) {
      problems.push(
        `compendiumSources.${kind} is ${JSON.stringify(sources[kind])}, expected ${JSON.stringify(wanted)}`
      );
    }
  }
  for (const [kind, list] of Object.entries(sources)) {
    if (Array.isArray(list) && list.some(id => String(id).startsWith('dnd5e.'))) {
      problems.push(`compendiumSources.${kind} still lists a dnd5e pack: ${JSON.stringify(list)}`);
    }
  }
  // Kinds that are not ours keep their value, apart from the dnd5e packs the trim takes out.
  const rest = o =>
    JSON.stringify(
      Object.entries(o ?? {})
        .filter(([k]) => !(k in SOURCE_TARGETS))
        .map(([k, v]) => [
          k,
          Array.isArray(v) ? v.filter(id => !String(id).startsWith('dnd5e.')) : v,
        ])
        .sort()
    );
  if (rest(before.compendiumSources) !== rest(sources)) {
    problems.push('another compendium source changed');
  }
  return problems;
}

async function main() {
  const require = createRequire(join(env('TOOL_APP'), 'package.json'));
  const { chromium } = require('playwright-core');
  const user = env('GM_USER');
  const password = env('GM_PASSWORD');
  const world = env('WORLD');

  // A throwaway profile, so the GM's session never lands in the Assistant GM's profile.
  const profile = mkdtempSync(join(tmpdir(), 'player-creation-'));
  const context = await chromium.launchPersistentContext(profile, {
    executablePath: env('CHROMIUM', '/usr/bin/chromium'),
    headless: true,
    args: ['--disable-gpu', '--disable-dev-shm-usage', '--mute-audio', '--no-first-run'],
    viewport: { width: 1280, height: 800 },
  });
  try {
    const page = context.pages()[0] ?? (await context.newPage());
    const res = await page.goto(`${FOUNDRY_URL}/join`, { waitUntil: 'domcontentloaded' });
    // /join answers 200 with no world running; a running world's page carries <template id="join-game">.
    const onJoin = res?.ok() && new URL(page.url()).pathname.endsWith('/join');
    if (!onJoin || (await page.locator('template#join-game').count()) === 0) {
      throw new Error(`no world is running at ${FOUNDRY_URL}`);
    }
    const typed = await typeJoinUser(page, user);
    if (typed !== 'ok') {
      throw new Error(
        `could not join as ${user}: that user is ${typed === 'online' ? 'already online' : 'not in the world'}`
      );
    }
    await page.locator('#join-password').fill(password);
    await page.locator('button[name="join"]').click();
    await page.waitForURL(/\/game$/, { timeout: 60_000 }).catch(() => {
      throw new Error(`could not join as ${user}: wrong password, or that user is already online`);
    });
    const ready = () =>
      page.waitForFunction(() => globalThis.game?.ready === true, null, { timeout: 120_000 });
    await ready();

    const args = {
      moduleId: MODULE_ID,
      pack: EQUIPMENT_PACK,
      roles: PLAYER_ROLES,
      methods: ABILITY_METHODS,
      targets: SOURCE_TARGETS,
    };
    // Read both lists' packs; the baseline lists are used once the six world packs are in place.
    args.targets = { ...SOURCE_TARGETS, ...Object.fromEntries(BASELINE_PACKS.map(p => [p, [p]])) };
    const before = await page.evaluate(readState, args);
    args.targets = before.baselineReady ? BASELINE_TARGETS : SOURCE_TARGETS;
    log(`world ${before.world}, joined as ${before.user} (GM: ${before.isGM})`);
    log(
      `Actor Studio sources: ${before.baselineReady ? 'the six world packs (baseline)' : 'the kept module packs'}`
    );
    const problems = blockers(before, world);
    if (problems.length) throw new Error(problems.join('; '));
    log(`before: ${show(before)}`);

    const changed = await page.evaluate(applyState, args);
    log(changed.length ? `changed: ${changed.join(', ')}` : 'nothing to change (already set)');

    // Read back after a reload, so the check sees what the server stored and not this browser's copy.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await ready();
    const after = await page.evaluate(readState, args);
    log(`after:  ${show(after)}`);
    const wrong = mismatches(before, after, args.targets);
    if (wrong.length) throw new Error(`read-back does not match: ${wrong.join('; ')}`);
    log('verified');
  } finally {
    await context.close().catch(() => {});
    rmSync(profile, { recursive: true, force: true });
  }
}

// Run only as a script (stage 13 runs it with node); the tests import the functions above. import.meta.url is the
// real path while argv[1] keeps a symlinked one, so compare against the real path: a false guard would exit 0 and
// change nothing, and stage 13 would report the settings as set.
// The lookup runs on import too (the tests), where argv[1] need not be a file: then this is not the script.
// If the real-path lookup fails, the path as given is compared instead, so a real run still matches.
const invokedAs = (() => {
  if (!process.argv[1]) return '';
  try {
    return pathToFileURL(realpathSync(process.argv[1])).href;
  } catch {
    return pathToFileURL(process.argv[1]).href;
  }
})();
if (invokedAs === import.meta.url) {
  main().catch(err => {
    log(`error: ${err?.message ?? err}`);
    process.exit(1);
  });
}
