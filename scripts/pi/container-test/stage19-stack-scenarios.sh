#!/usr/bin/env bash
# Pi stage 19 (scripts/pi/remote/19-join-page-look.sh, the join page look of a world) on a CUT-OVER Pi (D-153): the stack runs as
# containers. The real lib.sh and the real stage run against the shared fake docker (bin/fake-docker, container state as files)
# and stand-ins for systemctl, id, runuser, install, curl and sleep, all inside a sandbox folder under /tmp, so this also runs in
# Git Bash and changes nothing outside /tmp:
#   REPO=$PWD bash scripts/pi/container-test/stage19-stack-scenarios.sh
# The last line is ALL SCENARIOS OK when every one passed. The units side is join-page-look.test.mjs.
# Scenarios:
#   1 a real run: the Assistant GM and Foundry stopped (in that order, Foundry read back as stopped) before the picture and
#     world.json are touched, Foundry started, then the Assistant GM; no recreate, no unit, the join page checked
#   2 the same again changes nothing and stops nothing
#   3 a dry run stops nothing and writes nothing
#   4 a Foundry container that does not stop: nothing of the world is touched, both containers run again
#   5 a join page that never answers: world.json is put back, Foundry stopped and started again, the Assistant GM runs
#   5b the same, and Foundry then does not stop for the put-back: the edit stays live, its undo record stays, UNDO takes it back
#   6 a kit session (the Kit GM container runs): refused before anything is stopped
#   7 an Assistant GM whose health check is still "starting" after its start does not fail the run
#   8 UNDO: world.json and the picture as before the run
#   9 a Foundry that was stopped before the run stays stopped
set -uo pipefail
. "$(dirname "${BASH_SOURCE[0]:-/nonexistent}")/lib.sh" || { echo "REFUSED: container-test/lib.sh not found"; exit 98; }

REPO="${REPO:-/repo}"
H="$REPO/scripts/pi/container-test"
STAGE="${STAGE:-$REPO/scripts/pi/remote/19-join-page-look.sh}"
LIB="$REPO/scripts/pi/remote/lib.sh"
LIBSTACK="$(dirname "$LIB")/lib-stack.sh" # the Compose helpers, piped after lib.sh (pi-lib-split)

root="$(mktemp -d)"
trap 'rm -rf "${root:?}"' EXIT
n=0
REAL_NODE="$(command -v node || true)"
[ -n "$REAL_NODE" ] || { echo "FAIL: node is needed to edit world.json"; exit 1; }
bg=worlds/curse-of-strahd/join-background.webp
DESC='<h2>Session 0</h2><p>Bring a character.</p>'

