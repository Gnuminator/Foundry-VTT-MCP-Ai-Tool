#!/usr/bin/env bash
# Pi stage 27 (scripts/pi/remote/27-bot-status.sh, the recorder status endpoint) on a CUT-OVER Pi (D-153): the stack runs as containers,
# so the dashboard's DASHBOARD_BOT_STATUS_URL is a deploy/pi/.env key (compose passes it) instead of a systemd drop-in, and the bot is
# either still its unit or a container (stage 24 MODE=bot). The real lib.sh and the real stage run against the shared fake docker
# (bin/fake-docker, container state as files) and stand-ins for systemctl, id, install, curl, ss and Node, all inside a sandbox folder
# under /tmp, so this also runs in Git Bash and changes nothing outside /tmp:
#   REPO=$PWD bash scripts/pi/container-test/stage27-stack-scenarios.sh
# The last line is ALL SCENARIOS OK when every one passed. The units side (drop-in, systemctl restarts) is bot-status-stage.test.mjs.
# Scenarios:
#   1 a real run with the bot still a unit: the bot's settings line, the key in deploy/pi/.env, ONLY the dashboard container recreated
#     (once), the bot unit restarted, foundry, bridge and gm-browser untouched, no drop-in written, the token never printed, the check
#   2 the same run again changes and recreates nothing
#   3 the bot as a container: the settings line is written, the bot container is not touched, the stage says MODE=bot-restart and skips
#     the endpoint check; once the container carries the port a rerun checks the endpoint
#   4 a compose.yml that does not pass the key, no .env, a build that does not know the setting: refused, nothing written
#   5 a quiet refusal (players online) writes nothing: no settings line, .env as it was, no container touched
#   6 DRY_RUN changes nothing and says what it would do
#   7 UNDO: the line and the key gone, only the dashboard recreated; a second UNDO changes nothing; an UNDO cut off after the key was
#     cleared still recreates a dashboard that carries the URL
#   8 a stopped dashboard container is started through compose with the key
#   9 stage 23 keeps the key in .env (and copies it from the units drop-in)
#   10 a silent Docker daemon is refused as unknown: nothing written, no container touched
set -uo pipefail
. "$(dirname "${BASH_SOURCE[0]:-/nonexistent}")/lib.sh" || { echo "REFUSED: container-test/lib.sh not found"; exit 98; }

REPO="${REPO:-/repo}"
H="$REPO/scripts/pi/container-test"
STAGE="${STAGE:-$REPO/scripts/pi/remote/27-bot-status.sh}"
LIB="$REPO/scripts/pi/remote/lib.sh"
LIBSTACK="$(dirname "$LIB")/lib-stack.sh" # the Compose helpers, piped after lib.sh (pi-lib-split)

root="$(mktemp -d)"
trap 'rm -rf "${root:?}"' EXIT
n=0
REAL_NODE="$(command -v node || true)"
[ -n "$REAL_NODE" ] || { echo "FAIL: node is needed for the endpoint check"; exit 1; }

url=http://127.0.0.1:3110/status
bot_unit=foundry-ai-tool-discord-bot.service
SECRET=SECRET-TOKEN-VALUE-1234567890

