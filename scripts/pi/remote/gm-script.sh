#!/usr/bin/env bash
# Runs one GM script in the running Foundry world as the Assistant GM (docs/dev/PI-SETUP.md,
# "GM scripts"). The script is a local file on the Pi, copied there first; nothing over the
# network starts this, and the bridge and the dashboard cannot. Always a dry run first:
#   scp my-script.js foundry-pi:/root/
#   cat scripts/pi/remote/lib.sh scripts/pi/remote/lib-stack.sh scripts/pi/remote/gm-script.sh | ssh foundry-pi 'GM_SCRIPT=/root/my-script.js DRY_RUN=1 bash -s'
#   cat scripts/pi/remote/lib.sh scripts/pi/remote/lib-stack.sh scripts/pi/remote/gm-script.sh | ssh foundry-pi 'GM_SCRIPT=/root/my-script.js bash -s'
# ENABLE_MODULES="id1 id2" enables installed modules in the world first (a dry run only reports).
# A run that is not a dry run changes the campaign world: a dietpi-backup snapshot and the user's
# OK come first (CLAUDE.md, the Pi rule). It also needs a dry run of the same file (same sha256)
# that ended without an error: a marker in $TOOL_DATA/gm-scripts or the dry run's end line in the
# journal. In an emergency NO_DRY_RUN_REASON="why" skips that check; the reason goes to the journal.
#
# What it does: keeps a copy of the script under $TOOL_DATA/gm-scripts (named by time and sha256),
# stops the Assistant GM service (one Chromium on the Pi, one browser holding the bridge link), runs
# `assistant-gm.mjs script` as the foundry user in a transient systemd unit, so the file, its
# sha256, the mode and the result land in the journal, prints that log, and starts the service
# again, also when the script fails.
# On a Pi that runs the stack as containers (D-153; use_stack in lib-stack.sh finds out) the Assistant GM is the gm-browser
# container: it is stopped and started with docker stop and docker start (svc_stop, svc_start; never recreated), and the
# script still runs with the host's Chromium and checkout in the transient systemd unit, so the journal record, the
# dry-run marker and the sha256 check are the same on both paths. Foundry's container is left running (the script talks to
# it on loopback). A container that was not running before is not started afterwards.

need_lib_stack
require_root
use_stack "gm-script (it stops and starts the Assistant GM)"
require_arm64
have_systemd || die "needs systemd (the Pi, not a test container)"

script_src="${GM_SCRIPT:?set GM_SCRIPT to the script file on the Pi}"
dry_run="${DRY_RUN:-}"
driver="$TOOL_DIR/gm-browser/assistant-gm.mjs"
env_file="$TOOL_ETC/assistant-gm.env"

if [ ! -f "$driver" ]; then
  if [ "$STACK" = containers ]; then
    die "no $driver: the script runs with the host's copy of the driver, which a Pi on containers may not have (the image carries its own). scp scripts/pi/remote/assistant-gm.mjs foundry-pi:/root/ and run stage 5 first"
  fi
  die "no $driver: run stage 5 first"
fi
[ -f "$env_file" ] || die "no $env_file: the Assistant GM is not set up"
[ -f "$script_src" ] && [ ! -L "$script_src" ] || die "$script_src is not a regular file"

modules=()
for id in ${ENABLE_MODULES:-}; do
  [[ "$id" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ ]] || die "odd module id: $id"
  [ -f "$FOUNDRY_DATA/Data/modules/$id/module.json" ] || die "module $id is not installed"
  modules+=(--enable-module "$id")
done

stamp="$(date +%Y%m%d-%H%M%S)"
store="$TOOL_DATA/gm-scripts"
tag=foundry-ai-tool-gm-script
install -d -m 755 "$store"
# Copy first and hash the copy: the copy is what runs, so a change to the source after this point
# cannot slip past the dry-run check.
incoming="$store/incoming-$stamp-$$.js"
install -m 644 "$script_src" "$incoming"
sha="$(sha256sum "$incoming" | cut -d' ' -f1)"
sha12="${sha:0:12}"

