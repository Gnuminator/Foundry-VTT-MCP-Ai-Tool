#!/usr/bin/env bash
# The Discord bot stages (8 recorder, 26 game server, set-discord-token) on a Pi where the BOT RUNS AS A CONTAINER (stage 24 MODE=bot,
# D-153), plus the units path unchanged. The real lib.sh and the real stage scripts run against the shared fake docker
# (bin/fake-docker, container state as files) and stand-ins for systemctl, journalctl, id, install, chown and Node, all inside a sandbox
# folder under /tmp, so this also runs in Git Bash and changes nothing outside /tmp:
#   REPO=$PWD bash scripts/pi/container-test/bot-stack-scenarios.sh
# The last line is ALL SCENARIOS OK when every one passed. The bot's login lines are written into the fake container log with a time
# one hour ahead (a recreate in the fake does not write them), and a scenario without them is a bot that never logs in. Scenarios:
#   1 set-discord-token on the container: the token is written, the container is recreated (nothing else), the login line is shown,
#     the token is never printed, the bot unit is never started, enabled or restarted
#   2 a bot that never logs in: set-discord-token dies after the wait and says where to look
#   3 a recording in progress: refused before the file is written (the old token stays)
#   4 stage 26 DRY_RUN on the container changes nothing; a real run sets the four lines, saves the old file, recreates the container once
#     and shows the /record line; the unit is never touched
#   5 a rerun changes nothing (no recreate); CHECK=1 passes, and fails once the file has settings the container was not created with
#   6 stage 26 with the lines already right but a container older than the file (a cut-off run): the rerun recreates it
#   7 stage 8 on the container: the folders and the settings file are kept, the unit file is written but never enabled or started, the
#     container's login is read back
#   8 a Docker daemon that does not answer refuses all three, nothing changed
#   9 the units path (no container): set-discord-token enables and starts the unit and runs no compose
set -uo pipefail
. "$(dirname "${BASH_SOURCE[0]:-/nonexistent}")/lib.sh" || { echo "REFUSED: container-test/lib.sh not found"; exit 98; }

REPO="${REPO:-/repo}"
H="$REPO/scripts/pi/container-test"
LIB="$REPO/scripts/pi/remote/lib.sh"
LIBSTACK="$(dirname "$LIB")/lib-stack.sh" # the Compose helpers, piped after lib.sh (pi-lib-split)
S26="$REPO/scripts/pi/remote/26-discord-game-server.sh"
S8="$REPO/scripts/pi/remote/8-recorder.sh"
SET="$REPO/scripts/pi/remote/set-discord-token.sh"

root="$(mktemp -d)"
trap 'rm -rf "${root:?}"' EXIT
n=0
REAL_NODE="$(command -v node || true)"
[ -n "$REAL_NODE" ] || { echo "FAIL: node is needed (the stage 8 smoke test imports through it)"; exit 1; }

old_token="OLDtoken.0123456789abcdefghijklmnopqrstuvwxyz.ABCDEFGHIJKLMNOPQRSTUVWX"
new_token="NEWtoken.9876543210zyxwvutsrqponmlkjihgfedcba.ZYXWVUTSRQPONMLKJIHGFEDC"
guild=1432040202687348856
old_guild=1554950241315459143
botu=foundry-ai-tool-discord-bot.service
future=$(($(date +%s) + 3600))

