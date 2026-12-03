#!/usr/bin/env bash
# Pi helper scripts/pi/remote/set-dashboard-access.sh on a CUT-OVER Pi (D-153): the stack runs as containers, so the new settings reach
# the dashboard through compose (the access file as env_file, the allowed hosts through deploy/pi/.env), and the dashboard container is
# RECREATED (a restart would keep the old values). The real helper and the real lib.sh run against the shared fake docker (bin/fake-docker,
# container state as files) and stand-ins for systemctl, id, chown and curl, all inside a sandbox folder under /tmp, so this also runs in
# Git Bash and changes nothing outside /tmp:
#   REPO=$PWD bash scripts/pi/container-test/set-dashboard-access-stack-scenarios.sh
# The last line is ALL SCENARIOS OK when every one passed. Scenarios:
#   1 a first run: the access file, the hosts in deploy/pi/.env, ONLY the dashboard container recreated, once; foundry, bridge and
#     gm-browser untouched; no unit started; the GM token never printed (no terminal here)
#   2 the same run again keeps the token and the values, recreates nothing else
#   3 --rotate-token makes a new token and recreates the dashboard container with it
#   4 players online (a quiet refusal) writes nothing: the file, .env and the containers stay as they were
#   5 refusals before any write: a compose.yml that does not read dashboard-access.env, a missing deploy/pi/.env
#   6 a stopped dashboard container is brought up through compose (and needs no quiet check)
#   7 a silent Docker daemon is refused as unknown, nothing written
#   8 the units path (no container of the project): the unit is restarted, no compose call, deploy/pi/.env untouched
set -uo pipefail
. "$(dirname "${BASH_SOURCE[0]:-/nonexistent}")/lib.sh" || { echo "REFUSED: container-test/lib.sh not found"; exit 98; }

REPO="${REPO:-/repo}"
H="$REPO/scripts/pi/container-test"
HELPER="$REPO/scripts/pi/remote/set-dashboard-access.sh"
LIB="$REPO/scripts/pi/remote/lib.sh"
LIBSTACK="$(dirname "$LIB")/lib-stack.sh" # the Compose helpers, piped after lib.sh (pi-lib-split)

root="$(mktemp -d)"
trap 'rm -rf "${root:?}"' EXIT
n=0

host=cogm.example.org
ts=pi.tail1234.ts.net
aud=0123456789abcdef0123456789abcdef0123456789abcdef
args=(--team team --aud "$aud" --emails gm@example.org --host "$host" --ts-name "$ts")

