#!/usr/bin/env bash
# Stage 14 (scripts/pi/remote/14-system-trial.sh) in a Debian 13 ARM64 container with no systemd: stand-ins for
# systemctl, curl (/api/status, /join and the release download), journalctl and sleep make it take its systemd
# path, and a fake Foundry (bin/fake-foundry-open, run by the fake systemctl on every start) writes into the world
# options.json names and migrates its world.json to the installed dnd5e version. dnd5e migrates a world's data when
# the Assistant GM browser joins it, so the fake systemctl runs bin/fake-dnd5e-migrate on every start of that unit;
# the stage reads the world's migration setting through a fake classic-level (fake-classic-level/, serving the
# fake-docs.json files that bin/fake-settings writes). bin/cp and bin/mv fail once on demand (/tmp/cp_fail,
# /tmp/mv_fail) and /tmp/migration_hangs makes the migration never finish. Each scenario starts from a fresh
# fake Pi, runs the stage one or more times and prints one block that scripts/pi/system-trial.test.mjs reads:
#   docker run --rm --platform linux/arm64 -v "<repo>:/repo:ro" <IMAGE> bash /repo/scripts/pi/container-test/system-trial-scenarios.sh [name ...]
# (<IMAGE> is built from container-test/Dockerfile by run-stage-container.mjs.) With names, only those scenarios run.
# Nothing here reaches the network: the "release" is a zip built here, and the stage runs from a copy
# whose PIN_SHA256 line holds that zip's sha256 (the real pin is the real release's). The stage's node snippets run
# on Debian 13's own nodejs (20.x) linked as /opt/node24/bin/node, not Node 24 as on the Pi.
#
# DESTRUCTIVE: each scenario wipes the Foundry data folder and the import folder, and the fakes go into
# /usr/local/sbin. It refuses to run anywhere but a container.
set -uo pipefail
. "$(dirname "${BASH_SOURCE[0]:-/nonexistent}")/lib.sh" || { echo "REFUSED: container-test/lib.sh not found"; exit 98; }
require_test_container

# Every scenario, in the order they run (system-trial.test.mjs reads this list to split them over containers).
SCENARIOS=(
  trial-download trial-zip trial-zip-nested zip-outside-import zip-missing download-fails bad-sha bad-sha-zip
  zip-too-new zip-max-below zip-wrong-version already-installed newer-installed kit-launched second-trial
  trial-fails rollback rollback-migrated-refused rollback-restore-migrated rollback-world-created rollback-halfway
  rollback-no-trial trial-again switch switch-fails switch-twice switch-no-trial rollback-after-switch status
  status-no-trial online-refused online-force status-unreadable bad-env
  trial-migrating switch-migrating trial-migration-hangs switch-migration-hangs trial-copy-fails
  rollback-restore-fails rollback-swap-fails run-locked kit-session-up
  rollback-modules rollback-modules-halfway rollback-modules-no-copy rollback-modules-none
  rollback-modules-copy-fails rollback-modules-in-place
)


H=/repo/scripts/pi/container-test
STAGE=/repo/scripts/pi/remote/14-system-trial.sh
LIB=/repo/scripts/pi/remote/lib.sh
LIBSTACK="$(dirname "$LIB")/lib-stack.sh" # the Compose helpers, piped after lib.sh (pi-lib-split)

mkdir -p /opt/node24/bin
ln -sf "$(command -v node)" /opt/node24/bin/node
for f in systemctl curl journalctl sleep fake-foundry-open fake-settings fake-dnd5e-migrate cp mv; do install -m 755 "$H/bin/$f" "/usr/local/sbin/$f"; done
mkdir -p /run/systemd/system # have_systemd() looks for this folder