# new_pi [units]: a cut-over Pi with the bot as a container (the default), or a Pi on units (the bot unit only)
new_pi() {
  local w
  SB="$root/pi.$((++n))"
  BIN="$SB/bin"
  export FAKE_DOCKER_DIR="$SB/dk" FAKE_DOCKER_CALLS="$SB/calls" FAKE_DOCKER_SWITCHES="$SB/t"
  ETC="$SB/etc"
  TOOL="$SB/tool"
  DATA="$SB/data"
  UNITDIR="$SB/systemd"
  ENVF="$ETC/discord-bot.env"
  mkdir -p "$BIN" "$SB/t" "$SB/state" "$SB/node/bin" "$ETC" "$FAKE_DOCKER_DIR/c" "$DATA" "$UNITDIR" "$TOOL/app/deploy/pi" \
    "$TOOL/app/packages/discord-bot/dist" "$TOOL/app/packages/discord-bot/deploy" "$TOOL/discord-bot/dist" \
    "$TOOL/discord-bot/node_modules/@snazzah/davey" "$TOOL/discord-bot/node_modules/discord.js"
  : >"$SB/calls"
  : >"$FAKE_DOCKER_DIR/events"
  printf '%s\n' "# the recorder bot's settings" "DISCORD_TOKEN=$old_token" "DISCORD_GUILD_ID=$old_guild" "FOUNDRY_AI_PLAYER_PAGE_URL=\"https://example.test/player\"" "FVTT_SESSIONS_DIR=$DATA/recordings" >"$ENVF"
  echo "unit file" >"$TOOL/app/packages/discord-bot/deploy/$botu"
  echo "# example" >"$TOOL/app/packages/discord-bot/deploy/discord-bot.env.example"
  echo "x" >"$TOOL/app/packages/discord-bot/dist/cli.js"
  echo "x" >"$TOOL/discord-bot/dist/cli.js"
  echo build1 >"$TOOL/app/.tool-ref"
  echo build1 >"$TOOL/discord-bot/.tool-ref"
  for w in @snazzah/davey discord.js; do
    printf '{"name":"%s","main":"index.js"}' "$w" >"$TOOL/discord-bot/node_modules/$w/package.json"
    echo "" >"$TOOL/discord-bot/node_modules/$w/index.js"
  done
  if [ "${1:-}" != units ]; then
    echo "COMPOSE_PROFILES=discord-bot" >"$TOOL/app/deploy/pi/.env"
    for w in foundry bridge dashboard gm-browser; do
      echo running >"$FAKE_DOCKER_DIR/c/$w"
      echo "NODE_ENV=production" >"$FAKE_DOCKER_DIR/env-$w"
    done
    echo running >"$FAKE_DOCKER_DIR/c/discord-bot"
    echo "$ENVF" >"$FAKE_DOCKER_DIR/files-discord-bot"
    bot_env_now >"$FAKE_DOCKER_DIR/env-discord-bot"
    echo "$(($(date +%s) - 100))" >"$FAKE_DOCKER_DIR/started-discord-bot"
    echo "$((($(date +%s) - 100) * 1000000000))" >"$FAKE_DOCKER_DIR/gen-discord-bot"
    touch -d "@$(($(date +%s) - 200))" "$ENVF"
    : >"$FAKE_DOCKER_DIR/log-discord-bot"
  fi
  cp "$H/bin/fake-docker" "$BIN/docker"
  printf '%s\n' '#!/bin/sh' "exec \"$REAL_NODE\" \"\$@\"" >"$SB/node/bin/node"
  chmod +x "$SB/node/bin/node"
  printf '%s\n' "TOOL_DIR=\"$TOOL\"" "TOOL_ETC=\"$ETC\"" "TOOL_DATA=\"$DATA\"" "NODE_DIR=\"$SB/node\"" \
    'sleep() { :; }' 'have_systemd() { return 0; }' 'require_arm64() { :; }' >"$SB/override.sh"
  # the stages write the unit file under /etc/systemd/system: the sandbox gets its own folder
  sed -e "s#/etc/systemd/system#$UNITDIR#g" "$S8" >"$SB/stage8.sh"
  sed -e "s#/etc/systemd/system#$UNITDIR#g" "$S26" >"$SB/stage26.sh"
  sed -e "s#/etc/systemd/system#$UNITDIR#g" "$SET" >"$SB/set-token.sh"
  write_stubs
}