new_pi() { # MODE: containers (default) or units
  local mode="${1:-containers}" s
  SB="$root/pi.$((++n))"
  BIN="$SB/bin"
  ETC="$SB/etc"
  APP="$SB/app/deploy/pi"
  UNITS="$SB/units"
  export FAKE_DOCKER_DIR="$SB/dk" FAKE_DOCKER_CALLS="$SB/calls"
  export FAKE_DOCKER_SWITCHES="$SB/switches"
  mkdir -p "$FAKE_DOCKER_SWITCHES" "$BIN" "$ETC" "$APP" "$UNITS" "$FAKE_DOCKER_DIR/c" "$SB/tool"
  : >"$FAKE_DOCKER_CALLS"
  : >"$FAKE_DOCKER_DIR/events"
  cp "$H/bin/fake-docker" "$BIN/docker"
  echo 'services: {}  # the dashboard reads dashboard-access.env' >"$APP/compose.yml"
  echo 'dashboard-access.env' >>"$APP/compose.yml"
  printf 'FOUNDRY_UID=996\nDASHBOARD_ALLOWED_HOSTS=%s\nOTHER_SWITCH=keep\n' "$ts" >"$APP/.env"
  printf '[Service]\nEnvironmentFile=-%s/dashboard-access.env\nExecStart=/bin/true\n' "$ETC" >"$UNITS/foundry-ai-tool-dashboard.service"
  if [ "$mode" = containers ]; then
    for s in foundry bridge dashboard gm-browser; do
      echo running >"$FAKE_DOCKER_DIR/c/$s"
      echo "NODE_ENV=production" >"$FAKE_DOCKER_DIR/env-$s"
    done
    echo "$ETC/dashboard-access.env" >"$FAKE_DOCKER_DIR/files-dashboard"
    echo DASHBOARD_ALLOWED_HOSTS >"$FAKE_DOCKER_DIR/passes-dashboard"
    echo "DASHBOARD_ALLOWED_HOSTS=$ts" >>"$FAKE_DOCKER_DIR/env-dashboard"
  fi
  cp "$HELPER" "$SB/set-dashboard-access.sh"
  {
    cat "$LIB" "$LIBSTACK"
    printf '%s\n' "TOOL_ETC=\"$ETC\"" "TOOL_CHECKOUT=\"$SB/app\"" 'sleep() { :; }' 'require_root() { :; }' 'warn_dashboard_split() { :; }' \
      "if [ \"$mode\" = containers ]; then have_systemd() { return 1; }; else have_systemd() { return 0; }; fi" \
      "if [ -f \"$SB/quiet-refuse\" ]; then require_quiet() { die \"players are online: \$1 is refused\"; }; else require_quiet() { :; }; fi" \
      "require_quiet_if_active() { [ -f \"$SB/unit-active\" ] || return 0; require_quiet \"\$2\"; }"
  } >"$SB/lib.sh"
  # The helper wants lib-stack.sh beside it; its functions are already in the combined lib.sh above, so this one is empty.
  echo '# stand-in: the Compose helpers are in lib.sh above' >"$SB/lib-stack.sh"
  write_stubs
}

write_stubs() {
  cat >"$BIN/systemctl" <<EOF
#!/usr/bin/env bash
echo "systemctl \$*" >>"$SB/calls"
case "\$1" in
  restart) touch "$SB/unit-active" ;;
  is-active) [ -f "$SB/unit-active" ] && exit 0; exit 3 ;;
  is-enabled) echo disabled; exit 1 ;;
esac
exit 0
EOF
  cat >"$BIN/id" <<'EOF'
#!/usr/bin/env bash
case "${1:-}" in
  -u) echo 0 ;;
  foundry) exit 0 ;;
  *) exec /usr/bin/id "$@" ;;
esac
EOF
  printf '#!/usr/bin/env bash\nexit 0\n' >"$BIN/chown"
  cat >"$BIN/curl" <<EOF
#!/usr/bin/env bash
D="$FAKE_DOCKER_DIR"
ETC="$ETC"
EOF
  cat >>"$BIN/curl" <<'EOF'
# the dashboard: an unlisted Host gets 421, a listed one 200. Containers: the hosts the container was created with; units: the access file.
host="" url="${*: -1}"
while [ $# -gt 0 ]; do
  if [ "$1" = -H ]; then case "$2" in Host:*) host="${2#Host: }" ;; esac; shift; fi
  shift
done
if [ -f "$D/env-dashboard" ]; then
  [ -f "$D/c/dashboard" ] && [ "$(cat "$D/c/dashboard")" = running ] || { echo 000; exit 7; }
  hosts="$(sed -n 's/^DASHBOARD_ALLOWED_HOSTS=//p' "$D/env-dashboard" | tail -n 1)"
else
  hosts="$(sed -n 's/^DASHBOARD_ALLOWED_HOSTS=//p' "$ETC/dashboard-access.env" 2>/dev/null | tail -n 1)"
