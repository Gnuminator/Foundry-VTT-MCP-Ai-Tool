#!/usr/bin/env bash
# Pi helper scripts/pi/remote/set-tunnel-token.sh once the tunnel runs as a CONTAINER (stage 24 MODE=tunnel, D-142): the token goes
# into the same root-only file, then the tunnel container is RECREATED (it reads the file only when it starts) and the cloudflared
# unit is never enabled, started or restarted (two connectors on one token). The real helper and the real lib.sh run against the shared
# fake docker (bin/fake-docker, container state as files) and stand-ins for systemctl, id, chown and curl, all inside a sandbox folder
# under /tmp (the helper's /dev/tty is a file there), so this also runs in Git Bash and changes nothing outside /tmp:
#   REPO=$PWD bash scripts/pi/container-test/set-tunnel-token-stack-scenarios.sh
# The last line is ALL SCENARIOS OK when every one passed. Scenarios:
#   1 a run with the tunnel container: the token file is written (never printed), ONLY the tunnel container is recreated, once, with
#     --force-recreate through compose; no systemctl call on the cloudflared unit; it ends connected
#   2 players online: refused before anything is asked, the token file as it was, no container touched
#   3 the cloudflared unit active next to the container: refused, nothing changed
#   4 a recreated container that does not become healthy: the run fails with a hint that names docker logs
#   5 a cut-off MODE=tunnel (record, no container): refused
#   6 a silent Docker daemon is refused as unknown
#   7 no tunnel container (the unit path, as before): the unit is enabled and restarted, no compose call
#   8 a token that is not a tunnel token: refused, the file as it was
#   9 the lib-stack.sh helper missing beside the script: a clear message, nothing changed
set -uo pipefail
. "$(dirname "${BASH_SOURCE[0]:-/nonexistent}")/lib.sh" || { echo "REFUSED: container-test/lib.sh not found"; exit 98; }

REPO="${REPO:-/repo}"
H="$REPO/scripts/pi/container-test"
HELPER="$REPO/scripts/pi/remote/set-tunnel-token.sh"
LIB="$REPO/scripts/pi/remote/lib.sh"
LIBSTACK="$(dirname "$LIB")/lib-stack.sh" # the Compose helpers, beside the helper (pi-lib-split)

root="$(mktemp -d)"
trap 'rm -rf "${root:?}"' EXIT
n=0
unit=foundry-ai-tool-cloudflared.service
OLD="$(printf '%s' '{"a":"acct","t":"old-tunnel","s":"OLD-SECRET-VALUE-1234567890"}' | base64 | tr -d '\n')"
NEW="$(printf '%s' '{"a":"acct","t":"new-tunnel","s":"NEW-SECRET-VALUE-1234567890"}' | base64 | tr -d '\n')"

