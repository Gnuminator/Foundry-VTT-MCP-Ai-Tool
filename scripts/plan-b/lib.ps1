# Shared settings and functions for Plan B (dot-source this file): Foundry on this PC from the
# Pi's newest backup, when the Pi is down on game night (D-097 decision 6; runbook
# docs/dev/PLAN-B.md).
#
# Everything lives under one root (default C:\FoundryPlanB, or FoundryPlanB inside FVTT_DATA_DIR once moved), apart from the test server
# (C:\FoundryTest) and the real worlds on the Pi:
#   <Root>\app           Foundry's Node.js build, the same version as the Pi's
#   <Root>\data          Foundry's data path: Data\ from the backup, Config\ of its own
#   <Root>\tool          the bridge vault and the dashboard state from the backup
#   <Root>\secrets       the Assistant GM login from the backup (readable by you only)
#   <Root>\logs          service logs
#   <Root>\staging       restic restores land here first
#   <Root>\state.json    what restore.ps1 and start.ps1 did (mode, snapshot, pids)
#
# Two port sets. Rehearsal (the default) never touches a port another part of this PC uses.
# Game night (-GameNight) uses the Pi's own ports, so the restored world, the module, the
# Assistant GM and the spare tunnel's route need no changes.
#
# The functions above the "processes" line are pure (no files, no network) and are tested by
# scripts/plan-b/plan-b.test.mjs; the two folder-move helpers (Move-WithRetry, Install-AppFolder) touch only
# the folders they are given and are tested there on temporary folders.

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$PlanBRepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..' '..')).Path
$PlanBModuleId = 'foundry-mcp-bridge'
# The modules a push-back of the campaign ships: push-world.ps1's own default (a test keeps the two equal).
$PlanBShippedModules = @('aitool-content', 'dnd-players-handbook', 'foundryvtt-actor-studio')

# Machine paths (drives and folders) for Plan B, pull-restic.ps1 and the module archive live in
# scripts/machine-paths.json. The scheduled-task registrars and the other pull scripts under
# scripts/pi still carry the backup drive letter themselves.
$MachinePaths = Get-Content (Join-Path $PlanBRepoRoot 'scripts/machine-paths.json') -Raw | ConvertFrom-Json

. (Join-Path $PlanBRepoRoot 'scripts/data-folder.ps1')

