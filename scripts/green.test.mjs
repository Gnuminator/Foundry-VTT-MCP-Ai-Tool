/**
 * scripts/green.mjs: parity with the CI job `build-test` (this test keeps green and CI in step),
 * the ci.yml command extraction, the flags, and the quiet output. Fake step runners stand in for
 * the real commands.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { ciRunCommands, ciUnsupported, normalizeCommand } from './ci-yaml.mjs';
import { cheapCiQuickSteps } from './cheap-ci-steps.mjs';
import {
  CHECKS as ALL_CHECKS,
  CI_GROUPS,
  NAMED_GROUPS,
  RUN_GROUPS,
  PI_CONTAINER_MATRIX,
  groupChecks,
  runGroup,
  piGroupApplies,
  PI_GROUP_PATHS,
  TEST_FOLDER_EXCEPTIONS,
  findNodeTests,
  WINDOWS_PS1_TESTS,
  WINDOWS_PS1_SUITES,
  windowsApplies,
  windowsTestEnv,
} from './checks.mjs';
import {
  STEPS,
  CI_ONLY,
  commandLine,
  isShellSafe,
  isEntryModule,
  parseArgs,
  selectSteps,
  formatDuration,
  portableNodeDir,
  stepEnvironment,
  nodeNote,
  main,
  cleanTreeHash,
  greenStampPath,
  greenPassedOnThisTree,
  worktreeTreeHash,
  runLock,
  HEAVY_STEPS,
  LIGHT_FIRST,
  lightFirst,
  SOLO_STEPS,
  cloudGreen,
  repoFromUrl,
  quickSteps,
  quickLintSteps,
  QUICK_LINT_MAX_CHARS,
} from './green.mjs';
import { main as prePush, CHECKS, pushedCommits } from './pre-push.mjs';
import { HELD_ENV } from './heavy-lock.mjs';

const ciYml = fs.readFileSync(
  path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '..',
    '.github',
    'workflows',
    'ci.yml'
  ),
  'utf8'
);

/** A command that runs tests, wherever it stands in ci.yml. */
const TEST_COMMAND =
  /\bnode --test\b|\bnpm (run )?(test|kit:test|dev:test|wiki:test)\b|\bvitest\b|(?:^|-m )pytest\b|\bscripts\/[\w./-]*(smoke|validate)[\w.-]*\.m?js\b|\bkit\.mjs\b/;

/**
 * The only test commands that may stand in ci.yml outside a `checks.mjs --run` call, each as
 * `job` + the command (whitespace collapsed) and the reason it cannot be a check. A new test command
 * in any job, these four included, fails the test below until it is a check in scripts/checks.mjs
 * or is named here with a reason.
 * @type {Array<{ job: string, command: string, why: string }>}
 */
const OWN_TEST_COMMANDS = [
  {
    job: 'pi-container',
    command: '${{ matrix.env }}=1 node --test scripts/pi/${{ matrix.test }}',
    why: 'One shard per entry of PI_CONTAINER_MATRIX; the command takes its test and switch from the matrix.',
  },
  {
    job: 'dashboard-visual-shard',
    command:
      'npm run test:visual:ci -w @gnuminator/cogm-dashboard -- --shard=${{ matrix.shard }}/4',
    why: 'Playwright screenshots in the Playwright image, sharded; not a check of the x64 job.',
  },
  {
    job: 'dashboard-e2e-shard',
    command: 'npm run test:e2e -w @gnuminator/cogm-dashboard -- --shard=${{ matrix.shard }}/3',
    why: 'The e2e check, run sharded in its own job (green runs it whole as the e2e step).',
  },
];

/** The python-tests job loops over tools/*; its pytest line stays in the workflow. */
const PYTHON_PYTEST = /^\(cd "\$dir" && python -m pytest /;

const ciDoc = /** @type {any} */ (yaml.load(ciYml));

const RUN_CALL = /^node scripts\/checks\.mjs --run ([\w-]+)$/;

/** The groups each job calls with `checks.mjs --run`, in order. @param {string} job */
const calledGroups = job =>
  ciRunCommands(ciYml, job)
    .map(c => RUN_CALL.exec(normalizeCommand(c))?.[1])
    .filter(Boolean);

/** The jobs that call CI groups; the job `build-test` is only the summary that needs them. */
const GROUP_JOBS = ['static', 'scripts', 'pi', 'build-test-steps'];

test('parity: the build-test jobs hold no test command outside a `checks.mjs --run <group>` call', () => {
  for (const job of GROUP_JOBS) {
    const stray = ciRunCommands(ciYml, job).filter(c => !RUN_CALL.test(normalizeCommand(c)));
    assert.deepEqual(
      stray,
      [],
      `${job} may only install and call \`node scripts/checks.mjs --run\``
    );
  }
});

test('parity: the required check build-test (Node 24) is a summary of every group job', () => {
  const summary = ciDoc.jobs['build-test'];
  assert.deepEqual([...summary.needs].sort(), [...GROUP_JOBS].sort());
  assert.equal(summary.name.startsWith('build-test (Node 24)'), true);
  assert.deepEqual(
    ciRunCommands(ciYml, 'build-test').filter(c => RUN_CALL.test(c)),
    []
  );
});

test('parity: no job writes a test command in ci.yml outside `checks.mjs --run`, except the named ones', () => {
  /** @type {string[]} */
  const found = [];
  for (const job of Object.keys(ciDoc.jobs)) {
    for (const c of ciRunCommands(ciYml, job)) {
      const cmd = normalizeCommand(c);
      if (!TEST_COMMAND.test(cmd) || RUN_CALL.test(cmd)) continue;
      if (OWN_TEST_COMMANDS.some(o => o.job === job && o.command === cmd)) continue;
      if (job === 'python-tests' && PYTHON_PYTEST.test(cmd)) continue;
      found.push(`${job}: ${cmd}`);
    }
  }
  assert.deepEqual(
    found,
    [],
    'test commands in ci.yml outside `checks.mjs --run`: add them to scripts/checks.mjs'
  );
});

test('parity: every named exception still stands in ci.yml and has a reason', () => {
  for (const o of OWN_TEST_COMMANDS) {
    const cmds = ciRunCommands(ciYml, o.job).map(normalizeCommand);
    assert.ok(cmds.includes(o.command), `${o.job}: ${o.command} is gone: drop it from the list`);
    assert.ok(o.why.length > 20, `${o.job} needs a real reason`);
  }
  assert.ok(
    ciRunCommands(ciYml, 'python-tests').some(c => PYTHON_PYTEST.test(normalizeCommand(c)))
  );
  const shard = ciRunCommands(ciYml, 'dashboard-e2e-shard').map(normalizeCommand);
  for (const [cmd, reason] of Object.entries(CI_ONLY)) {
    assert.ok(shard.includes(cmd), `CI_ONLY entry ${cmd} is no longer in the shard job`);
    assert.ok(reason.length > 10, `CI_ONLY needs a real reason for ${cmd}`);
  }
});

test('parity: the build-test jobs call every CI group once; the ARM job calls the arm group', () => {
  const called = GROUP_JOBS.flatMap(calledGroups);
  assert.deepEqual([...called].sort(), Object.keys(CI_GROUPS).sort());
  // Each group job runs only the groups the build does not feed, in CI_GROUPS order.
  assert.deepEqual(calledGroups('build-test-steps'), ['tools', 'build', 'kit', 'unit', 'smoke']);
  assert.ok(called.length >= 6 && called.length <= 10, `${called.length} groups`);
  assert.deepEqual(calledGroups('build-test-arm'), ['arm']);
  assert.deepEqual(calledGroups('windows-tests'), ['windows']);
  assert.deepEqual(Object.keys(NAMED_GROUPS), ['arm', 'windows']);
  for (const job of Object.keys(ciDoc.jobs)) {
    for (const g of calledGroups(job))
      assert.ok(RUN_GROUPS.includes(g), `${job} calls unknown ${g}`);
  }
});

test('Windows job: every test that starts PowerShell is listed, and every listed file exists', () => {
  const starts = /\b(spawn|spawnSync|execFile|execFileSync)\(\s*['"](pwsh|powershell(\.exe)?)['"]/;
  const walked = ['.claude/hooks', 'scripts', 'installer', 'deploy', 'tools'].flatMap(d =>
    findNodeTests(d)
  );
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const listed = [...WINDOWS_PS1_TESTS, ...Object.keys(WINDOWS_PS1_SUITES)];
  const missing = walked.filter(
    f => starts.test(fs.readFileSync(path.join(root, f), 'utf8')) && !listed.includes(f)
  );
  assert.deepEqual(
    missing,
    [],
    'add the test to WINDOWS_PS1_TESTS (or _SUITES) in scripts/checks.mjs'
  );
  for (const f of listed) assert.ok(walked.includes(f), `${f} is gone`);
  // A renamed suite would run nothing and stay green, so the name must stand in its file.
  for (const [f, suite] of Object.entries(WINDOWS_PS1_SUITES)) {
    const src = fs.readFileSync(path.join(root, f), 'utf8');
    assert.ok(src.includes(`'${suite}'`), `${f} has no suite named ${suite}`);
  }
});

test('windowsApplies: pushes, releases, Windows inputs and unreadable diffs run the Windows job', () => {
  const files =
    (...f) =>
    () =>
      f;
  const no = () => false;
  assert.equal(windowsApplies('push', files(), no), true);
  assert.equal(windowsApplies('merge_group', files(), no), true);
  assert.equal(windowsApplies('pull_request', files('README.md'), no), false);
  assert.equal(
    windowsApplies('pull_request', files('CHANGELOG.md'), () => true),
    true
  );
  for (const f of [
    'installer/nsis/client-update.ps1',
    'scripts/plan-b/start.mjs',
    'scripts/test-env/lock-lib.mjs',
    'tools/session-notes/auto.ps1',
    'scripts/data-folder.test.mjs',
    'scripts/data-folder.mjs',
    'scripts/pi/world-refs.mjs',
    'packages/discord-bot/announce/announce.mjs',
    '.github/workflows/ci.yml',
  ])
    assert.equal(windowsApplies('pull_request', files(f), no), true, f);
  assert.equal(
    windowsApplies(
      'pull_request',
      () => {
        throw new Error('no diff');
      },
      no
    ),
    true
  );
});

test('windowsTestEnv: drops PSModulePath in any case and makes TEMP and TMP long', () => {
  const env = { PSMODULEPATH: 'x', Temp: 'C:\\A~1', TMP: 'C:\\A~1', Path: 'p' };
  assert.deepEqual(
    windowsTestEnv(env, p => p.replace('A~1', 'Admin')),
    { Temp: 'C:\\Admin', TMP: 'C:\\Admin', Path: 'p' }
  );
});

test('folder walk: every script test under the walked folders is in a check or a named exception', () => {
  const run = new Set(
    ALL_CHECKS.filter(c => c.group !== 'windows')
      .flatMap(c => c.args)
      .filter(a => a.endsWith('.test.mjs'))
  );
  const ex = Object.keys(TEST_FOLDER_EXCEPTIONS);
  const isEx = f => ex.some(x => f === x || (x.endsWith('/') && f.startsWith(x)));
  const walked = ['.claude/hooks', 'scripts', 'installer', 'deploy', 'tools'].flatMap(d =>
    findNodeTests(d)
  );
  assert.deepEqual(
    walked.filter(f => !run.has(f) && !isEx(f)),
    []
  );
  assert.deepEqual(
    walked.filter(f => run.has(f) && isEx(f) && !f.endsWith('cutover-guard-container.test.mjs')),
    [],
    'an exception is not also in a check'
  );
  for (const x of ex)
    assert.ok(
      walked.some(f => f === x || f.startsWith(x)),
      `stale exception ${x}`
    );
  assert.deepEqual(findNodeTests('no-such-folder'), []);
});

test('parity: every check that is a step belongs to a CI group, or to e2e (its own sharded job)', () => {
  const families = new Set(Object.values(CI_GROUPS).flat());
  const orphans = ALL_CHECKS.filter(
    c => c.steps !== false && !families.has(c.group) && c.group !== 'e2e'
  );
  assert.deepEqual(
    orphans.map(c => `${c.name} (${c.group})`),
    [],
    'add the family to CI_GROUPS'
  );
  // A steps:false entry is a drift guard or an ARM-only check; one that is neither runs nowhere.
  const named = new Set(Object.values(NAMED_GROUPS).flat());
  const nowhere = ALL_CHECKS.filter(c => c.steps === false && !c.drift && !named.has(c.name));
  assert.deepEqual(
    nowhere.map(c => c.name),
    [],
    'a steps:false check needs a drift guard or a NAMED_GROUPS entry'
  );
  // The gate skips its drift check when `build-test (Node 24)` passed (lane-merge/drift.mjs), and
  // that check sums up the jobs that run CI_GROUPS: a guard outside them would not have run in CI.
  assert.deepEqual(
    ALL_CHECKS.filter(c => c.drift && !families.has(c.group)).map(c => c.name),
    [],
    'add the family to CI_GROUPS'
  );
  for (const name of RUN_GROUPS) {
    assert.ok(groupChecks(name).length > 0, `CI group ${name} has no check`);
  }
  // The ARM subset: only checks that also run in the x64 job, plus the ones marked steps:false.
  for (const c of groupChecks('arm')) {
    const inX64 = Object.keys(CI_GROUPS).some(g => CI_GROUPS[g].includes(c.group));
    assert.ok(inX64 || c.steps === false, `${c.name} is in the ARM group only`);
  }
});

test('parity: the matrix of the Pi container job comes from checks.mjs', () => {
  const out = spawnSync(
    process.execPath,
    [path.join(import.meta.dirname, 'checks.mjs'), '--matrix', 'pi'],
    {
      encoding: 'utf8',
    }
  );
  assert.equal(out.status, 0);
  assert.deepEqual(JSON.parse(out.stdout), { include: PI_CONTAINER_MATRIX });
  assert.equal(
    ciDoc.jobs['pi-container'].strategy.matrix,
    '${{ fromJSON(needs.pi-changes.outputs.matrix) }}'
  );
});

test('parity: step names are unique', () => {
  const names = STEPS.map(s => s.name);
  assert.equal(new Set(names).size, names.length);
});

test('piGroupApplies: only a pull request without a Pi input skips the pi group', () => {
  const files = list => () => list;
  assert.equal(piGroupApplies('pull_request', files(['packages/mcp-server/src/a.ts'])), false);
  assert.equal(piGroupApplies('pull_request', files([])), false);
  for (const f of [
    'scripts/pi/remote/5-tool.sh',
    'scripts/plan-b/start.ps1',
    'deploy/pi/compose.yml',
    'scripts/checks.mjs',
    'scripts/gamenight-watch-pi.mjs',
    'shared/src/index.ts',
    'packages/discord-bot/src/cli.ts',
    'package-lock.json',
    '.github/workflows/ci.yml',
    '.github/workflows/pi-images.yml', // container-lib.test.mjs reads it
  ])
    assert.equal(piGroupApplies('pull_request', files(['docs/a.md', f])), true, f);
  // Anything that is not a pull request always runs it, and so does a diff that cannot be read.
  for (const ev of ['push', 'merge_group', 'workflow_dispatch', '']) {
    assert.equal(piGroupApplies(ev, files(['packages/mcp-server/src/a.ts'])), true, ev);
  }
  assert.equal(
    piGroupApplies('pull_request', () => {
      throw new Error('no parent');
    }),
    true
  );
});

test('PI_GROUP_PATHS covers every file a pi-group test names outside scripts/pi', () => {
  // The group's tests read these (scripts/pi/*.test.mjs, deploy/pi/*.test.mjs).
  for (const f of ['scripts/checks.mjs', 'scripts/plan-b/start.ps1', 'scripts/gamenight-watch.mjs'])
    assert.ok(PI_GROUP_PATHS.test(f), f);
  for (const f of ['scripts/backlog.mjs', 'packages/mcp-server/src/index.ts', 'docs/index.md'])
    assert.ok(!PI_GROUP_PATHS.test(f), f);
  // The container filter in ci.yml is a subset: whatever runs the containers also runs this group.
  const m = /grep -qE '([^']+)'/.exec(
    ciDoc.jobs['pi-changes'].steps.find(s => s.id === 'filter').run
  );
  const container = new RegExp(m[1]);
  for (const f of [
    'scripts/pi/remote/lib.sh',
    'scripts/plan-b/start.ps1',
    'deploy/pi/compose.yml',
    'scripts/gamenight-watch.mjs',
    'scripts/checks.mjs',
    'package-lock.json',
    '.github/workflows/ci.yml',
  ])
    assert.ok(container.test(f) && PI_GROUP_PATHS.test(f), f);
});

