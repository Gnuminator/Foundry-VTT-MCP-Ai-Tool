#!/usr/bin/env bash
# Pi stage 13 (scripts/pi/remote/13-player-creation.sh, player creation) on a CUT-OVER Pi (D-153): Foundry and the Assistant GM browser are
# the two containers of the stack, the module folder, the worlds and options.json are folders under the Foundry data folder. The real
# lib.sh and the real stage run against the shared fake docker (bin/fake-docker, container state as files) and stand-ins for systemctl,
# runuser, id, flock, chown, curl and Node, all inside a sandbox folder under /tmp, so this also runs in Git Bash and changes nothing
# outside /tmp:
#   REPO=$PWD bash scripts/pi/container-test/stage13-stack-scenarios.sh
# The last line is ALL SCENARIOS OK when every one passed. The units side (systemctl, journalctl) is stage13-scenarios.sh, in the ARM64
# container (player-creation.test.mjs). Actor Studio is already installed at the pinned version here (part A is the same on both paths and
# runs in the container scenarios), so these exercise part B: the stops, starts and the join wait. The settings driver is a stand-in.
# Scenarios:
#   1 a full run: only the foundry and gm-browser containers are stopped and started (never recreated or removed), no systemctl start or
#     stop, no compose call, the driver ran once per world, options.json launches the first world again, both containers run, the
#     "joined world" line is read from the container log
#   2 somebody is online: refused with nothing changed, the Assistant GM container started again
#   3 the settings driver fails in the second world: options.json is back, both containers run again, the exit is not 0
#   4 the docker stop of the foundry container fails: nothing changed in options.json, both containers run again
#   5 the Assistant GM container does not start at the end: the run fails, options.json is back, Foundry runs
#   6 Foundry and the Assistant GM browser were stopped before the run: both are left stopped, options.json is back
#   7 a unit running next to the containers (a mixed state) and a Docker daemon that does not answer: refused, nothing changed
set -uo pipefail
. "$(dirname "${BASH_SOURCE[0]:-/nonexistent}")/lib.sh" || { echo "REFUSED: container-test/lib.sh not found"; exit 98; }

REPO="${REPO:-/repo}"
H="$REPO/scripts/pi/container-test"
STAGE="${STAGE:-$REPO/scripts/pi/remote/13-player-creation.sh}"
LIB="$REPO/scripts/pi/remote/lib.sh"
LIBSTACK="$(dirname "$LIB")/lib-stack.sh" # the Compose helpers, piped after lib.sh (pi-lib-split)

root="$(mktemp -d)"
trap 'rm -rf "${root:?}"' EXIT
n=0
REAL_NODE="$(command -v node || true)"
[ -n "$REAL_NODE" ] || { echo "FAIL: node is needed (the stage reads JSON with it)"; exit 1; }
PINNED_VERSION="$(sed -n 's/^PINNED_VERSION=//p' "$STAGE")"

