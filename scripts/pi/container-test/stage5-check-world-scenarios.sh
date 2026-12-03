#!/usr/bin/env bash
# Pi stage 5's check world (scripts/pi/remote/5-check-world.sh) on a CUT-OVER Pi (D-153) and, for contrast, on units. The real lib.sh and
# the real stage run against the shared fake docker (bin/fake-docker, container state as files) and stand-ins for systemctl,
# journalctl, id, runuser, install, chown, curl and the Assistant GM driver, all inside a sandbox folder under /tmp, so this also runs in
# Git Bash and changes nothing outside /tmp (no port is bound; the curl stand-in answers by file):
#   REPO=$PWD bash scripts/pi/container-test/stage5-check-world-scenarios.sh
# The last line is ALL SCENARIOS OK when every one passed. Scenarios:
#   1 containers, a fresh world: the world folder and options.json are written, ONLY the Foundry container is stopped and started
#     (once each), the Assistant GM driver provisions with the container stopped and the gm-browser container is brought up, no
#     systemctl call on a stack unit, no password printed
#   2 the same run again: the world is kept, Foundry is not touched, the Assistant GM is stopped for provisioning and comes back
#   3 players online: refused before the options.json switch, nothing stopped, nothing edited
#   4 the Foundry container cannot be stopped: refused, options.json as it was
#   5 the options.json edit fails: Foundry is started again
#   6 another world in options.json is refused without FORCE_WORLD=1, nothing stopped
#   7 a silent Docker daemon is refused before anything is written
#   8 a unit running next to the containers (mixed state) is refused
#   9 the units path is unchanged: no container, the same systemctl calls as before (stop and start foundry.service, the Assistant GM
#     unit enabled) and no docker call that changes anything
#  10 a failed provisioning stops the stage before the Assistant GM is started again
#  12 env files in Compose style (an unquoted value with a space) are read, not sourced: the driver gets the whole value
#  13 a failed provisioning after a FORCE_WORLD switch puts the other world back in options.json and starts Foundry again
#  11 a gm-browser container whose health check is still "starting" does not fail the stage
set -uo pipefail
. "$(dirname "${BASH_SOURCE[0]:-/nonexistent}")/lib.sh" || { echo "REFUSED: container-test/lib.sh not found"; exit 98; }

REPO="${REPO:-/repo}"
H="$REPO/scripts/pi/container-test"
STAGE="${STAGE:-$REPO/scripts/pi/remote/5-check-world.sh}"
LIB="$REPO/scripts/pi/remote/lib.sh"
LIBSTACK="$(dirname "$LIB")/lib-stack.sh" # the Compose helpers, piped after lib.sh (pi-lib-split)

root="$(mktemp -d)"
trap 'rm -rf "${root:?}"' EXIT
n=0
REAL_NODE="$(command -v node || true)"
[ -n "$REAL_NODE" ] || { echo "FAIL: node is needed to edit options.json"; exit 1; }
WORLD=pi-check