eval "$(grep -E '^(FOUNDRY_USER|FOUNDRY_APP|FOUNDRY_DATA|TOOL_DATA)=' "$LIB")"
# Foundry's own classic-level, which the stage loads from $FOUNDRY_APP/node_modules/classic-level.
rm -rf "${FOUNDRY_APP:?}/node_modules"
mkdir -p "$FOUNDRY_APP/node_modules"
cp -r "$H/fake-classic-level" "$FOUNDRY_APP/node_modules/classic-level"
IMPORT=/var/lib/foundry-import
TRIAL="$IMPORT/system-trial"
id "$FOUNDRY_USER" >/dev/null 2>&1 || useradd --system --home-dir "$FOUNDRY_DATA" --shell /usr/sbin/nologin "$FOUNDRY_USER"
data="$FOUNDRY_DATA/Data"
sysdir="$data/systems/dnd5e"

# A dnd5e folder: system.json, a file that says which version it is, and a language file.
# $1 folder, $2 version, $3 compatibility.minimum, $4 compatibility.maximum ("" for none), $5 flags.needsMigrationVersion
# ("" for none)
make_system() {
  local maxpart="" flagpart=""
  [ -z "$4" ] || maxpart=",\"maximum\":\"$4\""
  [ -z "${5:-}" ] || flagpart=",\"flags\":{\"needsMigrationVersion\":\"$5\"}"
  mkdir -p "$1/lang"
  printf '{"id":"dnd5e","version":"%s","compatibility":{"minimum":"%s","verified":"14.368"%s}%s}\n' "$2" "$3" "$maxpart" "$flagpart" >"$1/system.json"
  echo "dnd5e $2 files" >"$1/release.txt"
  echo '{}' >"$1/lang/en.json"
}

# The release zips under /tmp/zips (outside the import folder, which every scenario wipes).
# $1 name, $2 version, $3 compatibility.minimum, $4 compatibility.maximum, $5 flat (system.json at the top) or
# nested (inside a dnd5e folder), $6 flags.needsMigrationVersion ("" for none)
make_zip() {
  local src="/tmp/zip-src/$1"
  rm -rf "${src:?}"
  make_system "$src/dnd5e" "$2" "$3" "$4" "${6:-}"
  if [ "$5" = nested ]; then
    (cd "$src" && zip -qr "/tmp/zips/$1.zip" dnd5e)
  else
    (cd "$src/dnd5e" && zip -qr "/tmp/zips/$1.zip" .)
  fi
}
rm -rf /tmp/zips /tmp/zip-src
mkdir -p /tmp/zips
make_zip good 6.1.1 14.367 14 flat 6.0.0 # a release that asks for no migration: worlds on 6.0.6 are left as they are
make_zip nested 6.1.1 14.367 14 nested 6.0.0
make_zip migrating 6.1.1 14.367 14 flat 6.1.1 # a release that migrates the data of every world on 6.0.6
make_zip toonew 6.1.1 14.369 14 flat
make_zip maxbelow 6.1.1 14.300 13 flat
make_zip wrongver 6.0.7 14.367 14 flat
# The release with one more file in it: same name, other bytes.
make_zip tampered 6.1.1 14.367 14 flat 6.0.0
echo "not in the release" >/tmp/zip-src/tampered/dnd5e/extra.txt
(cd /tmp/zip-src/tampered/dnd5e && rm -f /tmp/zips/tampered.zip && zip -qr /tmp/zips/tampered.zip .)

pin_zip=good # the zip whose sha256 the stage under test is pinned to
serve() { echo "/tmp/zips/$1.zip" >/tmp/download_zip; } # what the fake curl delivers for the download

