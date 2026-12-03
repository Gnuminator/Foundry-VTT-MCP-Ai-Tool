#!/usr/bin/env bash
# Pi stage 25 (scripts/pi/remote/25-modules.sh, the pinned module install) on a CUT-OVER Pi (D-153): Foundry and the Assistant GM browser
# are two containers of the stack, the modules are folders under the Foundry data folder. The real lib.sh and the real stage run against
# the shared fake docker (bin/fake-docker, container state as files) and stand-ins for systemctl, id, flock, chown, runuser, stat, curl,
# ss and Node, all inside a sandbox folder under /tmp, so this also runs in Git Bash and changes nothing outside /tmp:
#   REPO=$PWD bash scripts/pi/container-test/stage25-stack-scenarios.sh
# The last line is ALL SCENARIOS OK when every one passed. The units side (systemctl, journalctl) and the full set of refusals are
# stage25-scenarios.sh, in the ARM64 container (modules-stage.test.mjs). Scenarios:
#   1 a dry run on Compose changes nothing and touches no container
#   2 APPLY with no trial: the browser then Foundry stop, Foundry restarts, the browser starts; nothing else is touched (no recreate,
#     no compose, no systemctl); the module is installed, the old folder kept; a module problem in Foundry's log since the start is reported
#   3 UNDO=1 after it: the old folder is back, the same two containers only
#   4 a dnd5e trial open (phase trial) with the kit world launched: the stage runs (how PHB 3.0.0 gets onto strahd-kit)
#   5 a trial open with the campaign launched: refused, nothing changed, no container touched
#   6 a trial in phase installing, switching or rolling-back, kit world launched: refused
#   7 a trial that is switched: runs on the campaign
#   8 Foundry's restart fails: the old folder is back, both containers run
#   9 the foundry container is not running: refused, with the container named in the message
#  10 a unit running next to the containers (mixed state) and a Docker daemon that does not answer: refused, nothing changed
set -uo pipefail
. "$(dirname "${BASH_SOURCE[0]:-/nonexistent}")/lib.sh" || { echo "REFUSED: container-test/lib.sh not found"; exit 98; }

REPO="${REPO:-/repo}"
H="$REPO/scripts/pi/container-test"
STAGE="${STAGE:-$REPO/scripts/pi/remote/25-modules.sh}"
LIB="$REPO/scripts/pi/remote/lib.sh"
LIBSTACK="$(dirname "$LIB")/lib-stack.sh" # the Compose helpers, piped after lib.sh (pi-lib-split)

root="$(mktemp -d)"
trap 'rm -rf "${root:?}"' EXIT # nothing outside the sandbox: the fake docker's /tmp switch files live in $SB/t (FAKE_DOCKER_SWITCHES)
n=0
REAL_NODE="$(command -v node || true)"
[ -n "$REAL_NODE" ] || { echo "FAIL: node is needed (the stage reads JSON with it, the zips are made with it)"; exit 1; }
command -v unzip >/dev/null || { echo "FAIL: unzip is needed (the stage unpacks the pinned zips with it)"; exit 1; }

