#Requires -Version 7
<#
.SYNOPSIS
  Rebuild drill: rebuild the Orange Pi from the stage scripts and the newest backup, in a Docker
  container on this PC (docs/dev/PI-SETUP.md, "Rebuild drill"). Never contacts the Pi.

.DESCRIPTION
  1. Reads the newest snapshot of the PC's restic copy (E:\PiBackup\restic) on this PC into a
     scratch folder, proving this PC can read its own backups.
  2. Starts an ARM64 Debian 13 container named like the Pi (host name foundry-pi: the Foundry
     licence is bound to it), limited to -Cpus CPUs.
  3. Runs stages 1 to 3, restores the snapshot (restore.sh), then stages 5 to 8, the container-capable
     later stages (10, 16, 20, 21, 27, 29 to 33, 35) and checks the result (check.sh). Stage 4 (Tailscale login) and stage 9 (a second SSH connection) need a
     person and a real Pi, so they are skipped. Wall time per stage goes to the report.
  4. Leaves the container stopped, not removed.

  The backup repository and its password file are mounted read-only; restic runs with --no-lock.
  Nothing is written to E:\PiBackup. Restored secrets stay in the container and in the scratch
  folder; the script prints none. It never touches an existing container, image or volume (every
  name starts with pi-drill-), publishes no port unless -HostPort is given, and needs no
  administrator rights.

  Without -ToolRef it builds the newest release tag, which proves the newest release rebuilds, not the exact build the
  Pi runs (the backup does not hold .tool-ref): pass -ToolRef <tag> for an exact rebuild.

  Run it from the repo folder. Takes about 13 minutes (measured 790 s on 2026-11-24; most of it the build in stage 5), plus Docker's first image pull.

.EXAMPLE
  .\scripts\pi\rebuild-drill.ps1
  .\scripts\pi\rebuild-drill.ps1 -HostPort 30090 -ToolRef v0.22.0
  .\scripts\pi\rebuild-drill.ps1 -SyncthingSide Compose   # once the Pi runs Syncthing as a container
