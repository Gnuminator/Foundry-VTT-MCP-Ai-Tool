<#
.SYNOPSIS
  Builds the bundle that takes a played Plan B world back to the Pi (docs/dev/PLAN-B.md, "After the night").

.DESCRIPTION
  Runs on this PC only and never runs stage 11. It reads <Root>\state.json and refuses while a Plan B
  service still runs (run stop.ps1 first) and when the copy was never played on a game night (the Pi
  has it all already). Then it calls scripts/pi/push-world.ps1 -PushBack on Plan B's Data folder: the
  world keeps the Pi's own Gamemaster password, and MANIFEST.txt records the Pi backup Plan B restored
  (based-on-snapshot), so stage 11 can refuse when the Pi's world changed after it.

  The modules the world has switched on and that came with the restore are named as already on the Pi
  (push-world's -PiModules), and the record restore.ps1 wrote (<Root>\restored-files.tsv) goes to the
  asset check, so what the Pi already has (or lacks too) does not stop the push-back.

  By default it only builds and checks (-NoUpload). With -Upload it also sends the bundle to the Pi
  and prints the stage 11 command; a session runs that only after a dietpi-backup 1 snapshot and your OK.

.PARAMETER Root      Plan B's folder (default C:\FoundryPlanB, or inside FVTT_DATA_DIR once moved).
.PARAMETER Upload    Send the bundle to the Pi (default: build and check only).
.PARAMETER Modules   Module ids to ship. Default: aitool-content, dnd-players-handbook and foundryvtt-actor-studio for
                     curse-of-strahd, none for any other world. -Modules '' ships none.
.PARAMETER PiModules More module ids that are already installed on the Pi and must not be shipped (passed to
                     push-world.ps1). The world's active modules that came with the restore are added by themselves.
                     Stage 11 refuses the bundle when the Pi lacks one or has an older version (versions that cannot be
                     compared only warn).
.PARAMETER AllowNewFiles  Go on although files were added or changed on this PC that the bundle does not carry (they are
                     listed; copy them to the Pi by hand).
.PARAMETER PiHost   The SSH name of the Pi (default foundry-pi).
.PARAMETER OutDir    Where the bundle is built (default a new folder under $env:TEMP).
.PARAMETER AllowSettingKeys  Passed to push-world.ps1: reviewed ddb-importer.* setting keys. The default is all of them
                     (ddb-importer.*): the world came from the Pi with these settings. A key with cookie, token,
                     secret, password or key in its name is still always refused.
.PARAMETER AllowMissing      Passed to push-world.ps1: reviewed known missing asset paths. The default is the list of the
                     first push of the campaign world (2026-10-06, vault "Licensed content import"): Tasha's and
                     Xanathar's journal images (on no disk anywhere), tcoe/images/cover.jpg and two refs inside the
                     official PHB module. A push-back sends back the world that came from the Pi, so the same holds.
#>
[CmdletBinding()]
param(
  [string]$Root = '',
  [switch]$Upload,
  [string[]]$Modules = @(),
  [string[]]$PiModules = @(),
  [string]$PiHost = 'foundry-pi',
  [string]$OutDir = '',
  [switch]$AllowNewFiles,
  [string[]]$AllowSettingKeys = @('ddb-importer.*'),
  [string[]]$AllowMissing = @(
    'ddb-images/adventures/Tasha_s_Cauldron_of_Everything/*', 'ddb-images/adventures/Xanathar_s_Guide_to_Everything/*',
    'tcoe/images/cover.jpg', 'modules/dnd-players-handbook/assets/subjects/empty.webp', 'systems/dnd5e/subjects/beast/Raven.webp')
)

. (Join-Path $PSScriptRoot 'lib.ps1')
if (-not $Root) { $Root = $PlanBDefaults.Root }
$L = Get-PlanBLayout $Root
$state = Read-PlanBState $L

# The services start.ps1 recorded that still run (the same test stop.ps1 uses).
$running = @()
if ($state -and $state.PSObject.Properties['services'] -and $state.services) {
  foreach ($p in $state.services.PSObject.Properties) {
    $s = $p.Value
    $id = [int]$s.pid
    $proc = Get-Process -Id $id -ErrorAction SilentlyContinue
    $d = Resolve-PlanBStop @{
      Exists        = [bool]$proc
      StartTime     = if ($proc) { Get-PlanBStartTime $id } else { $null }
      RecordedStart = $s.started
      CommandLine   = if ($proc) { Get-PlanBCommandLine $id } else { $null }
      Marker        = $s.log
    }
    if ($d.Action -in 'stop', 'unknown') { $running += $p.Name }
  }
}

$pb = Resolve-PlanBPushBack $state -Running $running
if (-not $pb.Ok) { [Console]::Error.WriteLine("REFUSED: $($pb.Message)"); exit 1 }
Write-Host "Pushing back '$($pb.World)' (game night $($pb.PlayedAt)), based on the Pi backup of $($pb.BasedOn) (UTC)."

$dataPath = Join-Path $L.DataDir 'Data'
$pw = @{
  DataPath        = $dataPath
  World           = $pb.World
  PushBack        = $true
  BasedOnSnapshot = $pb.BasedOn
  FoundryUrl      = "http://localhost:$($pb.FoundryPort)"
  PiHost          = $PiHost
  NoUpload        = -not $Upload
}
# Plan B's own Foundry reads the world with the same classic-level the Pi has; the test server's is the fallback.
$level = Join-Path $L.AppDir 'node_modules' 'classic-level'
if (Test-Path -LiteralPath $level -PathType Container) { $pw.LevelModule = $level }
$shipped = @(
  if ($PSBoundParameters.ContainsKey('Modules')) { $Modules | ForEach-Object { $_ -split ',' } | Where-Object { $_ } }
  elseif ($pb.World -eq 'curse-of-strahd') { $PlanBShippedModules }
)
$pw.Modules = [string[]]$shipped

# What the Pi had at the backup. Without it nothing counts as already there.
$snapshotId = if ($state.snapshot.PSObject.Properties['id']) { [string]$state.snapshot.id } else { '' }
$record = Read-PlanBRestoredList $L.RestoredList $snapshotId
if ($record.Ok) { $pw.RestoredList = (Resolve-Path -LiteralPath $L.RestoredList).ProviderPath }
else { Write-Warning "$($record.Message): the check is strict (nothing counts as already on the Pi)" }
if ($AllowNewFiles) { $pw.AllowNewFiles = $true }

# The world's active modules that came with the restore are on the Pi already: named, not shipped. (A missing world
# is push-world's to report.)
$active = @()
if (Test-Path -LiteralPath (Join-Path $dataPath 'worlds' $pb.World 'world.json')) {
  $levelArgs = if ($pw.ContainsKey('LevelModule')) { @('--level-module', $level) } else { @() }
  $json = & node (Join-Path $PlanBRepoRoot 'scripts' 'pi' 'world-refs.mjs') --data $dataPath --world $pb.World --list-active $levelArgs
  if ($LASTEXITCODE -ne 0 -or -not $json) { throw "could not read the world's active modules (world-refs exit $LASTEXITCODE)" }
  $active = @((@($json) -join "`n") | ConvertFrom-Json)
}
$installed = @($active | Where-Object { Test-Path -LiteralPath (Join-Path $dataPath 'modules' $_ 'module.json') })
$given = @($PiModules | ForEach-Object { $_ -split ',' } | Where-Object { $_ })
$onPi = Get-PlanBPiModules -Given $given -Active $active -Shipped $shipped -Installed $installed -Recorded $record.Modules
if ($onPi.Count) {
  $pw.PiModules = $onPi
  Write-Host "Shipping $($shipped.Count) module(s); $($onPi.Count) named as already on the Pi."
}
if ($OutDir) { $pw.OutDir = $OutDir }
if ($AllowSettingKeys.Count) { $pw.AllowSettingKeys = $AllowSettingKeys }
if ($AllowMissing.Count) { $pw.AllowMissing = $AllowMissing }
& (Join-Path $PlanBRepoRoot 'scripts' 'pi' 'push-world.ps1') @pw
if (-not $Upload) {
  Write-Host ''
  Write-Host 'Built and checked; nothing was sent to the Pi. Next (a session, after a dietpi-backup 1 snapshot and your OK):'
  Write-Host "  .\scripts\plan-b\push-back.ps1 -Upload$(if ($AllowNewFiles) { ' -AllowNewFiles' }), then the stage 11 command it prints."
}

# The bundle carries the world only. The bridge vault is not in it (nothing in stage 11 reads one).
Write-Host ''
Write-Host 'NOT carried back: the bridge vault, all bridge data of that night (Undo list, session log, Tarokka, omens, downtime, handout reveals).'
Write-Host "  It stays on this PC in $($L.VaultDir) and the Pi's vault will lack it."
Write-Host '  stop.ps1 -Clean -PushedBack DELETES it. To keep it, copy it on this PC first (no Pi change):'
Write-Host "    Copy-Item -Recurse `"$($L.VaultDir)`" `"$($L.Root)-vault-$(Get-Date -Format yyyyMMdd-HHmmss)`""
Write-Host '  Putting it into the Pi vault needs a reviewed stage script with a snapshot and a stopped bridge; there is none yet.'
