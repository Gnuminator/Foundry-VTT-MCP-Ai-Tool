<#
.SYNOPSIS
  Builds a world bundle from this PC's Foundry test server and uploads it to the Pi, ready for stage 11.

.DESCRIPTION
  Part of "Licensed content (the books and Curse of Strahd)" in docs/dev/PI-SETUP.md. It runs on this PC
  and never runs stage 11 itself: it prints the exact command for it.

  What goes into the bundle (a plain .tar, no compression; the images are already compressed):
    - the world:            Data/worlds/<World>
    - the modules:          Data/modules/<id> for each id in -Modules
    - the asset folders:    the Data/ddb-images and Data/tokenizer folders the world uses (found by
                            scripts/pi/world-refs.mjs), plus any in -Assets
    - MANIFEST.txt          world, modules with versions, folders, file count, size, time, repo commit
    - SHA256SUMS            one line per file under Data/, checked by stage 11 after the upload
  What never goes in: the foundry-mcp-bridge module (stage 5 installs it from the release), ddb-importer
  (its settings can hold the D&D Beyond cookie, so it stays on this PC), and any env file, ddb-proxy or
  Adventure Muncher file.

  Foundry must not have the world open: its LevelDB files are in use then. Stop the world first.

.PARAMETER DataPath    Foundry's Data folder on this PC (default <FoundryTest folder>\data\Data, C:\FoundryTest until it is moved).
.PARAMETER World       The world id to ship (default curse-of-strahd).
.PARAMETER Modules     Module ids to ship (default aitool-content, dnd-players-handbook, foundryvtt-actor-studio). No modules:
                       -Modules '' (from a shell with pwsh -File, which drops an empty array; empty entries are ignored).
.PARAMETER PiModules  Module ids the world uses that are ALREADY installed on the Pi (from the campaign bundle) and must not be shipped
                       again: stage 11 replaces the Pi's module folders with the bundle's, which could swap out the Pi's own copies.
                       world-refs does not report them as active-but-not-shipped and counts their asset paths as inside the bundle
                       (the files must still exist on this PC, with the right case); their packs are not scanned. An id may not
                       also be in -Modules. Each needs a module.json on this PC. Written into MANIFEST.txt with this PC's version
                       (pi-modules: id@version); stage 11 refuses the bundle when one is not installed on the Pi or the Pi's copy
                       is older than that version. Example: -Modules '' -PiModules aitool-content,dnd-players-handbook.
.PARAMETER Assets      Extra asset folders under Data, for example ddb-images/adventures/Curse_of_Strahd.
                       They are added to the folders world-refs finds.
.PARAMETER PiHost      The SSH name of the Pi (default foundry-pi).
.PARAMETER OutDir      Where the bundle is built (default a new folder under $env:TEMP). It is kept.
.PARAMETER NoUpload    Build and check only.
.PARAMETER FoundryUrl  This PC's Foundry, to check that the world is not running (default http://localhost:30001).
.PARAMETER AllowSettingKeys  World setting keys that world-refs flags as secret-looking but that you reviewed (a trailing * is a prefix,
                       for example ddb-importer.entity-*). Only ddb-importer.* settings can be excused, and
                       never one with cookie, token, secret, password or key in its name.
