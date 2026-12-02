#!/usr/bin/env bash
# gm-script.sh (scripts/pi/remote/gm-script.sh, and the stages 22 and 34 that hand over to it) on a CUT-OVER Pi (D-153): the stack runs
# as containers, so the Assistant GM is the gm-browser container, which gm-script stops (docker stop) and starts again (docker start),
# while the script itself still runs with the host Chromium in a transient systemd-run unit (stand-in: the journal record and the dry-run
# marker are the same as on units). The real lib.sh and the real stages run against the shared fake docker (bin/fake-docker, container
# state as files) and stand-ins for systemctl, systemd-run, journalctl, logger, curl, id and Node, all inside a sandbox folder under
# /tmp, so this also runs in Git Bash and changes nothing outside /tmp (the stages' /root/ paths are redirected into the sandbox):
#   REPO=$PWD bash scripts/pi/container-test/gm-script-stack-scenarios.sh
# The last line is ALL SCENARIOS OK when every one passed. The units side is scripts/pi/assistant-gm.test.mjs.
# Scenarios:
#   1 a dry run, then the real run of the same file: the gm-browser container is stopped while the script runs and started again after
#     it, the other three containers are never touched, nothing is recreated, no unit is started or stopped, the marker and the journal
#     record are written; a real run without a passed dry run stops nothing
#   2 a script that fails: the container is started again and the stage exits 1; so is the run cut off by a dropped ssh (HUP)
#   3 an Assistant GM container that was not running is not started afterwards; a stack without one runs the script
#   4 a stop that does not take (the container stays up): the script is not run; a silent Docker daemon, a unit running next to the
#     containers: refused, nothing stopped, nothing run
#   5 stage 22 (MODE=check, trim dry run and APPLY=1, baseline dry run) and stage 34 (scale dry run and APPLY=1) hand over to it
set -uo pipefail
. "$(dirname "${BASH_SOURCE[0]:-/nonexistent}")/lib.sh" || { echo "REFUSED: container-test/lib.sh not found"; exit 98; }

REPO="${REPO:-/repo}"
H="$REPO/scripts/pi/container-test"
R="$REPO/scripts/pi/remote"
LIB="$R/lib.sh"
LIBSTACK="$(dirname "$LIB")/lib-stack.sh" # the Compose helpers, piped after lib.sh (pi-lib-split)

root="$(mktemp -d)"
trap 'rm -rf "${root:?}"' EXIT
n=0
REAL_NODE="$(command -v node || true)"
[ -n "$REAL_NODE" ] || { echo "FAIL: node is needed for the status reads"; exit 1; }
SHA="$(printf 'return 1;\n' | sha256sum | cut -c1-12)"

new_pi() { # a cut-over Pi: four running containers, the host driver and env file, a script to run
  local s
  SB="$root/pi.$((++n))"
  BIN="$SB/bin"
  mkdir -p "$BIN" "$SB/dk/c" "$SB/node/bin" "$SB/tool/gm-browser" "$SB/etc" "$SB/data" "$SB/foundry/Data/worlds" "$SB/root" "$SB/state"
  export FAKE_DOCKER_DIR="$SB/dk" FAKE_DOCKER_CALLS="$SB/calls"
  : >"$FAKE_DOCKER_CALLS"
  : >"$FAKE_DOCKER_DIR/events"
  # The shared fake reads its switches from /tmp (dockerdown, stopfail, gm-nojoin, restart-hook), where another test running at
  # the same time (or another session's) can set or clear them: FAKE_DOCKER_SWITCHES points it at this sandbox's own folder.
  mkdir -p "$SB/tmp"
  export FAKE_DOCKER_SWITCHES="$SB/tmp"
  cp "$H/bin/fake-docker" "$BIN/docker"
  printf '%s\n' '#!/bin/sh' "exec \"$REAL_NODE\" \"\$@\"" >"$SB/node/bin/node"
  chmod +x "$SB/node/bin/node"
  echo '// stand-in' >"$SB/tool/gm-browser/assistant-gm.mjs"
  echo 'GM_USER=Gamemaster' >"$SB/etc/assistant-gm.env"
  printf 'return 1;\n' >"$SB/root/script.js"
  for s in foundry bridge dashboard gm-browser; do echo running >"$FAKE_DOCKER_DIR/c/$s"; done
  printf '%s\n' "TOOL_ETC=\"$SB/etc\"" "TOOL_DIR=\"$SB/tool\"" "TOOL_DATA=\"$SB/data\"" "FOUNDRY_DATA=\"$SB/foundry\"" "NODE_DIR=\"$SB/node\"" \
    'sleep() { :; }' 'require_root() { :; }' 'require_arm64() { :; }' 'have_systemd() { return 0; }' 'require_quiet() { :; }' \
    >"$SB/override.sh"
  write_stubs
}

