// Tests for Pi stage 16 (scripts/pi/remote/16-board-status.sh, backlog board-pi-status):
//   node --test scripts/pi/board-status.test.mjs
// - the hourly status script (the stage's STATUS_SCRIPT heredoc) in bash with stand-ins for systemctl and restic
//   and a real curl against a local HTTP server: the payload, the Access headers reaching the server and not the
//   output, a refused token file, a board that answers 403, a Foundry that is down;
// - the stage as text: the token checks come before any write, nothing is printed from the token file;
// - with PI_STAGE16_CONTAINER=1 (needs Docker; CI runs it on the ARM runner): the stage itself in a Debian 13
//   ARM64 container (scripts/pi/container-test/stage16-scenarios.sh).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runStageContainer } from './container-test/run-stage-container.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const stagePath = path.join(repo, 'scripts', 'pi', 'remote', '16-board-status.sh');
const stage = readFileSync(stagePath, 'utf8');
const posix = p => p.replace(/\\/g, '/');
const script = /<<'STATUS_SCRIPT'\n([\s\S]*?)\nSTATUS_SCRIPT\n/.exec(stage)?.[1];

const roots = [];
after(() => roots.forEach(d => rmSync(d, { recursive: true, force: true })));
const tmp = () => {
  const d = mkdtempSync(path.join(tmpdir(), 'board-status-'));
  roots.push(d);
  return d;
};

const ID = 'header = "CF-Access-Client-Id: abc123.access"';
const SECRET = 'header = "CF-Access-Client-Secret: s3cr3t-value-xyz"';