new_pi() {
  local w
  SB="$root/pi.$((++n))"
  BIN="$SB/bin"
  export FAKE_DOCKER_DIR="$SB/dk" FAKE_DOCKER_CALLS="$SB/calls" FAKE_DOCKER_SWITCHES="$SB/t"
  FD="$SB/foundry-data"
  DATA="$FD/Data"
  MODS="$DATA/modules"
  IMPORT="$SB/import"
  TRIAL="$IMPORT/system-trial"
  MIRROR="$SB/mirror"
  mkdir -p "$BIN" "$SB/t" "$SB/app" "$SB/state" "$SB/node/bin" "$SB/tool" "$FAKE_DOCKER_DIR/c" "$FD/Config" "$DATA/worlds" "$MODS" "$IMPORT" "$MIRROR/modules"
  : >"$FAKE_DOCKER_CALLS"
  : >"$FAKE_DOCKER_DIR/events"
  echo '{"version":"14.368.0"}' >"$SB/app/package.json"
  echo '{"world":"curse-of-strahd"}' >"$FD/Config/options.json"
  for w in foundry gm-browser bridge dashboard; do
    echo running >"$FAKE_DOCKER_DIR/c/$w"
    echo "NODE_ENV=production" >"$FAKE_DOCKER_DIR/env-$w"
  done
  echo "1 [assistant-gm] joined world curse-of-strahd as Assistant GM (GM: true, module active: true)" >"$FAKE_DOCKER_DIR/log-gm-browser"
  : >"$FAKE_DOCKER_DIR/log-foundry"
  echo 0 >"$SB/users"
  # one module installed (alpha 1.0.0), the archive pins alpha 1.1.0
  mkdir -p "$MODS/alpha"
  printf '{"id":"alpha","version":"1.0.0"}' >"$MODS/alpha/module.json"
  echo "old 1.0.0" >"$MODS/alpha/marker.txt"
  node "$H/make-zip.mjs" "$MIRROR/modules-alpha.zip" 'module.json={"id":"alpha","version":"1.1.0"}' 'marker.txt=new 1.1.0'
  mkdir -p "$MIRROR/modules/alpha/1.1.0"
  mv "$MIRROR/modules-alpha.zip" "$MIRROR/modules/alpha/1.1.0/alpha-1.1.0.zip"
  SHA="$(sha256sum "$MIRROR/modules/alpha/1.1.0/alpha-1.1.0.zip" | cut -d' ' -f1)"
  printf '{"modules":{"alpha":{"version":"1.1.0","file":"modules/alpha/1.1.0/alpha-1.1.0.zip","sha256":"%s"}}}' "$SHA" >"$MIRROR/pinned.json"
  # docker: the fake one
  cp "$H/bin/fake-docker" "$BIN/docker"
  chmod +x "$BIN/docker"
  printf '%s\n' '#!/bin/sh' "exec \"$REAL_NODE\" \"\$@\"" >"$SB/node/bin/node"
  chmod +x "$SB/node/bin/node" # the stage tests -x on it (Git Bash does not care, Linux does)
  printf '%s\n' "FOUNDRY_DATA=\"$FD\"" "FOUNDRY_APP=\"$SB/app\"" "TOOL_DATA=\"$SB/tool\"" "NODE_DIR=\"$SB/node\"" "SYSTEM_TRIAL_DIR=\"$TRIAL\"" \
    'sleep() { :; }' 'have_systemd() { return 0; }' 'require_arm64() { :; }' >"$SB/override.sh"
  sed -e "s#^IMPORT=.*#IMPORT=\"$IMPORT\"#" "$STAGE" >"$SB/stage25.sh"
  grep -q "^IMPORT=\"$IMPORT\"\$" "$SB/stage25.sh" || {
    echo "SETUP FAILED: the IMPORT line of the stage"
    exit 97
  }
  write_stubs
}

write_stubs() {
  cat >"$BIN/systemctl" <<EOF
#!/usr/bin/env bash
echo "systemctl \$*" >>"$SB/calls"
S="$SB/state"
EOF
  cat >>"$BIN/systemctl" <<'EOF'
case "$1" in
  is-active) [ "${2:-}" = --quiet ] && u="$3" || u="$2"; [ -f "$S/active-$u" ]; exit $? ;;
  show) echo "" ;;
  is-enabled) echo enabled ;;
esac
exit 0
EOF
  cat >"$BIN/id" <<'EOF'
#!/usr/bin/env bash
case "${1:-}" in
  -u) if [ -n "${2:-}" ]; then echo 996; else echo 0; fi ;;
  foundry) exit 0 ;;
  *) exec /usr/bin/id "$@" ;;
esac
EOF
  printf '#!/usr/bin/env bash\nexit 0\n' >"$BIN/chown"
  printf '#!/usr/bin/env bash\nexit 0\n' >"$BIN/flock"
  # runuser -u USER -- CMD...: just the command (the sandbox has no foundry user)
  printf '%s\n' '#!/usr/bin/env bash' 'while [ "${1:-}" != -- ] && [ $# -gt 0 ]; do shift; done' 'shift' 'exec "$@"' >"$BIN/runuser"
  # stat -c %U reports the foundry user (chown is a no-op here); everything else is the real stat
  cat >"$BIN/stat" <<'EOF'
#!/usr/bin/env bash
if [ "${1:-}" = -c ] && [ "${2:-}" = %U ]; then echo foundry; exit 0; fi
exec /usr/bin/stat "$@"
EOF
  # install -d [-m M] [-o U] [-g G] DIR...: just the folders
  cat >"$BIN/install" <<'EOF'
#!/usr/bin/env bash
a=()
while [ $# -gt 0 ]; do
  case "$1" in -d) ;; -m | -o | -g) shift ;; *) a+=("$1") ;; esac
  shift
