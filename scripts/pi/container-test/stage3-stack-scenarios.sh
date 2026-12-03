#!/usr/bin/env bash
# Pi stage 3 (scripts/pi/remote/3-foundry.sh, the Foundry program) on a CUT-OVER Pi (D-153): the stack runs as containers. The real
# lib.sh and the real stage run against the shared fake docker (bin/fake-docker, container state as files) and stand-ins for
# systemctl, unzip, curl and sleep, all inside a sandbox folder under /tmp, so this also runs in Git Bash and changes nothing
# outside /tmp:
#   REPO=$PWD bash scripts/pi/container-test/stage3-stack-scenarios.sh
# The last line is ALL SCENARIOS OK when every one passed. The units side is pi-stage-safety.test.mjs (describe "stage 3").
# Scenarios:
#   1 a real run: the foundry container stopped, the program swapped (the old one kept as .prev), the container started again
#     and healthy, the zip removed; no unit touched, foundry.service not written, nothing recreated
#   2 the same again with no zip changes nothing and stops nothing
#   3 a new program the container does not come up with: the old program is back, Foundry runs again, the zip stays
#   4 a container that does not stop: the program is not touched, the zip stays
#   5 a Foundry that was stopped before the run: the new program is installed and the container started
#   6 a systemd unit running next to the containers: refused before anything changes
#   7 a Docker daemon that does not answer: refused before anything changes
#   8 FOUNDRY_EXPECT_VERSION of another version: refused before the container stops
#   9 no host Node (stage 2 not run): fine on containers
set -uo pipefail
. "$(dirname "${BASH_SOURCE[0]:-/nonexistent}")/lib.sh" || { echo "REFUSED: container-test/lib.sh not found"; exit 98; }

REPO="${REPO:-/repo}"
H="$REPO/scripts/pi/container-test"
STAGE="${STAGE:-$REPO/scripts/pi/remote/3-foundry.sh}"
LIB="$REPO/scripts/pi/remote/lib.sh"
LIBSTACK="$(dirname "$LIB")/lib-stack.sh" # the Compose helpers, piped after lib.sh (pi-lib-split)

root="$(mktemp -d)"
trap 'rm -rf "${root:?}"' EXIT
n=0

new_pi() { # a cut-over Pi: four running containers, an old program in $SB/foundry, a zip in $SB/foundryvtt.zip
  local s
  SB="$root/pi.$((++n))"
  BIN="$SB/bin"
  # the fake's /tmp switches (stopfail, dockerdown, foundry-container-down) live in the sandbox, so a run beside other scenarios never shares them
  export FAKE_DOCKER_DIR="$SB/dk" FAKE_DOCKER_CALLS="$SB/calls" FAKE_DOCKER_SWITCHES="$SB/t"
  mkdir -p "$BIN" "$SB/app/deploy/pi" "$FAKE_DOCKER_DIR/c" "$SB/node/bin" "$SB/foundry" "$SB/dietpi" "$FAKE_DOCKER_SWITCHES"
  : >"$FAKE_DOCKER_CALLS"
  : >"$FAKE_DOCKER_DIR/events"
  cp "$H/bin/fake-docker" "$BIN/docker"
  for s in foundry bridge dashboard gm-browser; do
    echo running >"$FAKE_DOCKER_DIR/c/$s"
    : >"$FAKE_DOCKER_DIR/env-$s" # compose reads no .env here, so nothing differs and nothing is recreated
  done
  : >"$SB/app/deploy/pi/compose.yml"
  printf old >"$SB/foundry/main.js"
  printf zip >"$SB/foundryvtt.zip"
  echo "$(date +%F)_01:25:00  Backup completed" >"$SB/stats"
  printf '#!/bin/sh\nexit 0\n' >"$SB/node/bin/node"
  chmod +x "$SB/node/bin/node"
  # a hook the fake docker runs when the foundry container starts: a new program (main.js says "new") does not stay up
  cat >"$FAKE_DOCKER_SWITCHES/restart-hook" <<EOF
#!/usr/bin/env bash
if [ -f "$SB/newfails" ] && [ "\$(cat "$SB/foundry/main.js")" = new ]; then echo exited >"$SB/dk/c/foundry"; fi
EOF
  chmod +x "$FAKE_DOCKER_SWITCHES/restart-hook"
  printf '%s\n' "TOOL_DATA=\"$SB/tool-data\"" "TOOL_CHECKOUT=\"$SB/app\"" "NODE_DIR=\"$SB/node\"" \
    "FOUNDRY_APP=\"$SB/foundry\"" "FOUNDRY_DATA=\"$SB/data\"" \
    'sleep() { :; }' 'have_systemd() { return 0; }' 'require_quiet() { :; }' 'require_arm64() { :; }' \
    'chown() { :; }' 'hostname() { echo pi; }' \
    'id() { case "${1:-}" in -u) echo 0 ;; *) command id "$@" ;; esac; }' \
    'unzip() { printf new >"$4/main.js"; printf "{\"version\":\"14.999\"}" >"$4/package.json"; }' \
    >"$SB/override.sh"
  cat >"$BIN/systemctl" <<EOF
#!/usr/bin/env bash
echo "systemctl \$*" >>"$SB/calls"
# a unit that runs next to the containers: only when a scenario asks for it
[ "\${1:-}" = is-active ] && case "\$*" in *docker.*) exit 0 ;; esac # Docker's own units are active, so a silent daemon is "unknown" (lib.sh docker_cannot_return), also on a CI host
[ "\${1:-}" = is-active ] && [ -f "$SB/unit-active" ] && exit 0
exit 3
EOF
  cat >"$BIN/curl" <<'EOF'