write_stubs() {
  # systemctl: no stack unit runs (a test makes one run with active-<unit>); everything is logged
  cat >"$BIN/systemctl" <<EOF
#!/usr/bin/env bash
echo "systemctl \$*" >>"$SB/unitcalls"
S="$SB/state"
EOF
  cat >>"$BIN/systemctl" <<'EOF'
case "$1" in
  is-active) [ "${2:-}" = --quiet ] && u="$3" || u="$2"; [ -f "$S/active-$u" ]; exit $? ;;
  # docker.service and docker.socket are enabled, so a silent daemon is "unknown" and refuses (docker_cannot_return says no),
  # whatever pgrep and containerd-shim do on the host this runs on
  is-enabled) echo enabled; exit 0 ;;
esac
exit 0
EOF
  # systemd-run: the script's transient unit. It records what the gm-browser container was doing while the script ran, and acts
  # on the switches: run-exit (the script's exit code), run-hup (the ssh drops during the run)
  cat >"$BIN/systemd-run" <<EOF
#!/usr/bin/env bash
echo "systemd-run \$*" >>"$SB/runs"
cat "$SB/dk/c/gm-browser" >>"$SB/gm-state-at-run" 2>/dev/null || echo none >>"$SB/gm-state-at-run"
[ ! -f "$SB/run-hup" ] || kill -HUP \$PPID
sleep 1
exit "\$(cat "$SB/run-exit" 2>/dev/null || echo 0)"
EOF
  cat >"$BIN/journalctl" <<EOF
#!/usr/bin/env bash
case " \$* " in *" -t "*) cat "$SB/journal" 2>/dev/null ;; esac
exit 0
EOF
  printf '#!/usr/bin/env bash\necho "${@: -1}" >>"%s/journal"\n' "$SB" >"$BIN/logger"
  printf '#!/usr/bin/env bash\ncat "%s/status" 2>/dev/null\n' "$SB" >"$BIN/curl"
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
  printf '{"active":true,"world":"curse-of-strahd","users":0}' >"$SB/status"
}

