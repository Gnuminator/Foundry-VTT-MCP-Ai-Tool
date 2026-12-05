// The shared Compose helpers every port lane uses (scripts/pi/remote/lib.sh, D-153, backlog pi-compose-foundation):
//   node --test scripts/pi/stack-helpers.test.mjs
// The scenarios (container-test/stack-helpers-scenarios.sh) run the real lib.sh against the one fake docker in bash, in a sandbox
// folder; no Docker or systemd is needed. The text checks pin that the helpers stay documented, that the units path of each is
// the old systemctl command, and that the pinned lists live in one data file.
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const lib =
  readFileSync(join(repo, 'scripts', 'pi', 'remote', 'lib.sh'), 'utf8') +
  '\n' +
  readFileSync(join(repo, 'scripts', 'pi', 'remote', 'lib-stack.sh'), 'utf8');
const hasBash = spawnSync('bash', ['-c', 'true']).status === 0;
const posix = p => p.replace(/\\/g, '/');

const HELPERS = [
  'svc_recreate',
  'svc_wait_healthy',
  'svc_logs',
  'svc_exec',
  'svc_exec_stdin',
  'svc_up_or_enable',
  'svc_env_value',
  'stack_env_apply',
];

describe('the stack helpers in bash', { skip: !hasBash && 'no bash here' }, () => {
  test('the scenarios pass', { timeout: 600000 }, () => {
    const r = spawnSync(
      'bash',
      [posix(join(repo, 'scripts', 'pi', 'container-test', 'stack-helpers-scenarios.sh'))],
      { encoding: 'utf8', env: { ...process.env, REPO: posix(repo) }, timeout: 590000 }
    );
    const out = `${r.stdout}${r.stderr}`;
    assert.equal(r.status, 0, out);
    assert.ok(out.includes('ALL SCENARIOS OK'), out);
    assert.doesNotMatch(out, /^FAIL:/m);
  });
});

describe('the helpers as text', () => {
  for (const name of HELPERS) {
    test(`${name} is defined and has its line in the lib.sh table or header`, () => {
      assert.match(lib, new RegExp(`^${name}\\(\\) \\{`, 'm'), `${name}() is missing`);
      assert.ok(
        lib.split('\n').some(l => l.startsWith('#') && l.includes(name)),
        `${name} is not documented in lib.sh`
      );
    });
  }

  test('the units path of svc_up_or_enable is enable_unit of the service unit, and svc_logs is journalctl -u', () => {
    assert.match(lib, /enable_unit "\$\(svc_unit "\$svc"\)" "\$@"/);
    assert.match(lib, /journalctl -u "\$\(svc_unit "\$1"\)" --since "\$2" --no-pager -o cat/);
  });

  test('a changed env file is recreated, never restarted (docker restart does not read it again)', () => {
    const body = lib.slice(lib.indexOf('stack_env_apply() {'));
    assert.doesNotMatch(body.slice(0, body.indexOf('\n}\n')), /svc_restart|docker restart/);
    assert.match(body, /svc_recreate "\$svc"/);
    // the quiet check comes before the file is written, so a refusal leaves .env as it was
    assert.ok(body.indexOf('require_quiet') < body.indexOf('stack_env_set "$name"'));
  });

  test('only compose up --no-deps is used to recreate: no --force-recreate, no config, no down', () => {
    const code = lib
      .split('\n')
      .filter(l => !/^\s*#/.test(l))
      .join('\n');
    // The one exception: bot_recreate forces a recreate once when compose saw no change and the bot container is still older
    // than discord-bot.env (the same values written again); bot-stack-stage.test.mjs pins it there.
    const forced = code.match(/--force-recreate/g) ?? [];
    // The other: cftunnel_recreate (the tunnel container reads its token file only when it starts); set-tunnel-token-stack.test.mjs pins it.
    assert.equal(forced.length, 2);
    assert.match(
      code.slice(code.indexOf('bot_recreate() {')),
      /stack_compose up -d --no-deps --force-recreate discord-bot/
    );
    assert.match(
      code.slice(code.indexOf('cftunnel_recreate() {')),
      /stack_compose up -d --no-build --no-deps --force-recreate tunnel/
    );
    assert.doesNotMatch(code, /stack_compose\s+(config|down|kill)/);
  });

  test('the pinned stage lists are one file per stage, and the doc names the folder', () => {
    const doc = readFileSync(join(repo, 'docs', 'dev', 'pi', 'stack-and-ops.md'), 'utf8');
    assert.match(doc, /stack-stages\.d/);
    assert.match(doc, /svc_recreate/);
    assert.match(doc, /per-stage checklist/i);
  });

  test('the fake docker stays the one stand-in: its header documents the switches the scenarios use', () => {
    const fake = readFileSync(
      join(repo, 'scripts', 'pi', 'container-test', 'bin', 'fake-docker'),
      'utf8'
    );
    for (const word of ['compose', 'health-', 'startfail-', 'upfail', 'exec', 'passes-', 'events'])
      assert.ok(fake.split('\n').slice(0, 40).join('\n').includes(word), word);
  });
});
