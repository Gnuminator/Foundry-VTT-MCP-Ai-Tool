// Tests for Pi stage 13 (scripts/pi/remote/13-player-creation.sh, D-112 and D-113):
//   node --test scripts/pi/player-creation.test.mjs
// - the in-browser part (player-creation-settings.mjs) against a fake `game`: the three settings, the ability score methods (standard array and point buy on, manual and rolling off), and
//   Actor Studio's per-user usage-tracking turned off (D-113), a second run changing nothing;
// - with PI_STAGE13_CONTAINER=1 (needs Docker; CI runs it on the ARM runner): the stage itself in a
//   Debian 13 ARM64 container with stand-ins for systemd (scripts/pi/container-test/stage13-scenarios.sh):
//   the downgrade guard, an unreadable /api/status ("?"), people online, the setup screen, the install
//   from a local zip, services that were off staying off, and a failed Assistant GM browser start.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  ABILITY_METHODS,
  applyState,
  BASELINE_TARGETS,
  blockers,
  mismatches,
  readState,
  SOURCE_TARGETS,
} from './remote/player-creation-settings.mjs';
import { runStageContainer } from './container-test/run-stage-container.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const MODULE_ID = 'foundryvtt-actor-studio';
const PACK = 'dnd-players-handbook.equipment';
const ARGS = {
  moduleId: MODULE_ID,
  pack: PACK,
  roles: [1, 2],
  methods: ABILITY_METHODS,
  targets: SOURCE_TARGETS,
};
// Actor Studio's defaults before the stage runs: manual entry on, the rest off.
const DEFAULT_METHODS = {
  allowStandardArray: false,
  allowPointBuy: false,
  allowManualInput: true,
  allowRolling: false,
};
const TRACKING = `${MODULE_ID}.usage-tracking`;

// A Setting document: Foundry keeps `value` as JSON (a JSONField), so an update with the string 'false'
// and one with the boolean false both read back as false.
function settingDoc(key, user, value) {
  return {
    key,
    user,
    value,
    updates: 0,
    async update(change) {
      const v = change.value;
      this.value = JSON.parse(typeof v === 'string' ? v : JSON.stringify(v));
      this.updates += 1;
    },
  };
}

function fakeGame({
  tracking = true,
  docs = [],
  actorCreate = [3, 4],
  equipment = false,
  sources = { equipment: null, races: ['dnd-players-handbook.origins'] },
  isGM = true,
  moduleActive = true,
  methods = DEFAULT_METHODS,
  methodsRegistered = true,
  contentPacks = SOURCE_TARGETS.spells.concat(
    SOURCE_TARGETS.races,
    SOURCE_TARGETS.classes,
    SOURCE_TARGETS.feats,
    SOURCE_TARGETS.backgrounds,
    SOURCE_TARGETS.items
  ),
} = {}) {
  const values = new Map([
    ['core.permissions', { ACTOR_CREATE: actorCreate, FILES_BROWSE: [2, 3, 4] }],
    [`${MODULE_ID}.enableEquipmentSelection`, equipment],
    [`${MODULE_ID}.compendiumSources`, sources],
  ]);
  const registered = new Map([...values.keys()].map(k => [k, {}]));
  if (methodsRegistered) {
    for (const [key, value] of Object.entries(methods)) {
      values.set(`${MODULE_ID}.${key}`, value);
      registered.set(`${MODULE_ID}.${key}`, {});
    }
  }
  if (tracking) registered.set(TRACKING, {});
  const sets = [];
  return {
    sets,
    docs,
    world: { id: 'curse-of-strahd' },
    user: { name: 'Gamemaster', isGM },
    modules: new Map([[MODULE_ID, { active: moduleActive }]]),
    packs: new Map([PACK, ...contentPacks].map(id => [id, {}])),
    settings: {
      settings: registered,
      storage: new Map([['user', { contents: docs }]]),
      get: (ns, key) => values.get(`${ns}.${key}`),
      async set(ns, key, value) {
        sets.push(`${ns}.${key}`);
        values.set(`${ns}.${key}`, JSON.parse(JSON.stringify(value)));
      },
    },
  };
}