# bot_env_now: what the container would be created with right now: the env file's lines, then the .env lines (the fake's own rule)
bot_env_now() {
  grep -E '^[A-Za-z_][A-Za-z0-9_]*=' "$ENVF" || true
  grep -E '^[A-Za-z_][A-Za-z0-9_]*=' "$TOOL/app/deploy/pi/.env" 2>/dev/null || true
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
  start | restart) touch "$S/active-$2" ;;
  enable) touch "$S/enabled-$2" ;;
  show) echo "" ;;
  is-enabled) [ -f "$S/enabled-$2" ] && echo enabled || echo disabled ;;
esac
exit 0
EOF
  # the unit's log: the bot's two lines, as a unit prints them
  cat >"$BIN/journalctl" <<'EOF'
#!/usr/bin/env bash
echo "Logged in as Bot#0001"
echo "Registered /record in server 1432040202687348856"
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
  cat >"$BIN/install" <<'EOF'
#!/usr/bin/env bash
a=()
d=0
while [ $# -gt 0 ]; do
  case "$1" in -d) d=1 ;; -m | -o | -g) shift ;; *) a+=("$1") ;; esac
  shift
done
if [ "$d" = 1 ]; then mkdir -p "${a[@]}"; else cp "${a[0]}" "${a[1]}"; fi
EOF
  chmod +x "$BIN"/*
}

run() { # run SCRIPT [VAR=value ...]: the lib, the sandbox overrides and the stage on one stdin, as the user runs a stage
  local script="$1" kv
  shift
  (
    cd "$SB" || exit 99
    export PATH="$BIN:$PATH"
    export NO_SNAPSHOT=1 BOT_LOGIN_WAIT=2 WAIT_SECONDS=2
    for kv in "$@"; do export "${kv?}"; done
    cat "$LIB" "$LIBSTACK" "$SB/override.sh" "$script" | bash -s -- no-log 2>&1
  )
}
events() { tr '\n' ';' <"$FAKE_DOCKER_DIR/events"; }
bot_login_seeded() { printf '%s Logged in as Bot#0001\n%s Registered /record in server %s\n' "$future" "$future" "${1:-$guild}" >>"$FAKE_DOCKER_DIR/log-discord-bot"; }
no_unit_change() { ! grep -qE "^systemctl (start|restart|try-restart|enable).*discord-bot" "$SB/calls"; }
no_compose() { ! grep -q '^docker compose' "$SB/calls"; }
only_bot_recreated() { [ "$(events)" = "recreate discord-bot;" ]; }
token_now() { sed -n 's/^DISCORD_TOKEN=//p' "$ENVF"; }
no_token_in() { ! printf '%s' "$1" | grep -qF -e "$old_token" -e "$new_token"; }

# 1. set-discord-token on the container
new_pi
bot_login_seeded
out="$(run "$SB/set-token.sh" TOKEN_IN="$new_token" GUILD_IN="$guild")"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(token_now)" = "$new_token" ] && only_bot_recreated && no_unit_change && no_token_in "$out" &&
  echo "$out" | grep -q 'Logged in as Bot#0001' && echo "$out" | grep -q 'Registered /record in server'; then
  pass "set-discord-token on the container: token written, only the bot container recreated, login line shown, the unit never touched, no token printed"
else
  fail "set-discord-token on the container (exit $rc, token $([ "$(token_now)" = "$new_token" ] && echo new || echo old), events $(events)): $out"
fi

# 2. the bot never logs in
new_pi
out="$(run "$SB/set-token.sh" TOKEN_IN="$new_token")"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'did not log in to Discord' && echo "$out" | grep -q 'MODE=bot-back' && no_unit_change && no_token_in "$out"; then
  pass "a bot that never logs in: the stage dies with where to look, the unit stays off"
else
  fail "no login (exit $rc): $out"
fi

# 3. a recording in progress
new_pi
mkdir -p "$DATA/recordings/s1/raw"
echo x >"$DATA/recordings/s1/raw/a.ogg"
out="$(run "$SB/set-token.sh" TOKEN_IN="$new_token")"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'recording is in progress' && [ "$(token_now)" = "$old_token" ] && [ -z "$(events)" ] && no_unit_change; then
  pass "a recording in progress: refused before the file is written, the container untouched"
else
  fail "recording (exit $rc, events $(events)): $out"
fi

# 4. stage 26: dry run, then a real run
new_pi
bot_login_seeded
out="$(run "$SB/stage26.sh" DRY_RUN=1)"; rc=$?
if [ "$rc" -eq 0 ] && echo "$out" | grep -q 'dry run: would set' && [ -z "$(events)" ] && no_compose && no_unit_change && [ "$(sed -n 's/^DISCORD_GUILD_ID=//p' "$ENVF")" = "$old_guild" ]; then
  pass "stage 26 dry run on the container: nothing changed, no compose"
else
  fail "26 dry run (exit $rc): $out"
fi
out="$(run "$SB/stage26.sh")"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(sed -n 's/^DISCORD_GUILD_ID=//p' "$ENVF")" = "$guild" ] && [ -f "$ENVF.before-game-server" ] && only_bot_recreated && no_unit_change &&
  [ "$(token_now)" = "$old_token" ] && no_token_in "$out" && echo "$out" | grep -q "Registered /record in server $guild" && echo "$out" | grep -q 'the bot answers /record on the game server'; then
  pass "stage 26 on the container: lines set, old file saved, the container recreated once, the /record line seen, the token untouched and not printed"
else
  fail "26 real run (exit $rc, events $(events)): $out"
fi

# 5. a rerun and CHECK=1
: >"$FAKE_DOCKER_DIR/events"
out="$(run "$SB/stage26.sh")"; rc=$?
if [ "$rc" -eq 0 ] && echo "$out" | grep -q 'the lines are already right' && [ -z "$(events)" ] && no_unit_change; then
  pass "a rerun on the container changes nothing and recreates nothing"
else
  fail "26 rerun (exit $rc, events $(events)): $out"
fi
out="$(run "$SB/stage26.sh" CHECK=1)"; rc=$?
if [ "$rc" -eq 0 ] && echo "$out" | grep -q 'the bot container running' && echo "$out" | grep -q 'the bot is on the game server'; then
  pass "CHECK=1 on the container passes"
else
  fail "26 check (exit $rc): $out"
fi
echo "EXTRA_SETTING=1" >>"$ENVF"
# the file is newer than the container (created a long time ago)
touch -d "@$(($(date +%s) - 500))" "$ENVF"
echo "$((($(date +%s) - 1000) * 1000000000))" >"$FAKE_DOCKER_DIR/gen-discord-bot"
out="$(run "$SB/stage26.sh" CHECK=1)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'older settings'; then
  pass "CHECK=1 fails when the file has settings the container was not created with"
else
  fail "26 check stale (exit $rc): $out"
fi

# 6. lines right, container older than the file: the rerun recreates it
: >"$FAKE_DOCKER_DIR/events"
bot_login_seeded
out="$(run "$SB/stage26.sh")"; rc=$?
if [ "$rc" -eq 0 ] && only_bot_recreated && no_unit_change && echo "$out" | grep -q 'the settings file needs no change'; then
  pass "lines right but the container older than the file: the rerun recreates only the bot container"
else
  fail "26 stale rerun (exit $rc, events $(events)): $out"
fi

# 6b. compose sees no change (a restart does not read the file): never "done" over old settings
new_pi
bot_login_seeded
rm -f "$FAKE_DOCKER_DIR/files-discord-bot"
cat "$TOOL/app/deploy/pi/.env" >"$FAKE_DOCKER_DIR/env-discord-bot" # compose now sees no difference
out="$(run "$SB/set-token.sh" TOKEN_IN="$new_token")"; rc=$?
if [ "$rc" -eq 0 ] && echo "$out" | grep -q 'recreating the bot container by force' && grep -q '^recreate discord-bot' "$FAKE_DOCKER_DIR/events" && no_unit_change && no_token_in "$out"; then
  pass "a recreate that compose does not do (same values): the stage forces one and succeeds"
else
  fail "no recreate (exit $rc): $out"
fi

# 6d. the creation time is an RFC 3339 string (what a real docker prints) and still reads right
: >"$FAKE_DOCKER_DIR/events"
: >"$FAKE_DOCKER_DIR/rfc3339"
out="$(run "$SB/set-token.sh" TOKEN_IN="$new_token")"; rc=$?
if [ "$rc" -eq 0 ] && no_unit_change && no_token_in "$out"; then
  pass "an RFC 3339 creation time is read"
else
  fail "rfc3339 (exit $rc): $out"
fi

# 6e. a creation time that cannot be read is never "fresh": the stage dies instead of reporting the new token
: >"$FAKE_DOCKER_DIR/rfc3339-bad"
out="$(run "$SB/set-token.sh" TOKEN_IN="$new_token")"; rc=$?
rm -f "$FAKE_DOCKER_DIR/rfc3339" "$FAKE_DOCKER_DIR/rfc3339-bad"
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'creation time cannot be read' && ! echo "$out" | grep -q 'runs on the new token' && no_unit_change && no_token_in "$out"; then
  pass "an unreadable creation time: the stage dies"
else
  fail "unreadable created (exit $rc): $out"
fi

# 6c. a unit next to the container is refused by all three stages
for stage in set-token stage26 stage8; do
  new_pi
  touch "$SB/state/active-$botu"
  out="$(run "$SB/$stage.sh" TOKEN_IN="$new_token")"; rc=$?
  if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'next to the bot container' && [ "$(token_now)" = "$old_token" ] && [ -z "$(events)" ]; then
    pass "$stage with the bot unit running next to the container: refused, nothing changed"
  else
    fail "$stage mixed (exit $rc): $out"
  fi
done

# 7. stage 8 on the container
new_pi
bot_login_seeded
out="$(run "$SB/stage8.sh")"; rc=$?
if [ "$rc" -eq 0 ] && no_unit_change && no_compose && [ -z "$(events)" ] && [ -f "$UNITDIR/$botu" ] && [ -d "$DATA/recordings" ] && [ "$(token_now)" = "$old_token" ] &&
  echo "$out" | grep -q 'the bot runs as a container: the unit is left off' && echo "$out" | grep -q 'the bot container is logged in to Discord' && no_token_in "$out"; then
  pass "stage 8 on the container: folders and settings kept, the unit file written and never enabled or started, the container's login read back"
else
  fail "stage 8 on the container (exit $rc): $out"
fi
new_pi
out="$(run "$SB/stage8.sh")"; rc=$?
if [ "$rc" -eq 0 ] && no_unit_change && echo "$out" | grep -q 'the bot container runs but has not logged in yet'; then
  pass "stage 8 on a container that has not logged in: a warning, the unit still off"
else
  fail "stage 8 no login (exit $rc): $out"
fi

# 8. a Docker daemon that does not answer
for stage in set-token stage26 stage8; do
  new_pi
  touch "$SB/t/dockerdown" "$SB/state/active-docker.service"
  out="$(run "$SB/$stage.sh" TOKEN_IN="$new_token")"; rc=$?
  if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'daemon does not answer' && [ "$(token_now)" = "$old_token" ] && [ ! -e "$ENVF.before-game-server" ] && no_unit_change; then
    pass "$stage with a silent Docker daemon: refused, nothing changed"
  else
    fail "$stage silent daemon (exit $rc): $out"
  fi
done

# 9. the units path: no container
new_pi units
echo "unit file" >"$UNITDIR/$botu"
out="$(run "$SB/set-token.sh" TOKEN_IN="$new_token")"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(token_now)" = "$new_token" ] && grep -q "^systemctl enable $botu" "$SB/calls" && grep -q "^systemctl start $botu" "$SB/calls" && no_compose && no_token_in "$out" &&
  echo "$out" | grep -q 'Logged in as Bot#0001'; then
  pass "the units path (no container): the token is written and the unit enabled and started, no compose"
else
  fail "units path (exit $rc): $out"
fi

if [ "$fails" -eq 0 ]; then echo "ALL SCENARIOS OK"; else echo "$fails scenario check(s) FAILED"; exit 1; fi