fresh_pi() {
  rm -rf "${FOUNDRY_DATA:?}" "${IMPORT:?}"
  rm -f "${TOOL_DATA:?}/kit-session.env"
  rm -f /tmp/stopped-* /tmp/gmbroken /tmp/join_fail /tmp/cp_fail /tmp/mv_fail /tmp/migration_hangs /tmp/downloads /tmp/download_zip /tmp/calls /tmp/out.last
  mkdir -p "$data/worlds" "$FOUNDRY_DATA/Config" "$FOUNDRY_APP"
  echo '{"version":"14.368.0"}' >"$FOUNDRY_APP/package.json"
  echo '{"port":30000,"world":"curse-of-strahd"}' >"$FOUNDRY_DATA/Config/options.json"
  make_system "$sysdir" 6.0.6 14.359 ""
  echo 'not a world' >"$data/worlds/README.txt"
  local w
  for w in curse-of-strahd strahd-kit frostmaiden-training pi-check; do
    mkdir -p "$data/worlds/$w/data"
    printf '{"id":"%s","title":"%s","system":"dnd5e","systemVersion":"6.0.6"}\n' "$w" "$w" >"$data/worlds/$w/world.json"
    echo original >"$data/worlds/$w/data/marker.txt"
    fake-settings set "$data/worlds/$w/data/settings" 6.0.6 # dnd5e.systemMigrationVersion, as the last launch left it
    echo "leveldb log of $w" >"$data/worlds/$w/data/LOG"
  done
  chown -R "$FOUNDRY_USER:$FOUNDRY_USER" "$FOUNDRY_DATA"
  touch /tmp/fake_foundry_opens
  printf '{"users":0,"systemVersion":"@SYSVER@"}' >/tmp/status
  printf '0' >/tmp/status_rc
  pin_zip=good
  serve good
  : >/tmp/calls
}

# What the Pi looks like now, one fact per line (stamps are replaced by STAMP, so the block can be compared).
snap() { # $1 label
  echo "--- $1 state"
  local f id w stopped trial_state trial_dir settings copy_settings
  settings="$(fake-settings dump "$data/worlds")"
  copy_settings="$(fake-settings dump "$TRIAL/worlds" 2>/dev/null)"
  {
    if [ -f "$sysdir/system.json" ]; then
      echo "system $(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$sysdir/system.json" | head -n1) ($(cat "$sysdir/release.txt" 2>/dev/null))"
    else
      echo "system none"
    fi
    echo "options $(sed -n 's/.*"world": *"\([^"]*\)".*/\1/p' "$FOUNDRY_DATA/Config/options.json")"
    stopped="$(ls /tmp/stopped-* 2>/dev/null | sed 's#/tmp/stopped-##' | paste -sd' ' -)"
    echo "stopped ${stopped:-none}"
    for w in "$data"/worlds/*/; do
      id="$(basename "$w")"
      echo "world $id systemVersion=$(sed -n 's/.*"systemVersion": *"\([^"]*\)".*/\1/p' "$w/world.json") marker=$(cat "$w/data/marker.txt" 2>/dev/null || echo -) files=$(ls "$w/data" | grep -vx settings | paste -sd, -) opened=$(cat "$w/data/opened-by-foundry.txt" 2>/dev/null || echo -) setting=$(echo "$settings" | sed -n "s#^$id ##p") gm=$(cat "$w/migrated-by-gm.txt" 2>/dev/null || echo -)"
    done
    if [ -d "$data/modules" ]; then # one "id=version" per module folder (a folder with no module.json shows "-")
      f="$(for w in "$data"/modules/*/; do echo "$(basename "$w")=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$w/module.json" 2>/dev/null | head -n1 | grep . || echo -)"; done | paste -sd' ' -)"
      echo "modules ${f:-none}"
    fi
    f="$(ls "$IMPORT"/*.zip "$IMPORT"/*.part 2>/dev/null | xargs -r -n1 basename | paste -sd' ' -)"
    echo "zips ${f:-none}"
    f="$(ls -d "$IMPORT"/work-* 2>/dev/null | xargs -r -n1 basename | paste -sd' ' -)"
    echo "work ${f:-none}"
    if [ -d "$TRIAL" ]; then
      trial_state="$(sort "$TRIAL/state" 2>/dev/null | paste -sd';' -)"
      trial_dir="$(ls "$TRIAL" | paste -sd' ' -)"
      echo "trial-state ${trial_state:-none}"
      echo "trial-dir $trial_dir"
      for w in "$TRIAL"/worlds/*/; do
        [ -d "$w" ] || continue
        echo "trial-copy $(basename "$w") systemVersion=$(sed -n 's/.*"systemVersion": *"\([^"]*\)".*/\1/p' "$w/world.json") marker=$(cat "$w/data/marker.txt" 2>/dev/null || echo -) files=$(ls "$w/data" | grep -vx settings | paste -sd, -) setting=$(echo "$copy_settings" | sed -n "s#^$(basename "$w") ##p")"
      done
    else
      echo "trial-state none"
    fi
    (cd "$IMPORT" 2>/dev/null && for f in prev-*; do [ -e "$f" ] && find "$f" -maxdepth 3 \( -path '*/dnd5e-*/*' -o -path '*/trial/*/*' -o -path '*/worlds/*/*' \) -prune -o -print; done | sort | sed 's/^/prev /') || true
  } | sed -E 's/[0-9]{8}-[0-9]{6}/STAMP/g'
}

