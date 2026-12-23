#Requires -Version 7
<#
.SYNOPSIS
  Plan B check: is everything up, and is it the right world (docs/dev/PLAN-B.md). Read-only.

.DESCRIPTION
  One line per part, OK or a problem with what to do. Exit 0 when Foundry runs the world and the
  bridge has its link; 1 otherwise. Changes nothing. Right after start.ps1 the Assistant GM is still
  joining the world (measured 2026-10-12: 20 to 40 seconds), so while it runs and the link is down
  the check waits for the link, up to -WaitSeconds, instead of reporting a problem.

.EXAMPLE
  .\scripts\plan-b\check.ps1
#>
[CmdletBinding()]
param(
  [string]$Root = '',
  # How long to wait for the module link while the Assistant GM is still joining (0: do not wait).
  [int]$WaitSeconds = 90
)

. (Join-Path $PSScriptRoot 'lib.ps1')
if (-not $Root) { $Root = $PlanBDefaults.Root }
$L = Get-PlanBLayout $Root
$state = Read-PlanBState $L
$bad = 0
$unknown = 0 # set here: lib.ps1 turns on strict mode, which makes reading an unset variable an error

function Line([string]$Part, [bool]$Ok, [string]$Text, [switch]$Info, [switch]$Unknown) {
  $mark = if ($Unknown) { 'unknown' } elseif ($Info) { 'info' } elseif ($Ok) { 'OK' } else { 'PROBLEM' }
  $color = if ($Unknown) { 'Yellow' } elseif ($Info) { 'Gray' } elseif ($Ok) { 'Green' } else { 'Yellow' }
  Write-Host ('{0,-13} {1,-8} {2}' -f $Part, $mark, $Text) -ForegroundColor $color
  if ($Unknown) { $script:unknown++ }
  if (-not $Ok -and -not $Info -and -not $Unknown) { $script:bad++ }
}

function Get-Json([string]$Url) {
  try { return Invoke-RestMethod -Uri $Url -TimeoutSec 5 } catch { return $null }
}

if (-not $state -or -not $state.restoredAt) {
  Line 'restore' $false "nothing restored in ${Root}: run restore.ps1"
  exit 1
}
$snapTime = ([datetimeoffset]$state.snapshot.time).ToLocalTime()
Line 'backup' $true ("world '{0}' from the backup of {1} ({2} hours old)" -f $state.world, $snapTime.ToString('yyyy-MM-dd HH\:mm'), [math]::Round(([datetimeoffset]::Now - $snapTime).TotalHours, 1))
if (-not ($state.PSObject.Properties['ports'] -and $state.ports)) {
  Line 'services' $false 'not started yet: run start.ps1'
  exit 1
}
$ports = $state.ports
$svc = if ($state.PSObject.Properties['services'] -and $state.services) { @($state.services.PSObject.Properties) } else { @() }
$svcNames = @($svc | ForEach-Object Name)
Line 'mode' $true ("{0}{1}" -f $state.mode, $(if ($state.played) { " (played on $($state.playedAt): push it back to the Pi before stop.ps1 -Clean)" }))

$versionNote = Get-PlanBToolVersionNote $L
if ($versionNote) { Line 'version' $true $versionNote -Info }

# The processes start.ps1 recorded.
foreach ($p in $svc) {
  $id = [int]$p.Value.pid
  $alive = [bool](Get-Process -Id $id -ErrorAction SilentlyContinue)
  $err = $p.Value.log -replace '\.out\.log$', '.err.log'
  Line $p.Name $alive $(if ($alive) { "running (pid $id)" } else { "not running: see $err, then stop.ps1 and start.ps1" })
}

# Foundry: the port, and the world it serves.
$fs = Get-Json "http://127.0.0.1:$($ports.Foundry)/api/status"
if (-not $fs) {
  Line 'foundry' $false "no answer on port $($ports.Foundry) (it needs up to a minute after start; see $(Join-Path $L.LogDir 'foundry.err.log'))"
} elseif (-not $fs.active -or $fs.world -ne $state.world) {
  Line 'foundry' $false "answers, but the world '$($state.world)' is not active (active world: '$($fs.world)')"
} else {
  Line 'foundry' $true ("world '{0}' active, Foundry {1}, {2} {3}, {4} user(s) connected" -f $fs.world, $fs.version, $fs.system, $fs.systemVersion, $fs.users)
}