# A real run only after a dry run of the same file passed (a marker here, or the journal).
# grep -c reads the whole journal (grep -q could stop early and fail the pipe under pipefail).
if [ -z "$dry_run" ]; then
  if compgen -G "$store/*-$sha12-dry-run.ok" >/dev/null \
    || journalctl -t "$tag" -o cat --no-pager 2>/dev/null | grep -c " sha256 $sha (dry run) exit 0$" >/dev/null; then
    ok "a dry run of this script (sha256 $sha12) passed before"
  elif [ -n "${NO_DRY_RUN_REASON:-}" ]; then
    warn "no dry run of this script (sha256 $sha12); going ahead because NO_DRY_RUN_REASON is set: $NO_DRY_RUN_REASON"
    logger -t "$tag" "real run of $script_src sha256 $sha WITHOUT a dry run: $NO_DRY_RUN_REASON"
  else
    rm -f -- "$incoming"
    die "no passed dry run of this script (sha256 $sha12): run it with DRY_RUN=1 first (in an emergency, NO_DRY_RUN_REASON=\"why\" skips this check and logs the reason)"
  fi
fi

mode="for real"
copy="$store/$stamp-$sha12.js"
flags=()
if [ -n "$dry_run" ]; then
  mode="dry run"
  copy="$store/$stamp-$sha12-dry-run.js"
  flags=(--dry-run)
fi
mv -- "$incoming" "$copy"
args=(script "$copy" "${flags[@]}" "${modules[@]}")
say "GM script $script_src (sha256 $sha, $mode), kept as $copy"
logger -t "$tag" "start $script_src sha256 $sha ($mode)"

unit="foundry-ai-tool-gm-script-$stamp"
was_active=0
# Also when SSH drops during the run: stop the script's unit first, so the service's browser never
# runs beside a script that is still going. The trap is set before the stop: a stop that fails halfway
# still puts the browser back (starting one that runs is harmless).
restore() {
  systemctl stop "$unit" 2>/dev/null || true
  if [ "$was_active" = 1 ]; then
    svc_start gm-browser && ok "started the Assistant GM again" || warn "the Assistant GM did not start: $(svc_logs_hint gm-browser)"
  fi
}
trap restore EXIT
active_rc=0
svc_active gm-browser || active_rc=$?
case "$active_rc" in
  0) was_active=1 ;;
  1) ;;
  *) die "the Docker daemon does not answer, so whether the Assistant GM container runs is unknown: the script is not run beside it. Look at: systemctl status docker. Nothing was changed" ;;
esac
if [ "$was_active" = 1 ]; then
  svc_stop gm-browser || die "the Assistant GM did not stop ($(svc_logs_hint gm-browser)): the script is not run beside a second browser"
  ok "stopped the Assistant GM for the run"
fi

status=0
systemd-run --quiet --wait --collect --unit="$unit" \
  --uid="$FOUNDRY_USER" --gid="$FOUNDRY_USER" \
  -p EnvironmentFile="$env_file" -p Nice=10 -p NoNewPrivileges=true \
  --setenv=HOME="$TOOL_DATA" --setenv=TOOL_APP="$TOOL_DIR/app" \
  --setenv=FOUNDRY_URL=http://127.0.0.1:30000 --setenv=CHROMIUM=/usr/bin/chromium \
  "$NODE_DIR/bin/node" "$driver" "${args[@]}" || status=$?
journalctl -u "$unit" --no-pager -o cat || true
logger -t "$tag" "end $script_src sha256 $sha ($mode) exit $status"
[ "$status" = 0 ] || die "the GM script failed (exit $status); the log is above (journalctl -u $unit)"
if [ -n "$dry_run" ]; then
  printf 'dry run of %s passed at %s (%s)\n' "$sha" "$stamp" "$script_src" >"$store/$stamp-$sha12-dry-run.ok"
  ok "dry run passed; a real run of this file (sha256 $sha12) may follow after the user's OK"
fi
ok "GM script done ($mode)"