# Runs the stage on a copy whose PIN_SHA256 is the sha256 of $pin_zip, with the env words after the label, then
# prints the run's block: exit code, output, systemctl calls, download urls and the Pi's state afterwards.
run_stage() { # $1 label, then KEY=VALUE words for the stage
  local label="$1" rc sha
  shift
  sha="$(sha256sum "/tmp/zips/$pin_zip.zip" | cut -d' ' -f1)"
  sed "s/^PIN_SHA256=.*/PIN_SHA256=$sha/" "$STAGE" >/tmp/stage14.sh
  grep -q "^PIN_SHA256=$sha\$" /tmp/stage14.sh || {
    echo "SETUP FAILED: the PIN_SHA256 line of the stage"
    exit 97
  }
  : >/tmp/calls
  rm -f /tmp/downloads
  (
    set +o pipefail
    cd /root && cat "$LIB" "$LIBSTACK" /tmp/stage14.sh | env "$@" bash -s
  ) >/tmp/out.last 2>&1
  rc=$?
  echo "--- $label exit"
  echo "$rc"
  echo "--- $label output"
  cat /tmp/out.last
  echo "--- $label calls"
  grep -v -e '^journalctl' -e '^mv ' -e '^cp ' /tmp/calls || true
  echo "--- $label order"
  grep -e '^stop foundry.service$' -e '^restart foundry.service$' -e '^mv ' /tmp/calls || true
  echo "--- $label downloads"
  cat /tmp/downloads 2>/dev/null || true
  echo "--- $label log"
  cat "$IMPORT/system-trial.log" 2>/dev/null || echo none
  snap "$label"
}

# Time passes between steps, so that a file Foundry writes is newer than the trial's marker.
later() { /bin/sleep 1; }
# The kit run: Foundry opens strahd-kit and the run adds a file to it.
kit_run() {
  later
  fake-foundry-open strahd-kit
  echo "kit run result" >"$data/worlds/strahd-kit/data/kit-run.txt"
}
# Someone launches another world during the trial.
launch_world() {
  later
  fake-foundry-open "$1"
}
set_installed_version() { sed -i "s/\"version\":\"[^\"]*\"/\"version\":\"$1\"/" "$sysdir/system.json"; }
with_zip() { # $1 name of a zip in /tmp/zips: copy it to the import folder as mine.zip
  install -d -m 700 "$IMPORT"
  cp "/tmp/zips/$1.zip" "$IMPORT/mine.zip"
}
MINE="$IMPORT/mine.zip"