new_pi() { # BOT: unit (default) or container. A cut-over Pi: four running containers, the recorder bot as asked
  local bot="${1:-unit}" s
  SB="$root/pi.$((++n))"
  BIN="$SB/bin"
  ETC="$SB/etc"
  APP="$SB/app/deploy/pi"
  export FAKE_DOCKER_DIR="$SB/dk" FAKE_DOCKER_CALLS="$SB/calls" FAKE_DOCKER_SWITCHES="$SB/switches"
  mkdir -p "$FAKE_DOCKER_SWITCHES" "$BIN" "$ETC" "$APP" "$FAKE_DOCKER_DIR/c" "$SB/node/bin" "$SB/dist" "$SB/tool/discord-bot/dist" "$SB/state"
  : >"$FAKE_DOCKER_CALLS"
  : >"$FAKE_DOCKER_DIR/events"
  cp "$H/bin/fake-docker" "$BIN/docker"
  printf '%s\n' '#!/bin/sh' "exec \"$REAL_NODE\" \"\$@\"" >"$SB/node/bin/node"
  chmod +x "$SB/node/bin/node"
  echo 'services: {}  # the dashboard gets DASHBOARD_BOT_STATUS_URL from .env' >"$APP/compose.yml"
  printf 'FOUNDRY_UID=996\nDASHBOARD_ALLOWED_HOSTS=pi.tail1234.ts.net\nOTHER_SWITCH=keep\n' >"$APP/.env"
  printf '%s\nFVTT_SESSIONS_DIR=/var/lib/foundry-ai-tool/recordings\n' "DISCORD_TOKEN=$SECRET" >"$ETC/discord-bot.env"
  # what the builds know: inside the containers the stage greps `dist` (their working folder), on the host the unit's build folder
  echo "get('FOUNDRY_AI_BOT_STATUS_PORT') 'DASHBOARD_BOT_STATUS_URL'" >"$SB/dist/config.js"
  echo "get('FOUNDRY_AI_BOT_STATUS_PORT')" >"$SB/tool/discord-bot/dist/config.js"
  for s in foundry bridge dashboard gm-browser; do
    echo running >"$FAKE_DOCKER_DIR/c/$s"
    echo "NODE_ENV=production" >"$FAKE_DOCKER_DIR/env-$s"
  done
  # compose passes only the dashboard's key; the bot container reads discord-bot.env (not modelled: its live value is set by hand)
  echo DASHBOARD_BOT_STATUS_URL >"$FAKE_DOCKER_DIR/passes-dashboard"
  if [ "$bot" = container ]; then
    echo running >"$FAKE_DOCKER_DIR/c/discord-bot"
    echo "NODE_ENV=production" >"$FAKE_DOCKER_DIR/env-discord-bot"
  else
    : >"$SB/state/active-bot"
  fi
  printf '%s\n' "TOOL_ETC=\"$ETC\"" "TOOL_DIR=\"$SB/tool\"" "TOOL_DATA=\"$SB/data\"" "TOOL_CHECKOUT=\"$SB/app\"" "NODE_DIR=\"$SB/node\"" 'sleep() { :; }' \
    "DROPIN_DIR_BASE=\"$SB/systemd\"" 'have_systemd() { return 0; }' \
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
  is-active) [ "${2:-}" = --quiet ] && u="$3" || u="$2"; [ "$u" = foundry-ai-tool-discord-bot.service ] && [ -f "$S/active-bot" ]; exit $? ;;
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
  printf '#!/usr/bin/env bash\necho "LISTEN 0 511 127.0.0.1:3000 0.0.0.0:*"\n' >"$BIN/ss"
  printf '#!/usr/bin/env bash\necho %s\n' "'{\"recording\":false,\"problems\":[]}'" >"$BIN/curl"
  chmod +x "$BIN"/*
}

run_stage() { # env assignments first: run_stage VAR=value ...
  (
    cd "$SB" || exit 99
    export PATH="$BIN:$PATH"
    export NO_SNAPSHOT=1
    for kv in "$@"; do export "${kv?}"; done
    cat "$LIB" "$LIBSTACK" "$SB/override.sh" "$STAGE" | bash -s 2>&1
  )
}
events() { cat "$FAKE_DOCKER_DIR/events"; }
changes() { events | grep -v '^exec ' || true; } # the build checks exec into the containers: that is no change
count() { grep -c -- "$1" "$FAKE_DOCKER_DIR/events" || true; }
cenv() { sed -n "s/^$2=//p" "$FAKE_DOCKER_DIR/env-$1" | tail -n 1; }
no_unit_starts() { ! grep -qE '^systemctl (start|stop|restart|try-restart) (foundry.service|foundry-ai-tool-(bridge|dashboard|gm-browser).service)' "$SB/calls"; }
env_url() { sed -n 's/^DASHBOARD_BOT_STATUS_URL=//p' "$APP/.env" | tail -n 1; }
bot_line() { sed -n 's/^FOUNDRY_AI_BOT_STATUS_PORT=//p' "$ETC/discord-bot.env" | tail -n 1; }
no_secret() { ! printf '%s' "$1" | grep -q "$SECRET"; }
dropin() { echo "$SB/systemd/foundry-ai-tool-dashboard.service.d/bot-status.conf"; }

# 1. a real run, the bot still a unit
new_pi unit
out="$(run_stage)"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(bot_line)" = 3110 ] && [ "$(env_url)" = "$url" ] && grep -qx "DISCORD_TOKEN=$SECRET" "$ETC/discord-bot.env" &&
  grep -qx 'OTHER_SWITCH=keep' "$APP/.env" && no_secret "$out" && grep -qx "Environment=DASHBOARD_BOT_STATUS_URL=$url" "$(dropin)"; then
  pass "the status port line and the .env key are set, the drop-in is kept in step (stage 23 and rollback read it), the token line and the other .env lines stay, no secret printed"
else
  fail "run 1 (exit $rc): $out"
fi
if [ "$(count '^recreate dashboard$')" = 1 ] && [ -z "$(changes | grep -v '^recreate dashboard$')" ] && [ "$(cenv dashboard DASHBOARD_BOT_STATUS_URL)" = "$url" ] &&
  grep -q "^systemctl restart $bot_unit" "$SB/calls" && no_unit_starts && ! grep -qE '^docker (compose.* (down|restart)|restart|stop)' "$FAKE_DOCKER_CALLS"; then
  pass "only the dashboard container was recreated, once, with the URL; the bot unit was restarted; the other containers were left alone"
else
  fail "recreate: events $(events | tr '\n' ';'); calls: $(cat "$SB/calls" | tr '\n' ';'); out: $out"
fi
if echo "$out" | grep -q 'the bot answers with JSON; keys: recording, problems'; then pass "the check reads the endpoint and shows the keys only"; else fail "check: $out"; fi

# 2. the same again
: >"$FAKE_DOCKER_CALLS"
: >"$FAKE_DOCKER_DIR/events"
: >"$SB/calls"
before="$(cat "$APP/.env")$(cat "$ETC/discord-bot.env")"
out="$(run_stage)"; rc=$?
if [ "$rc" -eq 0 ] && [ -z "$(changes)" ] && [ "$(cat "$APP/.env")$(cat "$ETC/discord-bot.env")" = "$before" ] && ! grep -q '^systemctl restart' "$SB/calls" &&
  ! grep -qE '^docker compose' "$FAKE_DOCKER_CALLS"; then
  pass "a second run changes nothing and recreates or restarts nothing"
else
  fail "rerun (exit $rc): events $(events | tr '\n' ';'); calls: $(cat "$SB/calls" | tr '\n' ';'); out: $out"
fi

# 3. the bot as a container
new_pi container
out="$(run_stage)"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(bot_line)" = 3110 ] && [ "$(env_url)" = "$url" ] && [ "$(count '^recreate dashboard$')" = 1 ] &&
  [ -z "$(changes | grep -v '^recreate dashboard$')" ] && ! grep -qE '^systemctl (start|stop|restart)' "$SB/calls" && no_secret "$out" &&
  echo "$out" | grep -q 'MODE=bot-restart' && echo "$out" | grep -q 'the endpoint was not checked'; then
  pass "with a bot container: the setting is written, only the dashboard is recreated, the bot container and unit are untouched, the stage says MODE=bot-restart and skips the check"
else
  fail "bot container run (exit $rc): events $(events | tr '\n' ';'); calls: $(cat "$SB/calls" | tr '\n' ';'); out: $out"
fi
echo "FOUNDRY_AI_BOT_STATUS_PORT=3110" >>"$FAKE_DOCKER_DIR/env-discord-bot" # what stage 24 MODE=bot-restart leaves
: >"$FAKE_DOCKER_DIR/events"
out="$(run_stage)"; rc=$?
if [ "$rc" -eq 0 ] && [ -z "$(changes)" ] && echo "$out" | grep -q 'the bot answers with JSON' && echo "$out" | grep -q 'the bot container already runs with this setting'; then
  pass "once the bot container has the port a rerun changes nothing and checks the endpoint"
else
  fail "bot container rerun (exit $rc): events $(events | tr '\n' ';'); out: $out"
fi

# 4. refusals before any write
new_pi unit
echo 'services: {}' >"$APP/compose.yml"
sed -i 's/ the dashboard gets DASHBOARD_BOT_STATUS_URL from .env//' "$APP/compose.yml"
out="$(run_stage)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'does not pass DASHBOARD_BOT_STATUS_URL' && [ -z "$(bot_line)" ] && [ -z "$(env_url)" ] && [ -z "$(changes)" ]; then
  pass "a compose.yml that does not pass the key is refused, nothing written"
else
  fail "old compose.yml (exit $rc): $out"
fi
new_pi unit
rm -f "$APP/.env"
out="$(run_stage)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'run stage 23 first' && [ -z "$(bot_line)" ] && [ -z "$(changes)" ]; then
  pass "no deploy/pi/.env: refused, nothing written"
else
  fail "no .env (exit $rc): $out"
fi
new_pi unit
echo x >"$SB/dist/config.js"
out="$(run_stage)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q "dashboard container's build does not know" && [ -z "$(bot_line)" ] && [ -z "$(env_url)" ] && [ -z "$(changes)" ]; then
  pass "a dashboard image that does not know the setting is refused (asked inside the container), nothing written"
else
  fail "old dashboard build (exit $rc): $out"
fi
new_pi container
echo x >"$SB/dist/config.js"
out="$(run_stage)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'does not know' && [ -z "$(bot_line)" ] && [ -z "$(env_url)" ] && [ -z "$(changes)" ]; then
  pass "a bot container that does not know the port is refused, nothing written"
else
  fail "old bot build (exit $rc): $out"
fi

# 5. a quiet refusal
new_pi unit
touch "$SB/quiet-refuse"
out="$(run_stage)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'players are online' && [ -z "$(bot_line)" ] && [ -z "$(env_url)" ] && [ -z "$(changes)" ] && ! grep -q '^systemctl restart' "$SB/calls"; then
  pass "players online: nothing is written, nothing is restarted or recreated"
else
  fail "quiet refusal (exit $rc): $out"
fi

# 6. DRY_RUN
new_pi unit
out="$(run_stage DRY_RUN=1)"; rc=$?
if [ "$rc" -eq 0 ] && echo "$out" | grep -q 'plan: bot env: set FOUNDRY_AI_BOT_STATUS_PORT=3110; deploy/pi/.env setting: set DASHBOARD_BOT_STATUS_URL=' &&
  [ -z "$(bot_line)" ] && [ -z "$(env_url)" ] && [ -z "$(changes)" ] && ! grep -q '^systemctl restart' "$SB/calls"; then
  pass "DRY_RUN says what it would do and changes nothing"
else
  fail "dry run (exit $rc): $out"
fi
if echo "$out" | grep -q 'plan: units drop-in .*: write the file' && [ ! -f "$(dropin)" ]; then
  pass "the plan shows the drop-in write, and the dry run writes none"
else
  fail "dry run drop-in plan: $out"
fi
# a right .env with a stale drop-in is not "nothing to do" for the drop-in
run_stage >/dev/null
printf '[Service]\nEnvironment=DASHBOARD_BOT_STATUS_URL=http://127.0.0.1:3199/status\n' >"$(dropin)"
out="$(run_stage DRY_RUN=1)"
if echo "$out" | grep -q 'deploy/pi/.env setting: nothing to do' && echo "$out" | grep -q 'plan: units drop-in .*: write the file'; then
  pass "a stale drop-in shows in the plan even when .env is right"
else
  fail "stale drop-in plan: $out"
fi

# 7. UNDO
new_pi unit
run_stage >/dev/null
: >"$FAKE_DOCKER_DIR/events"
: >"$SB/calls"
out="$(run_stage UNDO=1)"; rc=$?
if [ "$rc" -eq 0 ] && [ -z "$(bot_line)" ] && [ -z "$(env_url)" ] && [ ! -f "$(dropin)" ] && grep -qx "DISCORD_TOKEN=$SECRET" "$ETC/discord-bot.env" && [ "$(count '^recreate dashboard$')" = 1 ] &&
  [ -z "$(changes | grep -v '^recreate dashboard$')" ] && [ -z "$(cenv dashboard DASHBOARD_BOT_STATUS_URL)" ] && grep -q "^systemctl restart $bot_unit" "$SB/calls"; then
  pass "UNDO removes the line and the key, recreates only the dashboard, restarts the bot unit and keeps the token"
else
  fail "undo (exit $rc): events $(events | tr '\n' ';'); out: $out"
fi
: >"$FAKE_DOCKER_DIR/events"
: >"$SB/calls"
out="$(run_stage UNDO=1)"; rc=$?
if [ "$rc" -eq 0 ] && [ -z "$(changes)" ] && ! grep -q '^systemctl restart' "$SB/calls"; then
  pass "a second UNDO changes nothing"
else
  fail "second undo (exit $rc): events $(events | tr '\n' ';'); out: $out"
fi
# a cut-off UNDO: the key and the line are gone, the dashboard container still carries the URL
echo "DASHBOARD_BOT_STATUS_URL=$url" >>"$FAKE_DOCKER_DIR/env-dashboard"
: >"$FAKE_DOCKER_DIR/events"
out="$(run_stage UNDO=1)"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(count '^recreate dashboard$')" = 1 ] && [ -z "$(cenv dashboard DASHBOARD_BOT_STATUS_URL)" ]; then
  pass "an UNDO rerun after a cut-off UNDO recreates a dashboard that still carries the URL"
else
  fail "cut-off undo (exit $rc): events $(events | tr '\n' ';'); out: $out"
fi

# 8. a stopped dashboard container
new_pi unit
echo exited >"$FAKE_DOCKER_DIR/c/dashboard"
out="$(run_stage)"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(env_url)" = "$url" ] && [ "$(cat "$FAKE_DOCKER_DIR/c/dashboard")" = running ] && [ "$(cenv dashboard DASHBOARD_BOT_STATUS_URL)" = "$url" ]; then
  pass "a stopped dashboard container is brought up through compose with the key"
else
  fail "stopped dashboard (exit $rc): events $(events | tr '\n' ';'); out: $out"
fi

# 8b. a changed port rewrites the drop-in too, so stage 23 cannot bring the old URL back
new_pi unit
run_stage >/dev/null
run_stage PORT=3111 >/dev/null
if [ "$(env_url)" = "http://127.0.0.1:3111/status" ] && grep -qx 'Environment=DASHBOARD_BOT_STATUS_URL=http://127.0.0.1:3111/status' "$(dropin)"; then
  pass "a port change updates .env and the drop-in together"
else
  fail "port change: .env '$(env_url)', drop-in $(tr '\n' ';' <"$(dropin)" 2>/dev/null)"
fi

# 9. stage 23 keeps the key
new_pi unit
run_stage >/dev/null
s23="$REPO/scripts/pi/remote/23-docker.sh"
build="$(sed -n '/^bot_status_url()/,/^}/p;/^player_vaults_dir()/,/^}/p;/^build_env_content()/,/^}/p;/^stack_is_containers()/,/^}/p' "$s23")"
out="$(
  cd "$SB" && export PATH="$BIN:$PATH" && cat "$LIB" "$LIBSTACK" - <<EOF | bash -s 2>&1
env_file="$APP/.env"
botstatus_dropin="$SB/none.conf"
player_dropin="$SB/none2.conf"
access_env="$SB/none-access.env"
uid=996
gid=996
$build
build_env_content "pi.tail1234.ts.net"
EOF
)"
if echo "$out" | grep -qx "DASHBOARD_BOT_STATUS_URL=$url" && [ "$(echo "$out" | grep -c '^DASHBOARD_BOT_STATUS_URL=')" = 1 ] && echo "$out" | grep -qx 'OTHER_SWITCH=keep'; then
  pass "stage 23 keeps the .env key stage 27 wrote (one line), and the other lines"
else
  fail "stage 23 content: $out"
fi
mkdir -p "$SB/dropin"
printf '[Service]\nEnvironment=DASHBOARD_BOT_STATUS_URL=http://127.0.0.1:3199/status\n' >"$SB/dropin/bot-status.conf"
out="$(
  cd "$SB" && export PATH="$BIN:$PATH" && cat "$LIB" "$LIBSTACK" - <<EOF | bash -s 2>&1
env_file="$SB/none.env"
botstatus_dropin="$SB/dropin/bot-status.conf"
player_dropin="$SB/none2.conf"
access_env="$SB/none-access.env"
uid=996
gid=996
$build
build_env_content "pi.tail1234.ts.net"
EOF
)"
if echo "$out" | grep -qx 'DASHBOARD_BOT_STATUS_URL=http://127.0.0.1:3199/status'; then
  pass "stage 23 copies the URL from the units drop-in"
else
  fail "stage 23 from drop-in: $out"
fi

# 10. a silent daemon
new_pi unit
touch "$FAKE_DOCKER_SWITCHES/dockerdown"
out="$(run_stage)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'Docker daemon does not answer' && [ -z "$(bot_line)" ] && [ -z "$(env_url)" ] && [ -z "$(changes)" ]; then
  pass "a silent Docker daemon is refused as unknown, nothing written"
else
  fail "daemon down (exit $rc): $out"
fi

[ "$fails" -eq 0 ] && echo "ALL SCENARIOS OK" || exit 1
