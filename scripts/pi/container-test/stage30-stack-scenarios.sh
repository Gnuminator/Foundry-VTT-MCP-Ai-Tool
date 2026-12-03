#!/usr/bin/env bash
# Pi stage 30 (scripts/pi/remote/30-player-connector.sh, the player connector) on a CUT-OVER Pi (D-153): the stack runs as containers,
# so the table, the switch file and the allowed hosts reach the bridge and the dashboard through compose, not through systemd drop-ins.
# The real lib.sh and the real stage run against the shared fake docker (bin/fake-docker, container state as files) and stand-ins for
# systemctl, id, install, chown, stat and curl, all inside a sandbox folder under /tmp, so this also runs in Git Bash and changes
# nothing outside /tmp:
#   REPO=$PWD bash scripts/pi/container-test/stage30-stack-scenarios.sh
# The last line is ALL SCENARIOS OK when every one passed. The units side (drop-ins, a real table check on ARM64) is
# stage30-scenarios.sh; scenario 10 here also runs the units path once with no containers. Scenarios:
#   1 a real run: the table, its copy in the data folder, the switch file, the hosts in deploy/pi/.env and the access file; ONLY the
#     bridge and the dashboard container recreated, once; foundry and gm-browser untouched; no unit started; no secret printed
#   2 the same run again changes and recreates nothing
#   3 a container made before compose.yml read the env file (the live Pi of 2026-12-01) is recreated, alone, with nothing else changed
#   4 a compose.yml that does not read player-connector.env, a FOUNDRY_UID that is not the foundry user, no .env: refused, nothing written
#   5 a quiet refusal (players online) writes nothing: no copy, .env as it was, no container touched
#   6 CHECK passes after a run and fails when the copy differs, a container lacks the switch, or the hosts are missing from .env
#   7 DRY_RUN changes nothing and says what it would do
#   8 UNDO: env file, copy and player hosts gone (access file and .env), only the two containers recreated, the table in /etc kept;
#     a second UNDO changes nothing
#   9 a stopped dashboard container is started through compose; a stack with no container for the bridge creates it
#   10 the units path (no container of the project): drop-ins written, the env file points at the /etc table, no container call
set -uo pipefail
. "$(dirname "${BASH_SOURCE[0]:-/nonexistent}")/lib.sh" || { echo "REFUSED: container-test/lib.sh not found"; exit 98; }

REPO="${REPO:-/repo}"
H="$REPO/scripts/pi/container-test"
STAGE="${STAGE:-$REPO/scripts/pi/remote/30-player-connector.sh}"
LIB="$REPO/scripts/pi/remote/lib.sh"
LIBSTACK="$(dirname "$LIB")/lib-stack.sh" # the Compose helpers, piped after lib.sh (pi-lib-split)

root="$(mktemp -d)"
trap 'rm -rf "${root:?}"' EXIT
n=0
REAL_NODE="$(command -v node || true)"
[ -n "$REAL_NODE" ] || { echo "FAIL: node is needed for the table check"; exit 1; }

host=player-ai.example.org
aud=0123456789abcdef0123456789abcdef0123456789abcdef
secrets=(SECRETone1111111111 SECRETtwo2222222222 SECRETthree33333333 SECRETfour444444444)
cids=(cid1.access cid2.access cid3.access cid4.access)
uids=(aaaaaaaaaaaaaaa1 aaaaaaaaaaaaaaa2 aaaaaaaaaaaaaaa3 aaaaaaaaaaaaaaa4)