# ---- scenarios ---------------------------------------------------------------------------------------------------
s_trial_download() { run_stage trial MODE=trial; }
s_trial_zip() {
  with_zip good
  run_stage trial MODE=trial ZIP="$MINE"
}
s_trial_zip_nested() {
  pin_zip=nested
  with_zip nested
  run_stage trial MODE=trial ZIP="$MINE"
}
s_zip_outside_import() { run_stage trial MODE=trial ZIP=/tmp/zips/good.zip; }
s_zip_missing() { run_stage trial MODE=trial ZIP="$IMPORT/nope.zip"; }
s_download_fails() {
  rm -f /tmp/download_zip
  run_stage trial MODE=trial
}
s_bad_sha() {
  serve tampered
  run_stage trial MODE=trial
}
s_bad_sha_zip() {
  with_zip tampered
  run_stage trial MODE=trial ZIP="$MINE"
}
s_zip_too_new() {
  pin_zip=toonew
  serve toonew
  run_stage trial MODE=trial
}
s_zip_max_below() {
  pin_zip=maxbelow
  serve maxbelow
  run_stage trial MODE=trial
}
s_zip_wrong_version() {
  pin_zip=wrongver
  serve wrongver
  run_stage trial MODE=trial
}
setup_already_installed() { set_installed_version 6.1.1; } # setup_<name> runs before the first state block
s_already_installed() { run_stage trial MODE=trial; }
setup_newer_installed() { set_installed_version 6.1.2; }
s_newer_installed() { run_stage trial MODE=trial; }
setup_kit_launched() { echo '{"port":30000,"world":"strahd-kit"}' >"$FOUNDRY_DATA/Config/options.json"; }
s_kit_launched() { run_stage trial MODE=trial; }
s_second_trial() {
  run_stage trial MODE=trial
  run_stage second MODE=trial
}
s_trial_fails() {
  touch /tmp/join_fail
  run_stage trial MODE=trial
}
s_rollback() {
  run_stage trial MODE=trial
  kit_run
  run_stage rollback MODE=rollback
}
s_rollback_migrated_refused() {
  run_stage trial MODE=trial
  kit_run
  launch_world frostmaiden-training
  snap before
  run_stage rollback MODE=rollback
}
s_rollback_restore_migrated() {
  run_stage trial MODE=trial
  kit_run
  launch_world frostmaiden-training
  run_stage rollback MODE=rollback RESTORE_MIGRATED=1
}
s_rollback_world_created() {
  run_stage trial MODE=trial
  kit_run
  mkdir -p "$data/worlds/new-world/data"
  echo '{"id":"new-world","title":"new-world","system":"dnd5e","systemVersion":"6.1.1"}' >"$data/worlds/new-world/world.json"
  run_stage rollback MODE=rollback
}
s_rollback_halfway() {
  run_stage trial MODE=trial
  kit_run
  touch /tmp/join_fail
  run_stage rollback MODE=rollback
  rm -f /tmp/join_fail
  run_stage rerun MODE=rollback
}
s_rollback_no_trial() { run_stage rollback MODE=rollback; }
s_trial_again() {
  run_stage trial MODE=trial
  kit_run
  run_stage rollback MODE=rollback
  run_stage again MODE=trial
}
s_switch() {
  run_stage trial MODE=trial
  kit_run
  run_stage switch MODE=switch
}
s_switch_fails() {
  run_stage trial MODE=trial
  kit_run
  touch /tmp/join_fail
  run_stage switch MODE=switch
}
s_switch_twice() {
  run_stage trial MODE=trial
  run_stage switch MODE=switch
  run_stage second MODE=switch
}
s_switch_no_trial() { run_stage switch MODE=switch; }
s_rollback_after_switch() {
  run_stage trial MODE=trial
  run_stage switch MODE=switch
  run_stage rollback MODE=rollback
}
s_status() {
  run_stage trial MODE=trial
  kit_run
  launch_world frostmaiden-training
  snap before
  run_stage status MODE=status
}
s_status_no_trial() { run_stage status MODE=status; }
s_online_refused() {
  printf '{"users":2,"systemVersion":"@SYSVER@"}' >/tmp/status
  run_stage trial MODE=trial
}
s_online_force() {
  printf '{"users":2,"systemVersion":"@SYSVER@"}' >/tmp/status
  run_stage trial MODE=trial FORCE=1
}
s_status_unreadable() {
  printf '' >/tmp/status
  printf '7' >/tmp/status_rc
  run_stage trial MODE=trial
}
s_bad_env() {
  run_stage no_mode
  run_stage bogus_mode MODE=bogus
  run_stage force_2 MODE=trial FORCE=2
  run_stage restore_2 MODE=rollback RESTORE_MIGRATED=2
  run_stage restore_in_trial MODE=trial RESTORE_MIGRATED=1
  run_stage zip_in_rollback MODE=rollback ZIP=/var/lib/foundry-import/x.zip
  run_stage zip_in_switch MODE=switch ZIP=/var/lib/foundry-import/x.zip
}