new_pi() { # MODE: container (default) or unit
  local mode="${1:-container}" s
  SB="$root/pi.$((++n))"
  BIN="$SB/bin"
  ETC="$SB/etc"
  APP="$SB/app/deploy/pi"
  export FAKE_DOCKER_DIR="$SB/dk" FAKE_DOCKER_CALLS="$SB/calls" FAKE_DOCKER_SWITCHES="$SB/switches"
  mkdir -p "$FAKE_DOCKER_SWITCHES" "$BIN" "$ETC" "$APP" "$FAKE_DOCKER_DIR/c" "$SB/tool" "$SB/units"
  : >"$FAKE_DOCKER_CALLS"
  : >"$FAKE_DOCKER_DIR/events"
  cp "$H/bin/fake-docker" "$BIN/docker"
  echo 'services: {}' >"$APP/compose.yml"
  printf 'FOUNDRY_UID=996\n' >"$APP/.env"
  printf '%s\n' "$OLD" >"$ETC/cloudflared-token"
  : >"$SB/units/$unit"
  for s in foundry bridge dashboard gm-browser; do
    echo running >"$FAKE_DOCKER_DIR/c/$s"
    echo "NODE_ENV=production" >"$FAKE_DOCKER_DIR/env-$s"
  done
  if [ "$mode" = container ]; then
    echo running >"$FAKE_DOCKER_DIR/c/tunnel"
    echo healthy >"$FAKE_DOCKER_DIR/health-tunnel"
  else
    rm -f "$FAKE_DOCKER_DIR"/c/foundry "$FAKE_DOCKER_DIR"/c/bridge "$FAKE_DOCKER_DIR"/c/dashboard "$FAKE_DOCKER_DIR"/c/gm-browser
    touch "$SB/unit-active"
  fi
  # The helper reads the token from /dev/tty; the sandbox copy reads this file instead.
  sed -e "s#/dev/tty#$SB/tty#g" -e "s#/etc/systemd/system#$SB/units#g" -e "s#/run/systemd/system#$SB/units#g" "$HELPER" >"$SB/set-tunnel-token.sh"
  printf '%s\n' "$NEW" >"$SB/tty"
  {
    cat "$LIB"
    printf '%s\n' "TOOL_ETC=\"$ETC\"" "TOOL_DIR=\"$SB/tool\"" "TOOL_CHECKOUT=\"$SB/app\"" 'sleep() { :; }' 'require_root() { :; }' 'have_systemd() { return 0; }' \
      "if [ -f \"$SB/quiet-refuse\" ]; then require_quiet() { die \"players are online: \$1 is refused\"; }; else require_quiet() { :; }; fi" \
      "require_quiet_if_active() { systemctl is-active --quiet \"\$1\" || return 0; require_quiet \"\$2\"; }"
  } >"$SB/lib.sh"
  cp "$LIBSTACK" "$SB/lib-stack.sh"
  write_stubs
}

write_stubs() {
  cat >"$BIN/systemctl" <<EOF
#!/usr/bin/env bash
echo "systemctl \$*" >>"$SB/calls"
case "\$1" in
  enable | restart | start) touch "$SB/unit-active" ;;
  is-active) [ -f "$SB/unit-active" ] && exit 0; exit 3 ;;
  is-enabled)
    # docker.service and docker.socket are enabled: a silent daemon is "unknown", not "cannot come back" (docker_cannot_return)
    case "\${2:-}" in docker.service | docker.socket) echo enabled; exit 0 ;; esac
    if [ -f "$SB/unit-active" ]; then echo enabled; else echo disabled; exit 1; fi ;;