test('every repo path a pi-group test file names in a string literal is inside PI_GROUP_PATHS', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const files = [...new Set(groupChecks('pi').flatMap(c => c.args.filter(a => /\.mjs$/.test(a))))];
  assert.ok(files.length > 10);
  const missed = [];
  for (const f of files) {
    if (f === 'scripts/pi/ci-pi-filter.test.mjs') continue; // names paths as examples of what must skip
    const text = fs.readFileSync(path.join(root, f), 'utf8');
    // a workflow file read through any join: `'.github', 'workflows', 'x.yml'` or `.github/workflows/x.yml`
    for (const m of text.matchAll(/\.github['"`,/\s]+workflows['"`,/\s]+([\w-]+\.ya?ml)/g)) {
      if (!PI_GROUP_PATHS.test(`.github/workflows/${m[1]}`)) missed.push(`${f}: ${m[1]}`);
    }
    for (const m of text.matchAll(
      /['"`]((?:packages|docs|shared|tools|\.claude|\.github)\/[\w./-]+)/g
    )) {
      // build output and a bare directory name are not inputs a source change can break
      if (/\/dist(\/|$)/.test(m[1])) continue;
      if (!PI_GROUP_PATHS.test(m[1])) missed.push(`${f}: ${m[1]}`);
    }
    for (const m of text.matchAll(/(?:join|resolve)\(\s*repo\s*,((?:\s*'[^']+',?)+)\s*\)/g)) {
      const p = [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1]).join('/');
      if (
        /^(packages|docs|shared|tools)\//.test(p) &&
        !/\/dist(\/|$)/.test(p) &&
        !PI_GROUP_PATHS.test(p)
      )
        missed.push(`${f}: ${p}`);
    }
  }
  assert.deepEqual(missed, [], 'move that test to another group or widen PI_GROUP_PATHS');
});

test('the pi job checkout is deep enough for the pi group diff', () => {
  assert.equal(ciDoc.jobs.pi.steps[0].with['fetch-depth'], 2);
});

test('runGroup: runs every check after a red one, names failures, writes the summary table', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rungroup-'));
  try {
    const summaryFile = path.join(dir, 'summary.md');
    const names = groupChecks('scripts').map(c => c.name);
    assert.ok(names.length > 3);
    const ran = [];
    let t = 0;
    const logs = [];
    const code = runGroup('scripts', {
      exec: c => {
        ran.push(c.name);
        return c.name === names[1] ? 3 : 0;
      },
      log: s => logs.push(s),
      summaryFile,
      now: () => (t += 1000),
    });
    assert.equal(code, 1);
    assert.deepEqual(ran, names, 'a red check does not stop the group');
    assert.ok(
      logs.some(
        l =>
          l ===
          `::error title=${names[1]}::${names[1]} failed (exit 3): ${[groupChecks('scripts')[1].cmd, ...groupChecks('scripts')[1].args].join(' ')}`
      )
    );
    const summary = fs.readFileSync(summaryFile, 'utf8');
    assert.match(summary, /### scripts: 1 of \d+ failed/);
    assert.match(summary, new RegExp(`\\| ${names[1]} \\| \\*\\*FAILED\\*\\* \\| 1\\.0 \\|`));
    assert.match(summary, new RegExp(`\\| ${names[0]} \\| passed \\| 1\\.0 \\|`));
    assert.equal(runGroup('scripts', { exec: () => 0, log: () => {}, summaryFile }), 0);
    assert.throws(() => runGroup('nope', { exec: () => 0 }), /unknown group/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('unit-test steps run with CI=true', () => {
  for (const s of STEPS.filter(x => /^(test-|pi-|kit-test|plan-b)/.test(x.name))) {
    assert.equal(s.env?.CI, 'true', s.name);
  }
});

test('ciRunCommands: single lines, blocks, comments, npm ci, other jobs', () => {
  const yaml = [
    'jobs:',
    '  build-test:',
    '    steps:',
    '      - name: Install',
    '        run: npm ci',
    '      - name: Two',
    '        # a comment',
    '        run: npm run a && npm run b',
    '      - name: Block',
    '        run: |',
    '          node --test x.mjs',
    '',
    '          # skipped',
    '          node y.mjs',
    '        env:',
    '          X: 1',
    '      - run: echo inline',
    '        if: always()',
    '  other:',
    '    steps:',
    '      - run: nope',
  ].join('\n');
  assert.deepEqual(ciRunCommands(yaml), [
    'npm run a && npm run b',
    'node --test x.mjs',
    'node y.mjs',
    'echo inline',
  ]);
  assert.deepEqual(ciRunCommands(yaml, 'missing'), []);
});

test('ciRunCommands finds the commands of the real ci.yml', () => {
  const cmds = ciRunCommands(ciYml, 'build-test-steps');
  assert.ok(cmds.length >= 5);
  assert.ok(cmds.includes('node scripts/checks.mjs --run build'));
  assert.ok(!cmds.includes('npm ci'));
  assert.ok(!cmds.some(c => c.includes('lint-baseline') || c.includes('Usage catalogue')));
});

test('parseArgs: flags, equals form, repeats and errors', () => {
  assert.deepEqual(parseArgs([]), {
    list: false,
    all: false,
    cloud: false,
    quick: false,
    only: [],
    skip: [],
    from: null,
    error: null,
  });
  const a = parseArgs(['--only', 'a,b', '--skip=c', '--from', 'd', '--all', '--list']);
  assert.deepEqual([a.only, a.skip, a.from, a.all, a.list], [['a', 'b'], ['c'], 'd', true, true]);
  assert.deepEqual(parseArgs(['--only', 'a', '--only', 'b']).only, ['a', 'b']);
  assert.match(parseArgs(['--only']).error ?? '', /needs a value/);
  assert.match(parseArgs(['--from', '--all']).error ?? '', /needs a value/);
  assert.match(parseArgs(['--bogus']).error ?? '', /unknown argument --bogus/);
});

test('selectSteps: from, only, skip, order and unknown names', () => {
  const s = ['a', 'b', 'c', 'd'].map(name => ({ name, cmd: 'x', args: [] }));
  const names = (/** @type {string[]} */ argv) =>
    selectSteps(s, parseArgs(argv)).steps.map(x => x.name);
  assert.deepEqual(names([]), ['a', 'b', 'c', 'd']);
  assert.deepEqual(names(['--only', 'c,a']), ['a', 'c']);
  assert.deepEqual(names(['--from', 'b']), ['b', 'c', 'd']);
  assert.deepEqual(names(['--skip', 'b,d']), ['a', 'c']);
  assert.deepEqual(names(['--from', 'b', '--skip', 'c']), ['b', 'd']);
  assert.match(selectSteps(s, parseArgs(['--only', 'zzz'])).error ?? '', /unknown step zzz/);
});

test('lightFirst: light steps run before the first heavy one, the post-build steps stay behind build', () => {
  const names = selectSteps(STEPS, parseArgs([])).steps.map(s => s.name);
  const firstHeavy = names.findIndex(n => HEAVY_STEPS.has(n));
  const lastLight = names.findLastIndex(n => LIGHT_FIRST.has(n));
  assert.ok(lastLight < firstHeavy, 'every light step is ahead of the first heavy step');
  assert.ok(
    LIGHT_FIRST.has('pi-tests') && LIGHT_FIRST.has('docs-lint') && LIGHT_FIRST.has('changelog')
  );
  for (const n of [
    'typecheck',
    'build',
    'e2e',
    'bundle-budget',
    'mcp-schema-smoke',
    'standalone-smoke',
    'validate-manifest',
  ]) {
    assert.ok(!LIGHT_FIRST.has(n), n);
  }
  const build = names.indexOf('build');
  for (const n of ['bundle-budget', 'mcp-schema-smoke', 'split-smoke', 'validate-manifest']) {
    assert.ok(names.indexOf(n) > build, `${n} stays after build`);
  }
  // Stable within the light group, nothing lost or doubled.
  assert.deepEqual([...names].sort(), STEPS.map(s => s.name).sort());
  assert.deepEqual(
    names.filter(n => LIGHT_FIRST.has(n)),
    STEPS.map(s => s.name).filter(n => LIGHT_FIRST.has(n))
  );
  assert.deepEqual(lightFirst([]), []);
});

test('lightFirst: --from a light step still runs typecheck and the other heavy steps', () => {
  const full = selectSteps(STEPS, parseArgs([])).steps.map(s => s.name);
  const light = full.find(n => LIGHT_FIRST.has(n));
  const from = selectSteps(STEPS, parseArgs(['--from', light])).steps.map(s => s.name);
  assert.deepEqual(from, full.slice(full.indexOf(light)));
  const lastLight = full.findLast(n => LIGHT_FIRST.has(n));
  const late = selectSteps(STEPS, parseArgs(['--from', lastLight])).steps.map(s => s.name);
  assert.equal(late[0], lastLight);
  assert.ok(
    late.includes('typecheck') && late.includes('e2e'),
    'heavy steps survive a --from at the last light step'
  );
});

test('LIGHT_FIRST: only known light commands, so a heavy step missing from HEAVY_STEPS fails here, not unlocked', () => {
  const lightNpm = new Set([
    'emdash:ratchet',
    'unused:ratchet',
    'line:ratchet',
    'version:check',
    'deps:check',
    'usage:catalog:check',
    'docs:lint',
    'docs:links',
    'docs:ui',
    'docs:kit:check',
    'changelog:check',
    'dev:test',
    'wiki:test',
  ]);
  for (const s of STEPS.filter(s => LIGHT_FIRST.has(s.name))) {
    const line = commandLine(s);
    const ok =
      /^node --test /.test(line) ||
      line === 'node tools/gm-coach/build.mjs' ||
      line === 'node tools/prep-ritual/build.mjs' ||
      line === 'node scripts/test-coverage-check.mjs' ||
      (/^npm run (\S+)$/.exec(line) && lightNpm.has(/^npm run (\S+)$/.exec(line)[1]));
    assert.ok(
      ok,
      `${s.name} (${line}) is not a known light command: add it to HEAVY_STEPS or to this list`
    );
  }
});

test('runLock over the default order: the hold starts after every light step', () => {
  const steps = selectSteps(STEPS, parseArgs([])).steps;
  const taken = [];
  const lock = runLock(
    steps,
    label => (taken.push(label), { held: true, waitedMs: 0, beat() {}, release() {} }),
    'g',
    {}
  );
  steps.forEach((s, i) => {
    lock.before(i, s);
    if (LIGHT_FIRST.has(s.name)) assert.equal(taken.length, 0, `${s.name} runs before the lock`);
  });
  assert.equal(taken.length, 1);
});

test('formatDuration', () => {
  assert.equal(formatDuration(0), '0m0s');
  assert.equal(formatDuration(372_000), '6m12s');
});

/** Runs main() with fake steps; `behaviour` maps a step name to its exit status and log text. */
function run(argv, behaviour = {}, steps = undefined, note = null) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'green-test-'));
  const lines = [];
  const ran = [];
  const fakeSteps = steps ?? ['one', 'two', 'three'].map(name => ({ name, cmd: 'x', args: [] }));
  let t = 1_000_000;
  const code = main({
    argv,
    steps: fakeSteps,
    cwd: tmp,
    tmpdir: tmp,
    isTTY: false,
    note,
    now: () => (t += 62_000),
    log: l => lines.push(l),
    runStep: (step, fd) => {
      ran.push(step.name);
      const b = behaviour[step.name] ?? { status: 0 };
      if (b.log) fs.writeSync(fd, b.log);
      return b.status;
    },
  });
  return { code, lines, ran, tmp };
}

test('main: all green prints one OK line and nothing else', () => {
  const r = run([], { one: { status: 0, log: 'noise\n' } });
  assert.equal(r.code, 0);
  assert.equal(r.lines.length, 1);
  assert.match(r.lines[0], /^green: OK, 3 steps in 1m2s$/);
  assert.deepEqual(r.ran, ['one', 'two', 'three']);
});

test('main: the log goes under green-<stamp>-<pid>/<nn>-<step>.log', () => {
  const r = run([], { two: { status: 1, log: 'boom\n' } });
  const m = /FAILED at two \((.+)\)/.exec(r.lines[0]);
  assert.ok(m);
  assert.match(path.basename(m[1]), /^02-two\.log$/);
  assert.equal(
    path.basename(path.dirname(m[1])),
    `${/^green-\d{8}-\d{6}/.exec(path.basename(path.dirname(m[1])))?.[0]}-${process.pid}`
  );
  assert.equal(path.dirname(path.dirname(m[1])), r.tmp);
});

test('main: stops at the first failure and prints the last 30 log lines', () => {
  const log = Array.from({ length: 50 }, (_, i) => `line ${i + 1}`).join('\n') + '\n';
  const r = run([], { two: { status: 1, log } });
  assert.equal(r.code, 1);
  assert.deepEqual(r.ran, ['one', 'two']);
  assert.match(r.lines[0], /^green: FAILED at two \(/);
  const tail = r.lines[1].split('\n');
  assert.equal(tail.length, 30);
  assert.equal(tail[0], 'line 21');
  assert.equal(tail[29], 'line 50');
});

test('main --all: runs every step, names every failure, tails the first', () => {
  const r = run(['--all'], {
    one: { status: 1, log: 'first\n' },
    three: { status: 2, log: 'third\n' },
  });
  assert.equal(r.code, 1);
  assert.deepEqual(r.ran, ['one', 'two', 'three']);
  assert.match(r.lines[0], /FAILED at one/);
  assert.match(r.lines[1], /FAILED at three/);
  assert.equal(r.lines[2], 'first');
});

test('main: --list, --only, --skip, --from and bad flags', () => {
  assert.deepEqual(run(['--list']).lines, ['one', 'two', 'three']);
  assert.deepEqual(run(['--list']).ran, []);
  assert.deepEqual(run(['--only', 'two']).ran, ['two']);
  assert.deepEqual(run(['--skip', 'two']).ran, ['one', 'three']);
  assert.deepEqual(run(['--from', 'three']).ran, ['three']);
  const bad = run(['--only', 'nope']);
  assert.equal(bad.code, 2);
  assert.match(bad.lines[0], /unknown step nope/);
  assert.equal(run(['--wat']).code, 2);
});

test('main: a TTY gets one progress line per step, cleared at the end', () => {
  const out = [];
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'green-test-'));
  main({
    argv: [],
    steps: [{ name: 'only', cmd: 'x', args: [] }],
    cwd: tmp,
    tmpdir: tmp,
    isTTY: true,
    log: () => {},
    write: t => out.push(t),
    runStep: () => 0,
  });
  assert.equal(out.length, 2);
  assert.match(out[0], /green: \[1\/1\] only/);
});

test('the real runner writes a step output into its log', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'green-test-'));
  fs.writeFileSync(path.join(tmp, 'probe.js'), 'console.log(42); process.exit(3);');
  const lines = [];
  const code = main({
    argv: [],
    steps: [{ name: 'echo', cmd: 'node', args: ['probe.js'] }],
    cwd: tmp,
    tmpdir: tmp,
    isTTY: false,
    note: null,
    log: l => lines.push(l),
  });
  assert.equal(code, 1);
  assert.match(lines[0], /FAILED at echo/);
  assert.equal(lines[1], '42');
});

test('ciRunCommands: a plain multi-line run scalar is folded into one command', () => {
  const yaml = [
    'jobs:',
    '  build-test:',
    '    steps:',
    '      - name: Long',
    '        run: npm run a &&',
    '          npm run b',
    '          && npm run c',
    '        env:',
    '          X: 1',
    '      - run: echo "one',
    '          two"',
    '      - run: next',
  ].join('\n');
  assert.deepEqual(ciRunCommands(yaml), [
    'npm run a && npm run b && npm run c',
    'echo "one two"',
    'next',
  ]);
});

test('ciUnsupported: working-directory is flagged, and the real ci.yml has none in build-test', () => {
  const yaml = [
    'jobs:',
    '  build-test:',
    '    steps:',
    '      - run: x',
    '        working-directory: sub',
    '  other:',
    '    steps:',
    '      - run: y',
    '        working-directory: ignored',
  ].join('\n');
  assert.deepEqual(ciUnsupported(yaml), ['working-directory: sub']);
  for (const job of GROUP_JOBS) {
    assert.deepEqual(
      ciUnsupported(ciYml, job),
      [],
      `${job}: ciRunCommands would run those from the wrong folder`
    );
  }
});

test('ciUnsupported: defaults.run.working-directory on the workflow or the job is flagged', () => {
  const yaml = [
    'defaults:',
    '  run:',
    '    working-directory: top',
    'jobs:',
    '  build-test:',
    '    defaults:',
    '      run:',
    '        working-directory: inner',
    '    steps:',
    '      - run: x',
    '  other:',
    '    defaults:',
    '      run:',
    '        working-directory: ignored',
    '    steps:',
    '      - run: y',
  ].join('\n');
  assert.deepEqual(ciUnsupported(yaml), [
    'defaults.run.working-directory (workflow): top',
    'defaults.run.working-directory (job build-test): inner',
  ]);
});

test('commandLine joins plain words; every step is shell safe so nothing is ever quoted', () => {
  assert.equal(
    commandLine({ name: 'x', cmd: 'npm', args: ['run', 'a:b', '-w', '@x/y'] }),
    'npm run a:b -w @x/y'
  );
  for (const step of STEPS) {
    for (const word of [step.cmd, ...step.args])
      assert.ok(isShellSafe(word), `${step.name}: ${word}`);
  }
  for (const bad of ['a b', 'a"b', "a'b", 'a\\b', 'a&b', 'a|b', 'a;b', 'a(b)', 'a$b', 'a>b', '']) {
    assert.ok(!isShellSafe(bad), bad);
    assert.throws(() => commandLine({ name: 'x', cmd: 'node', args: [bad] }), /needs quoting/);
  }
});

test('the real runner starts steps without a deprecation warning (shell plus args array)', () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const script = `import { main } from ${JSON.stringify(new URL('./green.mjs', import.meta.url).href)};
process.exit(main({ argv: [], steps: [{ name: 'ok', cmd: 'node', args: ['-e', '1'] }], isTTY: false, note: null, log: l => console.log(l), tmpdir: ${JSON.stringify(os.tmpdir())}, cwd: ${JSON.stringify(here)} }));`;
  const r = spawnSync(
    process.execPath,
    ['--throw-deprecation', '--input-type=module', '-e', script],
    {
      encoding: 'utf8',
    }
  );
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^green: OK, 1 steps/);
  assert.doesNotMatch(r.stderr, /DEP0190/);
});