// A fake Pi folder: the token file, a restic that prints one snapshot, a systemctl that answers `show`.
function fakePi({
  conf = `${ID}\n${SECRET}\n`,
  backupResult = 'success',
  started = '123456',
  snapshotTime = '2026-10-23T02:31:09Z',
  unitState = 'active',
  ntp = 'yes',
  offset = '-2.331ms',
  snapshotEpoch = 1792200000,
  icu = true,
  containers = null,
  dockerActive = true,
  envFiles = {
    'dashboard.env': 'DASHBOARD_FOUNDRY_URL=https://p.example\nOBSIDIAN_VAULT_NAME="v"\n',
    'bridge.env': 'FOUNDRY_AI_OBSIDIAN_DIR=/x\nFOUNDRY_AI_OPEN_BASE=http://pi\n',
    'dashboard-access.env': 'GM_EMAILS=a@b.c\n',
    'assistant-gm.env': 'ASSISTANT_GM_PASSWORD="pw"\n',
  },
  ref = 'v0.25.0',
  upgradable = 3,
  rebootRequired = false,
  kernel = '6.1.115-vendor-rk35xx',
  modulesDirs = ['6.1.115-vendor-rk35xx'],
} = {}) {
  const d = tmp();
  const bin = path.join(d, 'bin');
  mkdirSync(bin);
  mkdirSync(path.join(d, 'etc'));
  if (conf !== null) writeFileSync(path.join(d, 'etc', 'board-status.conf'), conf);
  const stub = (name, body) => {
    writeFileSync(path.join(bin, name), `#!/usr/bin/env bash\n${body}\n`);
    chmodSync(path.join(bin, name), 0o755);
  };
  stub(
    'systemctl',
    // docker.service answers on its own (dockerActive); every other unit follows unitState.
    `case "$*" in is-active*docker.service*) [ "${dockerActive}" = true ] ;; is-active*) echo "${unitState}"; [ "${unitState}" = active ] ;; *Monotonic*) echo "${started}" ;; *) echo "${backupResult}" ;; esac`
  );
  stub(
    'timedatectl',
    `case "$*" in show*) echo "${ntp}" ;; timesync-status) ${offset ? `echo "       Offset: ${offset}"` : 'exit 1'} ;; esac`
  );
  for (const [f, text] of Object.entries(envFiles)) writeFileSync(path.join(d, 'etc', f), text);
  mkdirSync(path.join(d, 'tool', 'app'), { recursive: true });
  if (ref !== null) writeFileSync(path.join(d, 'tool', 'app', '.tool-ref'), `${ref}\n`);
  stub('ldconfig', icu ? 'echo "libicuuc.so.72 => /usr/lib/libicuuc.so.72"' : 'true');
  // docker: the compose containers as {service, state, restarts, health}; null = a docker whose `ps` fails.
  // Every call is appended to docker-calls.log, so a test can assert that docker was never asked.
  const callLog = path.join(d, 'docker-calls.log');
  const logCall = `echo "$*" >> "${posix(callLog)}"`;
  if (containers !== null) {
    const names = containers.map(c => `p-${c.service}-1|${c.service}`).join('\\n');
    const cases = containers
      .map(c => `p-${c.service}-1) echo '${c.state}|${c.restarts}|${c.health}' ;;`)
      .join('\n');
    stub(
      'docker',
      `${logCall}\ncase "$1" in ps) printf '${names}\\n' ;; inspect) case "$4" in\n${cases}\nesac ;; esac`
    );
  }
  // A CI runner has a real docker on PATH: a docker that fails every call stands in for it; the script reports null too.
  else stub('docker', `${logCall}\nexit 1`);
  // apt prints a header and one line per upgradable package; uname -r is the running kernel.
  stub(
    'apt',
    `echo 'Listing...'; for i in $(seq 1 ${upgradable}); do echo "pkg$i/stable 1.2 arm64 [upgradable from: 1.1]"; done; echo 'pkgX/stable 1.0 arm64'`
  );
  stub('uname', `echo "${kernel}"`);
  for (const k of modulesDirs) mkdirSync(path.join(d, 'modules', k), { recursive: true });
  if (rebootRequired)
    writeFileSync(path.join(d, 'reboot-required'), '*** System restart required ***\n');
  const stats = path.join(d, 'dietpi-backup_stats');
  if (snapshotEpoch !== null) {
    writeFileSync(stats, 'x');
    const t = new Date(snapshotEpoch * 1000);
    utimesSync(stats, t, t);
  }
  stub('restic', `echo '[{"time":"${snapshotTime}","id":"deadbeef"}]'`);
  const scriptPath = path.join(d, 'board-status.sh');
  writeFileSync(scriptPath, `${script}\n`); // as the stage installs it (printf '%s\n')
  return { d, bin, scriptPath, stats, callLog };
}

function startBoard(status = 204) {
  const seen = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => (body += c));
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers, body });
      res.statusCode = status;
      res.end();
    });
  });
  return new Promise(resolve =>
    server.listen(0, '127.0.0.1', () =>
      resolve({ seen, port: server.address().port, close: () => server.close() })
    )
  );
}

