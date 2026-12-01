// set-dashboard-access.sh on the Docker stack (D-153): it uses use_stack and the svc_* helpers, and its sandbox scenarios
// (the real helper and lib.sh against the one fake docker) pass.
//   node --test scripts/pi/set-dashboard-access-stack.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const hasBash = spawnSync('bash', ['-c', 'true']).status === 0;

describe('set-dashboard-access.sh on the Docker stack (D-153)', () => {
  const helper = readFileSync(
    path.join(repo, 'scripts', 'pi', 'remote', 'set-dashboard-access.sh'),
    'utf8'
  );
  const code = helper.replace(/^\s*#.*$/gm, '');

  test('it uses use_stack and recreates the dashboard through svc_recreate, never a systemctl or docker of its own', () => {
    assert.match(helper, /^use_stack "set-dashboard-access/m);
    assert.doesNotMatch(helper, /refuse_when_cut_over/);
    assert.match(code, /svc_recreate dashboard/);
    assert.match(code, /svc_wait_healthy dashboard/);
    assert.match(code, /api\/health/);
    assert.doesNotMatch(
      code,
      /\bsystemctl\s+(start|stop|restart|try-restart|daemon-reload|enable|is-active)\b|\bjournalctl\s+-u\b|stack_docker|stack_compose|docker (stop|restart|rm|compose)/
    );
  });

  test('the token is never echoed to the output', () => {
    // The only place the token leaves the file is the line written to /dev/tty.
    const lines = code.split('\n').filter(l => /\$token/.test(l));
    for (const l of lines) {
      assert.doesNotMatch(l, /\bwarn\b|\bok\b|\bsay\b|\bdie\b/, l);
    }
  });

  test('set-dashboard-access-stack-scenarios.sh', { skip: !hasBash && 'no bash here' }, () => {
    const r = spawnSync(
      'bash',
      [path.join(repo, 'scripts/pi/container-test/set-dashboard-access-stack-scenarios.sh')],
      { encoding: 'utf8', env: { ...process.env, REPO: repo }, timeout: 600000 }
    );
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.ok(r.stdout.includes('ALL SCENARIOS OK'), r.stdout);
  });
});