# run_gm VAR=value ...: gm-script.sh alone, as a plain `cat lib.sh gm-script.sh | ssh bash -s` would run it
run_gm() {
  (
    cd "$SB" || exit 99
    export PATH="$BIN:$PATH" NO_SNAPSHOT=1 GM_SCRIPT="$SB/root/script.js" FAKE_DOCKER_DIR FAKE_DOCKER_CALLS
    for kv in "$@"; do export "${kv?}"; done
    cat "$LIB" "$LIBSTACK" "$SB/override.sh" "$R/gm-script.sh" | bash -s 2>&1
  )
}
# run_with STAGEFILE VAR=value ...: a stage piped together with gm-script.sh; its /root/ paths point into the sandbox
run_with() {
  local stage="$1"
  shift
  (
    cd "$SB" || exit 99
    export PATH="$BIN:$PATH" NO_SNAPSHOT=1 FAKE_DOCKER_DIR FAKE_DOCKER_CALLS
    for kv in "$@"; do export "${kv?}"; done
    { cat "$LIB" "$LIBSTACK" "$SB/override.sh"; sed "s#/root/#$SB/root/#g" "$R/$stage"; sed "s#/root/#$SB/root/#g" "$R/gm-script.sh"; } | bash -s 2>&1
  )
}
events() { cat "$FAKE_DOCKER_DIR/events"; }
changes() { events | grep -v '^exec ' || true; }
runs() { cat "$SB/runs" 2>/dev/null || true; }
gm_state() { cat "$FAKE_DOCKER_DIR/c/gm-browser" 2>/dev/null || echo none; }
only_gm() { [ -z "$(changes | grep -vE '^(stop|start) gm-browser$' || true)" ]; }
no_unit_changes() { ! grep -E '^systemctl (start|stop|restart|try-restart|enable|disable) (foundry|foundry-ai-tool-(bridge|dashboard|gm-browser))\.service' "$SB/unitcalls" >/dev/null 2>&1; }
script_unit_stopped() { grep -qE '^systemctl stop foundry-ai-tool-gm-script-[0-9]{8}-[0-9]{6}$' "$SB/unitcalls"; }

# 1. dry run, then the real run
new_pi
out="$(run_gm DRY_RUN=1)"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(changes | tr '\n' ' ')" = "stop gm-browser start gm-browser " ] && [ "$(cat "$SB/gm-state-at-run")" = exited ] && [ "$(gm_state)" = running ] &&
  runs | grep -q -- "script .*-$SHA-dry-run\.js --dry-run" && ls "$SB/data/gm-scripts" | grep -q -- "-$SHA-dry-run.ok" && no_unit_changes &&
  grep -q "start .* sha256 .* (dry run)" "$SB/journal" && grep -q "end .* (dry run) exit 0" "$SB/journal"; then
  pass "a dry run: the gm-browser container is stopped while the script runs and started again, the marker and the journal record are written, no unit is touched"
else
  fail "dry run (exit $rc): events $(events | tr '\n' ';'); state at run: $(cat "$SB/gm-state-at-run" 2>/dev/null); out: $out"
fi
if ! grep -qE '^docker (compose|rm|kill)' "$FAKE_DOCKER_CALLS" && ! events | grep -qE '^(recreate|create) ' && only_gm; then
  pass "nothing was recreated or removed, and foundry, bridge and dashboard were not touched"
else
  fail "other containers touched: events $(events | tr '\n' ';'); calls: $(cat "$FAKE_DOCKER_CALLS" | tr '\n' ';')"
fi
: >"$FAKE_DOCKER_DIR/events"
rm -f "$SB/gm-state-at-run" "$SB/runs"
out="$(run_gm)"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(changes | tr '\n' ' ')" = "stop gm-browser start gm-browser " ] && [ "$(cat "$SB/gm-state-at-run")" = exited ] && [ "$(gm_state)" = running ] &&
  echo "$out" | grep -q 'a dry run of this script .* passed before' && ! runs | grep -q -- '--dry-run' && script_unit_stopped; then
  pass "the real run of the same file goes ahead after the dry run, with the container stopped for the run and started after it"
else
  fail "real run (exit $rc): events $(events | tr '\n' ';'); out: $out"
fi
new_pi
out="$(run_gm)"; rc=$?
if [ "$rc" -eq 1 ] && echo "$out" | grep -q 'no passed dry run of this script' && [ -z "$(changes)" ] && [ -z "$(runs)" ] && [ "$(gm_state)" = running ]; then
  pass "a real run without a passed dry run stops nothing and runs nothing"
else
  fail "real run without dry run (exit $rc): events $(events | tr '\n' ';'); out: $out"
fi

