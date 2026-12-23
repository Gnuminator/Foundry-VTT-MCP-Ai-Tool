// Pi stage 39, one world back from the Pi's own restic snapshots (scripts/pi/remote/39-restore-world.sh):
//   node --test scripts/pi/restore-world-stage.test.mjs                        the stage as text
//   PI_STAGE39_CONTAINER=1 node --test scripts/pi/restore-world-stage.test.mjs  also runs it in the ARM64 container
// - as text: bash parses it; the only rm is the scratch folder's, the world is moved and never deleted, the snapshot check
//   is for the real run only, and the world is checked before anything stops;
// - in the container (scripts/pi/container-test/restore-world-scenarios.sh, stand-ins for systemd, Docker, restic and
//   Foundry's database): listing, dry run, restore and undo on units and containers, owner and modes, the refusals, and the
//   old world coming back when a step after the swap fails.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { runStageContainer } from './container-test/run-stage-container.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const file = path.join(repo, 'scripts/pi/remote/39-restore-world.sh');
const code = readFileSync(file, 'utf8')
  .split('\n')
  .filter(l => !l.trim().startsWith('#'))
  .join('\n');

describe('stage 39 as text', () => {
  test('it parses', () => {
    const r = spawnSync('bash', ['-n', file], { encoding: 'utf8' });
    if (r.error) return; // no bash here
    assert.equal(r.status, 0, r.stderr);
  });

  test('the only rm is the scratch folder: no world and no prev folder is ever removed', () => {
    const removes = code.split('\n').filter(l => /\brm\b\s+-/.test(l));
    assert.deepEqual(
      removes.map(l => l.trim()),
      ['rm -rf "${work:?}"']
    );
  });

  test('the snapshot check is for the real run; the check and the quiet table come before any stop', () => {
    assert.match(code, /\[ -n "\$CHECK" \] \|\| require_recent_snapshot/);
    const verify = code.indexOf('did not pass the check');
    const dryExit = code.indexOf('if [ -n "$CHECK" ]; then\n  say "dry run');
    const quiet = code.indexOf('require_quiet');
    const stop = code.indexOf('svc_stop gm-browser || die');
    assert.ok(verify > 0 && dryExit > verify && quiet > dryExit && stop > quiet);
  });
});

const containerReason = !process.env.PI_STAGE39_CONTAINER
  ? 'set PI_STAGE39_CONTAINER=1 to run the stage in a Docker ARM64 container'
  : spawnSync('docker', ['version'], { encoding: 'utf8' }).status !== 0 && 'no Docker here';
// In CI a missing Docker is a failure, not a skip: the step would go green without running a scenario.
const noDockerInCi = Boolean(process.env.CI) && containerReason === 'no Docker here';

test('the container suite has Docker when CI asks for it', { skip: !noDockerInCi }, () => {
  assert.fail('PI_STAGE39_CONTAINER=1 and CI are set, but `docker version` failed');
});

describe('39-restore-world.sh in an ARM64 container', { skip: containerReason }, () => {
  test('every scenario passes', () => {
    const res = runStageContainer('restore-world-scenarios.sh', { timeout: 20 * 60_000 });
    const out = `${res.stdout ?? ''}\n${res.stderr ?? ''}${res.error ? `\n${res.error.message}` : ''}`;
    assert.match(out, /ALL SCENARIOS OK/, out);
    assert.doesNotMatch(out, /^FAIL:/m, out);
  });
});