test('isEntryModule: real paths, so a junction or a case difference still starts the script', () => {
  const self = fileURLToPath(import.meta.url);
  assert.ok(isEntryModule(self, self));
  assert.ok(!isEntryModule(undefined, self));
  assert.ok(!isEntryModule(path.join(os.tmpdir(), 'other.mjs'), self));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'green-junction-'));
  const link = path.join(dir, 'link');
  fs.symlinkSync(path.dirname(self), link, 'junction');
  assert.ok(isEntryModule(path.join(link, path.basename(self)), self));
  if (process.platform === 'win32') assert.ok(isEntryModule(self.toUpperCase(), self));
});

test('started through a junction, green still runs (exit code and output, not a silent 0)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'green-junction-'));
  const link = path.join(dir, 'scripts-link');
  fs.symlinkSync(path.dirname(fileURLToPath(import.meta.url)), link, 'junction');
  const r = spawnSync(process.execPath, [path.join(link, 'green.mjs'), '--list'], {
    encoding: 'utf8',
  });
  assert.equal(r.status, 0, r.stderr);
  const listed = r.stdout.trim().split('\n');
  assert.ok(LIGHT_FIRST.has(listed[0]), 'the list starts with a light step (the real run order)');
  assert.ok(listed.includes('typecheck'));
});

