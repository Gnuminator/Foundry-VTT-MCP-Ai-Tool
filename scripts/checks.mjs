#!/usr/bin/env node
// @ts-check
/**
 * The one list of checks (D-122 restructure R1). Every command the CI job `build-test` runs, every
 * step of `npm run green`, and every guard of `npm run drift:check` is one entry here:
 *
 *   - `green.mjs` runs STEPS (the entries that are CI steps) and takes HEAVY_STEPS from `heavy`.
 *   - `drift-check.mjs` keeps a literal copy of its guards: the merge gate runs main's copy of that
 *     file on its own and falls back to the branch's copy when it imports another repo file
 *     (lane-merge.mjs, driftCheck), so it must not import this module. `green.test.mjs` compares
 *     that copy with `driftChecks()` below, so the two cannot drift apart.
 *   - CI runs each group in CI_GROUPS as one step `node scripts/checks.mjs --run <group>`, in the
 *     jobs `static`, `scripts`, `pi` and `build-test-steps` (a group that needs the build goes in
 *     `build-test-steps`; the job `build-test` is only the summary of those four).
 *     `green.test.mjs` parses `.github/workflows/ci.yml` (scripts/ci-yaml.mjs) and fails
 *     when a test command stands in ci.yml outside such a call, or a group is not called.
 *
 * Adding a script test (`*.test.mjs` under .claude/hooks, scripts, deploy, installer or tools) needs no
 * edit here: `nodeTestsIn` finds it by folder. A test file that another command runs (an npm
 * script, another workflow) is a named exception in TEST_FOLDER_EXCEPTIONS; `test-coverage-check.mjs`
 * proves every test runs somewhere. ci.yml needs no change.
 *
 *   node scripts/checks.mjs --list         print every entry: name, group and where it runs
 *   node scripts/checks.mjs --run <group>  run a CI group; table of checks and seconds to the job summary
 *   node scripts/checks.mjs --applies windows   `run=true|false` for the Windows job's later steps
 *   node scripts/checks.mjs --matrix pi    the matrix of the Pi container job, as JSON
 *   node scripts/checks.mjs --matrix e2e|visual   the shard list of a Playwright job, as JSON
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * @typedef {{ name: string, cmd: string, args: string[], env?: Record<string, string> }} Step
 * @typedef {Step & { group: string, steps?: false, cwd?: string, drift?: Drift }} Check
 * @typedef {{ name: string, order: number, when?: string[], needs?: string, cwd?: string, heavy?: boolean }} Drift
 */

/** A guard with `when` runs only if the branch or main since the merge base changed a file under it. */
const DASHBOARD_PATH = ['packages/cogm-dashboard/', 'shared/']; // the web bundle imports shared/src

/**
 * The steps that need a lot of RAM or CPU (lint, type check, build, the test suites, the browser
 * run). A run takes the heavy-check lock once, at its first heavy step, and keeps it until its last
 * one, so parallel greens and the gate's drift check take turns per run instead of queueing again
 * for every step (see scripts/heavy-lock.mjs).
 */
export const HEAVY_STEPS = new Set([
  'typecheck',
  'typecheck-tests',
  'lint-ratchet',
  'build',
  'kit-test',
  'test-shared',
  'test-foundry-module',
  'test-mcp-server',
  'test-cogm-dashboard',
  'test-discord-bot',
  'test-obsidian-plugin',
  'e2e',
]);

/** The unit-test steps run with CI=true, as on the runner (vitest then runs once, not in watch mode). */
const CI = { CI: 'true' };

/** A step that runs `npm run <script>`. */
const npmRun = (
  /** @type {string} */ name,
  /** @type {string} */ group,
  /** @type {string} */ script,
  /** @type {Partial<Check>} */ extra = {}
) => ({
  name,
  group,
  cmd: 'npm',
  args: ['run', script],
  ...extra,
});

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Folders the `*.test.mjs` walk never enters. */
const WALK_SKIP = new Set(['node_modules', 'dist', '.git', 'worktrees', '.aux']);

/**
 * Every `*.test.mjs` under a folder of the repo, as forward-slash paths relative to the root, sorted.
 * @param {string} dir @param {string} [root]
 * @returns {string[]}
 */