new_pi() { # MODE: containers (default) or units. A Pi with the table waiting at $SB/new.json
  local mode="${1:-containers}" s
  SB="$root/pi.$((++n))"
  BIN="$SB/bin"
  ETC="$SB/etc"
  DATA="$SB/data"
  APP="$SB/app/deploy/pi"
  UNITS="$SB/units"
  export FAKE_DOCKER_DIR="$SB/dk" FAKE_DOCKER_CALLS="$SB/calls" FAKE_DOCKER_SWITCHES="$SB/switches"
  mkdir -p "$FAKE_DOCKER_SWITCHES" "$BIN" "$ETC" "$DATA" "$APP" "$UNITS" "$FAKE_DOCKER_DIR/c" "$SB/node/bin"
  : >"$FAKE_DOCKER_CALLS"
  : >"$FAKE_DOCKER_DIR/events"
  cp "$H/bin/fake-docker" "$BIN/docker"
  printf '%s\n' '#!/bin/sh' "exec \"$REAL_NODE\" \"\$@\"" >"$SB/node/bin/node"
  chmod +x "$SB/node/bin/node"
  echo 'services: {}  # the bridge and the dashboard read player-connector.env' >"$APP/compose.yml"
  printf 'FOUNDRY_UID=996\nDASHBOARD_ALLOWED_HOSTS=pi.tail1234.ts.net\nOTHER_SWITCH=keep\n' >"$APP/.env"
  cat >"$ETC/dashboard-access.env" <<EOF
CF_ACCESS_TEAM_DOMAIN=team.cloudflareaccess.com
CF_ACCESS_AUD=${aud}
GM_EMAILS=gm@example.org
DASHBOARD_ALLOWED_HOSTS=pi.tail1234.ts.net,cogm.example.org
GM_DASHBOARD_TOKEN=GMTOKENabcdef012345
EOF
  for s in dashboard bridge; do UNITS_UNIT="foundry-ai-tool-$s.service"; printf '[Service]\nUser=foundry\nExecStart=/bin/true\n' >"$UNITS/$UNITS_UNIT"; done
  if [ "$mode" = containers ]; then
    for s in foundry bridge dashboard gm-browser; do
      echo running >"$FAKE_DOCKER_DIR/c/$s"
      echo "NODE_ENV=production" >"$FAKE_DOCKER_DIR/env-$s"
    done
    # what compose.yml reads: the env files of the bridge and of the dashboard; the dashboard's .env name is DASHBOARD_ALLOWED_HOSTS only
    echo "$ETC/player-connector.env" >"$FAKE_DOCKER_DIR/files-bridge"
    printf '%s\n' "$ETC/dashboard-access.env" "$ETC/player-connector.env" >"$FAKE_DOCKER_DIR/files-dashboard"
    echo FOUNDRY_NOPE >"$FAKE_DOCKER_DIR/passes-bridge"
    echo DASHBOARD_ALLOWED_HOSTS >"$FAKE_DOCKER_DIR/passes-dashboard"
    echo "DASHBOARD_ALLOWED_HOSTS=pi.tail1234.ts.net" >>"$FAKE_DOCKER_DIR/env-dashboard"
  fi
  table
  printf '%s\n' "TOOL_ETC=\"$ETC\"" "TOOL_DATA=\"$DATA\"" "TOOL_CHECKOUT=\"$SB/app\"" "NODE_DIR=\"$SB/node\"" 'sleep() { :; }' \
    'control_port_check() { return 0; }' \
    'have_systemd() { return 1; }' \
    "if [ -f \"$SB/quiet-refuse\" ]; then require_quiet() { die \"players are online: \$1 is refused\"; }; else require_quiet() { :; }; fi" \
    >"$SB/override.sh"
  write_stubs
}

# table [endpoint]: a four player table at $SB/new.json
table() {
  local endpoint="${1:-https://$host/mcp/player}"
  cat >"$SB/new.json" <<EOF
{ "endpoint": "$endpoint", "audience": "$aud", "players": [
  { "clientId": "${cids[0]}", "clientSecret": "${secrets[0]}", "userId": "${uids[0]}" },
  { "clientId": "${cids[1]}", "clientSecret": "${secrets[1]}", "userId": "${uids[1]}" },
  { "clientId": "${cids[2]}", "clientSecret": "${secrets[2]}", "userId": "${uids[2]}" },
  { "clientId": "${cids[3]}", "clientSecret": "${secrets[3]}", "userId": "${uids[3]}" } ] }
EOF
  chmod 0600 "$SB/new.json"
}

write_stubs() {
  cat >"$BIN/systemctl" <<EOF
#!/usr/bin/env bash
echo "systemctl \$*" >>"$SB/calls"
# docker.service is enabled: a silent daemon is "unknown", never "no containers" (docker_cannot_return)
[ "\${1:-}" = is-enabled ] && { echo enabled; exit 0; }
exit 3
EOF
  cat >"$BIN/id" <<'EOF'
#!/usr/bin/env bash
case "${1:-}" in
  -u) if [ -n "${2:-}" ]; then echo "${FAKE_FOUNDRY_UID:-996}"; else echo 0; fi ;;
  foundry) exit 0 ;;
  *) exec /usr/bin/id "$@" ;;