test('portableNodeDir: on Windows under Node older than 24.22 the newest portable Node 24 comes first; elsewhere nothing changes', () => {
  const localAppData = path.join('C:', 'Users', 'u', 'AppData', 'Local');
  const base = {
    platform: 'win32',
    localAppData,
    version: '24.15.0',
    readdir: () => ['node-v24.9.1-win-x64', 'node-v24.22.2-win-x64', 'node-v22.1.0-win-x64', 'x'],
    exists: () => true,
  };
  assert.equal(portableNodeDir(base), path.join(localAppData, 'node24', 'node-v24.22.2-win-x64'));
  assert.equal(portableNodeDir({ ...base, version: '24.22.2' }), null, 'already Node 24.22.2');
  assert.equal(portableNodeDir({ ...base, version: '24.30.0' }), null, 'newer Node 24');
  assert.equal(portableNodeDir({ ...base, version: '25.0.0' }), null, 'newer major');
  assert.ok(portableNodeDir({ ...base, version: '24.21.9' }), 'just below 24.22 still pins');
  assert.ok(portableNodeDir({ ...base, version: '22.22.2' }), 'Node 22 gets the pin');
  assert.equal(
    portableNodeDir({ ...base, readdir: () => ['node-v24.15.0-win-x64'] }),
    null,
    'a folder holding only node-v24.15.0 is not a safe pin'
  );
  assert.equal(portableNodeDir({ ...base, platform: 'linux' }), null, 'not Windows');
  assert.equal(portableNodeDir({ ...base, localAppData: '' }), null, 'no LOCALAPPDATA');
  assert.equal(portableNodeDir({ ...base, exists: () => false }), null, 'no node.exe in it');
  assert.equal(
    portableNodeDir({
      ...base,
      readdir: () => {
        throw new Error('ENOENT');
      },
    }),
    null,
    'no node24 folder'
  );
});

test('stepEnvironment: one PATH key with the pin first, even when the parent holds PATH and Path', () => {
  const dir = 'C:\\n24';
  const env = stepEnvironment({ PATH: 'a', Path: 'b', Other: 'x' }, dir, ';');
  const pathKeys = Object.keys(env).filter(k => k.toLowerCase() === 'path');
  assert.deepEqual(pathKeys, ['PATH']);
  assert.equal(env.PATH, 'C:\\n24;a');
  assert.equal(env.Other, 'x');
  assert.deepEqual(
    stepEnvironment({ Path: 'b' }, dir, ';'),
    { Path: 'C:\\n24;b' },
    'the real casing is kept'
  );
  assert.deepEqual(stepEnvironment({}, dir, ';'), { PATH: 'C:\\n24;' }, 'no PATH at all');
  const base = { Path: 'b', PATH: 'a' };
  assert.deepEqual(stepEnvironment(base, null), base, 'no pin: untouched');
  assert.deepEqual(base, { Path: 'b', PATH: 'a' }, 'the input is not changed');
});

test('nodeNote: Windows says which Node the steps run on, other systems say nothing', () => {
  assert.equal(
    nodeNote({ platform: 'win32', version: '24.15.0', dir: 'C:\\n24' }),
    'green: steps on Node 24 (C:\\n24)'
  );
  assert.equal(
    nodeNote({ platform: 'win32', version: '24.15.0', dir: null }),
    'green: no portable Node 24.22+ found; steps run on Node 24.15.0'
  );
  assert.equal(
    nodeNote({ platform: 'win32', version: '24.22.2', dir: null }),
    'green: steps on Node 24.22.2'
  );
  assert.equal(nodeNote({ platform: 'linux', version: '24.1.0', dir: null }), null);
});

test('docs:lint: markdown in .gitignore folders (playwright-report, test-results) is not linted', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'green-mdlint-'));
  try {
    fs.copyFileSync(
      path.join(root, '.markdownlint-cli2.jsonc'),
      path.join(dir, '.markdownlint-cli2.jsonc')
    );
    fs.writeFileSync(
      path.join(dir, '.gitignore'),
      'playwright-report/\ntest-results/\nfresh-reports/\n'
    );
    fs.writeFileSync(path.join(dir, 'ok.md'), '# Fine\n\nText.\n');
    const bad = '# One\n\n# Two\n\n\n\nno final newline';
    for (const d of ['packages/web/playwright-report', 'test-results', 'fresh-reports']) {
      fs.mkdirSync(path.join(dir, d), { recursive: true });
      fs.writeFileSync(path.join(dir, d, 'bad.md'), bad);
    }
    const bin = path.join(root, 'node_modules', 'markdownlint-cli2', 'markdownlint-cli2-bin.mjs');
    const lint = () => spawnSync(process.execPath, [bin], { cwd: dir, encoding: 'utf8' });
    const ok = lint();
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    // The check has teeth: the same bad file outside an ignored folder fails.
    fs.writeFileSync(path.join(dir, 'bad.md'), bad);
    assert.notEqual(lint().status, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('main: the Node note is the first line, before the steps', () => {
  const r = run([], {}, undefined, 'green: steps on Node 24 (x)');
  assert.deepEqual(r.lines, ['green: steps on Node 24 (x)', 'green: OK, 3 steps in 1m2s']);
  assert.equal(
    run(['--list'], {}, undefined, 'green: steps on Node 24 (x)').lines.includes(
      'green: steps on Node 24 (x)'
    ),
    false
  );
});

/** A temp git repository with one commit. */
function tempRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'green-stamp-'));
  const git = (...args) => spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
  git('init', '-q');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'one\n');
  git('add', 'a.txt');
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'one');
  return { dir, git };
}

test('green stamp: matches only the clean tree it was recorded for', () => {
  const { dir } = tempRepo();
  const steps = [{ name: 'one', cmd: 'x', args: [] }];
  const logs = fs.mkdtempSync(path.join(os.tmpdir(), 'green-stamp-logs-'));
  const base = { steps, cwd: dir, tmpdir: logs, isTTY: false, note: null, log: () => {} };
  // fake steps never stamp (only the real STEPS list does)
  assert.equal(main({ ...base, argv: [], runStep: () => 0 }), 0);
  assert.equal(greenPassedOnThisTree(dir), false);
  const tree = cleanTreeHash(dir);
  assert.match(tree, /^[0-9a-f]{40}$/);
  fs.writeFileSync(greenStampPath(dir), `${tree}\n`);
  assert.equal(greenPassedOnThisTree(dir), true);
  fs.writeFileSync(path.join(dir, 'a.txt'), 'two\n');
  assert.equal(cleanTreeHash(dir), null, 'uncommitted change: not green on a commit');
  assert.equal(greenPassedOnThisTree(dir), false);
  fs.writeFileSync(path.join(dir, 'a.txt'), 'one\n');
  fs.writeFileSync(path.join(dir, 'new.txt'), 'x\n');
  assert.equal(cleanTreeHash(dir), null, 'an untracked file counts');
});

test('worktreeTreeHash: uncommitted and untracked edits give the tree their commit will have, and the real index is untouched', () => {
  const { dir, git } = tempRepo();
  assert.equal(worktreeTreeHash(dir), cleanTreeHash(dir), 'clean tree: the HEAD tree');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'two\n');
  fs.writeFileSync(path.join(dir, 'new.txt'), 'x\n');
  fs.writeFileSync(path.join(dir, '.gitignore'), 'ignored.txt\n');
  const dirty = worktreeTreeHash(dir);
  assert.match(dirty, /^[0-9a-f]{40}$/);
  assert.equal(
    git('diff', '--cached', '--name-only').stdout,
    '',
    'nothing staged in the real index'
  );
  fs.writeFileSync(path.join(dir, 'ignored.txt'), 'x\n');
  assert.equal(worktreeTreeHash(dir), dirty, 'an ignored file does not count');
  git('add', '-A');
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'two');
  assert.equal(git('rev-parse', 'HEAD^{tree}').stdout.trim(), dirty);
});

