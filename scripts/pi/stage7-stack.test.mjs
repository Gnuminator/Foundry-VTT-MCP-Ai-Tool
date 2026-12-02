/**
 * Stage 7 (the vault) on the Docker stack: a changed bridge.env or dashboard.env recreates only that container.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = rel => readFileSync(path.join(repo, rel), 'utf8');
const posix = p => p.replace(/\\/g, '/').replace(/^([A-Za-z]):/, (_, d) => `/${d.toLowerCase()}`);

describe('stage 7 on the Docker stack', () => {
  test('7-vault.sh uses use_stack and recreates only through svc_up_or_enable', () => {
    const text = read('scripts/pi/remote/7-vault.sh');
    assert.match(text, /^use_stack "stage 7 \(vault\)"$/m);
    assert.doesNotMatch(text, /refuse_when_cut_over/);
    assert.match(text, /svc_up_or_enable "\$svc" "\$TOOL_ETC\/\$svc\.env"/);
    // the units path stays as it was
    assert.match(text, /enable_unit foundry-ai-tool-bridge\.service "\$TOOL_ETC\/bridge\.env"/);
    assert.match(
      text,
      /enable_unit foundry-ai-tool-dashboard\.service "\$TOOL_ETC\/dashboard\.env"/
    );
  });

  // The sandbox scenarios (the real stage text and lib.sh against the one fake docker) run without a container, in Git Bash.
  test('stage7-stack-scenarios.sh: the env-file step on a cut-over Pi and on units', t => {
    const r = spawnSync(
      'bash',
      [path.join(repo, 'scripts/pi/container-test/stage7-stack-scenarios.sh')],
      { encoding: 'utf8', env: { ...process.env, REPO: posix(repo) }, timeout: 300000 }
    );
    if (r.error?.code === 'ENOENT') return t.skip('no bash here');
    assert.ifError(r.error);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.ok(r.stdout.includes('ALL SCENARIOS OK'), r.stdout);
  });
});