esac
EOF
  cat >"$BIN/install" <<'EOF'
#!/usr/bin/env bash
# only `install -d [-m MODE] [-o USER] [-g GROUP] DIR...` is used here; the owner and mode mean nothing in the sandbox
while [ $# -gt 0 ]; do
  case "$1" in -d) ;; -m | -o | -g) shift ;; *) mkdir -p "$1" ;; esac
  shift
done
EOF
  printf '#!/usr/bin/env bash\nexit 0\n' >"$BIN/chown"
  # runuser -u USER -- CMD...: just the command (the sandbox has no foundry user; foundry_copy_file runs through it)
  printf '%s\n' '#!/usr/bin/env bash' 'while [ "${1:-}" != -- ] && [ $# -gt 0 ]; do shift; done' 'shift' 'exec "$@"' >"$BIN/runuser"
  chmod +x "$BIN/runuser"
  cat >"$BIN/stat" <<'EOF'
#!/usr/bin/env bash
# the mode and owner of the sandbox mean nothing (no foundry user): `stat -c '%a %U'` says what a good install has
if [ "${1:-}" = -c ] && [ "${2:-}" = '%a %U' ]; then echo "600 foundry"; exit 0; fi
exec /usr/bin/stat "$@"
EOF
  cat >"$BIN/curl" <<EOF
#!/usr/bin/env bash
D="$FAKE_DOCKER_DIR"
EOF
  cat >>"$BIN/curl" <<'EOF'
# the dashboard container: /mcp/player answers 401 for a listed host when it has the switch, 404 without it; an unlisted name 421
host="" url="${*: -1}"
while [ $# -gt 0 ]; do
  if [ "$1" = -H ]; then case "$2" in Host:*) host="${2#Host: }" ;; esac; shift; fi
  shift
done
[ -f "$D/c/dashboard" ] && [ "$(cat "$D/c/dashboard")" = running ] || { echo 000; exit 7; }
hosts="$(sed -n 's/^DASHBOARD_ALLOWED_HOSTS=//p' "$D/env-dashboard" | tail -n 1)"
case ",$hosts,127.0.0.1,localhost," in *",$host,"*) ;; *) echo 421; exit 0 ;; esac
case "$url" in
  */mcp/player) if grep -qx 'FOUNDRY_AI_PLAYER_CONNECTOR=on' "$D/env-dashboard"; then echo 401; else echo 404; fi ;;
  *) echo 200 ;;