test('worktreeTreeHash: a same-size edit in the second of the last git command is not read from the stale cached stat', () => {
  // The flake of the test above: git compares cached stat times in whole seconds and re-hashes an
  // entry that is not older than the index file ("racy"). On Linux the index copy has a fresh
  // mtime, so the copy has to carry the real index's, or a second boundary between two hashes turns
  // the entry into a trusted stale one. Here the second is pinned: file and index both ten seconds ago.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'green-racy-'));
  const git = (/** @type {string[]} */ ...args) =>
    spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
  git('init', '-q');
  git('config', 'core.trustctime', 'false');
  const old = Math.floor(Date.now() / 1000) - 10;
  const file = path.join(dir, 'a.txt');
  fs.writeFileSync(file, 'one\n');
  fs.utimesSync(file, old, old);
  git('add', 'a.txt');
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'one');
  fs.utimesSync(path.join(dir, '.git', 'index'), old, old);
  fs.writeFileSync(file, 'two\n'); // the same 4 bytes
  fs.utimesSync(file, old, old);
  const hash = worktreeTreeHash(dir);
  // No git status before this: it would refresh or smudge the real index and hide the case.
  git('add', '-A');
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'two');
  assert.equal(hash, git('rev-parse', 'HEAD^{tree}').stdout.trim());
});

test('green stamp with pushed commits: every pushed commit must have the green tree, whatever the working tree holds', () => {
  const { dir, git } = tempRepo();
  const first = git('rev-parse', 'HEAD').stdout.trim();
  fs.writeFileSync(greenStampPath(dir), `${cleanTreeHash(dir)}\n`);
  fs.writeFileSync(path.join(dir, 'a.txt'), 'edited after the commit\n');
  assert.equal(greenPassedOnThisTree(dir), false, 'without commits: a dirty tree never matches');
  assert.equal(greenPassedOnThisTree(dir, [first]), true, 'the pushed commit has the green tree');
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-am', 'two');
  const second = git('rev-parse', 'HEAD').stdout.trim();
  assert.equal(greenPassedOnThisTree(dir, [second]), false);
  assert.equal(greenPassedOnThisTree(dir, [first, second]), false, 'every commit must match');
  assert.equal(
    greenPassedOnThisTree(dir, ['0123456789012345678901234567890123456789']),
    false,
    'unknown commit'
  );
});

test('main: a full green run stamps a dirty tree with the tree its commit will have', () => {
  const { dir, git } = tempRepo();
  fs.writeFileSync(path.join(dir, 'a.txt'), 'dirty\n');
  const logs = fs.mkdtempSync(path.join(os.tmpdir(), 'green-stamp-logs-'));
  // The real step list (so the run stamps), every step faked as passing, no lock.
  const code = main({
    cwd: dir,
    tmpdir: logs,
    argv: [],
    isTTY: false,
    note: null,
    log: () => {},
    runStep: () => 0,
    takeLock: () => ({ held: false, waitedMs: 0, release() {}, beat() {} }),
  });
  assert.equal(code, 0);
  git('add', '-A');
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'dirty');
  assert.equal(
    fs.readFileSync(greenStampPath(dir), 'utf8').trim(),
    git('rev-parse', 'HEAD^{tree}').stdout.trim()
  );
  assert.equal(greenPassedOnThisTree(dir, [git('rev-parse', 'HEAD').stdout.trim()]), true);
  const run = fs.readdirSync(logs).find(n => n.startsWith('green-'));
  const timings = JSON.parse(fs.readFileSync(path.join(logs, run, 'timings.json'), 'utf8'));
  assert.equal(timings.steps.length, STEPS.length);
  assert.equal(timings.lockWaitMs, 0);
});

test('runLock: taken once at the first heavy step, beaten before each later step, released after the last heavy one', () => {
  const steps = ['docs', 'typecheck', 'light', 'build', 'tail'].map(name => ({
    name,
    cmd: 'x',
    args: [],
  }));
  assert.ok(HEAVY_STEPS.has('typecheck') && HEAVY_STEPS.has('build'));
  const events = [];
  const env = {};
  const take = label => {
    events.push(`take ${label}`);
    return {
      held: true,
      waitedMs: 4000,
      beat: s => events.push(`beat ${s}`),
      release: () => events.push('release'),
    };
  };
  const lock = runLock(steps, take, 'green wt', env);
  steps.forEach((s, i) => {
    lock.before(i, s);
    events.push(`run ${s.name}${env[HELD_ENV] ? ' (held)' : ''}`);
    lock.after(i);
  });
  lock.release();
  assert.deepEqual(events, [
    'run docs',
    'take green wt',
    'beat typecheck',
    'run typecheck (held)',
    'beat light',
    'run light (held)',
    'beat build',
    'run build (held)',
    'release',
    'run tail',
  ]);
  assert.equal(lock.waitedMs, 4000);
  assert.equal(env[HELD_ENV], undefined);
});

test('runLock: a run with no heavy step never takes the lock; a failure mid-run still releases', () => {
  const take = () => assert.fail('took the lock');
  const light = runLock([{ name: 'docs', cmd: 'x', args: [] }], take, 'g', {});
  light.before(0, { name: 'docs' });
  light.after(0);
  let released = 0;
  const env = {};
  const lock = runLock(
    [{ name: 'typecheck' }, { name: 'build' }].map(s => ({ ...s, cmd: 'x', args: [] })),
    () => ({ held: true, waitedMs: 0, beat() {}, release: () => released++ }),
    'g',
    env
  );
  lock.before(0, { name: 'typecheck' });
  lock.release();
  lock.release();
  assert.equal(released, 1);
  assert.equal(env[HELD_ENV], undefined);
});

test('solo steps (never two greens at once) are real heavy steps', () => {
  assert.ok(SOLO_STEPS.has('e2e'));
  for (const name of SOLO_STEPS) {
    assert.ok(HEAVY_STEPS.has(name), `${name} is heavy`);
    assert.ok(
      STEPS.some(s => s.name === name),
      `${name} is a step`
    );
  }
});

test('pushedCommits: the local shas of the pushed refs, without deletes', () => {
  const a = 'a'.repeat(40);
  const b = 'b'.repeat(40);
  const zero = '0'.repeat(40);
  const text = `refs/heads/x ${a} refs/heads/x ${zero}\n(delete) ${zero} refs/heads/old ${b}\nrefs/heads/y ${b} refs/heads/y ${a}\n\n`;
  assert.deepEqual(pushedCommits(text), [a, b]);
  assert.deepEqual(pushedCommits(''), []);
});

test('pre-push: only the lock-free em dash guard runs, and the pushed commits reach the green check', () => {
  const ran = [];
  const seen = [];
  const code = prePush({
    cwd: '.',
    env: {},
    log: () => {},
    commits: ['c1'],
    passedGreen: (_cwd, commits) => {
      seen.push(...commits);
      return false;
    },
    runCheck: c => {
      ran.push(c.name);
      return 0;
    },
  });
  assert.equal(code, 0);
  assert.deepEqual(seen, ['c1']);
  assert.deepEqual(ran, ['emdash:ratchet']);
});

