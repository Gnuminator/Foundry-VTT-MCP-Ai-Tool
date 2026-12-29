// Tests for Plan B (docs/dev/PLAN-B.md): the pure functions of scripts/plan-b/lib.ps1 and
// connectors-lib.ps1 (ports and refusals, the newest-backup choice, version match, the module port
// flag, Foundry's options, the stop and clean decisions, the Claude Desktop connector switch), and
// that every Plan B script parses.
//   node --test scripts/plan-b/plan-b.test.mjs
// Needs PowerShell 7 (pwsh); skipped where it is missing.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { resolveRootPath } from '../data-folder.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
// classic-level from the test server's Foundry, for the case that needs a LevelDB (skipped without it).
const serverLevel = resolveRootPath('C:/FoundryTest/app/node_modules/classic-level');
const pwshProbe = spawnSync('pwsh', ['-NoProfile', '-Command', '$PSVersionTable.PSVersion.Major']);
const hasPwsh = pwshProbe.status === 0 && Number(String(pwshProbe.stdout).trim()) >= 7;

let tmp;
let n = 0;
before(() => {
  tmp = mkdtempSync(path.join(os.tmpdir(), 'plan-b-test-'));
});
after(() => {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
});

/** Runs a PowerShell body with both libraries loaded; the body's last value comes back as JSON. */
function ps(body) {
  const file = path.join(tmp, `case-${++n}.ps1`);
  const lib = path.join(here, 'lib.ps1').replace(/'/g, "''");
  const conn = path.join(here, 'connectors-lib.ps1').replace(/'/g, "''");
  writeFileSync(
    file,
    `$ErrorActionPreference = 'Stop'\n. '${lib}'\n. '${conn}'\n$__r = & {\n${body}\n}\nConvertTo-Json -InputObject $__r -Depth 20 -Compress\n`
  );
  const r = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-File', file], {
    encoding: 'utf8',
  });
  assert.equal(r.status, 0, `pwsh failed:\n${r.stderr}\n${r.stdout}`);
  const out = r.stdout.trim();
  return out ? JSON.parse(out) : null;
}