done
mkdir -p "${a[@]}"
EOF
  printf '#!/usr/bin/env bash\nexit 0\n' >"$BIN/ss" # no connection: this stage never looks at the bridge link
  cat >"$BIN/curl" <<EOF
#!/usr/bin/env bash
url="\${*: -1}"
case "\$url" in
  */join) [ "\$(cat "$FAKE_DOCKER_DIR/c/foundry" 2>/dev/null)" = running ] || exit 7; echo '<template id="join-game">' ;;
  */api/status)
    [ "\$(cat "$FAKE_DOCKER_DIR/c/foundry" 2>/dev/null)" = running ] || exit 7
    printf '{"users":%s}' "\$(cat "$SB/users")" ;;
  *) echo "fake curl: unexpected url \$url" >&2; exit 22 ;;
esac
EOF
  chmod +x "$BIN"/*
}

run_stage() { # run_stage VAR=value ...
  (
    cd "$SB" || exit 99
    export PATH="$BIN:$PATH"
    export NO_SNAPSHOT=1 MIRROR
    for kv in "$@"; do export "${kv?}"; done
    cat "$LIB" "$LIBSTACK" "$SB/override.sh" "$SB/stage25.sh" | bash -s 2>&1
  )
}
events() { cat "$FAKE_DOCKER_DIR/events"; }
only_two() { # every container event is on the foundry or gm-browser container, and none recreates, removes or runs compose
  ! events | grep -qE '^(recreate|create|rm) ' && ! events | grep -qE ' (bridge|dashboard)$' && ! grep -q '^docker compose' "$FAKE_DOCKER_CALLS"
}
no_unit_changes() { ! grep -qE '^systemctl (start|stop|restart|try-restart|enable)' "$SB/calls"; }
both_run() { [ "$(cat "$FAKE_DOCKER_DIR/c/foundry")" = running ] && [ "$(cat "$FAKE_DOCKER_DIR/c/gm-browser")" = running ]; }
alpha() { sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$MODS/alpha/module.json"; }
marker() { cat "$MODS/alpha/marker.txt" 2>/dev/null || echo none; }
untouched() { [ "$(alpha)" = 1.0.0 ] && [ "$(marker)" = "old 1.0.0" ] && [ ! -e "$IMPORT/modules-stage.state" ]; }
open_trial() { # $1 phase, $2 the world options.json launches
  mkdir -p "$TRIAL"
  printf 'phase=%s\n' "$1" >"$TRIAL/state"
  echo "{\"world\":\"$2\"}" >"$FD/Config/options.json"
}

# 1. dry run
new_pi
out="$(run_stage)"; rc=$?
if [ "$rc" -eq 0 ] && echo "$out" | grep -q 'dry run: nothing was changed' && echo "$out" | grep -q 'alpha: 1.0.0 -> 1.1.0' && untouched && [ -z "$(events)" ] && no_unit_changes; then
  pass "dry run on Compose: reads the pins, changes no folder, touches no container"
else
  fail "dry run (exit $rc): $out"
fi

# 2. APPLY, no trial
new_pi
touch "$FAKE_DOCKER_DIR/badline"
out="$(run_stage APPLY=1)"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(alpha)" = 1.1.0 ] && [ "$(marker)" = "new 1.1.0" ] && ls "$IMPORT"/prev-*-modules/alpha/marker.txt >/dev/null 2>&1 && both_run &&
  echo "$out" | grep -q 'the Assistant GM browser joined the world' && echo "$out" | grep -q 'mentions a module problem'; then
  pass "APPLY on Compose: alpha 1.1.0 in, the old folder kept, both containers run, the module problem in Foundry's log is reported"
else
  fail "apply (exit $rc): $out"
fi
if only_two && no_unit_changes && [ "$(events | tr '\n' ';')" = "stop gm-browser;stop foundry;restart foundry;start gm-browser;" ]; then
  pass "APPLY: docker stop gm-browser, stop foundry, restart foundry, start gm-browser; no recreate, no compose, no systemctl"
else
  fail "apply events: $(events | tr '\n' ';'); calls: $(tr '\n' ';' <"$FAKE_DOCKER_CALLS")"
fi

# 3. UNDO
: >"$FAKE_DOCKER_DIR/events"
rm -f "$FAKE_DOCKER_DIR/badline"
out="$(run_stage UNDO=1)"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(alpha)" = 1.0.0 ] && [ "$(marker)" = "old 1.0.0" ] && both_run && only_two && no_unit_changes &&
  [ "$(events | tr '\n' ';')" = "stop gm-browser;stop foundry;restart foundry;start gm-browser;" ]; then
  pass "UNDO=1: the old folder is back, the same two containers only"
else
  fail "undo (exit $rc): $out; events $(events | tr '\n' ';')"
fi

# 4. a trial open, kit world launched: runs
new_pi
open_trial trial strahd-kit
printf 'alpha\t1.0.0\n' >"$TRIAL/modules.list"
out="$(run_stage APPLY=1)"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(alpha)" = 1.1.0 ] && both_run && only_two && echo "$out" | grep -q 'stage 14 MODE=rollback puts the module set from before the trial back'; then
  pass "a trial in phase trial with strahd-kit launched: the stage installs the modules (PHB 3.0.0 on the kit world)"
else
  fail "trial + kit (exit $rc): $out"
fi

# 4b. the same, but a trial opened before stage 14 kept a module copy: the warning says UNDO=1 comes first
new_pi
open_trial trial strahd-kit
out="$(run_stage APPLY=1)"; rc=$?
if [ "$rc" -eq 0 ] && echo "$out" | grep -q 'kept no copy of the module set.*run this stage with UNDO=1 BEFORE MODE=rollback'; then
  pass "a trial with no module copy: the stage warns that UNDO=1 comes before MODE=rollback"
else
  fail "trial without a module copy (exit $rc): $out"
fi

# 5. a trial open, campaign launched: refused
new_pi
open_trial trial curse-of-strahd
out="$(run_stage APPLY=1)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'a dnd5e system trial is open' && untouched && [ -z "$(events)" ]; then
  pass "a trial open with the campaign launched: refused, nothing changed, no container touched"
else
  fail "trial + campaign (exit $rc): $out"
fi

# 6. other trial phases, kit world launched: refused
for ph in installing switching rolling-back; do
  new_pi
  open_trial "$ph" strahd-kit
  out="$(run_stage APPLY=1)"; rc=$?
  if [ "$rc" -ne 0 ] && echo "$out" | grep -q "phase $ph" && untouched && [ -z "$(events)" ]; then
    pass "a trial in phase $ph: refused even with the kit world launched"
  else
    fail "phase $ph (exit $rc): $out"
  fi
done

# 7. a switched trial runs on the campaign
new_pi
open_trial switched curse-of-strahd
out="$(run_stage APPLY=1)"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(alpha)" = 1.1.0 ] && both_run && ! echo "$out" | grep -q 'BEFORE MODE=rollback'; then
  pass "a switched trial no longer blocks the stage and gives no rollback warning"
else
  fail "switched (exit $rc): $out"
fi

# 8. Foundry's restart fails
new_pi
touch "$FAKE_DOCKER_DIR/startfail-foundry"
out="$(run_stage APPLY=1)"; rc=$?
rm -f "$FAKE_DOCKER_DIR/startfail-foundry"
if [ "$rc" -ne 0 ] && [ "$(alpha)" = 1.0.0 ] && [ "$(marker)" = "old 1.0.0" ] && echo "$out" | grep -q 'the run did not finish' && only_two && no_unit_changes; then
  pass "a docker restart of foundry that fails: the old folder is back, only the two containers touched, the run says it did not finish"
else
  fail "restart fails (exit $rc): $out; events $(events | tr '\n' ';')"
fi

# 9. the foundry container is not running
new_pi
echo exited >"$FAKE_DOCKER_DIR/c/foundry"
out="$(run_stage APPLY=1)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'the foundry container is not running' && untouched && [ -z "$(events)" ]; then
  pass "Foundry's container stopped: refused with the container named, nothing changed"
else
  fail "foundry stopped (exit $rc): $out"
fi

# 10. a mixed state and a silent daemon
new_pi
: >"$SB/state/active-foundry.service"
out="$(run_stage APPLY=1)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'a mixed state' && untouched && [ -z "$(events)" ]; then
  pass "a unit running next to the containers: refused, nothing changed"
else
  fail "mixed (exit $rc): $out"
fi
new_pi
touch "$FAKE_DOCKER_SWITCHES/dockerdown"
out="$(run_stage APPLY=1)"; rc=$?
rm -f "$FAKE_DOCKER_SWITCHES/dockerdown"
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'the Docker daemon does not answer' && untouched && [ -z "$(events)" ]; then
  pass "a Docker daemon that does not answer: refused, nothing changed"
else
  fail "daemon down (exit $rc): $out"
fi

[ "$fails" -eq 0 ] && echo "ALL SCENARIOS OK" || exit 1
