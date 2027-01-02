// Checks for installer/nsis/client-update.ps1 (item client-autoupdate, layer 3).
//   node --test installer/nsis/client-update.test.mjs
// Source checks run everywhere. The behaviour tests need Windows PowerShell and the .NET compiler, so
// they run on Windows only: a local HTTP server stands in for the GitHub release page and a tiny
// compiled exe stands in for the installer, all in a throwaway folder (never a real install).
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { describe, test, before, after } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(here, 'client-update.ps1');
const src = readFileSync(script, 'utf8');
const tunnelSrc = readFileSync(path.join(here, 'tunnel-client.ps1'), 'utf8');

describe('client-update.ps1 source', () => {
  test('is off unless the flag file exists, and never touches the token', () => {
    assert.match(src, /autoupdate\.on/);
    assert.ok(
      src.indexOf('Test-Path -LiteralPath $flagPath') <
        src.indexOf('$installed = Get-InstalledVersion')
    );
    assert.ok(
      !/token\.dpapi|Read-Token|TUNNELTOKENFILE|-TokenFile/.test(
        src.replace(/#.*$/gm, '').replace(/<#[\s\S]*?#>/, '')
      ),
      'no token handling'
    );
  });
  test('waits for Claude Desktop, then checks the hash and Claude Desktop again right before the installer', () => {
    const wait = src.indexOf('while (Test-InUse)');
    const hash = src.indexOf('Assert-Hash $exe $release.Hash');
    const off = src.indexOf('if (Test-SwitchedOff) { exit 0 }', hash);
    const last = src.indexOf('if (-not (Test-InUse)) {', hash);
    const run = src.indexOf('Start-Process -FilePath $exe');
    assert.ok(wait > 0 && hash > wait && off > hash && last > off && run > last);
  });
  test('setup and uninstall hold the mutex the updater looks for', () => {
    const nsi = readFileSync(path.join(here, 'foundry-mcp-server.nsi'), 'utf8');
    const name = 'Local\\FoundryAiToolClientSetup';
    assert.ok(nsi.includes(`t "${name}"`) && src.includes(`TryOpenExisting('${name}'`));
    assert.match(nsi, /Function \.onInit\r?\n\s+!insertmacro HoldSetupLock/);
    assert.match(nsi, /Function un\.onInit\r?\n\s+!insertmacro HoldSetupLock/);
  });
  test('a silent install stops at a locked node.exe before it replaces anything', () => {
    const nsi = readFileSync(path.join(here, 'foundry-mcp-server.nsi'), 'utf8');
    assert.match(
      nsi,
      /ClearErrors\s+File "node\.exe"[\s\S]{0,300}\$\{AndIf\} \$\{Silent\}\s+SetErrorLevel 6\s+Abort/
    );
    assert.ok(nsi.indexOf('File "node.exe"') < nsi.indexOf('File "foundry-mcp-client'));
  });
  test('the sign-in task may wait for hours and does not hold the install folder', () => {
    assert.match(src, /-ExecutionTimeLimit \(New-TimeSpan -Seconds 0\)/);
    assert.match(
      src,
      /New-ScheduledTaskAction .*-WorkingDirectory \(Join-Path \$env:SystemRoot 'System32'\)/
    );
  });
  test('Claude Code (claude.exe under .local\\bin, .claude or node_modules) does not count as Claude Desktop', () => {
    assert.match(src, /\$claudeCodePath = .*\.local.*\.claude.*node_modules/);
  });
  test('both paths check again during the day, not only at sign-in', () => {
    assert.match(src, /New-ScheduledTaskTrigger -Once .*-RepetitionInterval \$every/);
    assert.match(src, /-Trigger @\(\$logon, \$repeat\)/);
    assert.match(src, /\[int\]\$RecheckSeconds = 3600/);
    assert.match(tunnelSrc, /\[int\]\$UpdateCheckSeconds = 3600/);
    assert.match(
      tunnelSrc,
      /while \(-not \$proc\.WaitForExit\(\$lookMs\)\) \{ Start-UpdateCheckWhenDue \}/
    );
    assert.match(tunnelSrc, /--headless/, 'an hourly run must not flash a window');
  });
  test('the logon task logs a failed updater launch', () => {
    assert.match(
      tunnelSrc,
      /Win32_Process[\s\S]*ReturnValue -ne 0[\s\S]*Add-Content -LiteralPath \(Join-Path \$StateDir 'update\.log'\)/
    );
  });
  test('the logon task script starts it only when the flag exists', () => {
    assert.match(tunnelSrc, /autoupdate\.on[\s\S]*client-update\.ps1/);
  });
  test('direct installs: own sign-in task, read-only version read from the configured host, same safety checks', () => {
    assert.match(src, /'Install'[\s\S]*Register-ScheduledTask[\s\S]*'Uninstall'/);
    assert.match(src, /direct\.json/);
    assert.match(src, /\/HOST=\$directHost/);
    // the only control request it ever sends is the read-only wrapper_status
    assert.equal(src.split("Invoke-Control $readHost $port '").length - 1, 1);
    assert.match(src, /Invoke-Control \$readHost \$port 'wrapper_status'/);
    const nsi = readFileSync(path.join(here, 'foundry-mcp-server.nsi'), 'utf8');
    assert.match(nsi, /client-update\.ps1" -Action Install -StateDir "\$INSTDIR\\update"/);
    assert.match(nsi, /\/NOAUTOUPDATE/);
    assert.match(nsi, /update-client-now\.cmd/);
    assert.match(
      readFileSync(path.join(here, '..', 'build-nsis.js'), 'utf8'),
      /'update-client-now\.cmd'/
    );
    assert.match(
      readFileSync(path.join(here, 'update-client-now.cmd'), 'utf8'),
      /-Action Check -Now/
    );
  });
  test('the installer ships and removes it', () => {
    const nsi = readFileSync(path.join(here, 'foundry-mcp-server.nsi'), 'utf8');
    assert.match(nsi, /File "client-update\.ps1"/);
    assert.ok(nsi.split('client-update.ps1"').length - 1 >= 3);
    assert.match(
      readFileSync(path.join(here, '..', 'build-nsis.js'), 'utf8'),
      /'client-update\.ps1'/
    );
  });
});

const csc = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe';
const canRun = process.platform === 'win32' && existsSync(csc);

describe('client-update.ps1 behaviour', { skip: !canRun && 'needs Windows and csc.exe' }, () => {
  let root, server, port, fakeExe, exeBytes, idleExe;
  let sumsLine = null; // what the server answers for SHA256SUMS.txt
  let down = false; // the release page answers nothing but 404

  before(async () => {
    root = mkdtempSync(path.join(os.tmpdir(), 'client-update-test-'));
    const cs = path.join(root, 'fake.cs');
    writeFileSync(
      cs,
      `using System; using System.IO;
class P { static int Main(string[] a) {
  string d = ""; foreach (var x in a) if (x.StartsWith("/D=")) d = x.Substring(3);
  string busy = Environment.GetEnvironmentVariable("FAKE_BUSY_ONCE"), seen = Path.Combine(d, "busy.txt");
  if (busy != null && !File.Exists(seen)) { File.WriteAllText(seen, busy); return int.Parse(busy); }
  File.WriteAllText(Path.Combine(d, "args.txt"), string.Join(" ", a));
  File.WriteAllText(Path.Combine(d, "sentinel.txt"), "new");
  return int.Parse(Environment.GetEnvironmentVariable("FAKE_EXIT") ?? "0"); } }`
    );
    fakeExe = path.join(root, 'fake.exe');
    const r = spawnSync(csc, ['/nologo', `/out:${fakeExe}`, cs], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    exeBytes = readFileSync(fakeExe);
    // Stands in for Claude Desktop, or for a connector's node.exe: runs until it is killed.
    const idleCs = path.join(root, 'idle.cs');
    writeFileSync(
      idleCs,
      'class I { static void Main() { System.Threading.Thread.Sleep(120000); } }'
    );
    idleExe = path.join(root, 'FakeClaudeDesktop.exe');
    const i = spawnSync(csc, ['/nologo', `/out:${idleExe}`, idleCs], { encoding: 'utf8' });
    assert.equal(i.status, 0, i.stdout + i.stderr);
    server = http.createServer((req, res) => {
      if (!down && req.url === '/v0.29.1/FoundryMCPServer-Setup-v0.29.1.exe')
        return res.end(exeBytes);
      if (!down && req.url === '/v0.29.1/SHA256SUMS.txt') return res.end(sumsLine ?? '');
      res.statusCode = 404;
      res.end();
    });
    await new Promise(ok => server.listen(0, '127.0.0.1', ok));
    port = server.address().port;
  });
  after(() => {
    server?.close();
    if (root) rmSync(root, { recursive: true, force: true });
  });

  // A fresh install folder with a state folder under it, like the real layout.
  function fresh(name, { flag = true } = {}) {
    const inst = path.join(root, name);
    const state = path.join(inst, 'tunnel');
    mkdirSync(state, { recursive: true });
    writeFileSync(path.join(inst, 'sentinel.txt'), 'old');
    writeFileSync(path.join(state, 'token.dpapi'), 'TOKEN-BYTES');
    writeFileSync(
      path.join(state, 'tunnel.json'),
      JSON.stringify({ host: 'mcp.example.com', port: 31999 })
    );
    if (flag) writeFileSync(path.join(state, 'autoupdate.on'), 'on');
    return { inst, state };
  }

  function run({ inst, state }, extra = [], env = {}, installed = '0.29.0') {
    return new Promise(resolve => {
      const p = spawn(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-File',
          script,
          '-Action',
          'Check',
          '-StateDir',
          state,
          '-InstallDir',
          inst,
          '-ReleaseBase',
          `http://127.0.0.1:${port}`,
          '-InstalledVersion',
          installed,
          '-PiVersion',
          '0.29.1',
          ...extra,
        ],
        { env: { ...process.env, ...env }, windowsHide: true }
      );
      let out = '';
      p.stdout.on('data', d => (out += d));
      p.stderr.on('data', d => (out += d));
      p.on('close', code => resolve({ code, out }));
    });
  }
  const status = ({ state }) =>
    JSON.parse(readFileSync(path.join(state, 'update-status.json'), 'utf8').replace(/^\uFEFF/, ''));
  const goodSums = () =>
    `${createHash('sha256').update(exeBytes).digest('hex')}  FoundryMCPServer-Setup-v0.29.1.exe\n`;

  test('off by default: no flag, no log, nothing run', async () => {
    const d = fresh('off', { flag: false });
    const r = await run(d);
    assert.equal(r.code, 0);
    assert.ok(!existsSync(path.join(d.state, 'update.log')));
    assert.ok(!existsSync(path.join(d.inst, 'args.txt')));
  });

  test('already current: nothing downloaded', async () => {
    const d = fresh('current');
    const r = await run(d, [], {}, '0.29.1');
    assert.equal(r.code, 0);
    assert.equal(status(d).result, 'current');
    assert.ok(!existsSync(path.join(d.inst, 'args.txt')));
  });

  const waitArgs = ['-ClaudeProcess', 'FakeClaudeDesktop', '-PollSeconds', '1'];
  const sleep = ms => new Promise(ok => setTimeout(ok, ms));
  async function start(exe) {
    const p = spawn(exe, [], { windowsHide: true, stdio: 'ignore' });
    await new Promise((ok, bad) => p.once('spawn', ok).once('error', bad));
    return async () => {
      if (p.exitCode !== null || p.signalCode !== null) return;
      const gone = new Promise(ok => p.once('exit', ok));
      p.kill();
      await gone;
    };
  }
  async function untilWaiting(d) {
    for (let i = 0; i < 300; i++) {
      try {
        if (status(d).result === 'waiting') return;
      } catch {
        // not written yet, or half written
      }
      await sleep(100);
    }
    assert.fail('the updater never said it is waiting');
  }

  test('Claude Desktop running: waits, then installs once it closes', async () => {
    const d = fresh('running');
    sumsLine = goodSums();
    const stop = await start(idleExe);
    try {
      const done = run(d, waitArgs);
      await untilWaiting(d);
      await sleep(2500); // a few looks later still nothing installed
      assert.ok(!existsSync(path.join(d.inst, 'args.txt')));
      await stop();
      const r = await done;
      assert.equal(r.code, 0, r.out);
      assert.equal(status(d).result, 'updated');
      assert.ok(existsSync(path.join(d.inst, 'args.txt')));
      assert.ok(!existsSync(path.join(d.state, 'download')), 'the download is cleaned up');
      assert.equal(readFileSync(path.join(d.state, 'token.dpapi'), 'utf8'), 'TOKEN-BYTES');
    } finally {
      await stop();
    }
  });

  test('a connector still on the installed node.exe is waited for too', async () => {
    const d = fresh('connector');
    sumsLine = goodSums();
    const node = path.join(d.inst, 'node.exe');
    copyFileSync(idleExe, node);
    const stop = await start(node);
    try {
      const done = run(d, ['-ClaudeProcess', 'NoSuchProcessXyz', '-PollSeconds', '1']);
      await untilWaiting(d);
      assert.ok(!existsSync(path.join(d.inst, 'args.txt')));
      await stop();
      assert.equal((await done).code, 0);
      assert.equal(status(d).result, 'updated');
    } finally {
      await stop();
    }
  });

  test('switched off while waiting: stops, nothing installed', async () => {
    const d = fresh('off-while-waiting');
    sumsLine = goodSums();
    const stop = await start(idleExe);
    try {
      const done = run(d, waitArgs);
      await untilWaiting(d);
      rmSync(path.join(d.state, 'autoupdate.on'));
      assert.equal((await done).code, 0);
      assert.equal(status(d).result, 'skipped', 'no stale "waiting"');
      assert.ok(!existsSync(path.join(d.inst, 'args.txt')));
    } finally {
      await stop();
    }
  });

  // Holds the mutex a running setup or uninstall holds.
  async function holdSetup() {
    const p = spawn(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        "$m = New-Object System.Threading.Mutex($false, 'Local\\FoundryAiToolClientSetup'); 'held'; Start-Sleep 60; $m.Dispose()",
      ],
      { windowsHide: true }
    );
    await new Promise((ok, bad) => p.stdout.once('data', ok) && p.once('error', bad));
    return async () => {
      if (p.exitCode !== null || p.signalCode !== null) return;
      const gone = new Promise(ok => p.once('exit', ok));
      p.kill();
      await gone;
    };
  }

  test('a setup started by hand is waited for; an address it changed is not written back', async () => {
    const d = fresh('setup-running');
    sumsLine = goodSums();
    const stop = await holdSetup();
    try {
      const done = run(d, ['-ClaudeProcess', 'NoSuchProcessXyz', '-PollSeconds', '1']);
      await untilWaiting(d);
      writeFileSync(
        path.join(d.state, 'tunnel.json'),
        JSON.stringify({ host: 'new.example.com', port: 31999 })
      );
      await stop();
      assert.equal((await done).code, 0);
      assert.equal(status(d).result, 'skipped');
      assert.ok(!existsSync(path.join(d.inst, 'args.txt')));
    } finally {
      await stop();
    }
  });

  test('uninstalled while waiting: stops, writes nothing', async () => {
    const d = fresh('uninstalled');
    sumsLine = goodSums();
    const stop = await holdSetup();
    try {
      const done = run(d, ['-ClaudeProcess', 'NoSuchProcessXyz', '-PollSeconds', '1']);
      await untilWaiting(d);
      rmSync(d.state, { recursive: true, force: true });
      await stop();
      assert.equal((await done).code, 0);
      assert.ok(!existsSync(d.state), 'the state folder stays gone');
      assert.ok(!existsSync(path.join(d.inst, 'args.txt')));
    } finally {
      await stop();
    }
  });

  for (const code of ['5', '6']) {
    test(`installer exit ${code} (nothing changed): tries again`, async () => {
      const d = fresh(`busy-${code}`);
      sumsLine = goodSums();
      const args = ['-ClaudeProcess', 'NoSuchProcessXyz', '-PollSeconds', '1'];
      const r = await run(d, args, { FAKE_BUSY_ONCE: code });
      assert.equal(r.code, 0, r.out);
      assert.equal(status(d).result, 'updated');
      assert.ok(existsSync(path.join(d.inst, 'busy.txt')));
      assert.ok(existsSync(path.join(d.inst, 'args.txt')));
    });
  }

  test('installer exit 3 (Claude Desktop opened meanwhile): installed, not rolled back', async () => {
    const d = fresh('exit3');
    sumsLine = goodSums();
    const r = await run(d, ['-ClaudeProcess', 'NoSuchProcessXyz'], { FAKE_EXIT: '3' });
    assert.equal(r.code, 0, r.out);
    assert.equal(status(d).result, 'updated');
    assert.equal(readFileSync(path.join(d.inst, 'sentinel.txt'), 'utf8'), 'new');
  });

  test('a rollback goes on past a file in use, and says so', async () => {
    const d = fresh('restore-locked');
    sumsLine = goodSums();
    const locked = path.join(d.inst, 'a-locked.exe'); // sorts before sentinel.txt
    copyFileSync(idleExe, locked);
    const stop = await start(locked);
    try {
      const r = await run(d, ['-ClaudeProcess', 'NoSuchProcessXyz'], { FAKE_EXIT: '1' });
      assert.equal(r.code, 1);
      assert.match(status(d).detail, /1 old files could not be put back/);
      assert.equal(readFileSync(path.join(d.inst, 'sentinel.txt'), 'utf8'), 'old');
    } finally {
      await stop();
    }
  });

  test('a download changed while waiting is never run', async () => {
    const d = fresh('changed-while-waiting');
    sumsLine = goodSums();
    const stop = await start(idleExe);
    try {
      const done = run(d, waitArgs);
      await untilWaiting(d);
      writeFileSync(
        path.join(d.state, 'download', 'FoundryMCPServer-Setup-v0.29.1.exe'),
        'something else'
      );
      await stop();
      assert.equal((await done).code, 1);
      assert.equal(status(d).result, 'failed');
      assert.ok(!existsSync(path.join(d.inst, 'args.txt')));
    } finally {
      await stop();
    }
  });

  test('beside a waiting run: a second automatic run ends, a manual run still works', async () => {
    const d = fresh('manual-beside');
    sumsLine = goodSums();
    const stop = await start(idleExe);
    try {
      const waiting = run(d, waitArgs);
      await untilWaiting(d);
      assert.equal((await run(d, waitArgs)).code, 0);
      assert.ok(!existsSync(path.join(d.inst, 'args.txt')));
      const r = await run(d, ['-ClaudeProcess', 'NoSuchProcessXyz', '-Now']);
      assert.equal(r.code, 0, r.out);
      assert.equal(status(d).result, 'updated');
      rmSync(path.join(d.state, 'autoupdate.on'));
      assert.equal((await waiting).code, 0);
    } finally {
      await stop();
    }
  });

  test('-Now with Claude Desktop running: skipped at once', async () => {
    const d = fresh('now-running');
    const stop = await start(idleExe);
    try {
      const r = await run(d, [...waitArgs, '-Now']);
      assert.equal(r.code, 0);
      assert.equal(status(d).result, 'skipped');
      assert.ok(!existsSync(path.join(d.inst, 'args.txt')));
    } finally {
      await stop();
    }
  });

  test('no tunnel.json and no direct.json: skipped, nothing downloaded', async () => {
    const d = fresh('noconfig');
    rmSync(path.join(d.state, 'tunnel.json'));
    sumsLine = goodSums();
    const r = await run(d, ['-ClaudeProcess', 'NoSuchProcessXyz']);
    assert.equal(r.code, 0, r.out);
    assert.equal(status(d).result, 'skipped');
    assert.ok(!existsSync(path.join(d.inst, 'args.txt')));
  });

  test('wrong checksum: failed, installer never runs', async () => {
    const d = fresh('badsum');
    sumsLine = `${'0'.repeat(64)}  FoundryMCPServer-Setup-v0.29.1.exe\n`;
    const r = await run(d, ['-ClaudeProcess', 'NoSuchProcessXyz']);
    assert.equal(r.code, 1);
    assert.equal(status(d).result, 'failed');
    assert.ok(!existsSync(path.join(d.inst, 'args.txt')));
    assert.equal(readFileSync(path.join(d.inst, 'sentinel.txt'), 'utf8'), 'old');
    // The next hourly run does not download the same bad release again.
    const again = await run(d, ['-ClaudeProcess', 'NoSuchProcessXyz']);
    assert.equal(again.code, 0, again.out);
    assert.equal(status(d).result, 'failed');
  });

  test('a download that fails is tried again the next run', async () => {
    const d = fresh('no-download');
    const args = ['-ClaudeProcess', 'NoSuchProcessXyz'];
    sumsLine = goodSums();
    down = true;
    try {
      assert.equal((await run(d, args)).code, 1);
    } finally {
      down = false;
    }
    assert.equal((await run(d, args)).code, 0);
    assert.equal(status(d).result, 'updated');
  });

  test('good checksum: installer runs silently with tunnel and port, token untouched', async () => {
    const d = fresh('ok');
    sumsLine = goodSums();
    const r = await run(d, ['-ClaudeProcess', 'NoSuchProcessXyz']);
    assert.equal(r.code, 0, r.out);
    assert.equal(status(d).result, 'updated');
    const args = readFileSync(path.join(d.inst, 'args.txt'), 'utf8');
    assert.match(args, /^\/S \/TUNNEL=mcp\.example\.com \/PORT=31999 \/D=/);
    assert.ok(!/TOKEN/i.test(args), 'no token argument');
    assert.equal(readFileSync(path.join(d.state, 'token.dpapi'), 'utf8'), 'TOKEN-BYTES');
  });

  test('installer fails: the old files are put back', async () => {
    const d = fresh('restore');
    sumsLine = goodSums();
    const r = await run(d, ['-ClaudeProcess', 'NoSuchProcessXyz'], { FAKE_EXIT: '1' });
    assert.equal(r.code, 1);
    assert.equal(status(d).result, 'failed');
    assert.match(
      status(d).detail,
      /code 1; the old files were put back/,
      'the rollback ran to its end'
    );
    assert.equal(readFileSync(path.join(d.inst, 'sentinel.txt'), 'utf8'), 'old');
    assert.equal(readFileSync(path.join(d.state, 'token.dpapi'), 'utf8'), 'TOKEN-BYTES');
  });

  // A direct install: no tunnel.json, a direct.json instead, and the table answered over TCP.
  function freshDirect(name, ctlPort, { flag = true } = {}) {
    const inst = path.join(root, name);
    const state = path.join(inst, 'update');
    mkdirSync(state, { recursive: true });
    writeFileSync(path.join(inst, 'sentinel.txt'), 'old');
    writeFileSync(
      path.join(state, 'direct.json'),
      JSON.stringify({ host: '127.0.0.1', port: ctlPort })
    );
    if (flag) writeFileSync(path.join(state, 'autoupdate.on'), 'on');
    return { inst, state };
  }
  // Same as run(), but without the -PiVersion hook, so the version is read from the control port.
  function runDirect({ inst, state }, extra = [], proc = 'NoSuchProcessXyz') {
    return new Promise(resolve => {
      const p = spawn(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-File',
          script,
          '-Action',
          'Check',
          '-StateDir',
          state,
          '-InstallDir',
          inst,
          '-ReleaseBase',
          `http://127.0.0.1:${port}`,
          '-InstalledVersion',
          '0.29.0',
          '-ClaudeProcess',
          proc,
          ...extra,
        ],
        { windowsHide: true }
      );
      let out = '';
      p.stdout.on('data', d => (out += d));
      p.stderr.on('data', d => (out += d));
      p.on('close', code => resolve({ code, out }));
    });
  }
  async function withControl(fn, version = () => '0.29.1') {
    const requests = [];
    const srv = net.createServer(sock => {
      sock.on('data', d => {
        for (const line of d.toString().split('\n').filter(Boolean)) {
          requests.push(JSON.parse(line).method);
          sock.write(JSON.stringify({ id: 'upd', result: { current: version() } }) + '\n');
        }
      });
    });
    await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
    try {
      return await fn(srv.address().port, requests);
    } finally {
      srv.close();
    }
  }

  test('direct install: reads the version from the configured host, installs with /HOST= /PORT=', async () => {
    sumsLine = goodSums();
    await withControl(async (ctl, requests) => {
      const d = freshDirect('direct-ok', ctl);
      const r = await runDirect(d);
      assert.equal(r.code, 0, r.out);
      assert.equal(status(d).result, 'updated');
      assert.deepEqual(requests, ['wrapper_status'], 'only the read-only status request');
      const args = readFileSync(path.join(d.inst, 'args.txt'), 'utf8');
      assert.match(args, new RegExp(`^/S /HOST=127\\.0\\.0\\.1 /PORT=${ctl} /D=`));
    });
  });

  test('direct install: asks the table again while it waits, and stops waiting for a version it already has', async () => {
    sumsLine = goodSums();
    let current = '0.29.1';
    const stop = await start(idleExe);
    try {
      await withControl(
        async (ctl, requests) => {
          const d = freshDirect('direct-running', ctl);
          const done = runDirect(
            d,
            ['-PollSeconds', '1', '-RecheckSeconds', '1'],
            'FakeClaudeDesktop'
          );
          await untilWaiting(d);
          current = '0.29.0'; // the table went back to the installed version
          const seen = requests.length;
          for (let i = 0; i < 200 && requests.length < seen + 2; i++) await sleep(100);
          assert.ok(requests.length >= seen + 2, 'asked again');
          await stop();
          assert.equal((await done).code, 0);
          assert.equal(status(d).result, 'current');
          assert.ok(!existsSync(path.join(d.inst, 'args.txt')));
        },
        () => current
      );
    } finally {
      await stop();
    }
  });

  test('direct install: the table does not answer: skipped, nothing installed', async () => {
    const d = freshDirect('direct-silent', 1); // port 1: nothing listens
    const r = await runDirect(d, ['-ReadAttempts', '1']);
    assert.equal(r.code, 0);
    assert.ok(!existsSync(path.join(d.inst, 'args.txt')));
  });

  test('direct install: bad checksum fails and rolls nothing in; failed installer restores', async () => {
    await withControl(async ctl => {
      const bad = freshDirect('direct-badsum', ctl);
      sumsLine = `${'0'.repeat(64)}  FoundryMCPServer-Setup-v0.29.1.exe\n`;
      assert.equal((await runDirect(bad)).code, 1);
      assert.ok(!existsSync(path.join(bad.inst, 'args.txt')));
      const rb = freshDirect('direct-restore', ctl);
      sumsLine = goodSums();
      const r = await new Promise(resolve => {
        const p = spawn(
          'powershell.exe',
          [
            '-NoProfile',
            '-NonInteractive',
            '-ExecutionPolicy',
            'Bypass',
            '-File',
            script,
            '-Action',
            'Check',
            '-StateDir',
            rb.state,
            '-InstallDir',
            rb.inst,
            '-ReleaseBase',
            `http://127.0.0.1:${port}`,
            '-InstalledVersion',
            '0.29.0',
            '-ClaudeProcess',
            'NoSuchProcessXyz',
          ],
          { env: { ...process.env, FAKE_EXIT: '1' }, windowsHide: true }
        );
        p.on('close', code => resolve({ code }));
      });
      assert.equal(r.code, 1);
      assert.equal(readFileSync(path.join(rb.inst, 'sentinel.txt'), 'utf8'), 'old');
    });
  });

  test('-Now runs although auto-update is off; without it an off install does nothing', async () => {
    sumsLine = goodSums();
    await withControl(async ctl => {
      const off = freshDirect('direct-off', ctl, { flag: false });
      assert.equal((await runDirect(off)).code, 0);
      assert.ok(!existsSync(path.join(off.inst, 'args.txt')));
      const now = freshDirect('direct-now', ctl, { flag: false });
      assert.equal((await runDirect(now, ['-Now'])).code, 0);
      assert.equal(status(now).result, 'updated');
    });
  });

  test('Install: on by default the first time, keeps an earlier off, -NoEnable switches off, bad host refused', () => {
    const inst = path.join(root, 'install-action');
    const state = path.join(inst, 'update');
    mkdirSync(inst, { recursive: true });
    const ps = args =>
      spawnSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-File',
          script,
          '-Action',
          'Install',
          '-StateDir',
          state,
          '-NoTask',
          ...args,
        ],
        { encoding: 'utf8', windowsHide: true }
      );
    const flag = path.join(state, 'autoupdate.on');
    assert.equal(ps(['-ControlHost', '100.64.0.7', '-ControlPort', '31414']).status, 0);
    assert.ok(existsSync(flag), 'first install is on');
    const direct = readFileSync(path.join(state, 'direct.json'), 'utf8');
    assert.deepEqual(JSON.parse(direct.slice(direct.indexOf('{'))), {
      host: '100.64.0.7',
      port: 31414,
    });
    rmSync(flag); // the user switched it off
    assert.equal(ps(['-ControlHost', 'pi.tail1234.ts.net', '-ControlPort', '31414']).status, 0);
    assert.ok(!existsSync(flag), 'an upgrade keeps the off choice');
    writeFileSync(flag, 'on');
    assert.equal(
      ps(['-ControlHost', '100.64.0.7', '-ControlPort', '31414', '-NoEnable']).status,
      0
    );
    assert.ok(!existsSync(flag), '-NoEnable switches off');
    assert.equal(ps(['-ControlHost', 'bad host";x']).status, 2);
  });

  test('installer failed: automatic runs leave that version alone for a while, -Now and age do not', async () => {
    const d = fresh('failed-hold');
    sumsLine = goodSums();
    const args = ['-ClaudeProcess', 'NoSuchProcessXyz'];
    const ran = () => existsSync(path.join(d.inst, 'args.txt'));
    const marker = path.join(d.state, 'install-failed.json');
    assert.equal((await run(d, args, { FAKE_EXIT: '1' })).code, 1);
    assert.ok(ran() && existsSync(marker));
    rmSync(path.join(d.inst, 'args.txt'));
    assert.equal((await run(d, args)).code, 0);
    assert.ok(!ran(), 'the next hourly run does not repeat it');
    assert.equal(status(d).result, 'failed', 'Status still shows the failure');
    assert.equal((await run(d, [...args, '-Now'], { FAKE_EXIT: '1' })).code, 1);
    assert.ok(ran(), 'a manual run tries at once');
    rmSync(path.join(d.inst, 'args.txt'));
    writeFileSync(marker, JSON.stringify({ version: '0.29.1', at: '2000-01-01T00:00:00' }));
    assert.equal((await run(d, args)).code, 0);
    assert.equal(status(d).result, 'updated');
    assert.ok(ran() && !existsSync(marker), 'success clears the marker');
  });

  // The launcher as installed, with a stand-in updater that only counts its starts and a program
  // that just runs in place of cloudflared.
  test('the tunnel launcher starts the updater at logon and again while it runs, only while switched on', async () => {
    const dir = path.join(root, 'launcher');
    const state = path.join(dir, 'tunnel');
    mkdirSync(state, { recursive: true });
    const launcher = path.join(dir, 'tunnel-client.ps1');
    copyFileSync(path.join(here, 'tunnel-client.ps1'), launcher);
    writeFileSync(
      path.join(dir, 'client-update.ps1'),
      "param($Action, $StateDir)\r\nAdd-Content -LiteralPath (Join-Path $StateDir 'checks.txt') -Value $Action\r\n"
    );
    writeFileSync(
      path.join(state, 'tunnel.json'),
      JSON.stringify({ host: 'mcp.example.com', port: 31998, cloudflared: idleExe })
    );
    const token = spawnSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        "'test-client-id', 'test-client-secret-value' | ForEach-Object { ConvertFrom-SecureString (ConvertTo-SecureString $_ -AsPlainText -Force) }",
      ],
      { encoding: 'utf8', windowsHide: true }
    );
    assert.equal(token.status, 0, token.stderr);
    writeFileSync(path.join(state, 'token.dpapi'), token.stdout);
    const flag = path.join(state, 'autoupdate.on');
    writeFileSync(flag, 'on');
    const checks = path.join(state, 'checks.txt');
    const count = () =>
      existsSync(checks) ? readFileSync(checks, 'utf8').split('\n').filter(Boolean).length : 0;
    const p = spawn(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        launcher,
        '-Action',
        'Run',
        '-StateDir',
        state,
        '-UpdateCheckSeconds',
        '2',
        '-MutexName',
        'Local\\FoundryAiToolTunnelClientTest' + process.pid,
      ],
      { windowsHide: true, stdio: 'ignore' }
    );
    try {
      for (let i = 0; i < 400 && count() < 3; i++) await sleep(100);
      assert.ok(count() >= 3, `started ${count()} times`);
      rmSync(flag);
      // A start already under way may take a while on a slow machine: wait for a quiet stretch.
      let off = count();
      for (let quiet = 0, i = 0; quiet < 60 && i < 400; i++) {
        await sleep(100);
        quiet = count() === off ? quiet + 1 : 0;
        off = count();
      }
      await sleep(5000);
      assert.equal(count(), off, 'nothing starts while switched off');
    } finally {
      spawnSync('taskkill.exe', ['/PID', String(p.pid), '/T', '/F'], { windowsHide: true });
      await sleep(500);
    }
  });

  test('installer exit 4 (bridge did not answer yet) counts as updated, not rolled back', async () => {
    const d = fresh('exit4');
    sumsLine = goodSums();
    const r = await run(d, ['-ClaudeProcess', 'NoSuchProcessXyz'], { FAKE_EXIT: '4' });
    assert.equal(r.code, 0, r.out);
    assert.equal(status(d).result, 'updated');
  });
});