new_pi() {
  local w
  SB="$root/pi.$((++n))"
  BIN="$SB/bin"
  # FAKE_DOCKER_SWITCHES: the fake's /tmp switches (dockerdown, restart-hook, ...) are this sandbox's own, so scenarios of other stages
  # running at the same time (node --test runs the files side by side) neither see mine nor break these
  export FAKE_DOCKER_DIR="$SB/dk" FAKE_DOCKER_CALLS="$SB/calls" FAKE_DOCKER_SWITCHES="$SB/sw"
  mkdir -p "$SB/sw"
  FD="$SB/foundry-data"
  DATA="$FD/Data"
  TOOLD="$SB/tool"
  ETC="$SB/etc"
  mkdir -p "$BIN" "$SB/state" "$SB/node/bin" "$FAKE_DOCKER_DIR/c" "$FD/Config" "$DATA/worlds" "$DATA/modules/foundryvtt-actor-studio" \
    "$TOOLD/app" "$TOOLD/gm-browser" "$ETC" "$SB/import"
  : >"$FAKE_DOCKER_CALLS"
  touch "$FAKE_DOCKER_DIR/startinghealth-gm-browser" # the real Assistant GM container is "starting" (health) for a minute after a start
  : >"$FAKE_DOCKER_DIR/events"
  cp "$H/bin/fake-docker" "$BIN/docker.real"
  chmod +x "$BIN/docker.real"
  # docker: the fake one, except that "failnext-<verb>-<service>" in the sandbox makes the next such call fail (once)
  cat >"$BIN/docker" <<EOF
#!/usr/bin/env bash
s="\${2#cid-}"
f="$SB/failnext-\$1-\$s"
if [ -f "\$f" ]; then rm -f "\$f"; echo "docker \$* (failed once)" >>"$SB/calls"; exit 1; fi
# "psquiet-after" holds N: the daemon answers the first N ps calls and not the ones after (it goes quiet once the stage has started)
if [ "\$1" = ps ] && [ -f "$SB/psquiet-after" ]; then
  c=\$(( \$(cat "$SB/pscount" 2>/dev/null || echo 0) + 1 )); echo "\$c" >"$SB/pscount"
  if [ "\$c" -gt "\$(cat "$SB/psquiet-after")" ]; then echo "docker \$* (daemon quiet)" >>"$SB/calls"; exit 1; fi
fi
exec "$BIN/docker.real" "\$@"
EOF
  printf '%s\n' '#!/bin/sh' "exec \"$REAL_NODE\" \"\$@\"" >"$SB/node/bin/node"
  chmod +x "$SB/node/bin/node"
  echo '{}' >"$TOOLD/app/package.json"
  echo "{\"id\":\"foundryvtt-actor-studio\",\"version\":\"$PINNED_VERSION\"}" >"$DATA/modules/foundryvtt-actor-studio/module.json"
  echo '{"port":30000,"world":"curse-of-strahd"}' >"$FD/Config/options.json"
  for w in curse-of-strahd strahd-kit; do
    mkdir -p "$DATA/worlds/$w/data/settings"
    echo "{\"id\":\"$w\"}" >"$DATA/worlds/$w/world.json"
    echo dummy >"$DATA/worlds/$w/data/settings/000001.log"
    printf 'GM_USER=Gamemaster\nGM_PASSWORD=secret123\n' >"$ETC/world-$w.env"
  done
  # the stand-in for the settings driver (the real one drives Chromium): it logs the world and fails when the scenario asks
  local sbw
  sbw="$(cygpath -m "$SB" 2>/dev/null || echo "$SB")" # Node on Windows wants a drive path
  cat >"$TOOLD/gm-browser/player-creation-settings.mjs" <<EOF
import { appendFileSync, existsSync } from 'node:fs';
appendFileSync('$sbw/driver', process.env.WORLD + '\n');
if (existsSync('$sbw/driverfail-' + process.env.WORLD)) process.exit(1);
EOF
  for w in foundry gm-browser bridge dashboard; do
    echo running >"$FAKE_DOCKER_DIR/c/$w"
    echo "NODE_ENV=production" >"$FAKE_DOCKER_DIR/env-$w"
  done
  echo 0 >"$SB/users"
  printf '%s\n' "FOUNDRY_DATA=\"$FD\"" "FOUNDRY_APP=\"$SB/app\"" "TOOL_DATA=\"$SB/state\"" "TOOL_DIR=\"$TOOLD\"" "TOOL_ETC=\"$ETC\"" "NODE_DIR=\"$SB/node\"" \
    'sleep() { :; }' 'have_systemd() { return 0; }' 'require_arm64() { :; }' >"$SB/override.sh"
  # the stage under test: its import folder is the sandbox's
  sed -e "s#^IMPORT=.*#IMPORT=\"$SB/import\"#" "$STAGE" >"$SB/stage13.sh"
  grep -q "^IMPORT=\"$SB/import\"\$" "$SB/stage13.sh" || {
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
  is-enabled) echo enabled ;; # docker.service is enabled: a silent daemon is "unknown", never "no containers" (docker_cannot_return)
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
  # runuser -u USER -- COMMAND...: just the command (the sandbox has no such user)
  cat >"$BIN/runuser" <<'EOF'
#!/usr/bin/env bash
while [ $# -gt 0 ] && [ "$1" != -- ]; do shift; done
shift
exec "$@"
EOF
  printf '#!/usr/bin/env bash\nexit 0\n' >"$BIN/chown"
  printf '#!/usr/bin/env bash\nexit 0\n' >"$BIN/flock"
  # install -d [-m MODE] [-o OWNER] [-g GROUP] DIR... (Git Bash cannot change the mode of a folder it did not create): just the folders
  cat >"$BIN/install" <<'EOF'
#!/usr/bin/env bash
a=()
while [ $# -gt 0 ]; do
  case "$1" in -d) ;; -m | -o | -g) shift ;; *) a+=("$1") ;; esac
  shift