# 2. a failing script, and a dropped ssh
new_pi
echo 3 >"$SB/run-exit"
out="$(run_gm DRY_RUN=1)"; rc=$?
if [ "$rc" -eq 1 ] && echo "$out" | grep -q 'the GM script failed (exit 3)' && [ "$(gm_state)" = running ] && [ "$(changes | tr '\n' ' ')" = "stop gm-browser start gm-browser " ] &&
  ! ls "$SB/data/gm-scripts" 2>/dev/null | grep -q '\.ok$'; then
  pass "a failing script: the Assistant GM container is started again, the stage exits 1, no dry-run marker"
else
  fail "failing script (exit $rc): events $(events | tr '\n' ';'); out: $out"
fi
new_pi
: >"$SB/run-hup"
out="$(run_gm DRY_RUN=1 2>/dev/null)"
if [ "$(gm_state)" = running ] && [ "$(changes | tr '\n' ' ')" = "stop gm-browser start gm-browser " ] && script_unit_stopped; then
  pass "a dropped ssh during the run: the script's unit is stopped first, then the Assistant GM container is started again"
else
  fail "HUP during the run: events $(events | tr '\n' ';'); unit calls: $(tr '\n' ';' <"$SB/unitcalls"); state $(gm_state); out: $out"
fi

# 3. a container that was not running, and no container at all
new_pi
echo exited >"$FAKE_DOCKER_DIR/c/gm-browser"
out="$(run_gm DRY_RUN=1)"; rc=$?
if [ "$rc" -eq 0 ] && [ -z "$(changes)" ] && [ "$(gm_state)" = exited ] && [ -n "$(runs)" ]; then
  pass "a stopped Assistant GM container stays stopped: the script runs, nothing is started afterwards"
else
  fail "stopped container (exit $rc): events $(events | tr '\n' ';'); state $(gm_state); out: $out"
fi
new_pi
rm -f "$FAKE_DOCKER_DIR/c/gm-browser"
out="$(run_gm DRY_RUN=1)"; rc=$?
if [ "$rc" -eq 0 ] && [ -z "$(changes)" ] && [ -n "$(runs)" ] && [ ! -e "$FAKE_DOCKER_DIR/c/gm-browser" ]; then
  pass "a stack without an Assistant GM container: the script runs, nothing is stopped or started"
else
  fail "no container (exit $rc): events $(events | tr '\n' ';'); out: $out"
fi

# 4. refusals
new_pi
: >"$FAKE_DOCKER_DIR/stopfail-gm-browser"
out="$(run_gm DRY_RUN=1)"; rc=$?
if [ "$rc" -eq 1 ] && echo "$out" | grep -q 'the Assistant GM did not stop' && [ -z "$(runs)" ] && [ "$(gm_state)" = running ]; then
  pass "a stop that does not take: the script is not run beside a second browser"
else
  fail "stop fails (exit $rc): runs $(runs); state $(gm_state); out: $out"
fi
new_pi
: >"$SB/tmp/dockerdown"
out="$(run_gm DRY_RUN=1)"; rc=$?
if [ "$rc" -eq 1 ] && echo "$out" | grep -q 'the Docker daemon does not answer' && [ -z "$(changes)" ] && [ -z "$(runs)" ] && [ ! -d "$SB/data/gm-scripts" ]; then
  pass "a silent Docker daemon refuses before anything is copied, stopped or run"
else
  fail "daemon down (exit $rc): out: $out"
fi
new_pi
: >"$SB/state/active-foundry-ai-tool-gm-browser.service"
out="$(run_gm DRY_RUN=1)"; rc=$?
if [ "$rc" -eq 1 ] && echo "$out" | grep -q 'runs next to the containers' && [ -z "$(changes)" ] && [ -z "$(runs)" ]; then
  pass "a unit running next to the containers refuses: nothing stopped, nothing run"
else
  fail "mixed state (exit $rc): events $(events | tr '\n' ';'); out: $out"
fi

