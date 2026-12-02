#!/usr/bin/env bash
# Pi stage 7 (scripts/pi/remote/7-vault.sh, the GM vault) env-file step on a CUT-OVER Pi (D-153): the stack runs as containers, so a
# changed bridge.env or dashboard.env recreates only the bridge or the dashboard container (compose reads both files), not Foundry or
# the Assistant GM. The Syncthing part is a host unit on both paths and is not run here. The stage's own text from the address
# lookup to the line before "Syncthing" is cut out and run after the same use_stack call, with the real lib.sh, against the shared fake
# docker (bin/fake-docker, container state as files) and stand-ins for systemctl, id and chown, all inside a sandbox folder under /tmp,
# so this also runs in Git Bash and changes nothing outside /tmp:
#   REPO=$PWD bash scripts/pi/container-test/stage7-stack-scenarios.sh
# The last line is ALL SCENARIOS OK when every one passed. The dashboard.env text itself is stage7-scenarios.sh.
# Scenarios:
#   1 a first run: both env files written, ONLY the bridge and the dashboard container recreated (once each), no systemctl call on a
#     stack unit, no docker stop, restart or compose down
#   2 the same run again changes and recreates nothing
#   3 only the dashboard's address changes: only the dashboard container is recreated
#   4 a quiet refusal (players online) leaves the containers and both env files as they were; after a container restart the rerun
#     still recreates both; a bridge that cannot be recreated fails the run; an OPEN_BASE compose would mangle is refused
#   5 a stack without a bridge container: a warning, the dashboard is still recreated
#   6 a Docker daemon that does not answer is refused before any file is written
#   7 no containers (the units path): the same systemctl restarts as before, no docker call that changes anything
set -uo pipefail
. "$(dirname "${BASH_SOURCE[0]:-/nonexistent}")/lib.sh" || { echo "REFUSED: container-test/lib.sh not found"; exit 98; }

REPO="${REPO:-/repo}"
H="$REPO/scripts/pi/container-test"
STAGE="${STAGE:-$REPO/scripts/pi/remote/7-vault.sh}"
LIB="$REPO/scripts/pi/remote/lib.sh"
LIBSTACK="$(dirname "$LIB")/lib-stack.sh" # the Compose helpers, piped after lib.sh (pi-lib-split)

root="$(mktemp -d)"
trap 'rm -rf "${root:?}"' EXIT
n=0

# From the address lookup to the line before the Syncthing section.
snippet="$(sed -n '/^# Foundry.s address for the GM.s browser/,/^say "Syncthing"/p' "$STAGE" | sed '$d')"
[ -n "$snippet" ] || { echo "FAIL: the env-file step is not in the stage"; exit 1; }

