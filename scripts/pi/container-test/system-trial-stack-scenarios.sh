#!/usr/bin/env bash
# Pi stage 14 (scripts/pi/remote/14-system-trial.sh, the dnd5e system trial) on a CUT-OVER Pi (D-153): Foundry and the Assistant GM browser
# are the two containers of the stack, the dnd5e folder and the worlds are folders under the Foundry data folder. The real lib.sh and
# the real stage run against the shared fake docker (bin/fake-docker, container state as files) and stand-ins for systemctl, id, flock,
# chown, curl, ss and Node, all inside a sandbox folder under /tmp, so this also runs in Git Bash and changes nothing outside /tmp:
#   REPO=$PWD bash scripts/pi/container-test/system-trial-stack-scenarios.sh
# The last line is ALL SCENARIOS OK when every one passed. The units side (systemctl, journalctl) is system-trial-scenarios.sh, in the
# ARM64 container (system-trial.test.mjs). The fake Foundry is /tmp/restart-hook: the fake docker runs it on every start of the foundry
# container, and it opens the world options.json names (it writes into it and sets its systemVersion to the installed dnd5e).
# Scenarios:
#   1 MODE=status on Compose is read-only: it says the stack runs as containers, touches no container and writes nothing
#   2 MODE=trial: only the foundry and gm-browser containers are stopped and started (never recreated, never removed), dnd5e 6.1.1 is in,
#     the kit world is launched, the old version and the world copies are kept, no systemctl start or stop, no compose call
#   3 MODE=rollback after it: 6.0.6 back, the kit reset from the copy, the campaign launched again, the same two containers only
#   4 MODE=switch after a trial: the campaign is launched on the new version, phase switched
#   5 a trial that fails at the stop (docker stop of the foundry container fails): nothing changed, both containers running again
#   6 a trial that fails at the start (the first docker restart of foundry fails): the old dnd5e folder, the kit world and options.json
#     are back, the trial folder is kept apart, both containers run
#   7 a trial that fails at the start of the Assistant GM container: the same
#   8 a switch that fails at the start: phase trial again, the kit and the campaign as they were, both containers run
#   9 a rollback that fails at the start says so; the rerun finishes it
#  10 somebody is online: refused with nothing changed, the Assistant GM container started again
#  11 a unit running next to the containers (a mixed state) and a Docker daemon that does not answer: refused, nothing changed
set -uo pipefail
. "$(dirname "${BASH_SOURCE[0]:-/nonexistent}")/lib.sh" || { echo "REFUSED: container-test/lib.sh not found"; exit 98; }

REPO="${REPO:-/repo}"
H="$REPO/scripts/pi/container-test"
STAGE="${STAGE:-$REPO/scripts/pi/remote/14-system-trial.sh}"
LIB="$REPO/scripts/pi/remote/lib.sh"
LIBSTACK="$(dirname "$LIB")/lib-stack.sh" # the Compose helpers, piped after lib.sh (pi-lib-split)

root="$(mktemp -d)"
trap 'rm -rf "${root:?}" /tmp/restart-hook /tmp/stopfail /tmp/dockerdown /tmp/foundry-container-down /tmp/gm-nojoin' EXIT
n=0
REAL_NODE="$(command -v node || true)"
[ -n "$REAL_NODE" ] || { echo "FAIL: node is needed (the stage reads JSON with it, the zip is made with it)"; exit 1; }

mkzip() { # $1 out, $2 dnd5e version of the release
  node "$H/make-zip.mjs" "$1" \
    "system.json={\"id\":\"dnd5e\",\"version\":\"$2\",\"compatibility\":{\"minimum\":\"14.367\",\"verified\":\"14.368\",\"maximum\":\"14\"},\"flags\":{\"needsMigrationVersion\":\"6.0.0\"}}" \
    "release.txt=dnd5e $2 files"
}