done
mkdir -p "${a[@]}"
EOF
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

run_stage() { # env assignments: run_stage VAR=value ...
  (
    cd "$SB" || exit 99
    export PATH="$BIN:$PATH"
    export NO_SNAPSHOT=1
    for kv in "$@"; do export "${kv?}"; done
    cat "$LIB" "$LIBSTACK" "$SB/override.sh" "$SB/stage13.sh" | bash -s 2>&1
  )
}
events() { cat "$FAKE_DOCKER_DIR/events"; }
only_two() { # every container event is on the foundry or gm-browser container, and none recreates, removes or runs compose
  ! events | grep -qE '^(recreate|create|rm) ' && ! events | grep -qE ' (bridge|dashboard)$' && ! grep -q '^docker compose' "$FAKE_DOCKER_CALLS"
}
no_unit_changes() { ! grep -qE '^systemctl (start|stop|restart|try-restart|enable)' "$SB/calls"; }
both_run() { [ "$(cat "$FAKE_DOCKER_DIR/c/foundry")" = running ] && [ "$(cat "$FAKE_DOCKER_DIR/c/gm-browser")" = running ]; }
opt_world() { sed -n 's/.*"world": *"\([^"]*\)".*/\1/p' "$FD/Config/options.json"; }
flat() { events | tr '\n' ';'; }

# 1. a full run
new_pi
out="$(run_stage)"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(opt_world)" = curse-of-strahd ] && both_run && only_two && no_unit_changes &&
  [ "$(tr '\n' ' ' <"$SB/driver")" = "strahd-kit curse-of-strahd " ] &&
  [ "$(flat)" = "stop gm-browser;stop foundry;start foundry;stop foundry;start foundry;stop foundry;restart foundry;restart gm-browser;" ] &&
  echo "$out" | grep -q 'the Assistant GM browser joined the world'; then
  pass "full run: only the two containers stopped and started, the driver ran for the kit world and the campaign, options.json launches the campaign again, both run, the join is read from the container log"
else
  fail "full run (exit $rc): $out; events $(flat); calls $(tr '\n' ';' <"$FAKE_DOCKER_CALLS")"
fi

# 2. somebody is online
new_pi
echo 2 >"$SB/users"
out="$(run_stage)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'user(s) are online' && [ "$(opt_world)" = curse-of-strahd ] && both_run && only_two && no_unit_changes &&
  [ ! -e "$SB/driver" ] && [ "$(flat)" = "stop gm-browser;start gm-browser;" ]; then
  pass "somebody is online: refused, nothing changed, the Assistant GM container started again"
else
  fail "online (exit $rc): $out; events $(flat)"
fi

# 3. the driver fails in the second world
new_pi
touch "$SB/driverfail-curse-of-strahd"
out="$(run_stage)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'the settings for curse-of-strahd failed' && [ "$(opt_world)" = curse-of-strahd ] && both_run && only_two &&
  no_unit_changes && echo "$out" | grep -q 'the run did not finish'; then
  pass "a driver that fails in the campaign: options.json is back, Foundry and the Assistant GM container run again"
else
  fail "driver fails (exit $rc): $out; events $(flat)"
fi