test('pre-push: never takes the heavy lock and leaves lint and typecheck to CI', () => {
  const src = fs.readFileSync(new URL('./pre-push.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /withHeavyLock|heavy-lock\.mjs'/);
  assert.deepEqual(
    CHECKS.map(c => c.name),
    ['emdash:ratchet']
  );
});

test('pre-push: refuses a failing guard, skips after green or by hand', () => {
  const lines = [];
  const ran = [];
  const base = { cwd: '.', env: {}, log: l => lines.push(l), passedGreen: () => false };
  const failDash = c => {
    ran.push(c.name);
    return 1;
  };
  assert.equal(prePush({ ...base, runCheck: failDash }), 1);
  assert.deepEqual(ran, ['emdash:ratchet']);
  assert.match(lines.at(-1), /emdash:ratchet failed, push refused/);
  ran.length = 0;
  const fail = c => {
    ran.push(c.name);
    return 1;
  };
  assert.equal(prePush({ ...base, passedGreen: () => true, runCheck: fail }), 0);
  assert.equal(prePush({ ...base, env: { SKIP_PREPUSH: '1' }, runCheck: fail }), 0);
  assert.deepEqual(ran, []);
});

// ---- green --quick: what a branch touched, no heavy lock ----

const quickNames = files =>
  quickSteps(files, path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')).map(
    s => s.name
  );

test('quickSteps: typecheck and unit tests of each touched package only', () => {
  assert.deepEqual(quickNames(['packages/mcp-server/src/a.ts', 'packages/discord-bot/src/b.ts']), [
    'shared-link',
    'build-shared',
    'typecheck-discord-bot',
    'typecheck-mcp-server',
    'unit-discord-bot',
    'unit-mcp-server',
    'line-ratchet-quick',
    'unused-ratchet-quick',
  ]);
  // Markdown that is not there (deleted) gets only the link check.
  assert.deepEqual(quickNames(['docs/dev/X.md', 'changelog.d/x.md']), ['docs-links-quick']);
});

test('quickSteps: docs:ui and docs:kit also run for the sources and scenarios they read', () => {
  assert.ok(quickNames(['docs/player/join.md']).includes('docs-ui-quick'));
  assert.ok(quickNames(['packages/foundry-module/src/x.ts']).includes('docs-ui-quick'));
  assert.ok(quickNames(['packages/cogm-dashboard/web/src/App.tsx']).includes('docs-ui-quick'));
  assert.ok(quickNames(['scripts/test-kit/scenarios/a.scenario.mjs']).includes('docs-kit-quick'));
  assert.ok(quickNames(['scripts/test-kit/lib/contract.mjs']).includes('docs-kit-quick'));
  assert.ok(
    quickNames(['docs/dev/test-kit/scenarios-monsters-spells.md']).includes('docs-kit-quick')
  );
  assert.ok(!quickNames(['docs/dev/X.md']).includes('docs-ui-quick'));
});

test('quickSteps: a dashboard web or test-kit change builds the mcp-server and runs the kit scenario check', () => {
  const web = quickNames(['packages/cogm-dashboard/web/src/App.tsx']);
  assert.ok(web.includes('build-mcp-server') && web.includes('kit-check'), web.join(','));
  assert.ok(web.indexOf('build-mcp-server') < web.indexOf('kit-check'));
  assert.deepEqual(quickNames(['scripts/test-kit/scenarios/a.json']), [
    'docs-kit-quick',
    'kit-controls',
    'build-mcp-server',
    'kit-check',
  ]);
  // a module or catalogue input runs the control tests (a new control needs its skip row), not the scenario check
  assert.deepEqual(
    quickNames(['packages/foundry-module/src/ui/x.ts']).filter(n => n.startsWith('kit')),
    ['kit-controls']
  );
  assert.deepEqual(
    quickNames(['shared/src/usage-catalog.generated.ts']).filter(n => n.startsWith('kit')),
    ['kit-controls']
  );
  assert.ok(!quickNames(['packages/mcp-server/src/a.ts']).includes('kit-check'));
});

test('quickSteps: a shared change typechecks every package and tests shared', () => {
  assert.deepEqual(quickNames(['shared/src/types.ts']), [
    'shared-link',
    'build-shared',
    'typecheck-all',
    'lint-changed',
    'unit-shared',
    'line-ratchet-quick',
    'unused-ratchet-quick',
  ]);
});

test('quickSteps: a changed script runs its test, a changed test runs itself, a missing test is left out', () => {
  const steps = quickSteps(
    [
      'scripts/green.mjs',
      'scripts/pre-push.mjs',
      'scripts/no-such-thing.mjs',
      '.claude/hooks/guard-model.test.mjs',
    ],
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  );
  const t = steps.find(s => s.name === 'node-tests');
  assert.ok(t);
  assert.ok(t.args.includes('scripts/green.test.mjs'));
  assert.ok(t.args.includes('.claude/hooks/guard-model.test.mjs'));
  assert.ok(!t.args.some(a => a.includes('no-such-thing')));
});

test('quickSteps: session notes or the voice stack script run pytest, other files do not', () => {
  const here = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  for (const f of ['tools/session-notes/src/session_notes/outbox.py', 'scripts/voice-stack.ps1']) {
    const s = quickSteps([f], here).find(x => x.name === 'pytest-session-notes');
    assert.ok(s, f);
    assert.deepEqual(s.args.slice(0, 2), ['-m', 'pytest']);
  }
  assert.ok(!quickSteps(['scripts/green.mjs'], here).some(x => x.name === 'pytest-session-notes'));
});

test('quickSteps: a changed merge gate module runs the gate test', () => {
  const steps = quickSteps(
    ['scripts/lane-merge/reviews.mjs'],
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  );
  const t = steps.find(s => s.name === 'node-tests');
  assert.ok(t);
  assert.ok(t.args.includes('scripts/lane-merge.test.mjs'));
});

test('quickSteps: touched dashboard e2e specs build the dashboard and run only those specs', () => {
  const steps = quickSteps(['packages/cogm-dashboard/web/e2e/help.spec.ts']);
  const names = steps.map(s => s.name);
  assert.deepEqual(names, [
    'shared-link',
    'build-shared',
    'typecheck-cogm-dashboard',
    'lint-changed',
    'unit-cogm-dashboard',
    'unused-ratchet-quick',
    'catalog-check',
    'build-dashboard',
    'bundle-budget',
    'kit-controls',
    'build-mcp-server',
    'kit-check',
    'e2e-specs',
  ]);
  assert.deepEqual(steps.at(-1).args.slice(-2), ['--', 'e2e/help.spec.ts']);
});

test('quickSteps: dashboard web files add catalogue check, one build and the bundle budget', () => {
  assert.deepEqual(quickNames(['packages/cogm-dashboard/web/src/App.tsx']), [
    'shared-link',
    'build-shared',
    'typecheck-cogm-dashboard',
    'lint-changed',
    'unit-cogm-dashboard',
    'line-ratchet-quick',
    'unused-ratchet-quick',
    'catalog-check',
    'docs-ui-quick',
    'build-dashboard',
    'bundle-budget',
    'kit-controls',
    'build-mcp-server',
    'kit-check',
  ]);
  // A touched spec as well: still one build, the budget before e2e.
  const both = quickNames([
    'packages/cogm-dashboard/web/e2e/help.spec.ts',
    'packages/cogm-dashboard/web/src/App.tsx',
  ]);
  assert.equal(both.filter(n => n === 'build-dashboard').length, 1);
  assert.ok(both.indexOf('bundle-budget') < both.indexOf('e2e-specs'));
  const steps = quickSteps(['packages/cogm-dashboard/web/src/App.tsx']);
  assert.deepEqual(steps.find(s => s.name === 'bundle-budget').args, [
    'run',
    'bundle:budget',
    '-w',
    '@gnuminator/cogm-dashboard',
  ]);
  assert.deepEqual(steps.find(s => s.name === 'catalog-check').args, [
    'run',
    'usage:catalog:check',
  ]);
});

test('quickSteps: the catalogue check follows what usage-catalog.mjs scans', () => {
  for (const f of [
    'packages/cogm-dashboard/public/app.js',
    'packages/foundry-module/src/ui/x.ts',
    'scripts/usage-catalog.mjs',
    'shared/src/usage-catalog.generated.ts',
  ]) {
    assert.ok(quickNames([f]).includes('catalog-check'), f);
  }
  assert.ok(!quickNames(['packages/mcp-server/src/a.ts']).includes('catalog-check'));
  const pub = quickNames(['packages/cogm-dashboard/public/app.js']);
  assert.ok(
    !pub.includes('build-dashboard') && !pub.includes('bundle-budget'),
    'no web file, no build or budget'
  );
});

test('main --quick: dashboard web changes end with the screenshot note, others do not', () => {
  const lines = [];
  const base = {
    argv: ['--quick'],
    cwd: os.tmpdir(),
    tmpdir: fs.mkdtempSync(path.join(os.tmpdir(), 'quick-')),
    isTTY: false,
    note: null,
    log: l => lines.push(l),
    runStep: () => 0,
  };
  assert.equal(main({ ...base, changed: ['packages/cogm-dashboard/web/src/App.tsx'] }), 0);
  assert.equal(lines.at(-1), 'Screenshots are not checked locally; CI runs them.');
  lines.length = 0;
  assert.equal(main({ ...base, changed: ['packages/mcp-server/src/a.ts'] }), 0);
  assert.ok(!lines.some(l => l.includes('Screenshots')));
  lines.length = 0;
  assert.equal(
    main({ ...base, changed: ['packages/cogm-dashboard/web/src/App.tsx'], runStep: () => 1 }),
    1
  );
  assert.equal(lines.at(-1), 'Screenshots are not checked locally; CI runs them.');
});

test('quickSteps: no step name takes the heavy lock', () => {
  const all = quickSteps(
    [
      'shared/src/a.ts',
      'packages/cogm-dashboard/web/e2e/help.spec.ts',
      'packages/cogm-dashboard/web/src/a.tsx',
      'packages/foundry-module/src/a.ts',
      'scripts/green.mjs',
    ],
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  );
  for (const s of all) {
    assert.ok(!HEAVY_STEPS.has(s.name), `${s.name} would take a heavy slot`);
    assert.ok(!LIGHT_FIRST.has(s.name), `${s.name} would be reordered by lightFirst`);
    assert.doesNotThrow(() => commandLine(s));
  }
});

test('main --quick: no base ref is an error, not "nothing to check"', () => {
  const lines = [];
  const code = main({
    argv: ['--quick'],
    cwd: os.tmpdir(),
    isTTY: false,
    note: null,
    log: l => lines.push(l),
    changed: null,
    runStep: () => 0,
  });
  assert.equal(code, 2);
  assert.match(lines.at(-1), /found no base/);
});

test('main --quick --list: lists the quick steps, and no base is an error too', () => {
  const lines = [];
  const base = {
    argv: ['--quick', '--list'],
    cwd: os.tmpdir(),
    note: null,
    log: l => lines.push(l),
  };
  assert.equal(main({ ...base, changed: ['shared/src/a.ts'] }), 0);
  assert.deepEqual(lines, [
    'shared-link',
    'build-shared',
    'typecheck-all',
    'unit-shared',
    'line-ratchet-quick',
    'unused-ratchet-quick',
  ]);
  lines.length = 0;
  assert.equal(main({ ...base, changed: null }), 2);
  assert.match(lines.at(-1), /found no base/);
});

test('quickLintSteps: ESLint on changed TypeScript, markdownlint on changed Markdown, then the link check', t => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'quick-lint-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const touch = f => {
    fs.mkdirSync(path.dirname(path.join(cwd, f)), { recursive: true });
    fs.writeFileSync(path.join(cwd, f), '');
  };
  for (const f of [
    'packages/a/src/b.ts',
    'packages/a/src/c.tsx',
    'packages/a/src/types.d.ts',
    'docs/gm/x.md',
    'changelog.d/y.md',
    'scripts/z.mjs',
  ])
    touch(f);
  const files = [
    'packages/a/src/c.tsx',
    'packages/a/src/b.ts',
    'packages/a/src/types.d.ts',
    'packages/a/src/gone.ts',
    'docs/gm/x.md',
    'changelog.d/y.md',
    'docs/gm/gone.md',
    'scripts/z.mjs',
  ];
  const steps = quickLintSteps(files, cwd);
  assert.deepEqual(
    steps.map(s => s.name),
    ['lint-changed', 'docs-lint-changed', 'docs-links-quick']
  );
  // present files only, sorted; no .d.ts (ESLint ignores it), no deleted file (ESLint fails on it)
  assert.deepEqual(steps[0].args, [
    '--no-install',
    'eslint',
    '--no-warn-ignored',
    '--max-warnings',
    '0',
    'packages/a/src/b.ts',
    'packages/a/src/c.tsx',
  ]);
  assert.equal(steps[0].cmd, 'npx');
  // --no-globs: only the named files, not the config's "**/*.md"
  assert.deepEqual(steps[1].args, [
    'run',
    'docs:lint',
    '--',
    '--no-globs',
    'changelog.d/y.md',
    'docs/gm/x.md',
  ]);
  assert.deepEqual(steps[2].args, ['run', 'docs:links']);
  for (const s of steps) assert.doesNotThrow(() => commandLine(s));

  // A deleted Markdown file alone: nothing to lint, but a link to it may now be broken.
  assert.deepEqual(
    quickLintSteps(['docs/gm/gone.md'], cwd).map(s => s.name),
    ['docs-links-quick']
  );
  // No TypeScript or Markdown: no lint step.
  assert.deepEqual(quickLintSteps(['scripts/z.mjs', 'packages/a/package.json'], cwd), []);
  // A name that would need quoting is left out rather than breaking the command line.
  touch('docs/gm/with space.md');
  assert.deepEqual(
    quickLintSteps(['docs/gm/with space.md'], cwd).map(s => s.name),
    ['docs-links-quick']
  );
});

test('quickLintSteps: a changed lint config or a very long list lints everything', t => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'quick-lint-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const lintAll = {
    name: 'lint-changed',
    cmd: 'npm',
    args: ['run', 'lint', '--', '--max-warnings', '0'],
  };
  // ESLint's own inputs: its config, Prettier's (eslint-plugin-prettier), the type-aware tsconfig, the lockfile.
  for (const f of [
    'eslint.config.mjs',
    '.prettierrc',
    '.prettierignore',
    'tsconfig.eslint.json',
    'package-lock.json',
  ]) {
    assert.deepEqual(quickLintSteps([f], cwd), [lintAll], f);
  }
  assert.deepEqual(
    quickLintSteps(['.markdownlint-cli2.jsonc'], cwd).map(s => [s.name, ...s.args]),
    [
      ['docs-lint-changed', 'run', 'docs:lint'],
      ['docs-links-quick', 'run', 'docs:links'],
    ]
  );
  // Real-length paths: about 90 of them pass the budget, well under cmd.exe's 8191 characters.
  const dir = 'packages/cogm-dashboard/web/src/components/some-longer-folder';
  const make = n => {
    const list = Array.from({ length: n }, (_, i) => `${dir}/ComponentWithAName${i}.stories.tsx`);
    for (const f of list) {
      fs.mkdirSync(path.dirname(path.join(cwd, f)), { recursive: true });
      fs.writeFileSync(path.join(cwd, f), '');
    }
    return list;
  };
  const few = make(20);
  assert.equal(quickLintSteps(few, cwd)[0].cmd, 'npx');
  const many = make(120);
  assert.ok(many.join(' ').length > QUICK_LINT_MAX_CHARS);
  assert.deepEqual(quickLintSteps(many, cwd)[0], lintAll);
  const mdMany = many.map(f => f.replace(/\.stories\.tsx$/, '.md'));
  for (const f of mdMany) fs.writeFileSync(path.join(cwd, f), '');
  assert.deepEqual(quickLintSteps(mdMany, cwd)[0].args, ['run', 'docs:lint']);
  // Every per-file step stays under the limit, the npx or npm words included.
  for (const s of quickLintSteps(few, cwd)) assert.ok(commandLine(s).length < 8191);
});