new_pi() {
  local w
  SB="$root/pi.$((++n))"
  BIN="$SB/bin"
  export FAKE_DOCKER_DIR="$SB/dk" FAKE_DOCKER_CALLS="$SB/calls"
  FD="$SB/foundry-data"
  DATA="$FD/Data"
  IMPORT="$SB/import"
  TRIAL="$IMPORT/system-trial"
  rm -f /tmp/restart-hook /tmp/stopfail /tmp/dockerdown /tmp/foundry-container-down /tmp/gm-nojoin
  mkdir -p "$BIN" "$SB/app" "$SB/state" "$SB/node/bin" "$FAKE_DOCKER_DIR/c" "$FD/Config" "$DATA/worlds" "$DATA/systems/dnd5e" "$IMPORT"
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
exec "$BIN/docker.real" "\$@"
EOF
  printf '%s\n' '#!/bin/sh' "exec \"$REAL_NODE\" \"\$@\"" >"$SB/node/bin/node"
  echo '{"version":"14.368.0"}' >"$SB/app/package.json"
  echo '{"port":30000,"world":"curse-of-strahd"}' >"$FD/Config/options.json"
  printf '{"id":"dnd5e","version":"6.0.6","compatibility":{"minimum":"14.359","verified":"14.368"}}\n' >"$DATA/systems/dnd5e/system.json"
  echo "dnd5e 6.0.6 files" >"$DATA/systems/dnd5e/release.txt"
  for w in curse-of-strahd strahd-kit frostmaiden-training; do
    mkdir -p "$DATA/worlds/$w/data"
    printf '{"id":"%s","system":"dnd5e","systemVersion":"6.0.6","flags":{"dnd5e":{"version":"6.0.6"}}}\n' "$w" >"$DATA/worlds/$w/world.json"
    echo original >"$DATA/worlds/$w/data/marker.txt"
  done
  mkzip "$IMPORT/release.zip" 6.1.1
  SHA="$(sha256sum "$IMPORT/release.zip" | cut -d' ' -f1)"
  for w in foundry gm-browser bridge dashboard; do
    echo running >"$FAKE_DOCKER_DIR/c/$w"
    echo "NODE_ENV=production" >"$FAKE_DOCKER_DIR/env-$w"
  done
  echo 0 >"$SB/users"
  # the fake Foundry: opens the world options.json names, which writes into it and migrates its world.json to the installed dnd5e
  cat >/tmp/restart-hook <<EOF
#!/usr/bin/env bash
data="$DATA"
world="\$(sed -n 's/.*"world": *"\\([^"]*\\)".*/\\1/p' "$FD/Config/options.json")"
ver="\$(sed -n 's/.*"version": *"\\([^"]*\\)".*/\\1/p' "\$data/systems/dnd5e/system.json" | head -n1)"
[ ! -f "$SB/hookstop" ] || touch /tmp/stopfail
[ -n "\$world" ] || exit 0
mkdir -p "\$data/worlds/\$world/data"
echo "opened on dnd5e \$ver" >"\$data/worlds/\$world/data/opened-by-foundry.txt"
sed -i "s/\\"systemVersion\\": *\\"[^\\"]*\\"/\\"systemVersion\\":\\"\$ver\\"/" "\$data/worlds/\$world/world.json"
EOF
  chmod +x /tmp/restart-hook
  printf '%s\n' "FOUNDRY_DATA=\"$FD\"" "FOUNDRY_APP=\"$SB/app\"" "TOOL_DATA=\"$SB/tool\"" "NODE_DIR=\"$SB/node\"" \
    'sleep() { :; }' 'have_systemd() { return 0; }' 'require_arm64() { :; }' >"$SB/override.sh"
  # the stage under test: its import folder and the pin of the zip made here (the real pin is the real release's)
  sed -e "s#^IMPORT=.*#IMPORT=\"$IMPORT\"#" -e "s/^PIN_SHA256=.*/PIN_SHA256=$SHA/" "$STAGE" >"$SB/stage14.sh"
  grep -q "^PIN_SHA256=$SHA\$" "$SB/stage14.sh" && grep -q "^IMPORT=\"$IMPORT\"\$" "$SB/stage14.sh" || {
    echo "SETUP FAILED: the PIN_SHA256 or IMPORT line of the stage"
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
  printf '#!/usr/bin/env bash\nexit 0\n' >"$BIN/chown"
  printf '#!/usr/bin/env bash\nexit 0\n' >"$BIN/flock"
  # install -d -m 700 DIR (Git Bash cannot change the mode of a folder it did not create): just the folders
  cat >"$BIN/install" <<'EOF'
#!/usr/bin/env bash
a=()
while [ $# -gt 0 ]; do
  case "$1" in -d) ;; -m) shift ;; *) a+=("$1") ;; esac
  shift
done
mkdir -p "${a[@]}"
EOF
  printf '#!/usr/bin/env bash\necho "ESTAB 0 0 127.0.0.1:31415 127.0.0.1:50000"\n' >"$BIN/ss"
  cat >"$BIN/curl" <<EOF
#!/usr/bin/env bash
url="\${*: -1}"
case "\$url" in
  */join) [ "\$(cat "$FAKE_DOCKER_DIR/c/foundry" 2>/dev/null)" = running ] || exit 7; echo '<template id="join-game">' ;;
  */api/status)
    [ "\$(cat "$FAKE_DOCKER_DIR/c/foundry" 2>/dev/null)" = running ] || exit 7
    ver="\$(sed -n 's/.*"version": *"\\([^"]*\\)".*/\\1/p' "$DATA/systems/dnd5e/system.json" | head -n1)"
    printf '{"users":%s,"systemVersion":"%s"}' "\$(cat "$SB/users")" "\$ver" ;;
  *) echo "fake curl: unexpected url \$url" >&2; exit 22 ;;
esac
EOF
  chmod +x "$BIN"/*
}

run_stage() { # label, then env assignments: run_stage VAR=value ...
  (
    cd "$SB" || exit 99
    export PATH="$BIN:$PATH"
    export NO_SNAPSHOT=1
    for kv in "$@"; do export "${kv?}"; done
    cat "$LIB" "$LIBSTACK" "$SB/override.sh" "$SB/stage14.sh" | bash -s 2>&1
  )
}
events() { cat "$FAKE_DOCKER_DIR/events"; }
only_two() { # every container event is on the foundry or gm-browser container, and none recreates, removes or runs compose
  ! events | grep -qE '^(recreate|create|rm) ' && ! events | grep -qE ' (bridge|dashboard)$' && ! grep -q '^docker compose' "$FAKE_DOCKER_CALLS"
}
no_unit_changes() { ! grep -qE '^systemctl (start|stop|restart|try-restart|enable)' "$SB/calls"; }
both_run() { [ "$(cat "$FAKE_DOCKER_DIR/c/foundry")" = running ] && [ "$(cat "$FAKE_DOCKER_DIR/c/gm-browser")" = running ]; }
sysver() { sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$DATA/systems/dnd5e/system.json" | head -n1; }
opt_world() { sed -n 's/.*"world": *"\([^"]*\)".*/\1/p' "$FD/Config/options.json"; }
state_of() { sed -n "s/^$1=//p" "$TRIAL/state" 2>/dev/null | head -n1; }
wait_a_second() { sleep 1; }
open_kit() { # the kit run: Foundry opens strahd-kit and the run adds a file to it
  wait_a_second
  /tmp/restart-hook
  echo "kit run result" >"$DATA/worlds/strahd-kit/data/kit-run.txt"
}
kit_open_now() {
  local keep
  keep="$(opt_world)"
  echo '{"port":30000,"world":"strahd-kit"}' >"$FD/Config/options.json"
  open_kit
  echo "{\"port\":30000,\"world\":\"$keep\"}" >"$FD/Config/options.json"
}
untouched() { # the Pi is as new_pi made it: 6.0.6, curse-of-strahd launched, the kit world original, no trial folder
  [ "$(sysver)" = 6.0.6 ] && [ "$(opt_world)" = curse-of-strahd ] && [ "$(cat "$DATA/worlds/strahd-kit/data/marker.txt")" = original ] &&
    [ ! -e "$TRIAL" ] && [ ! -e "$DATA/worlds/strahd-kit/data/opened-by-foundry.txt" ]
}

# 1. status
new_pi
out="$(run_stage MODE=status)"; rc=$?
if [ "$rc" -eq 0 ] && echo "$out" | grep -q 'the stack runs as containers' && echo "$out" | grep -q 'no trial open' && [ -z "$(events)" ] && no_unit_changes &&
  untouched && [ ! -e "$IMPORT/system-trial.log" ]; then
  pass "MODE=status on Compose: read-only, says the stack runs as containers, nothing touched"
else
  fail "status (exit $rc): $out; events $(events | tr '\n' ';')"
fi

# 2. trial
new_pi
out="$(run_stage MODE=trial ZIP="$IMPORT/release.zip")"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(sysver)" = 6.1.1 ] && [ "$(opt_world)" = strahd-kit ] && [ "$(state_of phase)" = trial ] && [ "$(state_of launched_before)" = curse-of-strahd ] &&
  [ -d "$TRIAL/dnd5e-6.0.6" ] && [ "$(cat "$TRIAL/worlds/strahd-kit/data/marker.txt")" = original ] && [ -f "$DATA/worlds/strahd-kit/data/opened-by-foundry.txt" ] &&
  [ ! -e "$DATA/worlds/curse-of-strahd/data/opened-by-foundry.txt" ]; then
  pass "trial: dnd5e 6.1.1 installed, 6.0.6 and the copy of every world kept, only strahd-kit launched"
else
  fail "trial (exit $rc): $out"
fi
if only_two && no_unit_changes && both_run && [ "$(events | tr '\n' ';')" = "stop gm-browser;stop foundry;restart foundry;start gm-browser;" ] &&
  echo "$out" | grep -q 'Foundry reports dnd5e 6.1.1'; then
  pass "trial: docker stop gm-browser, stop foundry, restart foundry, start gm-browser; nothing else touched, no systemctl, no compose; both run"
else
  fail "trial events: $(events | tr '\n' ';'); calls: $(tr '\n' ';' <"$FAKE_DOCKER_CALLS"); out: $out"
fi
TRIAL_SB="$SB"

# 3. rollback after the trial (same Pi)
kit_open_now
: >"$FAKE_DOCKER_DIR/events"
out="$(run_stage MODE=rollback)"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(sysver)" = 6.0.6 ] && [ "$(opt_world)" = curse-of-strahd ] && [ "$(cat "$DATA/worlds/strahd-kit/data/marker.txt")" = original ] &&
  [ ! -e "$DATA/worlds/strahd-kit/data/kit-run.txt" ] && [ ! -e "$TRIAL" ] && ls "$IMPORT"/prev-*-system-trial/dnd5e-6.1.1 >/dev/null 2>&1; then
  pass "rollback: 6.0.6 back, strahd-kit reset from the copy, the campaign launched again, the trial's run kept in prev"
else
  fail "rollback (exit $rc): $out"
fi
if only_two && no_unit_changes && both_run && [ "$(events | tr '\n' ';')" = "stop gm-browser;stop foundry;restart foundry;start gm-browser;" ]; then
  pass "rollback touches only the foundry and gm-browser containers"
else
  fail "rollback events: $(events | tr '\n' ';')"
fi

# 4. switch
new_pi
run_stage MODE=trial ZIP="$IMPORT/release.zip" >/dev/null || fail "setup trial for the switch"
: >"$FAKE_DOCKER_DIR/events"
out="$(run_stage MODE=switch)"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(sysver)" = 6.1.1 ] && [ "$(opt_world)" = curse-of-strahd ] && [ "$(state_of phase)" = switched ] && only_two && both_run &&
  [ -f "$DATA/worlds/curse-of-strahd/data/opened-by-foundry.txt" ]; then
  pass "switch: the campaign is launched on 6.1.1, phase switched, only the two containers touched"
else
  fail "switch (exit $rc): $out; events $(events | tr '\n' ';')"
fi

# 5. the stop fails
new_pi
touch /tmp/stopfail
out="$(run_stage MODE=trial ZIP="$IMPORT/release.zip")"; rc=$?
rm -f /tmp/stopfail
if [ "$rc" -ne 0 ] && untouched && both_run && only_two && [ -z "$(ls -d "$IMPORT"/prev-* 2>/dev/null)" ] && echo "$out" | grep -q 'the run did not finish'; then
  pass "a trial whose docker stop of foundry fails: dnd5e, the worlds and options.json untouched, the Assistant GM container started again, Foundry running"
else
  fail "stop fails (exit $rc): $out; events $(events | tr '\n' ';')"
fi

# 6. the start fails
new_pi
touch "$SB/failnext-restart-foundry"
out="$(run_stage MODE=trial ZIP="$IMPORT/release.zip")"; rc=$?
if [ "$rc" -ne 0 ] && [ "$(sysver)" = 6.0.6 ] && [ "$(opt_world)" = curse-of-strahd ] && [ "$(cat "$DATA/worlds/strahd-kit/data/marker.txt")" = original ] && both_run && only_two &&
  [ ! -e "$TRIAL" ] && ls "$IMPORT"/prev-*-failed-trial/trial/state >/dev/null 2>&1 && [ -z "$(ls "$IMPORT"/work-* 2>/dev/null)" ] &&
  [ ! -e "$DATA/worlds/strahd-kit/data/opened-by-foundry.txt" ]; then
  pass "a trial whose first docker restart of foundry fails: 6.0.6, the kit world, options.json and both containers are back; the trial folder is kept apart"
else
  fail "start fails (exit $rc): $(echo "$out" | tail -5); events $(events | tr '\n' ';')"
fi

# 7. the Assistant GM container does not start
new_pi
touch "$SB/failnext-start-gm-browser"
out="$(run_stage MODE=trial ZIP="$IMPORT/release.zip")"; rc=$?
if [ "$rc" -ne 0 ] && [ "$(sysver)" = 6.0.6 ] && [ "$(opt_world)" = curse-of-strahd ] && [ "$(cat "$DATA/worlds/strahd-kit/data/marker.txt")" = original ] && both_run && only_two &&
  [ ! -e "$TRIAL" ] && ls "$IMPORT"/prev-*-failed-trial/trial/state >/dev/null 2>&1 &&
  events | tr '
' ';' | grep -q 'restart foundry;stop foundry;restart foundry;'; then
  pass "a trial whose Assistant GM container does not start: Foundry is stopped before the undo moves folders, then everything is put back, both containers run"
else
  fail "gm start fails (exit $rc): $(echo "$out" | tail -5); events $(events | tr '\n' ';')"
fi

# 8. the switch fails at the start
new_pi
run_stage MODE=trial ZIP="$IMPORT/release.zip" >/dev/null || fail "setup trial for the failed switch"
kit_open_now
echo '{"port":30000,"world":"strahd-kit"}' >"$FD/Config/options.json"
touch "$SB/failnext-start-gm-browser"
out="$(run_stage MODE=switch)"; rc=$?
if [ "$rc" -ne 0 ] && [ "$(state_of phase)" = trial ] && [ "$(sysver)" = 6.1.1 ] && [ "$(opt_world)" = strahd-kit ] && both_run && only_two &&
  [ "$(cat "$DATA/worlds/curse-of-strahd/data/marker.txt")" = original ] && [ ! -e "$DATA/worlds/curse-of-strahd/data/opened-by-foundry.txt" ] &&
  [ -f "$IMPORT"/prev-*-failed-switch/worlds/curse-of-strahd/data/opened-by-foundry.txt ]; then
  pass "a switch whose Assistant GM container does not start: the campaign the switch opened is put back from the copy (the opened one kept in prev), phase trial again, both containers run"
else
  fail "switch fails (exit $rc): $out; phase $(state_of phase)"
fi

# 8b. the Assistant GM container crash-loops right after docker start
new_pi
touch "$FAKE_DOCKER_DIR/crashloop-gm-browser"
out="$(run_stage MODE=trial ZIP="$IMPORT/release.zip")"; rc=$?
if [ "$rc" -ne 0 ] && [ "$(sysver)" = 6.0.6 ] && [ "$(opt_world)" = curse-of-strahd ] && [ "$(cat "$DATA/worlds/strahd-kit/data/marker.txt")" = original ] && [ ! -e "$TRIAL" ] &&
  echo "$out" | grep -q 'did not stay up'; then
  pass "an Assistant GM container that crash-loops after docker start fails the run and everything is put back (as enable_unit's check does on units)"
else
  fail "crashloop (exit $rc): $(echo "$out" | tail -5)"
fi

# 8c. Foundry cannot be stopped for the undo: nothing is moved under it
new_pi
touch "$SB/hookstop" "$SB/failnext-start-gm-browser"
out="$(run_stage MODE=trial ZIP="$IMPORT/release.zip")"; rc=$?
rm -f /tmp/stopfail
if [ "$rc" -ne 0 ] && [ "$(sysver)" = 6.1.1 ] && [ -d "$TRIAL/dnd5e-6.0.6" ] && echo "$out" | grep -q 'Foundry could not be stopped, so nothing was put back'; then
  pass "when Foundry cannot be stopped before the undo, the dnd5e folder and the worlds are not moved, the trial folder is kept and the by-hand steps are named"
else
  fail "undo without stop (exit $rc): $(echo "$out" | tail -5)"
fi

# 9. the rollback fails at the start, the rerun finishes it
new_pi
run_stage MODE=trial ZIP="$IMPORT/release.zip" >/dev/null || fail "setup trial for the failed rollback"
kit_open_now
touch "$SB/failnext-restart-foundry"
out="$(run_stage MODE=rollback)"; rc=$?
if [ "$rc" -ne 0 ] && [ "$(state_of phase)" = rolling-back ] && [ "$(sysver)" = 6.0.6 ] && echo "$out" | grep -q 'run MODE=rollback again' && both_run; then
  pass "a rollback whose docker restart of foundry fails stops halfway, says to run it again, and the containers run"
else
  fail "rollback fails (exit $rc): $out; phase $(state_of phase)"
fi
out="$(run_stage MODE=rollback)"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(sysver)" = 6.0.6 ] && [ "$(opt_world)" = curse-of-strahd ] && [ ! -e "$TRIAL" ] && both_run && [ "$(cat "$DATA/worlds/strahd-kit/data/marker.txt")" = original ]; then
  pass "the rerun finishes the rollback"
else
  fail "rollback rerun (exit $rc): $out"
fi

# 10. somebody is online
new_pi
echo 2 >"$SB/users"
out="$(run_stage MODE=trial ZIP="$IMPORT/release.zip")"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'user(s) are online' && untouched && both_run && only_two &&
  [ "$(events | tr '\n' ';')" = "stop gm-browser;start gm-browser;" ]; then
  pass "users online: refused, nothing changed, the Assistant GM container started again, Foundry never stopped"
else
  fail "online (exit $rc): $out; events $(events | tr '\n' ';')"
fi

# 11. a mixed state and a silent daemon
new_pi
: >"$SB/state/active-foundry.service"
out="$(run_stage MODE=trial ZIP="$IMPORT/release.zip")"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'a mixed state' && untouched && [ -z "$(events)" ]; then
  pass "a unit running next to the containers: refused, nothing changed"
else
  fail "mixed (exit $rc): $out"
fi
new_pi
touch /tmp/dockerdown
out="$(run_stage MODE=trial ZIP="$IMPORT/release.zip")"; rc=$?
out2="$(run_stage MODE=status)"; rc2=$?
rm -f /tmp/dockerdown
if [ "$rc" -ne 0 ] && [ "$rc2" -eq 0 ] && echo "$out" | grep -q 'the Docker daemon does not answer' && echo "$out2" | grep -q 'the stack runs as unknown' && untouched && [ -z "$(events)" ]; then
  pass "a Docker daemon that does not answer: the trial is refused, nothing changed; MODE=status still shows the state and says the stack is unknown"
else
  fail "daemon down (exit $rc/$rc2): $out"
fi

[ "$fails" -eq 0 ] && echo "ALL SCENARIOS OK" || exit 1