esac
EOF
  chmod +x "$BIN"/*
}

run_stage() { # env assignments first: run_stage VAR=value ...
  (
    cd "$SB" || exit 99
    export PATH="$BIN:$PATH"
    export SRC_FILE="$SB/new.json" REMOTE_SRC_FILE="$SB/none.json" UNIT_DIR="$UNITS" NO_SNAPSHOT=1
    for kv in "$@"; do export "${kv?}"; done
    cat "$LIB" "$LIBSTACK" "$SB/override.sh" "$STAGE" | bash -s 2>&1
  )
}
events() { cat "$FAKE_DOCKER_DIR/events"; }
changes() { events | grep -v '^exec ' || true; } # the checks exec into the containers to read the table: that is no change
count() { grep -c -- "$1" "$FAKE_DOCKER_DIR/events" || true; }
cenv() { sed -n "s/^$2=//p" "$FAKE_DOCKER_DIR/env-$1" | tail -n 1; }
envf="" # set per Pi below
others_untouched() { ! events | grep -qE ' (foundry|gm-browser)$'; }
no_unit_starts() { ! grep -qE '^systemctl (start|restart|enable|try-restart|daemon-reload)' "$SB/calls"; }
no_secret() { ! printf '%s' "$1" | grep -qE 'SECRET(one|two|three|four)|cid[1-4]\.access'; }
cfg() { echo "$ETC/player-connector.json"; }
copy() { echo "$DATA/player-connector/player-connector.json"; }
env_hosts() { sed -n 's/^DASHBOARD_ALLOWED_HOSTS=//p' "$APP/.env" | tail -n 1; }
acc_hosts() { sed -n 's/^DASHBOARD_ALLOWED_HOSTS=//p' "$ETC/dashboard-access.env" | tail -n 1; }

# 1. a real run
new_pi
out="$(run_stage)"; rc=$?
if [ "$rc" -eq 0 ] && cmp -s "$(cfg)" "$(copy)" && [ -f "$(cfg)" ] && [ ! -f "$SB/new.json" ] && no_secret "$out" &&
  [ "$(cat "$ETC/player-connector.env")" = "$(printf '%s\n' '# Written by scripts/pi/remote/30-player-connector.sh (the player connector, D-136). Read by the bridge and the dashboard.' 'FOUNDRY_AI_PLAYER_CONNECTOR=on' "FOUNDRY_AI_PLAYER_CONNECTOR_CONFIG=$(copy)")" ]; then
  pass "the table is installed, the containers' copy matches it, the switch file points at the copy, no secret is printed"
else
  fail "run 1 (exit $rc): $out"
fi
if [ "$(env_hosts)" = "pi.tail1234.ts.net,cogm.example.org,$host" ] && [ "$(acc_hosts)" = "pi.tail1234.ts.net,cogm.example.org,$host" ] &&
  grep -qx 'OTHER_SWITCH=keep' "$APP/.env"; then
  pass "the player host is in the access file and in deploy/pi/.env (the dashboard container reads that one); other lines stay"
else
  fail "hosts: .env '$(env_hosts)', access '$(acc_hosts)'"
fi
if [ "$(count '^recreate bridge$')" = 1 ] && [ "$(count '^recreate dashboard$')" = 1 ] && others_untouched && no_unit_starts &&
  [ "$(cenv dashboard FOUNDRY_AI_PLAYER_CONNECTOR)" = on ] && [ "$(cenv bridge FOUNDRY_AI_PLAYER_CONNECTOR_CONFIG)" = "$(copy)" ] &&
  echo "$out" | grep -q '/mcp/player with no token: 401' && echo "$out" | grep -q 'an unlisted name: 421'; then
  pass "only the bridge and the dashboard container were recreated, once, with the switch; the checks give 401 and 421"
else
  fail "recreate: events $(events | tr '\n' ';'); out: $out"
fi
chk="$out"

# 2. the same again
: >"$FAKE_DOCKER_CALLS"
: >"$FAKE_DOCKER_DIR/events"
table
before="$(cat "$APP/.env")$(cat "$(copy)")"
out="$(run_stage)"; rc=$?
if [ "$rc" -eq 0 ] && [ -z "$(changes)" ] && [ "$(cat "$APP/.env")$(cat "$(copy)")" = "$before" ] && ! grep -qE '^docker (compose|restart|stop|start)' "$FAKE_DOCKER_CALLS"; then
  pass "a rerun with the same table changes and recreates nothing"
else
  fail "rerun (exit $rc): events $(events | tr '\n' ';'); calls $(cat "$FAKE_DOCKER_CALLS"); $out"
fi

# 2b. an unrelated key written to the shared .env (stage 24 MODE=bot does) makes no restart
sleep 1
echo 'COMPOSE_PROFILES=discord-bot' >>"$APP/.env"
: >"$FAKE_DOCKER_DIR/events"
table
out="$(run_stage)"; rc=$?
if [ "$rc" -eq 0 ] && [ -z "$(changes)" ]; then
  pass "an unrelated change in deploy/pi/.env recreates nothing"
else
  fail "unrelated .env key (exit $rc): events $(events | tr '\n' ';'); $out"
fi

# 3. the live Pi of 2026-12-01: the files are in place, the containers were made before compose.yml read them
new_pi
run_stage >/dev/null
: >"$FAKE_DOCKER_DIR/events"
echo "NODE_ENV=production" >"$FAKE_DOCKER_DIR/env-bridge" # the container has nothing
table
out="$(run_stage)"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(count '^recreate bridge$')" = 1 ] && [ "$(count '^recreate dashboard$')" = 0 ] && others_untouched &&
  [ "$(cenv bridge FOUNDRY_AI_PLAYER_CONNECTOR)" = on ]; then
  pass "a container without the switch is recreated, alone, though no file changed"
else
  fail "stale bridge (exit $rc): events $(events | tr '\n' ';'); $out"
fi

# 4. refusals before any write
new_pi
echo 'services: {}' >"$APP/compose.yml"
out="$(run_stage)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'does not read player-connector.env' && [ ! -f "$(cfg)" ] && [ ! -f "$ETC/player-connector.env" ] && [ -f "$SB/new.json" ] && [ -z "$(events)" ]; then
  pass "a compose.yml that does not read player-connector.env is refused before anything is written"
else
  fail "old compose.yml (exit $rc): $out"
fi
new_pi
out="$(run_stage FAKE_FOUNDRY_UID=1001)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'FOUNDRY_UID in .* is not the id of foundry' && [ ! -f "$(cfg)" ] && [ -z "$(events)" ]; then
  pass "a FOUNDRY_UID that is not the foundry user is refused (the containers could not read the table)"
else
  fail "uid mismatch (exit $rc): $out"
fi
new_pi
rm -f "$APP/.env"
out="$(run_stage)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q '.env is missing' && [ ! -f "$(cfg)" ]; then
  pass "a missing deploy/pi/.env is refused (stage 23 has not run)"
else
  fail "no .env (exit $rc): $out"
fi

# 5. a quiet refusal writes nothing
new_pi
touch "$SB/quiet-refuse"
envbefore="$(cat "$APP/.env")"
out="$(run_stage)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'players are online' && [ ! -f "$(cfg)" ] && [ ! -f "$(copy)" ] && [ ! -f "$ETC/player-connector.env" ] &&
  [ "$(cat "$APP/.env")" = "$envbefore" ] && [ -z "$(events)" ] && [ -f "$SB/new.json" ]; then
  pass "a quiet refusal leaves the table source, the files, .env and the containers as they were"
else
  fail "quiet refusal (exit $rc): $out"
fi
rm -f "$SB/quiet-refuse"
out="$(run_stage)"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(count '^recreate dashboard$')" = 1 ]; then pass "the rerun after the refusal installs and recreates"; else fail "rerun after refusal (exit $rc): $out"; fi

# 6. CHECK
out="$(run_stage CHECK=1)"; rc=$?
if [ "$rc" -eq 0 ] && echo "$out" | grep -q 'stage 30 check: ok' && echo "$out" | grep -q 'the dashboard container can read the table' && no_secret "$out"; then
  pass "CHECK passes after a run on Compose and prints no secret"
else
  fail "check (exit $rc): $out"
fi
echo '{"tampered":true}' >"$(copy)"
out="$(run_stage CHECK=1)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q "differs from"; then pass "CHECK fails when the containers' copy differs from the table"; else fail "check, copy differs (exit $rc): $out"; fi
cp "$(cfg)" "$(copy)"
echo "NODE_ENV=production" >"$FAKE_DOCKER_DIR/env-dashboard"
echo "DASHBOARD_ALLOWED_HOSTS=pi.tail1234.ts.net,cogm.example.org,$host" >>"$FAKE_DOCKER_DIR/env-dashboard"
out="$(run_stage CHECK=1)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'dashboard container does not have the connector settings'; then pass "CHECK fails when a container lacks the switch"; else fail "check, no switch (exit $rc): $out"; fi
run_stage >/dev/null
printf 'FOUNDRY_UID=996\nDASHBOARD_ALLOWED_HOSTS=pi.tail1234.ts.net\n' >"$APP/.env"
out="$(run_stage CHECK=1)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'is not in DASHBOARD_ALLOWED_HOSTS of'; then pass "CHECK fails when deploy/pi/.env lacks the player host"; else fail "check, .env hosts (exit $rc): $out"; fi

# 7. DRY_RUN
new_pi
envbefore="$(cat "$APP/.env")"
out="$(run_stage DRY_RUN=1)"; rc=$?
if [ "$rc" -eq 0 ] && echo "$out" | grep -q 'recreate the bridge and the dashboard container' && echo "$out" | grep -q "copy the table to" && no_secret "$out" &&
  [ ! -f "$(cfg)" ] && [ ! -f "$(copy)" ] && [ ! -f "$ETC/player-connector.env" ] && [ "$(cat "$APP/.env")" = "$envbefore" ] && [ -z "$(events)" ] && [ -f "$SB/new.json" ]; then
  pass "DRY_RUN says what it would do and changes nothing"
else
  fail "dry run (exit $rc): $out"
fi

# 8. UNDO
new_pi
run_stage >/dev/null
: >"$FAKE_DOCKER_DIR/events"
out="$(run_stage UNDO=1)"; rc=$?
if [ "$rc" -eq 0 ] && [ ! -f "$ETC/player-connector.env" ] && [ ! -f "$(copy)" ] && [ -f "$(cfg)" ] &&
  [ "$(env_hosts)" = "pi.tail1234.ts.net,cogm.example.org" ] && [ "$(acc_hosts)" = "pi.tail1234.ts.net,cogm.example.org" ] &&
  [ "$(count '^recreate bridge$')" = 1 ] && [ "$(count '^recreate dashboard$')" = 1 ] && others_untouched &&
  [ -z "$(cenv dashboard FOUNDRY_AI_PLAYER_CONNECTOR)" ] && [ -z "$(cenv bridge FOUNDRY_AI_PLAYER_CONNECTOR)" ] && no_unit_starts; then
  pass "UNDO removes the switch file, the copy and the player host, recreates the two containers, keeps the table"
else
  fail "undo (exit $rc): events $(events | tr '\n' ';'); .env $(env_hosts); access $(acc_hosts); $out"
fi
: >"$FAKE_DOCKER_DIR/events"
out="$(run_stage UNDO=1)"; rc=$?
if [ "$rc" -eq 0 ] && [ -z "$(events)" ]; then pass "a second UNDO recreates nothing"; else fail "second undo (exit $rc): events $(events | tr '\n' ';'); $out"; fi

# 9. a stopped dashboard and a missing bridge container
new_pi
echo exited >"$FAKE_DOCKER_DIR/c/dashboard"
rm -f "$FAKE_DOCKER_DIR/c/bridge"
out="$(run_stage)"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(cat "$FAKE_DOCKER_DIR/c/dashboard")" = running ] && [ "$(cat "$FAKE_DOCKER_DIR/c/bridge")" = running ] &&
  [ "$(cenv dashboard FOUNDRY_AI_PLAYER_CONNECTOR)" = on ] && [ "$(cenv bridge FOUNDRY_AI_PLAYER_CONNECTOR)" = on ] && others_untouched; then
  pass "a stopped dashboard container is brought up with the switch, a missing bridge container is created"
else
  fail "stopped/missing (exit $rc): events $(events | tr '\n' ';'); $out"
fi

# 10. the units path
new_pi units
out="$(run_stage)"; rc=$?
if [ "$rc" -eq 0 ] && [ ! -d "$DATA/player-connector" ] && grep -q "FOUNDRY_AI_PLAYER_CONNECTOR_CONFIG=$ETC/player-connector.json" "$ETC/player-connector.env" &&
  grep -qx "EnvironmentFile=-$ETC/player-connector.env" "$UNITS/foundry-ai-tool-dashboard.service.d/player-connector.conf" &&
  grep -qx "EnvironmentFile=-$ETC/player-connector.env" "$UNITS/foundry-ai-tool-bridge.service.d/player-connector.conf" &&
  ! grep -qE '^docker (compose|restart|stop|start)' "$FAKE_DOCKER_CALLS" && [ "$(env_hosts)" = "pi.tail1234.ts.net" ] && echo "$(acc_hosts)" | grep -q "$host"; then
  pass "on units: drop-ins on both units, the env file points at the /etc table, no copy, no container call, .env untouched"
else
  fail "units run (exit $rc): $out"
fi
out="$(run_stage UNDO=1)"; rc=$?
if [ "$rc" -eq 0 ] && [ ! -f "$UNITS/foundry-ai-tool-dashboard.service.d/player-connector.conf" ] && [ ! -f "$ETC/player-connector.env" ] && [ -f "$(cfg)" ]; then
  pass "on units UNDO removes the drop-ins and the env file and keeps the table"
else
  fail "units undo (exit $rc): $out"
fi

# 11. a silent daemon
new_pi
touch "$FAKE_DOCKER_SWITCHES/dockerdown"
out="$(run_stage)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'Docker daemon does not answer' && [ ! -f "$(cfg)" ] && [ ! -f "$ETC/player-connector.env" ] && [ -f "$SB/new.json" ]; then
  pass "a silent Docker daemon is refused as unknown, nothing written"
else
  fail "daemon down (exit $rc): $out"
fi

[ "$fails" -eq 0 ] && echo "ALL SCENARIOS OK" || exit 1
