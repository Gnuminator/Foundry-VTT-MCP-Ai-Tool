#!/usr/bin/env bash
# The shared Compose helpers of scripts/pi/remote/lib.sh (D-153, backlog pi-compose-foundation): svc_recreate, svc_wait_healthy,
# svc_logs, svc_exec, svc_up_or_enable, svc_env_value and stack_env_apply, on a CUT-OVER Pi (containers, bin/fake-docker) and on a
# units Pi (the very systemctl and journalctl commands). The real lib.sh runs against the one fake docker and stand-ins for
# systemctl and journalctl, in a sandbox folder under /tmp, so this also runs in Git Bash and changes nothing outside /tmp:
#   REPO=$PWD bash scripts/pi/container-test/stack-helpers-scenarios.sh
# The last line is ALL SCENARIOS OK when every one passed. Scenarios:
#   1 use_stack finds the containers
#   2 svc_recreate: only the named service, only when its configuration changed; a stopped one starts
#   3 svc_wait_healthy: running, healthy, unhealthy, still starting, exited, crash loop, nothing there
#   4 svc_logs: since a time, the tail, no container; svc_gm_log is the same lines
#   5 svc_exec: runs in a running container, never reads the stage's stdin (svc_exec_stdin does), fails for a stopped or missing one or a failing command
#   6 svc_up_or_enable: missing, stopped, running and untouched, a changed dependency file, RESTART_UNITS, a refusal, a failed start
#   7 stack_env_apply: one recreate, the others untouched, nothing the second time, a refusal leaves .env, no passing compose.yml dies
#   8 the units path: the same systemctl commands as before, journalctl, exec on the host
set -uo pipefail
. "$(dirname "${BASH_SOURCE[0]:-/nonexistent}")/lib.sh" || { echo "REFUSED: container-test/lib.sh not found"; exit 98; }

REPO="${REPO:-/repo}"
H="$REPO/scripts/pi/container-test"
LIB="$REPO/scripts/pi/remote/lib.sh"
LIBSTACK="$(dirname "$LIB")/lib-stack.sh" # the Compose helpers, piped after lib.sh (pi-lib-split)

root="$(mktemp -d)"
trap 'rm -rf "${root:?}"' EXIT
n=0

new_pi() { # a cut-over Pi: four running containers
  SB="$root/pi.$((++n))"
  BIN="$SB/bin"
  # The fake docker's switches (dockerdown, stopfail, ...) live in this sandbox, not in /tmp where a scenario running next to
  # this one under node --test would read them too.
  export FAKE_DOCKER_DIR="$SB/dk" FAKE_DOCKER_CALLS="$SB/calls" FAKE_DOCKER_SWITCHES="$SB/switches"
  mkdir -p "$BIN" "$FAKE_DOCKER_DIR/c" "$SB/app/deploy/pi" "$FAKE_DOCKER_SWITCHES"
  cp "$H/bin/fake-docker" "$BIN/docker"
  : >"$FAKE_DOCKER_CALLS"
  : >"$SB/app/deploy/pi/compose.yml"
  printf 'FOUNDRY_UID=996\nSWITCH_A=\n' >"$SB/app/deploy/pi/.env"
  local s
  for s in foundry bridge dashboard gm-browser; do echo running >"$FAKE_DOCKER_DIR/c/$s"; done
  echo 'NODE_ENV=production' >/dev/null
  printf '%s\n' 'SWITCH_A' >"$FAKE_DOCKER_DIR/passes-dashboard"
  echo "SWITCH_A=" >"$FAKE_DOCKER_DIR/env-dashboard"
  : >"$FAKE_DOCKER_DIR/events"
  cat >"$BIN/systemctl" <<EOF
#!/usr/bin/env bash
echo "systemctl \$*" >>"$SB/calls"
a="$SB/active"
case "\$1" in
  is-active) shift; [ "\${1:-}" = --quiet ] && shift; [ -f "\$a-\$1" ]; exit \$? ;;
  is-enabled) exit 0 ;;
  start | restart) touch "\$a-\$2" ;;
  show) echo 0 ;;