# The release that migrates every world on 6.0.6: the data changes when the Assistant GM browser joins.
s_trial_migrating() {
  pin_zip=migrating
  serve migrating
  run_stage trial MODE=trial
}
s_switch_migrating() {
  pin_zip=migrating
  serve migrating
  run_stage trial MODE=trial
  kit_run
  run_stage switch MODE=switch
}
# The migration never finishes (the wait is 20 s, which the fake sleep turns into two looks).
s_trial_migration_hangs() {
  pin_zip=migrating
  serve migrating
  touch /tmp/migration_hangs
  run_stage trial MODE=trial MIGRATION_WAIT=20
}
s_switch_migration_hangs() {
  pin_zip=migrating
  serve migrating
  run_stage trial MODE=trial
  kit_run
  touch /tmp/migration_hangs
  run_stage switch MODE=switch MIGRATION_WAIT=20
}
# The copy of one world dies midway (cp leaves a cut-short folder behind).
s_trial_copy_fails() {
  echo frostmaiden-training >/tmp/cp_fail
  run_stage trial MODE=trial
}
# The campaign was launched during the trial too, so the rollback resets it from its copy; that copy dies midway, and
# the rerun finishes (the cut-short folder goes to a numbered name next to the migrated one).
s_rollback_restore_fails() {
  run_stage trial MODE=trial
  kit_run
  launch_world curse-of-strahd
  echo curse-of-strahd >/tmp/cp_fail
  run_stage rollback MODE=rollback RESTORE_MIGRATED=1
  run_stage rerun MODE=rollback
}
# The second move of the system swap (the old version into place) fails, with no dnd5e folder left.
s_rollback_swap_fails() {
  run_stage trial MODE=trial
  kit_run
  echo dnd5e-6.0.6 >/tmp/mv_fail
  run_stage rollback MODE=rollback
  run_stage rerun MODE=rollback
}
# Modules (stage 25 installs into the one folder every world shares). make_module <id> <version> writes a module folder.
make_module() {
  rm -rf "${data:?}/modules/$1"
  mkdir -p "$data/modules/$1"
  printf '{"id":"%s","version":"%s"}\n' "$1" "$2" >"$data/modules/$1/module.json"
  echo "$1 $2 files" >"$data/modules/$1/code.js"
  chown -R "$FOUNDRY_USER:$FOUNDRY_USER" "$data/modules/$1"
}
setup_modules_pi() {
  make_module alpha 1.0.0
  make_module beta 1.0.0
  make_module foundry-mcp-bridge 1.0.0
}
# What a stage 25 run (and a stage 5 run) does during the trial: alpha moves to 1.1.0, beta goes, gamma comes, the bridge updates.
stage25_during_trial() {
  later
  make_module alpha 1.1.0
  rm -rf "${data:?}/modules/beta"
  make_module gamma 1.0.0
  make_module foundry-mcp-bridge 2.0.0
}
setup_rollback_modules() { setup_modules_pi; }
s_rollback_modules() {
  run_stage trial MODE=trial
  kit_run
  stage25_during_trial
  snap during
  run_stage rollback MODE=rollback
}
# The rollback stops halfway after the modules are back (the campaign does not come up); the rerun leaves them alone.
setup_rollback_modules_halfway() { setup_modules_pi; }
s_rollback_modules_halfway() {
  run_stage trial MODE=trial
  kit_run
  stage25_during_trial
  touch /tmp/join_fail
  run_stage rollback MODE=rollback
  rm -f /tmp/join_fail
  run_stage rerun MODE=rollback
}
# A trial that began before the stage kept the module set: the rollback warns and leaves the modules as they are.
setup_rollback_modules_no_copy() { setup_modules_pi; }
s_rollback_modules_no_copy() {
  run_stage trial MODE=trial
  rm -rf "${TRIAL:?}/modules"
  stage25_during_trial
  run_stage rollback MODE=rollback
}
# The copy of a module dies midway (module.json is left under a temporary name): the first run stops, the rerun builds it again.
setup_rollback_modules_copy_fails() { setup_modules_pi; }
s_rollback_modules_copy_fails() {
  run_stage trial MODE=trial
  kit_run
  stage25_during_trial
  echo alpha >/tmp/cp_fail
  run_stage rollback MODE=rollback
  run_stage rerun MODE=rollback
}
# The trial's copy of a module was changed in place (a hard-linked copy follows a write to the live folder): the rollback puts the
# folder back, but it reads another version than the list recorded, so it warns instead of saying "back at the recorded version".
setup_rollback_modules_in_place() { setup_modules_pi; }
s_rollback_modules_in_place() {
  run_stage trial MODE=trial
  kit_run
  stage25_during_trial
  printf '{"id":"alpha","version":"9.9.9"}\n' >"$TRIAL/modules/alpha/module.json"
  run_stage rollback MODE=rollback
}
# A Pi with no module folder at all: no copy is kept, so the rollback has nothing to put back and says so.
s_rollback_modules_none() {
  run_stage trial MODE=trial
  run_stage rollback MODE=rollback
}