esac
exit 0
EOF
  printf '#!/usr/bin/env bash\ncase "${1:-}" in -u) echo 0 ;; foundry) exit 0 ;; *) exec /usr/bin/id "$@" ;; esac\n' >"$BIN/id"
  printf '#!/usr/bin/env bash\nexit 0\n' >"$BIN/chown"
  # curl: cloudflared's metrics endpoint is ready, every origin answers
  printf '#!/usr/bin/env bash\ncase "$*" in *ready*) echo %s ;; esac\nexit 0\n' "'{\"status\":200,\"readyConnections\":4}'" >"$BIN/curl"
  chmod +x "$BIN"/*
}

run_helper() { # env assignments first: run_helper VAR=value ...
  (
    cd "$SB" || exit 99
    export PATH="$BIN:$PATH"
    for kv in "$@"; do export "${kv?}"; done
    bash "$SB/set-tunnel-token.sh" 2>&1 </dev/null
  )
}
events() { cat "$FAKE_DOCKER_DIR/events"; }
count() { grep -c -- "$1" "$FAKE_DOCKER_DIR/events" || true; }
tokfile() { tr -d '[:space:]' <"$ETC/cloudflared-token"; }
no_unit_calls() { ! grep -qE "^systemctl (start|stop|restart|try-restart|enable|disable|daemon-reload) .*cloudflared" "$SB/calls"; }
no_secret() { ! printf '%s' "$1" | grep -qE 'SECRET-VALUE|'"$NEW"; }
others_untouched() { ! events | grep -qE ' (foundry|bridge|dashboard|gm-browser)$'; }

# 1. a run with the tunnel container
new_pi
out="$(run_helper)"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(tokfile)" = "$NEW" ] && no_secret "$out"; then
  pass "the token file holds the new token and the output never shows it"
else
  fail "run 1 (exit $rc), token file: $(tokfile | cut -c1-20): $out"
fi
if [ "$(count '^recreate tunnel$')" = 1 ] && others_untouched && no_unit_calls && grep -q 'compose.* up -d --no-build --no-deps --force-recreate tunnel' "$SB/calls" &&
  echo "$out" | grep -q 'the tunnel container runs'; then
  pass "only the tunnel container was recreated, once, by force; no systemctl call on the cloudflared unit"
else
  fail "recreate: events $(events | tr '\n' ';'); calls $(tr '\n' ';' <"$SB/calls"); out: $out"
fi

# 2. players online
new_pi
: >"$SB/quiet-refuse"
out="$(run_helper)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'players are online' && [ "$(tokfile)" = "$OLD" ] && [ -z "$(events)" ] && ! echo "$out" | grep -q 'Paste the token'; then
  pass "players online: refused before anything is asked, the token file as it was, no container touched"
else
  fail "quiet refusal (exit $rc): $out"
fi

# 3. the unit active next to the container
new_pi
touch "$SB/unit-active"
out="$(run_helper)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'two connectors on one token' && [ "$(tokfile)" = "$OLD" ] && [ -z "$(events)" ] && no_unit_calls; then
  pass "the cloudflared unit next to the tunnel container is refused, nothing changed"
else
  fail "unit next to container (exit $rc): $out"
fi

# 4. a container that does not become healthy
new_pi
: >"$FAKE_DOCKER_DIR/badhealth-tunnel"
out="$(run_helper TUNNEL_WAIT=2)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'was not healthy and connected' && echo "$out" | grep -q 'docker logs' && ! echo "$out" | grep -q 'journalctl' && no_unit_calls && no_secret "$out"; then
  pass "a tunnel container that does not become healthy fails the run; the hint names docker logs; no unit touched"
else
  fail "unhealthy (exit $rc): $out"
fi

# 5. a cut-off MODE=tunnel
new_pi
rm -f "$FAKE_DOCKER_DIR/c/tunnel"
echo "$unit" >"$SB/tool/compose-tunnel.state"
out="$(run_helper)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'did not finish' && [ "$(tokfile)" = "$OLD" ] && no_unit_calls; then
  pass "a cut-off MODE=tunnel (record, no container) is refused"
else
  fail "cut-off (exit $rc): $out"
fi

# 6. a silent daemon
new_pi
: >"$SB/switches/dockerdown"
out="$(run_helper)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'Docker daemon does not answer' && [ "$(tokfile)" = "$OLD" ] && no_unit_calls; then
  pass "a silent Docker daemon is refused as unknown, nothing changed"
else
  fail "daemon down (exit $rc): $out"
fi

# 7. no tunnel container: the unit path
new_pi unit
out="$(run_helper)"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(tokfile)" = "$NEW" ] && grep -q "^systemctl enable $unit" "$SB/calls" && grep -q "^systemctl restart $unit" "$SB/calls" &&
  ! grep -q '^docker compose' "$SB/calls" && no_secret "$out"; then
  pass "without a tunnel container the unit is enabled and restarted as before and compose is not called"
else
  fail "unit path (exit $rc): calls $(tr '\n' ';' <"$SB/calls"); out: $out"
fi

# 8. not a tunnel token
new_pi
echo "this is not a tunnel token but a long sentence with words in it ok" >"$SB/tty"
out="$(run_helper)"; rc=$?
if [ "$rc" -ne 0 ] && [ "$(tokfile)" = "$OLD" ] && [ -z "$(events)" ] && no_unit_calls; then
  pass "something that is not a tunnel token is refused, the file as it was"
else
  fail "bad token (exit $rc): $out"
fi

# 9. lib-stack.sh missing
new_pi
rm -f "$SB/lib-stack.sh"
out="$(run_helper)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'lib-stack.sh is missing' && [ "$(tokfile)" = "$OLD" ]; then
  pass "without lib-stack.sh beside it the helper says so and changes nothing"
else
  fail "no lib-stack (exit $rc): $out"
fi

if [ "$fails" -eq 0 ]; then echo "ALL SCENARIOS OK"; else echo "$fails SCENARIO(S) FAILED"; exit 1; fi
