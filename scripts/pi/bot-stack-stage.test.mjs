// The Discord bot stages (8, 26, set-discord-token) once the bot runs as a Compose container (backlog pi-compose-bot-stages):
//   node --test scripts/pi/bot-stack-stage.test.mjs
// The stage text and the lib.sh helpers they share, and the sandbox scenarios (the real stages and lib.sh against the shared fake
// docker, container-test/bot-stack-scenarios.sh), which also run in Git Bash.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = f => readFileSync(path.join(repo, 'scripts/pi/remote', f), 'utf8');
const code = f =>
  read(f)
    .split('\n')
    .filter(l => !/^\s*#/.test(l))
    .join('\n');
const hasBash = spawnSync('bash', ['-c', 'true']).status === 0;

describe('the bot stages ask bot_mode, not a refusal', () => {
  for (const f of ['8-recorder.sh', '26-discord-game-server.sh', 'set-discord-token.sh']) {
    test(f, () => {
      const text = code(f);
      assert.match(text, /^bot_mode "/m);
      assert.doesNotMatch(text, /refuse_when_bot_container/);
    });
  }

  test('lib.sh has no refusal left for the bot stages', () => {
    assert.doesNotMatch(code('lib.sh'), /refuse_when_bot_container/);
  });
});

describe('the unit is never started next to the container', () => {
  test('stage 8 enables the unit only in the unit branch', () => {
    const text = code('8-recorder.sh');
    const container = text.indexOf('elif [ "$BOT_MODE" = container ]; then');
    const enable = text.indexOf('enable_unit "$unit" "$env_file"');
    assert.ok(container > 0 && enable > container, 'the container branch comes before enable_unit');
    assert.ok(
      text.slice(container, enable).includes('left off'),
      'the container branch leaves the unit off'
    );
  });

  test('stage 26 and set-discord-token recreate the container in container mode', () => {
    assert.match(
      code('26-discord-game-server.sh'),
      /bot_recreate "recreating the Discord bot container"/
    );
    assert.match(code('set-discord-token.sh'), /bot_recreate "the new token" "\$env_file"/);
  });

  test('bot_recreate refuses during a recording and waits for the bot’s own login line', () => {
    const lib = code('lib.sh');
    const fn = lib.slice(lib.indexOf('bot_recreate() {'));
    assert.ok(fn.indexOf('require_no_recording') < fn.indexOf('svc_recreate discord-bot'));
    assert.match(fn, /grep -m 1 -o 'Logged in as \.\*'/);
    assert.match(fn, /--force-recreate discord-bot/);
  });
});

describe('the token is never printed', () => {
  test('bot_env_stale compares without printing and the stages never echo the token', () => {
    const lib = code('lib.sh');
    const fn = lib.slice(lib.indexOf('bot_env_stale() {'), lib.indexOf('bot_recreate() {'));
    assert.match(
      fn,
      /containers_of "\$COMPOSE_LIVE_PROJECT" discord-bot -a 2>\/dev\/null\)" \|\| return 0/
    );
    assert.doesNotMatch(fn, /\becho\b|\bout\b|\bprintf '%s\\n' "\$line"/);
    for (const f of ['8-recorder.sh', '26-discord-game-server.sh', 'set-discord-token.sh'])
      assert.doesNotMatch(code(f), /echo[^\n]*(DISCORD_TOKEN|TOKEN_IN)="?\$/);
  });
});

describe(
  'the sandbox scenarios on the shared fake docker',
  { skip: !hasBash && 'no bash here' },
  () => {
    test('bot-stack-scenarios.sh', () => {
      const r = spawnSync(
        'bash',
        [path.join(repo, 'scripts/pi/container-test/bot-stack-scenarios.sh')],
        { encoding: 'utf8', env: { ...process.env, REPO: repo }, timeout: 600000 }
      );
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.ok(r.stdout.includes('ALL SCENARIOS OK'), r.stdout);
    });
  }
);