#>
[CmdletBinding()]
param(
  [string]$Name = ('pi-drill-' + (Get-Date -Format 'yyyyMMdd-HHmm')),
  [string]$FoundryZip = (Join-Path $env:USERPROFILE 'Downloads\FoundryVTT-Node-14.368.zip'),
  [string]$Repo = 'E:\PiBackup\restic',
  [string]$PassFile = (Join-Path $env:APPDATA 'foundry-ai-tool\restic-pc.pass'),
  [string]$Scratch = ('E:\Restore\' + (Get-Date -Format 'yyyy-MM-dd') + '-drill'),
  # Empty = the newest release tag (stage 5 finds it); set it to build a specific tag, branch or commit.
  [string]$ToolRef = '',
  [string]$Snapshot = 'latest',
  [string]$Image = 'debian:trixie',
  [int]$Cpus = 4,
  # Publish Foundry on 127.0.0.1:<port> (30090 is free; never a test server's port in scripts/test-env/servers.json, or 31414 to 31416).
  [int]$HostPort = 0,
  # Where the real Pi runs Syncthing: the host unit, or (after 24-compose.sh MODE=syncthing) the Compose service. The drill
  # never contacts the Pi, so it cannot read this: pass Compose once the Pi has moved Syncthing.
  [ValidateSet('Unit', 'Compose')][string]$SyncthingSide = 'Unit',
  [switch]$SkipPcRestore,
  # Test hook: the restic program to call (default: found automatically).
  [string]$Restic = ''
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$remoteDir = Join-Path $repoRoot 'scripts\pi\remote'
$drillDir = Join-Path $repoRoot 'scripts\pi\drill'
$timings = [System.Collections.Generic.List[string]]::new()
$totalStart = Get-Date

function Write-Step([string]$Text) { Write-Host ("==> " + $Text) -ForegroundColor Cyan }

function Invoke-Native {
  # Runs a native command, throws on a non-zero exit code.
  param([string]$File, [string[]]$Arguments)
  & $File @Arguments
  if ($LASTEXITCODE -ne 0) { throw "$File $($Arguments -join ' ') failed with exit code $LASTEXITCODE" }
}

function Invoke-Timed([string]$Label, [scriptblock]$Block) {
  $start = Get-Date
  & $Block
  $seconds = [int]((Get-Date) - $start).TotalSeconds
  $timings.Add(('{0,-34} {1,6} s' -f $Label, $seconds))
}

function Invoke-InContainer([string]$Command) {
  Invoke-Native docker @('exec', $Name, 'bash', '-c', $Command)
}

# --- preflight -------------------------------------------------------------------------------
Write-Step 'preflight'
foreach ($p in @($FoundryZip, $PassFile)) {
  if (-not (Test-Path -LiteralPath $p -PathType Leaf)) { throw "missing file: $p" }
}
if (-not (Test-Path -LiteralPath (Join-Path $Repo 'config'))) { throw "$Repo is not a restic repository" }
if (-not $Name.StartsWith('pi-drill-')) { throw "-Name must start with pi-drill- (so no other container is ever touched)" }
if (Test-Path -LiteralPath $Scratch) { throw "$Scratch exists already: pick another -Scratch (nothing is overwritten)" }
if ($HostPort -gt 0) {
  # The forbidden list lives in shared/ports.json (generated from shared/src/ports.ts). 3190 is not in it: it was in the
  # drill's own literal list before that file existed (owner unknown), so it stays refused.
  $forbiddenPorts = @((Get-Content (Join-Path (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) 'shared/ports.json') -Raw | ConvertFrom-Json).forbidden) + 3190
  if ($HostPort -in $forbiddenPorts) { throw "port $HostPort is not free to use" }
}
$existing = docker ps -a --filter "name=^$Name$" --format '{{.Names}}'
if ($existing) { throw "a container named $Name exists already: pick another -Name" }
Invoke-Native docker @('version', '--format', '{{.Server.Version}}')
if (-not $Restic) {
  $cmd = Get-Command restic -ErrorAction SilentlyContinue
  if ($cmd) { $Restic = $cmd.Source } else {
    $Restic = (Get-ChildItem (Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Packages\restic*') -Recurse -Filter 'restic*.exe' -ErrorAction SilentlyContinue |
        Select-Object -First 1).FullName
  }
}
if (-not $Restic) { throw 'restic is not installed (winget install restic.restic)' }

# --- 1. read the backup on this PC ----------------------------------------------------------
if (-not $SkipPcRestore) {
  Write-Step "restoring $Snapshot from $Repo into $Scratch (read-only, --no-lock)"
  Invoke-Timed 'PC: restic restore to scratch' {
    New-Item -ItemType Directory -Path $Scratch | Out-Null
    $oldRepo = $env:RESTIC_REPOSITORY
    $oldPass = $env:RESTIC_PASSWORD_FILE
    try {
      $env:RESTIC_REPOSITORY = $Repo
      $env:RESTIC_PASSWORD_FILE = $PassFile
      & $Restic snapshots --no-lock --compact
      # Windows cannot create the symlink in Chromium's pulse folder (no privilege); it is not needed.
      & $Restic restore $Snapshot --no-lock --target $Scratch --exclude '/var/lib/foundry-ai-tool/.config/pulse'
      if ($LASTEXITCODE -ne 0) { throw 'restic restore on this PC failed' }
    } finally {
      # Put the caller's own restic settings back (null removes the variable again).
      $env:RESTIC_REPOSITORY = $oldRepo
      $env:RESTIC_PASSWORD_FILE = $oldPass
    }
    $worlds = Get-ChildItem (Join-Path $Scratch 'var\lib\foundry\Data\worlds') -Directory
    if (-not ($worlds | Where-Object { Test-Path (Join-Path $_.FullName 'world.json') })) { throw 'no world.json in the restored worlds' }
    Write-Host ('    worlds on this PC: ' + (($worlds | ForEach-Object Name) -join ', '))
  }
}

# --- 2. the container ------------------------------------------------------------------------
Write-Step "starting $Name (ARM64 Debian 13, host name foundry-pi, $Cpus CPUs)"
$run = @('run', '-d', '--name', $Name, '--hostname', 'foundry-pi', '--platform', 'linux/arm64', '--cpus', "$Cpus",
  '-v', "${remoteDir}:/stages:ro", '-v', "${drillDir}:/drill-scripts:ro",
  '-v', "${Repo}:/drill/pc-repo:ro", '-v', "${PassFile}:/drill/restic-pc.pass:ro")
if ($HostPort -gt 0) {
  $run += @('-p', "127.0.0.1:${HostPort}:30000")
}
$run += @($Image, 'sleep', 'infinity')
Invoke-Timed 'container start' { Invoke-Native docker $run | Out-Null }

function Invoke-Stage([string]$File, [string]$Extra = '') {
  Invoke-Timed "stage $File" { Invoke-InContainer "$(if ($ToolRef) { "TOOL_REF=$ToolRef " })$Extra bash /drill-scripts/stage.sh $File" }
}

$checkOk = $true
try {
  Invoke-Native docker @('cp', $FoundryZip, "${Name}:/root/foundryvtt.zip")
  Invoke-Native docker @('cp', (Join-Path $remoteDir 'assistant-gm.mjs'), "${Name}:/root/assistant-gm.mjs")
  # Files that stages 29 and 35 expect in /root (the header of each says to scp them first).
  foreach ($f in 'scripts\who-uses-what.mjs', 'scripts\pi\who-uses-what-push.sh', 'scripts\gamenight-watch.mjs', 'scripts\gamenight-watch-pi.mjs') {
    Invoke-Native docker @('cp', (Join-Path $repoRoot $f), "${Name}:/root/")
  }

  # --- 3. stages and restore -------------------------------------------------------------------
  foreach ($s in '1-health.sh', '2-node.sh', '3-foundry.sh') { Write-Step $s; Invoke-Stage $s }
  Write-Step 'restore the newest snapshot (before stage 6, so the old restic password is kept)'
  Invoke-Timed 'restore (restic in the container)' {
    Invoke-InContainer "PC_REPO=/drill/pc-repo PC_PASS=/drill/restic-pc.pass SNAPSHOT=$Snapshot bash /drill-scripts/restore.sh"
  }
  foreach ($s in '5-tool.sh', '6-backup.sh', '7-vault.sh', '8-recorder.sh') { Write-Step $s; Invoke-Stage $s }

  # Later stages a real rebuild runs after stage 8 and that work in a container (each ran in the 2026-11-24 drill).
  # Syncthing must answer for 20, 21 and 31, so it is started from its unit file first. 20 and 31 are read-only
  # reports; 21 runs with SETUP=1 (it writes the dashboard drop-in; the backup does not hold it). Not here: see
  # docs/dev/pi/backups-and-storage.md, "Rebuild drill", for each stage left out and why.
  # -SyncthingSide says where the real Pi runs it: Unit (the host unit, started from its unit file) or Compose (after
  # 24-compose.sh MODE=syncthing: started the Compose way, same flags and home, no unit file).
  Write-Step "Syncthing for the later stages ($SyncthingSide)"
  Invoke-InContainer "bash /drill-scripts/start-syncthing.sh $($SyncthingSide.ToLowerInvariant()); sleep 15"
  foreach ($s in '10-space-check.sh', '16-board-status.sh', '20-vault-sync.sh', '27-bot-status.sh', '29-gamenight-watch.sh', '30-player-connector.sh',
    '31-gm-vault-peers.sh', '32-crash-guard.sh', '33-obsidian-plugin.sh', '35-who-uses-what.sh') { Write-Step $s; Invoke-Stage $s }
  Write-Step '21-player-vault.sh (SETUP=1)'; Invoke-Stage '21-player-vault.sh' 'SETUP=1'

  # --- 4. start and check ----------------------------------------------------------------------
  Write-Step 'start the services and check'
  Invoke-Timed 'start and check' {
    & docker exec $Name bash /drill-scripts/check.sh
    if ($LASTEXITCODE -ne 0) { $script:checkOk = $false }
  }
} finally {
  # Whatever happened, stop the container (never remove it: the user keeps it for inspection).
  docker stop $Name 2>&1 | Out-Null
  Write-Host ''
  Write-Host "Left for you (nothing was deleted): container $Name (stopped; docker rm when done), and the" -ForegroundColor Yellow
  Write-Host "earlier pi-drill-* containers and images. Scratch folder: $Scratch (if it exists). It holds the" -ForegroundColor Yellow
  Write-Host 'RESTORED SECRETS (the Foundry licence, /etc/foundry-ai-tool, tokens); so does each drill container.' -ForegroundColor Yellow
  Write-Host 'Delete them yourself when you are done; keep them private until then.' -ForegroundColor Yellow
}

$size = docker ps -a --size --filter "name=^$Name$" --format '{{.Size}}'
$total = [int]((Get-Date) - $totalStart).TotalSeconds
$report = @(
  "Rebuild drill $(Get-Date -Format 'yyyy-MM-dd HH:mm')",
  "container $Name (stopped, not removed), size $size; snapshot $Snapshot; tool $ToolRef",
  "stages skipped: 4-tailscale (needs a login), 9-ssh-log (needs a second SSH connection); others cannot run in a container: see backups-and-storage.md",
  "NOT PROVEN: the move to Compose. This drill builds a Pi on systemd units (stages 1 to 8 and the later ones) and never runs stage 23 or 24 (no Docker daemon here). A real rebuild continues with 23 and 24 MODE=cutover (backups-and-storage.md, step 6).",
  ''
) + $timings + @('', ('{0,-34} {1,6} s' -f 'total', $total), "checks: $(if ($checkOk) { 'all passed' } else { 'SOME FAILED' })")
$report | ForEach-Object { Write-Host $_ }
if (Test-Path -LiteralPath $Scratch) { $report | Set-Content -Path (Join-Path $Scratch 'drill-report.txt') -Encoding utf8 }
if (-not $checkOk) { exit 1 }