# 4. the stop of the foundry container fails
new_pi
touch "$FAKE_DOCKER_DIR/stopfail-foundry" # per sandbox: the shared /tmp/stopfail is read by every lane's scenarios at once
out="$(run_stage)"; rc=$?
if [ "$rc" -ne 0 ] && [ "$(opt_world)" = curse-of-strahd ] && both_run && only_two && [ ! -e "$SB/driver" ] && echo "$out" | grep -q 'the run did not finish'; then
  pass "a docker stop of foundry that fails: options.json untouched, no driver run, both containers run"
else
  fail "stop fails (exit $rc): $out; events $(flat)"
fi

# 5. the Assistant GM container does not start at the end
new_pi
touch "$FAKE_DOCKER_DIR/startfail-gm-browser"
out="$(run_stage)"; rc=$?
if [ "$rc" -ne 0 ] && [ "$(opt_world)" = curse-of-strahd ] && [ "$(cat "$FAKE_DOCKER_DIR/c/foundry")" = running ] && only_two && no_unit_changes &&
  [ "$(tr '\n' ' ' <"$SB/driver")" = "strahd-kit curse-of-strahd " ]; then
  pass "an Assistant GM container that does not start: the run fails, options.json launches the campaign, Foundry runs"
else
  fail "gm start fails (exit $rc): $out; events $(flat)"
fi

# 6. both were stopped before the run
new_pi
echo exited >"$FAKE_DOCKER_DIR/c/foundry"
echo exited >"$FAKE_DOCKER_DIR/c/gm-browser"
out="$(run_stage)"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(opt_world)" = curse-of-strahd ] && [ "$(cat "$FAKE_DOCKER_DIR/c/foundry")" = exited ] && [ "$(cat "$FAKE_DOCKER_DIR/c/gm-browser")" = exited ] &&
  only_two && no_unit_changes && echo "$out" | grep -q 'left stopped' && [ "$(tr '\n' ' ' <"$SB/driver")" = "strahd-kit curse-of-strahd " ]; then
  pass "Foundry and the Assistant GM browser stopped before the run: both left stopped, options.json launches the campaign"
else
  fail "services off (exit $rc): $out; events $(flat)"
fi

# 6b. the daemon goes quiet after use_stack: unknown is not "Foundry is not running"
new_pi
echo 1 >"$SB/psquiet-after"
out="$(run_stage)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'whether foundry runs is unknown' && [ "$(opt_world)" = curse-of-strahd ] && [ -z "$(events)" ] && [ ! -e "$SB/driver" ] && both_run; then
  pass "a daemon that goes quiet after the start check: refused before anything changed (no stop of a Foundry that may have players in it)"
else
  fail "quiet daemon (exit $rc): $out; events $(flat); ps calls $(cat "$SB/pscount" 2>/dev/null)"
fi

# 6c. the Assistant GM container crash-loops after its start at the end
new_pi
touch "$FAKE_DOCKER_DIR/crashloop-gm-browser"
out="$(run_stage)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'did not stay up' && [ "$(opt_world)" = curse-of-strahd ] && [ "$(cat "$FAKE_DOCKER_DIR/c/foundry")" = running ] && only_two && no_unit_changes; then
  pass "an Assistant GM container that restarts in a loop after its start: the run fails (svc_stays_up), options.json launches the campaign"
else
  fail "crash loop (exit $rc): $out; events $(flat)"
fi

# 7. a unit next to the containers, and a silent Docker daemon
new_pi
touch "$SB/state/active-foundry.service"
out="$(run_stage)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'a mixed state' && [ "$(opt_world)" = curse-of-strahd ] && [ -z "$(events)" ] && [ ! -e "$SB/driver" ] && no_unit_changes; then
  pass "a unit running next to the containers: refused, nothing changed"
else
  fail "mixed (exit $rc): $out"
fi
new_pi
touch "$SB/sw/dockerdown"
out="$(run_stage)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'the Docker daemon does not answer' && [ "$(opt_world)" = curse-of-strahd ] && [ -z "$(events)" ] && [ ! -e "$SB/driver" ]; then
  pass "a Docker daemon that does not answer: refused, nothing changed"
else
  fail "daemon down (exit $rc): $out"
fi

[ "$fails" -eq 0 ] && echo "ALL SCENARIOS OK" || exit 1