$PlanBDefaults = [ordered]@{
  # machine-paths.json holds the old place (C:\FoundryPlanB); Resolve-RootPath follows the folder
  # when it has been moved under FVTT_DATA_DIR.
  Root     = if ($IsWindows) { Resolve-RootPath $MachinePaths.planBRoot } else { Join-Path $HOME 'foundry-plan-b' }
  World    = 'curse-of-strahd'
  # String concatenation, not Join-Path: Join-Path throws when the drive (an unplugged E:) is absent.
  Repo     = ($MachinePaths.backupDestination.TrimEnd('\') + '\restic')
  PassFile = if ($env:APPDATA) { Join-Path $env:APPDATA $MachinePaths.secretsFolderUnderAppData 'restic-pc.pass' } else { '' }
  # Where the Pi answers when it is up (Tailscale name and address, and its home network address
  # from the SSH config; scripts/pi/find-pi.ps1 finds it if it moves). start.ps1 -GameNight refuses
  # while Foundry answers on one of them, so two copies of the world never run at once.
  PiAddresses = @('foundry-pi.tailf949aa.ts.net', '100.110.82.102', '192.168.1.191')
  # Folders Plan B's root must stay out of: the test server (Test-PlanBRoot adds the home folder
  # and the repo).
  ForbiddenRoots = @(if ($IsWindows) { Resolve-RootPath $MachinePaths.testServerRoot })
  # The test server's licence: bound to this PC's host name, so it works for Plan B too (the
  # Pi's own licence is bound to the Pi). Only read, never changed.
  LicenseFrom = if ($IsWindows) { Join-Path (Resolve-RootPath $MachinePaths.testServerRoot) 'data\Config\license.json' } else { '' }
  TunnelTokenFile = if ($env:APPDATA) { Join-Path $env:APPDATA $MachinePaths.secretsFolderUnderAppData 'plan-b-tunnel.token' } else { '' }
}

# The ports per mode. Game night = the Pi's (stage 3 and 5): Foundry 30000, bridge control 31414,
# Foundry link 31415, dashboard 3000.
function Get-PlanBPorts([switch]$GameNight) {
  if ($GameNight) {
    return [ordered]@{ Foundry = 30000; Control = 31414; Link = 31415; Dashboard = 3000 }
  }
  return [ordered]@{ Foundry = 30100; Control = 31614; Link = 31615; Dashboard = 3300 }
}

# Ports other parts of this PC own. The live bridge ports belong to Plan B only on game night.
# A plain hashtable: an ordered one reads an int index as a position. Built in a function so its
# loop variables do not leak into the scripts that dot-source this file.
function New-PlanBReservedPorts {
  $table = Get-Content (Join-Path $PlanBRepoRoot 'shared/ports.json') -Raw | ConvertFrom-Json  # generated from shared/src/ports.ts
  $reserved = @{}
  foreach ($server in 'A', 'B', 'C') {
    $row = $table.ports."test$server"
    if ($server -eq 'A') {
      $reserved[[int]$row.foundry] = "the test server's Foundry"
      $reserved[[int]$row.control] = 'the test bridge'
      $reserved[[int]$row.link] = "the test bridge's Foundry link"
      $reserved[[int]$row.dashboard] = 'the test dashboard'
    } else {
      $reserved[[int]$row.foundry] = "test server $server's Foundry"
      $reserved[[int]$row.control] = "test server $server's bridge"
      $reserved[[int]$row.link] = "test server $server's Foundry link"
      $reserved[[int]$row.dashboard] = "test server $server's dashboard"
    }
  }
  $reserved[[int]$table.extra.testReserved] = 'the test bridge'
  $reserved[[int]$table.extra.controlCenter] = 'the Control Center'
  foreach ($livePort in $table.ports.live.control, $table.ports.live.link, $table.extra.liveReserved) {
    $reserved[[int]$livePort] = 'the live bridge (Plan B uses it only with -GameNight)'
  }
  return $reserved
}
$PlanBReservedPorts = New-PlanBReservedPorts

# Why these ports cannot be used, as one line each; empty when they can. IsOpen is a scriptblock
# that takes a port and says whether something listens there already.
function Get-PortProblems($Ports, [switch]$GameNight, [scriptblock]$IsOpen) {
  $problems = [System.Collections.Generic.List[string]]::new()
  $values = @($Ports.Values | ForEach-Object { [int]$_ })
  if (($values | Select-Object -Unique).Count -ne $values.Count) {
    $problems.Add("the ports must all differ: $($values -join ', ')")
  }
  foreach ($name in $Ports.Keys) {
    $port = [int]$Ports[$name]
    $isLive = $port -in 31414, 31415, 31416
    if ($PlanBReservedPorts.ContainsKey($port) -and -not ($GameNight -and $isLive)) {
      $problems.Add("$name port $port belongs to $($PlanBReservedPorts[$port])")
      continue
    }
    if ($IsOpen -and (& $IsOpen $port)) {
      $problems.Add("$name port $port is in use by another program (find it: Get-NetTCPConnection -LocalPort $port -State Listen)")
    }
  }
  return , $problems.ToArray()
}

# The snapshot to restore from `restic snapshots --json`: the given id (full or short), or the
# newest one that backed up Foundry's data. $null when there is none.
function Select-PlanBSnapshot($Snapshots, [string]$Want = 'latest', [string]$RequiredPath = '/var/lib/foundry') {
  $usable = @($Snapshots | Where-Object { $_ -and (@($_.paths) -contains $RequiredPath) })
  if ($Want -and $Want -ne 'latest') {
    return @($usable | Where-Object { $_.id -eq $Want -or $_.short_id -eq $Want -or $_.id.StartsWith($Want) }) | Select-Object -First 1
  }
  return $usable | Sort-Object { [datetimeoffset]$_.time } -Descending | Select-Object -First 1
}

# What restic restores for Plan B: Foundry's data, the bridge vault, the dashboard state and the
# Assistant GM login. Not the Pi's Foundry Config (its licence is bound to the Pi), not the other
# secrets in /etc/foundry-ai-tool (Discord token, restic password), not the Assistant GM's browser.
$PlanBRestoreIncludes = @(
  '/var/lib/foundry/Data',
  '/var/lib/foundry-ai-tool/vault',
  '/var/lib/foundry-ai-tool/dashboard',
  '/etc/foundry-ai-tool/assistant-gm.env'
)

# The one path extract-scenes.ps1 restores: a world's scenes database inside the Pi's data folder.
function Get-PlanBSceneInclude([string]$World) {
  return "/var/lib/foundry/Data/worlds/$World/data/scenes"
}

# Whether extract-scenes.ps1 may write into a folder: not Plan B's root (restore.ps1 and stop -Clean
# delete whole folders there), the test server, the restic repository, or what Test-PlanBRoot refuses.
function Test-PlanBSceneOut([string]$Out, [string]$Repo) {
  $r = Test-PlanBRoot $Out (@($PlanBDefaults.ForbiddenRoots) + @($PlanBDefaults.Root, $Repo))
  if (-not $r.Ok) { $r.Message = $r.Message -replace 'give Plan B a folder of its own \(default [^)]*\)','give -Out a folder of its own' }
  return $r
}

# Whether a folder may be Plan B's root: the scripts delete whole folders under it (restore and
# stop -Clean), so it must be a folder of its own. Not a drive root, not the user's home, not the
# test server or the repo, nor a folder inside them, nor one that holds them. Paths are compared
# without regard to case or a trailing separator.
function Test-PlanBRoot([string]$Root, [string[]]$Forbidden = @()) {
  if (-not $Root) { return @{ Ok = $false; Message = 'no Plan B root given' } }
  $norm = { param($p) ([System.IO.Path]::GetFullPath($p)).TrimEnd('\', '/') }
  $r = & $norm $Root
  if ($r -eq '' -or $r -match '^[A-Za-z]:$' -or $r -eq [System.IO.Path]::GetPathRoot($r).TrimEnd('\', '/')) {
    return @{ Ok = $false; Message = "$Root is a drive root: give Plan B a folder of its own (default $($PlanBDefaults.Root))" }
  }
  foreach ($f in @($Forbidden) + @($HOME, $PlanBRepoRoot)) {
    if (-not $f) { continue }
    $x = & $norm $f
    $inside = $r.StartsWith("$x\", [StringComparison]::OrdinalIgnoreCase) -or $r.StartsWith("$x/", [StringComparison]::OrdinalIgnoreCase)
    $holds = $x.StartsWith("$r\", [StringComparison]::OrdinalIgnoreCase) -or $x.StartsWith("$r/", [StringComparison]::OrdinalIgnoreCase)
    $same = [string]::Equals($r, $x, [StringComparison]::OrdinalIgnoreCase)
    # The home folder itself is refused, a folder under it is fine (the default root on Linux).
    if ($same -or $holds -or ($inside -and $x -ne (& $norm $HOME))) {
      return @{ Ok = $false; Message = "$Root overlaps $f, which Plan B must never delete: give Plan B a folder of its own (default $($PlanBDefaults.Root))" }
    }
  }
  return @{ Ok = $true; Message = 'ok' }
}

function Get-PlanBLayout([string]$Root) {
  $rootOk = Test-PlanBRoot $Root $PlanBDefaults.ForbiddenRoots
  if (-not $rootOk.Ok) { throw "refused: $($rootOk.Message)" }
  $layout = [ordered]@{
    Root      = $Root
    AppDir    = Join-Path $Root 'app'
    DataDir   = Join-Path $Root 'data'
    ToolDir   = Join-Path $Root 'tool'
    SecretsDir = Join-Path $Root 'secrets'
    LogDir    = Join-Path $Root 'logs'
    StagingDir = Join-Path $Root 'staging'
    StateFile = Join-Path $Root 'state.json'
    # The files restore.ps1 put in data\Data, with size and time: what the Pi had at the backup.
    RestoredList = Join-Path $Root 'restored-files.tsv'
  }
  $layout.WorldsDir = Join-Path $layout.DataDir 'Data' 'worlds'
  $layout.ModuleJson = Join-Path $layout.DataDir 'Data' 'modules' $PlanBModuleId 'module.json'
  $layout.OptionsFile = Join-Path $layout.DataDir 'Config' 'options.json'
  $layout.LicenseFile = Join-Path $layout.DataDir 'Config' 'license.json'
  $layout.VaultDir = Join-Path $layout.ToolDir 'vault'
  $layout.DashboardStateDir = Join-Path $layout.ToolDir 'dashboard'
  $layout.GmBrowserDir = Join-Path $layout.ToolDir 'gm-browser'
  $layout.AssistantEnv = Join-Path $layout.SecretsDir 'assistant-gm.env'
  return [pscustomobject]$layout
}

# Foundry's version from its package.json text ("14.368.0"), as generation.build ("14.368").
function Get-FoundryBuild([string]$PackageJsonText) {
  $pkg = $PackageJsonText | ConvertFrom-Json
  $v = [string]$pkg.version
  if ($v -match '^(\d+)\.(\d+)') { return "$($Matches[1]).$($Matches[2])" }
  return $null
}

# Whether this Foundry may open the world: the same generation and build as the world was last
# opened with (world.json coreVersion). A newer Foundry would migrate the world, and the Pi could
# then not open it again; an older one refuses it.
function Test-WorldVersion([string]$AppBuild, [string]$WorldCoreVersion) {
  if (-not $AppBuild) { return @{ Ok = $false; Message = 'Foundry is not installed in the Plan B app folder (restore.ps1 installs it)' } }
  if (-not $WorldCoreVersion) { return @{ Ok = $false; Message = 'the world has no coreVersion in world.json' } }
  $world = if ($WorldCoreVersion -match '^(\d+)\.(\d+)') { "$($Matches[1]).$($Matches[2])" } else { $WorldCoreVersion }
  if ($world -eq $AppBuild) { return @{ Ok = $true; Message = "Foundry $AppBuild matches the world" } }
  return @{ Ok = $false; Message = "Foundry here is $AppBuild, the world was last opened with ${world}: install Foundry $world into the app folder (restore.ps1 -FoundryZip <FoundryVTT-Node-$world.zip>)" }
}

# Whether unpacking the Foundry zip worked. Windows tar.exe cannot create the node_modules/.bin
# links in the zip (exit 1, "Invalid argument") although every real file is unpacked, and the app
# never starts anything through them on Windows. So a non-zero exit is fine when every complaint
# names a .bin path; any other complaint, or none, is a failure.
function Test-FoundryUnpack([int]$ExitCode, [string[]]$ErrorLines = @()) {
  $lines = @($ErrorLines | ForEach-Object { "$_".Trim() } | Where-Object { $_ })
  if ($ExitCode -eq 0) {
    # Exit 0 with output is unusual for tar -x (no -v): show it, do not fail on it.
    $warn = if ($lines.Count) { "tar printed $($lines.Count) line(s) although it exited 0; the first: $($lines[0])" } else { $null }
    return @{ Ok = $true; Skipped = 0; Message = 'unpacked'; Warning = $warn }
  }
  # A .bin line is only tolerated when it is the known complaint: the link could not be created.
  $isBin = { param($l) $l -match '[\\/]\.bin([\\/]|[''"\s:]|$)' -and $l -match "Can't create|Cannot create|Invalid argument" }
  $binLines = @($lines | Where-Object { & $isBin $_ })
  # bsdtar ends a run with per-entry errors with this summary line, which names no path.
  $summary = 'Error exit delayed from previous errors\.?$'
  $other = @($lines | Where-Object { -not (& $isBin $_) -and $_ -notmatch $summary })
  if ($binLines.Count -eq 0 -or $other.Count -gt 0) {
    $first = if ($other.Count) { $other[0] } elseif ($lines.Count) { $lines[0] } else { 'no error text' }
    return @{ Ok = $false; Skipped = 0; Message = "could not unpack the Foundry zip (tar exit ${ExitCode}): $first"; Warning = $null }
  }
  return @{ Ok = $true; Skipped = $binLines.Count; Message = "unpacked; skipped $($binLines.Count) node_modules/.bin link(s) Windows cannot create (not needed)"; Warning = $null }
}

function Move-WithRetry([string]$From, [string]$To, [int]$Tries = 3, [int]$PauseSeconds = 2) {
  # Move-Item that tries again after a pause (antivirus or an indexer can hold a folder right after a big unpack).
  # Returns $null on success, else the last error message.
  $err = $null
  for ($try = 1; $try -le $Tries; $try++) {
    try { Move-Item -LiteralPath $From -Destination $To -ErrorAction Stop; return $null }
    catch { $err = $_.Exception.Message; if ($try -lt $Tries) { Start-Sleep -Seconds $PauseSeconds } }
  }
  return $err
}

function Install-AppFolder([string]$NewApp, [string]$AppDir, [string]$Old, [int]$PauseSeconds = 2) {
  # Swap the unpacked Foundry ($NewApp) in for $AppDir; the old app folder moves to $Old first (when there was one).
  # Every failure throws a message that says which folder is where.
  $hadApp = Test-Path -LiteralPath $AppDir
  if ($hadApp) {
    $e = Move-WithRetry $AppDir $Old 3 $PauseSeconds
    if ($e) { throw "could not move the old app folder aside to $Old ($e); the old app folder is still in $AppDir; the unpacked new one is in $NewApp" }
  }
  $e = Move-WithRetry $NewApp $AppDir 3 $PauseSeconds
  if (-not $e) { return }
  if (-not $hadApp) { $state = "there was no app folder before, so $AppDir does not exist" }
  elseif (Test-Path -LiteralPath $AppDir) { $state = "something is in $AppDir now and the old app folder is in $Old" }
  else {
    $e2 = Move-WithRetry $Old $AppDir 3 $PauseSeconds
    $state = if ($e2) { "the old app folder could not be moved back ($e2) and is in $Old" } else { 'the old app folder is back' }
  }
  throw "could not move the new app folder into place ($e); $state; the unpacked new one is in $NewApp"
}

# Runs the unpack with native stderr captured and neither the error preference nor
# $PSNativeCommandUseErrorActionPreference (an experimental feature in pwsh 7.3, a normal but
# off-by-default variable from 7.4) turning a non-zero exit into a throw, then judges it with
# Test-FoundryUnpack.
# $LASTEXITCODE is cleared first, so an exit code left by an earlier native call never counts as
# this run's; a run that leaves none (the program did not start) is a failure.
function Invoke-FoundryUnpack([string]$Tar, [string[]]$TarArgs) {
  $run = & {
    $ErrorActionPreference = 'Continue'
    $PSNativeCommandUseErrorActionPreference = $false
    $global:LASTEXITCODE = $null
    $out = & $Tar @TarArgs 2>&1
    @{ Code = $(if ($null -eq $LASTEXITCODE) { -1 } else { [int]$LASTEXITCODE }); Lines = @($out | ForEach-Object { "$_" }) }
  }
  return Test-FoundryUnpack ([int]$run.Code) $run.Lines
}

# The module manifest text with the default bridge port flag set (rehearsal) or removed (game
# night: the release default, 31415). The module reads the flag only while the world has no
# stored port (scripts/plan-b check.ps1 says when the link does not come up).
function Set-ModulePortFlag([string]$ModuleJsonText, $Port) {
  $m = $ModuleJsonText | ConvertFrom-Json -AsHashtable
  if (-not $m.Contains('flags') -or $null -eq $m.flags) { $m.flags = [ordered]@{} }
  if (-not $m.flags.Contains($PlanBModuleId) -or $null -eq $m.flags[$PlanBModuleId]) { $m.flags[$PlanBModuleId] = [ordered]@{} }
  if ($null -eq $Port) {
    $m.flags[$PlanBModuleId].Remove('defaultServerPort')
    if ($m.flags[$PlanBModuleId].Count -eq 0) { $m.flags.Remove($PlanBModuleId) }
    if ($m.flags.Count -eq 0) { $m.Remove('flags') }
  } else {
    $m.flags[$PlanBModuleId].defaultServerPort = [int]$Port
  }
  return ($m | ConvertTo-Json -Depth 20)
}

# Foundry's options.json text for Plan B: its port, no UPnP, and the public name when the spare
# tunnel is used (Foundry then builds invitation links with https://<name>, as on the Pi after
# Part C step 7). Keeps every other option that is already there.
function Update-FoundryOptions([string]$OptionsText, [int]$Port, [string]$DataPath, [string]$PublicHost) {
  $o = if ($OptionsText) { $OptionsText | ConvertFrom-Json -AsHashtable } else { [ordered]@{} }
  $o.port = $Port
  $o.dataPath = $DataPath
  $o.upnp = $false
  $o.updateChannel = 'stable'
  if ($PublicHost) {
    $o.hostname = $PublicHost
    $o.proxySSL = $true
    $o.proxyPort = 443
  } else {
    $o.hostname = $null
    $o.proxySSL = $false
    $o.proxyPort = $null
  }
  return ($o | ConvertTo-Json -Depth 10)
}

# KEY=VALUE lines (systemd EnvironmentFile style: # comments, optional quotes) as a hashtable.
function ConvertFrom-EnvText([string]$Text) {
  $h = @{}
  foreach ($line in ($Text -split "`r?`n")) {
    $t = $line.Trim()
    if (-not $t -or $t.StartsWith('#')) { continue }
    $i = $t.IndexOf('=')
    if ($i -lt 1) { continue }
    $key = $t.Substring(0, $i).Trim()
    $value = $t.Substring($i + 1).Trim()
    if ($value.Length -ge 2 -and (($value[0] -eq '"' -and $value[-1] -eq '"') -or ($value[0] -eq "'" -and $value[-1] -eq "'"))) {
      $value = $value.Substring(1, $value.Length - 2)
    }
    $h[$key] = $value
  }
  return $h
}

# A point in time as a UTC DateTime, from a DateTime, a DateTimeOffset or ISO 8601 text. A start time
# read back from state.json is a DateTime already (ConvertFrom-Json turns ISO text into one); its text
# form is in the local culture, so it must never go through [string] and an invariant parse.
function ConvertTo-PlanBUtc($Value) {
  if ($Value -is [datetime]) { return $Value.ToUniversalTime() }
  if ($Value -is [datetimeoffset]) { return $Value.UtcDateTime }
  return [datetime]::Parse([string]$Value, [Globalization.CultureInfo]::InvariantCulture, 'RoundtripKind').ToUniversalTime()
}

# What stop.ps1 does with one recorded service, from facts alone. start.ps1 records the pid of the
# wrapper shell it starts each service in, with the wrapper's start time; the wrapper's command
# line holds the service's own log file under <Root>\logs, which no other program has.
#   Exists          a process with the pid runs
#   StartTime       its start time (UTC ISO 8601), $null when it cannot be read
#   RecordedStart   the start time start.ps1 recorded
#   CommandLine     its command line, $null when it cannot be read
#   Marker          the service's log file path
# Action: gone (nothing to stop), stop (ours: stop it and its children), reused (another program has
# the pid now: forget it), unknown (cannot tell: leave it, keep the pid, say so).
function Resolve-PlanBStop([hashtable]$F) {
  if (-not $F.Exists) { return @{ Action = 'gone'; Message = 'not running' } }
  if ($F.StartTime -and $F.RecordedStart) {
    $a = ConvertTo-PlanBUtc $F.StartTime
    $r = ConvertTo-PlanBUtc $F.RecordedStart
    if ([math]::Abs(($a - $r).TotalSeconds) -gt 2) {
      return @{ Action = 'reused'; Message = 'not running (its pid now belongs to another program)' }
    }
  }
  if ($null -eq $F.CommandLine) {
    return @{ Action = 'unknown'; Message = 'its command line cannot be read, so it is left alone; the pid is kept' }
  }
  if ($F.CommandLine.IndexOf([string]$F.Marker, [StringComparison]::OrdinalIgnoreCase) -ge 0) {
    if (-not $F.StartTime -and $F.RecordedStart) {
      return @{ Action = 'unknown'; Message = 'its start time cannot be read, so it is left alone; the pid is kept' }
    }
    return @{ Action = 'stop'; Message = 'ours' }
  }
  return @{ Action = 'reused'; Message = 'not running (its pid now belongs to another program)' }
}

# Whether stop.ps1 -Clean (and restore.ps1, which replaces the copy) may delete the data in the root.
# HasData: one of the folders it would delete exists. Data with no restore recorded in state.json is
# not Plan B's copy and is never deleted. A rehearsal's copy is a copy of a backup and may go. Data a
# game night was played on must reach the Pi first (runbook, "After the night"): without
# -PushedBack the clean refuses.
function Resolve-PlanBClean($State, [switch]$PushedBack, [bool]$HasData = $true) {
  if (-not $HasData) { return @{ Ok = $true; Message = 'nothing to delete' } }
  if (-not $State -or -not $State.PSObject.Properties['restoredAt'] -or -not $State.restoredAt) {
    return @{ Ok = $false; Message = 'this folder holds data, but state.json records no Plan B restore: it is not a copy restore.ps1 made, so nothing is deleted. Check the -Root you gave.' }
  }
  $played = $State.PSObject.Properties['played'] -and $State.played
  if ($played -and -not $PushedBack) {
    return @{ Ok = $false; Message = "this Plan B data was played on (game night $($State.playedAt)). Push the world back to the Pi first (docs/dev/PLAN-B.md, ""After the night""), then run stop.ps1 -Clean -PushedBack." }
  }
  return @{ Ok = $true; Message = 'ok' }
}

# Whether start.ps1 -GameNight may take the Pi's ports (D-119: only while the Pi is down). Answering:
# the Pi addresses where Foundry answered. Tailscale: this PC's Tailscale, 'online', 'offline' or
# 'missing'. Without Tailscale the check cannot see the Pi from outside the home network, so it
# counts only when the user says the Pi is unplugged (-PiUnplugged). An answer always refuses.
function Resolve-PiDown([string[]]$Answering = @(), [string]$Tailscale = 'online', [switch]$PiUnplugged) {
  $up = @($Answering | Where-Object { $_ })
  if ($up.Count) {
    return @{ Ok = $false; Message = "the Pi's Foundry answers on $($up -join ', '). Plan B is for a Pi that is down; two copies of the world would split the game. If the Pi is up but broken, unplug it (or stop its Foundry), then start again." }
  }
  if ($Tailscale -ne 'online' -and -not $PiUnplugged) {
    $why = if ($Tailscale -eq 'missing') { 'Tailscale is not installed on this PC' } else { 'this PC''s Tailscale is not connected' }
    return @{ Ok = $false; Message = "$why, so this check cannot see the Pi when you are away from home. Connect Tailscale and start again, or unplug the Pi and start with -PiUnplugged." }
  }
  return @{ Ok = $true; Message = 'the Pi does not answer' }
}

# Which services start.ps1 waited for in vain: Listening maps a service name to whether its port
# came up. Empty when all did.
function Get-PlanBDeadServices($Listening) {
  return , @($Listening.Keys | Where-Object { -not $Listening[$_] })
}

# Whether push-back.ps1 may build the bundle that takes a played Plan B world back to the Pi, and with
# what (docs/dev/PLAN-B.md, "After the night"). Running: the recorded services that still run (stop.ps1
# first: Foundry's LevelDB is in use while it runs). Returns Ok, Message and, when Ok: World, BasedOn (the
# Pi backup's time in UTC, ISO 8601 with milliseconds, for stage 11's change check) and FoundryPort (the
# port start.ps1 last used, 30000 when none is recorded).
function Resolve-PlanBPushBack($State, [string[]]$Running = @()) {
  if (-not $State -or -not $State.PSObject.Properties['restoredAt'] -or -not $State.restoredAt) {
    return @{ Ok = $false; Message = 'state.json records no Plan B restore: there is nothing to push back' }
  }
  $played = $State.PSObject.Properties['played'] -and $State.played
  if (-not $played) {
    return @{ Ok = $false; Message = 'this Plan B copy was never played on a game night (start.ps1 -GameNight): the Pi already has everything in it, so there is nothing to push back' }
  }
  $up = @($Running | Where-Object { $_ })
  if ($up.Count) {
    return @{ Ok = $false; Message = "Plan B still runs ($($up -join ', ')): run .\scripts\plan-b\stop.ps1 first (Foundry's database is in use while it runs)" }
  }
  $world = if ($State.PSObject.Properties['world']) { [string]$State.world } else { '' }
  if ($world -notmatch '^[a-z0-9-]+$') { return @{ Ok = $false; Message = "state.json names no valid world ('$world')" } }
  $snap = if ($State.PSObject.Properties['snapshot']) { $State.snapshot } else { $null }
  if (-not $snap -or -not $snap.PSObject.Properties['time'] -or -not $snap.time) {
    return @{ Ok = $false; Message = 'state.json records no snapshot time, so the Pi''s world cannot be checked for later changes' }
  }
  $basedOn = (ConvertTo-PlanBUtc $snap.time).ToString('yyyy-MM-ddTHH:mm:ss.fffZ', [Globalization.CultureInfo]::InvariantCulture)
  $port = 30000
  if ($State.PSObject.Properties['ports'] -and $State.ports -and $State.ports.PSObject.Properties['Foundry'] -and $State.ports.Foundry) {
    $port = [int]$State.ports.Foundry
  }
  return @{ Ok = $true; Message = 'ok'; World = $world; BasedOn = $basedOn; FoundryPort = $port; PlayedAt = [string]$State.playedAt }
}

# The modules a push-back names as already on the Pi (push-world.ps1 -PiModules): the given ones, plus every module
# the world has switched on that is not shipped, has a module.json in the restored copy (Installed) and came with the
# restore (Recorded). The bridge module (stage 5 installs it) and ddb-importer (it stays on this PC) never.
function Get-PlanBPiModules([string[]]$Given = @(), [string[]]$Active = @(), [string[]]$Shipped = @(), [string[]]$Installed = @(), [string[]]$Recorded = @()) {
  $out = [System.Collections.Generic.List[string]]::new()
  foreach ($id in @($Given)) { if ($id -and $out -notcontains $id) { $out.Add($id) } }
  foreach ($id in @($Active)) {
    if (-not $id -or $out -contains $id -or $Shipped -contains $id -or $id -in $PlanBModuleId, 'ddb-importer') { continue }
    if ($Installed -contains $id -and $Recorded -contains $id) { $out.Add($id) }
  }
  return , $out.ToArray()
}

# Whether start.ps1 -GameNight may play this restored copy. A copy played today or yesterday resumes (a night that
# runs past midnight, a restart). A copy played before that may not be back on the Pi, and a copy never played whose
# backup is more than 36 hours old would take the game back further than one night: both refuse without -AllowOld.
# A copy restore.ps1 recorded as a deliberate old point (-AllowOld or -Snapshot) is not asked again until it is played,
# for 24 hours after that restore: an older choice (a rehearsal weeks ago) refuses like any other.
# Returns Ok, Message, and Warning when an old or played copy is let through.
function Resolve-PlanBRestoreAge($State, [datetime]$Now, [switch]$AllowOld) {
  $played = $State.PSObject.Properties['played'] -and $State.played
  if ($played) {
    $value = if ($State.PSObject.Properties['playedAt']) { $State.playedAt } else { $null }
    $day = $null
    if ($value -is [datetime]) { $day = $value.Date }
    elseif ([string]$value -match '^\d{4}-\d{2}-\d{2}') { $day = [datetime]::ParseExact($Matches[0], 'yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture) }
    if ($day -and $day -ge $Now.Date.AddDays(-1)) { return @{ Ok = $true; Message = 'played today or yesterday: going on with it'; Warning = $null } }
    $when = if ($day) { $day.ToString('yyyy-MM-dd') } else { 'an unknown date' }
    $why = "this copy was played on a game night on $when and is still here, so it was never pushed back to the Pi and cleaned away"
    $todo = 'push it back first (docs/dev/PLAN-B.md, "After the night"), then stop.ps1 -Clean -PushedBack and restore.ps1'
  } else {
    $hours = ($Now.ToUniversalTime() - (ConvertTo-PlanBUtc $State.snapshot.time)).TotalHours
    if ($hours -le 36) { return @{ Ok = $true; Message = 'the backup is recent'; Warning = $null } }
    $why = "the restored copy is from a backup $([math]::Round($hours, 1)) hours old (more than 36)"
    $todo = 'run restore.ps1 for the newest backup'
    if ($State.PSObject.Properties['oldAccepted'] -and $State.oldAccepted -and
        $State.PSObject.Properties['restoredAt'] -and $State.restoredAt -and
        ($Now.ToUniversalTime() - (ConvertTo-PlanBUtc $State.restoredAt)).TotalHours -lt 24) {
      return @{ Ok = $true; Message = 'chosen at restore'; Warning = "${why}: going on, because restore.ps1 was told to (-AllowOld or -Snapshot)" }
    }
  }
  if ($AllowOld) { return @{ Ok = $true; Message = 'allowed by -AllowOld'; Warning = "${why}: going on because of -AllowOld" } }
  return @{ Ok = $false; Message = "${why}: $todo. To play this copy anyway: start.ps1 -GameNight -AllowOld."; Warning = $null }
}

# One line when the restored copy's bridge module (the Pi's version) and the tool in this checkout (shared/dist, what
# runs the bridge and the dashboard here) differ; $null when they are the same or one cannot be read.
function Get-PlanBVersionNote([string]$ModuleJsonText, [string]$VersionJsText) {
  try { $module = [string]($ModuleJsonText | ConvertFrom-Json).version } catch { return $null }
  if ($VersionJsText -notmatch 'TOOL_VERSION\s*=\s*[''"]([^''"]+)[''"]') { return $null }
  $here = $Matches[1]
  if (-not $module -or $module -eq $here) { return $null }
  return "the restored copy has the bridge module $module (the Pi's), the tool that runs here is $here"
}

# --- processes, files and network (not unit tested, but the restore record is, on temporary folders) --------------

function Get-PlanBToolVersionNote($Layout) {
  $versionJs = Join-Path $PlanBRepoRoot 'shared' 'dist' 'version.js'
  if (-not (Test-Path -LiteralPath $Layout.ModuleJson) -or -not (Test-Path -LiteralPath $versionJs)) { return $null }
  return Get-PlanBVersionNote (Get-Content -LiteralPath $Layout.ModuleJson -Raw) (Get-Content -LiteralPath $versionJs -Raw)
}

# The record of a restore: "# snapshot <id>", then "path<TAB>size<TAB>mtime in Unix seconds" for every file under
# the Data folder, relative to it with forward slashes (world-refs.mjs --restored reads it). Returns the file count.
function Write-PlanBRestoredList([string]$DataRoot, [string]$SnapshotId, [string]$OutFile) {
  $base = (Resolve-Path -LiteralPath $DataRoot).ProviderPath.TrimEnd('\', '/')
  $lines = [System.Collections.Generic.List[string]]::new()
  $lines.Add("# snapshot $SnapshotId")
  foreach ($f in [System.IO.DirectoryInfo]::new($base).EnumerateFiles('*', [System.IO.SearchOption]::AllDirectories)) {
    $rel = $f.FullName.Substring($base.Length + 1).Replace('\', '/')
    $lines.Add("$rel`t$($f.Length)`t$([DateTimeOffset]::new($f.LastWriteTimeUtc).ToUnixTimeSeconds())")
  }
  Set-Content -LiteralPath $OutFile -Value $lines -Encoding utf8NoBOM
  return $lines.Count - 1
}

# Whether the record belongs to the restored snapshot, and the ids of the modules it holds files of.
function Read-PlanBRestoredList([string]$Path, [string]$SnapshotId) {
  if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) {
    return @{ Ok = $false; Message = "no restore record at $Path (restore.ps1 writes it)"; Modules = @() }
  }
  $first = $null
  $modules = [System.Collections.Generic.HashSet[string]]::new()
  foreach ($line in [System.IO.File]::ReadLines((Resolve-Path -LiteralPath $Path).ProviderPath)) {
    if ($null -eq $first) { $first = $line; continue }
    if ($line -match '^modules/([^/\t]+)/') { [void]$modules.Add($Matches[1]) }
  }
  if (-not $SnapshotId -or $first -ne "# snapshot $SnapshotId") {
    return @{ Ok = $false; Message = "the restore record at $Path is not of the backup state.json names"; Modules = @() }
  }
  return @{ Ok = $true; Message = 'ok'; Modules = @($modules) }
}

# This PC's Tailscale: 'online', 'offline' or 'missing' (from tailscale status --json).
function Get-PlanBTailscaleState {
  $exe = (Get-Command tailscale -ErrorAction SilentlyContinue).Source
  if (-not $exe -and $IsWindows) {
    $exe = Join-Path $env:ProgramFiles 'Tailscale' 'tailscale.exe'
    if (-not (Test-Path -LiteralPath $exe)) { $exe = $null }
  }
  if (-not $exe) { return 'missing' }
  try {
    $s = (& $exe status --json 2>$null) -join "`n" | ConvertFrom-Json
    if ($s.BackendState -eq 'Running' -and $s.Self -and $s.Self.Online) { return 'online' }
  } catch { }
  return 'offline'
}

function Test-PlanBPortOpen([int]$Port, [string]$HostName = '127.0.0.1', [int]$TimeoutMs = 300) {
  $client = [System.Net.Sockets.TcpClient]::new()
  try {
    $task = $client.ConnectAsync($HostName, $Port)
    return ($task.Wait($TimeoutMs) -and $client.Connected)
  } catch {
    return $false
  } finally {
    $client.Dispose()
  }
}

function Wait-PlanBPort([int]$Port, [int]$TimeoutSeconds) {
  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  while ((Get-Date) -lt $deadline) {
    if (Test-PlanBPortOpen $Port) { return $true }
    Start-Sleep -Milliseconds 500
  }
  return $false
}

function Read-PlanBState($Layout) {
  if (-not (Test-Path -LiteralPath $Layout.StateFile)) { return $null }
  return Get-Content -LiteralPath $Layout.StateFile -Raw | ConvertFrom-Json
}

function Write-PlanBState($Layout, $State) {
  New-Item -ItemType Directory -Force -Path $Layout.Root | Out-Null
  $State | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath $Layout.StateFile
}

# Set or add one property on a state object from ConvertFrom-Json.
function Set-StateValue($State, [string]$Name, $Value) {
  if ($State.PSObject.Properties[$Name]) { $State.$Name = $Value } else { $State | Add-Member NoteProperty $Name $Value }
}

# restic.exe: PATH, then winget's link folder and package folder (as pull-restic.ps1 does).
function Find-PlanBRestic([string]$Restic) {
  if ($Restic) {
    if (-not (Test-Path -LiteralPath $Restic)) { throw "restic not found at $Restic" }
    return $Restic
  }
  $cmd = Get-Command restic -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  if ($env:LOCALAPPDATA) {
    $link = Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Links\restic.exe'
    if (Test-Path $link) { return $link }
    $pkg = Get-ChildItem (Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Packages') -Filter 'restic.restic_*' -Directory -ErrorAction SilentlyContinue |
      ForEach-Object { Get-ChildItem $_.FullName -Filter 'restic*.exe' } | Sort-Object Name -Descending | Select-Object -First 1
    if ($pkg) { return $pkg.FullName }
  }
  throw 'restic is not installed: winget install restic.restic'
}

# The Foundry build in the app folder ("14.368"), or $null.
function Get-PlanBAppBuild($Layout) {
  $pkg = Join-Path $Layout.AppDir 'package.json'
  if (-not (Test-Path -LiteralPath $pkg)) { return $null }
  return Get-FoundryBuild (Get-Content -LiteralPath $pkg -Raw)
}

function Get-PlanBWorldCoreVersion($Layout, [string]$World) {
  $file = Join-Path $Layout.WorldsDir $World 'world.json'
  if (-not (Test-Path -LiteralPath $file)) { return $null }
  return [string]((Get-Content -LiteralPath $file -Raw | ConvertFrom-Json).coreVersion)
}

# Portable Node builds unpacked under <Root>\node (the zip from nodejs.org, newest first), so a
# Foundry that needs a newer Node than the PC's installed one does not need the PC's Node changed.
function Get-PlanBPortableNodes($Layout) {
  $dir = Join-Path $Layout.Root 'node'
  if (-not (Test-Path -LiteralPath $dir)) { return @() }
  return @(Get-ChildItem -LiteralPath $dir -Directory -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -match '^node-v(\d+\.\d+\.\d+)-' } |
    Sort-Object { [version]($_.Name -replace '^node-v(\d+\.\d+\.\d+)-.*$', '$1') } -Descending |
    ForEach-Object { Join-Path $_.FullName 'node.exe' } |
    Where-Object { Test-Path -LiteralPath $_ })
}

# A Node that satisfies Foundry's engines.node (Foundry 14 needs 24). The bridge, the dashboard
# and the Assistant GM run on the same Node, as on the Pi. Plan B's own portable Node comes first.
function Get-PlanBNodeExe($Layout) {
  $pkg = Join-Path $Layout.AppDir 'package.json'
  $range = if (Test-Path -LiteralPath $pkg) { (Get-Content -LiteralPath $pkg -Raw | ConvertFrom-Json).engines.node } else { $null }
  $min = if ($range -match '>=\s*(\d+\.\d+\.\d+)') { [version]$Matches[1] } else { [version]'24.0.0' }
  $max = if ($range -match '<\s*(\d+\.\d+\.\d+)') { [version]$Matches[1] } else { $null }
  $candidates = @(Get-PlanBPortableNodes $Layout)
  $candidates += @(Get-Command node -All -ErrorAction SilentlyContinue | ForEach-Object Source)
  if ($IsWindows) { $candidates += Join-Path $env:ProgramFiles 'nodejs' 'node.exe' }
  foreach ($exe in ($candidates | Where-Object { $_ -and (Test-Path $_) } | Select-Object -Unique)) {
    try {
      $text = (& $exe --version 2>$null | Select-Object -First 1)
      if ($text -match '^v(\d+\.\d+\.\d+)') {
        $v = [version]$Matches[1]
        if ($v -ge $min -and (-not $max -or $v -lt $max)) { return $exe }
      }
    } catch { }
  }
  throw "No Node.js matching Foundry's requirement '$range': unpack the matching Node zip from nodejs.org into $(Join-Path $Layout.Root 'node') (or install it)."
}

# Headless Edge or Chrome for the Assistant GM.
function Get-PlanBChromium {
  $paths = @()
  if ($IsWindows) {
    $paths += Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'
    $paths += Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe'
    $paths += Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'
  } else {
    $paths += '/usr/bin/chromium', '/usr/bin/google-chrome'
  }
  return $paths | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
}

function Get-PlanBCommandLine([int]$ProcessId) {
  try {
    $p = Get-CimInstance Win32_Process -Filter "ProcessId=$ProcessId" -ErrorAction Stop
    if ($p -and $p.CommandLine) { return [string]$p.CommandLine }
  } catch { }
  return $null
}

function Get-PlanBStartTime([int]$ProcessId) {
  try {
    return (Get-Process -Id $ProcessId -ErrorAction Stop).StartTime.ToUniversalTime().ToString('o')
  } catch {
    return $null
  }
}

# The spare tunnel's CURRENT state from the lines of cloudflared's log. Each connection (connIndex=N) is up after
# "Registered tunnel connection" and down after a later "Unregistered tunnel connection", "Connection terminated" or
# "Retrying connection", so a tunnel that dropped an hour ago is not reported as connected because the log once said
# so. Connected = at least one connection is up now.
function Get-PlanBTunnelState([string[]]$Lines) {
  $conn = @{}
  foreach ($line in @($Lines)) {
    if ($line -notmatch 'connIndex=(\d+)') { continue }
    $idx = $Matches[1]
    if ($line -match 'Registered tunnel connection') { $conn[$idx] = $true }
    elseif ($line -match 'Unregistered tunnel connection|Connection terminated|Retrying connection') { $conn[$idx] = $false }
  }
  $up = @($conn.Values | Where-Object { $_ }).Count
  $message = if ($conn.Count -eq 0) { 'no connection to Cloudflare registered yet' }
  elseif ($up -gt 0) { "$up of $($conn.Count) connection(s) to Cloudflare are up" }
  else { 'all connections to Cloudflare are down (the last log lines say it dropped)' }
  return [pscustomobject]@{ Connected = ($up -gt 0); Up = $up; Seen = $conn.Count; Message = $message }
}

# Make a file or folder readable and writable by the current user only.
function Protect-PlanBPath([string]$Path) {
  if (-not $IsWindows) { return }
  $me = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
  $grant = if (Test-Path -LiteralPath $Path -PathType Container) { "${me}:(OI)(CI)F" } else { "${me}:F" }
  & icacls.exe $Path /inheritance:r /grant:r $grant | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "could not restrict the permissions of $Path" }
}