esac
exit 0
EOF
  cat >"$BIN/journalctl" <<EOF
#!/usr/bin/env bash
echo "journalctl \$*" >>"$SB/calls"
echo "unit log line"
EOF
  chmod +x "$BIN"/*
  printf '%s\n' 'set +e' "TOOL_CHECKOUT=\"$SB/app\"" 'sleep() { :; }' \
    "if [ -f \"$SB/quiet-refuse\" ]; then require_quiet() { die \"players are online: \$1 is refused\"; }; else require_quiet() { :; }; fi" \
    >"$SB/pre.sh"
}

# drive BODY: the real lib.sh, the sandbox settings, then BODY; output (stdout and stderr) on stdout, the status in DRC.
drive() {
  local out
  out="$(
    cd "$SB" || exit 99
    export PATH="$BIN:$PATH"
    { cat "$LIB" "$LIBSTACK" "$SB/pre.sh"; printf '%s\n' "$1"; } | bash -s 2>&1
  )"
  DRC=$?
  printf '%s' "$out"
}
events() { cat "$FAKE_DOCKER_DIR/events"; }
count() { grep -c -- "$1" "$2" || true; }
cstate() { cat "$FAKE_DOCKER_DIR/c/$1" 2>/dev/null || echo none; }
only_touched() { # EVENTS WORD: every event line is about service WORD
  ! events | grep -qvE " $1\$"
}

PRE='use_stack test'

# 1
new_pi
out="$(drive "$PRE; echo STACK=\$STACK")"
if echo "$out" | grep -qx 'STACK=containers'; then pass "use_stack finds the containers"; else fail "use_stack: $out"; fi

# 2 svc_recreate
new_pi
out="$(drive "$PRE; svc_recreate dashboard; echo rc=\$?")"
if echo "$out" | grep -qx 'rc=0' && [ "$(events)" = "restart dashboard" ] && grep -qE '^docker compose -p foundry-ai-tool-pi -f compose.yml up -d --no-deps dashboard$' "$SB/calls"; then
  pass "svc_recreate when compose sees no change (a bind-mounted file changed) restarts the running service, like the units path"
else fail "recreate unchanged: $out $(events)"; fi
: >"$FAKE_DOCKER_DIR/events"
echo 'SWITCH_A=on' >>"$SB/app/deploy/pi/.env"
out="$(drive "$PRE; svc_recreate dashboard; echo rc=\$?")"
if echo "$out" | grep -qx 'rc=0' && [ "$(events)" = "recreate dashboard" ] && [ "$(cstate dashboard)" = running ]; then
  pass "svc_recreate recreates only the service whose setting changed"
else fail "recreate changed: $out $(events)"; fi
echo exited >"$FAKE_DOCKER_DIR/c/dashboard"
: >"$SB/calls"
out="$(drive "$PRE; svc_recreate dashboard; echo rc=\$?")"
if echo "$out" | grep -qx 'rc=0' && [ "$(cstate dashboard)" = running ] && ! grep -q 'docker restart' "$SB/calls"; then
  pass "svc_recreate starts a stopped container (no docker restart)"
else fail "recreate stopped: $out"; fi
touch "$FAKE_DOCKER_DIR/upfail"
out="$(drive "$PRE; svc_recreate dashboard; echo rc=\$?")"
if echo "$out" | grep -qx 'rc=1' && echo "$out" | grep -q 'could not bring up the dashboard container'; then
  pass "svc_recreate returns 1 with a warning when compose fails"
else fail "recreate failing: $out"; fi

# 3 svc_wait_healthy
new_pi
out="$(drive "$PRE; svc_wait_healthy dashboard 4; echo rc=\$?")"
echo "$out" | grep -qx 'rc=0' && pass "a running container without a health check is up" || fail "wait running: $out"
echo healthy >"$FAKE_DOCKER_DIR/health-dashboard"
out="$(drive "$PRE; svc_wait_healthy dashboard 4; echo rc=\$?")"
echo "$out" | grep -qx 'rc=0' && pass "a healthy container is up" || fail "wait healthy: $out"
echo unhealthy >"$FAKE_DOCKER_DIR/health-dashboard"
out="$(drive "$PRE; svc_wait_healthy dashboard 4; echo rc=\$?")"
echo "$out" | grep -qx 'rc=1' && echo "$out" | grep -q '(unhealthy)' && pass "an unhealthy container keeps being waited for (it can recover), then fails naming the log" || fail "wait unhealthy: $out"
echo starting >"$FAKE_DOCKER_DIR/health-dashboard"
out="$(drive "$PRE; svc_wait_healthy dashboard 4; echo rc=\$?")"
echo "$out" | grep -qx 'rc=1' && echo "$out" | grep -q 'not up after 4s' && pass "a container that stays starting times out" || fail "wait starting: $out"
rm -f "$FAKE_DOCKER_DIR/health-dashboard"
echo restarting >"$FAKE_DOCKER_DIR/c/dashboard"
out="$(drive "$PRE; svc_wait_healthy dashboard 4; echo rc=\$?")"
echo "$out" | grep -qx 'rc=1' && pass "a crash-looping (restarting) container is never up" || fail "wait restarting: $out"
echo exited >"$FAKE_DOCKER_DIR/c/dashboard"
out="$(drive "$PRE; svc_wait_healthy dashboard 4; echo rc=\$?")"
echo "$out" | grep -qx 'rc=1' && echo "$out" | grep -q 'is exited' && pass "an exited container fails at once" || fail "wait exited: $out"
rm -f "$FAKE_DOCKER_DIR/c/dashboard"
out="$(drive "$PRE; svc_wait_healthy dashboard 2; echo rc=\$?")"
echo "$out" | grep -qx 'rc=1' && pass "no container at all is not up" || fail "wait none: $out"

# 4 svc_logs
new_pi
now="$(date +%s)"
printf '%s old line\n%s new line\n' "$((now - 3600))" "$now" >"$FAKE_DOCKER_DIR/log-gm-browser"
since="$(date -d "@$((now - 60))" '+%F %T')"
out="$(drive "$PRE; svc_logs gm-browser '$since'")"
if [ "$out" = "new line" ]; then pass "svc_logs SERVICE SINCE gives only the lines since"; else fail "logs since: $out"; fi
out="$(drive "$PRE; svc_logs gm-browser")"
if echo "$out" | grep -q 'old line' && echo "$out" | grep -q 'new line' && grep -q 'logs --tail 200' "$SB/calls"; then
  pass "svc_logs without a time gives the tail"
else fail "logs tail: $out"; fi
out="$(drive "$PRE; svc_logs bridge; echo rc=\$?")"
if [ "$out" = "rc=0" ]; then pass "svc_logs of a service with no log or container prints nothing and succeeds"; else fail "logs none: $out"; fi
out="$(drive "$PRE; svc_gm_log '$since'")"
if [ "$out" = "new line" ]; then pass "svc_gm_log is svc_logs gm-browser"; else fail "gm log: $out"; fi

# 5 svc_exec
new_pi
out="$(drive "$PRE; echo from-stdin | svc_exec_stdin bridge cat; echo rc=\$?")"
if echo "$out" | grep -qx 'from-stdin' && echo "$out" | grep -qx 'rc=0' && grep -qE '^docker exec -i cid-bridge cat$' "$SB/calls" && [ "$(events)" = "exec bridge" ]; then
  pass "svc_exec_stdin runs the command in the container, with its stdin"
else fail "exec: $out"; fi
# The fake docker itself behaves like the real one: stdin reaches the command only with -i (a stand-in that always passed it
# on let an exec that eats a piped stage go unnoticed).
out="$(echo piped | PATH="$BIN:$PATH" docker exec cid-bridge cat; echo "--"; echo piped | PATH="$BIN:$PATH" docker exec -i cid-bridge cat)"
if [ "$out" = "--
piped" ]; then pass "fake docker exec: no stdin without -i, stdin with -i"; else fail "fake exec stdin: $out"; fi
# The stage itself arrives on stdin (ssh host bash -s): svc_exec must leave the lines after it alone, also for a command that
# reads stdin (cat); a stage that lost its closing lines stopped silently with exit 0 (2026-12-02 sitting).
out="$(drive "$PRE
svc_exec bridge cat
echo after-cat
svc_exec bridge sh -c 'cat >/dev/null'
echo after-sh
svc_exec bridge sh -c 'exit 3' || echo failed-ok
echo last-line")"
if [ "$(echo "$out" | grep -cx 'after-cat\|after-sh\|failed-ok\|last-line')" = 4 ]; then
  pass "svc_exec leaves the stage script on stdin alone (every line after it runs)"
else fail "exec keeps stdin: $out"; fi
out="$(drive "$PRE; svc_exec bridge sh -c 'exit 7'; echo rc=\$?")"
echo "$out" | grep -qx 'rc=7' && pass "svc_exec returns the command's status" || fail "exec status: $out"
echo exited >"$FAKE_DOCKER_DIR/c/bridge"
out="$(drive "$PRE; svc_exec bridge true; echo rc=\$?")"
echo "$out" | grep -qx 'rc=1' && echo "$out" | grep -q 'bridge container is not running' && pass "svc_exec fails for a stopped container" || fail "exec stopped: $out"
rm -f "$FAKE_DOCKER_DIR/c/bridge"
out="$(drive "$PRE; svc_exec bridge true; echo rc=\$?")"
echo "$out" | grep -qx 'rc=1' && pass "svc_exec fails for a missing container" || fail "exec missing: $out"

# 6 svc_up_or_enable
new_pi
out="$(drive "$PRE; svc_up_or_enable dashboard /etc/foundry-ai-tool/dashboard.env; echo rc=\$?")"
if echo "$out" | grep -qx 'rc=0' && [ -z "$(events)" ] && ! grep -qE 'docker (compose|restart|stop|start)' "$SB/calls"; then
  pass "a running service with nothing changed is left alone"
else fail "up running: $out $(events)"; fi
echo exited >"$FAKE_DOCKER_DIR/c/dashboard"
out="$(drive "$PRE; svc_up_or_enable dashboard; echo rc=\$?")"
if echo "$out" | grep -qx 'rc=0' && [ "$(events)" = "start dashboard" ] && [ "$(cstate dashboard)" = running ]; then
  pass "a stopped container is brought up through compose (no bare docker start)"
else fail "up stopped: $out $(events)"; fi
: >"$FAKE_DOCKER_DIR/events"
rm -f "$FAKE_DOCKER_DIR/c/bridge"
out="$(drive "$PRE; svc_up_or_enable bridge; echo rc=\$?")"
if echo "$out" | grep -qx 'rc=0' && [ "$(events)" = "$(printf 'create bridge\nstart bridge')" ] && [ "$(cstate bridge)" = running ]; then
  pass "a missing container is created and started through compose"
else fail "up missing: $out $(events)"; fi
: >"$FAKE_DOCKER_DIR/events"
out="$(drive "$PRE; mark_changed /etc/foundry-ai-tool/dashboard.env; svc_up_or_enable dashboard /etc/foundry-ai-tool/dashboard.env; echo rc=\$?")"
if echo "$out" | grep -qx 'rc=0' && [ "$(events)" = "restart dashboard" ]; then
  pass "a running service is recreated when a dependency file changed in this run"
else fail "up changed: $out $(events)"; fi
: >"$FAKE_DOCKER_DIR/events"
out="$(drive "$PRE; RESTART_UNITS=1 svc_up_or_enable dashboard; echo rc=\$?")"
if echo "$out" | grep -qx 'rc=0' && [ "$(events)" = "restart dashboard" ]; then
  pass "RESTART_UNITS=1 recreates a running service"
else fail "up RESTART_UNITS: $out $(events)"; fi
: >"$FAKE_DOCKER_DIR/events"
touch "$SB/quiet-refuse"
out="$(drive "$PRE; mark_changed /x.env; svc_up_or_enable dashboard /x.env; echo rc=\$?")"
if echo "$out" | grep -q 'players are online' && ! echo "$out" | grep -qx 'rc=0' && [ -z "$(events)" ]; then
  pass "a running service is not recreated when the quiet check refuses"
else fail "up refused: $out $(events)"; fi
rm -f "$SB/quiet-refuse"
touch "$FAKE_DOCKER_DIR/startfail-gm-browser"
echo exited >"$FAKE_DOCKER_DIR/c/gm-browser"
out="$(drive "$PRE; svc_up_or_enable gm-browser; echo rc=\$?")"
if echo "$out" | grep -q 'did not start' && echo "$out" | grep -q 'docker logs'; then
  pass "a container that does not start dies and names the log"
else fail "up startfail: $out"; fi
rm -f "$FAKE_DOCKER_DIR/startfail-gm-browser"
echo exited >"$FAKE_DOCKER_DIR/c/dashboard"
touch "$FAKE_DOCKER_DIR/badhealth-dashboard"
out="$(drive "$PRE; svc_up_or_enable dashboard; echo rc=\$?")"
if echo "$out" | grep -q '(unhealthy)' && ! echo "$out" | grep -qx 'rc=0'; then
  pass "a container that starts unhealthy dies"
else fail "up unhealthy: $out"; fi

# 7 stack_env_apply
new_pi
out="$(drive "$PRE; stack_env_apply dashboard SWITCH_A /srv/on; echo rc=\$?")"
if echo "$out" | grep -qx 'rc=0' && grep -qx 'SWITCH_A=/srv/on' "$SB/app/deploy/pi/.env" && [ "$(events)" = "recreate dashboard" ] &&
  grep -qx 'SWITCH_A=/srv/on' "$FAKE_DOCKER_DIR/env-dashboard"; then
  pass "stack_env_apply writes the key and recreates only that service, once"
else fail "env apply: $out $(events)"; fi
: >"$FAKE_DOCKER_DIR/events"
: >"$SB/calls"
out="$(drive "$PRE; stack_env_apply dashboard SWITCH_A /srv/on; echo rc=\$?")"
if echo "$out" | grep -qx "rc=0" && [ -z "$(events)" ] && ! grep -q "^docker compose" "$SB/calls"; then
  pass "the same value again changes and recreates nothing"
else fail "env apply again: $out $(events)"; fi
touch "$SB/quiet-refuse"
out="$(drive "$PRE; stack_env_apply dashboard SWITCH_A /srv/two; echo rc=\$?")"
if echo "$out" | grep -q 'players are online' && grep -qx 'SWITCH_A=/srv/on' "$SB/app/deploy/pi/.env" && [ -z "$(events)" ]; then
  pass "a quiet refusal leaves .env and the container as they were"
else fail "env apply refused: $out $(events) $(cat "$SB/app/deploy/pi/.env")"; fi
rm -f "$SB/quiet-refuse"
rm -f "$FAKE_DOCKER_DIR/passes-dashboard"
printf 'FOUNDRY_UID=996\n' >"$SB/app/deploy/pi/.env"
echo 'NOTHING=1' >"$FAKE_DOCKER_DIR/passes-dashboard"
: >"$FAKE_DOCKER_DIR/env-dashboard"
: >"$FAKE_DOCKER_DIR/events"
out="$(drive "$PRE; stack_env_apply dashboard SWITCH_A /srv/on; echo rc=\$?")"
if echo "$out" | grep -q 'does not have SWITCH_A' && echo "$out" | grep -q 'compose.yml passes it'; then
  pass "a compose.yml that does not pass the key to the service dies with a hint"
else fail "env apply unpassed: $out"; fi
out="$(drive 'STACK=units; stack_env_apply dashboard X y; echo rc=$?')"
echo "$out" | grep -q 'containers path' && pass "stack_env_apply refuses on the units path" || fail "env apply units: $out"

# 7b the reviewed gaps (PR 1409 review): bind-mounted changes, refused reruns, a silent daemon, set -e, no start time
new_pi
echo exited >"$FAKE_DOCKER_DIR/c/dashboard"
echo 'SWITCH_A=changed' >>"$SB/app/deploy/pi/.env"
out="$(drive "$PRE; svc_up_or_enable dashboard; echo rc=\$?")"
if echo "$out" | grep -qx 'rc=0' && [ "$(events)" = "recreate dashboard" ] && grep -qx 'SWITCH_A=changed' "$FAKE_DOCKER_DIR/env-dashboard"; then
  pass "a stopped container whose configuration changed is recreated, not started with the old settings"
else fail "up stopped changed: $out $(events)"; fi
new_pi
: >"$SB/dep.env"
touch -d '+1 hour' "$SB/dep.env" 2>/dev/null || touch "$SB/dep.env"
date +%s >"$FAKE_DOCKER_DIR/started-dashboard"
out="$(drive "$PRE; svc_up_or_enable dashboard $SB/dep.env; echo rc=\$?")"
if echo "$out" | grep -qx 'rc=0' && [ "$(events)" = "restart dashboard" ]; then
  pass "a dependency file newer than the running container is applied on a rerun (a refused run left it)"
else fail "up newer file: $out $(events)"; fi
new_pi
new_pi
new_pi
date +%s >"$FAKE_DOCKER_DIR/started-dashboard"
touch -d '-1 hour' "$SB/dep.env" 2>/dev/null
out="$(drive "$PRE; svc_up_or_enable dashboard $SB/dep.env; echo rc=\$?")"
if echo "$out" | grep -qx 'rc=0' && [ -z "$(events)" ]; then pass "a dependency file older than the running container is left alone"; else fail "up older file: $out $(events)"; fi
new_pi
echo unhealthy >"$FAKE_DOCKER_DIR/health-gm-browser"
out="$(drive "$PRE; svc_up_or_enable gm-browser; echo rc=\$?")"
if echo "$out" | grep -qx 'rc=0' && [ -z "$(events)" ]; then pass "a running unchanged service that is still unhealthy passes, as enable_unit does"; else fail "up running unhealthy: $out $(events)"; fi
new_pi
out="$(drive "$PRE; touch $FAKE_DOCKER_SWITCHES/dockerdown; stack_env_apply dashboard SWITCH_A /srv/on; echo rc=$?")"
rm -f "$FAKE_DOCKER_SWITCHES/dockerdown"
if echo "$out" | grep -q 'is not changed' && ! echo "$out" | grep -qx 'rc=0' && grep -qx 'SWITCH_A=' "$SB/app/deploy/pi/.env" && [ -z "$(events)" ]; then
  pass "a silent Docker daemon stops stack_env_apply before anything is written"
else fail "env apply daemon down: $out"; fi
new_pi
out="$(drive "$PRE; set -e; stack_env_apply dashboard SWITCH_A /srv/on; stack_env_apply dashboard SWITCH_A /srv/on; echo reached=\$STACK_ENV_CHANGED")"
if echo "$out" | grep -qx 'reached=0' && [ "$(events)" = "recreate dashboard" ]; then
  pass "stack_env_apply is safe bare under set -e, also on the no-op rerun"
else fail "env apply set -e: $out $(events)"; fi
out="$(drive "$PRE; set -e; svc_recreate dashboard; svc_wait_healthy dashboard 2; svc_up_or_enable dashboard; svc_logs bridge; echo reached")"
if echo "$out" | grep -qx 'reached'; then pass "the helpers' success paths survive set -e"; else fail "set -e helpers: $out"; fi
new_pi
printf '%s now line\n' "$(date +%s)" >"$FAKE_DOCKER_DIR/log-gm-browser"
out="$(drive "$PRE; svc_gm_joined '' && echo joined || echo not-joined")"
if [ "$out" = "not-joined" ]; then pass "svc_gm_joined without a start time never counts an old line"; else fail "gm_joined empty: $out"; fi

# 8 the units path
new_pi
rm -f "$FAKE_DOCKER_DIR"/c/*
out="$(drive "have_systemd() { return 0; }; use_stack test; echo STACK=\$STACK; svc_recreate dashboard; echo rc=\$?")"
if echo "$out" | grep -qx 'STACK=units' && echo "$out" | grep -qx 'rc=0' &&
  [ "$(grep '^systemctl' "$SB/calls")" = "$(printf 'systemctl daemon-reload\nsystemctl restart foundry-ai-tool-dashboard.service')" ]; then
  pass "units: svc_recreate is daemon-reload and restart of the unit"
else fail "units recreate: $out $(cat "$SB/calls")"; fi
: >"$SB/calls"
out="$(drive "use_stack test; svc_logs bridge '2026-12-01 10:00:00'; svc_logs bridge")"
if echo "$out" | grep -q 'unit log line' && grep -qx 'journalctl -u foundry-ai-tool-bridge.service --since 2026-12-01 10:00:00 --no-pager -o cat' "$SB/calls" &&
  grep -qx 'journalctl -u foundry-ai-tool-bridge.service -n 200 --no-pager -o cat' "$SB/calls"; then
  pass "units: svc_logs is journalctl -u (since a time, or the last 200 lines)"
else fail "units logs: $out $(cat "$SB/calls")"; fi
out="$(drive "use_stack test; echo viahost | svc_exec_stdin bridge cat; echo rc=\$?")"
echo "$out" | grep -qx 'viahost' && pass "units: svc_exec_stdin runs the command on the host" || fail "units exec: $out"
out="$(drive "use_stack test
svc_exec bridge cat
echo after-unit-cat")"
echo "$out" | grep -qx 'after-unit-cat' && pass "units: svc_exec leaves the stage script on stdin alone" || fail "units exec keeps stdin: $out"
: >"$SB/calls"
touch "$SB/active-foundry-ai-tool-dashboard.service"
out="$(drive "use_stack test; svc_wait_healthy dashboard 2; echo rc=\$?; svc_wait_healthy bridge 2; echo rc=\$?")"
if [ "$(echo "$out" | grep -c '^rc=')" = 2 ] && echo "$out" | grep -qx 'rc=0' && echo "$out" | grep -qx 'rc=1' && echo "$out" | grep -q 'journalctl -u foundry-ai-tool-bridge.service'; then
  pass "units: svc_wait_healthy is is-active, and names journalctl when it is not"
else fail "units wait: $out"; fi
rm -f "$SB/active-"* "$SB/calls"
: >"$SB/calls"
out="$(drive "have_systemd() { return 0; }; use_stack test; svc_up_or_enable dashboard; echo rc=\$?")"
if echo "$out" | grep -qx 'rc=0' && grep -qx 'systemctl daemon-reload' "$SB/calls" && grep -qx 'systemctl enable foundry-ai-tool-dashboard.service' "$SB/calls" &&
  grep -qx 'systemctl start foundry-ai-tool-dashboard.service' "$SB/calls"; then
  pass "units: svc_up_or_enable is enable_unit of the service's unit"
else fail "units up: $out $(cat "$SB/calls")"; fi

if [ "$fails" -eq 0 ]; then echo "ALL SCENARIOS OK"; else echo "$fails scenario(s) FAILED"; exit 1; fi