new_pi() { # new_pi [units]: a Pi with four running containers (or, with "units", none and systemd units), dnd5e installed, options.json empty
  local s
  SB="$root/pi.$((++n))"
  BIN="$SB/bin"
  ETC="$SB/etc"
  DATA="$SB/foundry"
  TOOL="$SB/tool"
  export FAKE_DOCKER_SWITCHES="$SB" FAKE_DOCKER_DIR="$SB/dk" FAKE_DOCKER_CALLS="$SB/calls"
  mkdir -p "$BIN" "$ETC" "$DATA/Data/systems/dnd5e" "$DATA/Data/worlds" "$DATA/Config" "$SB/app" "$SB/node/bin" "$SB/state" \
    "$TOOL/gm-browser" "$TOOL/app/deploy/pi" "$FAKE_DOCKER_DIR/c"
  : >"$TOOL/app/deploy/pi/compose.yml"
  : >"$FAKE_DOCKER_CALLS"
  : >"$FAKE_DOCKER_DIR/events"
  cp "$H/bin/fake-docker" "$BIN/docker"
  printf '%s\n' '#!/bin/sh' "exec \"$REAL_NODE\" \"\$@\"" >"$SB/node/bin/node"
  chmod +x "$SB/node/bin/node"
  echo '{"id":"dnd5e","version":"6.0.5"}' >"$DATA/Data/systems/dnd5e/system.json"
  echo '{"version":"14.368.0"}' >"$SB/app/package.json"
  echo '{"world":null}' >"$DATA/Config/options.json"
  # the Assistant GM driver: records that it provisioned, never the passwords (a Windows node needs a Windows path in Git Bash)
  local sbn
  sbn="$(cygpath -m "$SB" 2>/dev/null || echo "$SB")"
  cat >"$TOOL/gm-browser/assistant-gm.mjs" <<EOF
import { appendFileSync, existsSync } from 'node:fs';
appendFileSync('$sbn/provision.log', process.argv[2] + ' ' + process.env.PROVISION_GM_USER + ' ' + (process.env.ASSISTANT_GM_PASSWORD ? 'has-password' : 'no-password') + '\n');
appendFileSync('$sbn/gmuser.log', '[' + process.env.ASSISTANT_GM_USER + '] [' + process.env.PROVISION_GM_NEW_PASSWORD + ']\n');
process.exit(existsSync('$sbn/provision-fail') ? 1 : 0);
EOF
  if [ "${1:-}" = units ]; then
    for s in foundry bridge dashboard; do echo active >"$SB/state/$s"; done
  else
    for s in foundry bridge dashboard gm-browser; do
      echo running >"$FAKE_DOCKER_DIR/c/$s"
      echo "NODE_ENV=production" >"$FAKE_DOCKER_DIR/env-$s"
    done
    echo "$(date +%s) foundry connected to the bridge" >"$FAKE_DOCKER_DIR/log-bridge"
  fi
  printf '%s\n' "TOOL_DIR=\"$TOOL\"" "TOOL_ETC=\"$ETC\"" "TOOL_DATA=\"$SB/data\"" "NODE_DIR=\"$SB/node\"" "FOUNDRY_DATA=\"$DATA\"" \
    "FOUNDRY_APP=\"$SB/app\"" "SYSTEM_TRIAL_DIR=\"$SB/no-trial\"" 'sleep() { :; }' 'have_systemd() { return 0; }' 'require_arm64() { :; }' \
    "if [ -f \"$SB/quiet-refuse\" ]; then require_quiet() { die \"players are online: \$1 is refused\"; }; else require_quiet() { :; }; fi" \
    "if [ -f \"$SB/edit-fail\" ]; then foundry_edit_json() { return 1; }; fi" \
    >"$SB/override.sh"
  write_stubs
}

write_stubs() {
  # systemctl: units are files under state/ (active); every call is logged. Only the three host units of the units variant exist.
  cat >"$BIN/systemctl" <<EOF
#!/usr/bin/env bash
echo "systemctl \$*" >>"$SB/calls"
S="$SB/state"
EOF
  cat >>"$BIN/systemctl" <<'EOF'
q=0
[ "${2:-}" = --quiet ] && q=1
case "$1" in
  is-active) u="${*: -1}"; u="${u%.service}"; u="${u#foundry-ai-tool-}"; [ -f "$S/$u" ] ;;
  is-enabled)
    # docker.service is enabled: a silent daemon is "unknown", not "cannot come back" (docker_cannot_return)
    [ "${*: -1}" != docker.service ] || { echo enabled; exit 0; }
    u="${*: -1}"; u="${u%.service}"; u="${u#foundry-ai-tool-}"; [ -f "$S/$u" ] || [ -f "$S/enabled-$u" ] ;;
  start | restart | enable)
    u="${*: -1}"; u="${u%.service}"; u="${u#foundry-ai-tool-}"
    if [ "$1" = enable ]; then : >"$S/enabled-$u"; else : >"$S/$u"; fi
    [ "$u" != foundry ] || [ "$1" = enable ] || rm -f "$S/../foundry-container-down"
    exit 0 ;;
  stop)
    u="${*: -1}"; u="${u%.service}"; u="${u#foundry-ai-tool-}"
    rm -f "$S/$u"
    [ "$u" != foundry ] || : >"$S/../foundry-container-down"
    exit 0 ;;
  *) exit 0 ;;
esac
EOF
  cat >"$BIN/journalctl" <<EOF
#!/usr/bin/env bash
case "\$*" in
  *gm-browser*) echo "[assistant-gm] joined world $WORLD as Assistant GM" ;;
  *bridge*) echo "foundry connected to the bridge" ;;
esac
exit 0
EOF
  printf '%s\n' '#!/usr/bin/env bash' 'case "${1:-}" in -u) if [ -n "${2:-}" ]; then echo 996; else echo 0; fi ;; *) exit 0 ;; esac' >"$BIN/id"
  # runuser -u USER -- COMMAND...: the sandbox runs it as itself
  printf '%s\n' '#!/usr/bin/env bash' 'while [ "${1:-}" != -- ] && [ $# -gt 0 ]; do shift; done' 'shift' 'exec "$@"' >"$BIN/runuser"
  printf '#!/usr/bin/env bash\nexit 0\n' >"$BIN/chown"
  # curl: Foundry's join page unless a stopped Foundry (its stand-ins touch foundry-container-down)
  cat >"$BIN/curl" <<EOF