.PARAMETER AllowMissing  Reviewed "known missing" asset paths (an exact path, or a prefix ending in *, for example modules/<id>/missing/*; the * needs a root and a folder before it, so modules/* is refused). A path that
                       is really missing on disk and matches is not a problem for world-refs and is only listed. A wrong-case path, or one outside the bundle that exists on disk, stays a problem. No
                       .., no leading slash. The list is written into MANIFEST.txt (allow-missing:).
.PARAMETER GmUser     The world's GM user (default Gamemaster). Stage 11 joins it with an empty password, so it must have none here
                       (the hash Foundry 14 stores for a user with no password does not count as one), except with -PushBack.
.PARAMETER PushBack   A Plan B push-back (docs/dev/PLAN-B.md, "After the night"): the world goes back to the Pi it came from,
                       so its Gamemaster keeps the Pi's password. world-refs reports the password but does not refuse it,
                       MANIFEST.txt says "gm-password: kept (push-back)" and "based-on-snapshot: <time>", and the stage 11
                       command printed at the end replaces the Pi's world (REPLACE_WORLD=1) and skips the kit world
                       (KIT_WORLD=). Stage 11 refuses such a bundle without those settings, and refuses it when the
                       Pi's world changed after the snapshot time. A module the Pi updated after the snapshot (a
                       higher module.json version) is kept, not downgraded. scripts/plan-b/push-back.ps1 calls this.
.PARAMETER BasedOnSnapshot  With -PushBack only (required there): the time of the Pi backup Plan B restored, ISO 8601
                       (state.json snapshot.time). Written into MANIFEST.txt in UTC for stage 11's change check.
.PARAMETER NewerThanSnapshot  The Pi is the truth: the campaign world (curse-of-strahd) is refused unless this is a -PushBack, or this names
                       the time (ISO 8601) of the Pi backup this PC copy was taken from and the copy has been written to since
                       (its newest file is newer than that time), or -FirstInstall is given. Written into MANIFEST.txt as
                       "based-on-snapshot:"; stage 11 then runs its change check when REPLACE_WORLD=1 replaces the Pi's world
                       and refuses REPLACE_WORLD=1 for a bundle without the line.
.PARAMETER FirstInstall  The Pi has no campaign world yet, so there is nothing to lose.
.PARAMETER KeepPiWorld  The bundle only refreshes modules and images: stage 11 without REPLACE_WORLD=1 keeps the Pi's world, and refuses
                       REPLACE_WORLD=1 for this bundle (it names no snapshot). The routine way to update aitool-content and the like.
.PARAMETER RestoredList  With -PushBack only: the record of the files Plan B restored (restored-files.tsv, written by
                       scripts/plan-b/restore.ps1), passed to world-refs as --restored. What the Pi already has, or lacks
                       too, is then no problem; a file added or changed on this PC that the bundle does not carry is.
.PARAMETER AllowNewFiles  With -PushBack only: go on although files were added or changed on this PC that the bundle does not
                       carry (they are listed; you copy them to the Pi by hand).
.PARAMETER LevelModule  classic-level for world-refs (default the test server's, C:\FoundryTest\app\node_modules\classic-level).
.PARAMETER SkipRefs    FOR TESTS ONLY: skip the asset scan (the script's own test uses a fake Data folder with no
                       LevelDB). The real run never uses it, because the scan is what proves nothing is left behind.
#>
[CmdletBinding()]
param(
  [string]$DataPath = '',
  [string]$World = 'curse-of-strahd',
  [string[]]$Modules = @('aitool-content', 'dnd-players-handbook', 'foundryvtt-actor-studio'),
  [string[]]$PiModules = @(),
  [string[]]$Assets = @(),
  [string]$PiHost = 'foundry-pi',
  [string]$OutDir = '',
  [switch]$NoUpload,
  [string]$FoundryUrl = 'http://localhost:30001',
  [string[]]$AllowSettingKeys = @(),
  [string[]]$AllowMissing = @(),
  [string]$GmUser = 'Gamemaster',
  [switch]$PushBack,
  [string]$BasedOnSnapshot = '',
  [string]$NewerThanSnapshot = '',
  [switch]$FirstInstall,
  [switch]$KeepPiWorld,
  [string]$RestoredList = '',
  [switch]$AllowNewFiles,
  [string]$LevelModule = '',
  [switch]$SkipRefs
)

$ErrorActionPreference = 'Stop'
$repo = Resolve-Path (Join-Path $PSScriptRoot '..\..')
# The storage rule's levels and wording (Get-SpaceLevel, Get-LocalSpace, Format-SpaceFinding): 20 % low, 5 % critical.
. (Join-Path $PSScriptRoot 'space-check.ps1')
# The test server's folder: C:\FoundryTest until it is moved under FVTT_DATA_DIR (Get-RootFolder knows which).
. (Join-Path $PSScriptRoot '..\data-folder.ps1')
if (-not $DataPath) { $DataPath = Join-Path (Get-RootFolder 'FoundryTest') 'data\Data' }

function Step([string]$m) { Write-Host "==> $m" -ForegroundColor Cyan }
function Fail([string]$m) { throw $m }
function Format-Size([double]$b) {
  if ($b -ge 1GB) { '{0:N2} GB' -f ($b / 1GB) } elseif ($b -ge 1MB) { '{0:N1} MB' -f ($b / 1MB) } else { '{0:N0} KB' -f ($b / 1KB) }
}

# --- 1. what is asked for ----------------------------------------------------------------------
Step 'checking the request'
if (-not (Test-Path -LiteralPath $DataPath -PathType Container)) { Fail "no Data folder at $DataPath" }
$DataPath = (Resolve-Path -LiteralPath $DataPath).Path
$Modules = @($Modules | ForEach-Object { $_ -split ',' } | Where-Object { $_ })
$PiModules = @($PiModules | ForEach-Object { $_ -split ',' } | Where-Object { $_ })
$Assets = @($Assets | ForEach-Object { $_ -split ',' } | Where-Object { $_ })
foreach ($id in @($World) + $Modules) {
  if ($id -notmatch '^[a-z0-9-]+$') { Fail "id '$id' is not lowercase letters, digits and dashes (the ids stage 11 accepts)" }
}
foreach ($id in $Modules) {
  if ($id -eq 'foundry-mcp-bridge') { Fail 'foundry-mcp-bridge is not shipped: stage 5 installs it from the release' }
  if ($id -eq 'ddb-importer') { Fail 'ddb-importer is not shipped: its settings can hold the D&D Beyond cookie, so it stays on this PC' }
}
foreach ($id in $PiModules) {
  if ($id -notmatch '^[A-Za-z0-9._-]+$') { Fail "-PiModules id '$id' is not letters, digits, dots, dashes and underscores" }
  if ($Modules -contains $id) { Fail "module $id is in both -Modules and -PiModules: ship it, or leave it on the Pi, not both" }
  if ($id -eq 'foundry-mcp-bridge') { Fail 'foundry-mcp-bridge is not a -PiModules entry: stage 5 installs it from the release' }
  if ($id -eq 'ddb-importer') { Fail 'ddb-importer stays on this PC and is not on the Pi' }
}
# Stage 11 compares the Pi's copy with this PC's version, so each -PiModules module needs a module.json here.
$piModuleVersions = @{}
foreach ($id in $PiModules) {
  $mj = Join-Path $DataPath "modules\$id\module.json"
  if (-not (Test-Path -LiteralPath $mj)) { Fail "no module.json for -PiModules module $id under $DataPath\modules (stage 11 compares its version with the Pi's copy)" }
  $ver = [string](Get-Content -LiteralPath $mj -Raw | ConvertFrom-Json).version
  if ($ver -notmatch '^[A-Za-z0-9._+-]+$') { Fail "the version '$ver' of -PiModules module $id is empty or has characters stage 11 does not accept (letters, digits, . _ + -)" }
  $piModuleVersions[$id] = $ver
}
$basedOn = $null
if ($PushBack) {
  if (-not $BasedOnSnapshot) { Fail '-PushBack needs -BasedOnSnapshot <the time of the Pi backup Plan B restored> (scripts/plan-b/push-back.ps1 gives it)' }
  $parsed = [datetimeoffset]::MinValue
  if (-not [datetimeoffset]::TryParse($BasedOnSnapshot, [CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::AssumeUniversal, [ref]$parsed)) {
    Fail "-BasedOnSnapshot '$BasedOnSnapshot' is not an ISO 8601 time"
  }
  $basedOn = $parsed.UtcDateTime.ToString('yyyy-MM-ddTHH:mm:ss.fffZ', [CultureInfo]::InvariantCulture)
} elseif ($BasedOnSnapshot) {
  Fail '-BasedOnSnapshot belongs to -PushBack only'
}
# The Pi is the truth (the user, 2026-11-20; Backlog strahd-pi-is-truth): the campaign world goes to the Pi only as a
# push-back, or as a copy taken from a named Pi snapshot that has been played or prepared on since. A copy that is
# not newer than the snapshot it came from could overwrite what was done on the Pi in between.
if ($NewerThanSnapshot -and $PushBack) { Fail '-NewerThanSnapshot is for a plain campaign copy; a push-back names its snapshot with -BasedOnSnapshot' }
if ($FirstInstall -and $KeepPiWorld) { Fail '-FirstInstall and -KeepPiWorld both say the bundle never replaces the Pi''s world: give one' }
if (($FirstInstall -or $KeepPiWorld) -and ($PushBack -or $NewerThanSnapshot)) { Fail '-FirstInstall and -KeepPiWorld (the Pi''s world is not replaced) do not go with -PushBack or -NewerThanSnapshot' }
if ($NewerThanSnapshot) {
  $snap = [datetimeoffset]::MinValue
  if (-not [datetimeoffset]::TryParse($NewerThanSnapshot, [CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::AssumeUniversal, [ref]$snap)) {
    Fail "-NewerThanSnapshot '$NewerThanSnapshot' is not an ISO 8601 time"
  }
  $basedOn = $snap.UtcDateTime.ToString('yyyy-MM-ddTHH:mm:ss.fffZ', [CultureInfo]::InvariantCulture)
}
if ($World -eq 'curse-of-strahd' -and -not $PushBack -and -not $NewerThanSnapshot -and -not $FirstInstall -and -not $KeepPiWorld) {
  Fail ("refusing to push the campaign world: the Pi's copy is the truth, and nothing here says this PC copy grew from it. " +
    "Pass -NewerThanSnapshot <the time of the Pi backup this copy was taken from> (a copy played or prepared since), " +
    "use scripts/plan-b/push-back.ps1 for a Plan B night, -KeepPiWorld to refresh only the modules and images (stage 11 keeps the Pi's world), or -FirstInstall when the Pi has no campaign world yet")
}
if (($RestoredList -or $AllowNewFiles) -and -not $PushBack) { Fail '-RestoredList and -AllowNewFiles belong to -PushBack only' }
if ($RestoredList) {
  if (-not (Test-Path -LiteralPath $RestoredList -PathType Leaf)) { Fail "no restore record at $RestoredList" }
  $RestoredList = (Resolve-Path -LiteralPath $RestoredList).Path
}
if ($LevelModule -and -not (Test-Path -LiteralPath $LevelModule -PathType Container)) { Fail "no classic-level folder at $LevelModule" }
$worldSrc = Join-Path $DataPath "worlds\$World"
if (-not (Test-Path -LiteralPath (Join-Path $worldSrc 'world.json'))) { Fail "no world.json in $worldSrc" }
foreach ($id in $Modules) {
  if (-not (Test-Path -LiteralPath (Join-Path $DataPath "modules\$id\module.json"))) { Fail "no module.json for module $id under $DataPath\modules" }
}
if ($NewerThanSnapshot) {
  # The copy must have been written to after the snapshot it names (LevelDB files change whenever the world is opened, so this only proves the copy was opened since, not that it was played).
  $newest = Get-ChildItem -LiteralPath $worldSrc -Recurse -File -Force | Where-Object { $_.Name -ne 'LOCK' -and $_.Name -notlike '*.lock' } |
    Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 1
  if (-not $newest) { Fail "no files in $worldSrc" }
  $newestUtc = [datetimeoffset]::new($newest.LastWriteTimeUtc, [timespan]::Zero)
  if ($newestUtc -le $snap) {
    Fail ("this PC copy of $World is not newer than the Pi snapshot of ${basedOn}: its newest file is from " +
      $newestUtc.ToString('yyyy-MM-ddTHH:mm:ss.fffZ', [CultureInfo]::InvariantCulture) +
      ". It cannot hold anything done since the snapshot, and replacing the Pi's world with it could lose the Pi's newer play. Nothing was built")
  }
  Write-Host "    this PC copy is newer than the Pi snapshot of $basedOn (newest file $($newestUtc.ToString('yyyy-MM-ddTHH:mm:ssZ', [CultureInfo]::InvariantCulture)))"
}

# --- 2. the world must not be running on this PC -------------------------------------------------
Step "checking that $World is not running on this PC ($FoundryUrl)"
$status = $null
try { $status = Invoke-RestMethod -Uri "$FoundryUrl/api/status" -TimeoutSec 3 } catch { }
# Foundry leaves "world" out when none is active, and push-back.ps1 runs this script under strict mode.
$activeWorld = if ($status -and $status.PSObject.Properties['world']) { [string]$status.world } else { '' }
if ($activeWorld -eq $World) { Fail "stop the world first, LevelDB files are in use ($World is the active world on $FoundryUrl)" }
if ($status) { Write-Host "    Foundry answers; active world: $(if ($activeWorld) { $activeWorld } else { 'none' })" } else { Write-Host '    no Foundry answers (fine)' }

# --- 3. the asset scan ------------------------------------------------------------------------------
$assetFolders = [System.Collections.Generic.SortedSet[string]]::new()
if ($SkipRefs) {
  Write-Host '    -SkipRefs: asset scan skipped (tests only)' -ForegroundColor Yellow
} else {
  Step 'scanning the world and the module packs for asset paths (scripts/pi/world-refs.mjs)'
  $AllowMissingArgs = if ($AllowMissing.Count) { @('--allow-missing', ($AllowMissing -join ',')) } else { @() }
  # A push-back keeps the Gamemaster's password (the Pi's own); stage 11 joins with the Pi's env file.
  $PushBackArgs = if ($PushBack) { @('--gm-password-ok') } else { @() }
  $PiModuleArgs = if ($PiModules.Count) { @('--pi-modules', ($PiModules -join ',')) } else { @() }
  $LevelArgs = if ($LevelModule) { @('--level-module', $LevelModule) } else { @() }
  $RestoredArgs = if ($RestoredList) { @('--restored', $RestoredList) } else { @() }
  if ($AllowNewFiles) { $RestoredArgs = @($RestoredArgs) + '--allow-new' }
  # The extra -Assets folders are in the bundle too, so a new file in one of them is carried.
  if ($RestoredList -and $Assets.Count) { $RestoredArgs = @($RestoredArgs) + '--assets' + ($Assets -join ',') }
  $refsJson = & node (Join-Path $PSScriptRoot 'world-refs.mjs') --data $DataPath --world $World --modules ($Modules -join ',') --allow-secret-keys ($AllowSettingKeys -join ',') $AllowMissingArgs $PiModuleArgs --gm-user $GmUser $PushBackArgs $RestoredArgs $LevelArgs --json
  $refsRc = $LASTEXITCODE
  if ($refsRc -eq 1 -or -not $refsJson) { Fail "world-refs failed to run (exit $refsRc); see the message above" }
  $refs = ($refsJson -join "`n") | ConvertFrom-Json
  if ($PushBack -and $refs.gmUser.hasPassword) { Write-Host "    $GmUser has a password: kept (push-back; stage 11 joins with the Pi's world env file)" }
  Write-Host ("    {0} asset paths in {1} databases; per root: {2}" -f $refs.pathCount, $refs.dbsScanned, (($refs.counts.PSObject.Properties | ForEach-Object { "$($_.Name) $($_.Value)" }) -join ', '))
  if ($refs.allowedMissingCount) {
    Write-Host "    $($refs.allowedMissingCount) known missing paths allowed by -AllowMissing (not problems; first $($refs.allowedMissing.Count)):" -ForegroundColor Yellow
    $refs.allowedMissing | ForEach-Object { Write-Host "      $_" -ForegroundColor Yellow }
  }
  if ($RestoredList) {
    Write-Host "    $($refs.piHasCount) asset paths the Pi has already (from the restore record)"
    if ($refs.piLacksTooCount) {
      Write-Host "    $($refs.piLacksTooCount) missing paths the Pi lacks too (not problems; first $($refs.piLacksToo.Count)):"
      $refs.piLacksToo | ForEach-Object { Write-Host "      $_" }
    }
    if ($refs.piCaseCount) {
      Write-Host "    WARNING: $($refs.piCaseCount) paths differ in letter case from their file. The Pi is case-sensitive and this Windows copy cannot show that they load there; check them on the Pi (first $($refs.piCase.Count)):" -ForegroundColor Yellow
      $refs.piCase | ForEach-Object { Write-Host "      $_" -ForegroundColor Yellow }
    }
    if ($refs.newOnPcCount) {
      $color = if ($AllowNewFiles) { 'Yellow' } else { 'Red' }
      Write-Host "    $($refs.newOnPcCount) files were added or changed on this PC after the restore and are not in the bundle (first $($refs.newOnPc.Count)):" -ForegroundColor $color
      $refs.newOnPc | ForEach-Object { Write-Host "      $_" -ForegroundColor $color }
      Write-Host '    The Pi does not have them: the bundle carries only the world, modules, ddb-images and tokenizer.' -ForegroundColor $color
      if ($AllowNewFiles) {
        Write-Host '    -AllowNewFiles: going on. Copy them to the Pi by hand (a Pi change, with your OK).' -ForegroundColor $color
      } else {
        Write-Host '    Either upload them into the world folder in Foundry and point the world at those copies, or copy them to the' -ForegroundColor $color
        Write-Host '    Pi by hand (a Pi change, with your OK) and run again with -AllowNewFiles.' -ForegroundColor $color
      }
    }
  }
  if ($refsRc -ne 0) {
    $p = $refs.problems
    Write-Host 'world-refs found problems:' -ForegroundColor Red
    if ($p.foreignModules.Count) { Write-Host ('  modules not in -Modules or -PiModules: ' + ($p.foreignModules -join ', ')) }
    if ($p.foreignWorlds.Count) { Write-Host ('  other worlds referenced: ' + ($p.foreignWorlds -join ', ')) }
    if ($p.missingCount) { Write-Host "  $($p.missingCount) missing files (first $($p.missing.Count)):"; $p.missing | ForEach-Object { Write-Host "    $_" } }
    if ($p.caseMismatchCount) { Write-Host "  $($p.caseMismatchCount) paths whose letter case differs from the file (the Pi is case-sensitive):"; $p.caseMismatch | ForEach-Object { Write-Host "    $_" } }
    if ($p.activeNotShipped.Count) { Write-Host ('  modules active in the world but not shipped (turn them off in the world, add them to -Modules, or to -PiModules if the Pi has them already): ' + ($p.activeNotShipped -join ', ')) }
    if ($p.gmUser.Count) { $p.gmUser | ForEach-Object { Write-Host "  $_" } }
    if ($p.otherPresentCount) { Write-Host "  $($p.otherPresentCount) paths present on disk but outside the bundle (only the modules, the world, ddb-images and tokenizer are copied):"; $p.otherPresent | ForEach-Object { Write-Host "    $_" } }
    if ($p.otherRootsCount) { Write-Host "  $($p.otherRootsCount) paths in unknown roots:"; $p.otherRoots | ForEach-Object { Write-Host "    $_" } }
    if ($p.secretSettingKeys.Count) { Write-Host ('  world settings that look like secrets (names only): ' + ($p.secretSettingKeys -join ', ')) }
    Fail 'fix these first (or add the missing module or folder), then run again'
  }
  foreach ($f in $refs.assetFolders) { [void]$assetFolders.Add($f) }
}
foreach ($a in $Assets) {
  $rel = ($a -replace '\\', '/').Trim('/')
  if ($rel -notmatch '^(ddb-images|tokenizer)(/[^/]+)*$' -or $rel -match '(^|/)\.\.(/|$)') { Fail "asset folder '$a' must be under ddb-images/ or tokenizer/ (stage 11 accepts only those)" }
  [void]$assetFolders.Add($rel)
}
foreach ($f in $assetFolders) {
  if (-not (Test-Path -LiteralPath (Join-Path $DataPath $f) -PathType Container)) { Fail "asset folder $f does not exist under $DataPath" }
}

# --- 4. the sources: refuse files that must never leave this PC ------------------------------------
Step 'looking for files that must stay on this PC'
$sources = @([pscustomobject]@{ Rel = "worlds/$World"; Abs = $worldSrc })
$sources += $Modules | ForEach-Object { [pscustomobject]@{ Rel = "modules/$_"; Abs = Join-Path $DataPath "modules\$_" } }
$sources += $assetFolders | ForEach-Object { [pscustomobject]@{ Rel = $_; Abs = Join-Path $DataPath ($_ -replace '/', '\') } }
$total = 0L
$count = 0
foreach ($s in $sources) {
  # Arrays and a guarded sum: push-back.ps1 runs this script under strict mode, where .Count on one file and .Sum on none throw.
  $items = @(Get-ChildItem -LiteralPath $s.Abs -Recurse -Force -File -ErrorAction Stop | Where-Object { $_.Name -ne 'LOCK' -and $_.Name -notlike '*.lock' })
  $bad = $items | Where-Object { $_.Name -like '*.env' -or $_.Name -like 'dbb.env*' -or $_.FullName.Substring($DataPath.Length) -match '(?i)ddb-proxy|adventure-muncher|cookie' }
  if ($bad) {
    $examples = ($bad | Select-Object -First 3 | ForEach-Object { $_.FullName.Substring($DataPath.Length + 1) }) -join ', '
    Fail "refusing $($s.Rel): it holds files that must stay on this PC, for example $examples"
  }
  $sourceBytes = if ($items.Count) { ($items | Measure-Object Length -Sum).Sum } else { 0 }
  $total += $sourceBytes
  $count += $items.Count
  Write-Host ("    {0,-60} {1,8} files {2,10}" -f $s.Rel, $items.Count, (Format-Size $sourceBytes))
}
Write-Host ("    total {0} files, {1}" -f $count, (Format-Size $total))

# --- 5. the work folder and its space ---------------------------------------------------------------
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
if (-not $OutDir) { $OutDir = Join-Path $env:TEMP "foundry-world-bundle-$stamp" }
$stage = Join-Path $OutDir 'stage'
if (Test-Path -LiteralPath $stage) { Fail "$stage already exists: pick another -OutDir (nothing is deleted here)" }
New-Item -ItemType Directory -Path $stage -Force | Out-Null
# The user's storage rule (2026-10-06, same numbers as space-check.ps1): every job checks its source and its
# destination for 20 % free; below 20 % it warns and goes on, below 5 % (or less than the job needs) it stops.
function Test-SpaceLevel([string]$Side, [string]$Disk, [double]$Free, [double]$Size, [double]$Need, [string]$Job) {
  $pct = if ($Size -gt 0) { [math]::Round($Free * 100 / $Size, 1) } else { 100 }
  $level = Get-SpaceLevel -FreePercent $pct -FreeBytes $Free -NeedBytes $Need
  $f = [pscustomobject]@{ Side = $Side; Disk = $Disk; FreePercent = $pct; FreeBytes = $Free; TotalBytes = $Size; Jobs = $Job }
  $text = Format-SpaceFinding $f
  if ($level -eq 'critical') { Fail "space is critical: $text It needs about $(Format-Size $Need). Free up space and run this again." }
  if ($level -eq 'low') { Write-Host "    WARNING: space is low: $text" -ForegroundColor Yellow } else { Write-Host "    space ok: $text" }
}
Step 'checking free space (the 20 % rule)'
$need = 2L * $total + 100MB
$outSpace = Get-LocalSpace $OutDir
if ($outSpace) { Test-SpaceLevel 'PC' $outSpace.Disk $outSpace.FreeBytes $outSpace.TotalBytes $need 'world bundle (the copy and the tar)' }
else { Write-Host "    WARNING: could not read the free space of the drive of $OutDir" -ForegroundColor Yellow }
if (-not $NoUpload) {
  $dfOut = & ssh -o BatchMode=yes -o ConnectTimeout=10 $PiHost 'df --output=avail,size -B1 /var/lib/foundry-import 2>/dev/null || df --output=avail,size -B1 /var/lib' 2>$null
  $dfCode = $LASTEXITCODE
  $dfLine = @($dfOut | Where-Object { $_ -match '^\s*\d+\s+\d+\s*$' }) | Select-Object -Last 1
  if ($dfCode -ne 0 -or -not $dfLine) {
    Write-Host "    WARNING: could not read the Pi's free space over SSH (exit $dfCode); the upload will fail if it is full" -ForegroundColor Yellow
  } else {
    $nums = ($dfLine.Trim() -split '\s+') | ForEach-Object { [double]$_ }
    Test-SpaceLevel 'Pi' '/var/lib/foundry-import' $nums[0] $nums[1] (3.0 * $total) 'world bundle (the tar, its copy and the installed world)'
  }
}

# --- 6. stage the files -------------------------------------------------------------------------------
Step "copying into $stage"
foreach ($s in $sources) {
  $dest = Join-Path $stage ('Data\' + ($s.Rel -replace '/', '\'))
  New-Item -ItemType Directory -Path $dest -Force | Out-Null
  & robocopy $s.Abs $dest /E /XF LOCK '*.lock' /R:1 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -ge 8) { Fail "robocopy failed for $($s.Rel) (exit $LASTEXITCODE)" }
}
$global:LASTEXITCODE = 0

Step 'checksums'
$dataRoot = Join-Path $stage 'Data'
$files = @(Get-ChildItem -LiteralPath $dataRoot -Recurse -File -Force)
$prefix = $stage.TrimEnd('\') + '\'
$prefixLen = $prefix.Length
$sums = $files | ForEach-Object -ThrottleLimit 8 -Parallel {
  $h = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
  [pscustomobject]@{ Rel = $_.FullName.Substring($using:prefixLen).Replace('\', '/'); Hash = $h }
} | Sort-Object Rel -CaseSensitive
$utf8 = [System.Text.UTF8Encoding]::new($false)
[System.IO.File]::WriteAllText((Join-Path $stage 'SHA256SUMS'), (($sums | ForEach-Object { "$($_.Hash)  $($_.Rel)" }) -join "`n") + "`n", $utf8)

$sha = (& git -C $repo rev-parse --short HEAD 2>$null)
$moduleLines = $Modules | ForEach-Object {
  $v = (Get-Content -LiteralPath (Join-Path $DataPath "modules\$_\module.json") -Raw | ConvertFrom-Json).version
  "  $_ $v"
}
$bytes = ($files | Measure-Object Length -Sum).Sum
$manifest = @(
  "world: $World", 'modules:') + $moduleLines + @('asset folders:') + ($assetFolders | ForEach-Object { "  $_" }) + @(
  "files: $($files.Count)", "bytes: $bytes", "built (UTC): $([DateTime]::UtcNow.ToString('yyyy-MM-ddTHH:mm:ssZ', [CultureInfo]::InvariantCulture))",
  "repo commit: $(if ($sha) { $sha } else { 'unknown' })")
if ($AllowMissing.Count) { $manifest += "allow-missing: $($AllowMissing -join ', ')" }
# Stage 11 checks that each of these is installed on the Pi (with at least this PC's version) and not also in the bundle.
if ($PiModules.Count) { $manifest += "pi-modules: $(($PiModules | ForEach-Object { "$_@$($piModuleVersions[$_])" }) -join ', ')" }
# Stage 11 reads these two lines: a kept password needs REPLACE_WORLD=1, the Pi's env file and no kit
# world, and the Pi's world must not have changed after the snapshot time (else REPLACE_NEWER=1).
if ($PushBack) { $manifest += @('gm-password: kept (push-back)', "based-on-snapshot: $basedOn") }
# A plain campaign copy built with -NewerThanSnapshot names its snapshot too: stage 11 runs the same change check
# when REPLACE_WORLD=1 replaces a world that exists on the Pi, and refuses REPLACE_WORLD=1 without this line.
if ($NewerThanSnapshot) { $manifest += "based-on-snapshot: $basedOn" }
[System.IO.File]::WriteAllText((Join-Path $stage 'MANIFEST.txt'), ($manifest -join "`n") + "`n", $utf8)

Step 'tar (no compression)'
$bundle = Join-Path $OutDir "$World-$stamp.tar"
# Windows' own bsdtar by full path: a tar from Git Bash's PATH reads "C:" as a remote host.
$tar = Join-Path $env:SystemRoot 'System32\tar.exe'
if (-not (Test-Path -LiteralPath $tar)) { $tar = 'tar.exe' }
& $tar -cf $bundle -C $stage .
if ($LASTEXITCODE -ne 0) { Fail "tar failed (exit $LASTEXITCODE)" }
$first = (& $tar -tf $bundle | Select-Object -First 3) -join ', '
Write-Host "    first entries: $first (stage 11 accepts both ./Data/... and Data/...)"
$size = (Get-Item -LiteralPath $bundle).Length
Write-Host ("    bundle {0}, {1} files" -f (Format-Size $size), $files.Count)
Write-Host "    kept at $bundle (the staged copy is in $stage)"

if ($NoUpload) {
  Write-Host '-NoUpload: nothing was sent to the Pi.' -ForegroundColor Yellow
  return
}

# --- 7. upload -----------------------------------------------------------------------------------------
$remoteName = "$World-$stamp.tar"
$minutes = [math]::Max(1, [math]::Ceiling($size / 10MB / 60))
Step ("uploading {0} to {1}:/var/lib/foundry-import/ (about {2} min at 10 MB/s; longer over Tailscale)" -f (Format-Size $size), $PiHost, $minutes)
& ssh $PiHost 'install -d -m 700 /var/lib/foundry-import'
if ($LASTEXITCODE -ne 0) { Fail 'ssh to the Pi failed' }
& scp -q $bundle "${PiHost}:/var/lib/foundry-import/$remoteName"
if ($LASTEXITCODE -ne 0) { Fail 'scp failed' }
Write-Host 'uploaded. Stage 11 has NOT been run. After a snapshot (dietpi-backup 1) and your OK:' -ForegroundColor Green
if ($PushBack) {
  # A world other than the campaign needs LAUNCH (stage 11 refuses it without), the world Foundry keeps launching.
  $launchWord = if ($World -ne 'curse-of-strahd') { ' LAUNCH=curse-of-strahd' } else { '' }
  Write-Host "  cat scripts/pi/remote/lib.sh scripts/pi/remote/lib-stack.sh scripts/pi/remote/lib-gm-passwords.sh scripts/pi/remote/11-world.sh | ssh $PiHost 'BUNDLE=/var/lib/foundry-import/$remoteName WORLD=$World REPLACE_WORLD=1 KIT_WORLD=$launchWord bash -s'"
  Write-Host "It refuses if the Pi's world changed after $basedOn (it lists what changed). Only with your OK to lose those"
  Write-Host 'Pi-side changes: add REPLACE_NEWER=1. The Pi''s old copy is kept in /var/lib/foundry-import/prev-<time> either way.'
} elseif ($World -ne 'curse-of-strahd') {
  # A second world beside the campaign: stage 11 wants KIT_WORLD and LAUNCH set explicitly for it.
  Write-Host "  scp scripts/pi/remote/world-switches.mjs ${PiHost}:/root/   (the world switches; or add WORLD_SWITCHES=0 and skip this)"
  Write-Host "  cat scripts/pi/remote/lib.sh scripts/pi/remote/lib-stack.sh scripts/pi/remote/lib-gm-passwords.sh scripts/pi/remote/11-world.sh | ssh $PiHost 'BUNDLE=/var/lib/foundry-import/$remoteName WORLD=$World KIT_WORLD= LAUNCH=curse-of-strahd bash -s'"
  Write-Host '  EXTRA_GM_USER=<name> is optional: put it before bash -s for a second full GM with its own password.'
  if ($Modules.Count) { Write-Host "  The bundle ships modules ($($Modules -join ', ')): stage 11 refuses that for a second world unless SHIP_MODULES=1, because it replaces the campaign's copies. Better build the bundle again with -Modules '' -PiModules <ids>." }
} else {
  Write-Host "  scp scripts/pi/remote/world-switches.mjs ${PiHost}:/root/   (the world switches; or add WORLD_SWITCHES=0 and skip this)"
  Write-Host "  cat scripts/pi/remote/lib.sh scripts/pi/remote/lib-stack.sh scripts/pi/remote/lib-gm-passwords.sh scripts/pi/remote/11-world.sh | ssh $PiHost 'BUNDLE=/var/lib/foundry-import/$remoteName WORLD=$World bash -s'"
  if ($NewerThanSnapshot) {
    Write-Host "To replace the Pi's $World with this copy, add REPLACE_WORLD=1 (before bash -s). Stage 11 then stops when the Pi's world changed after $basedOn"
    Write-Host '(it lists what changed); only with your OK to lose those changes add REPLACE_NEWER=1. The Pi''s old copy is kept in /var/lib/foundry-import/prev-<time> either way.'
  }
}
if ($PiModules.Count) { Write-Host "Modules left as they are on the Pi (not in the bundle): $($PiModules -join ', ')" }