// spawnSync would block the event loop that runs the fake board, so the script runs async.
function run(
  pi,
  {
    args = [],
    env = {},
    api = 'http://127.0.0.1:1/api/status',
    url = 'http://127.0.0.1:1/api/pi-status',
  } = {}
) {
  return new Promise(resolve => {
    const child = spawn('bash', [posix(pi.scriptPath), ...args], {
      env: {
        ...process.env,
        PATH: `${posix(pi.bin)}:${process.env.PATH}`,
        FOUNDRY_STATUS_TEST: '1',
        FOUNDRY_STATUS_ETC: posix(path.join(pi.d, 'etc')),
        FOUNDRY_STATUS_NODE: posix(process.execPath),
        FOUNDRY_STATUS_DF_PATH: posix(pi.d),
        FOUNDRY_STATUS_SNAPSHOT_STATS: posix(pi.stats),
        FOUNDRY_STATUS_TOOL_DIR: posix(path.join(pi.d, 'tool')),
        FOUNDRY_STATUS_REBOOT_FILE: posix(path.join(pi.d, 'reboot-required')),
        FOUNDRY_STATUS_MODULES_DIR: posix(path.join(pi.d, 'modules')),
        FOUNDRY_STATUS_API: api,
        FOUNDRY_STATUS_URL: url,
        ...env,
      },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', c => (stdout += c));
    child.stderr.on('data', c => (stderr += c));
    child.on('close', status => resolve({ status, stdout, stderr }));
  });
}

async function startFoundry(body) {
  const server = http.createServer((_req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(body));
  });
  return new Promise(resolve =>
    server.listen(0, '127.0.0.1', () =>
      resolve({
        url: `http://127.0.0.1:${server.address().port}/api/status`,
        close: () => server.close(),
      })
    )
  );
}

describe('status script', () => {
  test('is found in the stage', () => {
    assert.ok(script && script.startsWith('#!/usr/bin/env bash'));
  });

  test('dry run: the payload, with Foundry up', async () => {
    const foundry = await startFoundry({
      active: true,
      version: '14.368',
      system: 'dnd5e',
      systemVersion: '6.0.5',
      users: 2,
      world: 'curse-of-strahd',
    });
    const r = await run(fakePi(), { args: ['--dry-run'], api: foundry.url });
    foundry.close();
    assert.equal(r.status, 0, r.stderr);
    const p = JSON.parse(r.stdout);
    assert.equal(p.v, 1);
    assert.equal(p.host, 'foundry-pi');
    assert.deepEqual(p.foundry, {
      up: true,
      serviceActive: true,
      version: '14.368',
      dnd5e: '6.0.5',
    });
    assert.deepEqual(p.backup, {
      result: 'success',
      at: '2026-10-23T02:31:09.000Z',
      snapshotAt: new Date(1792200000 * 1000).toISOString(),
    });
    assert.deepEqual(p.clock, { ntpSynced: true, offsetMs: -2.331 });
    assert.ok(Number.isFinite(Date.parse(p.sentAt)));
    assert.equal(typeof p.disk.freePercent, 'number');
    assert.deepEqual(Object.keys(p).sort(), [
      'backup',
      'clock',
      'deployed',
      'disk',
      'foundry',
      'host',
      'os',
      'sentAt',
      'uptimeSeconds',
      'v',
    ]);
    // No world name, user count or anything else Foundry said.
    assert.ok(!r.stdout.includes('curse'));
  });

  test('dry run: the OS block counts upgradable packages, a pending reboot and a kernel without modules', async () => {
    const ok = await run(fakePi(), { args: ['--dry-run'] });
    assert.deepEqual(JSON.parse(ok.stdout).os, {
      upgradable: 3,
      rebootPending: false,
      modulesMatchKernel: true,
    });
    const bad = await run(
      fakePi({ upgradable: 0, rebootRequired: true, modulesDirs: ['6.1.99-old'] }),
      { args: ['--dry-run'] }
    );
    assert.deepEqual(JSON.parse(bad.stdout).os, {
      upgradable: 0,
      rebootPending: true,
      modulesMatchKernel: false,
    });
    assert.ok(!bad.stdout.includes('pkg'), 'no package names');
    // apt that fails is unknown (null), never the all-clear 0.
    const pi = fakePi();
    writeFileSync(path.join(pi.bin, 'apt'), '#!/usr/bin/env bash\nexit 100\n');
    const broken = await run(pi, { args: ['--dry-run'] });
    assert.equal(JSON.parse(broken.stdout).os.upgradable, null);
  });

  test('dry run: the tunnel container is a row of the deployed state like the others', async () => {
    const r = await run(
      fakePi({
        containers: [
          { service: 'foundry', state: 'running', restarts: 0, health: 'healthy' },
          { service: 'tunnel', state: 'running', restarts: 1, health: 'healthy' },
        ],
      }),
      { args: ['--dry-run'] }
    );
    assert.deepEqual(JSON.parse(r.stdout).deployed.containers, [
      { service: 'foundry', state: 'running', restarts: 0, health: 'healthy' },
      { service: 'tunnel', state: 'running', restarts: 1, health: 'healthy' },
    ]);
  });

  test('dry run: the deployed state carries names and states only', async () => {
    const good = await run(
      fakePi({
        containers: [{ service: 'foundry', state: 'running', restarts: 0, health: 'healthy' }],
      }),
      {
        args: ['--dry-run'],
      }
    );
    assert.deepEqual(JSON.parse(good.stdout).deployed, {
      ref: 'v0.25.0',
      missingEnv: [],
      libicu: true,
      stageFilesDiffer: null,
      differingStageFiles: [],
      containers: [{ service: 'foundry', state: 'running', restarts: 0, health: 'healthy' }],
    });
    const bad = await run(
      fakePi({
        icu: false,
        ref: null,
        envFiles: { 'dashboard.env': 'DASHBOARD_FOUNDRY_URL=""\nOBSIDIAN_VAULT_NAME="hunter2"\n' },
      }),
      { args: ['--dry-run'] }
    );
    const d = JSON.parse(bad.stdout).deployed;
    assert.equal(d.ref, null);
    assert.equal(d.libicu, false);
    assert.equal(d.containers, null, 'docker ps fails');
    assert.deepEqual(d.missingEnv, [
      'dashboard.env:DASHBOARD_FOUNDRY_URL',
      'bridge.env:FOUNDRY_AI_OBSIDIAN_DIR',
      'bridge.env:FOUNDRY_AI_OPEN_BASE',
      'dashboard-access.env:GM_DASHBOARD_TOKEN|GM_EMAILS',
      'assistant-gm.env:ASSISTANT_GM_PASSWORD',
    ]);
    assert.ok(!bad.stdout.includes('hunter2'));
  });

  test('dry run: stage files behind are counted against the deployed build and named by file name only', async () => {
    const pi = fakePi();
    const tool = path.join(pi.d, 'tool');
    mkdirSync(path.join(tool, 'app', 'deploy', 'pi'), { recursive: true });
    mkdirSync(path.join(tool, 'app', 'scripts', 'pi', 'remote'), { recursive: true });
    mkdirSync(path.join(tool, 'gm-browser'), { recursive: true });
    writeFileSync(
      path.join(tool, 'app', 'deploy', 'pi', 'stage-files.txt'),
      [
        '# comment',
        '5 or 28|gm-browser/assistant-gm.mjs|scripts/pi/remote/assistant-gm.mjs',
        '11|gm-browser/world-switches.mjs|scripts/pi/remote/world-switches.mjs',
        '13|gm-browser/player-creation-settings.mjs|scripts/pi/remote/player-creation-settings.mjs',
        '',
      ].join('\n')
    );
    writeFileSync(path.join(tool, 'app', 'scripts', 'pi', 'remote', 'assistant-gm.mjs'), 'new\n');
    writeFileSync(
      path.join(tool, 'app', 'scripts', 'pi', 'remote', 'world-switches.mjs'),
      'same\n'
    );
    writeFileSync(path.join(tool, 'gm-browser', 'assistant-gm.mjs'), 'old\n');
    writeFileSync(path.join(tool, 'gm-browser', 'world-switches.mjs'), 'same\n');
    // player-creation-settings.mjs is not installed (stage 13 has not run): not counted.
    const r = await run(pi, { args: ['--dry-run'] });
    const d = JSON.parse(r.stdout).deployed;
    assert.equal(d.stageFilesDiffer, 1);
    assert.deepEqual(d.differingStageFiles, ['assistant-gm.mjs']);
    assert.ok(!r.stdout.includes('/opt/'));
  });

  test('dry run: the status script itself is compared with the here-document in the deployed build of stage 16', async () => {
    const stageSource = readFileSync(
      path.join(repo, 'scripts', 'pi', 'remote', '16-board-status.sh'),
      'utf8'
    );
    const setup = stageText => {
      const pi = fakePi();
      const tool = path.join(pi.d, 'tool');
      mkdirSync(path.join(tool, 'app', 'deploy', 'pi'), { recursive: true });
      mkdirSync(path.join(tool, 'app', 'scripts', 'pi', 'remote'), { recursive: true });
      writeFileSync(path.join(tool, 'app', 'deploy', 'pi', 'stage-files.txt'), '# empty list\n');
      writeFileSync(
        path.join(tool, 'app', 'scripts', 'pi', 'remote', '16-board-status.sh'),
        stageText
      );
      return pi;
    };
    // The build carries the same stage 16: the installed script is current.
    const same = JSON.parse(
      (await run(setup(stageSource), { args: ['--dry-run'] })).stdout
    ).deployed;
    assert.equal(same.stageFilesDiffer, 0);
    assert.deepEqual(same.differingStageFiles, []);
    // The build's stage 16 has a changed script body (a Pi that has not rerun stage 16 yet): the script names itself.
    const changed = stageSource.replace(
      '# Reads the Pi, changes nothing, POSTs one JSON object.',
      '# Reads the Pi, changes nothing (newer), POSTs one JSON object.'
    );
    assert.notEqual(changed, stageSource);
    const behind = JSON.parse((await run(setup(changed), { args: ['--dry-run'] })).stdout).deployed;
    assert.equal(behind.stageFilesDiffer, 1);
    assert.deepEqual(behind.differingStageFiles, ['board-status.sh']);
  });

  test('dry run: a build without the stage file list reports null, not 0', async () => {
    const r = await run(fakePi(), { args: ['--dry-run'] });
    const d = JSON.parse(r.stdout).deployed;
    assert.equal(d.stageFilesDiffer, null);
    assert.deepEqual(d.differingStageFiles, []);
  });

  test('dry run: with docker.service inactive docker is never called and containers are null', async () => {
    const pi = fakePi({
      dockerActive: false,
      containers: [{ service: 'foundry', state: 'running', restarts: 0, health: 'healthy' }],
    });
    const r = await run(pi, { args: ['--dry-run'] });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(JSON.parse(r.stdout).deployed.containers, null);
    // Positive control: with docker.service active the same stub is called, so the log mechanism works.
    const control = fakePi({
      containers: [{ service: 'foundry', state: 'running', restarts: 0, health: 'healthy' }],
    });
    await run(control, { args: ['--dry-run'] });
    assert.match(readFileSync(control.callLog, 'utf8'), /^ps /m);
    assert.equal(
      existsSync(pi.callLog),
      false,
      'a stopped daemon must not be socket-activated by a docker call'
    );
  });

  test('dry run: on a cut-over Pi serviceActive comes from the Foundry container, not the (off or failed) unit', async () => {
    const stack = state => [
      { service: 'bridge', state: 'running', restarts: 0, health: 'healthy' },
      { service: 'foundry', state, restarts: 0, health: 'healthy' },
    ];
    // The unit is failed (a leftover): it must not show as a problem while the container runs.
    const up = await run(fakePi({ unitState: 'failed', containers: stack('running') }), {
      args: ['--dry-run'],
    });
    assert.equal(JSON.parse(up.stdout).foundry.serviceActive, true);
    // The container is the first row too.
    const first = await run(
      fakePi({
        unitState: 'inactive',
        containers: [{ service: 'foundry', state: 'running', restarts: 0, health: 'none' }],
      }),
      { args: ['--dry-run'] }
    );
    assert.equal(JSON.parse(first.stdout).foundry.serviceActive, true);
    // A stopped container is a real problem even when a stale unit says active.
    const down = await run(fakePi({ unitState: 'active', containers: stack('exited') }), {
      args: ['--dry-run'],
    });
    assert.equal(JSON.parse(down.stdout).foundry.serviceActive, false);
    // No foundry container among the compose rows: the unit still answers.
    const unit = await run(
      fakePi({
        unitState: 'active',
        containers: [{ service: 'bridge', state: 'running', restarts: 0, health: 'healthy' }],
      }),
      { args: ['--dry-run'] }
    );
    assert.equal(JSON.parse(unit.stdout).foundry.serviceActive, true);
    // A daemon that does not answer (containers null): the unit stands.
    const noDocker = await run(fakePi({ unitState: 'failed' }), { args: ['--dry-run'] });
    assert.equal(JSON.parse(noDocker.stdout).foundry.serviceActive, false);
  });

  test('dry run: Foundry down and a failed backup are reported, not errors', async () => {
    const r = await run(fakePi({ backupResult: 'failed', unitState: 'failed' }), {
      args: ['--dry-run'],
    });
    assert.equal(r.status, 0, r.stderr);
    const p = JSON.parse(r.stdout);
    assert.deepEqual(p.foundry, { up: false, serviceActive: false, version: null, dnd5e: null });
    assert.equal(p.backup.result, 'failed');
  });

  test('no snapshot yet, an unsynchronized clock and no offset are reported as null/false, never an error', async () => {
    const r = await run(fakePi({ snapshotEpoch: null, ntp: 'no', offset: '' }), {
      args: ['--dry-run'],
    });
    assert.equal(r.status, 0, r.stderr);
    const p = JSON.parse(r.stdout);
    assert.equal(p.backup.snapshotAt, null);
    assert.deepEqual(p.clock, { ntpSynced: false, offsetMs: null });
  });

  test('clock offsets in us, s and min are converted to milliseconds', async () => {
    for (const [offset, ms] of [
      ['340us', 0.34],
      ['+954us', 0.954],
      ['+500μs', 0.5],
      ['+1.2s', 1200],
      ['-2min', -120000],
      ['+2min 5.300s', 125300],
      ['-1h 2min 3s', -3723000],
      ['garbage 2s', null],
    ]) {
      const r = await run(fakePi({ offset }), { args: ['--dry-run'] });
      assert.equal(JSON.parse(r.stdout).clock.offsetMs, ms, offset);
    }
  });

  test('odd version strings are dropped', async () => {
    const foundry = await startFoundry({
      version: '14.368 <script>',
      system: 'dnd5e',
      systemVersion: '6.0.5',
    });
    const r = await run(fakePi(), { args: ['--dry-run'], api: foundry.url });
    foundry.close();
    const p = JSON.parse(r.stdout);
    assert.equal(p.foundry.version, null);
    assert.equal(p.foundry.dnd5e, '6.0.5');
  });

  test('posts the payload with the Access headers; nothing secret is printed', async () => {
    const board = await startBoard(204);
    const r = await run(fakePi(), { url: `http://127.0.0.1:${board.port}/api/pi-status` });
    board.close();
    assert.equal(r.status, 0, r.stderr);
    assert.equal(board.seen.length, 1);
    const [req] = board.seen;
    assert.equal(req.method, 'POST');
    assert.equal(req.url, '/api/pi-status');
    assert.equal(req.headers['cf-access-client-id'], 'abc123.access');
    assert.equal(req.headers['cf-access-client-secret'], 's3cr3t-value-xyz');
    assert.equal(req.headers['content-type'], 'application/json');
    assert.equal(JSON.parse(req.body).host, 'foundry-pi');
    assert.ok(!req.body.includes('s3cr3t'));
    assert.ok(
      !(r.stdout + r.stderr).includes('s3cr3t') && !(r.stdout + r.stderr).includes('abc123')
    );
  });

  test('a board that answers 403 fails the run without printing the token', async () => {
    const board = await startBoard(403);
    const r = await run(fakePi(), { url: `http://127.0.0.1:${board.port}/api/pi-status` });
    board.close();
    assert.equal(r.status, 69);
    assert.match(r.stderr, /HTTP 403/);
    assert.ok(!(r.stdout + r.stderr).includes('s3cr3t'));
  });

  test('a redirect to a login page is a failure, not a success', async () => {
    const board = await startBoard(302);
    const r = await run(fakePi(), { url: `http://127.0.0.1:${board.port}/api/pi-status` });
    board.close();
    assert.equal(r.status, 69);
  });

  test('refuses without a token file', async () => {
    const board = await startBoard(204);
    const r = await run(fakePi({ conf: null }), {
      url: `http://127.0.0.1:${board.port}/api/pi-status`,
    });
    board.close();
    assert.equal(r.status, 78);
    assert.equal(board.seen.length, 0);
  });

  test('without test mode a token file that is not root 0600 is refused, whoever runs it', async () => {
    const board = await startBoard(204);
    const pi = fakePi();
    chmodSync(path.join(pi.d, 'etc', 'board-status.conf'), 0o644);
    const r = await run(pi, {
      env: { FOUNDRY_STATUS_TEST: '0' },
      url: `http://127.0.0.1:${board.port}/api/pi-status`,
    });
    board.close();
    assert.equal(r.status, 78);
    assert.equal(board.seen.length, 0);
  });

  test('a unit that has not run since the boot reports no result, never a green default', async () => {
    const r = await run(fakePi({ started: '0' }), { args: ['--dry-run'] });
    assert.equal(JSON.parse(r.stdout).backup.result, null);
    assert.equal(JSON.parse(r.stdout).backup.at, '2026-10-23T02:31:09.000Z');
  });

  test('a token file with a line that is not an Access header is refused every hour, a NUL byte included', async () => {
    for (const extra of [
      'url = "http://evil.example/"\n',
      'output = "/etc/passwd"\n',
      '\0url = "http://evil.example/"\n',
    ]) {
      const board = await startBoard(204);
      const pi = fakePi({ conf: `${ID}\n${SECRET}\n${extra}` });
      const r = await run(pi, { url: `http://127.0.0.1:${board.port}/api/pi-status` });
      board.close();
      assert.equal(r.status, 78, JSON.stringify(extra));
      assert.equal(board.seen.length, 0);
      assert.ok(!(r.stdout + r.stderr).includes('evil'));
    }
  });
});

describe('stage text', () => {
  test('the token file is checked before anything is written', () => {
    const check = stage.indexOf('say "the token file"');
    const firstWrite = stage.indexOf('install -d');
    assert.ok(check > 0 && firstWrite > check);
    assert.ok(stage.indexOf('require_recent_snapshot') < check);
  });

  test('the token file is never printed or sourced', () => {
    assert.ok(
      !/\bcat\b[^\n]*\$conf|source[^\n]*\$conf|\.\s+"\$conf"/.test(stage.replace(/^#.*$/gm, ''))
    );
    assert.ok(!/echo[^\n]*\$conf"?\s*\|/.test(stage));
  });

  test('every rm -rf has a ${var:?}', () => {
    for (const line of stage.split('\n')) {
      if (/rm\s+-[a-z]*r[a-z]*f?\s/.test(line)) assert.match(line, /\$\{[a-z_]+:\?\}/, line);
    }
  });

  test('https is the default, only test mode widens it; curl ignores ~/.curlrc; the stage greps binary-safe', () => {
    assert.match(script, /proto='=https'\n\[ "\$test_mode" = 1 \] && proto='=http,https'/);
    assert.equal((script.match(/\bcurl -q /g) || []).length, 2);
    assert.match(stage, /LC_ALL=C grep -a -nvE/);
  });

  test('no catch-up run at boot; the service waits for network and time', () => {
    assert.ok(!/Persistent=/.test(stage.replace(/^#.*$/gm, '')));
    assert.match(
      stage,
      /Wants=network-online\.target\nAfter=network-online\.target time-sync\.target/
    );
  });

  test('the timer is hourly', () => {
    assert.match(stage, /OnCalendar=\*-\*-\* \*:07:00/);
  });
});

const CONTAINER = process.env.PI_STAGE16_CONTAINER === '1';
describe('stage 16 in the ARM64 container', { skip: !CONTAINER }, () => {
  test('scenarios', () => {
    const r = runStageContainer('stage16-scenarios.sh', { timeout: 600000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.ok(r.stdout.includes('ALL SCENARIOS OK'), r.stdout);
  });
});
