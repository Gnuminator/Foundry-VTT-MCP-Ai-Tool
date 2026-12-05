// The rebuild drill starts Syncthing the way the Pi runs it (scripts/pi/drill/start-syncthing.sh, scripts/pi/rebuild-drill.ps1):
//   node --test scripts/pi/drill-start-syncthing.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (/** @type {string} */ f) => readFileSync(path.join(repo, f), 'utf8');
const helper = 'scripts/pi/drill/start-syncthing.sh';
const hasBash = spawnSync('bash', ['-c', 'true']).status === 0;

/** The flags of the compose service's command, in order, with the home path made literal. */
function composeFlags() {
  const block = /\n {2}syncthing:\n([\s\S]*?)\n {2}[a-z][\w-]*:\n/.exec(
    read('deploy/pi/compose.yml') + '\n  end:\n'
  );
  assert.ok(block, 'no syncthing service in compose.yml');
  const cmd = /command:\s*\[([\s\S]*?)\]/.exec(block[1]);
  assert.ok(cmd, 'no command in the syncthing service');
  return [...cmd[1].matchAll(/"([^"]+)"/g)].map(m =>
    m[1].replace('${TOOL_DATA_DIR:-/var/lib/foundry-ai-tool}', '/var/lib/foundry-ai-tool')
  );
}

describe('drill start-syncthing.sh', { skip: !hasBash }, () => {
  const dry = (/** @type {string} */ side) =>
    spawnSync('bash', [path.join(repo, helper), side], {
      encoding: 'utf8',
      env: { ...process.env, DRY_RUN: '1' },
    });

  test('compose: the same flags as compose.yml, as the foundry user, nothing started', () => {
    const r = dry('compose');
    assert.equal(r.status, 0, r.stderr);
    assert.ok(
      r.stdout.trim().endsWith(`syncthing ${composeFlags().join(' ')}`),
      `${r.stdout} does not end with the compose command ${composeFlags().join(' ')}`
    );
    assert.match(r.stdout, /^runuser -u foundry -- env HOME=\/var\/lib\/foundry-ai-tool /);
    assert.match(r.stdout, /STNOUPGRADE=1 STGUIADDRESS=127\.0\.0\.1:8384/);
  });

  test('unit: the unit file the stage wrote, through run-unit.sh', () => {
    const r = dry('unit');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /run-unit\.sh foundry-ai-tool-syncthing/);
  });

  test('anything else is refused', () => {
    assert.equal(dry('bogus').status, 2);
  });
});

describe('rebuild-drill.ps1 starts Syncthing by side', () => {
  const drill = read('scripts/pi/rebuild-drill.ps1');
  test('a Unit or Compose switch, default Unit, and the helper instead of run-unit.sh directly', () => {
    assert.match(drill, /\[ValidateSet\('Unit', 'Compose'\)\]\[string\]\$SyncthingSide = 'Unit'/);
    assert.match(drill, /start-syncthing\.sh \$\(\$SyncthingSide\.ToLowerInvariant\(\)\)/);
    assert.doesNotMatch(drill, /run-unit\.sh foundry-ai-tool-syncthing/);
  });
});