test('quickSteps: the lint steps sit after the typecheck, before the unit tests, and take no heavy slot', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const names = quickNames(['packages/mcp-server/src/index.ts', 'docs/dev/ARCHITECTURE.md']);
  assert.deepEqual(names, [
    'shared-link',
    'build-shared',
    'typecheck-mcp-server',
    'lint-changed',
    'docs-lint-changed',
    'docs-links-quick',
    'unit-mcp-server',
    'line-ratchet-quick',
    'unused-ratchet-quick',
  ]);
  for (const s of quickSteps(
    ['packages/mcp-server/src/index.ts', 'docs/dev/ARCHITECTURE.md'],
    root
  )) {
    assert.ok(!HEAVY_STEPS.has(s.name), `${s.name} would take a heavy slot`);
    assert.ok(!LIGHT_FIRST.has(s.name), `${s.name} would be reordered by lightFirst`);
  }
});

test('cheapCiQuickSteps: unused ratchet on source changes, sweep coverage on tool module changes', () => {
  assert.deepEqual(cheapCiQuickSteps(['docs/dev/ARCHITECTURE.md']), []);
  assert.deepEqual(
    cheapCiQuickSteps(['packages/discord-bot/src/a.ts']).map(s => s.name),
    ['unused-ratchet-quick']
  );
  assert.deepEqual(
    cheapCiQuickSteps(['knip.json']).map(s => s.name),
    ['unused-ratchet-quick']
  );
  const tool = cheapCiQuickSteps(['packages/mcp-server/src/tools/modules/renown.ts']);
  assert.deepEqual(
    tool.map(s => s.name),
    ['unused-ratchet-quick', 'sweep-coverage-quick']
  );
  assert.deepEqual(tool[1].args.slice(-2), ['--', 'src/live-sweep-coverage.test.ts']);
  assert.deepEqual(
    cheapCiQuickSteps(['scripts/live-write-sweep.mjs']).map(s => s.name),
    ['sweep-coverage-quick']
  );
  assert.deepEqual(
    cheapCiQuickSteps(['tsconfig.json']).map(s => s.name),
    ['unused-ratchet-quick']
  );
  assert.ok(!HEAVY_STEPS.has('unused-ratchet-quick') && !HEAVY_STEPS.has('sweep-coverage-quick'));
  // Same npm script as the CI step, so the quick run cannot drift from it.
  const ci = ALL_CHECKS.find(c => c.name === 'unused-ratchet');
  assert.ok(JSON.stringify(ci).includes('unused:ratchet'));
});

test('quickSteps: a deleted package file still triggers that package', () => {
  assert.deepEqual(quickNames(['packages/mcp-server/src/gone.ts']), [
    'shared-link',
    'build-shared',
    'typecheck-mcp-server',
    'unit-mcp-server',
    'line-ratchet-quick',
    'unused-ratchet-quick',
  ]);
});

test('parseArgs: --quick stands alone', () => {
  assert.equal(parseArgs(['--quick']).quick, true);
  for (const bad of ['--cloud', '--all', '--only=a', '--skip=a', '--from=a']) {
    assert.match(parseArgs(['--quick', bad]).error ?? '', /--quick builds its own step list/);
  }
});

test('main --quick: runs the quick steps without the heavy lock, nothing to check is OK, no green stamp', () => {
  const ran = [];
  const lines = [];
  let locked = 0;
  const base = {
    argv: ['--quick'],
    cwd: os.tmpdir(),
    tmpdir: fs.mkdtempSync(path.join(os.tmpdir(), 'quick-')),
    isTTY: false,
    note: null,
    log: l => lines.push(l),
    takeLock: () => {
      locked++;
      return { release() {}, beat() {}, waitedMs: 0 };
    },
    runStep: s => {
      ran.push(s.name);
      return 0;
    },
  };
  assert.equal(main({ ...base, changed: ['packages/mcp-server/src/a.ts'] }), 0);
  assert.deepEqual(ran, [
    'shared-link',
    'build-shared',
    'typecheck-mcp-server',
    'unit-mcp-server',
    'line-ratchet-quick',
    'unused-ratchet-quick',
  ]);
  assert.equal(locked, 0, 'a quick run takes no heavy slot');
  assert.match(lines.at(-1), /^green: OK, 6 steps/);
  lines.length = 0;
  assert.equal(main({ ...base, changed: ['LICENSE'] }), 0);
  assert.match(lines.at(-1), /OK \(quick\), nothing to check/);
  assert.equal(main({ ...base, changed: ['packages/mcp-server/src/a.ts'], runStep: () => 1 }), 1);
});

// ---- green --cloud: a fake git and a fake gh, no network ----

const SHA = 'a'.repeat(40);

/** A fake git: `over` replaces the answer for a command. */
function fakeGit(over = {}) {
  const answers = {
    'status --porcelain': '',
    'rev-parse --abbrev-ref HEAD': 'claude/topic',
    'rev-parse HEAD': SHA,
    'remote get-url aitool': 'https://github.com/Gnuminator/Foundry-VTT-MCP-Ai-Tool.git',
    'ls-remote aitool refs/heads/claude/topic': `${SHA}\trefs/heads/claude/topic`,
    ...over,
  };
  return args => {
    const v = answers[args.join(' ')];
    return v === undefined
      ? { status: 1, stdout: '', stderr: 'no' }
      : { status: 0, stdout: v, stderr: '' };
  };
}

/** A fake gh over scripted runs; records every call. */
function fakeGh({
  existing = [],
  laterExisting = null,
  dispatched = [],
  views = [],
  dispatchStatus = 0,
  openPr = false,
  listFails = false,
  viewFails = false,
}) {
  const calls = [];
  let viewNo = 0;
  let commitLists = 0;
  const gh = args => {
    calls.push(args.join(' '));
    if (args[0] === 'pr')
      return { status: 0, stdout: JSON.stringify(openPr ? [{ number: 1 }] : []), stderr: '' };
    if (args[0] === 'run' && args[1] === 'list') {
      if (listFails) return { status: 1, stdout: '', stderr: 'gh: not logged in' };
      const isCommit = args.includes('--commit');
      const rows = isCommit
        ? commitLists++ > 0 && laterExisting
          ? laterExisting
          : existing
        : args.includes('workflow_dispatch')
          ? dispatched
          : [];
      return { status: 0, stdout: JSON.stringify(rows), stderr: '' };
    }
    if (args[0] === 'workflow') return { status: dispatchStatus, stdout: '', stderr: 'HTTP 403' };
    if (args[0] === 'run' && args[1] === 'view') {
      if (viewFails) return { status: 1, stdout: '', stderr: 'HTTP 401' };
      return {
        status: 0,
        stdout: JSON.stringify(views[Math.min(viewNo++, views.length - 1)]),
        stderr: '',
      };
    }
    return { status: 1, stdout: '', stderr: 'unexpected' };
  };
  return { gh, calls };
}

function cloud(git, gh, extra = {}) {
  const lines = [];
  let t = 0;
  const code = cloudGreen({
    cwd: '.',
    git,
    gh,
    now: () => t,
    sleep: ms => {
      t += ms;
    },
    log: l => lines.push(l),
    pollMs: 1000,
    findMs: 3000,
    timeoutMs: 60_000,
    ...extra,
  });
  return { code, lines };
}

const doneView = (conclusion, jobs = []) => ({
  status: 'completed',
  conclusion,
  url: 'https://gh/run/7',
  jobs,
});

test('parseArgs: --cloud is a flag that cannot be mixed with step selection', () => {
  assert.equal(parseArgs(['--cloud']).cloud, true);
  assert.equal(parseArgs([]).cloud, false);
  assert.match(parseArgs(['--cloud', '--only', 'e2e']).error, /cannot be combined/);
  assert.match(parseArgs(['--cloud', '--from', 'build']).error, /cannot be combined/);
});

test('main --cloud with a step flag is a usage error and never touches the lock or a step', () => {
  const lines = [];
  const code = main({
    argv: ['--cloud', '--all'],
    log: l => lines.push(l),
    takeLock: () => assert.fail('no lock for --cloud'),
    runStep: () => assert.fail('no local step for --cloud'),
  });
  assert.equal(code, 2);
  assert.match(lines[0], /cannot be combined/);
});

test('main --cloud runs CI through gh: no heavy lock, no local step, no green stamp', () => {
  const lines = [];
  const { gh } = fakeGh({
    existing: [
      {
        databaseId: 7,
        status: 'completed',
        conclusion: 'success',
        headSha: SHA,
        event: 'pull_request',
      },
    ],
    views: [doneView('success')],
  });
  const code = main({
    argv: ['--cloud'],
    log: l => lines.push(l),
    takeLock: () => assert.fail('no lock for --cloud'),
    runStep: () => assert.fail('no local step for --cloud'),
    cloudOptions: { git: fakeGit(), gh, sleep: () => {}, pollMs: 1 },
  });
  assert.equal(code, 0);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^green: OK \(cloud\)/);
});

test('repoFromUrl reads https and ssh remotes', () => {
  assert.equal(
    repoFromUrl('https://github.com/Gnuminator/Foundry-VTT-MCP-Ai-Tool.git'),
    'Gnuminator/Foundry-VTT-MCP-Ai-Tool'
  );
  assert.equal(
    repoFromUrl('git@github.com:Gnuminator/Foundry-VTT-MCP-Ai-Tool.git'),
    'Gnuminator/Foundry-VTT-MCP-Ai-Tool'
  );
  assert.equal(repoFromUrl('https://example.com/x/y'), null);
});

test('cloud: refuses a dirty tree', () => {
  const { gh, calls } = fakeGh({});
  const { code, lines } = cloud(fakeGit({ 'status --porcelain': ' M scripts/green.mjs' }), gh);
  assert.equal(code, 1);
  assert.match(lines[0], /uncommitted changes/);
  assert.deepEqual(calls, []);
});

test('cloud: refuses a HEAD that is not pushed', () => {
  const { gh, calls } = fakeGh({});
  const git = fakeGit({
    'ls-remote aitool refs/heads/claude/topic': `${'b'.repeat(40)}\trefs/heads/claude/topic`,
  });
  const { code, lines } = cloud(git, gh);
  assert.equal(code, 1);
  assert.match(lines[0], /not pushed to aitool\/claude\/topic/);
  assert.deepEqual(calls, []);
  const none = cloud(fakeGit({ 'ls-remote aitool refs/heads/claude/topic': '' }), gh);
  assert.match(none.lines[0], /not pushed/);
});

