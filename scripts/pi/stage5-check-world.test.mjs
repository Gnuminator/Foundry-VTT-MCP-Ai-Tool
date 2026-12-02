// Stage 5's check world (5-check-world.sh) on the Docker stack and on units (D-153): the sandbox scenarios (the real helpers and
// lib.sh against the one fake docker) pass.
//   node --test scripts/pi/stage5-check-world.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const hasBash = spawnSync('bash', ['-c', 'true']).status === 0;

describe('5-check-world.sh on the Docker stack (D-153)', () => {
  const stage = readFileSync(
    path.join(repo, 'scripts', 'pi', 'remote', '5-check-world.sh'),
    'utf8'
  );
  const code = stage.replace(/^\s*#.*$/gm, '');

  test('it uses use_stack and drives the services through svc_*, never a systemctl or docker of its own', () => {
    assert.match(stage, /^use_stack "stage 5's check world"$/m);
    assert.doesNotMatch(code, /refuse_when_cut_over/);
    assert.doesNotMatch(
      code,
      /\bsystemctl\s+(start|stop|restart|try-restart|daemon-reload|enable|is-active)\b|\bjournalctl\s+-u\b|stack_docker|stack_compose|enable_unit|docker (stop|restart|rm|compose)/
    );
  });

  test('stage5-check-world-scenarios.sh', { skip: !hasBash && 'no bash here' }, () => {
    const r = spawnSync(
      'bash',
      [path.join(repo, 'scripts/pi/container-test/stage5-check-world-scenarios.sh')],
      { encoding: 'utf8', env: { ...process.env, REPO: repo }, timeout: 600000 }
    );
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.ok(r.stdout.includes('ALL SCENARIOS OK'), r.stdout);
  });
});
