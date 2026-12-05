#!/usr/bin/env bash
# Pi stage 12 (scripts/pi/remote/12-tunnel.sh, the Cloudflare tunnel) on a CUT-OVER Pi (D-153): the stack runs as containers, so the
# Foundry restart for the public hostname is docker stop and docker start on the existing container, while cloudflared stays a host
# unit. The real lib.sh and the real stage run against the shared fake docker (bin/fake-docker, container state as files) and stand-ins
# for systemctl, id, runuser, curl, gpg, ss and cloudflared, all inside a sandbox folder under /tmp (the stage text gets the sandbox's
# paths for the apt key, the apt source and the unit folder), so this also runs in Git Bash and changes nothing outside /tmp:
#   REPO=$PWD bash scripts/pi/container-test/stage12-stack-scenarios.sh
# The last line is ALL SCENARIOS OK when every one passed. The units side (the GM password refusal, the unit text) is gm-passwords.test.mjs.
# Scenarios:
#   1 a real run with FOUNDRY_PUBLIC_HOST: options.json changed, ONLY the Foundry container stopped and started (once each), the
#     cloudflared unit written and enabled, no systemctl call on a stack unit, the token never printed
#   2 the same run again changes nothing and stops nothing
#   3 no FOUNDRY_PUBLIC_HOST: options.json and the containers untouched
#   4 a quiet refusal (players online) before any write: options.json as it was, no container touched
#   5 the Foundry container cannot be stopped: the run fails, options.json is as it was, nothing was edited
#   6 Foundry does not stay up on the new options: the run fails, options.json is put back and Foundry started again
#   7 a world with a GM without a password: refused, nothing written, no container touched
#   8 the bridge control port does not answer: the warning names docker logs, not journalctl
#   9 a Docker daemon that does not answer is refused, nothing changed
#   10 the tunnel as a container (stage 24 MODE=tunnel): the stage keeps its refusals and the apt install, writes, enables and starts no
#      unit (no unit file, no systemctl on the cloudflared unit), touches no container, and its check reads the container's health and /ready
#   11 the same Pi with a tunnel container that is not healthy: a warning that names docker logs, the run still ends
#   12 the tunnel container and the cloudflared unit active next to each other: refused, nothing changed
#   13 a cut-off MODE=tunnel (its record, no container): refused, nothing changed
#   14 the tunnel container with no usable token file: a warning, nothing started
#   15 the GM password refusal still comes first with the tunnel container
set -uo pipefail
. "$(dirname "${BASH_SOURCE[0]:-/nonexistent}")/lib.sh" || { echo "REFUSED: container-test/lib.sh not found"; exit 98; }

REPO="${REPO:-/repo}"
H="$REPO/scripts/pi/container-test"
STAGE="${STAGE:-$REPO/scripts/pi/remote/12-tunnel.sh}"
LIB="$REPO/scripts/pi/remote/lib.sh"
LIBSTACK="$(dirname "$LIB")/lib-stack.sh" # the Compose helpers, piped after lib.sh (pi-lib-split)

root="$(mktemp -d)"
trap 'rm -rf "${root:?}"' EXIT
n=0
REAL_NODE="$(command -v node || true)"
[ -n "$REAL_NODE" ] || { echo "FAIL: node is needed to edit options.json"; exit 1; }

PINNED_FPR=CC94B39C77AE7342A68B89628A682D308D4E5E73
HOST=play.example.com
TOKEN="$(printf '%s' '{"a":"acct","t":"tunnel","s":"SECRET-VALUE-1234567890"}' | base64 | tr -d '\n')"
unit=foundry-ai-tool-cloudflared.service