#!/usr/bin/env bash
[ ! -f "$SB/foundry-container-down" ] || exit 22
echo '<form id="join-game">'
EOF
  cat >"$BIN/install" <<'EOF'
#!/usr/bin/env bash
dir=0 mode="" a=()
while [ $# -gt 0 ]; do
  case "$1" in -d) dir=1 ;; -m) shift; mode="$1" ;; -o | -g) shift ;; *) a+=("$1") ;; esac
  shift
done
if [ "$dir" = 1 ]; then mkdir -p "${a[@]}"; exit $?; fi
cp "${a[0]}" "${a[1]}" && { [ -z "$mode" ] || chmod "$mode" "${a[1]}"; }
EOF
  chmod +x "$BIN"/*
}

run_stage() { # env assignments first: run_stage VAR=value ...
  (
    cd "$SB" || exit 99
    export PATH="$BIN:$PATH" NO_SNAPSHOT=1
    for kv in "$@"; do export "${kv?}"; done
    cat "$LIB" "$LIBSTACK" "$SB/override.sh" "$STAGE" | bash -s 2>&1
  )
}
events() { cat "$FAKE_DOCKER_DIR/events"; }
changes() { events | grep -v '^exec ' || true; }
count() { grep -c -- "$1" "$FAKE_DOCKER_DIR/events" || true; }
launched() { "$REAL_NODE" -e 'process.stdout.write(String(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).world))' "$DATA/Config/options.json"; }
no_stack_unit_calls() { ! grep -qE '^systemctl (start|stop|restart|try-restart|enable|disable) .*(foundry.service|foundry-ai-tool-(bridge|dashboard|gm-browser).service)' "$SB/calls"; }
no_password() { # the stage output carries no password of the two env files
  local pw
  for f in "$ETC/assistant-gm.env" "$ETC/check-world.env"; do
    [ -f "$f" ] || continue
    pw="$(sed -n 's/^[A-Z_]*PASSWORD="\(.*\)"$/\1/p' "$f" | head -n 1)"
    [ -z "$pw" ] || ! printf '%s' "$1" | grep -qF -- "$pw" || return 1
  done
}

# 1. containers, a fresh world
new_pi
out="$(run_stage)"; rc=$?
if [ "$rc" -eq 0 ] && [ -f "$DATA/Data/worlds/$WORLD/world.json" ] && [ "$(launched)" = "$WORLD" ] && [ -f "$ETC/assistant-gm.env" ] && [ -f "$ETC/check-world.env" ] && no_password "$out"; then
  pass "a fresh check world: the folder, options.json and the two env files are written, no password printed"
else
  fail "run 1 (exit $rc), launches $(launched): $out"
fi
if [ "$(count '^stop foundry$')" = 1 ] && [ "$(count '^start foundry$')" = 1 ] && [ "$(count '^stop gm-browser$')" = 1 ] && [ "$(count 'gm-browser$')" -ge 2 ] &&
  [ -z "$(changes | grep -E ' (bridge|dashboard)$')" ] && [ "$(cat "$FAKE_DOCKER_DIR/c/foundry")" = running ] && [ "$(cat "$FAKE_DOCKER_DIR/c/gm-browser")" = running ] && no_stack_unit_calls; then
  pass "only Foundry (once) and the Assistant GM were touched; bridge and dashboard untouched; no systemctl call on a stack unit"
else
  fail "containers: events $(events | tr '\n' ';'); calls: $(tr '\n' ';' <"$SB/calls"); out: $out"
fi
if grep -q '^provision Gamemaster has-password$' "$SB/provision.log" 2>/dev/null; then
  pass "the Assistant GM driver provisioned the world's Gamemaster with the generated login"
else
  fail "provision log: $(cat "$SB/provision.log" 2>/dev/null)"
fi
if echo "$out" | grep -q 'the bridge reports a Foundry connection' && echo "$out" | grep -q 'check world ready' && echo "$out" | grep -q '\[assistant-gm\] joined world'; then
  pass "the join and the bridge connection were read from docker logs"
else
  fail "join/bridge lines: $out"
fi

# 2. the same again
: >"$FAKE_DOCKER_DIR/events"
: >"$SB/calls"
rm -f "$SB/provision.log"
out="$(run_stage)"; rc=$?
if [ "$rc" -eq 0 ] && echo "$out" | grep -q "$WORLD exists" && echo "$out" | grep -q "options.json already launches $WORLD" && [ "$(count '^stop foundry$')" = 0 ] &&
  [ "$(count '^stop gm-browser$')" = 1 ] && [ "$(cat "$FAKE_DOCKER_DIR/c/gm-browser")" = running ] && [ -z "$(changes | grep -E ' (bridge|dashboard|foundry)$')" ] && no_stack_unit_calls; then
  pass "a second run keeps the world, leaves Foundry alone, and the Assistant GM comes back after provisioning"
else
  fail "rerun (exit $rc): events $(events | tr '\n' ';'); out: $out"
fi

# 3. players online
new_pi
: >"$SB/quiet-refuse"
out="$(run_stage)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'players are online' && [ "$(launched)" = null ] && [ -z "$(changes)" ]; then
  pass "players online: refused before the options.json switch, nothing stopped, nothing edited"
else
  fail "quiet refusal (exit $rc), launches $(launched): events $(events | tr '\n' ';'); out: $out"
fi

# 4. Foundry cannot be stopped
new_pi
: >"$FAKE_DOCKER_DIR/stopfail-foundry"
out="$(run_stage)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'Foundry did not stop' && echo "$out" | grep -q 'docker logs' && [ "$(launched)" = null ] && [ "$(cat "$FAKE_DOCKER_DIR/c/foundry")" = running ]; then
  pass "a Foundry that cannot be stopped fails the run: options.json as it was, Foundry running, the hint names docker logs"
else
  fail "stop failure (exit $rc), launches $(launched): events $(events | tr '\n' ';'); out: $out"
fi

# 5. the edit fails
new_pi
: >"$SB/edit-fail"
out="$(run_stage)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'Foundry was started again' && [ "$(launched)" = null ] && [ "$(count '^stop foundry$')" = 1 ] && [ "$(count '^start foundry$')" = 1 ] && [ "$(cat "$FAKE_DOCKER_DIR/c/foundry")" = running ]; then
  pass "a failed options.json edit starts Foundry again and stops the stage"
else
  fail "edit failure (exit $rc), launches $(launched): events $(events | tr '\n' ';'); out: $out"
fi

# 6. another world is launched
new_pi
echo '{"world":"curse-of-strahd"}' >"$DATA/Config/options.json"
out="$(run_stage)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q "launches 'curse-of-strahd'" && [ "$(launched)" = curse-of-strahd ] && [ -z "$(changes)" ]; then
  pass "another launched world is refused without FORCE_WORLD=1, nothing stopped"
else
  fail "other world (exit $rc): events $(events | tr '\n' ';'); out: $out"
fi

# 7. a silent Docker daemon
new_pi
: >"$SB/dockerdown"
out="$(run_stage)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'Docker daemon does not answer' && [ "$(launched)" = null ] && [ ! -d "$DATA/Data/worlds/$WORLD" ] && [ ! -f "$ETC/assistant-gm.env" ]; then
  pass "a silent Docker daemon is refused before anything is written"
else
  fail "daemon down (exit $rc): $out"
fi

# 8. a unit next to the containers
new_pi
: >"$SB/state/bridge"
out="$(run_stage)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'mixed state' && [ "$(launched)" = null ] && [ -z "$(changes)" ] && [ ! -d "$DATA/Data/worlds/$WORLD" ]; then
  pass "a unit running next to the containers is refused, nothing changed"
else
  fail "mixed state (exit $rc): $out"
fi

# 9. the units path
new_pi units
out="$(run_stage)"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(launched)" = "$WORLD" ] && grep -q '^systemctl stop foundry.service' "$SB/calls" && grep -q '^systemctl start foundry.service' "$SB/calls" &&
  grep -q '^systemctl enable foundry-ai-tool-gm-browser.service' "$SB/calls" && grep -q '^systemctl start foundry-ai-tool-gm-browser.service' "$SB/calls" &&
  [ -z "$(changes)" ] && echo "$out" | grep -q 'the bridge reports a Foundry connection'; then
  pass "units path unchanged: foundry.service stopped and started, the Assistant GM unit enabled and started, no container touched"
else
  fail "units (exit $rc), launches $(launched): calls $(tr '\n' ';' <"$SB/calls"); events $(events | tr '\n' ';'); out: $out"
fi

# 10. provisioning fails (the Assistant GM was not running: it is not started)
new_pi
echo exited >"$FAKE_DOCKER_DIR/c/gm-browser"
: >"$SB/provision-fail"
out="$(run_stage)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'provisioning failed' && ! echo "$out" | grep -q 'check world ready' &&
  [ "$(cat "$FAKE_DOCKER_DIR/c/gm-browser")" = exited ] && [ "$(count '^start gm-browser$')" = 0 ]; then
  pass "a failed provisioning stops the stage; the Assistant GM container stays stopped"
else
  fail "provision failure (exit $rc): $out"
fi

# 10b. provisioning fails while the Assistant GM was running: it is started again, as it was
new_pi
echo running >"$FAKE_DOCKER_DIR/c/gm-browser"
: >"$SB/provision-fail"
out="$(run_stage)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'provisioning failed' && [ "$(cat "$FAKE_DOCKER_DIR/c/gm-browser")" = running ] &&
  [ "$(count '^stop gm-browser$')" = 1 ] && [ "$(count '^start gm-browser$')" = 1 ]; then
  pass "a failed provisioning starts the Assistant GM again when it was running"
else
  fail "provision failure with a running GM (exit $rc): calls $(tr '\n' ';' <"$SB/calls"); out: $out"
fi

# 11. the Assistant GM's health check is still in its start period (it turns healthy only after the world join): not a failure
new_pi
: >"$FAKE_DOCKER_DIR/startinghealth-gm-browser"
out="$(run_stage)"; rc=$?
if [ "$rc" -eq 0 ] && echo "$out" | grep -q 'check world ready' && [ "$(cat "$FAKE_DOCKER_DIR/c/gm-browser")" = running ]; then
  pass "a gm-browser container still 'starting' is waited for by the join loop, not failed by a health wait"
else
  fail "starting health (exit $rc): $out"
fi

# 12. Compose-style env files: an unquoted value with a space, a trailing comment, no quotes at all (sourcing ran "GM" as a command)
new_pi
printf '%s
' 'ASSISTANT_GM_USER=Assistant GM' 'ASSISTANT_GM_PASSWORD=assistant-secret' >"$ETC/assistant-gm.env"
printf '%s
' "CHECK_WORLD=$WORLD" 'PROVISION_GM_USER=Gamemaster' 'PROVISION_GM_NEW_PASSWORD=new secret # comment' >"$ETC/check-world.env"
out="$(run_stage)"; rc=$?
if [ "$rc" -eq 0 ] && grep -qxF '[Assistant GM] [new secret]' "$SB/gmuser.log" 2>/dev/null && grep -q '^provision Gamemaster has-password$' "$SB/provision.log" &&
  ! echo "$out" | grep -qE 'GM: command not found|unbound variable|secret'; then
  pass "unquoted Compose-style env values (a space, a trailing comment) are read whole, not sourced; no password printed"
else
  fail "unquoted env (exit $rc): gmuser $(cat "$SB/gmuser.log" 2>/dev/null); out: $out"
fi

# 12b. an env file without the user is refused before anything is stopped
new_pi
echo '{"world":"curse-of-strahd"}' >"$DATA/Config/options.json"
echo 'ASSISTANT_GM_PASSWORD=x' >"$ETC/assistant-gm.env"
out="$(run_stage FORCE_WORLD=1)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'gives no ASSISTANT_GM_USER' && [ -z "$(changes)" ] && [ "$(launched)" = curse-of-strahd ] && [ ! -f "$SB/provision.log" ]; then
  pass "an assistant-gm.env without the user is refused even under FORCE_WORLD=1: nothing stopped, the other world still launched"
else
  fail "missing user (exit $rc): events $(events | tr '
' ';'); out: $out"
fi

# 13. FORCE_WORLD over another world, provisioning fails: that world is launched again and Foundry runs
new_pi
echo '{"world":"curse-of-strahd"}' >"$DATA/Config/options.json"
: >"$SB/provision-fail"
out="$(run_stage FORCE_WORLD=1)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'provisioning failed' && [ "$(launched)" = curse-of-strahd ] && [ "$(count '^stop foundry$')" = 2 ] &&
  [ "$(count '^start foundry$')" = 2 ] && [ "$(cat "$FAKE_DOCKER_DIR/c/foundry")" = running ]; then
  pass "a failed provisioning after a FORCE_WORLD switch puts the other world back and starts Foundry again"
else
  fail "restore (exit $rc), launches $(launched): events $(events | tr '
' ';'); out: $out"
fi

if [ "$fails" -eq 0 ]; then echo "ALL SCENARIOS OK"; else echo "$fails SCENARIO(S) FAILED"; exit 1; fi