# The dashboard and, through it, the bridge and the module's link.
$health = Get-Json "http://127.0.0.1:$($ports.Dashboard)/api/health"
if (-not $health) {
  Line 'dashboard' $false "no answer on port $($ports.Dashboard)"
} else {
  Line 'dashboard' $true "http://localhost:$($ports.Dashboard)"
  Line 'bridge' ($health.controlChannel -eq 'connected') "control channel $($health.controlChannel) (port $($ports.Control))"
  $st = Get-Json "http://127.0.0.1:$($ports.Dashboard)/api/state"
  $agm = $svc | Where-Object Name -eq 'assistant-gm'
  if ($WaitSeconds -gt 0 -and $agm -and $st -and $st.PSObject.Properties['status'] -and $st.status.foundry -ne 'reachable' -and
      (Get-Process -Id ([int]$agm.Value.pid) -ErrorAction SilentlyContinue)) {
    Write-Host "waiting for the Assistant GM to join the world (up to $WaitSeconds seconds)..." -ForegroundColor Gray
    $until = (Get-Date).AddSeconds($WaitSeconds)
    while ((Get-Date) -lt $until -and $st.status.foundry -ne 'reachable' -and (Get-Process -Id ([int]$agm.Value.pid) -ErrorAction SilentlyContinue)) {
      Start-Sleep -Seconds 3
      $again = Get-Json "http://127.0.0.1:$($ports.Dashboard)/api/state"
      if ($again -and $again.PSObject.Properties['status']) { $st = $again }
    }
  }
  if ($st -and $st.PSObject.Properties['status']) {
    $linked = $st.status.foundry -eq 'reachable'
    $hint = if ($linked) { '' } elseif ($svcNames -contains 'assistant-gm') {
      " (the Assistant GM has not joined the world yet; see $(Join-Path $L.LogDir 'assistant-gm.out.log'), or log in to Foundry as the GM in a browser on this PC)"
    } else { ' (open Foundry as the GM in a browser on this PC: the module there holds the link)' }
    Line 'module link' $linked "Foundry $($st.status.foundry) through port $($ports.Link)$hint"
  } else {
    # Behind a login the dashboard does not answer /api/state: the link is not known, which is not the same as down.
    Line 'module link' $true 'cannot be read (the dashboard asks for a login). Open the dashboard and look at its Foundry status' -Unknown
  }
}

# The spare tunnel (Part C).
if ($svcNames -contains 'tunnel') {
  $log = Join-Path $L.LogDir 'tunnel.err.log'
  # The current state, from the end of the log: a connection that was registered and dropped later is down.
  $tail = if (Test-Path -LiteralPath $log) { @(Get-Content -LiteralPath $log -Tail 400) } else { @() }
  $tunnel = Get-PlanBTunnelState $tail
  Line 'tunnel' $tunnel.Connected $(if ($tunnel.Connected) { "connected to Cloudflare ($($tunnel.Message))" } else { "$($tunnel.Message); see $log" })
}

# The Pi: Plan B is for a Pi that is down. On a game night an answering Pi is a problem, in a rehearsal information.
$piUp = @($PlanBDefaults.PiAddresses | Where-Object { Test-PlanBPortOpen 30000 $_ 1500 })
if ($piUp -and $state.mode -eq 'game-night') {
  Line 'pi' $false "the Pi's Foundry answers ($($piUp -join ', ')): two copies of the world are running. Unplug the Pi (or stop its Foundry)"
} else {
  Line 'pi' $true $(if ($piUp) { "the Pi's Foundry answers ($($piUp -join ', ')): make sure nobody plays there tonight" } else { "the Pi's Foundry does not answer" }) -Info
}

if ($bad) { Write-Host "$bad problem(s)." -ForegroundColor Yellow; exit 1 }
if ($unknown) { Write-Host 'Plan B is up, but the module link is unknown: open the dashboard and look at its Foundry status.' -ForegroundColor Yellow }
else { Write-Host 'Plan B is up.' -ForegroundColor Green }
