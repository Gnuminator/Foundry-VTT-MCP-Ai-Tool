// The Syncthing helpers of lib-stack.sh (st_use, st_cli, st_exec, st_active; backlog pi-compose-syncthing-stages), with
// stand-ins for docker, systemctl and runuser, in bash (Git Bash on Windows). The real Syncthing behind them is exercised by the
// ARM64 container scenarios (stage 20, 21 and 31).
//   node --test scripts/pi/syncthing-helpers.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const remote = path.join(repo, 'scripts', 'pi', 'remote');
const lib = readFileSync(path.join(remote, 'lib.sh'), 'utf8');
const libStack = readFileSync(path.join(remote, 'lib-stack.sh'), 'utf8');
const hasBash = spawnSync('bash', ['-c', 'true']).status === 0;

// `setup` redefines the outside world after lib.sh and lib-stack.sh are loaded; `body` is the check.
function run(setup, body) {
  const script = [
    lib,
    libStack,
    'set +e',
    'TOOL_DATA=/tmp/td FOUNDRY_USER=foundry',
    setup,
    body,
  ].join('\n');
  const r = spawnSync('bash', ['-s'], { input: script, encoding: 'utf8', timeout: 30000 });
  return { status: r.status, text: `${r.stdout}${r.stderr}` };
}

const dockerFns = ids => `
command() { if [ "$1" = -v ] && [ "$2" = docker ]; then return 0; fi; builtin command "$@"; }
containers_of() { printf '%s' "${ids}"; }
docker_cannot_return() { return 1; }
`;

describe('st_use', { skip: !hasBash && 'no bash here' }, () => {
  test('no docker: the unit', () => {
    const r = run(
      'command() { if [ "$1" = -v ] && [ "$2" = docker ]; then return 1; fi; builtin command "$@"; }',
      'st_use; echo "mode=$ST_MODE"'
    );
    assert.match(r.text, /mode=unit/, r.text);
  });

  test('docker, no syncthing container: the unit', () => {
    const r = run(dockerFns(''), 'st_use; echo "mode=$ST_MODE"');
    assert.match(r.text, /mode=unit/, r.text);
  });

  test('a syncthing container and no running unit: the container', () => {
    const r = run(
      `${dockerFns('abc123')}\nhave_systemd() { return 0; }\nsystemctl() { return 3; }`,
      'st_use; echo "mode=$ST_MODE"'
    );
    assert.match(r.text, /mode=container/, r.text);
  });

  test('a syncthing container next to a running unit is refused', () => {
    const r = run(
      `${dockerFns('abc123')}\nhave_systemd() { return 0; }\nsystemctl() { return 0; }`,
      'st_use; echo "mode=$ST_MODE"'
    );
    assert.notEqual(r.status, 0, r.text);
    assert.match(r.text, /two copies of one device ID/);
    assert.match(r.text, /Nothing was changed/);
  });

  test('a Docker daemon that does not answer (and may hold the container) is refused', () => {
    const r = run(
      `
command() { if [ "$1" = -v ] && [ "$2" = docker ]; then return 0; fi; builtin command "$@"; }
containers_of() { return 1; }
docker_cannot_return() { return 1; }`,
      'st_use; echo "mode=$ST_MODE"'
    );
    assert.notEqual(r.status, 0, r.text);
    assert.match(r.text, /unknown/);
  });
});

describe('Syncthing and the rest of the stack', { skip: !hasBash && 'no bash here' }, () => {
  test('a silent Docker daemon with the unit running reads as the unit, with a warning', () => {
    const r = run(
      `
command() { if [ "$1" = -v ] && [ "$2" = docker ]; then return 0; fi; builtin command "$@"; }
containers_of() { return 1; }
docker_cannot_return() { return 1; }
have_systemd() { return 0; }
systemctl() { return 0; }`,
      'st_use; echo "mode=$ST_MODE"'
    );
    assert.match(r.text, /mode=unit/, r.text);
    assert.match(r.text, /Docker daemon does not answer/);
  });

  test('a Syncthing container alone does not make use_stack read the stack as cut over', () => {
    const r = run(
      `
command() { if [ "$1" = -v ] && [ "$2" = docker ]; then return 0; fi; builtin command "$@"; }
containers_of() { case "$2" in syncthing | "") printf 'abc123\\n' ;; esac; }
have_systemd() { return 1; }`,
      'use_stack "test"; echo "STACK=$STACK"'
    );
    assert.match(r.text, /STACK=units/, r.text);
  });

  test('a stack container next to the Syncthing container still reads as cut over', () => {
    const r = run(
      `
command() { if [ "$1" = -v ] && [ "$2" = docker ]; then return 0; fi; builtin command "$@"; }
containers_of() { case "$2" in syncthing) printf 'abc123\\n' ;; "") printf 'abc123\\nfff999\\n' ;; esac; }
have_systemd() { return 1; }`,
      'use_stack "test"; echo "STACK=$STACK"'
    );
    assert.match(r.text, /STACK=containers/, r.text);
  });
});

describe('st_cli, st_exec and st_active', { skip: !hasBash && 'no bash here' }, () => {
  test('the unit way runs the host binary as the foundry user, stdin closed', () => {
    const r = run(
      `
runuser() { echo "runuser $*"; cat; }
have_systemd() { return 0; }
systemctl() { return 0; }`,
      'ST_MODE=unit; echo "piped" | st_cli show system; st_active; echo "active=$?"'
    );
    assert.match(
      r.text,
      /runuser -u foundry -- env HOME=\/tmp\/td syncthing cli --home=\/tmp\/td\/syncthing show system/
    );
    assert.doesNotMatch(r.text, /piped/, "st_cli read its caller's stdin");
    assert.match(r.text, /active=0/);
  });

  test('the container way goes through docker exec in the syncthing container and keeps STACK', () => {
    const r = run(
      `
STACK=units
svc_cid() { echo cid-syncthing; }
stack_docker() { echo "docker $*"; }`,
      'ST_MODE=container; st_cli config folders list; echo "STACK=$STACK"; st_active; echo "active=$?"'
    );
    assert.match(
      r.text,
      /docker exec -i cid-syncthing env HOME=\/tmp\/td syncthing cli --home=\/tmp\/td\/syncthing config folders list/
    );
    assert.match(r.text, /STACK=units/, 'st_exec changed STACK');
    assert.match(r.text, /active=0/);
  });

  test('st_exec puts STACK back after a failing command and returns its status', () => {
    const r = run(
      `
STACK=units
svc_cid() { echo cid-syncthing; }
stack_docker() { return 7; }`,
      'ST_MODE=container; st_cli show system; echo "rc=$? STACK=$STACK"'
    );
    assert.match(r.text, /rc=7 STACK=units/, r.text);
  });

  test('st_active: container stopped is 1, unknown daemon is 2, unit without systemd is 2', () => {
    const stopped = run('svc_cid() { return 0; }', 'ST_MODE=container; st_active; echo "rc=$?"');
    assert.match(stopped.text, /rc=1/, stopped.text);
    const unknown = run('svc_cid() { return 1; }', 'ST_MODE=container; st_active; echo "rc=$?"');
    assert.match(unknown.text, /rc=2/, unknown.text);
    const nosystemd = run('have_systemd() { return 1; }', 'ST_MODE=unit; st_active; echo "rc=$?"');
    assert.match(nosystemd.text, /rc=2/, nosystemd.text);
  });
});