new_pi() { # a cut-over Pi (default) with four running containers; "units" for a Pi with no container at all
  local mode="${1:-containers}" s
  SB="$root/pi.$((++n))"
  BIN="$SB/bin"
  ETC="$SB/etc"
  export FAKE_DOCKER_SWITCHES="$SB" FAKE_DOCKER_DIR="$SB/dk" FAKE_DOCKER_CALLS="$SB/calls"
  mkdir -p "$BIN" "$ETC" "$SB/app/deploy/pi" "$SB/systemd" "$SB/state" "$FAKE_DOCKER_DIR/c"
  : >"$FAKE_DOCKER_CALLS"
  : >"$FAKE_DOCKER_DIR/events"
  cp "$H/bin/fake-docker" "$BIN/docker"
  if [ "$mode" = containers ]; then
    for s in foundry bridge dashboard gm-browser; do
      echo running >"$FAKE_DOCKER_DIR/c/$s"
      echo "NODE_ENV=production" >"$FAKE_DOCKER_DIR/env-$s"
    done
  else
    : >"$SB/state/units"
    : >"$SB/systemd/foundry-ai-tool-bridge.service"
    : >"$SB/systemd/foundry-ai-tool-dashboard.service"
  fi
  # compose.yml gives the bridge and the dashboard their env file
  echo "$ETC/bridge.env" >"$FAKE_DOCKER_DIR/files-bridge"
  echo "$ETC/dashboard.env" >"$FAKE_DOCKER_DIR/files-dashboard"
  echo 'services: {}' >"$SB/app/deploy/pi/compose.yml"
  printf '%s\n' "TOOL_ETC=\"$ETC\"" "TOOL_CHECKOUT=\"$SB/app\"" 'sleep() { :; }' 'have_systemd() { return 0; }' \
    "if [ -f \"$SB/quiet-refuse\" ]; then require_quiet() { die \"players are online: \$1 is refused\"; }; else require_quiet() { :; }; fi" \
    >"$SB/override.sh"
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
  is-active) [ -f "$S/units" ]; exit $? ;; # on the units path every unit runs
  is-enabled) echo enabled ;; # docker.service is enabled: a silent daemon is "unknown", not "cannot come back" (docker_cannot_return)
  show) echo "" ;;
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
  chmod +x "$BIN"/*
}

# run_stage [VAR=value ...]: use_stack as the stage calls it, then the cut-out step.
run_stage() {
  (
    cd "$SB" || exit 99
    export PATH="$BIN:$PATH"
    export NO_SNAPSHOT=1
    unset DASHBOARD_FOUNDRY_URL OPEN_BASE
    for kv in "$@"; do export "${kv?}"; done
    printf '%s\n' 'FOUNDRY_USER=foundry' 'gm_dir=/var/lib/foundry-ai-tool/obsidian/gm' 'vault_name="Foundry GM vault"' \
      'open_base="${OPEN_BASE:-http://pi.example.test}"' 'ts_name=""' 'require_root() { :; }' 'use_stack "stage 7 (vault)"' \
      >"$SB/pre.sh"
    # the unit folder is the sandbox's
    printf '%s\n' "$snippet" | sed -e "s#/etc/systemd/system#$SB/systemd#g" >"$SB/stage.sh"
    cat "$LIB" "$LIBSTACK" "$SB/override.sh" "$SB/pre.sh" "$SB/stage.sh" | bash -s 2>&1
  )
}
events() { cat "$FAKE_DOCKER_DIR/events"; }
changes() { events | grep -v '^exec ' || true; }
count() { grep -c -- "$1" "$FAKE_DOCKER_DIR/events" || true; }
no_stack_unit_calls() { ! grep -qE '^systemctl (start|stop|restart|try-restart|enable|disable) .*(foundry.service|foundry-ai-tool-(bridge|dashboard|gm-browser).service)' "$SB/calls"; }
no_stop_calls() { ! grep -qE '^docker (compose.* (down|restart)|restart|stop|rm)' "$FAKE_DOCKER_CALLS"; }
URL=https://play.example.test

# 1. a first run
new_pi
out="$(run_stage DASHBOARD_FOUNDRY_URL=$URL)"; rc=$?
if [ "$rc" -eq 0 ] && grep -qx "DASHBOARD_FOUNDRY_URL=$URL" "$ETC/dashboard.env" && grep -q '^FOUNDRY_AI_OPEN_BASE=http://pi.example.test$' "$ETC/bridge.env"; then
  pass "both env files are written"
else
  fail "run 1 (exit $rc): $out"
fi
if [ "$(count '^recreate bridge$')" = 1 ] && [ "$(count '^recreate dashboard$')" = 1 ] && [ -z "$(changes | grep -vE '^recreate (bridge|dashboard)$')" ] &&
  no_stack_unit_calls && no_stop_calls; then
  pass "only the bridge and the dashboard container were recreated, once each; Foundry and the Assistant GM were not touched"
else
  fail "containers: events $(events | tr '\n' ';'); calls: $(tr '\n' ';' <"$SB/calls"); out: $out"
fi

# 2. the same run again
: >"$FAKE_DOCKER_DIR/events"
out="$(run_stage DASHBOARD_FOUNDRY_URL=$URL)"; rc=$?
if [ "$rc" -eq 0 ] && [ -z "$(changes)" ] && echo "$out" | grep -q 'unchanged'; then
  pass "a rerun changes and recreates nothing"
else
  fail "rerun (exit $rc): events $(events | tr '\n' ';'); out: $out"
fi

# 3. only the dashboard's address changes
: >"$FAKE_DOCKER_DIR/events"
out="$(run_stage DASHBOARD_FOUNDRY_URL=https://other.example.test)"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(changes | tr '\n' ';')" = "recreate dashboard;" ]; then
  pass "a new address recreates only the dashboard container"
else
  fail "new address (exit $rc): events $(events | tr '\n' ';'); out: $out"
fi

# 4. a quiet refusal, then the rerun
new_pi
: >"$SB/quiet-refuse"
out="$(run_stage DASHBOARD_FOUNDRY_URL=$URL)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'players are online' && [ -z "$(changes)" ] && [ ! -f "$ETC/bridge.env" ] && [ ! -f "$ETC/dashboard.env" ]; then
  pass "a quiet refusal leaves every container and both env files as they were"
else
  fail "refusal (exit $rc): events $(events | tr '\n' ';'); out: $out"
fi
# a container restart (or a reboot) between the refusal and the rerun moves its start time forward but applies nothing
echo "$(( $(date +%s) + 100 ))" >"$FAKE_DOCKER_DIR/started-bridge"
echo "$(( $(date +%s) + 100 ))" >"$FAKE_DOCKER_DIR/started-dashboard"
rm -f "$SB/quiet-refuse"
out="$(run_stage DASHBOARD_FOUNDRY_URL=$URL)"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(count '^recreate bridge$')" = 1 ] && [ "$(count '^recreate dashboard$')" = 1 ]; then
  pass "the rerun applies the change even after the containers were restarted"
else
  fail "rerun after refusal (exit $rc): events $(events | tr '\n' ';'); out: $out"
fi

# 4b. a recreate that fails: the run fails, the dashboard is not touched
new_pi
: >"$FAKE_DOCKER_DIR/startfail-bridge"
out="$(run_stage DASHBOARD_FOUNDRY_URL=$URL)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'bridge container did not come up' && [ -z "$(changes)" ]; then
  pass "a bridge that cannot be recreated fails the run and leaves the dashboard alone"
else
  fail "failing recreate (exit $rc): events $(events | tr '\n' ';'); out: $out"
fi
# the operator fixes the bridge or reboots the Pi: the start times move forward, the dashboard still has the old settings
rm -f "$FAKE_DOCKER_DIR/startfail-bridge"
echo "$(( $(date +%s) + 100 ))" >"$FAKE_DOCKER_DIR/started-dashboard"
out="$(run_stage DASHBOARD_FOUNDRY_URL=$URL)"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(count '^recreate dashboard$')" = 1 ] && [ "$(count '^recreate bridge$')" = 1 ] &&
  grep -qx "DASHBOARD_FOUNDRY_URL=$URL" "$FAKE_DOCKER_DIR/env-dashboard"; then
  pass "after a failed run and a restart the rerun still gives the dashboard its settings"
else
  fail "rerun after a failed recreate (exit $rc): events $(events | tr '\n' ';'); out: $out"
fi

# 4c. an address compose would mangle is refused before anything is written
new_pi
for bad in 'http://pi.example.test #old' 'http://pi.example.test/$X' 'http://pi.example.test"'; do
  out="$(run_stage "OPEN_BASE=$bad")"; rc=$?
  if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'plain address' && [ ! -f "$ETC/bridge.env" ] && [ -z "$(changes)" ]; then
    pass "refused OPEN_BASE '$bad'"
  else
    fail "OPEN_BASE '$bad' (exit $rc): $out"
  fi
done

# 5. no bridge container
new_pi
rm -f "$FAKE_DOCKER_DIR/c/bridge" "$FAKE_DOCKER_DIR/env-bridge"
out="$(run_stage DASHBOARD_FOUNDRY_URL=$URL)"; rc=$?
if [ "$rc" -eq 0 ] && echo "$out" | grep -q 'no bridge container yet' && [ "$(changes | tr '\n' ';')" = "recreate dashboard;" ]; then
  pass "a missing bridge container is a warning; the dashboard is still recreated"
else
  fail "no bridge (exit $rc): events $(events | tr '\n' ';'); out: $out"
fi

# 6. a Docker daemon that does not answer
new_pi
: >"$SB/dockerdown"
out="$(run_stage DASHBOARD_FOUNDRY_URL=$URL)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'Docker daemon does not answer' && [ ! -f "$ETC/bridge.env" ] && [ ! -f "$ETC/dashboard.env" ]; then
  pass "a silent Docker daemon is refused before any file is written"
else
  fail "daemon down (exit $rc): $out"
fi

# 7. the units path
new_pi units
out="$(run_stage DASHBOARD_FOUNDRY_URL=$URL)"; rc=$?
if [ "$rc" -eq 0 ] && grep -qx "DASHBOARD_FOUNDRY_URL=$URL" "$ETC/dashboard.env"; then pass "the units path writes the env files"; else fail "units run (exit $rc): $out"; fi
if [ "$(grep -c '^systemctl restart foundry-ai-tool-bridge.service' "$SB/calls")" = 1 ] && [ "$(grep -c '^systemctl restart foundry-ai-tool-dashboard.service' "$SB/calls")" = 1 ] &&
  [ -z "$(changes)" ] && ! grep -q '^systemctl restart foundry.service' "$SB/calls"; then
  pass "the units path restarts the bridge and the dashboard unit, as before, and drives no container"
else
  fail "units: calls $(tr '\n' ';' <"$SB/calls"); events $(events | tr '\n' ';')"
fi

if [ "$fails" -eq 0 ]; then echo "ALL SCENARIOS OK"; else echo "$fails SCENARIO(S) FAILED"; exit 1; fi