describe('Plan B', { skip: !hasPwsh && 'PowerShell 7 (pwsh) is not available' }, () => {
  test('portable Node: only node-v folders with node.exe under <root>/node, newest version first', () => {
    const root = path.join(tmp, 'portable-root');
    for (const name of ['node-v24.9.0-win-x64', 'node-v24.22.3-win-x64', 'node-v24.30.0-win-x64']) {
      mkdirSync(path.join(root, 'node', name), { recursive: true });
      writeFileSync(path.join(root, 'node', name, 'node.exe'), '');
    }
    // Not counted: no node.exe, and a folder that is not a Node build.
    mkdirSync(path.join(root, 'node', 'node-v24.40.0-win-x64'), { recursive: true });
    mkdirSync(path.join(root, 'node', 'other'), { recursive: true });
    const r = ps(`
      , @(Get-PlanBPortableNodes ([pscustomobject]@{ Root = '${root.replace(/'/g, "''")}' }) |
        ForEach-Object { Split-Path (Split-Path $_) -Leaf })`);
    assert.deepEqual(r, ['node-v24.30.0-win-x64', 'node-v24.22.3-win-x64', 'node-v24.9.0-win-x64']);
    const none = ps(
      `, @(Get-PlanBPortableNodes ([pscustomobject]@{ Root = '${tmp.replace(/'/g, "''")}' }))`
    );
    assert.deepEqual(none, []);
  });

  test('every Plan B script parses', () => {
    const files = readdirSync(here).filter(f => f.endsWith('.ps1'));
    assert.ok(files.length >= 8, `expected the Plan B scripts, found ${files.join(', ')}`);
    const list = files.map(f => `'${path.join(here, f).replace(/'/g, "''")}'`).join(',');
    const errors = ps(`
      $bad = @()
      foreach ($f in @(${list})) {
        $tokens = $null; $errs = $null
        [System.Management.Automation.Language.Parser]::ParseFile($f, [ref]$tokens, [ref]$errs) | Out-Null
        foreach ($e in @($errs)) { if ($e) { $bad += "$(Split-Path $f -Leaf): $($e.Message)" } }
      }
      , $bad`);
    assert.deepEqual(errors, []);
  });

  test('ports: rehearsal stays off every port another part of this PC uses; game night is the Pi set', () => {
    const r = ps(`
      $none = { param($p) $false }
      @{
        rehearsal = Get-PlanBPorts
        game = Get-PlanBPorts -GameNight
        rehearsalOk = Get-PortProblems (Get-PlanBPorts) -IsOpen $none
        gameOk = Get-PortProblems (Get-PlanBPorts -GameNight) -GameNight -IsOpen $none
        liveWithoutGameNight = Get-PortProblems (Get-PlanBPorts -GameNight) -IsOpen $none
        testServer = Get-PortProblems ([ordered]@{ Foundry = 30001; Control = 31614; Link = 31615; Dashboard = 3100 }) -IsOpen $none
        taken = Get-PortProblems (Get-PlanBPorts) -IsOpen { param($p) $p -eq 31614 }
        dup = Get-PortProblems ([ordered]@{ Foundry = 30100; Control = 30100; Link = 31615; Dashboard = 3300 }) -IsOpen $none
      }`);
    assert.deepEqual(r.rehearsal, { Foundry: 30100, Control: 31614, Link: 31615, Dashboard: 3300 });
    assert.deepEqual(r.game, { Foundry: 30000, Control: 31414, Link: 31415, Dashboard: 3000 });
    assert.deepEqual(r.rehearsalOk, []);
    assert.deepEqual(r.gameOk, []);
    assert.equal(
      r.liveWithoutGameNight.length,
      2,
      'control and link are live ports outside game night'
    );
    assert.match(r.liveWithoutGameNight[0], /live bridge/);
    assert.equal(r.testServer.length, 2);
    assert.match(r.testServer.join('\n'), /test server's Foundry/);
    assert.match(r.testServer.join('\n'), /test dashboard/);
    assert.equal(r.taken.length, 1);
    assert.match(r.taken[0], /Control port 31614 is in use/);
    assert.match(r.dup.join('\n'), /must all differ/);
  });

  test('newest backup: the newest snapshot that holds Foundry, or the one asked for', () => {
    const snaps = [
      {
        id: 'aaaa1111ffff',
        short_id: 'aaaa1111',
        time: '2026-10-08T04:30:07.1+02:00',
        paths: ['/etc/foundry-ai-tool', '/var/lib/foundry', '/var/lib/foundry-ai-tool'],
      },
      {
        id: 'bbbb2222ffff',
        short_id: 'bbbb2222',
        time: '2026-10-09T04:30:07.1+02:00',
        paths: ['/etc/foundry-ai-tool', '/var/lib/foundry', '/var/lib/foundry-ai-tool'],
      },
      // Newer, but without Foundry's data (a one-off backup of something else).
      {
        id: 'cccc3333ffff',
        short_id: 'cccc3333',
        time: '2026-10-09T10:00:00Z',
        paths: ['/etc/foundry-ai-tool'],
      },
      // The same instant as bbbb in another offset, but earlier: 02:00Z < 02:30Z.
      {
        id: 'dddd4444ffff',
        short_id: 'dddd4444',
        time: '2026-10-09T02:00:00Z',
        paths: ['/var/lib/foundry'],
      },
    ];
    const json = JSON.stringify(snaps).replace(/'/g, "''");
    const r = ps(`
      $s = '${json}' | ConvertFrom-Json
      @{
        latest = (Select-PlanBSnapshot $s).short_id
        short = (Select-PlanBSnapshot $s 'aaaa1111').short_id
        prefix = (Select-PlanBSnapshot $s 'aaaa11').short_id
        notFoundry = $null -eq (Select-PlanBSnapshot $s 'cccc3333')
        none = $null -eq (Select-PlanBSnapshot @() 'latest')
      }`);
    assert.deepEqual(r, {
      latest: 'bbbb2222',
      short: 'aaaa1111',
      prefix: 'aaaa1111',
      notFoundry: true,
      none: true,
    });
  });

  test('the scenes extract restores one world scenes database only', () => {
    const r = ps(`Get-PlanBSceneInclude 'curse-of-strahd'`);
    assert.equal(r, '/var/lib/foundry/Data/worlds/curse-of-strahd/data/scenes');
  });

  test('the scenes extract folder stays out of Plan B, the test server and the restic repo', () => {
    const r = ps(`
      $repo = Join-Path ([System.IO.Path]::GetTempPath()) 'restic-repo'
      $inPlanB = Test-PlanBSceneOut (Join-Path $PlanBDefaults.Root 'scenes') $repo
      @{
        planB = $inPlanB.Ok
        repo = (Test-PlanBSceneOut (Join-Path $repo 'x') $repo).Ok
        pointsAtPlanB = [bool]($inPlanB.Message -match 'default')
      }`);
    assert.deepEqual(r, { planB: false, repo: false, pointsAtPlanB: false });
  });

  test('Foundry version must match the world exactly (no migration the Pi could not undo)', () => {
    const r = ps(`
      @{
        build = Get-FoundryBuild '{"name":"foundryvtt","version":"14.368.0"}'
        same = (Test-WorldVersion '14.368' '14.368').Ok
        sameLong = (Test-WorldVersion '14.368' '14.368.0').Ok
        newer = Test-WorldVersion '14.370' '14.368'
        older = (Test-WorldVersion '14.360' '14.368').Ok
        noApp = Test-WorldVersion $null '14.368'
        noCore = (Test-WorldVersion '14.368' '').Ok
      }`);
    assert.equal(r.build, '14.368');
    assert.equal(r.same, true);
    assert.equal(r.sameLong, true);
    assert.equal(r.newer.Ok, false);
    assert.match(r.newer.Message, /FoundryVTT-Node-14\.368/);
    assert.equal(r.older, false);
    assert.equal(r.noApp.Ok, false);
    assert.match(r.noApp.Message, /restore\.ps1/);
    assert.equal(r.noCore, false);
  });

  test('unpacking Foundry tolerates the node_modules/.bin links tar.exe cannot make, nothing else', () => {
    const r = ps(`
      # pwsh 7.4+: a failing native command may throw when this is on; the unpack must not
      $PSNativeCommandUseErrorActionPreference = $true
      $bin = @(
        "tar.exe: node_modules/.bin/semver: Can't create 'node_modules/.bin/semver': Invalid argument",
        "tar.exe: resources\\\\app\\\\node_modules\\\\.bin\\\\mime: Can't create 'x': Invalid argument",
        ''
      )
      @{
        clean = (Test-FoundryUnpack 0 @()).Ok
        bin = Test-FoundryUnpack 1 $bin
        mixed = Test-FoundryUnpack 1 ($bin + "tar.exe: main.mjs: Can't create 'main.mjs': No space left on device")
        summary = (Test-FoundryUnpack 1 ($bin + 'tar.exe: Error exit delayed from previous errors.')).Ok
        summaryAlone = (Test-FoundryUnpack 1 @('tar.exe: Error exit delayed from previous errors.')).Ok
        fake = Invoke-FoundryUnpack 'pwsh' @('-NoProfile', '-Command', '[Console]::Error.WriteLine("tar.exe: node_modules/.bin/x: Cannot create symlink: Invalid argument"); exit 1')
        fakeOther = (Invoke-FoundryUnpack 'pwsh' @('-NoProfile', '-Command', '[Console]::Error.WriteLine("tar.exe: a.txt: Disk full"); exit 1')).Ok
        noText = (Test-FoundryUnpack 1 @()).Ok
        lookalike = (Test-FoundryUnpack 1 @("tar.exe: node_modules/.binary/x: Can't create")).Ok
        binOther = (Test-FoundryUnpack 1 @("tar.exe: node_modules/.bin/x: No space left on device")).Ok
        summaryOnly = Test-FoundryUnpack 1 @('tar.exe: Error exit delayed from previous errors.')
        loud = Test-FoundryUnpack 0 @('tar.exe: something odd', '')
        stale = (Invoke-FoundryUnpack 'pwsh' @('-NoProfile', '-Command', 'exit 0')).Ok
        missing = (Invoke-FoundryUnpack 'no-such-program-planb' @('-x')).Ok
      }`);
    assert.equal(r.clean, true);
    assert.equal(r.bin.Ok, true);
    assert.equal(r.bin.Skipped, 2);
    assert.equal(r.mixed.Ok, false);
    assert.match(r.mixed.Message, /No space left/);
    assert.equal(r.summary, true);
    assert.equal(r.summaryAlone, false);
    assert.equal(r.fake.Ok, true);
    assert.equal(r.fake.Skipped, 1);
    assert.equal(r.fakeOther, false);
    assert.equal(r.noText, false);
    assert.equal(r.lookalike, false);
    assert.equal(
      r.binOther,
      false,
      'a .bin line is only tolerated when the link could not be created'
    );
    assert.match(r.summaryOnly.Message, /Error exit delayed from previous errors/);
    assert.equal(r.loud.Ok, true);
    assert.match(r.loud.Warning, /exited 0.*something odd/);
    assert.equal(r.stale, true);
    assert.equal(r.missing, false, 'a program that did not start is a failure');
  });

  test('restore.ps1 unpacks Foundry into app.new, checks it, then renames', () => {
    const text = readFileSync(path.join(here, 'restore.ps1'), 'utf8');
    const unpack = text.indexOf("Invoke-FoundryUnpack $tar @('-xf', $FoundryZip, '-C', $newApp)");
    const swap = text.indexOf('Install-AppFolder $newApp $L.AppDir $old');
    assert.ok(
      unpack > 0 && swap > unpack,
      'unpack, then swap (old app aside, then rename) through Install-AppFolder'
    );
    assert.doesNotMatch(text, /'-C', \$L\.AppDir/);
  });

  test('Install-AppFolder: a failing final rename says which folder is where, per case', () => {
    const root = path.join(tmp, `swap-${++n}`).replace(/\\/g, '/');
    const r = ps(`
      $root = '${root}'
      $script:mode = ''; $script:calls = 0
      # The real move, except that the second move (new app into place) fails, and in the 'inplace' case something
      # appears in the app folder meanwhile; in the 'stuck' case the third move (the old app back) fails too.
      function Move-WithRetry($From, $To, $Tries = 3, $PauseSeconds = 2) {
        $script:calls++
        if ($script:mode -eq 'inplace' -and $script:calls -eq 2) { New-Item -ItemType Directory -Force -Path $To | Out-Null; return 'locked' }
        if ($script:mode -eq 'stuck' -and $script:calls -eq 2) { return 'locked' }
        if ($script:mode -eq 'stuck' -and $script:calls -eq 3) { return 'denied' }
        try { Move-Item -LiteralPath $From -Destination $To -ErrorAction Stop; return $null } catch { return $_.Exception.Message }
      }
      function Case($name, [bool]$hadApp, [bool]$newExists, [bool]$oldExists, [string]$mode = '') {
        $script:mode = $mode; $script:calls = 0
        $d = Join-Path $root $name
        New-Item -ItemType Directory -Force -Path $d | Out-Null
        $app = Join-Path $d 'app'; $new = Join-Path $d 'app.new'; $old = Join-Path $d 'app-old'
        if ($hadApp) { New-Item -ItemType Directory -Force -Path $app | Out-Null }
        if ($newExists) { New-Item -ItemType Directory -Force -Path $new | Out-Null }
        if ($oldExists) { New-Item -ItemType Directory -Force -Path $old | Out-Null }
        $msg = try { Install-AppFolder $new $app $old 0; 'ok' } catch { $_.Exception.Message }
        @{ msg = $msg; app = (Test-Path -LiteralPath $app); old = (Test-Path -LiteralPath $old); new = (Test-Path -LiteralPath $new) }
      }
      @{
        ok = Case 'ok' $true $true $false
        nothing_before = Case 'nothing' $false $false $false
        back = Case 'back' $true $false $false
        inplace = Case 'inplace' $true $true $false 'inplace'
        stuck = Case 'stuck' $true $true $false 'stuck'
      }`);
    assert.equal(r.ok.msg, 'ok');
    assert.match(r.nothing_before.msg, /there was no app folder before, so .*app does not exist/);
    assert.equal(r.nothing_before.app, false);
    assert.match(
      r.back.msg,
      /could not move the new app folder into place.*the old app folder is back/
    );
    assert.match(r.back.msg, /the unpacked new one is in .*app\.new/);
    // the folders really are where the message says: the old app is back, nothing is left at app-old or app.new
    assert.equal(r.back.app, true);
    assert.equal(r.back.old, false);
    assert.equal(r.back.new, false);
    // something sits in the app folder: the old app stays aside in app-old, the unpacked new one stays in app.new
    assert.match(r.inplace.msg, /something is in .*app now and the old app folder is in .*app-old/);
    assert.deepEqual([r.inplace.app, r.inplace.old, r.inplace.new], [true, true, true]);
    // the old app could not be moved back: it stays in app-old and the message says so
    assert.match(
      r.stuck.msg,
      /the old app folder could not be moved back \(denied\) and is in .*app-old/
    );
    assert.deepEqual([r.stuck.app, r.stuck.old, r.stuck.new], [false, true, true]);
  });

  test('restore.ps1 swaps the app through Install-AppFolder, which retries and names every folder', () => {
    const lib = readFileSync(path.join(here, 'lib.ps1'), 'utf8');
    assert.match(lib, /function Move-WithRetry/);
    assert.match(lib, /something is in \$AppDir now and the old app folder is in \$Old/);
    assert.match(lib, /the unpacked new one is in \$NewApp/);
  });

  test('module port flag: set for a rehearsal, removed for game night, other flags kept', () => {
    const r = ps(`
      $plain = '{"id":"foundry-mcp-bridge","version":"0.21.0"}'
      $other = '{"id":"foundry-mcp-bridge","flags":{"foundry-mcp-bridge":{"defaultServerPort":31515,"keep":1},"x":{"y":2}}}'
      @{
        set = Set-ModulePortFlag $plain 31615 | ConvertFrom-Json
        cleared = Set-ModulePortFlag (Set-ModulePortFlag $plain 31615) $null | ConvertFrom-Json
        keep = Set-ModulePortFlag $other $null | ConvertFrom-Json
      }`);
    assert.equal(r.set.flags['foundry-mcp-bridge'].defaultServerPort, 31615);
    assert.equal(r.set.version, '0.21.0');
    assert.equal(r.cleared.flags, undefined, 'an empty flags object is removed');
    assert.deepEqual(r.keep.flags, { 'foundry-mcp-bridge': { keep: 1 }, x: { y: 2 } });
  });

  test("Foundry's options: port and no UPnP; the public name sets the proxy options; other options kept", () => {
    const r = ps(`
      $old = '{"port":30001,"cssTheme":"dark","upnp":true,"hostname":"play.example.com","proxySSL":true,"proxyPort":443}'
      @{
        tunnel = Update-FoundryOptions '' 30000 'C:/FoundryPlanB/data' 'plan-b.example.com' | ConvertFrom-Json
        local = Update-FoundryOptions $old 30100 'C:/FoundryPlanB/data' '' | ConvertFrom-Json
      }`);
    assert.deepEqual(
      {
        port: r.tunnel.port,
        upnp: r.tunnel.upnp,
        hostname: r.tunnel.hostname,
        proxySSL: r.tunnel.proxySSL,
        proxyPort: r.tunnel.proxyPort,
      },
      { port: 30000, upnp: false, hostname: 'plan-b.example.com', proxySSL: true, proxyPort: 443 }
    );
    assert.equal(r.local.port, 30100);
    assert.equal(r.local.cssTheme, 'dark');
    assert.equal(r.local.hostname, null);
    assert.equal(r.local.proxySSL, false);
    assert.equal(r.local.dataPath, 'C:/FoundryPlanB/data');
  });

  test('root folders: C:\\<name> without a data folder, the data folder once the folder is there', () => {
    const r = ps(`
      $d = Join-Path ([IO.Path]::GetTempPath()) ('rootf-' + [guid]::NewGuid().ToString('N'))
      New-Item -ItemType Directory -Path (Join-Path $d 'FoundryPlanB') | Out-Null
      try {
        $env:FVTT_DATA_DIR = ''
        $none = Resolve-RootPath 'C:\\FoundryPlanB\\data'
        $env:FVTT_DATA_DIR = $d
        $moved = Resolve-RootPath 'C:\\FoundryPlanB\\data'
        $other = Resolve-RootPath 'C:\\Tools\\app'
        # A data folder on a drive that is not there must not throw (an unplugged drive on game night).
        $env:FVTT_DATA_DIR = 'Q:\\nodrive\\data'
        $missing = Resolve-RootPath 'C:\\FoundryPlanB\\data'
        # A relative value is ignored.
        $env:FVTT_DATA_DIR = 'relative\\data'
        $relative = Resolve-RootPath 'C:\\FoundryPlanB\\data'
        # C:data (drive-relative) is ignored too, as Node's isAbsolute does.
        $env:FVTT_DATA_DIR = 'C:data'
        $driveRelative = Resolve-RootPath 'C:\\FoundryPlanB\\data'
        @{
          driveRelative = $driveRelative
          none = $none; moved = $moved; other = $other; missing = $missing; relative = $relative
          expected = [IO.Path]::Combine($d, 'FoundryPlanB', 'data')
        }
      } finally { $env:FVTT_DATA_DIR = ''; Remove-Item -Recurse -Force $d }`);
    // Linux pwsh joins with a slash: compare with the separator normalised.
    const win = s => s.replace(/\//g, '\\');
    assert.equal(win(r.none), 'C:\\FoundryPlanB\\data');
    assert.equal(r.moved, r.expected);
    assert.equal(r.other, 'C:\\Tools\\app');
    assert.ok(
      [win('C:\\FoundryPlanB\\data'), win('Q:\\nodrive\\data\\FoundryPlanB\\data')].includes(
        win(r.missing)
      ),
      r.missing
    );
    assert.equal(win(r.relative), 'C:\\FoundryPlanB\\data');
    assert.equal(win(r.driveRelative), 'C:\\FoundryPlanB\\data');
  });

  test('env file: comments, quotes and = in values', () => {
    const r = ps(
      `ConvertFrom-EnvText "# a comment\`nASSISTANT_GM_USER=Assistant GM\`n\`nASSISTANT_GM_PASSWORD='a=b c'\`nBAD LINE\`nQ=""x"""`
    );
    assert.deepEqual(r, {
      ASSISTANT_GM_USER: 'Assistant GM',
      ASSISTANT_GM_PASSWORD: 'a=b c',
      Q: 'x',
    });
  });

  test('stop decision: only our recorded process is stopped', () => {
    const marker = 'C:\\FoundryPlanB\\logs\\bridge.out.log';
    const cmd = `cmd.exe /d /s /c ""node.exe" "standalone.js" --port 31614 1>"${marker}" 2>"x" <nul"`;
    const t = '2026-10-09T20:00:00.0000000Z';
    const base = `@{ Exists = $true; StartTime = '${t}'; RecordedStart = '${t}'; CommandLine = '${cmd.replace(/'/g, "''")}'; Marker = '${marker}' }`;
    const r = ps(`
      function With($h, $k, $v) { $c = $h.Clone(); $c[$k] = $v; $c }
      $b = ${base}
      @{
        ours = (Resolve-PlanBStop $b).Action
        gone = (Resolve-PlanBStop (With $b 'Exists' $false)).Action
        reusedTime = (Resolve-PlanBStop (With $b 'StartTime' '2026-10-09T21:00:00Z')).Action
        jitter = (Resolve-PlanBStop (With $b 'StartTime' '2026-10-09T20:00:01Z')).Action
        other = (Resolve-PlanBStop (With $b 'CommandLine' 'C:\\Windows\\notepad.exe')).Action
        noCmd = (Resolve-PlanBStop (With $b 'CommandLine' $null)).Action
        noTime = (Resolve-PlanBStop (With $b 'StartTime' $null)).Action
        caseless = (Resolve-PlanBStop (With $b 'Marker' '${marker.toLowerCase()}')).Action
        # state.json: ConvertFrom-Json turns the recorded ISO text into a DateTime (local text form;
        # with a day-first culture an invariant parse of it swapped day and month).
        roundTrip = & {
          $old = [Globalization.CultureInfo]::CurrentCulture
          try {
            [Globalization.CultureInfo]::CurrentCulture = [Globalization.CultureInfo]::GetCultureInfo('da-DK')
            $rt = ([pscustomobject]@{ started = '${t}' } | ConvertTo-Json | ConvertFrom-Json).started
            (Resolve-PlanBStop (With $b 'RecordedStart' $rt)).Action
          } finally { [Globalization.CultureInfo]::CurrentCulture = $old }
        }
      }`);
    assert.deepEqual(r, {
      ours: 'stop',
      gone: 'gone',
      reusedTime: 'reused',
      jitter: 'stop',
      other: 'reused',
      noCmd: 'unknown',
      noTime: 'unknown',
      caseless: 'stop',
      roundTrip: 'stop',
    });
  });

  test('push-back decision: only a played, stopped copy goes back, with the snapshot time in UTC', () => {
    const r = ps(`
      $json = '{"world":"curse-of-strahd","snapshot":{"id":"abc","time":"2026-10-09T04:30:12.3456789+02:00"},"restoredAt":"2026-10-09T18:00:00+02:00","played":true,"playedAt":"2026-10-09","ports":{"Foundry":30000,"Control":31414}}'
      $played = $json | ConvertFrom-Json
      $rehearsal = ($json -replace '"played":true', '"played":false') | ConvertFrom-Json
      $rehearsalPorts = ($json -replace '"Foundry":30000', '"Foundry":30100') | ConvertFrom-Json
      $noPorts = ($json -replace ',"ports":\\{[^}]*\\}', '') | ConvertFrom-Json
      $noSnap = ($json -replace '"time":"[^"]*"', '"time":null') | ConvertFrom-Json
      $badWorld = ($json -replace 'curse-of-strahd', '../x') | ConvertFrom-Json
      $utc = ($json -replace '\\+02:00"', 'Z"') | ConvertFrom-Json
      @{
        ok = Resolve-PlanBPushBack $played
        utc = (Resolve-PlanBPushBack $utc).BasedOn
        none = Resolve-PlanBPushBack $null
        cleaned = Resolve-PlanBPushBack ([pscustomobject]@{ cleanedAt = 'x'; restoredAt = $null })
        rehearsal = Resolve-PlanBPushBack $rehearsal
        running = Resolve-PlanBPushBack $played -Running @('foundry', 'bridge')
        runningEmpty = (Resolve-PlanBPushBack $played -Running @('')).Ok
        port = (Resolve-PlanBPushBack $rehearsalPorts).FoundryPort
        noPorts = (Resolve-PlanBPushBack $noPorts).FoundryPort
        noSnap = Resolve-PlanBPushBack $noSnap
        badWorld = (Resolve-PlanBPushBack $badWorld).Ok
      }`);
    assert.equal(r.ok.Ok, true);
    assert.equal(r.ok.World, 'curse-of-strahd');
    assert.equal(r.ok.BasedOn, '2026-10-09T02:30:12.345Z');
    assert.equal(r.ok.FoundryPort, 30000);
    assert.equal(r.ok.PlayedAt, '2026-10-09');
    assert.equal(r.utc, '2026-10-09T04:30:12.345Z');
    assert.equal(r.none.Ok, false);
    assert.equal(r.cleaned.Ok, false);
    assert.match(r.cleaned.Message, /no Plan B restore/);
    assert.equal(r.rehearsal.Ok, false);
    assert.match(r.rehearsal.Message, /never played/);
    assert.equal(r.running.Ok, false);
    assert.match(r.running.Message, /foundry, bridge.*stop\.ps1/);
    assert.equal(r.runningEmpty, true);
    assert.equal(r.port, 30100);
    assert.equal(r.noPorts, 30000);
    assert.equal(r.noSnap.Ok, false);
    assert.match(r.noSnap.Message, /snapshot time/);
    assert.equal(r.badWorld, false);
  });

  test('push-back.ps1 refuses a copy that was never played, and hands a played one to push-world -PushBack', () => {
    const root = mkdtempSync(path.join(tmp, 'push-back-'));
    const state = {
      world: 'curse-of-strahd',
      snapshot: { id: 'abc', short: 'abc', time: '2026-10-09T04:30:00+02:00' },
      restoredAt: '2026-10-09T18:00:00+02:00',
      played: false,
      playedAt: null,
      services: null,
    };
    const run = () =>
      spawnSync(
        'pwsh',
        ['-NoProfile', '-NonInteractive', '-File', path.join(here, 'push-back.ps1'), '-Root', root],
        { encoding: 'utf8' }
      );
    writeFileSync(path.join(root, 'state.json'), JSON.stringify(state));
    const rehearsal = run();
    assert.equal(rehearsal.status, 1, rehearsal.stdout);
    assert.match(rehearsal.stderr, /REFUSED: .*never played/);

    // Played: it gets as far as push-world, which looks for Plan B's Data folder (none in this test).
    writeFileSync(
      path.join(root, 'state.json'),
      JSON.stringify({ ...state, played: true, playedAt: '2026-10-09' })
    );
    const played = run();
    assert.notEqual(played.status, 0);
    assert.match(played.stdout, /based on the Pi backup of 2026-10-09T02:30:00\.000Z/);
    assert.match(
      played.stderr + played.stdout,
      /no Data folder at .*push-back-[^\\/]*[\\/]data[\\/]Data/
    );
  });

  test('push-back.ps1 passes -PiModules on to push-world (a drill that ships no modules)', () => {
    const root = mkdtempSync(path.join(tmp, 'push-back-'));
    mkdirSync(path.join(root, 'data', 'Data'), { recursive: true });
    writeFileSync(
      path.join(root, 'state.json'),
      JSON.stringify({
        world: 'frostmaiden-training',
        snapshot: { id: 'abc', short: 'abc', time: '2026-10-09T04:30:00+02:00' },
        restoredAt: '2026-10-09T18:00:00+02:00',
        played: true,
        playedAt: '2026-10-09',
        services: null,
      })
    );
    const r = spawnSync(
      'pwsh',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `& '${path.join(here, 'push-back.ps1')}' -Root '${root}' -Modules '' -PiModules 'no-such-module'`,
      ],
      { encoding: 'utf8' }
    );
    assert.notEqual(r.status, 0);
    // push-world reaches its own check of the Pi-side module: the parameter arrived.
    assert.match(r.stderr + r.stdout, /no module\.json for -PiModules module no-such-module/);

    // -Modules '' really empties the default list: with it lost, aitool-content would be in both lists.
    const both = spawnSync(
      'pwsh',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `& '${path.join(here, 'push-back.ps1')}' -Root '${root}' -Modules '' -PiModules 'aitool-content'`,
      ],
      { encoding: 'utf8' }
    );
    assert.notEqual(both.status, 0);
    assert.match(both.stderr + both.stdout, /no module\.json for -PiModules module aitool-content/);
    assert.doesNotMatch(both.stderr + both.stdout, /in both -Modules and -PiModules/);
  });

  test("push-back ships push-world's default modules for the campaign", () => {
    const shipped = ps('$PlanBShippedModules');
    const pushWorld = readFileSync(path.join(here, '..', 'pi', 'push-world.ps1'), 'utf8');
    const line = /\[string\[\]\]\$Modules = @\(([^)]*)\)/.exec(pushWorld);
    assert.deepEqual(
      shipped,
      line[1].split(',').map(s => s.trim().replace(/'/g, ''))
    );
  });

  test('modules named as already on the Pi: active, not shipped, installed and restored', () => {
    const r = ps(`
      @{
        some = Get-PlanBPiModules -Given @('given-one') -Active @('dae', 'shipped', 'foundry-mcp-bridge', 'ddb-importer', 'added-here', 'stale', 'given-one') -Shipped @('shipped') -Installed @('dae', 'shipped', 'foundry-mcp-bridge', 'ddb-importer', 'added-here') -Recorded @('dae', 'shipped', 'foundry-mcp-bridge', 'ddb-importer', 'stale')
        none = (Get-PlanBPiModules -Active @('dae') -Installed @('dae')).Count
      }`);
    assert.deepEqual(r.some, ['given-one', 'dae']);
    assert.equal(r.none, 0, 'without a restore record nothing is taken to be on the Pi');
  });

  test('game night: an old restore needs -AllowOld; a copy played today or yesterday resumes', () => {
    const r = ps(`
      $now = [datetime]'2026-12-23T19:00:00'
      $at = { param($hoursAgo, $played, $playedAt)
        [pscustomobject]@{ snapshot = [pscustomobject]@{ time = $now.AddHours(-$hoursAgo).ToString('o') }; played = $played; playedAt = $playedAt } }
      @{
        fresh = Resolve-PlanBRestoreAge (& $at 15 $false $null) $now
        edge = (Resolve-PlanBRestoreAge (& $at 36 $false $null) $now).Ok
        old = Resolve-PlanBRestoreAge (& $at 40 $false $null) $now
        oldAllowed = Resolve-PlanBRestoreAge (& $at 40 $false $null) $now -AllowOld
        today = (Resolve-PlanBRestoreAge (& $at 60 $true '2026-12-23') $now).Ok
        yesterday = (Resolve-PlanBRestoreAge (& $at 60 $true '2026-12-22') $now).Ok
        earlier = Resolve-PlanBRestoreAge (& $at 15 $true '2026-12-21') $now
        earlierAllowed = (Resolve-PlanBRestoreAge (& $at 15 $true '2026-12-21') $now -AllowOld).Ok
        noDate = (Resolve-PlanBRestoreAge (& $at 15 $true $null) $now).Ok
      }`);
    assert.equal(r.fresh.Ok, true);
    assert.equal(r.fresh.Warning, null);
    assert.equal(r.edge, true);
    assert.equal(r.old.Ok, false);
    assert.match(r.old.Message, /40 hours old \(more than 36\).*restore\.ps1.*-AllowOld/);
    assert.equal(r.oldAllowed.Ok, true);
    assert.match(r.oldAllowed.Warning, /40 hours old/);
    assert.equal(r.today, true);
    assert.equal(r.yesterday, true);
    assert.equal(r.earlier.Ok, false);
    assert.match(r.earlier.Message, /2026-12-21.*never pushed back.*-AllowOld/);
    assert.equal(r.earlierAllowed, true);
    assert.equal(r.noDate, false);
    const start = readFileSync(path.join(here, 'start.ps1'), 'utf8');
    assert.match(start, /if \(\$GameNight\) \{\s+\$age = Resolve-PlanBRestoreAge \$state/);
  });

  test('a version difference between the restored module and the tool here is named', () => {
    const r = ps(`
      $js = "export const TOOL_VERSION = '0.36.1';"
      @{
        differs = Get-PlanBVersionNote '{"version":"0.35.0"}' $js
        same = $null -eq (Get-PlanBVersionNote '{"version":"0.36.1"}' $js)
        unreadable = $null -eq (Get-PlanBVersionNote 'not json' $js)
        noTool = $null -eq (Get-PlanBVersionNote '{"version":"0.35.0"}' '')
      }`);
    assert.match(r.differs, /bridge module 0\.35\.0 .*0\.36\.1/);
    assert.deepEqual([r.same, r.unreadable, r.noTool], [true, true, true]);
    for (const script of ['start.ps1', 'check.ps1'])
      assert.match(readFileSync(path.join(here, script), 'utf8'), /Get-PlanBToolVersionNote \$L/);
    // an answering Pi is a problem on a game night, information in a rehearsal
    assert.match(
      readFileSync(path.join(here, 'check.ps1'), 'utf8'),
      /\$piUp -and \$state\.mode -eq 'game-night'\) \{\s+Line 'pi' \$false/
    );
  });

  test('the restore record: every file with size and time, tied to its snapshot', () => {
    const dir = mkdtempSync(path.join(tmp, 'record-'));
    const data = path.join(dir, 'Data');
    mkdirSync(path.join(data, 'modules', 'dae'), { recursive: true });
    mkdirSync(path.join(data, 'assets', 'a b'), { recursive: true });
    writeFileSync(path.join(data, 'modules', 'dae', 'module.json'), '{}');
    writeFileSync(path.join(data, 'assets', 'a b', 'bjørn.png'), 'four');
    const when = new Date('2026-11-10T10:00:00Z');
    utimesSync(path.join(data, 'assets', 'a b', 'bjørn.png'), when, when);
    const out = path.join(dir, 'restored-files.tsv');
    const r = ps(`
      $n = Write-PlanBRestoredList '${data}' 'snap1' '${out}'
      @{
        count = $n
        ok = Read-PlanBRestoredList '${out}' 'snap1'
        other = Read-PlanBRestoredList '${out}' 'snap2'
        none = Read-PlanBRestoredList '${out}.no' 'snap1'
        layout = (Get-PlanBLayout '${dir}').RestoredList
      }`);
    assert.equal(r.count, 2);
    const lines = readFileSync(out, 'utf8').split(/\r?\n/).filter(Boolean);
    assert.equal(lines[0], '# snapshot snap1');
    assert.ok(lines.includes(`assets/a b/bjørn.png\t4\t${when.getTime() / 1000}`), lines.join('|'));
    assert.equal(r.ok.Ok, true);
    assert.deepEqual(r.ok.Modules, ['dae']);
    assert.equal(r.other.Ok, false);
    assert.match(r.other.Message, /not of the backup/);
    assert.equal(r.none.Ok, false);
    assert.equal(r.layout, out);
  });

  /**
   * A Plan B root with Foundry 14.370 "installed", and restore.ps1 on it with a restic that "restores"
   * one world into --target (snapshot aaaaaaaabbbbbbbb, taken now).
   */
  function fakeRestore(root, world) {
    const dir = mkdtempSync(path.join(tmp, 'fake-restic-'));
    const repo = path.join(dir, 'repo');
    mkdirSync(repo);
    writeFileSync(path.join(repo, 'config'), 'x');
    const pass = path.join(dir, 'pass');
    writeFileSync(pass, 'x');
    const app = path.join(root, 'app', 'package.json');
    mkdirSync(path.dirname(app), { recursive: true });
    writeFileSync(app, '{"version":"14.370.0"}');
    const json = JSON.stringify([
      {
        id: 'aaaaaaaabbbbbbbb',
        short_id: 'aaaaaaaa',
        time: new Date().toISOString(),
        paths: ['/var/lib/foundry'],
      },
    ]);
    const fake = path.join(dir, 'fake-restic.ps1');
    writeFileSync(
      fake,
      [
        `if ($args[0] -eq 'snapshots') { '${json}'; exit 0 }`,
        `$target = $args[[array]::IndexOf($args, '--target') + 1]`,
        `$world = Join-Path $target 'var' 'lib' 'foundry' 'Data' 'worlds' '${world}'`,
        `New-Item -ItemType Directory -Force -Path $world | Out-Null`,
        `Set-Content -LiteralPath (Join-Path $world 'world.json') -Value '{"coreVersion":"14.370"}'`,
        'exit 0',
      ].join('\n')
    );
    const restore = (...extra) =>
      spawnSync(
        'pwsh',
        [
          '-NoProfile',
          '-NonInteractive',
          '-File',
          path.join(here, 'restore.ps1'),
          '-Root',
          root,
          '-World',
          world,
          '-Repo',
          repo,
          '-PassFile',
          pass,
          '-Restic',
          fake,
          '-LicenseFrom',
          path.join(dir, 'no-license'),
          ...extra,
        ],
        { encoding: 'utf8' }
      );
    return { restore, app, zip: path.join(dir, 'no-such.zip') };
  }
  const readState = root => JSON.parse(readFileSync(path.join(root, 'state.json'), 'utf8'));
  const writeState = (root, state) =>
    writeFileSync(path.join(root, 'state.json'), JSON.stringify(state));

  test('restore.ps1 records the restore before anything can fail: a missing Foundry zip can be rerun', () => {
    const root = mkdtempSync(path.join(tmp, 'restore-zip-'));
    const { restore, app, zip } = fakeRestore(root, 'curse-of-strahd');
    writeFileSync(app, '{"version":"14.360.0"}');
    const failed = restore('-FoundryZip', zip);
    assert.notEqual(failed.status, 0, failed.stdout);
    assert.match(failed.stderr + failed.stdout, /Foundry 14\.370 is needed/);
    const state = readState(root);
    assert.ok(state.restoredAt);
    assert.deepEqual([state.played, state.snapshot.id], [false, 'aaaaaaaabbbbbbbb']);
    writeFileSync(app, '{"version":"14.370.0"}');
    const again = restore('-FoundryZip', zip);
    assert.equal(again.status, 0, again.stdout + again.stderr);
  });

  test('a deliberate old restore (-AllowOld or -Snapshot) is recorded and not asked again', () => {
    const root = mkdtempSync(path.join(tmp, 'restore-chosen-'));
    const { restore } = fakeRestore(root, 'curse-of-strahd');
    assert.equal(restore().status, 0);
    assert.equal(readState(root).oldAccepted, false);
    // a fresh backup was not an old one, whatever switch was given
    assert.equal(restore('-AllowOld').status, 0);
    assert.equal(readState(root).oldAccepted, false);
    assert.equal(restore('-Snapshot', 'aaaaaaaa').status, 0);
    assert.equal(readState(root).oldAccepted, true);
    const r = ps(`
      $now = [datetime]'2026-12-23T19:00:00'
      $at = { param($played, $playedAt, $restoredHoursAgo)
        [pscustomobject]@{ snapshot = [pscustomobject]@{ time = $now.AddHours(-400).ToString('o') }; restoredAt = $now.AddHours(-$restoredHoursAgo).ToString('o'); played = $played; playedAt = $playedAt; oldAccepted = $true } }
      @{
        unplayed = Resolve-PlanBRestoreAge (& $at $false $null 1) $now
        stale = Resolve-PlanBRestoreAge (& $at $false $null 240) $now
        played = (Resolve-PlanBRestoreAge (& $at $true '2026-12-01' 1) $now).Ok
      }`);
    assert.equal(r.unplayed.Ok, true);
    assert.match(r.unplayed.Warning, /400 hours old.*restore\.ps1 was told to/);
    assert.equal(r.stale.Ok, false, 'a choice made 10 days ago is asked again');
    assert.match(r.stale.Message, /400 hours old.*restore\.ps1.*-AllowOld/);
    assert.equal(r.played, false, 'a played copy is judged by when it was played');
  });

  test('restore.ps1 writes the record, -Force moves it aside with the played data, stop -Clean removes it', () => {
    const root = mkdtempSync(path.join(tmp, 'restore-record-'));
    const { restore } = fakeRestore(root, 'curse-of-strahd');
    const record = path.join(root, 'restored-files.tsv');
    const first = restore();
    assert.equal(first.status, 0, first.stdout + first.stderr);
    const text = readFileSync(record, 'utf8');
    assert.match(
      text,
      /^# snapshot aaaaaaaabbbbbbbb\r?\nworlds\/curse-of-strahd\/world\.json\t\d+\t\d+/
    );

    // played data is moved aside with its record and state, laid out like a root
    writeState(root, { ...readState(root), played: true, playedAt: '2026-10-09' });
    const forced = restore('-Force');
    assert.equal(forced.status, 0, forced.stdout + forced.stderr);
    const [aside] = readdirSync(path.join(root, 'previous'));
    const prev = path.join(root, 'previous', aside);
    assert.equal(readFileSync(path.join(prev, 'restored-files.tsv'), 'utf8'), text);
    assert.equal(readState(prev).played, true);
    assert.ok(existsSync(path.join(prev, 'data', 'Data', 'worlds', 'curse-of-strahd')));
    assert.equal(readState(root).played, false);
    assert.ok(existsSync(record));

    const clean = spawnSync(
      'pwsh',
      [
        '-NoProfile',
        '-NonInteractive',
        '-File',
        path.join(here, 'stop.ps1'),
        '-Root',
        root,
        '-Clean',
      ],
      { encoding: 'utf8' }
    );
    assert.equal(clean.status, 0, clean.stdout + clean.stderr);
    assert.equal(existsSync(record), false);
  });

  test(
    'push-back.ps1 builds the bundle of a played world: active modules on the Pi, restored assets no problem',
    {
      skip:
        (process.platform !== 'win32' && 'building the bundle needs Windows') ||
        // this root has no app folder, so the scripts fall back to the test server's classic-level
        (!existsSync(serverLevel) && `no classic-level at ${serverLevel}`),
    },
    async () => {
      const { ClassicLevel } = createRequire(import.meta.url)(serverLevel);
      const root = mkdtempSync(path.join(tmp, 'push-back-full-'));
      const data = path.join(root, 'data', 'Data');
      const put = (rel, text) => {
        mkdirSync(path.dirname(path.join(data, rel)), { recursive: true });
        writeFileSync(path.join(data, rel), text);
      };
      const db = async (name, entries) => {
        const dir = path.join(data, 'worlds', 'training', 'data', name);
        mkdirSync(path.dirname(dir), { recursive: true });
        const level = new ClassicLevel(dir, { valueEncoding: 'utf8' });
        await level.open();
        for (const [k, v] of entries) await level.put(k, JSON.stringify(v));
        await level.close();
      };
      put('worlds/training/world.json', '{}');
      put('modules/dae/module.json', '{"id":"dae","version":"1.2.3"}');
      put('assets/kept.png', 'pi');
      // a shipped source folder with exactly one file (strict mode: .Count on a single file)
      put('tokenizer/x/one.png', 'pi');
      await db('settings', [
        [
          '!settings!s1',
          { key: 'core.moduleConfiguration', value: JSON.stringify({ dae: true, stale: true }) },
        ],
        ['!settings!s2', { key: 'ddb-importer.some-new-setting', value: '"compendium"' }],
      ]);
      await db('users', [['!users!u1', { name: 'Gamemaster', role: 4, password: '' }]]);
      await db('actors', [
        ['!actors!a1', { img: 'assets/kept.png' }],
        ['!actors!a2', { img: 'modules/gone-book/a.webp' }],
        ['!actors!a3', { img: 'tokenizer/x/one.png' }],
      ]);
      // the record as restore.ps1 writes it, then a file added on this PC
      writeFileSync(
        path.join(root, 'state.json'),
        JSON.stringify({
          world: 'training',
          snapshot: { id: 'abc123', short: 'abc123', time: '2026-10-09T04:30:00+02:00' },
          restoredAt: '2026-10-09T18:00:00+02:00',
          played: true,
          playedAt: '2026-10-09',
          services: null,
          ports: { Foundry: 9 },
        })
      );
      ps(`Write-PlanBRestoredList '${data}' 'abc123' '${path.join(root, 'restored-files.tsv')}'`);
      const run = (out, ...extra) =>
        spawnSync(
          'pwsh',
          [
            '-NoProfile',
            '-NonInteractive',
            '-File',
            path.join(here, 'push-back.ps1'),
            '-Root',
            root,
            '-OutDir',
            path.join(root, out),
            ...extra,
          ],
          { encoding: 'utf8' }
        );

      const ok = run('ok');
      assert.equal(ok.status, 0, ok.stdout + ok.stderr);
      assert.match(ok.stdout, /Shipping 0 module\(s\); 1 named as already on the Pi/);
      assert.match(ok.stdout, /1 asset paths the Pi has already/);
      assert.match(ok.stdout, /1 missing paths the Pi lacks too/);
      const manifest = readFileSync(path.join(root, 'ok', 'stage', 'MANIFEST.txt'), 'utf8');
      assert.match(manifest, /^pi-modules: dae@1\.2\.3$/m);
      assert.match(manifest, /^based-on-snapshot: 2026-10-09T02:30:00\.000Z$/m);
      assert.match(ok.stdout, /tokenizer\/x +1 files/);

      put('assets/new.png', 'x');
      await db('items', [['!items!i1', { img: 'assets/new.png' }]]);
      const refused = run('refused');
      assert.notEqual(refused.status, 0, refused.stdout);
      assert.match(refused.stdout, /added or changed on this PC after the restore/);
      assert.match(refused.stdout, /-AllowNewFiles/);
      const allowed = run('allowed', '-AllowNewFiles');
      assert.equal(allowed.status, 0, allowed.stdout + allowed.stderr);

      // restore -Force moves the played night aside; it can still be pushed back from there
      const { restore } = fakeRestore(root, 'training');
      const forced = restore('-Force');
      assert.equal(forced.status, 0, forced.stdout + forced.stderr);
      const [aside] = readdirSync(path.join(root, 'previous'));
      const prev = path.join(root, 'previous', aside);
      const later = spawnSync(
        'pwsh',
        [
          '-NoProfile',
          '-NonInteractive',
          '-File',
          path.join(here, 'push-back.ps1'),
          '-Root',
          prev,
          '-OutDir',
          path.join(root, 'from-previous'),
          '-AllowNewFiles',
        ],
        { encoding: 'utf8' }
      );
      assert.equal(later.status, 0, later.stdout + later.stderr);
      assert.match(later.stdout, /Shipping 0 module\(s\); 1 named as already on the Pi/);
      assert.match(later.stdout, /1 asset paths the Pi has already/);
    }
  );

  test('clean decision: played data stays until it is back on the Pi; data with no restore is never ours', () => {
    const r = ps(`
      $played = [pscustomobject]@{ restoredAt = 'x'; played = $true; playedAt = '2026-12-06' }
      $rehearsal = [pscustomobject]@{ restoredAt = 'x'; played = $false }
      @{
        rehearsal = (Resolve-PlanBClean $rehearsal).Ok
        noState = Resolve-PlanBClean $null
        noStateNoData = (Resolve-PlanBClean $null -HasData $false).Ok
        cleaned = (Resolve-PlanBClean ([pscustomobject]@{ cleanedAt = 'x'; restoredAt = $null })).Ok
        cleanedNoData = (Resolve-PlanBClean ([pscustomobject]@{ cleanedAt = 'x'; restoredAt = $null }) -HasData $false).Ok
        noStatePushed = (Resolve-PlanBClean $null -PushedBack).Ok
        played = Resolve-PlanBClean $played
        pushed = (Resolve-PlanBClean $played -PushedBack).Ok
      }`);
    assert.equal(r.rehearsal, true);
    assert.equal(
      r.noState.Ok,
      false,
      'a folder with data and no state.json (for example -Root C:\\FoundryTest) is not deleted'
    );
    assert.match(r.noState.Message, /no Plan B restore/);
    assert.equal(r.noStateNoData, true);
    assert.equal(r.cleaned, false);
    assert.equal(r.cleanedNoData, true);
    assert.equal(r.noStatePushed, false, '-PushedBack does not open a folder that is not ours');
    assert.equal(r.played.Ok, false);
    assert.match(r.played.Message, /2026-12-06/);
    assert.match(r.played.Message, /-PushedBack/);
    assert.equal(r.pushed, true);
  });

  test('root: never a drive root, the home folder, the test server or the repo, nor one that holds them', () => {
    const r = ps(`
      $b = Join-Path ([System.IO.Path]::GetTempPath()) 'plan-b-roots'
      $t = Join-Path $b 'FoundryTest'
      $sep = [System.IO.Path]::DirectorySeparatorChar
      @{
        planB = (Test-PlanBRoot (Join-Path $b 'FoundryPlanB') @($t)).Ok
        drive = (Test-PlanBRoot ([System.IO.Path]::GetPathRoot($HOME)) @($t)).Ok
        testServer = (Test-PlanBRoot $t @($t)).Ok
        inside = (Test-PlanBRoot (Join-Path $t 'data') @($t)).Ok
        insideCase = (Test-PlanBRoot ($t.ToLowerInvariant() + $sep + 'Data' + $sep) @($t)).Ok
        holds = (Test-PlanBRoot (Split-Path $HOME) @()).Ok
        home = (Test-PlanBRoot $HOME @()).Ok
        underHome = (Test-PlanBRoot (Join-Path $HOME 'plan-b') @()).Ok
        repo = (Test-PlanBRoot (Join-Path $PlanBRepoRoot 'x') @()).Ok
        sibling = (Test-PlanBRoot (Join-Path $b 'FoundryTestCopy') @($t)).Ok
        empty = (Test-PlanBRoot '' @()).Ok
        layout = $(try { Get-PlanBLayout $HOME | Out-Null; 'ok' } catch { 'refused' })
      }`);
    assert.deepEqual(r, {
      planB: true,
      drive: false,
      testServer: false,
      inside: false,
      insideCase: false,
      holds: false,
      home: false,
      underHome: true,
      repo: false,
      sibling: true,
      empty: false,
      layout: 'refused',
    });
  });

  test('Pi down (D-119): an answer always refuses; no Tailscale counts only with -PiUnplugged', () => {
    const r = ps(`
      @{
        down = (Resolve-PiDown @() 'online').Ok
        answers = Resolve-PiDown @('192.168.1.191') 'online'
        answersUnplugged = (Resolve-PiDown @('100.110.82.102') 'offline' -PiUnplugged).Ok
        offline = Resolve-PiDown @() 'offline'
        missing = Resolve-PiDown @() 'missing'
        unplugged = (Resolve-PiDown @() 'offline' -PiUnplugged).Ok
      }`);
    assert.equal(r.down, true);
    assert.equal(r.answers.Ok, false);
    assert.match(r.answers.Message, /192\.168\.1\.191/);
    assert.equal(r.answersUnplugged, false);
    assert.equal(r.offline.Ok, false);
    assert.match(r.offline.Message, /-PiUnplugged/);
    assert.equal(r.missing.Ok, false);
    assert.match(r.missing.Message, /not installed/);
    assert.equal(r.unplugged, true);
  });

  test('start: the services that never listened make it fail', () => {
    const r = ps(`
      @{
        none = (Get-PlanBDeadServices ([ordered]@{ foundry = $true; bridge = $true })).Count
        some = Get-PlanBDeadServices ([ordered]@{ foundry = $true; bridge = $false; dashboard = $false })
      }`);
    assert.equal(r.none, 0);
    assert.deepEqual(r.some, ['bridge', 'dashboard']);
  });

  test('tunnel state: the current state of each connection, not "was ever registered"', () => {
    const r = ps(`
      $reg = { param($i) "2026-11-06T10:00:0$i Z INF Registered tunnel connection connIndex=$i connection=abc event=0 ip=1.2.3.4" }
      $drop = { param($i) "2026-11-06T11:00:0$i Z ERR Connection terminated error=x connIndex=$i" }
      @{
        none = Get-PlanBTunnelState @('2026-11-06 INF Starting tunnel', 'unrelated line')
        up = Get-PlanBTunnelState @((& $reg 0), (& $reg 1))
        dropped = Get-PlanBTunnelState @((& $reg 0), (& $reg 1), (& $drop 0), (& $drop 1))
        partial = Get-PlanBTunnelState @((& $reg 0), (& $reg 1), (& $drop 1))
        back = Get-PlanBTunnelState @((& $reg 0), (& $drop 0), (& $reg 0))
        retry = Get-PlanBTunnelState @((& $reg 2), 'Retrying connection in up to 4s connIndex=2')
        empty = Get-PlanBTunnelState @()
      }`);
    assert.equal(r.none.Connected, false);
    assert.match(r.none.Message, /no connection/);
    assert.equal(r.up.Connected, true);
    assert.equal(r.dropped.Connected, false);
    assert.match(r.dropped.Message, /down/);
    assert.deepEqual([r.partial.Connected, r.partial.Up, r.partial.Seen], [true, 1, 2]);
    assert.equal(r.back.Connected, true);
    assert.equal(r.retry.Connected, false);
    assert.equal(r.empty.Connected, false);
  });

  test('start.ps1 fails with one FAIL: line and exit 1, and prints no <domain> placeholder', () => {
    const root = mkdtempSync(path.join(tmp, 'start-fail-'));
    const r = spawnSync(
      'pwsh',
      ['-NoProfile', '-NonInteractive', '-File', path.join(here, 'start.ps1'), '-Root', root],
      { encoding: 'utf8' }
    );
    assert.equal(r.status, 1, r.stdout + r.stderr);
    const lines = r.stderr.split(/\r?\n/).filter(Boolean);
    assert.equal(lines.length, 1, r.stderr);
    assert.match(lines[0], /^FAIL: nothing restored in .* yet: run restore\.ps1 first$/);
    const source = readFileSync(path.join(here, 'start.ps1'), 'utf8');
    assert.doesNotMatch(source, /Write-Host[^\n]*<domain>/);
    assert.doesNotMatch(source, /\bthrow\b/);
  });

  test('start.ps1 says it waits for Foundry data lock, and for how long', () => {
    const source = readFileSync(path.join(here, 'start.ps1'), 'utf8');
    assert.match(source, /waiting for it to go stale \(at most 30 s\)/);
  });

  test('check.ps1 reports an unreadable module link as unknown and reads the tunnel state from the log tail', () => {
    const source = readFileSync(path.join(here, 'check.ps1'), 'utf8');
    assert.match(source, /Line 'module link' \$true '[^']*asks for a login[^']*' -Unknown/);
    assert.match(source, /Get-PlanBTunnelState \$tail/);
    assert.doesNotMatch(source, /Select-String[^\n]*Registered tunnel connection/);
  });

  test('check.ps1 sets its unknown counter before use (lib.ps1 turns on strict mode)', () => {
    const source = readFileSync(path.join(here, 'check.ps1'), 'utf8');
    assert.match(
      readFileSync(path.join(here, 'lib.ps1'), 'utf8'),
      /Set-StrictMode -Version Latest/
    );
    const set = source.indexOf('\n$unknown = 0');
    assert.ok(
      set > 0 && set < source.indexOf('function Line'),
      '$unknown = 0 before the Line function'
    );
    assert.match(
      source,
      /if \(\$unknown\) \{ Write-Host 'Plan B is up, but the module link is unknown/
    );
  });

  test('restore.ps1 refuses a backup over 36 hours old without -AllowOld, and warns with it', () => {
    const dir = mkdtempSync(path.join(tmp, 'restore-old-'));
    const repo = path.join(dir, 'repo');
    mkdirSync(repo);
    writeFileSync(path.join(repo, 'config'), 'x');
    const pass = path.join(dir, 'pass');
    writeFileSync(pass, 'x');
    const old = new Date(Date.now() - 40 * 3600 * 1000).toISOString();
    const json = JSON.stringify([
      { id: 'aaaaaaaabbbbbbbb', short_id: 'aaaaaaaa', time: old, paths: ['/var/lib/foundry'] },
    ]);
    const fake = path.join(dir, 'fake-restic.ps1');
    writeFileSync(fake, `if ($args[0] -eq 'snapshots') { '${json}' }\nexit 0\n`);
    const run = extra =>
      spawnSync(
        'pwsh',
        [
          '-NoProfile',
          '-NonInteractive',
          '-File',
          path.join(here, 'restore.ps1'),
          '-Root',
          path.join(dir, 'root'),
          '-Repo',
          repo,
          '-PassFile',
          pass,
          '-Restic',
          fake,
          ...extra,
        ],
        { encoding: 'utf8' }
      );
    const refused = run([]);
    assert.equal(refused.status, 1, refused.stdout + refused.stderr);
    assert.match(
      refused.stderr,
      /REFUSED: the newest backup is 4\d(\.\d)? hours old \(more than 36\)/
    );
    assert.match(refused.stderr, /-AllowOld/);
    // -Force is for the played-data refusal only: it does not waive the age check.
    const forceOnly = run(['-Force']);
    assert.equal(forceOnly.status, 1, forceOnly.stdout + forceOnly.stderr);
    assert.match(forceOnly.stderr, /REFUSED: the newest backup/);
    // -List still works for an old backup: it only shows.
    const list = run(['-List']);
    assert.equal(list.status, 0, list.stdout + list.stderr);
    assert.match(list.stdout, /aaaaaaaa/);
    // With -AllowOld it goes past the age check (and fails later, at the restore itself, in this fake setup).
    const allowed = run(['-AllowOld']);
    assert.doesNotMatch(allowed.stderr, /REFUSED: the newest backup/);
    assert.match(allowed.stdout + allowed.stderr, /restoring it anyway because of -AllowOld/);
    // A snapshot named on purpose is not second-guessed.
    const named = run(['-Snapshot', 'aaaaaaaa']);
    assert.doesNotMatch(named.stderr, /REFUSED: the newest backup/);
  });

  test('connector switch: only the two values change, the rest of the file stays byte for byte', () => {
    const config = [
      '{',
      '  "mcpServers": {',
      '    "foundry-mcp": {',
      '      "command": "C:\\\\Program Files\\\\x\\\\node.exe",',
      '      "env": { "FOUNDRY_AI_TOOL_SETS": "core", "MCP_CONTROL_HOST": "100.110.82.102", "MCP_CONTROL_PORT": "31414", "MCP_NO_SPAWN": "1" }',
      '    },',
      '    "foundry-mcp-play": {',
      '      "env": {',
      '        "MCP_CONTROL_HOST":"100.110.82.102",',
      '        "MCP_CONTROL_PORT": "31414"',
      '      }',
      '    }',
      '  },',
      '  "preferences": { "x": 1 }',
      '}',
    ].join('\r\n');
    const file = path.join(tmp, 'claude_desktop_config.json');
    writeFileSync(file, config);
    const f = file.replace(/'/g, "''");
    const r = ps(`
      $t = [System.IO.File]::ReadAllText('${f}')
      $s = Set-ConnectorTarget $t '127.0.0.1' 31614
      $back = Set-ConnectorTarget $s.Text '100.110.82.102' 31414
      $bad = $false
      try { Set-ConnectorTarget $t 'evil" , "x' 1 | Out-Null } catch { $bad = $true }
      @{
        before = Get-ConnectorTarget $t
        after = Get-ConnectorTarget $s.Text
        changed = $s.Changed
        roundTrip = $back.Text -ceq $t
        valid = $null -ne ($s.Text | ConvertFrom-Json)
        refusesBadHost = $bad
        none = (Get-ConnectorTarget '{"mcpServers":{}}').Count
        spawn = Get-ConnectorsThatSpawn $t
        spawnTrue = Get-ConnectorsThatSpawn '{"mcpServers":{"a":{"env":{"MCP_CONTROL_HOST":"x","MCP_NO_SPAWN":" TRUE "}},"b":{"env":{"OTHER":"1"}}}}'
      }`);
    assert.deepEqual(r.before, { Host: '100.110.82.102', Port: 31414, Count: 2 });
    assert.deepEqual(r.after, { Host: '127.0.0.1', Port: 31614, Count: 2 });
    assert.equal(r.changed, 2);
    assert.equal(r.roundTrip, true);
    assert.equal(r.valid, true);
    assert.equal(r.refusesBadHost, true);
    assert.equal(r.none, 0);
    assert.deepEqual(
      r.spawn,
      ['foundry-mcp-play'],
      'the connector without MCP_NO_SPAWN=1 is named'
    );
    assert.deepEqual(r.spawnTrue, []);
  });

  test('desktop guard: refuses while a Claude Desktop process exists, passes when none', () => {
    const guard = path.join(here, '..', 'desktop', 'desktop-guard.ps1').replace(/'/g, "''");
    const r = ps(`
      . '${guard}'
      function Get-ClaudeDesktopProcess { return @([pscustomobject]@{ Id = 4242 }) }
      $msg = $null
      try { Assert-ClaudeDesktopClosed } catch { $msg = $_.Exception.Message }
      function Get-ClaudeDesktopProcess { return @() }
      $ok = $true
      try { Assert-ClaudeDesktopClosed } catch { $ok = $false }
      @{ msg = $msg; ok = $ok }`);
    assert.match(r.msg, /refused: Claude Desktop is running \(process 4242\)/);
    assert.equal(r.ok, true);
  });

  test('desktop guard: the real process check runs under lib.ps1 strict mode without throwing', () => {
    const guard = path.join(here, '..', 'desktop', 'desktop-guard.ps1').replace(/'/g, "''");
    // Off Windows the check logs a WARN line; keep it off stdout, which ps() parses as JSON.
    const r = ps(`
      function Write-LogMessage { param($Message, $Level) [Console]::Error.WriteLine("[$Level] $Message") }
      . '${guard}'
      Import-ClaudeDesktopProcessCheck
      @{ count = @(Get-ClaudeDesktopProcess).Count; global = [bool](Get-Command Get-ClaudeDesktopProcess) }`);
    assert.ok(r.count >= 0);
    assert.equal(r.global, true);
  });

  test('desktop guard: loads lazily, so a dry run needs no installer file, and a parse error in it throws', () => {
    const root = mkdtempSync(path.join(tmp, 'guard-'));
    mkdirSync(path.join(root, 'scripts', 'desktop'), { recursive: true });
    mkdirSync(path.join(root, 'installer', 'nsis'), { recursive: true });
    const copy = path.join(root, 'scripts', 'desktop', 'desktop-guard.ps1');
    writeFileSync(copy, readFileSync(path.join(here, '..', 'desktop', 'desktop-guard.ps1')));
    const guard = copy.replace(/'/g, "''");
    const installer = path.join(root, 'installer', 'nsis', 'configure-claude.ps1');
    const body = `
      . '${guard}'
      $msg = $null
      try { Assert-ClaudeDesktopClosed } catch { $msg = $_.Exception.Message }
      @{ msg = $msg }`;
    const missing = ps(body);
    assert.match(missing.msg, /cannot find .*configure-claude\.ps1.*nothing was changed/);
    writeFileSync(installer, 'function Get-ClaudeDesktopProcess { @( \n');
    const broken = ps(body);
    assert.match(broken.msg, /parse error.*nothing was changed/);
  });

  test('connectors.ps1 -To planb saves the old values next to the config it changed', () => {
    const root = mkdtempSync(path.join(tmp, 'planb-'));
    const dir = path.join(root, 'local', 'Claude-Data', 'claude_x');
    mkdirSync(dir, { recursive: true });
    mkdirSync(path.join(root, 'Claude'), { recursive: true });
    const cfg = path.join(dir, 'claude_desktop_config.json');
    writeFileSync(
      cfg,
      '{"mcpServers":{"a":{"env":{"MCP_CONTROL_HOST":"100.1.2.3","MCP_CONTROL_PORT":"31414","MCP_NO_SPAWN":"1"}}}}'
    );
    // The wrapper stands in for "Claude Desktop is not running" so the guard passes on any PC.
    const wrapper = path.join(root, 'wrap.ps1');
    writeFileSync(
      wrapper,
      `function global:Get-ClaudeDesktopProcess { @() }\n& '${path.join(here, 'connectors.ps1').replace(/'/g, "''")}' -To planb -Rehearsal -ConfigFile '${cfg.replace(/'/g, "''")}'\n`
    );
    const r = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-File', wrapper], {
      encoding: 'utf8',
      env: { ...process.env, APPDATA: root, LOCALAPPDATA: path.join(root, 'local') },
    });
    assert.equal(r.status, 0, r.stderr + r.stdout);
    const saved = JSON.parse(
      readFileSync(path.join(dir, 'claude_desktop_config.plan-b-saved.json'), 'utf8')
    );
    assert.equal(saved.host, '100.1.2.3');
    assert.equal(saved.port, 31414);
    assert.equal(
      readdirSync(path.join(root, 'Claude')).length,
      0,
      'nothing is saved next to the classic file'
    );
    assert.match(readFileSync(cfg, 'utf8'), /"127\.0\.0\.1"/);
  });

  test('connectors.ps1 -To pi without -ConfigFile finds the values saved next to the classic file', () => {
    const root = mkdtempSync(path.join(tmp, 'pifallback-'));
    // The current config lives under Claude-Data, the saved values only next to the classic file.
    const dir = path.join(root, 'local', 'Claude-Data', 'claude_x');
    mkdirSync(dir, { recursive: true });
    mkdirSync(path.join(root, 'Claude'), { recursive: true });
    writeFileSync(
      path.join(root, 'Claude', 'claude_desktop_config.plan-b-saved.json'),
      '{"host":"100.1.2.3","port":31414}'
    );
    writeFileSync(
      path.join(dir, 'claude_desktop_config.json'),
      '{"mcpServers":{"a":{"env":{"MCP_CONTROL_HOST":"127.0.0.1","MCP_CONTROL_PORT":"31614","MCP_NO_SPAWN":"1"}}}}'
    );
    const r = spawnSync(
      'pwsh',
      [
        '-NoProfile',
        '-NonInteractive',
        '-File',
        path.join(here, 'connectors.ps1'),
        '-To',
        'pi',
        '-DryRun',
      ],
      {
        encoding: 'utf8',
        env: { ...process.env, APPDATA: root, LOCALAPPDATA: path.join(root, 'local') },
      }
    );
    assert.equal(r.status, 0, r.stderr + r.stdout);
    assert.match(r.stdout, /127\.0\.0\.1:31614 -> 100\.1\.2\.3:31414/);
  });

  test('the two config scripts call the guard before writing, and not on a dry run', () => {
    const conn = readFileSync(path.join(here, 'connectors.ps1'), 'utf8');
    const repoint = readFileSync(
      path.join(here, '..', 'desktop', 'repoint-connectors.ps1'),
      'utf8'
    );
    assert.match(conn, /desktop-guard\.ps1/);
    const c = conn.replace(/\r\n/g, '\n');
    assert.ok(
      c.indexOf("Dry run: nothing written.'; exit 0 }") < c.indexOf('Assert-ClaudeDesktopClosed') &&
        c.indexOf('Assert-ClaudeDesktopClosed') < c.indexOf('Copy-Item -LiteralPath $ConfigFile'),
      'connectors.ps1: dry run exits first, then the guard, then the backup and write'
    );
    const rp = repoint.replace(/\r\n/g, '\n');
    assert.match(rp, /desktop-guard\.ps1/);
    assert.equal(
      rp.split('Assert-ClaudeDesktopClosed').length - 1,
      2,
      'rollback and apply each call the guard'
    );
    assert.ok(
      rp.indexOf('Assert-ClaudeDesktopClosed') < rp.indexOf('Copy-Item $Rollback'),
      'repoint-connectors.ps1: the rollback calls the guard before it copies the backup over the config'
    );
    assert.ok(
      rp.indexOf('Dry run: $changed entries') < rp.lastIndexOf('Assert-ClaudeDesktopClosed') &&
        rp.lastIndexOf('Assert-ClaudeDesktopClosed') < rp.indexOf('Copy-Item $Config $backup'),
      'repoint-connectors.ps1: dry run returns first, then the guard, then the backup'
    );
  });

  test('connectors.ps1 -To pi with -ConfigFile never reads the saved values next to the classic file', () => {
    const root = mkdtempSync(path.join(tmp, 'appdata-'));
    mkdirSync(path.join(root, 'Claude'), { recursive: true });
    writeFileSync(
      path.join(root, 'Claude', 'claude_desktop_config.plan-b-saved.json'),
      '{"host":"100.1.2.3","port":31414}'
    );
    const cfg = path.join(root, 'explicit.json');
    writeFileSync(
      cfg,
      '{"mcpServers":{"a":{"env":{"MCP_CONTROL_HOST":"127.0.0.1","MCP_CONTROL_PORT":"31614","MCP_NO_SPAWN":"1"}}}}'
    );
    const run = extra =>
      spawnSync(
        'pwsh',
        [
          '-NoProfile',
          '-NonInteractive',
          '-File',
          path.join(here, 'connectors.ps1'),
          '-To',
          'pi',
          '-DryRun',
          ...extra,
        ],
        {
          encoding: 'utf8',
          env: { ...process.env, APPDATA: root, LOCALAPPDATA: path.join(root, 'local') },
        }
      );
    const withFile = run(['-ConfigFile', cfg]);
    assert.notEqual(
      withFile.status,
      0,
      'explicit -ConfigFile and no saved values next to it: refused'
    );
    assert.match(withFile.stderr + withFile.stdout, /no saved Pi address/);
    assert.doesNotMatch(withFile.stdout, /100\.1\.2\.3/);
  });

  test('the restore never brings back the Pi licence or other secrets', () => {
    const r = ps(`, $PlanBRestoreIncludes`);
    assert.ok(r.includes('/var/lib/foundry/Data'));
    assert.ok(r.includes('/etc/foundry-ai-tool/assistant-gm.env'));
    assert.ok(
      !r.some(p => p === '/var/lib/foundry' || p.startsWith('/var/lib/foundry/Config')),
      'not the Pi Config (licence)'
    );
    assert.ok(
      !r.some(p => p === '/etc/foundry-ai-tool' || /restic|discord|world-.*\.env/.test(p)),
      'no other secrets'
    );
  });
});