new_pi() { # a cut-over Pi: four running containers, a world with an old description, a webp and a description file
  local s
  SB="$root/pi.$((++n))"
  BIN="$SB/bin"
  WORLDS="$SB/data/Data/worlds"
  WJ="$WORLDS/curse-of-strahd/world.json"
  # the fake's /tmp switches (stopfail, foundry-container-down) live in the sandbox, so a run beside other scenarios never shares them
  export FAKE_DOCKER_DIR="$SB/dk" FAKE_DOCKER_CALLS="$SB/calls" FAKE_DOCKER_SWITCHES="$SB/t"
  mkdir -p "$BIN" "$WORLDS/curse-of-strahd" "$SB/app/deploy/pi" "$FAKE_DOCKER_DIR/c" "$SB/node/bin" "$SB/tool-data" "$FAKE_DOCKER_SWITCHES"
  : >"$FAKE_DOCKER_CALLS"
  : >"$FAKE_DOCKER_DIR/events"
  cp "$H/bin/fake-docker" "$BIN/docker"
  for s in foundry bridge dashboard gm-browser; do
    echo running >"$FAKE_DOCKER_DIR/c/$s"
    echo "NODE_ENV=production" >"$FAKE_DOCKER_DIR/env-$s"
  done
  : >"$FAKE_DOCKER_DIR/log-gm-browser"
  : >"$SB/app/deploy/pi/compose.yml"
  printf '{"id":"curse-of-strahd","title":"Curse of Strahd","playtime":5,"description":"<p>old</p>"}\n' >"$WJ"
  printf 'RIFF\001\002\003\004WEBPVP8 abc' >"$SB/join-bg.webp"
  printf '%s' "$DESC" >"$SB/desc.html"
  SHA="$(sha256sum "$SB/join-bg.webp" | cut -d' ' -f1)"
  printf '#!/bin/sh\nexec "%s" "$@"\n' "$REAL_NODE" >"$SB/node/bin/node"
  chmod +x "$SB/node/bin/node"
  mkdir -p "$SB/dietpi"
  echo "$(date +%F)_01:25:00  Backup completed" >"$SB/stats"
  printf '%s\n' "TOOL_DATA=\"$SB/tool-data\"" "TOOL_CHECKOUT=\"$SB/app\"" "NODE_DIR=\"$SB/node\"" \
    'sleep() { :; }' 'have_systemd() { return 0; }' 'require_quiet() { :; }' \
    'id() { case "${1:-}" in -u) echo 0 ;; foundry) return 0 ;; *) command id "$@" ;; esac; }' \
    'runuser() { shift 3; "$@"; }' \
    'foundry_copy_file() { if [ -n "${COPYFAIL:-}" ]; then case "$1" in *world.json.bak) return 1 ;; esac; fi; local t="$2.foundry-tmp"; rm -f "$t" && cp -a "$1" "$t" && mv -f "$t" "$2"; }' \
    'install() { local a=(); while [ $# -gt 0 ]; do case "$1" in -o|-g) shift 2 ;; *) a+=("$1"); shift ;; esac; done; command install "${a[@]}"; }' \
    "date() { case \"\$1\" in +%Y%m%d-%H%M%S) local k; k=\$(cat \"$SB/n\" 2>/dev/null || echo 0); k=\$((k + 1)); echo \"\$k\" >\"$SB/n\"; printf '20261201-1200%02d\\n' \"\$k\" ;; *) command date \"\$@\" ;; esac; }" \
    >"$SB/override.sh"
  write_stubs
}

write_stubs() {
  cat >"$BIN/systemctl" <<EOF
#!/usr/bin/env bash
echo "systemctl \$*" >>"$SB/calls"
exit 3
EOF
  cat >"$BIN/curl" <<'EOF'
#!/usr/bin/env bash
[ -z "${JOIN_DOWN:-}" ] || exit 22
[ ! -f "${FAKE_DOCKER_SWITCHES:-/tmp}/foundry-container-down" ] || exit 22
case "$*" in
  *-w*) echo 200 ;;
  *) echo '<form id="join-game"></form>'; echo "background: url(worlds/curse-of-strahd/join-background.webp)" ;;