test('cloud: reuses the CI run already started for the head and prints one OK line', () => {
  const { gh, calls } = fakeGh({
    existing: [
      { databaseId: 7, status: 'in_progress', conclusion: '', headSha: SHA, event: 'pull_request' },
    ],
    views: [{ status: 'in_progress', conclusion: '', url: 'u', jobs: [] }, doneView('success')],
  });
  const { code, lines } = cloud(fakeGit(), gh);
  assert.equal(code, 0);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^green: OK \(cloud\), CI run https:\/\/gh\/run\/7 for aaaaaaaa in 0m1s$/);
  assert.ok(!calls.some(c => c.startsWith('workflow run')), 'no second run when one exists');
});

test('cloud: a cancelled run does not count, ci.yml is dispatched on the branch and its run is found', () => {
  const { gh, calls } = fakeGh({
    existing: [
      { databaseId: 5, status: 'completed', conclusion: 'cancelled', headSha: SHA, event: 'push' },
    ],
    dispatched: [
      {
        databaseId: 6,
        status: 'completed',
        conclusion: 'success',
        headSha: 'c'.repeat(40),
        event: 'workflow_dispatch',
      },
      { databaseId: 7, status: 'queued', conclusion: '', headSha: SHA, event: 'workflow_dispatch' },
    ],
    views: [doneView('success')],
  });
  const { code } = cloud(fakeGit(), gh);
  assert.equal(code, 0);
  assert.ok(
    calls.includes('workflow run ci.yml -R Gnuminator/Foundry-VTT-MCP-Ai-Tool --ref claude/topic')
  );
  assert.ok(calls.some(c => c.startsWith('run view 7 ')));
});

test('cloud: a failed run names the failed job, step and URL', () => {
  const { gh } = fakeGh({
    existing: [
      {
        databaseId: 7,
        status: 'completed',
        conclusion: 'failure',
        headSha: SHA,
        event: 'pull_request',
      },
    ],
    views: [
      doneView('failure', [
        {
          name: 'build-test (Node 22)',
          conclusion: 'failure',
          url: 'https://gh/job/1',
          steps: [
            { name: 'Setup', conclusion: 'success' },
            { name: 'Run e2e', conclusion: 'failure' },
          ],
        },
        { name: 'build-test (Node 24)', conclusion: 'success', url: 'https://gh/job/2', steps: [] },
      ]),
    ],
  });
  const { code, lines } = cloud(fakeGit(), gh);
  assert.equal(code, 1);
  assert.equal(lines.length, 1);
  assert.equal(
    lines[0],
    'green: FAILED (cloud, failure) build-test (Node 22) at step "Run e2e" (https://gh/job/1) (an earlier run; gh run rerun 7 --failed to retry)'
  );
});

test('cloud: a branch with an open PR waits for the pull_request run instead of dispatching', () => {
  const { gh, calls } = fakeGh({
    openPr: true,
    existing: [],
    laterExisting: [
      { databaseId: 7, status: 'queued', conclusion: '', headSha: SHA, event: 'pull_request' },
    ],
    views: [doneView('success')],
  });
  const { code } = cloud(fakeGit(), gh);
  assert.equal(code, 0);
  assert.ok(!calls.some(c => c.startsWith('workflow run')), 'no dispatch next to the PR run');
});

test('cloud: an open PR whose run never shows up still gets a dispatch with its own time to be found', () => {
  const { gh, calls } = fakeGh({
    openPr: true,
    existing: [],
    dispatched: [
      { databaseId: 7, status: 'queued', conclusion: '', headSha: SHA, event: 'workflow_dispatch' },
    ],
    views: [doneView('success')],
  });
  const { code } = cloud(fakeGit(), gh);
  assert.equal(code, 0);
  assert.ok(calls.some(c => c.startsWith('workflow run')));
});

test('cloud: gh and git errors are reported, not turned into a dispatch or a wrong message', () => {
  const list = fakeGh({ listFails: true });
  const a = cloud(fakeGit(), list.gh);
  assert.equal(a.code, 1);
  assert.match(a.lines[0], /could not list CI runs \(gh: gh: not logged in\)/);
  assert.ok(!list.calls.some(c => c.startsWith('workflow run')));
  const view = fakeGh({
    existing: [{ databaseId: 7, status: 'queued', conclusion: '', headSha: SHA, event: 'push' }],
    viewFails: true,
  });
  const b = cloud(fakeGit(), view.gh);
  assert.equal(b.code, 1);
  assert.match(b.lines[0], /gh failed 5 times in a row while waiting for run 7: HTTP 401/);
  const ls = args =>
    args[0] === 'ls-remote'
      ? { status: 128, stdout: '', stderr: 'fatal: unable to access' }
      : fakeGit()(args);
  const c = cloud(ls, fakeGh({}).gh);
  assert.match(c.lines[0], /could not reach aitool: fatal: unable to access/);
});

test('cloud: a run cancelled while waiting is called cancelled, and main is refused', () => {
  const { gh } = fakeGh({
    existing: [{ databaseId: 7, status: 'queued', conclusion: '', headSha: SHA, event: 'push' }],
    views: [
      doneView('cancelled', [{ name: 'build-test', conclusion: 'cancelled', url: 'j', steps: [] }]),
    ],
  });
  const a = cloud(fakeGit(), gh);
  assert.equal(a.code, 1);
  assert.match(
    a.lines[0],
    /^green: FAILED \(cloud, cancelled\) CI run https:\/\/gh\/run\/7 was cancelled/
  );
  const b = cloud(fakeGit({ 'rev-parse --abbrev-ref HEAD': 'main' }), fakeGh({}).gh);
  assert.equal(b.code, 1);
  assert.match(b.lines[0], /CI on main runs on push/);
});

test('ci.yml keeps what --cloud relies on: workflow_dispatch and a per-ref concurrency group', () => {
  const yml = fs.readFileSync(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.github', 'workflows', 'ci.yml'),
    'utf8'
  );
  assert.match(yml, /^ {2}workflow_dispatch:/m);
  assert.match(yml, /^ {2}group: .*github\.ref/m);
});

test('ci.yml: every job name carries the dispatch suffix, so a --cloud run never shares a check key with the PR run', () => {
  const yml = fs.readFileSync(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.github', 'workflows', 'ci.yml'),
    'utf8'
  );
  const lines = yml.split(/\r?\n/);
  const jobsAt = lines.indexOf('jobs:');
  assert.ok(jobsAt > 0, 'a jobs: section');
  // split the jobs: section into one block per job id; each needs exactly one name: with the suffix
  const blocks = [];
  for (const l of lines.slice(jobsAt + 1)) {
    if (/^ {2}[A-Za-z0-9_-]+:\s*$/.test(l)) blocks.push({ id: l.trim(), names: [] });
    else if (/^ {4}name: /.test(l) && blocks.length) blocks.at(-1).names.push(l);
  }
  assert.ok(blocks.length >= 6, 'the jobs were found');
  for (const b of blocks) {
    assert.equal(
      b.names.length,
      1,
      `${b.id} has exactly one name: line (a job without one shares its key)`
    );
    assert.ok(
      b.names[0].endsWith("${{ github.event_name == 'workflow_dispatch' && ' [dispatch]' || '' }}"),
      b.id
    );
  }
  // --cloud on a branch without a PR still has what it needs: the dispatch trigger to start a run
  assert.match(yml, /^ {2}workflow_dispatch:/m);
});

test('cloud: refuses when the dispatch is rejected or no run shows up', () => {
  const rejected = cloud(fakeGit(), fakeGh({ dispatchStatus: 1 }).gh);
  assert.equal(rejected.code, 1);
  assert.match(rejected.lines[0], /could not start ci\.yml: HTTP 403/);
  const missing = cloud(fakeGit(), fakeGh({}).gh);
  assert.equal(missing.code, 1);
  assert.match(missing.lines[0], /found no run for aaaaaaaa/);
});

test('cloud: gives up when the run is still going at the timeout', () => {
  const { gh } = fakeGh({
    existing: [{ databaseId: 7, status: 'queued', conclusion: '', headSha: SHA, event: 'push' }],
    views: [{ status: 'queued', conclusion: '', url: 'u', jobs: [] }],
  });
  const { code, lines } = cloud(fakeGit(), gh, { timeoutMs: 5000 });
  assert.equal(code, 1);
  assert.match(lines[0], /still going after 0m5s/);
});

// ---- scripts/checks.mjs: the one list of checks ----

test('checks.mjs: drift-check.mjs holds exactly the guards checks.mjs marks as drift', async () => {
  const { driftChecks } = await import('./checks.mjs');
  const { CHECKS: driftLiteral } = await import('./drift-check.mjs');
  assert.deepEqual(driftLiteral, driftChecks());
});

test('checks.mjs: names are unique, every entry has a group, and green gets the step view', async () => {
  const { CHECKS: all, STEPS: steps, HEAVY_STEPS: heavy } = await import('./checks.mjs');
  const names = all.map(c => c.name);
  assert.equal(new Set(names).size, names.length);
  for (const c of all) assert.ok(c.group, `${c.name} needs a group`);
  assert.deepEqual(
    steps.map(s => s.name),
    all.filter(c => c.steps !== false).map(c => c.name)
  );
  for (const h of heavy) assert.ok(names.includes(h), `HEAVY_STEPS names unknown step ${h}`);
});

test('scripts/tsconfig.json typechecks every gate script, and its file list only grows', () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const cfg = JSON.parse(fs.readFileSync(path.join(here, 'tsconfig.json'), 'utf8'));
  // Baseline: add a script here when it joins the config; never remove one.
  const baseline = ['checks.mjs', 'drift-check.mjs', 'green.mjs', 'lane-merge.mjs'];
  for (const f of baseline) {
    assert.ok(cfg.files.includes(f), `${f} is gone from scripts/tsconfig.json`);
  }
  // checkJs is off, so every listed file must opt in itself or it is not checked at all.
  for (const f of cfg.files) {
    const head = fs.readFileSync(path.join(here, f), 'utf8').split('\n').slice(0, 3).join('\n');
    assert.match(head, /\/\/ @ts-check/, `${f} lost its // @ts-check line`);
  }
  const root = JSON.parse(fs.readFileSync(path.join(here, '..', 'package.json'), 'utf8'));
  assert.ok(root.scripts.typecheck.endsWith('tsc -p scripts/tsconfig.json'));
});

test('every file under scripts/lane-merge/ opts in to type checking with // @ts-check', () => {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'lane-merge');
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.mjs'));
  assert.ok(files.length > 0);
  for (const f of files) {
    const head = fs.readFileSync(path.join(dir, f), 'utf8').split('\n').slice(0, 3).join('\n');
    assert.match(head, /\/\/ @ts-check/, `scripts/lane-merge/${f} lost its // @ts-check line`);
  }
});

test('quick run: the line ratchet runs when a counted source file changed, and not otherwise', () => {
  const names = (/** @type {string[]} */ files) =>
    quickSteps(files, '/nonexistent').map(s => s.name);
  assert.ok(names(['packages/mcp-server/src/app.ts']).includes('line-ratchet-quick'));
  assert.ok(names(['scripts/line-baseline.json']).includes('line-ratchet-quick'));
  assert.ok(!names(['docs/dev/ARCHITECTURE.md']).includes('line-ratchet-quick'));
  assert.ok(!names(['packages/mcp-server/src/app.test.ts']).includes('line-ratchet-quick'));
});
