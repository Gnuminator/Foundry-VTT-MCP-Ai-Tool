// Pi stage 32, the crash-loop guard and clock check (scripts/pi/remote/32-crash-guard.sh, pi-crash-loops-clock):
//   node --test scripts/pi/crash-guard-stage.test.mjs
// Text checks always run; the scenarios (real lib.sh in a Debian 13 ARM64 container) run with PI_STAGE32_CONTAINER=1 (needs Docker).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runStageContainer } from './container-test/run-stage-container.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const stage = readFileSync(path.join(repo, 'scripts/pi/remote/32-crash-guard.sh'), 'utf8');
const code = stage
  .split('\n')
  .filter(l => !l.trim().startsWith('#'))
  .join('\n');

describe('stage 32 as text', () => {
  test('bash parses it', () => {
    const r = spawnSync('bash', ['-n', path.join(repo, 'scripts/pi/remote/32-crash-guard.sh')], {
      encoding: 'utf8',
    });
    assert.equal(r.status, 0, r.stderr);
  });

  test('the snapshot check comes after the mode check and before the first write; DRY_RUN, CHECK and UNDO exist', () => {
    const modes = stage.indexOf('use one of DRY_RUN=1, CHECK=1 and UNDO=1');
    const snap = stage.indexOf('require_recent_snapshot');
    const write = stage.indexOf('install -d -m 0755 -o root -g root "$dest"');
    assert.ok(modes > 0 && snap > modes && write > snap);
    assert.match(
      stage,
      /if \[ "\$dry" != 1 \] && \[ "\$check" != 1 \]; then require_recent_snapshot/
    );
  });

  test('it restarts and stops nothing but its own timer: no require_quiet, no enable_unit', () => {
    assert.doesNotMatch(code, /require_quiet|enable_unit/);
    const noText = code
      .split('\n')
      .filter(l => !l.includes('text="') && !/^\s*(ok|warn|say|die) /.test(l))
      .join('\n');
    for (const r of noText.match(/systemctl (restart|stop|start|enable|disable)[^\n]*/g) ?? []) {
      assert.match(
        r,
        /"\$clock_timer"|"\$clock_service"|"\$cg_timer"|"\$cg_service"|alert@crash-guard-test/,
        r
      );
    }
  });

  test('the container guard only reads: docker inspect, ps and info, never a stop, restart, rm, kill or compose', () => {
    const start = stage.indexOf("read -r -d '' container_script");
    const guard = stage.slice(start, stage.indexOf('# ---- the unit texts'));
    assert.ok(start > 0 && guard.includes('docker inspect'));
    assert.doesNotMatch(guard, /docker (stop|restart|start|rm|kill|compose|exec|run|update|pause)/);
    assert.doesNotMatch(code, /stack_docker|stack_compose|use_stack|refuse_when_cut_over/);
  });

  test('the container guard is wanted on a cut-over Pi (containers of the live project, or a silent daemon) and absent otherwise', () => {
    assert.match(stage, /containers_of "\$COMPOSE_LIVE_PROJECT" "" -a/);
    assert.match(stage, /\[ -n "\$present" \] \|\| \[ "\$want_cg" = 1 \] \|\| die/);
    assert.match(
      stage,
      /the stack runs as containers but the container guard is missing or changed/
    );
    assert.match(stage, /the container guard is not needed/);
  });

  test('the minute run: five bad minutes, restarting or restart count or unhealthy, exited is fine, DRY keeps no state', () => {
    assert.match(stage, /limit="\$\{GUARD_BAD_RUNS:-5\}"/);
    assert.match(stage, /if \[ "\$status" = restarting \]; then/);
    assert.match(stage, /elif \[ "\$restarts" -gt "\$prev" \]; then/);
    assert.match(stage, /OnUnitActiveSec=1min/);
    assert.match(stage, /StateDirectory=\$cg_state_name/);
  });

  test('the guard never wakes a stopped docker.service, ignores health on a stopped container, and the read-back needs the containers seen', () => {
    assert.match(stage, /! systemctl is-active --quiet docker\.service/);
    assert.ok(
      stage.indexOf('! systemctl is-active --quiet docker.service') <
        stage.indexOf('timeout 20 docker info', stage.indexOf("read -r -d '' container_script"))
    );
    assert.match(stage, /elif \[ "\$status" = running \] && \[ "\$health" = unhealthy \]/);
    assert.match(stage, /docker_cannot_return \|\| want_cg=1/);
    assert.match(stage, /containers: checked \[1-9\]/);
    assert.equal(
      (stage.match(/\| cg_ran_ok/g) ?? []).length,
      2,
      'CHECK and the real run both use cg_ran_ok'
    );
  });

  test('alert.sh knows the container kinds with fixed words only', () => {
    assert.match(stage, /\^\(foundry\|bridge\|dashboard\|gm-browser\|discord-bot\|tunnel\)\$/);
    assert.match(stage, /restarting\) reason=/);
    assert.match(stage, /container-ok\)/);
  });

  test('alert.sh has the GM link kinds, and the guard reads the watcher marker', () => {
    assert.match(stage, /gm-link\)/);
    assert.match(stage, /gm-link-ok\)/);
    assert.match(stage, /gm-page\)/);
    assert.match(stage, /gm-page-ok\)/);
    assert.match(stage, /link-cap-alert\.json/);
    assert.match(stage, /page-cap-alert\.json/);
    assert.match(stage, /GUARD_GM_PROFILE/);
  });

  test('no unit file of an earlier stage is edited: only drop-ins and new units', () => {
    assert.doesNotMatch(code, /sed -i/);
    assert.match(stage, /10-crash-guard\.conf/);
  });

  test('every guarded drop-in has a start limit and OnFailure, and only Foundry gets Restart=always', () => {
    assert.match(
      stage,
      /StartLimitIntervalSec=%s\\nStartLimitBurst=%s\\nOnFailure=foundry-ai-tool-alert@%%n\.service/
    );
    assert.match(stage, /if \[ "\$1" = foundry\.service \]/);
    assert.equal((code.match(/printf '[^\n]*Restart=always/g) ?? []).length, 1);
  });

  test('automatic restarts do not fire OnFailure: RestartMode=direct, and the alert wants start-limit-hit', () => {
    assert.match(stage, /RestartMode=direct\\n/);
    assert.match(stage, /!= start-limit-hit/);
    assert.match(stage, /crash-guard-test/);
    assert.match(stage, /\[ -n "\$result" \] && \[ "\$result" != start-limit-hit \]/);
  });

  test('the nightly backup unit gets an OnFailure drop-in, and its alert is not gated on start-limit-hit', () => {
    assert.match(stage, /backup_unit=foundry-backup\.service/);
    assert.match(stage, /10-backup-alert\.conf/);
    assert.match(stage, /\[Unit\]\\nOnFailure=foundry-ai-tool-alert@%%n\.service\\n/);
    const backupBranch = stage.indexOf('elif [ "$name" = foundry-backup.service ]');
    const resultGate = stage.indexOf('result="$(systemctl show -p Result');
    assert.ok(
      backupBranch > 0 && resultGate > backupBranch,
      'the backup case comes before the Result check'
    );
    assert.match(stage, /last night's backup failed, was skipped/);
    assert.match(
      stage,
      /rm -f "\$\{unit_dir:\?\}\/\$alert_unit" "\$\{unit_dir:\?\}\/\$clock_service"/
    );
  });

  test('the install read-back stops on a failed test post before it accepts "no token" as a warning', () => {
    const failed = stage.indexOf('*"post failed"*');
    const noToken = stage.indexOf('*"no Discord token"*');
    assert.ok(failed > 0 && noToken > failed);
    assert.match(stage, /\*"post failed"\* \| \*"looks wrong"\*\) die/);
  });

  test('the alert never puts the token on a command line and the units hold no secret', () => {
    assert.match(stage, /curl[^\n]* -K -/);
    assert.doesNotMatch(code, /^(Environment|ExecStart)=[^\n]*(TOKEN|SECRET)/m);
    assert.doesNotMatch(code, /curl[^\n]*Authorization: Bot/);
    assert.match(stage, /\^\[A-Za-z0-9@:\._-\]\{1,100\}\$/);
  });

  test('the alert units are hardened services of the foundry user', () => {
    assert.match(stage, /User=\$FOUNDRY_USER\nGroup=\$FOUNDRY_USER/);
    assert.match(stage, /^NoNewPrivileges=true$/m);
    assert.match(stage, /^ProtectSystem=strict$/m);
    assert.match(stage, /^StateDirectory=\$state_name$/m);
  });

  test('every rm -rf has a guarded variable', () => {
    for (const m of code.matchAll(/rm -(rf|f) ("[^"]*")/g))
      assert.match(m[2], /\$\{[a-z_]+:\?\}/, m[0]);
  });

  test('the header names the test override and what a tripped unit needs', () => {
    assert.match(stage, /Tests only: UNIT_DIR/);
    assert.match(stage, /systemctl reset-failed <unit> && systemctl start <unit>/);
  });
});

const hasBash = spawnSync('bash', ['-c', 'true']).status === 0;

describe('stage 32 on a cut-over Pi (shared fake docker, sandbox)', () => {
  test('stage32-stack-scenarios.sh', { skip: !hasBash && 'no bash here' }, () => {
    const r = spawnSync(
      'bash',
      [path.join(repo, 'scripts/pi/container-test/stage32-stack-scenarios.sh')],
      {
        encoding: 'utf8',
        env: { ...process.env, REPO: repo },
        timeout: 600000,
      }
    );
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.ok(r.stdout.includes('ALL SCENARIOS OK'), r.stdout);
  });
});

describe(
  'stage 32 in the ARM64 container',
  { skip: process.env.PI_STAGE32_CONTAINER !== '1' },
  () => {
    test('scenarios', () => {
      const r = runStageContainer('stage32-scenarios.sh', { timeout: 600000 });
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.ok(r.stdout.includes('ALL SCENARIOS OK'), r.stdout);
    });
  }
);