esac
EOF
  chmod +x "$BIN"/*
}

run_stage() { # env assignments first: run_stage VAR=value ...
  (
    cd "$SB" || exit 99
    export PATH="$BIN:$PATH"
    export WORLDS_DIR="$WORLDS" DIETPI_DIR="$SB/dietpi" DIETPI_BACKUP_STATS="$SB/stats"
    export IMAGE_SRC="$SB/join-bg.webp" EXPECT_SHA256="$SHA" DESC_FILE="$SB/desc.html"
    for kv in "$@"; do export "${kv?}"; done
    cat "$LIB" "$LIBSTACK" "$SB/override.sh" "$STAGE" | bash -s 2>&1
  )
}
events() { cat "$FAKE_DOCKER_DIR/events"; }
count() { grep -c -- "$1" "$FAKE_DOCKER_DIR/events" || true; }
cstate() { cat "$FAKE_DOCKER_DIR/c/$1"; }
field() { "$REAL_NODE" -e 'const o=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));process.stdout.write(String(o[process.argv[2]]??""))' "$WJ" "$1"; }
no_unit_calls() { ! grep -qE '^systemctl (start|stop|restart|try-restart|enable)' "$SB/calls"; }
picture() { echo "$WORLDS/curse-of-strahd/join-background.webp"; }
all_run() { local s; for s in foundry bridge dashboard gm-browser; do [ "$(cstate "$s")" = running ] || return 1; done; }

# 1. a real run
new_pi
out="$(run_stage)"; rc=$?
ev="$(events | tr '\n' ',')"
if [ "$rc" -eq 0 ] && [ "$(field background)" = "$bg" ] && [ "$(field description)" = "$DESC" ] && [ "$(field title)" = "Curse of Strahd" ] &&
  [ -f "$(picture)" ] && [ "$(sha256sum "$(picture)" | cut -d' ' -f1)" = "$SHA" ]; then
  pass "the picture and the two keys are written, the other keys stay"
else
  fail "run 1 (exit $rc): $out"
fi
if [ "$ev" = "stop gm-browser,stop foundry,start foundry,start gm-browser," ] && all_run && no_unit_calls; then
  pass "the Assistant GM and Foundry stopped first, Foundry then the Assistant GM started, no recreate, no unit touched"
else
  fail "events: $ev; calls: $(tr '\n' ';' <"$SB/calls")"
fi
if echo "$out" | grep -q '/join names'; then pass "the join page and the picture were checked"; else fail "check: $out"; fi

# 2. the same again
: >"$FAKE_DOCKER_DIR/events"
out="$(run_stage)"; rc=$?
if [ "$rc" -eq 0 ] && [ -z "$(events)" ] && echo "$out" | grep -q 'nothing to change'; then
  pass "a second run changes nothing and stops nothing"
else
  fail "rerun (exit $rc): events $(events | tr '\n' ,); out: $out"
fi

# 3. a dry run
new_pi
out="$(run_stage DRY_RUN=1)"; rc=$?
if [ "$rc" -eq 0 ] && [ -z "$(events)" ] && [ ! -e "$(picture)" ] && [ "$(field description)" = '<p>old</p>' ] && echo "$out" | grep -q 'dry run: would stop Foundry'; then
  pass "a dry run stops nothing and writes nothing"
else
  fail "dry run (exit $rc): events $(events | tr '\n' ,); out: $out"
fi

# 4. a Foundry container that does not stop
new_pi
touch "$FAKE_DOCKER_SWITCHES/stopfail"
out="$(run_stage)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'Foundry did not stop' && [ ! -e "$(picture)" ] && [ "$(field description)" = '<p>old</p>' ] &&
  [ -z "$(field background)" ] && all_run && no_unit_calls; then
  pass "a Foundry that does not stop leaves the world as it was, and both containers run again"
else
  fail "stopfail (exit $rc): events $(events | tr '\n' ,); out: $out"
fi

# 5. a join page that never answers
new_pi
out="$(run_stage JOIN_DOWN=1)"; rc=$?
ev="$(events | tr '\n' ',')"
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'world.json is put back' && [ "$(field description)" = '<p>old</p>' ] && [ -z "$(field background)" ] &&
  all_run && [ "$ev" = "stop gm-browser,stop foundry,start foundry,stop foundry,start foundry,start gm-browser," ]; then
  pass "a join page that never answers: world.json is put back with Foundry stopped, then Foundry and the Assistant GM run again"
else
  fail "join down (exit $rc): events $ev; out: $out"
fi

# 5b. a join page that never answers and a Foundry that then does not stop: the edit stays live, so its undo record stays, and UNDO takes it back
new_pi
: >"$FAKE_DOCKER_DIR/stopfail-2nd-foundry"
out="$(run_stage JOIN_DOWN=1)"; rc=$?
before_json="$(ls "$SB"/tool-data/join-page-look/*-before.json 2>/dev/null | wc -l)"
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'could not be put back' && echo "$out" | grep -q 'UNDO=1' && [ "$(field background)" = "$bg" ] &&
  [ "$before_json" = 1 ] && [ -z "$(ls "$SB"/tool-data/join-page-look/*-failed.json 2>/dev/null)" ] && all_run; then
  pass "a Foundry that does not stop during the put-back leaves the edit live and keeps its undo record"
else
  fail "no stop on restore (exit $rc, before.json files $before_json): events $(events | tr '\n' ,); out: $out"
fi
rm -f "$FAKE_DOCKER_DIR/stopfail-2nd-foundry"
out="$(run_stage UNDO=1)"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(field description)" = '<p>old</p>' ] && [ -z "$(field background)" ] && [ ! -e "$(picture)" ]; then
  pass "UNDO then takes that run back"
else
  fail "undo after it (exit $rc): out: $out"
fi

# 5c. a join page that never answers and a put-back of world.json that fails: same rule, the undo record stays
new_pi
out="$(run_stage JOIN_DOWN=1 COPYFAIL=1)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'could not put' && [ "$(field background)" = "$bg" ] &&
  [ "$(ls "$SB"/tool-data/join-page-look/*-before.json 2>/dev/null | wc -l)" = 1 ] && [ -z "$(ls "$SB"/tool-data/join-page-look/*-failed.json 2>/dev/null)" ]; then
  pass "a put-back that fails keeps the undo record"
else
  fail "copy fail (exit $rc): out: $out"
fi
out="$(run_stage UNDO=1)"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(field description)" = '<p>old</p>' ] && [ -z "$(field background)" ]; then pass "UNDO takes that run back"; else fail "undo after copy fail (exit $rc): $out"; fi

# 6. a kit session
new_pi
echo running >"$FAKE_DOCKER_DIR/c/kit-gm-browser"
out="$(run_stage)"; rc=$?
if [ "$rc" -ne 0 ] && echo "$out" | grep -q 'a kit session is running' && [ -z "$(events)" ] && [ ! -e "$(picture)" ]; then
  pass "a kit session (the Kit GM container) is refused before anything is stopped"
else
  fail "kit (exit $rc): events $(events | tr '\n' ,); out: $out"
fi

# 7. a health check still starting
new_pi
: >"$FAKE_DOCKER_DIR/startinghealth-gm-browser"
out="$(run_stage)"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(count '^recreate')" = 0 ] && [ "$(events | tail -n 1)" = "start gm-browser" ]; then
  pass "an Assistant GM whose health check is still starting does not fail the run"
else
  fail "starting health (exit $rc): events $(events | tr '\n' ,); out: $out"
fi

# 8. UNDO
new_pi
run_stage >/dev/null
: >"$FAKE_DOCKER_DIR/events"
out="$(run_stage UNDO=1)"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(field description)" = '<p>old</p>' ] && [ -z "$(field background)" ] && [ ! -e "$(picture)" ] && all_run &&
  [ "$(events | tr '\n' ',')" = "stop gm-browser,stop foundry,start foundry,start gm-browser," ]; then
  pass "UNDO puts the old description back, drops the background and removes the picture, with the same stop and start"
else
  fail "undo (exit $rc): events $(events | tr '\n' ,); out: $out"
fi

# 9. Foundry stopped before the run
new_pi
echo exited >"$FAKE_DOCKER_DIR/c/foundry"
out="$(run_stage)"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(field background)" = "$bg" ] && [ "$(cstate foundry)" = exited ] && [ "$(count '^start foundry')" = 0 ] &&
  echo "$out" | grep -q 'left stopped'; then
  pass "a Foundry that was stopped before the run stays stopped"
else
  fail "foundry down (exit $rc): events $(events | tr '\n' ,); out: $out"
fi

[ "${fails:-0}" -eq 0 ] && echo "ALL SCENARIOS OK" || exit 1