describe('player-creation-settings.mjs (the in-browser part)', () => {
  before(() => {
    globalThis.CONST = {
      USER_ROLES: { NONE: 0, PLAYER: 1, TRUSTED: 2, ASSISTANT: 3, GAMEMASTER: 4 },
    };
  });
  after(() => {
    delete globalThis.game;
    delete globalThis.CONST;
  });

  test('sets the settings, keeps the roles and sources that were there, then verifies', async () => {
    globalThis.game = fakeGame();
    const start = readState(ARGS);
    assert.deepEqual(blockers(start, 'curse-of-strahd'), []);
    const changed = await applyState(ARGS);
    assert.deepEqual(changed, [
      'core.permissions ACTOR_CREATE',
      'enableEquipmentSelection',
      'compendiumSources (equipment, races, racialFeatures, backgrounds, classes, subclasses, feats, spells, items)',
      'allowStandardArray',
      'allowPointBuy',
      'allowManualInput',
    ]);
    const end = readState(ARGS);
    assert.deepEqual(end.abilityMethods, ABILITY_METHODS);
    assert.deepEqual(end.actorCreate, [1, 2, 3, 4]);
    assert.equal(end.enableEquipmentSelection, true);
    assert.deepEqual(end.compendiumSources.equipment, [
      PACK,
      'dnd-forge-artificer.items',
      'aitool-content.items',
    ]);
    assert.deepEqual(end.compendiumSources.races, [
      'dnd-players-handbook.origins',
      'dnd-forge-artificer.options',
      'aitool-content.species',
    ]);
    assert.deepEqual(end.compendiumSources.spells, [
      'dnd-players-handbook.spells',
      'dnd-forge-artificer.options',
      'aitool-content.spells',
    ]);
    assert.deepEqual(mismatches(start, end), []);
  });

  test('turns usage-tracking off for each user who has it saved as anything but false', async () => {
    const docs = [
      settingDoc(TRACKING, 'u1', true),
      settingDoc(TRACKING, 'u2', 'yes'),
      settingDoc(TRACKING, 'u3', false),
      settingDoc(TRACKING, null, true), // not a per-user value: left alone
      settingDoc(`${MODULE_ID}.other`, 'u1', true),
    ];
    globalThis.game = fakeGame({ docs });
    const start = readState(ARGS);
    assert.equal(start.trackingOn, 2);
    assert.match(mismatches(start, start).join('; '), /usage-tracking is still on for 2 user\(s\)/);
    const changed = await applyState(ARGS);
    assert.ok(changed.includes('usage-tracking off for 2 user(s)'), changed.join(', '));
    assert.deepEqual(
      docs.map(d => d.updates),
      [1, 1, 0, 0, 0]
    );
    const end = readState(ARGS);
    assert.equal(end.trackingOn, 0);
    assert.deepEqual(mismatches(start, end), []);
  });

  test('a second run changes nothing', async () => {
    const docs = [settingDoc(TRACKING, 'u1', true)];
    globalThis.game = fakeGame({ docs });
    await applyState(ARGS);
    const setsAfterFirst = globalThis.game.sets.length;
    assert.deepEqual(await applyState(ARGS), []);
    assert.equal(globalThis.game.sets.length, setsAfterFirst);
    assert.equal(docs[0].updates, 1);
  });

  test('without the usage-tracking setting registered, tracking is reported as null and not touched', async () => {
    const docs = [settingDoc(TRACKING, 'u1', true)];
    globalThis.game = fakeGame({ tracking: false, docs });
    assert.equal(readState(ARGS).trackingOn, null);
    const changed = await applyState(ARGS);
    assert.ok(!changed.some(c => c.startsWith('usage-tracking')), changed.join(', '));
    assert.equal(docs[0].updates, 0);
  });

  test('ability methods: standard array and point buy on, manual and rolling off; a rolling-on world is switched off', async () => {
    assert.deepEqual(ABILITY_METHODS, {
      allowStandardArray: true,
      allowPointBuy: true,
      allowManualInput: false,
      allowRolling: false,
    });
    globalThis.game = fakeGame({
      methods: { ...DEFAULT_METHODS, allowRolling: true, allowStandardArray: true },
    });
    const start = readState(ARGS);
    assert.match(mismatches(start, start).join('; '), /allowPointBuy is false, expected true/);
    assert.match(mismatches(start, start).join('; '), /allowRolling is true, expected false/);
    const changed = await applyState(ARGS);
    assert.deepEqual(changed.filter(c => c.startsWith('allow')).sort(), [
      'allowManualInput',
      'allowPointBuy',
      'allowRolling',
    ]);
    assert.deepEqual(mismatches(start, readState(ARGS)), []);
    // a rerun, and a world that already has the values, set nothing
    const sets = globalThis.game.sets.length;
    assert.deepEqual(await applyState(ARGS), []);
    assert.equal(globalThis.game.sets.length, sets);
  });

  test('blockers say so when the module does not register the ability method settings', () => {
    globalThis.game = fakeGame({ methodsRegistered: false });
    assert.match(
      blockers(readState(ARGS), 'curse-of-strahd').join('; '),
      /did not register enableEquipmentSelection, compendiumSources and the ability method settings/
    );
  });

  test('readState and applyState get the methods through their argument (they run in the browser)', () => {
    // page.evaluate serialises the function alone: it must not reach for the module-level constant.
    for (const fn of [readState, applyState]) {
      assert.doesNotMatch(fn.toString(), /ABILITY_METHODS/);
    }
  });

  test('blockers name a non-GM login, an inactive module and the wrong world', () => {
    globalThis.game = fakeGame({ isGM: false, moduleActive: false });
    const problems = blockers(readState(ARGS), 'strahd-kit').join('; ');
    assert.match(problems, /joined world curse-of-strahd, expected strahd-kit/);
    assert.match(problems, /Gamemaster is not a GM/);
    assert.match(problems, /module is not active/);
  });

  test('run as a script (also through a symlinked folder), main() runs and stops on the missing TOOL_APP', () => {
    const script = path.join(repo, 'scripts', 'pi', 'remote', 'player-creation-settings.mjs');
    const env = { PATH: process.env.PATH ?? '', SystemRoot: process.env.SystemRoot ?? '' };
    const direct = spawnSync(process.execPath, [script], { encoding: 'utf8', env });
    assert.equal(direct.status, 1, direct.stdout + direct.stderr);
    assert.match(direct.stdout + direct.stderr, /TOOL_APP is not set/);

    // Node gives import.meta.url the real path but keeps the link in argv[1]; the guard must still be true.
    const dir = mkdtempSync(path.join(tmpdir(), 'pc-link-'));
    const link = path.join(dir, 'remote');
    try {
      symlinkSync(path.dirname(script), link, 'junction');
      const viaLink = spawnSync(
        process.execPath,
        [path.join(link, 'player-creation-settings.mjs')],
        {
          encoding: 'utf8',
          env,
        }
      );
      assert.equal(viaLink.status, 1, viaLink.stdout + viaLink.stderr);
      assert.match(viaLink.stdout + viaLink.stderr, /TOOL_APP is not set/);
    } finally {
      // Remove the link itself first, so the cleanup can never walk into the real folder.
      try {
        unlinkSync(link);
      } catch {
        /* not created */
      }
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('mismatches catch a lost role and a changed compendium source', () => {
    globalThis.game = fakeGame();
    const start = readState(ARGS);
    const end = {
      ...start,
      actorCreate: [1, 2, 4],
      enableEquipmentSelection: true,
      compendiumSources: { equipment: [PACK, 'aitool-content.items'], races: [], odd: ['x'] },
    };
    const problems = mismatches(start, end).join('; ');
    assert.match(problems, /ACTOR_CREATE lost role 3/);
    assert.match(problems, /compendiumSources\.races is \[\]/);
    assert.match(problems, /another compendium source changed/);
  });

  test('baseline: with the six player packs open, every kind lists its one world pack; hidden packs keep the old lists', async () => {
    const names = ['classes', 'species', 'backgrounds', 'feats', 'spells', 'items'];
    globalThis.game = fakeGame();
    const addPacks = own => {
      for (const n of names) globalThis.game.packs.set(`world.player-${n}`, { ownership: own });
    };
    addPacks({ PLAYER: 'NONE', TRUSTED: 'NONE' });
    assert.equal(readState(ARGS).baselineReady, false);
    addPacks({ PLAYER: 'OBSERVER', TRUSTED: 'OBSERVER' });
    // the world packs are open, but the old kept packs still are too (a baseline that stopped halfway): not ready
    const modulePacks = [...globalThis.game.packs.keys()].filter(id => !id.startsWith('world.'));
    for (const id of modulePacks)
      globalThis.game.packs.set(id, { ownership: { PLAYER: 'OBSERVER', TRUSTED: 'OBSERVER' } });
    assert.equal(readState(ARGS).baselineReady, false);
    for (const id of modulePacks)
      globalThis.game.packs.set(id, { ownership: { PLAYER: 'NONE', TRUSTED: 'NONE' } });
    const start = readState({
      ...ARGS,
      targets: { ...SOURCE_TARGETS, extra: names.map(n => `world.player-${n}`) },
    });
    assert.equal(start.baselineReady, true);
    const targets = BASELINE_TARGETS;
    await applyState({ ...ARGS, targets });
    const end = readState({ ...ARGS, targets });
    assert.deepEqual(end.compendiumSources.races, ['world.player-species']);
    assert.deepEqual(end.compendiumSources.classes, ['world.player-classes']);
    assert.deepEqual(end.compendiumSources.subclasses, ['world.player-classes']);
    assert.deepEqual(end.compendiumSources.equipment, ['world.player-items']);
    assert.deepEqual(mismatches(start, end, targets), []);
    assert.deepEqual(await applyState({ ...ARGS, targets }), []);
    // undo hides the packs: the old lists come back on the next run
    addPacks({ PLAYER: 'NONE', TRUSTED: 'NONE' });
    assert.equal(readState(ARGS).baselineReady, false);
    await applyState(ARGS);
    assert.deepEqual(readState(ARGS).compendiumSources.races, SOURCE_TARGETS.races);
  });

  test('sources: dnd5e packs come out of every list, kinds that are not ours keep their value, a missing aitool pack is skipped', async () => {
    globalThis.game = fakeGame({
      sources: {
        items: ['dnd5e.items'],
        equipment: ['dnd-players-handbook.equipment'],
        foo: ['dnd5e.monsters', 'x.y'],
      },
      contentPacks: ['dnd-players-handbook.origins'],
    });
    const start = readState(ARGS);
    assert.match(mismatches(start, start).join('; '), /still lists a dnd5e pack/);
    await applyState(ARGS);
    const end = readState(ARGS);
    assert.deepEqual(end.compendiumSources.items, [PACK]);
    assert.deepEqual(end.compendiumSources.races, ['dnd-players-handbook.origins']);
    assert.deepEqual(end.compendiumSources.foo, ['x.y']);
    assert.equal(end.compendiumSources.spells, undefined);
    assert.deepEqual(mismatches(start, end), []);
    assert.deepEqual(await applyState(ARGS), []);
  });
});

// ---- the stage in an ARM64 container ------------------------------------------------------------------
// PI_STAGE13_OUTPUT=<file> checks a saved stage13-scenarios.sh output instead of starting Docker.
const saved = process.env.PI_STAGE13_OUTPUT;
const containerReason = saved
  ? false
  : !process.env.PI_STAGE13_CONTAINER
    ? 'set PI_STAGE13_CONTAINER=1 to run the stage in a Docker ARM64 container'
    : spawnSync('docker', ['version'], { encoding: 'utf8' }).status !== 0 && 'no Docker here';
// In CI a missing Docker is a failure, not a skip: the step would go green without running a scenario.
const noDockerInCi = Boolean(process.env.CI) && containerReason === 'no Docker here';

// About 30 minutes under QEMU emulation on a PC, a few minutes on an ARM runner.
function runContainer() {
  const res = runStageContainer('stage13-scenarios.sh', {
    timeout: 45 * 60_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  return `${res.stdout ?? ''}\n${res.stderr ?? ''}${res.error ? `\n${res.error.message}` : ''}`;
}

test('the container suite has Docker when CI asks for it', { skip: !noDockerInCi }, () => {
  assert.fail('PI_STAGE13_CONTAINER=1 and CI are set, but `docker version` failed');
});

describe('13-player-creation.sh in an ARM64 container', { skip: containerReason }, () => {
  /** @type {Map<string, {output: string, exit: number, rerunOutput: string, rerunExit: number, calls: string[], world: string, files: string[], version: string, prev: string[]}>} */
  const runs = new Map();
  before(
    () => {
      const stdout = saved ? readFileSync(saved, 'utf8').replace(/\r\n/g, '\n') : runContainer();
      assert.match(stdout, /=== ALL DONE/, stdout);
      for (const block of stdout.split(/^=== SCENARIO /m).slice(1)) {
        const name = block.slice(0, block.indexOf('\n'));
        const part = label => {
          const m = block.match(new RegExp(`^--- ${label}\\n([\\s\\S]*?)(?=^--- |^=== END)`, 'm'));
          return (m?.[1] ?? '').trimEnd();
        };
        runs.set(name, {
          output: part('output'),
          exit: Number(block.match(/^--- exit (\d+)$/m)?.[1]),
          rerunOutput: part('rerun output'),
          rerunExit: Number(block.match(/^--- rerun exit (\d+)$/m)?.[1]),
          calls: part('calls').split('\n').filter(Boolean),
          world: part('options.json'),
          files: part('files').split('\n').filter(Boolean),
          version: part('module version'),
          prev: part('prev').split('\n').filter(Boolean),
        });
      }
    },
    { timeout: 46 * 60_000 }
  );
  const run = name => {
    const r = runs.get(name);
    assert.ok(r, `scenario ${name} did not run`);
    return r;
  };
  const count = (calls, call) => calls.filter(c => c === call).length;
  const PINNED = '2.15.1-aitool.1';
  const GOOD_CALLS = [
    'is-active --quiet foundry.service',
    'is-active --quiet foundry-ai-tool-gm-browser.service',
    'stop foundry-ai-tool-gm-browser.service',
    'stop foundry.service',
    'start foundry.service',
    'stop foundry.service',
    'start foundry.service',
    'stop foundry.service',
    'restart foundry.service',
    'restart foundry-ai-tool-gm-browser.service',
    'is-active --quiet foundry-ai-tool-gm-browser.service',
  ];

  test('a good run sets both worlds (kit first), puts options.json back and restarts both services', () => {
    const r = run('good');
    assert.equal(r.exit, 0, r.output);
    assert.deepEqual(
      r.calls.filter(c => !c.startsWith('journalctl')),
      GOOD_CALLS
    );
    assert.match(r.output, /WORLD=strahd-kit HAS_PW=true[\s\S]*WORLD=curse-of-strahd HAS_PW=true/);
    assert.match(r.output, /HOME=\/var\/lib\/foundry-ai-tool TOOL_APP=\/opt\/foundry-ai-tool\/app/);
    assert.doesNotMatch(r.output, /secret123/);
    assert.match(r.output, /the Assistant GM browser joined the world/);
    // The closing GM password check (read-only) found nothing.
    assert.match(r.output, /==> GM passwords[\s\S]*Foundry has an administrator password/);
    assert.match(r.output, /ok: every world's Gamemaster and Assistant GM users have a password/);
    assert.doesNotMatch(r.output, /FOUND:/);
    assert.equal(r.world, 'curse-of-strahd');
    assert.deepEqual(r.files, ['options mode 644 owner foundry tmp absent'], r.files.join('\n'));
    assert.equal(r.version, PINNED);
    assert.deepEqual(r.prev, [
      'worlds/curse-of-strahd/settings/000001.log',
      'worlds/strahd-kit/settings/000001.log',
    ]);
  });

  test('the closing GM password check only warns: no administrator password, a Gamemaster without one', () => {
    const r = run('gm-passwords-missing');
    assert.equal(r.exit, 0, r.output);
    assert.match(r.output, /WARNING: Foundry has no administrator password/);
    assert.match(r.output, /FOUND: curse-of-strahd: Gamemaster "Gamemaster" has no password/);
    assert.match(r.output, /ok: strahd-kit: every Gamemaster and Assistant GM has a password/);
    assert.match(r.output, /WARNING: a Gamemaster or Assistant GM user has no password/);
    assert.equal(r.version, PINNED);
  });

  test('a second run on the same Pi installs nothing again and sets both worlds again', () => {
    const r = run('install-twice');
    assert.equal(r.exit, 0, r.output);
    assert.match(r.output, /sha256 matches/);
    assert.match(r.output, /Actor Studio: \S+ \(installed\)/);
    assert.equal(r.rerunExit, 0, r.rerunOutput);
    assert.match(r.rerunOutput, /Actor Studio: \S+ \(already there, skipped\)/);
    assert.doesNotMatch(r.rerunOutput, /sha256 matches|installing Actor Studio/);
    assert.match(
      r.rerunOutput,
      /WORLD=strahd-kit HAS_PW=true[\s\S]*WORLD=curse-of-strahd HAS_PW=true/
    );
    assert.match(r.rerunOutput, /the Assistant GM browser joined the world/);
    assert.doesNotMatch(r.rerunOutput, /secret123/);
    // The calls of both runs: the same sequence twice.
    const calls = r.calls.filter(c => !c.startsWith('journalctl'));
    assert.deepEqual(calls, [...GOOD_CALLS, ...GOOD_CALLS], calls.join('\n'));
    assert.equal(r.world, 'curse-of-strahd');
    assert.equal(r.version, PINNED);
    assert.deepEqual(
      r.prev.filter(p => p.startsWith('modules/')),
      []
    );
  });

  for (const [name, reason] of [
    ['status-unreadable', /cannot read who is online in Foundry/],
    ['status-html', /cannot read who is online in Foundry/],
    ['users-online', /2 user\(s\) are online in Foundry/],
  ]) {
    test(`${name}: refused before Foundry stops; the Assistant GM browser comes back`, () => {
      const r = run(name);
      assert.equal(r.exit, 1, r.output);
      assert.match(r.output, reason);
      assert.equal(count(r.calls, 'stop foundry.service'), 0, r.calls.join('\n'));
      assert.equal(count(r.calls, 'restart foundry.service'), 0);
      assert.equal(r.calls.at(-1), 'start foundry-ai-tool-gm-browser.service');
      assert.equal(r.world, 'curse-of-strahd');
      assert.deepEqual(r.prev, []);
    });
  }

  test('FORCE=1 goes on when /api/status cannot be read', () => {
    const r = run('status-unreadable-force');
    assert.equal(r.exit, 0, r.output);
    assert.match(r.output, /cannot read who is online \(\/api\/status\); FORCE=1/);
    assert.deepEqual(
      r.calls.filter(c => !c.startsWith('journalctl')),
      GOOD_CALLS
    );
  });

  test('the setup screen (no users field) counts as nobody online', () => {
    const r = run('setup-screen');
    assert.equal(r.exit, 0, r.output);
    assert.doesNotMatch(r.output, /WARNING: .*online/);
  });

  test('a newer installed build is refused before anything stops (the downgrade guard)', () => {
    const r = run('downgrade-refused');
    assert.equal(r.exit, 1, r.output);
    const line = r.output
      .split('\n')
      .find(l => l.includes(`2.15.1-aitool.2 is newer than ${PINNED}:`));
    assert.ok(line && line.includes('ALLOW_DOWNGRADE=1'), r.output);
    assert.deepEqual(r.calls, []);
    assert.equal(r.version, '2.15.1-aitool.2');
  });

  test('ALLOW_DOWNGRADE=1 replaces the newer build and keeps it in prev', () => {
    const r = run('downgrade-allowed');
    assert.equal(r.exit, 0, r.output);
    assert.match(r.output, /ALLOW_DOWNGRADE=1, replacing it/);
    assert.equal(r.version, PINNED);
    assert.ok(r.prev.includes('modules/foundryvtt-actor-studio/module.json'), r.prev.join('\n'));
  });

  test('an older build is upgraded from the checked zip, the old one kept in prev', () => {
    const r = run('upgrade');
    assert.equal(r.exit, 0, r.output);
    assert.match(r.output, /sha256 matches/);
    assert.match(r.output, /only files and folders, all inside the module folder/);
    assert.equal(r.version, PINNED);
    assert.ok(r.prev.includes('modules/foundryvtt-actor-studio/module.json'), r.prev.join('\n'));
  });

  test('an installed aitool.9 is upgraded to the pinned build (version sort across one and two digits)', () => {
    const r = run('upgrade-from-9');
    assert.equal(r.exit, 0, r.output);
    assert.doesNotMatch(r.output, /ALLOW_DOWNGRADE/);
    assert.equal(r.version, PINNED);
    assert.ok(r.prev.includes('modules/foundryvtt-actor-studio/module.json'), r.prev.join('\n'));
  });

  test('an installed aitool.14 on the older base is upgraded to the pinned build', () => {
    const r = run('upgrade-from-14');
    assert.equal(r.exit, 0, r.output);
    assert.doesNotMatch(r.output, /ALLOW_DOWNGRADE/);
    assert.equal(r.version, PINNED);
  });

  test('aitool.14 counts as newer than aitool.1 (two-digit version sort), so it is not replaced', () => {
    const r = run('downgrade-refused-two-digit');
    assert.notEqual(r.exit, 0, r.output);
    assert.match(r.output, /is newer than/);
    assert.equal(r.version, '2.15.1-aitool.14');
  });

  test('Foundry off before the run: no /api/status check, Foundry left stopped', () => {
    const r = run('foundry-off');
    assert.equal(r.exit, 0, r.output);
    assert.match(r.output, /Foundry was not running before this run: left stopped/);
    assert.equal(count(r.calls, 'restart foundry.service'), 0);
    assert.equal(r.calls.filter(c => c.startsWith('start foundry.service')).length, 2);
    assert.ok(r.calls.includes('restart foundry-ai-tool-gm-browser.service'));
    assert.ok(!r.calls.some(c => c.startsWith('journalctl')), 'no wait for "joined world"');
  });

  test('both services off before the run: the settings are set, both stay off', () => {
    const r = run('services-off');
    assert.equal(r.exit, 0, r.output);
    assert.match(r.output, /left stopped/);
    assert.match(r.output, /the Assistant GM browser was not running before this run: left off/);
    assert.equal(r.calls.at(-1), 'stop foundry.service');
    assert.ok(!r.calls.some(c => /^(re)?start foundry-ai-tool-gm-browser/.test(c)));
    assert.equal(r.world, 'curse-of-strahd');
  });

  test('a failed Assistant GM browser start fails the run but restarts Foundry only once', () => {
    const r = run('gm-browser-fails');
    assert.equal(r.exit, 1, r.output);
    assert.match(r.output, /the Assistant GM browser did not start/);
    assert.equal(count(r.calls, 'restart foundry.service'), 1, r.calls.join('\n'));
    assert.equal(r.calls.at(-1), 'start foundry-ai-tool-gm-browser.service');
    assert.equal(r.world, 'curse-of-strahd');
  });

  test('another WORLD without KIT_WORLD is refused before anything stops (no strahd-kit default)', () => {
    const r = run('training-needs-kit-world');
    assert.equal(r.exit, 1, r.output);
    assert.match(r.output, /WORLD=frostmaiden-training needs KIT_WORLD set/);
    assert.deepEqual(r.calls, []);
  });

  test('the training world with KIT_WORLD= sets only that world and leaves strahd-kit alone', () => {
    const r = run('training-world');
    assert.equal(r.exit, 0, r.output);
    assert.match(r.output, /WORLD=frostmaiden-training HAS_PW=true/);
    assert.doesNotMatch(r.output, /WORLD=(strahd-kit|curse-of-strahd) HAS_PW/);
    assert.doesNotMatch(r.output, /secret123/);
    assert.equal(r.world, 'curse-of-strahd');
  });

  // set_world is done by the foundry user through a temp file and a rename (review M1/M2/M3).
  test('options.json keeps mode 600 and the foundry user as owner, and no temp file is left', () => {
    const r = run('options-600');
    assert.equal(r.exit, 0, r.output);
    assert.equal(r.world, 'curse-of-strahd');
    assert.deepEqual(r.files, ['options mode 600 owner foundry tmp absent'], r.files.join('\n'));
    assert.deepEqual(
      r.calls.filter(c => !c.startsWith('journalctl')),
      GOOD_CALLS
    );
  });

  test('options-readonly: the foundry user cannot write the Config folder: refused up front, nothing stopped', () => {
    const r = run('options-readonly');
    assert.equal(r.exit, 1, r.output);
    assert.match(
      r.output,
      /the foundry user cannot write in .*\/Config, where options\.json is changed/
    );
    assert.match(r.output, /Nothing was changed/);
    assert.deepEqual(r.calls, [], r.calls.join('\n')); // no stop, no restart, no is-active
    assert.equal(r.world, 'curse-of-strahd');
    assert.deepEqual(r.files, ['options mode 644 owner foundry tmp absent'], r.files.join('\n'));
    assert.deepEqual(r.prev, []);
  });

  test('plant-link: a link at the temp name is replaced, root writes nothing through it', () => {
    const r = run('plant-link');
    assert.equal(r.exit, 0, r.output);
    assert.ok(r.files.includes('victim root:root:644 victim'), r.files.join('\n'));
    assert.ok(r.files.includes('options mode 644 owner foundry tmp absent'), r.files.join('\n'));
    assert.equal(r.world, 'curse-of-strahd');
    assert.match(r.output, /options\.json launches curse-of-strahd/);
    assert.deepEqual(
      r.calls.filter(c => !c.startsWith('journalctl')),
      GOOD_CALLS
    );
  });

  test('kit-session-up: a kit session is up: refused up front, Foundry and the Assistant GM browser untouched', () => {
    const r = run('kit-session-up');
    assert.equal(r.exit, 1, r.output);
    assert.match(r.output, /a kit session is up .*kit-session\.env exists.*MODE=down/);
    assert.match(r.output, /Nothing was changed/);
    assert.deepEqual(r.calls, [], r.calls.join('\n'));
    assert.equal(r.world, 'curse-of-strahd');
    assert.deepEqual(r.files, ['options mode 644 owner foundry tmp absent'], r.files.join('\n'));
    assert.deepEqual(r.prev, []);
  });
});

describe('13-player-creation.sh on the Docker stack (D-153)', () => {
  const stage = readFileSync(path.join(repo, 'scripts/pi/remote/13-player-creation.sh'), 'utf8');

  test('it uses use_stack and the svc_* helpers, never systemctl, journalctl or docker of its own', () => {
    assert.match(stage, /^\s*use_stack "stage 13/m);
    assert.doesNotMatch(stage, /refuse_when_cut_over/);
    const code = stage.replace(/^\s*#.*$/gm, '');
    assert.doesNotMatch(code, /stack_docker|stack_compose|docker (stop|restart|rm)/);
    assert.doesNotMatch(code, /\bsystemctl\b|\bjournalctl\b|browser_joined/);
    assert.match(stage, /svc_gm_joined "\$since"/);
  });

  // The sandbox scenarios (the real stage and lib.sh against the one fake docker) also run without a container, in Git Bash.
  test('stage13-stack-scenarios.sh', t => {
    const r = spawnSync(
      'bash',
      [path.join(repo, 'scripts/pi/container-test/stage13-stack-scenarios.sh')],
      { encoding: 'utf8', env: { ...process.env, REPO: repo }, timeout: 300000 }
    );
    if (r.error) return t.skip('no bash here');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.ok(r.stdout.includes('ALL SCENARIOS OK'), r.stdout);
  });
});