new_pi() { # a cut-over Pi: four running containers, Foundry's options.json without the public name, a valid tunnel token
  local s
  SB="$root/pi.$((++n))"
  BIN="$SB/bin"
  ETC="$SB/etc"
  DATA="$SB/data"
  export FAKE_DOCKER_SWITCHES="$SB" FAKE_DOCKER_DIR="$SB/dk" FAKE_DOCKER_CALLS="$SB/calls"
  mkdir -p "$BIN" "$ETC" "$DATA/Config" "$FAKE_DOCKER_DIR/c" "$SB/node/bin" "$SB/keyrings" "$SB/sources" "$SB/systemd" "$SB/state"
  : >"$FAKE_DOCKER_CALLS"
  : >"$FAKE_DOCKER_DIR/events"
  cp "$H/bin/fake-docker" "$BIN/docker"
  printf '%s\n' '#!/bin/sh' "exec \"$REAL_NODE\" \"\$@\"" >"$SB/node/bin/node"
  chmod +x "$SB/node/bin/node"
  echo '{"hostname":null,"proxySSL":false,"proxyPort":null,"port":30000}' >"$DATA/Config/options.json"
  echo admin-hash >"$DATA/Config/admin.txt"
  printf '%s\n' "$TOKEN" >"$ETC/cloudflared-token"
  : >"$SB/keyrings/cloudflare-main.gpg"
  for s in foundry bridge dashboard gm-browser; do
    echo running >"$FAKE_DOCKER_DIR/c/$s"
    echo "NODE_ENV=production" >"$FAKE_DOCKER_DIR/env-$s"
  done
  printf '%s\n' "TOOL_ETC=\"$ETC\"" "NODE_DIR=\"$SB/node\"" "FOUNDRY_DATA=\"$DATA\"" 'sleep() { :; }' 'have_systemd() { return 0; }' \
    'require_arm64() { :; }' 'apt_install() { :; }' \
    "admin_password_set() { [ -s \"$DATA/Config/admin.txt\" ]; }" \
    "gm_password_check() { [ -f \"$SB/gm-nopassword\" ] && return 3; return 0; }" \
    "control_port_check() { [ -f \"$SB/control-dead\" ] && return 1; return 0; }" \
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
  is-active) [ "${2:-}" = --quiet ] && u="$3" || u="$2"; [ -f "$S/../unit-off" ] && exit 1; [ "$u" = foundry-ai-tool-cloudflared.service ]; exit $? ;; # only the tunnel is a unit
  is-enabled) if [ -f "$S/../unit-off" ] && [ "${2:-}" = foundry-ai-tool-cloudflared.service ]; then echo disabled; else echo enabled; fi ;; # docker.service is enabled: a silent daemon is "unknown", not "cannot come back" (docker_cannot_return)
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
  # runuser -u USER -- COMMAND...: the sandbox runs it as itself
  printf '%s\n' '#!/usr/bin/env bash' 'while [ "${1:-}" != -- ] && [ $# -gt 0 ]; do shift; done' 'shift' 'exec "$@"' >"$BIN/runuser"
  printf '#!/usr/bin/env bash\nexit 0\n' >"$BIN/chown"
  printf '#!/usr/bin/env bash\necho "LISTEN 0 511 127.0.0.1:20241 0.0.0.0:*"\n' >"$BIN/ss"
  # curl: the metrics endpoint is ready, every origin answers
  printf '#!/usr/bin/env bash\ncase "$*" in *ready*) echo %s ;; esac\nexit 0\n' "'{\"status\":200,\"readyConnections\":4}'" >"$BIN/curl"
  printf '#!/usr/bin/env bash\nprintf "tru:\\npub:u:\\nfpr:::::::::%s:\\n"\n' "$PINNED_FPR" >"$BIN/gpg"
  printf '#!/usr/bin/env bash\nexit 0\n' >"$BIN/apt-get"
  printf '#!/usr/bin/env bash\necho "cloudflared version 2026.1.0 (built 2026-01-01)"\n' >"$BIN/cloudflared"
  chmod +x "$BIN"/*
}

run_stage() { # env assignments first: run_stage VAR=value ...
  (
    cd "$SB" || exit 99
    export PATH="$BIN:$PATH"
    export NO_SNAPSHOT=1
    for kv in "$@"; do export "${kv?}"; done
    # the apt key, the apt source and the unit folder are the sandbox's
    sed -e "s#/usr/share/keyrings#$SB/keyrings#g" -e "s#/etc/apt/sources.list.d#$SB/sources#g" -e "s#/etc/systemd/system#$SB/systemd#g" "$STAGE" >"$SB/stage.sh"
    cat "$LIB" "$LIBSTACK" "$SB/override.sh" "$SB/stage.sh" | bash -s 2>&1
  )
}
events() { cat "$FAKE_DOCKER_DIR/events"; }
changes() { events | grep -v '^exec ' || true; }
count() { grep -c -- "$1" "$FAKE_DOCKER_DIR/events" || true; }
opts() { "$REAL_NODE" -e 'const o=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));process.stdout.write([o.hostname,o.proxySSL,o.proxyPort].join(" "))' "$DATA/Config/options.json"; }
no_stack_unit_calls() { ! grep -qE '^systemctl (start|stop|restart|try-restart|enable|disable) .*(foundry.service|foundry-ai-tool-(bridge|dashboard|gm-browser).service)' "$SB/calls"; }
no_secret() { ! printf '%s' "$1" | grep -q 'SECRET-VALUE'; }

# 1. a real run with the public name
new_pi
out="$(run_stage FOUNDRY_PUBLIC_HOST=$HOST)"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(opts)" = "$HOST true 443" ] && ls "$DATA"/Config/options.json.before-tunnel.* >/dev/null 2>&1 && no_secret "$out"; then
  pass "options.json has the public name, proxySSL and proxyPort 443; the old file is kept; no secret printed"
else
  fail "run 1 (exit $rc), options $(opts): $out"
fi
if [ "$(count '^stop foundry$')" = 1 ] && [ "$(count '^start foundry$')" = 1 ] && [ -z "$(changes | grep -vE '^(stop|start) foundry$')" ] &&
  [ "$(cat "$FAKE_DOCKER_DIR/c/foundry")" = running ] && no_stack_unit_calls; then
  pass "only the Foundry container was stopped and started, once each; no systemctl call on a stack unit"
else
  fail "containers: events $(events | tr '\n' ';'); calls: $(tr '\n' ';' <"$SB/calls"); out: $out"
fi
if grep -q "^systemctl enable $unit" "$SB/calls" && [ -f "$SB/systemd/$unit" ] && echo "$out" | grep -q "$unit is active"; then
  pass "the cloudflared host unit was written and enabled as before, and the check read it"
else
  fail "cloudflared unit: calls $(tr '\n' ';' <"$SB/calls"); out: $out"
fi

# 2. the same again
: >"$FAKE_DOCKER_DIR/events"
: >"$SB/calls"
out="$(run_stage FOUNDRY_PUBLIC_HOST=$HOST)"; rc=$?
if [ "$rc" -eq 0 ] && [ -z "$(changes)" ] && [ "$(opts)" = "$HOST true 443" ] && ! grep -q "^systemctl restart" "$SB/calls"; then
  pass "a second run changes nothing, stops nothing and restarts nothing"
else
  fail "rerun (exit $rc): events $(events | tr '\n' ';'); calls: $(tr '\n' ';' <"$SB/calls"); out: $out"
fi

# 3. no public name
new_pi
out="$(run_stage)"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(opts)" = " false " ] && [ -z "$(changes)" ] && echo "$out" | grep -q 'FOUNDRY_PUBLIC_HOST not given'; then
  pass "without FOUNDRY_PUBLIC_HOST options.json and the containers are left as they are"
else
  fail "no host (exit $rc), options $(opts): events $(events | tr '\n' ';'); out: $out"
fi

# 4. a quiet refusal
new_pi
: >"$SB/quiet-refuse"
out="$(run_stage FOUNDRY_PUBLIC_HOST=$HOST)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'players are online' && [ "$(opts)" = " false " ] && [ -z "$(changes)" ] &&
  ! ls "$DATA"/Config/options.json.before-tunnel.* >/dev/null 2>&1; then
  pass "players online: refused before any write, options.json as it was, no container touched"
else
  fail "quiet refusal (exit $rc), options $(opts): events $(events | tr '\n' ';'); out: $out"
fi

# 5. Foundry cannot be stopped
new_pi
: >"$FAKE_DOCKER_DIR/stopfail-foundry"
out="$(run_stage FOUNDRY_PUBLIC_HOST=$HOST)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'Foundry could not be stopped' && [ "$(opts)" = " false " ] && [ "$(cat "$FAKE_DOCKER_DIR/c/foundry")" = running ]; then
  pass "a Foundry that cannot be stopped fails the run with options.json as it was and Foundry running"
else
  fail "stop failure (exit $rc), options $(opts): events $(events | tr '\n' ';'); out: $out"
fi

# 6. Foundry does not stay up on the new options
new_pi
: >"$FAKE_DOCKER_DIR/crashloop-foundry"
out="$(run_stage FOUNDRY_PUBLIC_HOST=$HOST)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'did not stay up' && echo "$out" | grep -q 'put back from' && echo "$out" | grep -q 'docker logs' && [ "$(opts)" = " false " ] && [ "$(count '^start foundry$')" = 2 ] && echo "$out" | grep -q 'did NOT come back'; then
  pass "a Foundry that does not stay up fails the run: options.json is put back, Foundry started again, the hint names docker logs"
else
  fail "crash after start (exit $rc), options $(opts): events $(events | tr '\n' ';'); out: $out"
fi

# 7. a GM without a password
new_pi
: >"$SB/gm-nopassword"
out="$(run_stage FOUNDRY_PUBLIC_HOST=$HOST)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'no password' && echo "$out" | grep -q 'Nothing was changed' && [ "$(opts)" = " false " ] && [ -z "$(changes)" ] && [ ! -f "$SB/systemd/$unit" ]; then
  pass "a GM with no password is still refused on the stack: nothing written, no container touched"
else
  fail "gm password refusal (exit $rc): events $(events | tr '\n' ';'); out: $out"
fi

# 8. the bridge control port does not answer
new_pi
: >"$SB/control-dead"
out="$(run_stage)"; rc=$?
if [ "$rc" -eq 0 ] && echo "$out" | grep -q 'does not answer a ping' && echo "$out" | grep -q 'docker logs' && ! echo "$out" | grep -q 'journalctl -u foundry-ai-tool-bridge'; then
  pass "a dead bridge control port is a warning that names docker logs"
else
  fail "control port (exit $rc): $out"
fi

# 9. a Docker daemon that does not answer
new_pi
: >"$SB/dockerdown"
out="$(run_stage FOUNDRY_PUBLIC_HOST=$HOST)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'Docker daemon does not answer' && [ "$(opts)" = " false " ] && [ -z "$(changes)" ] && [ ! -f "$SB/systemd/$unit" ]; then
  pass "a silent Docker daemon is refused before anything is written"
else
  fail "daemon down (exit $rc): $out"
fi

# the tunnel as a container: the cloudflared unit is off, the container runs and is healthy
new_tunnel_pi() {
  new_pi
  : >"$SB/unit-off"
  echo running >"$FAKE_DOCKER_DIR/c/tunnel"
  echo healthy >"$FAKE_DOCKER_DIR/health-tunnel"
}
no_unit_calls() { ! grep -qE '^systemctl (start|stop|restart|try-restart|enable|disable|daemon-reload|reload) .*cloudflared\.service' "$SB/calls"; }
# the helper itself must see a unit call (a check that cannot fail checks nothing)
probe_sb="$(mktemp -d)"
echo "systemctl enable foundry-ai-tool-cloudflared.service" >"$probe_sb/calls"
if SB="$probe_sb" no_unit_calls; then fail "no_unit_calls does not see a unit call"; fi
rm -rf "${probe_sb:?}"

# 10. the tunnel as a container
new_tunnel_pi
out="$(run_stage FOUNDRY_PUBLIC_HOST=$HOST)"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(opts)" = "$HOST true 443" ] && [ ! -f "$SB/systemd/$unit" ] && no_unit_calls && no_secret "$out"; then
  pass "with the tunnel container: no unit file written, no systemctl call on the cloudflared unit, options.json as before, no secret printed"
else
  fail "tunnel container run (exit $rc): calls $(tr '
' ';' <"$SB/calls"); out: $out"
fi
if echo "$out" | grep -q 'the tunnel container is healthy and cloudflared reports a connection' && ! echo "$out" | grep -q "$unit is active" &&
  [ -z "$(changes | grep -vE '^(stop|start) foundry$')" ] && [ "$(cat "$FAKE_DOCKER_DIR/c/tunnel")" = running ]; then
  pass "the check reads the container's health and /ready; the tunnel container is untouched (only Foundry was stopped and started)"
else
  fail "tunnel container check: events $(events | tr '
' ';'); out: $out"
fi
: >"$FAKE_DOCKER_DIR/events"
: >"$SB/calls"
out="$(run_stage FOUNDRY_PUBLIC_HOST=$HOST)"; rc=$?
if [ "$rc" -eq 0 ] && [ -z "$(changes)" ] && no_unit_calls; then pass "a second run with the tunnel container changes nothing"; else fail "tunnel container rerun (exit $rc): $(events | tr '
' ';'); out: $out"; fi

# 11. a tunnel container that is not healthy
new_tunnel_pi
echo unhealthy >"$FAKE_DOCKER_DIR/health-tunnel"
out="$(run_stage TUNNEL_WAIT=2)"; rc=$?
if [ "$rc" -eq 0 ] && echo "$out" | grep -q 'tunnel container is not healthy and connected' && echo "$out" | grep -q 'docker logs' && ! echo "$out" | grep -q 'journalctl -u foundry-ai-tool-cloudflared' && no_unit_calls; then
  pass "an unhealthy tunnel container is a warning that names docker logs, never a unit restart"
else
  fail "unhealthy tunnel (exit $rc): $out"
fi

# 12. the unit active next to the container
new_tunnel_pi
rm -f "$SB/unit-off"
out="$(run_stage FOUNDRY_PUBLIC_HOST=$HOST)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'two connectors on one token' && echo "$out" | grep -q 'Nothing was changed' && [ "$(opts)" = " false " ] && [ -z "$(changes)" ] && [ ! -f "$SB/systemd/$unit" ] && no_unit_calls; then
  pass "the cloudflared unit active next to the tunnel container is refused, nothing changed"
else
  fail "unit next to container (exit $rc): $out"
fi

# 13. a cut-off MODE=tunnel
new_pi
: >"$SB/unit-off"
mkdir -p "$SB/tool"
echo "$unit" >"$SB/tool/compose-tunnel.state"
out="$(run_stage TUNNEL_STATE="$SB/tool/compose-tunnel.state" FOUNDRY_PUBLIC_HOST=$HOST)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'did not finish' && echo "$out" | grep -q 'Nothing was changed' && [ "$(opts)" = " false " ] && [ -z "$(changes)" ] && [ ! -f "$SB/systemd/$unit" ] && no_unit_calls; then
  pass "a cut-off MODE=tunnel (record, no container) is refused: the unit is off on purpose"
else
  fail "cut-off tunnel (exit $rc): $out"
fi

# 14. the tunnel container with no usable token
new_tunnel_pi
echo not-a-token >"$ETC/cloudflared-token"
out="$(run_stage)"; rc=$?
if [ "$rc" -eq 0 ] && echo "$out" | grep -q 'no usable tunnel token' && echo "$out" | grep -q 'cannot connect' && no_unit_calls && [ -z "$(changes)" ]; then
  pass "no usable token with the tunnel container: warnings, nothing started or stopped"
else
  fail "no token with container (exit $rc): $out"
fi

# 15. the GM password refusal comes first
new_tunnel_pi
: >"$SB/gm-nopassword"
out="$(run_stage)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'no password' && [ -z "$(changes)" ] && no_unit_calls; then
  pass "a GM with no password is refused with the tunnel container too"
else
  fail "gm password with container (exit $rc): $out"
fi

if [ "$fails" -eq 0 ]; then echo "ALL SCENARIOS OK"; else echo "$fails SCENARIO(S) FAILED"; exit 1; fi