#!/usr/bin/env bash
[ ! -f "${FAKE_DOCKER_SWITCHES:-/tmp}/foundry-container-down" ] || exit 22
echo '{"active":true,"users":0}'
EOF
  chmod +x "$BIN"/*
}

run_stage() { # env assignments first: run_stage VAR=value ...
  (
    cd "$SB" || exit 99
    export PATH="$BIN:$PATH"
    export DIETPI_DIR="$SB/dietpi" DIETPI_BACKUP_STATS="$SB/stats" FOUNDRY_ZIP="$SB/foundryvtt.zip"
    for kv in "$@"; do export "${kv?}"; done
    cat "$LIB" "$LIBSTACK" "$SB/override.sh" "$STAGE" | bash -s 2>&1
  )
}
events() { tr '\n' ',' <"$FAKE_DOCKER_DIR/events"; }
count() { grep -c -- "$1" "$FAKE_DOCKER_DIR/events" || true; }
cstate() { cat "$FAKE_DOCKER_DIR/c/$1"; }
app() { cat "$SB/foundry/main.js" 2>/dev/null; }
no_unit_calls() { ! grep -qE '^systemctl (start|stop|restart|try-restart|enable|daemon-reload)' "$SB/calls"; }

# 1. a real run
new_pi
out="$(run_stage)"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(app)" = new ] && [ "$(cat "$SB/foundry.prev/main.js")" = old ] && [ ! -e "$SB/foundryvtt.zip" ] && [ "$(cstate foundry)" = running ]; then
  pass "the new program is in place, the old one is .prev, the zip is removed, the container runs"
else
  fail "run 1 (exit $rc): $out"
fi
if [ "$(events)" = "stop foundry,start foundry," ] && no_unit_calls && [ "$(count '^recreate')" = 0 ]; then
  pass "only the foundry container was stopped and started; no unit, no recreate"
else
  fail "events: $(events); calls: $(tr '\n' ';' <"$SB/calls")"
fi
if echo "$out" | grep -q 'Foundry answers on port'; then pass "the answer on the port was checked"; else fail "check: $out"; fi

# 2. the same again, without a zip
: >"$FAKE_DOCKER_DIR/events"
out="$(run_stage)"; rc=$?
if [ "$rc" -eq 0 ] && [ -z "$(events)" ] && echo "$out" | grep -q 'already installed'; then
  pass "a second run with no zip changes nothing and stops nothing"
else
  fail "rerun (exit $rc): events $(events); out: $out"
fi

# 3. a new program the container does not come up with
new_pi
touch "$SB/newfails"
out="$(run_stage)"; rc=$?
if [ "$rc" -ne 0 ] && [ "$(app)" = old ] && [ ! -e "$SB/foundry.failed" ] && [ -e "$SB/foundryvtt.zip" ] && [ "$(cstate foundry)" = running ] &&
  echo "$out" | grep -q 'the old Foundry program is back' && no_unit_calls; then
  pass "a new program that does not come up is replaced by the old one, Foundry runs again, the zip stays"
else
  fail "new fails (exit $rc): events $(events); app $(app); out: $out"
fi

# 4. a container that does not stop
new_pi
touch "$FAKE_DOCKER_SWITCHES/stopfail"
out="$(run_stage)"; rc=$?
if [ "$rc" -ne 0 ] && [ "$(app)" = old ] && [ ! -e "$SB/foundry.prev" ] && [ -e "$SB/foundryvtt.zip" ] && [ "$(cstate foundry)" = running ] && no_unit_calls; then
  pass "a container that does not stop leaves the old program in place and the zip there"
else
  fail "stopfail (exit $rc): events $(events); out: $out"
fi

# 5. Foundry stopped before the run
new_pi
echo exited >"$FAKE_DOCKER_DIR/c/foundry"
out="$(run_stage)"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(app)" = new ] && [ "$(cstate foundry)" = running ] && [ "$(count '^stop foundry')" = 0 ] && no_unit_calls; then
  pass "a stopped Foundry gets the new program and is started"
else
  fail "foundry down (exit $rc): events $(events); out: $out"
fi

# 6. a unit next to the containers
new_pi
touch "$SB/unit-active"
out="$(run_stage)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'mixed state' && [ "$(app)" = old ] && [ -z "$(events)" ] && [ -e "$SB/foundryvtt.zip" ]; then
  pass "a unit running next to the containers is refused before anything changes"
else
  fail "mixed (exit $rc): events $(events); out: $out"
fi

# 7. the Docker daemon does not answer
new_pi
touch "$FAKE_DOCKER_SWITCHES/dockerdown"
out="$(run_stage)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'unknown' && [ "$(app)" = old ] && [ -z "$(events)" ] && [ -e "$SB/foundryvtt.zip" ]; then
  pass "a silent Docker daemon is refused before anything changes"
else
  fail "dockerdown (exit $rc): out: $out"
fi

# 8. the wrong version
new_pi
out="$(run_stage FOUNDRY_EXPECT_VERSION=14.369)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'Nothing was changed' && [ "$(app)" = old ] && [ -z "$(events)" ] && [ -e "$SB/foundryvtt.zip" ]; then
  pass "a zip of another version is refused before the container stops"
else
  fail "version (exit $rc): events $(events); out: $out"
fi

# 9. no host Node
new_pi
rm -rf "$SB/node"
out="$(run_stage)"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(app)" = new ] && [ "$(cstate foundry)" = running ]; then
  pass "no host Node is needed on containers"
else
  fail "no node (exit $rc): out: $out"
fi

# 10. a health check that stays "starting": the wait covers the compose start period (150 s, a poll every 2 s) before it rolls back
new_pi
: >"$FAKE_DOCKER_DIR/startinghealth-foundry"
out="$(run_stage)"; rc=$?
polls="$(grep -c 'docker inspect -f {{if .State.Health}}' "$SB/calls" || true)"
if [ "$rc" -ne 0 ] && [ "${polls:-0}" -ge 70 ] && [ "$(app)" = old ] && [ "$(cstate foundry)" = running ]; then
  pass "a Foundry still starting is waited for beyond 60 s before the old program goes back"
else
  fail "slow health (exit $rc, $polls polls): out: $out"
fi

# 11. the Docker daemon goes silent after the start check, at the foundry state read: unknown is not "stopped"
new_pi
mv "$BIN/docker" "$BIN/docker-real"
cat >"$BIN/docker" <<EOF
#!/usr/bin/env bash
if [ "\${1:-}" = info ] && [ "\$(grep -c '^docker info' "$SB/calls")" -ge 2 ]; then echo "docker info" >>"$SB/calls"; exit 1; fi
exec "$BIN/docker-real" "\$@"
EOF
chmod +x "$BIN/docker"
out="$(run_stage)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'whether the foundry container runs is unknown. Nothing was changed' && ! echo "$out" | grep -q 'putting the old program back' &&
  [ "$(app)" = old ] && [ ! -e "$SB/foundry.prev" ] && [ -e "$SB/foundryvtt.zip" ]; then
  pass "a daemon that goes silent before the stop leaves the program alone"
else
  fail "daemon silent mid-run (exit $rc): out: $out"
fi

[ "${fails:-0}" -eq 0 ] && echo "ALL SCENARIOS OK" || exit 1
