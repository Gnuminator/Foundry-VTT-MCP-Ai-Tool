// set-tunnel-token.sh and stage 12 once the Cloudflare tunnel is a container (stage 24 MODE=tunnel, D-142): they find out with
// cftunnel_mode, write or leave the unit alone, and recreate the container instead of restarting the unit. Static reads plus the
// sandbox scenarios (the real helper and lib.sh against the one fake docker).
//   node --test scripts/pi/set-tunnel-token-stack.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const hasBash = spawnSync('bash', ['-c', 'true']).status === 0;
const read = p => readFileSync(path.join(repo, p), 'utf8');
const code = t => t.replace(/^\s*#.*$/gm, '');

describe('set-tunnel-token.sh with the tunnel container', () => {
  const helper = read('scripts/pi/remote/set-tunnel-token.sh');
  const c = code(helper);

  test('it sources lib-stack.sh, calls need_lib_stack and cftunnel_mode before it asks for anything', () => {
    assert.match(helper, /is missing: copy lib-stack\.sh next to this script/);
    assert.match(c, /^need_lib_stack$/m);
    assert.ok(c.search(/^cftunnel_mode /m) > c.search(/^need_lib_stack$/m));
    assert.ok(c.search(/^cftunnel_mode /m) < c.search(/Paste the token/));
  });

  test('the container path recreates the container (cftunnel_recreate) and leaves before any unit command', () => {
    const containerBranch = c.slice(c.indexOf('say "the tunnel"'));
    const firstUnitCall = containerBranch.search(/systemctl (daemon-reload|enable|restart)/);
    const recreate = containerBranch.search(/cftunnel_recreate/);
    const exit0 = containerBranch.search(/exit 0/);
    assert.ok(recreate > 0 && exit0 > recreate && exit0 < firstUnitCall);
  });

  test('a dropped ssh link cannot cut the recreate: HUP and PIPE are ignored after the token file is written, before the recreate', () => {
    const trap = c.search(/^trap '' HUP PIPE$/m);
    assert.ok(trap > c.indexOf('mv "$tmp" "$token_file"'));
    assert.ok(trap < c.indexOf('cftunnel_recreate'));
  });

  test('the scp line in the header sends lib-stack.sh too', () => {
    assert.match(helper, /scp .*lib\.sh .*lib-stack\.sh .*set-tunnel-token\.sh foundry-pi:\/tmp\//);
  });

  test('set-tunnel-token-stack-scenarios.sh', { skip: !hasBash && 'no bash here' }, () => {
    const r = spawnSync(
      'bash',
      [path.join(repo, 'scripts/pi/container-test/set-tunnel-token-stack-scenarios.sh')],
      { encoding: 'utf8', env: { ...process.env, REPO: repo }, timeout: 600000 }
    );
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.ok(r.stdout.includes('ALL SCENARIOS OK'), r.stdout);
  });
});

describe('stage 12 with the tunnel container', () => {
  const stage = read('scripts/pi/remote/12-tunnel.sh');
  const c = code(stage);

  test('it asks cftunnel_mode right after use_stack and never writes the unit in container mode', () => {
    assert.ok(c.indexOf('cftunnel_mode "stage 12') > c.indexOf('use_stack "stage 12'));
    assert.match(
      c,
      /if \[ "\$CFTUNNEL_MODE" != container \]; then\s+if write_file "\/etc\/systemd\/system\/\$unit"/
    );
  });

  test('the unit branches (enable_unit, disable --now) sit behind the container branch', () => {
    const svc = c.slice(
      c.indexOf('say "the service"'),
      c.indexOf('# ---- Foundry behind the proxy')
    );
    assert.ok(svc.indexOf('CFTUNNEL_MODE" = container') < svc.indexOf('enable_unit'));
    assert.ok(svc.indexOf('CFTUNNEL_MODE" = container') < svc.indexOf('systemctl disable --now'));
  });

  test('its check reads the container health (cftunnel_wait_ready), not systemctl is-active, in container mode', () => {
    const check = c.slice(c.indexOf('say "the check"'));
    const from = check.indexOf('elif [ "$CFTUNNEL_MODE" = container ]');
    const containerPart = check.slice(from, check.indexOf('elif ! have_systemd', from));
    assert.match(containerPart, /cftunnel_wait_ready/);
    assert.doesNotMatch(containerPart, /systemctl/);
  });
});
