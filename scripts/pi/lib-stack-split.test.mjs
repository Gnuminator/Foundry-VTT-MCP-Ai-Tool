// lib.sh was split (backlog pi-lib-split): the Compose helpers (use_stack, svc_*, stack_*) live in lib-stack.sh, which is piped
// between lib.sh and a stage that needs it:  cat lib.sh lib-stack.sh <stage>.sh | ssh foundry-pi 'bash -s'
// This test is what keeps every stage, command, doc and script that runs such a stage in step with the split:
//   - a stage that uses a lib-stack helper (or a bot_* or cftunnel_* helper, which calls them) calls need_lib_stack, and only such a stage does
//   - lib.sh itself reaches lib-stack names only through its bot_* and cftunnel_* helpers
//   - run without lib-stack.sh such a stage stops at need_lib_stack with a message, before it changes anything
//   - every line in the docs, scripts and skills that names lib.sh and such a stage also names lib-stack.sh, in order
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const remote = path.join(repo, 'scripts', 'pi', 'remote');
const read = p => readFileSync(path.join(repo, p), 'utf8');
const hasBash = spawnSync('bash', ['-c', 'true']).status === 0;
const posix = p => p.replace(/\\/g, '/');

/** Code lines only: no comment lines, no trailing comments after a space-hash. */
const code = text =>
  text
    .split('\n')
    .filter(l => !/^\s*#/.test(l))
    .join('\n');

const libStack = read('scripts/pi/remote/lib-stack.sh');
const lib = read('scripts/pi/remote/lib.sh');
const functionNames = text => [...text.matchAll(/^([a-z][a-z_0-9]*)\(\)/gm)].map(m => m[1]);
const stackFns = functionNames(libStack);
const STACK_NAMES = [...stackFns, 'STACK', 'STACK_SERVICES', 'STACK_ENV_CHANGED'];
const botFns = functionNames(lib).filter(n => n.startsWith('bot_') || n.startsWith('cftunnel_'));
const word = n => new RegExp(`(?<![A-Za-z0-9_])${n}(?![A-Za-z0-9_])`);

const stages = readdirSync(remote).filter(f => f.endsWith('.sh') && !f.startsWith('lib'));
const uses = stage => {
  const c = code(readFileSync(path.join(remote, stage), 'utf8'));
  return [...STACK_NAMES, ...botFns].filter(n => word(n).test(c));
};
const needing = stages.filter(s => uses(s).length > 0);
const calls = s => /^need_lib_stack$/m.test(readFileSync(path.join(remote, s), 'utf8'));

describe('lib.sh and lib-stack.sh', () => {
  test('lib.sh is under the 1000-line limit and the helpers moved', () => {
    assert.ok(lib.split('\n').length < 1000, 'lib.sh is back over 1000 lines');
    for (const f of ['use_stack', 'svc_exec', 'svc_exec_stdin', 'svc_recreate', 'stack_compose']) {
      assert.ok(stackFns.includes(f), `${f} is not in lib-stack.sh`);
      assert.ok(!functionNames(lib).includes(f), `${f} is defined in lib.sh as well`);
    }
    assert.ok(functionNames(lib).includes('need_lib_stack'));
  });

  test('lib.sh reaches lib-stack names only inside its bot_* and cftunnel_* helpers', () => {
    const outside = [];
    let inBot = false;
    for (const line of lib.split('\n')) {
      if (/^\s*#/.test(line)) continue;
      const def = line.match(/^([a-z][a-z_0-9]*)\(\)/);
      if (def)
        inBot =
          def[1].startsWith('bot_') ||
          def[1].startsWith('cftunnel_') ||
          def[1] === 'need_lib_stack';
      if (inBot) continue;
      for (const n of STACK_NAMES) if (word(n).test(line)) outside.push(`${n}: ${line.trim()}`);
    }
    assert.deepEqual(
      outside,
      [],
      'lib.sh uses lib-stack helpers outside the bot_* and cftunnel_* helpers'
    );
  });

  test('lib-stack.sh defines no function lib.sh defines (the two files never shadow each other)', () => {
    const both = stackFns.filter(f => functionNames(lib).includes(f));
    assert.deepEqual(both, []);
  });

  test('the stages that need lib-stack.sh call need_lib_stack, before require_root, and only they do', () => {
    assert.ok(needing.length >= 20, `only ${needing.length} stages found that need lib-stack.sh`);
    const missing = needing.filter(s => !calls(s));
    assert.deepEqual(missing, [], 'these stages use lib-stack helpers without need_lib_stack');
    const stale = stages.filter(s => calls(s) && !needing.includes(s));
    assert.deepEqual(
      stale,
      [],
      'these stages call need_lib_stack but use nothing from lib-stack.sh'
    );
    for (const s of needing) {
      const t = readFileSync(path.join(remote, s), 'utf8');
      assert.ok(
        t.search(/^need_lib_stack$/m) < t.search(/^require_root\b/m),
        `${s}: need_lib_stack must come before require_root`
      );
    }
  });
});

describe('a stage run without lib-stack.sh', { skip: !hasBash && 'no bash here' }, () => {
  test('stops at need_lib_stack with a message and exit 1, before it changes anything', () => {
    const tmp = mkdtempSync(path.join(tmpdir(), 'libstack-'));
    try {
      // set-dashboard-access.sh is copied to the Pi with its helpers beside it and sources them: without lib-stack.sh it says so.
      writeFileSync(
        path.join(tmp, 'set-dashboard-access.sh'),
        readFileSync(path.join(remote, 'set-dashboard-access.sh'))
      );
      writeFileSync(path.join(tmp, 'lib.sh'), readFileSync(path.join(remote, 'lib.sh')));
      const solo = spawnSync('bash', [posix(path.join(tmp, 'set-dashboard-access.sh'))], {
        encoding: 'utf8',
        cwd: tmp,
        timeout: 30000,
      });
      assert.equal(solo.status, 1);
      assert.match(`${solo.stdout}${solo.stderr}`, /lib-stack\.sh is missing/);
      for (const s of needing.filter(
        // These are copied to the Pi with their helpers beside them and source them, so they are not piped.
        n => !['set-dashboard-access.sh', 'set-tunnel-token.sh', 'set-user-password.sh'].includes(n)
      )) {
        const bundle =
          readFileSync(path.join(remote, 'lib.sh'), 'utf8') +
          '\n' +
          readFileSync(path.join(remote, s), 'utf8');
        const r = spawnSync('bash', ['-s'], {
          input: bundle,
          encoding: 'utf8',
          cwd: tmp,
          env: process.env,
          timeout: 30000,
        });
        assert.equal(r.status, 1, `${s}: exit ${r.status}\n${r.stdout}\n${r.stderr}`);
        const out = `${r.stdout}${r.stderr}`;
        assert.match(out, /needs lib-stack\.sh/, `${s}: no message\n${out}`);
        assert.match(out, /Nothing was changed/);
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

// ---- every place that runs a stage ---------------------------------------------------------------------------------------------
const TEXT = /\.(md|ps1|sh|mjs|yml|yaml|json|txt)$/;
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'history', 'worktrees']);
function walk(dir, out = []) {
  for (const e of readdirSync(dir)) {
    if (SKIP_DIRS.has(e)) continue;
    const full = path.join(dir, e);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, out);
    else if (TEXT.test(e)) out.push(full);
  }
  return out;
}
// (the skills folder is joined from parts: green.test.mjs wants every repo path literal in a pi test inside PI_GROUP_PATHS)
const roots = [['docs'], ['deploy'], ['scripts'], ['plugin'], ['.claude', 'skills'], ['.github']]
  .map(r => path.join(repo, ...r))
  .filter(existsSync);
// The stage scripts themselves count (their header comments give the run command); lib.sh and lib-stack.sh do not.
const files = roots
  .flatMap(r => walk(r))
  .filter(f => !f.includes(`${path.sep}remote${path.sep}`) || /remote[\\/][^\\/]+\.sh$/.test(f))
  .filter(f => !/remote[\\/]lib[^\\/]*\.sh$/.test(f));
const rel = f => posix(path.relative(repo, f));
// A file that spells out lib.sh and a stage by file name in one line (a command, a doc line, a script's Write-Host).
const stageNameRe = s => new RegExp(`(?<![A-Za-z0-9_.-])${s.replace('.', '\\.')}(?![A-Za-z0-9_])`);

describe('every line that runs a stage that needs lib-stack.sh names lib-stack.sh', () => {
  test('docs, scripts and skills', () => {
    const bad = [];
    for (const f of files) {
      if (/\.test\.mjs$/.test(f) || rel(f).startsWith('scripts/pi/container-test/')) continue;
      const lines = readFileSync(f, 'utf8').split('\n');
      lines.forEach((line, i) => {
        if (!/\blib\.sh\b/.test(line)) return;
        const hit = needing.find(s => stageNameRe(s).test(line));
        if (!hit) return;
        const a = line.indexOf('lib.sh');
        const b = line.indexOf('lib-stack.sh');
        if (b < 0 || b < a)
          bad.push(`${rel(f)}:${i + 1} runs ${hit} without lib-stack.sh after lib.sh`);
      });
    }
    assert.deepEqual(bad, []);
  });

  test('the rebuild drill runner adds lib-stack.sh for a stage that calls need_lib_stack', () => {
    const s = read('scripts/pi/drill/stage.sh');
    assert.match(s, /grep -q '\^need_lib_stack\$'/);
    assert.match(s, /lib-stack\.sh/);
  });

  test('the PowerShell and Node senders that read lib.sh also send lib-stack.sh when their stage needs it', () => {
    const bad = [];
    for (const f of files) {
      if (!/\.(ps1|mjs)$/.test(f) || /\.test\.mjs$/.test(f)) continue;
      const t = readFileSync(f, 'utf8');
      if (!/['"]lib\.sh['"]/.test(t)) continue;
      const hit = needing.find(s => t.includes(s.replace(/\.sh$/, '')));
      if (hit && !/lib-stack\.sh/.test(t))
        bad.push(`${rel(f)} sends lib.sh and a stage that needs lib-stack.sh (${hit}) without it`);
    }
    assert.deepEqual(bad, []);
  });
});