export function findNodeTests(dir, root = ROOT) {
  /** @type {string[]} */
  const found = [];
  /** @param {string} rel */
  const walk = rel => {
    let entries;
    try {
      entries = fs.readdirSync(path.join(root, rel), { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const next = `${rel}/${e.name}`;
      if (e.isDirectory()) {
        if (!WALK_SKIP.has(e.name)) walk(next);
      } else if (e.name.endsWith('.test.mjs')) found.push(next);
    }
  };
  walk(dir);
  return found.sort();
}

/**
 * The named exceptions to the folder walk: tests another command already runs (a path, or a folder
 * ending in `/`). Each value says where. A test outside the walk and this list fails `coverage-check`.
 * @type {Record<string, string>}
 */
export const TEST_FOLDER_EXCEPTIONS = {
  'scripts/test-kit/': 'npm run kit:test (the kit group)',
  'scripts/dev/': 'npm run dev:test',
  'scripts/tool-eval/': 'npm run dev:test',
  'scripts/wiki/': 'npm run wiki:test (wiki-scripts)',
  'scripts/site/build.test.mjs': 'workflow wiki.yml',
  'scripts/dep-ranges-check.test.mjs': 'npm run deps:check',
  'scripts/docs-quest-check.test.mjs': 'npm run docs:links',
  'scripts/pi/docker-compose.test.mjs':
    'the pi-container shard stage 23 and 24 (PI_CONTAINER_MATRIX)',
  'scripts/pi/cutover-guard-container.test.mjs': 'the ARM job, check pi-cutover-guard-container',
  'deploy/pi/healthcheck.test.mjs': 'workflow pi-images.yml',
};

const PI_TESTS_IN_SCRIPTS_GROUP = [
  'scripts/pi/obsidian-plugin-guides.test.mjs',
  'scripts/pi/runtime-imports.test.mjs',
  'scripts/pi/world-switches.test.mjs',
];

/**
 * The node tests that run a `.ps1` file for real. The Linux jobs run them too where they can, but
 * the Windows-only cases skip there, so the CI job `windows-tests` runs the whole list again on
 * Windows. `green.test.mjs` fails when a test starts PowerShell and is not listed.
 */
export const WINDOWS_PS1_TESTS = [
  'installer/nsis/client-update.test.mjs',
  'installer/nsis/configure-claude.test.mjs',
  'scripts/away/away-preflight.test.mjs',
  'scripts/data-folder.test.mjs',
  'scripts/gpu-lock.test.mjs',
  'scripts/pi/backup-pull-record.test.mjs',
  'scripts/pi/fetch-kit-login.test.mjs',
  'scripts/pi/pull-destination.test.mjs',
  'scripts/pi/push-world.test.mjs',
  'scripts/pi/space-check.test.mjs',
  'scripts/plan-b/plan-b.test.mjs',
  'scripts/test-kit/test/lock-note.test.mjs',
  'scripts/test-kit/test/stop-decision.test.mjs',
  'scripts/test-kit/test/sync-watch.test.mjs',
  'scripts/test-kit/test/test-env-safety.test.mjs',
  'scripts/test-kit/test/world-verified.test.mjs',
  'scripts/tv/start-table-viewer.test.mjs',
  'scripts/voice-image-hash.test.mjs',
];

/**
 * Files that are mostly long bash suites (minutes in Git Bash, and Linux runs them) with a suite or
 * two that run a .ps1: the Windows job runs only the named suites, by their exact `describe` name.
 */
export const WINDOWS_PS1_SUITES = {
  'scripts/pi/pi-stage-safety.test.mjs': 'set-discord-token.ps1 passes FORCE through',
  'scripts/pi/switch-world.test.mjs': 'switch-world.ps1',
};

/** The `--test-name-pattern` arguments for WINDOWS_PS1_SUITES. */
const suitePatterns = () =>
  Object.values(WINDOWS_PS1_SUITES).map(
    name => `--test-name-pattern=^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`
  );

/**
 * A step that runs `node --test` on every `*.test.mjs` found under `dirs` (a folder walk, not a
 * list of files), minus the exceptions and any `also` prefix that belongs to another check.
 */
const nodeTestsIn = (
  /** @type {string} */ name,
  /** @type {string} */ group,
  /** @type {string[]} */ dirs,
  /** @type {string[]} */ also = []
) => {
  const except = [...Object.keys(TEST_FOLDER_EXCEPTIONS), ...also];
  const files = dirs
    .flatMap(d => findNodeTests(d))
    .filter(f => !except.some(x => f === x || (x.endsWith('/') && f.startsWith(x))));
  return { name, group, cmd: 'node', args: ['--test', ...files], env: CI };
};

/** A step that runs `npm test -w <workspace>`. */
const workspaceTest = (/** @type {string} */ name, /** @type {string} */ ws) => ({
  name,
  group: 'unit',
  cmd: 'npm',
  args: ['test', '-w', `@gnuminator/${ws}`],
  env: CI,
});

/**
 * Every check, in the order green runs them (CI runs each CI group in this order). A chained CI
 * command (`a && b`) is one entry per part, so a failure names the part that broke. `group` names
 * the family a check belongs to (for the grouped CI steps that follow this list). An entry with
 * `steps: false` is only a drift guard: CI and green do not run it as a step of their own.
 * An entry's `drift` says that `npm run drift:check` runs it too, under that guard name.
 * @type {Check[]}
 */
export const CHECKS = [
  { name: 'typecheck', group: 'static', cmd: 'npm', args: ['run', 'typecheck'] },
  npmRun('typecheck-tests', 'static', 'typecheck:tests'),
  npmRun('lint-ratchet', 'static', 'lint:ratchet', { drift: { name: 'lint baseline', order: 1 } }),
  npmRun('emdash-ratchet', 'static', 'emdash:ratchet', {
    drift: { name: 'em-dash baseline', order: 2 },
  }),
  npmRun('line-ratchet', 'static', 'line:ratchet', {
    drift: { name: 'line baseline', order: 7.5 },
  }),
  npmRun('version-check', 'static', 'version:check', { drift: { name: 'version sync', order: 5 } }),
  npmRun('dep-ranges', 'static', 'deps:check', {
    drift: { name: 'dependency ranges', order: 5.5 },
  }),
  npmRun('usage-catalog', 'static', 'usage:catalog:check', {
    drift: { name: 'usage catalog', order: 4 },
  }),
  npmRun('unused-ratchet', 'static', 'unused:ratchet', {
    drift: { name: 'unused baseline', order: 13, heavy: true },
  }),
  npmRun('docs-lint', 'docs', 'docs:lint', { drift: { name: 'docs lint', order: 6 } }),
  npmRun('docs-links', 'docs', 'docs:links', { drift: { name: 'docs links', order: 7 } }),
  npmRun('docs-ui', 'docs', 'docs:ui'),
  npmRun('docs-kit', 'docs', 'docs:kit:check'),
  // Script tests by folder: a new `*.test.mjs` there joins its check with no edit here.
  nodeTestsIn('hook-tests', 'hooks', ['.claude/hooks']),
  nodeTestsIn('script-tests', 'scripts', ['scripts', 'installer'], ['scripts/pi/']),
  nodeTestsIn('pi-tests', 'pi', ['scripts/pi', 'deploy'], PI_TESTS_IN_SCRIPTS_GROUP),
  // Pi-folder tests that read files outside the pi group's paths, so they run in the scripts group.
  {
    name: 'pi-wide-tests',
    group: 'scripts',
    cmd: 'node',
    args: ['--test', ...PI_TESTS_IN_SCRIPTS_GROUP],
    env: CI,
  },
  nodeTestsIn('tool-tests', 'tools', ['tools']),
  { name: 'dev-scripts', group: 'scripts', cmd: 'npm', args: ['run', 'dev:test'], env: CI },
  // Not in the `pi` group: world-switches, runtime-imports and the Obsidian guides read module and
  // package sources and the docs (packages/*, docs/), so a pull request outside the Pi paths can break them.
  { name: 'wiki-scripts', group: 'scripts', cmd: 'npm', args: ['run', 'wiki:test'], env: CI },
  { name: 'coverage-check', group: 'gate', cmd: 'node', args: ['scripts/test-coverage-check.mjs'] },
  npmRun('changelog', 'static', 'changelog:check', {
    drift: { name: 'changelog fragments', order: 3 },
  }),
  { name: 'gm-coach-build', group: 'tools', cmd: 'node', args: ['tools/gm-coach/build.mjs'] },
  { name: 'prep-ritual-build', group: 'tools', cmd: 'node', args: ['tools/prep-ritual/build.mjs'] },
  { name: 'build', group: 'build', cmd: 'npm', args: ['run', 'build'] },
  // The release workflow's esbuild bundles (index and backend), so an esbuild bump or a import
  // esbuild cannot follow fails on the PR and not at the next release.
  { name: 'bundle-server', group: 'build', cmd: 'npm', args: ['run', 'bundle:server'] },
  {
    // CI runs this on Node 24 only; green is run on Node 24.
    name: 'bundle-budget',
    group: 'build',
    cmd: 'npm',
    args: ['run', 'bundle:budget', '-w', '@gnuminator/cogm-dashboard'],
    drift: {
      name: 'dashboard bundle budget',
      order: 11,
      when: DASHBOARD_PATH,
      needs: 'dashboard build',
    },
  },
  { name: 'kit-test', group: 'kit', cmd: 'npm', args: ['run', 'kit:test'], env: CI },
  { name: 'kit-check', group: 'kit', cmd: 'node', args: ['scripts/test-kit/kit.mjs', 'check'] },
  {
    name: 'kit-fake',
    group: 'kit',
    cmd: 'node',
    args: ['scripts/test-kit/kit.mjs', 'all', '--fake'],
    env: { TEST_KIT_HOME: path.join(os.tmpdir(), 'green-test-kit') },
  },
  // The shared unit tests also run in the merge gate's drift check, on the merged tree, whenever
  // the branch or main since the merge base touched shared/: a shared change that breaks them
  // is refused before merge, not found on main afterwards.
  {
    ...workspaceTest('test-shared', 'shared'),
    drift: { name: 'shared unit tests', order: 12, heavy: true, when: ['shared/'] },
  },
  workspaceTest('test-foundry-module', 'foundry-module'),
  workspaceTest('test-mcp-server', 'mcp-server'),
  workspaceTest('test-cogm-dashboard', 'cogm-dashboard'),
  workspaceTest('test-discord-bot', 'discord-bot'),
  workspaceTest('test-obsidian-plugin', 'obsidian-plugin'),
  {
    name: 'mcp-schema-smoke',
    group: 'smoke',
    cmd: 'node',
    args: ['scripts/mcp-schema-smoke-test.mjs'],
  },
  {
    // Spawns the standalone entrypoint in control-only mode on a free port (never a live port)
    // and asserts ping and list_tools over the wire.
    name: 'standalone-smoke',
    group: 'smoke',
    cmd: 'node',
    args: ['scripts/standalone-smoke-test.mjs'],
  },
  { name: 'split-smoke', group: 'smoke', cmd: 'node', args: ['scripts/cogm-split-smoke-test.mjs'] },
  {
    name: 'validate-manifest',
    group: 'smoke',
    cmd: 'node',
    args: ['scripts/validate-manifest.js'],
  },
  {
    // CI runs this in the sharded job dashboard-e2e-shard, after build-test. Needs Chromium for Playwright (`npx playwright install chromium`, once on this PC).
    name: 'e2e',
    group: 'e2e',
    cmd: 'npm',
    args: ['run', 'test:e2e', '-w', '@gnuminator/cogm-dashboard'],
    env: CI,
  },
  {
    // Runs only in the ARM job (`--run arm`): needs the ARM64 runner and its Debian container, so
    // green does not run it (`steps: false`).
    name: 'pi-cutover-guard-container',
    group: 'pi',
    steps: false,
    cmd: 'node',
    args: ['--test', 'scripts/pi/cutover-guard-container.test.mjs'],
    env: { ...CI, PI_CUTOVER_CONTAINER: '1' },
  },
  // The Windows job (`--run windows`). Green does not run these: its own steps already hold them,
  // and they run for real on a Windows PC there.
  {
    name: 'windows-ps1-tests',
    group: 'windows',
    steps: false,
    cmd: 'node',
    args: ['--test', '--test-timeout=180000', ...WINDOWS_PS1_TESTS],
    env: CI,
  },
  {
    name: 'windows-ps1-suites',
    group: 'windows',
    steps: false,
    cmd: 'node',
    args: ['--test', ...suitePatterns(), ...Object.keys(WINDOWS_PS1_SUITES)],
    env: CI,
  },
  {
    name: 'windows-ps1-pytest',
    group: 'windows',
    steps: false,
    cmd: 'python',
    args: [
      '-m',
      'pytest',
      '-p',
      'no:cacheprovider',
      '-vv',
      '-rs',
      'tests/test_auto_ps1.py',
      'tests/test_data_folder.py',
    ],
    cwd: 'tools/session-notes',
    env: CI,
  },
  // Drift guards that are not steps of their own: CI and green run these tests inside the workspace
  // test steps above (so `steps: false`), drift runs them alone on the merged tree.
  {
    name: 'drift-mcp-server-tests',
    group: 'unit',
    steps: false,
    cmd: 'npx',
    args: ['vitest', 'run', '--exclude', 'src/mcp-modern-probe.test.ts'],
    cwd: 'packages/mcp-server',
    // The probe test runs the built dist/index.js, which the merged worktree never builds;
    // CI and `npm run green` run it after a build.
    drift: {
      name: 'mcp-server tests (tool counts, tool reference, tool sets)',
      order: 8,
      heavy: true,
    },
  },
  {
    name: 'drift-write-gate',
    group: 'unit',
    steps: false,
    cmd: 'npx',
    args: ['vitest', 'run', 'src/write-gate.test.ts'],
    cwd: 'packages/foundry-module',
    drift: { name: 'module write gate', order: 9, heavy: true },
  },
  // The dashboard first-load budget is a limit two PRs can overflow together while each fits alone
  // (#642 and #648 turned main red for 11.5 hours on 2026-10-30). The build and the budget run on
  // the merged tree, and only when the branch or main since the merge base touched the dashboard.
  {
    name: 'drift-dashboard-build',
    group: 'build',
    steps: false,
    cmd: 'npm',
    args: ['run', 'build', '-w', '@gnuminator/cogm-dashboard'],
    drift: { name: 'dashboard build', order: 10, heavy: true, when: DASHBOARD_PATH },
  },
];

/** The steps of the CI build-test jobs that `npm run green` runs, in the order of CHECKS. @type {Step[]} */
export const STEPS = CHECKS.filter(c => c.steps !== false).map(({ name, cmd, args, env }) => ({
  name,
  cmd,
  args,
  ...(env ? { env } : {}),
}));

/** The guards `npm run drift:check` runs, in drift order, in the shape drift-check.mjs holds them. */
export function driftChecks() {
  return CHECKS.filter(c => c.drift)
    .sort((a, b) => (a.drift?.order ?? 0) - (b.drift?.order ?? 0))
    .map(c => {
      const d = /** @type {Drift} */ (c.drift);
      /** @type {Record<string, unknown>} */
      const out = { name: d.name, command: [c.cmd, ...c.args].join(' ') };
      if (d.heavy || HEAVY_STEPS.has(c.name)) out.heavy = true;
      if (d.when) out.when = d.when;
      if (d.needs) out.needs = d.needs;
      if (c.cwd) out.cwd = c.cwd;
      return out;
    });
}

/**
 * The groups the CI jobs `static`, `scripts`, `pi` and `build-test-steps` call, each as one step `node scripts/checks.mjs
 * --run <name>`. A CI group is one or more `group` families of CHECKS; its checks run in CHECKS
 * order. The order is the order of dependence: `build` before `kit`, `unit` and `smoke`. The `e2e`
 * family is not here: it runs in the sharded job dashboard-e2e-shard. Adding a test is one line in
 * CHECKS (it joins the group of its family); a new family joins here too, and a test fails if not.
 * @type {Record<string, string[]>}
 */
export const CI_GROUPS = {
  static: ['static', 'docs'],
  scripts: ['hooks', 'gate', 'scripts'],
  pi: ['pi'],
  tools: ['tools'],
  build: ['build'],
  kit: ['kit'],
  unit: ['unit'],
  smoke: ['smoke'],
};

/**
 * Groups that name their checks, in run order: the ARM job (`build-test-arm`) runs a subset of the
 * x64 checks plus one that needs the ARM runner. Called by `--run arm`.
 * @type {Record<string, string[]>}
 */
export const NAMED_GROUPS = {
  arm: [
    'usage-catalog',
    'build',
    'test-shared',
    'test-foundry-module',
    'test-mcp-server',
    'test-cogm-dashboard',
    'test-discord-bot',
    'pi-cutover-guard-container',
    'mcp-schema-smoke',
    'standalone-smoke',
    'split-smoke',
    'validate-manifest',
  ],
  windows: ['windows-ps1-tests', 'windows-ps1-suites', 'windows-ps1-pytest'],
};

/** Every group `--run` knows. */
export const RUN_GROUPS = [...Object.keys(CI_GROUPS), ...Object.keys(NAMED_GROUPS)];

/**
 * Shard counts of the two Playwright jobs. The jobs `dashboard-e2e-changes` and `visual-changes` print
 * the shard list (`node scripts/checks.mjs --matrix e2e|visual`) as the matrix of their shard job; the
 * `/N` in the shard job's name and `--shard=i/N` stays literal there, and a test ties it to these.
 */
export const E2E_SHARDS = 3;
export const VISUAL_SHARDS = 4;

/** @param {number} n [1, 2, ... n] */
export const shardList = n => Array.from({ length: n }, (_, i) => i + 1);

/**
 * Container scenario scripts (`scripts/pi/container-test/*-scenarios.sh`) that run outside the
 * `pi-container` matrix, each with where it runs. A test fails for a scenario script that is in
 * neither the matrix nor this list.
 * @type {Record<string, string>}
 */
export const PI_SCENARIOS_ELSEWHERE = {
  'cutover-guard-scenarios.sh': 'the ARM job, check pi-cutover-guard-container',
  'stage5-compose-scenarios.sh': 'plain bash, no container (stage5-compose.test.mjs)',
  'stack-helpers-scenarios.sh': 'plain bash, no container (stack-helpers.test.mjs)',
  'stage7-stack-scenarios.sh': 'plain bash, no container (stage7-stack.test.mjs)',
  'stage19-stack-scenarios.sh': 'plain bash, no container (join-page-look.test.mjs)',
  'stage3-stack-scenarios.sh': 'plain bash, no container (pi-stage-safety.test.mjs)',
  'stage27-stack-scenarios.sh': 'plain bash, no container (bot-status-stage.test.mjs)',
  'bot-stack-scenarios.sh': 'plain bash, no container (bot-stack-stage.test.mjs)',
  'set-dashboard-access-stack-scenarios.sh':
    'plain bash, no container (set-dashboard-access-stack.test.mjs)',
  'stage12-stack-scenarios.sh': 'plain bash, no container (gm-passwords.test.mjs)',
  'set-tunnel-token-stack-scenarios.sh':
    'plain bash, no container (set-tunnel-token-stack.test.mjs)',
  'stage5-check-world-scenarios.sh': 'plain bash, no container (stage5-check-world.test.mjs)',
  'system-trial-stack-scenarios.sh': 'plain bash, no container (system-trial-guard.test.mjs)',
  'gm-script-stack-scenarios.sh': 'plain bash, no container (assistant-gm.test.mjs)',
};

/**
 * The Pi container tests, one matrix entry each (scripts/pi/<test> with its switch `env` runs
 * scripts/pi/container-test/*-scenarios.sh in Debian 13 ARM64). The job `pi-changes` prints this as
 * the matrix of `pi-container` (`node scripts/checks.mjs --matrix pi`): a new scenario is one line here.
 * @type {Array<{ name: string, env: string, test: string }>}
 */
export const PI_CONTAINER_MATRIX = [
  // Stages 23 and 24 (cutover, rollback): a matrix shard, so ci-all-green waits for them.
  { name: 'stage 23 and 24', env: 'PI_STAGE23_CONTAINER', test: 'docker-compose.test.mjs' },
  { name: 'stage 13', env: 'PI_STAGE13_CONTAINER', test: 'player-creation.test.mjs' },
  { name: 'stage 22', env: 'PI_STAGE22_CONTAINER', test: 'seven-books.test.mjs' },
  { name: 'stage 25 modules', env: 'PI_STAGE25_CONTAINER', test: 'modules-stage.test.mjs' },
  { name: 'kit session', env: 'PI_KIT_SESSION_CONTAINER', test: 'kit-session.test.mjs' },
  { name: 'stage 11', env: 'PI_STAGE11_CONTAINER', test: 'stage11-world.test.mjs' },
  { name: 'stage 15', env: 'PI_SSH_KEYS_ONLY_CONTAINER', test: 'ssh-keys-only.test.mjs' },
  { name: 'stage 6', env: 'PI_STAGE6_CONTAINER', test: 'backup-nightly-container.test.mjs' },
  { name: 'stage 7', env: 'PI_STAGE7_CONTAINER', test: 'stage7-foundry-url.test.mjs' },
  { name: 'stage 20', env: 'PI_STAGE20_CONTAINER', test: 'vault-sync.test.mjs' },
  { name: 'stage 21', env: 'PI_STAGE21_CONTAINER', test: 'player-vault.test.mjs' },
  { name: 'stage 26', env: 'PI_STAGE26_CONTAINER', test: 'discord-game-server.test.mjs' },
  { name: 'stage 29', env: 'PI_STAGE29_CONTAINER', test: 'gamenight-watch-stage.test.mjs' },
  { name: 'stage 35', env: 'PI_STAGE35_CONTAINER', test: 'who-uses-what-stage.test.mjs' },
  { name: 'stage 32', env: 'PI_STAGE32_CONTAINER', test: 'crash-guard-stage.test.mjs' },
  { name: 'stage 30', env: 'PI_STAGE30_CONTAINER', test: 'player-connector-stage.test.mjs' },
  { name: 'stage 31', env: 'PI_STAGE31_CONTAINER', test: 'gm-vault-peers.test.mjs' },
  { name: 'stage 33', env: 'PI_STAGE33_CONTAINER', test: 'obsidian-plugin-stage.test.mjs' },
  { name: 'stage 34', env: 'PI_STAGE34_CONTAINER', test: 'map-upscale-stage.test.mjs' },
  { name: 'stage 39', env: 'PI_STAGE39_CONTAINER', test: 'restore-world-stage.test.mjs' },
  { name: 'set user password', env: 'PI_PASSWORD_CONTAINER', test: 'set-user-password.test.mjs' },
  { name: 'stage 16', env: 'PI_STAGE16_CONTAINER', test: 'board-status.test.mjs' },
  { name: 'stage 17', env: 'PI_STAGE17_CONTAINER', test: 'gh-runner.test.mjs' },
  {
    name: 'stage 14 system trial',
    env: 'PI_SYSTEM_TRIAL_CONTAINER',
    test: 'system-trial.test.mjs',
  },
];

/**
 * The checks CI runs in one group, in run order. A family group runs its checks in CHECKS order
 * (drift-only guards are not steps); a named group runs the checks it names, in its order.
 * @param {string} name
 */
export function groupChecks(name) {
  const named = NAMED_GROUPS[name];
  if (named) {
    return named.map(n => {
      const c = CHECKS.find(x => x.name === n);
      if (!c) throw new Error(`group ${name} names an unknown check ${n}`);
      return c;
    });
  }
  const families = CI_GROUPS[name];
  if (!families) throw new Error(`unknown group ${name}; known: ${RUN_GROUPS.join(', ')}`);
  return CHECKS.filter(c => c.steps !== false && families.includes(c.group));
}

/** A workflow-command value with `%`, CR and LF escaped. @param {string} s */
const escapeCommand = s => s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');

/** @param {number} ms */
const seconds = ms => (ms / 1000).toFixed(1);

/**
 * Runs every check of a group, one after another, and does not stop at the first failure: one run
 * names every red check. Each check is a folded log group; a failure prints `::error title=<check>::`
 * and the table of results (check, result, seconds) goes to the job summary file when there is one.
 * @param {string} name
 * @param {{ exec?: (c: Check) => number, log?: (s: string) => void, summaryFile?: string, now?: () => number }} [io]
 * @returns {number} 0 when every check passed, else 1
 */
export function runGroup(name, io = {}) {
  const log = io.log ?? (s => console.log(s));
  const now = io.now ?? Date.now;
  const exec = io.exec ?? execCheck;
  const rows = [];
  for (const c of groupChecks(name)) {
    log(`::group::${c.name}: ${[c.cmd, ...c.args].join(' ')}`);
    const t0 = now();
    let code;
    try {
      code = exec(c);
    } catch (e) {
      log(String(e));
      code = 1;
    }
    const ms = now() - t0;
    log('::endgroup::');
    if (code !== 0)
      log(
        `::error title=${escapeCommand(c.name).replace(/:/g, '%3A').replace(/,/g, '%2C')}::${escapeCommand(`${c.name} failed (exit ${code}): ${[c.cmd, ...c.args].join(' ')}`)}`
      );
    rows.push({ name: c.name, ok: code === 0, ms });
  }
  const failed = rows.filter(r => !r.ok);
  const total = rows.reduce((n, r) => n + r.ms, 0);
  const table = [
    `### ${name}: ${failed.length ? `${failed.length} of ${rows.length} failed` : `${rows.length} checks passed`} (${seconds(total)} s)`,
    '',
    '| Check | Result | Seconds |',
    '| --- | --- | ---: |',
    ...rows.map(r => `| ${r.name} | ${r.ok ? 'passed' : '**FAILED**'} | ${seconds(r.ms)} |`),
    '',
  ].join('\n');
  if (io.summaryFile) fs.appendFileSync(io.summaryFile, `${table}\n`);
  else log(table);
  return failed.length ? 1 : 0;
}

/**
 * What the `pi` group's tests read: the Pi scripts and container tests, Plan B, the game-night
 * watch, this file (the group list), deploy/, the packages the stage tests import (shared,
 * discord-bot), the Pi setup doc, the manifests and the whole .github/workflows folder. Pinned by scripts/pi/ci-pi-filter.test.mjs.
 */
export const PI_GROUP_PATHS =
  /^(scripts\/pi\/|scripts\/plan-b\/|scripts\/gamenight-watch|scripts\/who-uses-what\.mjs$|scripts\/checks\.mjs$|deploy\/|shared\/|packages\/discord-bot(\/|$)|docs\/dev\/PI-SETUP\.md$|docs\/dev\/pi\/stack-and-ops\.md$|package\.json$|package-lock\.json$|\.github\/workflows\/)/;

/**
 * Whether the `pi` group has to run. Only a pull request that changed no Pi input skips it; every
 * other event (push to main, merge_group, dispatch, a local run) and a diff that cannot be read run it.
 * @param {string} event GITHUB_EVENT_NAME
 * @param {() => string[]} changedFiles the files the pull request changes against its base
 */
export function piGroupApplies(event, changedFiles) {
  if (event !== 'pull_request') return true;
  try {
    return changedFiles().some(f => PI_GROUP_PATHS.test(f));
  } catch {
    return true;
  }
}

/**
 * What the Windows job's tests read: every .ps1, the folders they drive (the Pi scripts too: their
 * bundle builds and push-back skip on Linux), the data folder rule, the Discord announce script that
 * auto.ps1 runs, and the job itself.
 */
export const WINDOWS_PATHS =
  /(\.ps1$|^scripts\/(plan-b|test-env|pi)\/|^tools\/session-notes\/|^packages\/discord-bot\/announce\/|^scripts\/(data-folder\.mjs|machine-paths\.json|checks\.mjs)$|^\.github\/workflows\/ci\.yml$)/;

/**
 * Whether the Windows job has to run. Every event but a pull request runs it; a pull request runs
 * it when it changes a Windows input, or when it is a release (the root version changed): a release
 * has no local full run, so this job is its only Windows check. A diff that cannot be read runs it.
 * @param {string} event GITHUB_EVENT_NAME
 * @param {() => string[]} changedFiles
 * @param {() => boolean} isRelease
 */
export function windowsApplies(event, changedFiles, isRelease) {
  if (event !== 'pull_request') return true;
  try {
    if (isRelease()) return true;
    return changedFiles().some(
      f => WINDOWS_PATHS.test(f) || WINDOWS_PS1_TESTS.includes(f) || f in WINDOWS_PS1_SUITES
    );
  } catch {
    return true;
  }
}

/** True when the merge commit changes the root package.json version against its first parent. */
function versionChangedAgainstBase() {
  const version = (/** @type {string} */ rev) => {
    const r = spawnSync('git', ['show', `${rev}:package.json`], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`git show ${rev}:package.json failed`);
    return JSON.parse(r.stdout).version;
  };
  return version('HEAD^1') !== version('HEAD');
}

/** The files the merge commit changes against its first parent (the PR base in CI). */
function changedAgainstBase() {
  const r = spawnSync(
    'git',
    ['-c', 'core.quotePath=false', 'diff', '--name-only', '--no-renames', 'HEAD^1', 'HEAD'],
    { encoding: 'utf8' }
  );
  if (r.status !== 0) throw new Error('git diff failed');
  return r.stdout.split('\n').filter(Boolean);
}

/**
 * The environment of the Windows group. PSModulePath goes: the runner's step shell is PowerShell 7,
 * and a Windows PowerShell 5.1 child that inherits its module path cannot load `Get-FileHash`.
 * TEMP and TMP become the long path: the runner's is an 8.3 name (`RUNNER~1`), which a script that
 * cuts a file's full path at the length of its root gets wrong.
 * @param {NodeJS.ProcessEnv} env @param {(p: string) => string} [longPath]
 */
export function windowsTestEnv(env, longPath = fs.realpathSync.native) {
  /** @type {NodeJS.ProcessEnv} */
  const out = {};
  for (const [key, value] of Object.entries(env)) {
    const k = key.toLowerCase();
    if (k === 'psmodulepath') continue;
    out[key] = (k === 'temp' || k === 'tmp') && value ? longPath(value) : value;
  }
  return out;
}

/** Runs one check with its output on this process's own stdout. @param {Check} c */
function execCheck(c) {
  const env = { ...process.env, ...(c.env ?? {}) };
  const r = spawnSync(c.cmd, c.args, {
    stdio: 'inherit',
    cwd: c.cwd ? path.resolve(c.cwd) : process.cwd(),
    env: c.group === 'windows' && process.platform === 'win32' ? windowsTestEnv(env) : env,
    // npm and npx are .cmd files on Windows; the others start directly, so an argument with a
    // space or a `^` (a test name pattern) reaches them as written.
    shell: process.platform === 'win32' && /^np[mx]$/.test(c.cmd),
  });
  if (r.error) throw r.error;
  return r.status ?? 1;
}

/**
 * CI commands that green does not run, each with the reason. The key is the command with its
 * whitespace collapsed. The parity test checks that each still stands in the dashboard-e2e-shard job.
 * @type {Record<string, string>}
 */
export const CI_ONLY = {
  'bash scripts/ci-install-chromium.sh':
    'Installs Chromium and its system packages on the CI runner, retrying on a DNS blip; on a PC it is a one-time `npx playwright install chromium`.',
};

/**
 * Is this module the script node was started with? Real paths on both sides (as lane-merge.mjs;
 * copied, not imported: this file imports no other repo file).
 * @param {string | undefined} argv1 @param {string} self
 */
export function isEntryModule(argv1, self) {
  if (!argv1) return false;
  const norm = (/** @type {string} */ p) => {
    let r;
    try {
      r = fs.realpathSync(p);
    } catch {
      r = path.resolve(p);
    }
    return process.platform === 'win32' ? r.toLowerCase() : r;
  };
  return norm(argv1) === norm(self);
}

/**
 * 'run' when started directly, 'import' when another module loaded it, 'mismatch' when the started
 * file has this file's name but is not this file.
 * @param {string | undefined} argv1 @param {string} self
 */
export function entryDecision(argv1, self) {
  if (isEntryModule(argv1, self)) return 'run';
  if (argv1 && /^file:/i.test(argv1)) return 'import'; // a `node -e` import, as drift-check.mjs
  if (argv1 && path.basename(argv1).toLowerCase() === path.basename(self).toLowerCase()) {
    return 'mismatch';
  }
  return 'import';
}

const entry = entryDecision(process.argv[1], fileURLToPath(import.meta.url));
if (entry === 'mismatch') {
  console.error(
    `checks: started as ${process.argv[1]}, which is not ${fileURLToPath(import.meta.url)}.`
  );
  process.exitCode = 1;
} else if (entry === 'run') {
  if (process.argv.includes('--list')) {
    for (const c of CHECKS) {
      const where = [c.steps === false ? '' : 'ci+green', c.drift ? 'drift' : ''].filter(Boolean);
      console.log(`${c.name.padEnd(28)} ${c.group.padEnd(8)} ${where.join(' ')}`);
    }
  } else if (process.argv.includes('--matrix')) {
    const name = process.argv[process.argv.indexOf('--matrix') + 1];
    if (name === 'pi') console.log(JSON.stringify({ include: PI_CONTAINER_MATRIX }));
    else if (name === 'e2e') console.log(JSON.stringify({ shard: shardList(E2E_SHARDS) }));
    else if (name === 'visual') console.log(JSON.stringify({ shard: shardList(VISUAL_SHARDS) }));
    else {
      console.error('checks: --matrix needs a name: pi, e2e or visual');
      process.exitCode = 2;
    }
  } else if (process.argv.includes('--applies')) {
    const name = process.argv[process.argv.indexOf('--applies') + 1];
    if (name !== 'windows') {
      console.error('checks: --applies needs a name: windows');
      process.exitCode = 2;
    } else {
      const event = process.env.GITHUB_EVENT_NAME ?? '';
      console.log(`run=${windowsApplies(event, changedAgainstBase, versionChangedAgainstBase)}`);
    }
  } else if (process.argv.includes('--run')) {
    const name = process.argv[process.argv.indexOf('--run') + 1];
    if (!name || !RUN_GROUPS.includes(name)) {
      console.error(`checks: --run needs a group: ${RUN_GROUPS.join(', ')}`);
      process.exitCode = 2;
    } else if (
      name === 'pi' &&
      !piGroupApplies(process.env.GITHUB_EVENT_NAME ?? '', changedAgainstBase)
    ) {
      const line =
        '### pi: skipped (this pull request changes no Pi input; push to main and merge_group still run it)';
      console.log(line);
      if (process.env.GITHUB_STEP_SUMMARY)
        fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`);
    } else {
      process.exitCode = runGroup(name, { summaryFile: process.env.GITHUB_STEP_SUMMARY });
    }
  } else {
    console.error('usage: node scripts/checks.mjs --list | --run <group> | --matrix pi|e2e|visual');
    process.exitCode = 2;
  }
}