# 5. stages 22 and 34 hand over to it
new_pi
cp "$R/seven-books-trim.js" "$R/seven-books-baseline.js" "$SB/root/"
out="$(run_with 22-seven-books.sh)"; rc=$?
if [ "$rc" -eq 0 ] && echo "$out" | grep -q 'dry run of .*seven-books-trim.js' && [ "$(changes | tr '\n' ' ')" = "stop gm-browser start gm-browser " ] && [ "$(cat "$SB/gm-state-at-run")" = exited ] &&
  runs | grep -q -- '--dry-run'; then
  pass "stage 22 MODE=trim dry run: the container is stopped for the GM script and started again"
else
  fail "stage 22 trim dry run (exit $rc): events $(events | tr '\n' ';'); out: $out"
fi
: >"$FAKE_DOCKER_DIR/events"
rm -f "$SB/runs"
out="$(run_with 22-seven-books.sh APPLY=1)"; rc=$?
if [ "$rc" -eq 0 ] && echo "$out" | grep -q 'REAL run of .*seven-books-trim.js' && [ "$(changes | tr '\n' ' ')" = "stop gm-browser start gm-browser " ] && ! runs | grep -q -- '--dry-run' &&
  [ "$(gm_state)" = running ]; then
  pass "stage 22 MODE=trim APPLY=1 after its dry run: the real run goes through, the container is back"
else
  fail "stage 22 trim real run (exit $rc): events $(events | tr '\n' ';'); out: $out"
fi
: >"$FAKE_DOCKER_DIR/events"
out="$(run_with 22-seven-books.sh MODE=check)"; rc=$?
if [ "$rc" -eq 0 ] && echo "$out" | grep -q 'dry run of .*seven-books-check.js' && [ "$(changes | tr '\n' ' ')" = "stop gm-browser start gm-browser " ]; then
  pass "stage 22 MODE=check (read-only) runs through it"
else
  fail "stage 22 check (exit $rc): events $(events | tr '\n' ';'); out: $out"
fi
: >"$FAKE_DOCKER_DIR/events"
out="$(run_with 22-seven-books.sh MODE=baseline)"; rc=$?
if [ "$rc" -eq 0 ] && echo "$out" | grep -q 'dry run of .*seven-books-baseline.js' && [ "$(changes | tr '\n' ' ')" = "stop gm-browser start gm-browser " ]; then
  pass "stage 22 MODE=baseline dry run runs through it"
else
  fail "stage 22 baseline (exit $rc): events $(events | tr '\n' ';'); out: $out"
fi
new_pi
mkdir -p "$SB/root/map-upscale"
printf 'const DATA = { "switch": { "ddb-images/adv/orig-a.jpg": "assets/strahd-maps-2x/map-a.jpg" }, "size": [], "grid": [] };\n' >"$SB/root/map-upscale/data.js"
cp "$R/map-upscale-scenes.js" "$SB/root/map-upscale/"
out="$(run_with 34-map-upscale.sh MODE=scale)"; rc=$?
if [ "$rc" -eq 0 ] && echo "$out" | grep -q 'dry run of the scale script' && [ "$(changes | tr '\n' ' ')" = "stop gm-browser start gm-browser " ] && runs | grep -q -- '--dry-run'; then
  pass "stage 34 MODE=scale dry run: the container is stopped for the GM script and started again"
else
  fail "stage 34 scale dry run (exit $rc): events $(events | tr '\n' ';'); out: $out"
fi
: >"$FAKE_DOCKER_DIR/events"
rm -f "$SB/runs"
out="$(run_with 34-map-upscale.sh MODE=scale APPLY=1)"; rc=$?
if [ "$rc" -eq 0 ] && echo "$out" | grep -q 'REAL run of the scale script' && [ "$(changes | tr '\n' ' ')" = "stop gm-browser start gm-browser " ] && ! runs | grep -q -- '--dry-run'; then
  pass "stage 34 MODE=scale APPLY=1 after its dry run: the real run goes through"
else
  fail "stage 34 scale real run (exit $rc): events $(events | tr '\n' ';'); out: $out"
fi

if [ "$fails" -eq 0 ]; then echo "ALL SCENARIOS OK"; else echo "$fails scenario(s) FAILED"; exit 1; fi