fi
case ",$hosts,127.0.0.1,localhost," in *",$host,"*) echo 200 ;; *) echo 421 ;; esac
EOF
  chmod +x "$BIN"/*
}

run_helper() { # extra args after --; env assignments first: run_helper VAR=value ...
  (
    cd "$SB" || exit 99
    export PATH="$BIN:$PATH" UNIT_DIR="$UNITS"
    for kv in "$@"; do export "${kv?}"; done
    bash "$SB/set-dashboard-access.sh" "${args[@]}" $EXTRA_ARGS 2>&1 </dev/null
  )
}
EXTRA_ARGS=""
events() { cat "$FAKE_DOCKER_DIR/events"; }
count() { grep -c -- "$1" "$FAKE_DOCKER_DIR/events" || true; }
cenv() { sed -n "s/^$2=//p" "$FAKE_DOCKER_DIR/env-$1" | tail -n 1; }
access() { sed -n "s/^$1=//p" "$ETC/dashboard-access.env" | tail -n 1; }
env_hosts() { sed -n 's/^DASHBOARD_ALLOWED_HOSTS=//p' "$APP/.env" | tail -n 1; }
others_untouched() { ! events | grep -qE ' (foundry|bridge|gm-browser)$'; }
no_unit_starts() { ! grep -qE '^systemctl (start|restart|enable|try-restart|daemon-reload)' "$SB/calls"; }

# 1. a first run
new_pi
out="$(run_helper)"; rc=$?
tok="$(access GM_DASHBOARD_TOKEN)"
if [ "$rc" -eq 0 ] && [ "$(access CF_ACCESS_AUD)" = "$aud" ] && [ "$(access DASHBOARD_ALLOWED_HOSTS)" = "$ts,$host" ] && [ "${#tok}" -ge 30 ] &&
  [ "$(env_hosts)" = "$ts,$host" ] && grep -qx 'OTHER_SWITCH=keep' "$APP/.env"; then
  pass "the access file is written and deploy/pi/.env gets the allowed hosts (the container reads that one); other lines stay"
else
  fail "run 1 (exit $rc): $out"
fi
if [ "$(count '^recreate dashboard$')" = 1 ] && others_untouched && no_unit_starts && [ "$(cenv dashboard DASHBOARD_ALLOWED_HOSTS)" = "$ts,$host" ] &&
  [ "$(cenv dashboard GM_DASHBOARD_TOKEN)" = "$tok" ] && echo "$out" | grep -q 'the dashboard answers to' &&
  ! printf '%s' "$out" | grep -qF "$tok"; then
  pass "only the dashboard container was recreated, once, with the new values; no unit started; the token is not in the output"
else
  fail "recreate: events $(events | tr '\n' ';'); out: $out"
fi

# 2. the same again
: >"$FAKE_DOCKER_DIR/events"
before="$(cat "$ETC/dashboard-access.env")$(cat "$APP/.env")"
out="$(run_helper)"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(cat "$ETC/dashboard-access.env")$(cat "$APP/.env")" = "$before" ] && [ "$(count '^recreate dashboard$')" = 0 ] && others_untouched; then
  pass "a rerun with the same values keeps the token and the files, and touches no other container"
else
  fail "rerun (exit $rc): events $(events | tr '\n' ';'); $out"
fi

# 3. rotate
: >"$FAKE_DOCKER_DIR/events"
EXTRA_ARGS="--rotate-token"
out="$(run_helper)"; rc=$?
EXTRA_ARGS=""
if [ "$rc" -eq 0 ] && [ "$(access GM_DASHBOARD_TOKEN)" != "$tok" ] && [ "$(count '^recreate dashboard$')" = 1 ] && others_untouched &&
  [ "$(cenv dashboard GM_DASHBOARD_TOKEN)" = "$(access GM_DASHBOARD_TOKEN)" ]; then
  pass "--rotate-token makes a new token and the dashboard container is recreated with it"
else
  fail "rotate (exit $rc): events $(events | tr '\n' ';'); $out"
fi

# 4. players online
new_pi
touch "$SB/quiet-refuse"
echo "x" >"$SB/unit-active"
envbefore="$(cat "$APP/.env")"
out="$(run_helper)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'players are online' && [ ! -f "$ETC/dashboard-access.env" ] && [ "$(cat "$APP/.env")" = "$envbefore" ] && [ -z "$(events)" ]; then
  pass "a quiet refusal writes nothing and touches no container"
else
  fail "quiet refusal (exit $rc): $out"
fi

# 5. refusals before any write
new_pi
echo 'services: {}' >"$APP/compose.yml"
out="$(run_helper)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'does not read dashboard-access.env' && [ ! -f "$ETC/dashboard-access.env" ] && [ -z "$(events)" ]; then
  pass "a compose.yml that does not read dashboard-access.env is refused before anything is written"
else
  fail "old compose.yml (exit $rc): $out"
fi
new_pi
rm -f "$APP/.env"
out="$(run_helper)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q '.env is missing' && [ ! -f "$ETC/dashboard-access.env" ]; then
  pass "a missing deploy/pi/.env is refused (stage 23 has not run)"
else
  fail "no .env (exit $rc): $out"
fi

# 6. a stopped dashboard container
new_pi
touch "$SB/quiet-refuse"
echo exited >"$FAKE_DOCKER_DIR/c/dashboard"
out="$(run_helper)"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(cat "$FAKE_DOCKER_DIR/c/dashboard")" = running ] && [ "$(cenv dashboard GM_DASHBOARD_TOKEN)" = "$(access GM_DASHBOARD_TOKEN)" ] && others_untouched; then
  pass "a stopped dashboard container is brought up with the new values, with no quiet check (no one to drop)"
else
  fail "stopped (exit $rc): events $(events | tr '\n' ';'); $out"
fi

# 7. a silent daemon
new_pi
touch "$FAKE_DOCKER_SWITCHES/dockerdown"
out="$(run_helper)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'unknown' && [ ! -f "$ETC/dashboard-access.env" ]; then
  pass "a silent Docker daemon is refused as unknown, nothing written"
else
  fail "daemon down (exit $rc): $out"
fi

# 7b. stage 30 ran before: its player host stays in the access file and in deploy/pi/.env
new_pi
printf 'FOUNDRY_AI_PLAYER_CONNECTOR=on\n' >"$ETC/player-connector.env"
printf 'player-ai.example.org\n' >"$ETC/player-connector.hosts"
out="$(run_helper)"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(env_hosts)" = "$ts,$host,player-ai.example.org" ] && [ "$(access DASHBOARD_ALLOWED_HOSTS)" = "$ts,$host,player-ai.example.org" ] &&
  [ "$(cenv dashboard DASHBOARD_ALLOWED_HOSTS)" = "$ts,$host,player-ai.example.org" ]; then
  pass "the player hosts stage 30 added stay in the access file and in deploy/pi/.env"
else
  fail "player hosts (exit $rc): .env '$(env_hosts)', access '$(access DASHBOARD_ALLOWED_HOSTS)'; $out"
fi

# 8. the units path
new_pi units
out="$(run_helper)"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(access DASHBOARD_ALLOWED_HOSTS)" = "$ts,$host" ] && grep -q '^systemctl restart foundry-ai-tool-dashboard.service' "$SB/calls" &&
  ! grep -qE '^docker (compose|restart|stop|start)' "$FAKE_DOCKER_CALLS" && [ "$(env_hosts)" = "$ts" ] && echo "$out" | grep -q 'the dashboard answers to'; then
  pass "on units: the unit is restarted, no compose call, deploy/pi/.env untouched"
else
  fail "units run (exit $rc): $out"
fi

# 9. compose did not pick up the changed access file: the container does not have the token or the AUD, and the helper says so
new_pi
rm -f "$FAKE_DOCKER_DIR/files-dashboard" # the container is created without the access file's lines
out="$(run_helper)"; rc=$?
tok="$(access GM_DASHBOARD_TOKEN)"
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'does not have the new CF_ACCESS_TEAM_DOMAIN' && echo "$out" | grep -q 'does not show the link again' && ! printf '%s' "$out" | grep -qF "$tok"; then
  pass "a container that did not pick up the access file fails the readback, without printing the token"
else
  fail "access file not picked up (exit $rc): $out"
fi

[ "$fails" -eq 0 ] && echo "ALL SCENARIOS OK" || exit 1