# Another stage 14 run holds the lock: the run is refused; once it lets go a run goes through.
s_run_locked() {
  local lock="$IMPORT/system-trial.lock" holder i
  install -d -m 700 "$IMPORT"
  # The subshell takes the lock on fd 8 and becomes the sleep (exec), so killing it lets the lock go.
  (
    exec 8>"$lock"
    flock 8
    exec /bin/sleep 120
  ) >/dev/null 2>&1 &
  holder=$!
  for i in $(seq 1 40); do
    flock -n "$lock" true || break
    /bin/sleep 0.25
  done
  run_stage locked MODE=trial
  kill "$holder" 2>/dev/null
  wait "$holder" 2>/dev/null
  run_stage trial MODE=trial
}

# A kit session is up (kit-session.sh left its state file): the Kit GM browser holds strahd-kit, so trial, switch and
# rollback are refused, status is not. The rollback is tried with FORCE=1, as a forced rollback would leave the kit
# session's own state dangling.
s_kit_session_up() {
  mkdir -p "$TOOL_DATA"
  echo ORIG_WORLD=curse-of-strahd >"$TOOL_DATA/kit-session.env"
  run_stage trial_refused MODE=trial
  rm -f "$TOOL_DATA/kit-session.env"
  run_stage trial MODE=trial
  echo ORIG_WORLD=curse-of-strahd >"$TOOL_DATA/kit-session.env"
  run_stage switch_refused MODE=switch
  run_stage rollback_refused MODE=rollback FORCE=1
  run_stage status MODE=status
}

only="$*"
run_scenario() { # $1 name
  if [ -n "$only" ] && [[ " $only " != *" $1 "* ]]; then return 0; fi
  fresh_pi
  if declare -F "setup_${1//-/_}" >/dev/null; then "setup_${1//-/_}"; fi
  echo "=== SCENARIO $1"
  snap start
  "s_${1//-/_}"
  echo "=== END $1"
}
for name in "${SCENARIOS[@]}"; do
  run_scenario "$name"
done
echo "=== ALL DONE"
