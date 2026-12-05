#!/usr/bin/env bash
# Pi stage 32 (scripts/pi/remote/32-crash-guard.sh, the crash guard) on a CUT-OVER Pi (D-153): the four units are disabled, the stack is
# containers. The real lib.sh and the real stage run against the shared fake docker (bin/fake-docker, container state as files) and
# stand-ins for id, install, curl and timedatectl, all inside a sandbox folder under /tmp, so this also runs in Git Bash and changes
# nothing outside /tmp (no systemd here: the timers are only written, never started):
#   REPO=$PWD bash scripts/pi/container-test/stage32-stack-scenarios.sh
# The last line is ALL SCENARIOS OK when every one passed. The units side is stage32-scenarios.sh in the ARM64 container. Scenarios:
#   1 a dry run on a Compose Pi names the container guard and writes nothing
#   2 a real run installs the container guard (script, service, timer) next to the alert and clock pieces; CHECK passes
#   3 CHECK fails when the guard is missing on a cut-over Pi (the silent pass this port closes), and on a silent Docker daemon
#   4 a Pi without containers gets no container guard and CHECK asks for none (the units path is unchanged)
#   5 a restarting container: five bad minutes post once, further bad minutes post nothing, five calm minutes post "steady again"
#   6 a rising restart count, and an unhealthy container, post the same way
#   7 a container stopped on purpose (exited) and a good container post nothing, for ever
#   7b an exited container that last reported unhealthy posts nothing; 7c a stopped docker.service means no docker call at all
#   7d Docker off for good (FORCE=1 rollback) wants no container guard
#   8 DRY=1 (what CHECK runs) posts nothing, keeps no state, exits 1 on a bad container
#   9 a silent Docker daemon makes the minute run say so and post nothing
#  10 alert.sh refuses an odd container name or reason; no unit or script holds the token
#  11 UNDO removes the container guard and touches no container
set -uo pipefail
. "$(dirname "${BASH_SOURCE[0]:-/nonexistent}")/lib.sh" || { echo "REFUSED: container-test/lib.sh not found"; exit 98; }

REPO="${REPO:-/repo}"
H="$REPO/scripts/pi/container-test"
STAGE="${STAGE:-$REPO/scripts/pi/remote/32-crash-guard.sh}"
LIB="$REPO/scripts/pi/remote/lib.sh"
LIBSTACK="$(dirname "$LIB")/lib-stack.sh" # the Compose helpers, piped after lib.sh (pi-lib-split)

root="$(mktemp -d)"
trap 'rm -rf "${root:?}"' EXIT
n=0
token="FAKEtoken.0123456789abcdefghijklmnopqrstuvwxyz.ABCDEFGHIJKLMNOPQRSTUVWX"
channel=1566876401519427755

new_pi() { # new_pi [nocontainers]
  local w
  SB="$root/pi.$((++n))"
  BIN="$SB/bin"
  export FAKE_DOCKER_DIR="$SB/dk" FAKE_DOCKER_CALLS="$SB/calls" FAKE_DOCKER_SWITCHES="$SB/t"
  mkdir -p "$BIN" "$SB/t" "$SB/units" "$SB/etc" "$SB/tool" "$SB/gstate" "$FAKE_DOCKER_DIR/c"
  : >"$FAKE_DOCKER_CALLS"
  : >"$FAKE_DOCKER_DIR/events"
  : >"$SB/curl.log"
  if [ "${1:-}" != nocontainers ]; then
    for w in foundry bridge dashboard gm-browser; do echo running >"$FAKE_DOCKER_DIR/c/$w"; done
  else
    for w in foundry foundry-ai-tool-bridge foundry-ai-tool-dashboard foundry-ai-tool-gm-browser; do printf '[Service]\nRestart=on-failure\n' >"$SB/units/$w.service"; done
  fi
  printf 'DISCORD_TOKEN=%s\nGAMENIGHT_WATCH_CHANNEL_ID=%s\n' "$token" "$channel" >"$SB/etc/discord-bot.env"
  cp "$H/bin/fake-docker" "$BIN/docker"
  cat >"$BIN/curl" <<EOF
#!/usr/bin/env bash
{ echo "ARGS: \$*"; echo "STDIN: \$(cat)"; } >>"$SB/curl.log"
exit 0
EOF
  printf '%s\n' '#!/usr/bin/env bash' 'case "$*" in *NTPSynchronized*|*NTP*) echo yes ;; esac' >"$BIN/timedatectl"
  printf '%s\n' '#!/usr/bin/env bash' 'case "${1:-}" in -u) echo 0 ;; *) exit 0 ;; esac' >"$BIN/id"
  # install [-d] [-m M] [-o U] [-g G] ARGS: folders, or a plain copy with the mode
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
  printf '%s\n' "TOOL_DIR=\"$SB/tool\"" "TOOL_ETC=\"$SB/etc\"" 'sleep() { :; }' 'have_systemd() { return 1; }' >"$SB/override.sh"
  dest="$SB/tool/crash-guard"
  unit_dir="$SB/units"
}

run_stage() { # run_stage VAR=value ...
  (
    cd "$SB" || exit 99
    export PATH="$BIN:$PATH" UNIT_DIR="$unit_dir" NO_SNAPSHOT=1
    for kv in "$@"; do export "${kv?}"; done
    cat "$LIB" "$LIBSTACK" "$SB/override.sh" "$STAGE" | bash -s 2>&1
  )
}
guard() { # one minute of the container guard; VAR=value ... before it
  (
    export PATH="$BIN:$PATH" STATE_DIRECTORY="$SB/gstate" DISCORD_TOKEN="$token" GAMENIGHT_WATCH_CHANNEL_ID="$channel"
    for kv in "$@"; do export "${kv?}"; done
    "$dest/container-guard.sh" 2>&1
  )
}
posts() { grep -c 'channels/.*/messages' "$SB/curl.log"; }
dstate() { echo "$1" >"$FAKE_DOCKER_DIR/c/$2"; }
tree_sum() { find "$unit_dir" "$SB/tool" -type f -exec sha256sum {} + 2>/dev/null | sort | sha256sum; }

# 1. dry run on a Compose Pi
new_pi
out="$(run_stage DRY_RUN=1)"; rc=$?
if [ "$rc" -eq 0 ] && echo "$out" | grep -q 'would write foundry-ai-tool-container-guard.service' && [ ! -e "$dest" ] && [ -z "$(ls "$unit_dir")" ] &&
  ! echo "$out" | grep -q "$token"; then
  pass "dry run on Compose: names the container guard, writes nothing, prints no token"
else
  fail "dry run (exit $rc): $out"
fi

# 2. a real run
out="$(run_stage)"; rc=$?
if [ "$rc" -eq 0 ] && [ -x "$dest/container-guard.sh" ] && [ -x "$dest/alert.sh" ] && [ -x "$dest/clock-check.sh" ] &&
  [ -f "$unit_dir/foundry-ai-tool-container-guard.service" ] && [ -f "$unit_dir/foundry-ai-tool-container-guard.timer" ]; then
  pass "a real run on Compose installs the container guard with the alert and clock pieces"
else
  fail "install (exit $rc): $out"
fi
svc="$unit_dir/foundry-ai-tool-container-guard.service"
if grep -q '^ExecStart=.*/container-guard.sh$' "$svc" && grep -q '^ProtectSystem=strict$' "$svc" && grep -q '^NoNewPrivileges=true$' "$svc" &&
  grep -q '^OnUnitActiveSec=1min$' "$unit_dir/foundry-ai-tool-container-guard.timer" && ! grep -rq "$token" "$unit_dir" "$dest" && ! echo "$out" | grep -q "$token" &&
  ! ls "$unit_dir" | grep -q '\.service\.d$'; then
  pass "the guard unit is hardened, runs every minute, holds no token; no unit drop-in is written for the disabled units"
else
  fail "guard unit text"
fi
sum="$(tree_sum)"
out="$(run_stage)"; rc=$?
if [ "$rc" -eq 0 ] && [ "$(tree_sum)" = "$sum" ]; then pass "a rerun changes nothing"; else fail "rerun (exit $rc): $out"; fi
out="$(run_stage CHECK=1)"; rc=$?
if [ "$rc" -eq 0 ] && echo "$out" | grep -q 'the container guard is installed' && echo "$out" | grep -q 'foundry status=running' && echo "$out" | grep -q 'stage 32 check: ok'; then
  pass "CHECK reads the container guard back and sees all four containers"
else
  fail "check (exit $rc): $out"
fi

# 3. CHECK fails without the guard, with a bad container, and on a silent daemon
mv "$dest/container-guard.sh" "$SB/guard.bak"
out="$(run_stage CHECK=1)"; rc=$?
mv "$SB/guard.bak" "$dest/container-guard.sh"
if [ "$rc" -eq 1 ] && echo "$out" | grep -q 'container guard is missing or changed'; then pass "CHECK exits 1 on a cut-over Pi with no container guard"; else fail "check missing (exit $rc): $out"; fi
dstate restarting foundry
out="$(run_stage CHECK=1)"; rc=$?
dstate running foundry
if [ "$rc" -eq 1 ] && echo "$out" | grep -q 'foundry status=restarting' && echo "$out" | grep -q 'restarting or unhealthy now'; then pass "CHECK exits 1 while a container is restarting"; else fail "check restarting (exit $rc): $out"; fi
touch "$SB/t/dockerdown"
out="$(run_stage CHECK=1)"; rc=$?
rm -f "$SB/t/dockerdown"
if [ "$rc" -eq 1 ] && echo "$out" | grep -q 'the Docker daemon does not answer'; then pass "CHECK exits 1 when the Docker daemon does not answer"; else fail "check daemon (exit $rc): $out"; fi

# 4. no containers: the units path only
new_pi nocontainers
out="$(run_stage)"; rc=$?
if [ "$rc" -eq 0 ] && [ -f "$unit_dir/foundry.service.d/10-crash-guard.conf" ] && [ ! -e "$dest/container-guard.sh" ] &&
  [ ! -e "$unit_dir/foundry-ai-tool-container-guard.timer" ]; then
  pass "no containers: the four drop-ins, no container guard"
else
  fail "units run (exit $rc): $out"
fi
out="$(run_stage CHECK=1)"; rc=$?
if [ "$rc" -eq 0 ] && echo "$out" | grep -q 'the container guard is not needed'; then pass "CHECK on a Pi without containers asks for no container guard"; else fail "units check (exit $rc): $out"; fi

# 5. a restarting container
new_pi
run_stage >/dev/null
dstate restarting foundry
out="$(guard)"
echo "$out" | grep -q 'foundry status=restarting.*-> restarting' || fail "restarting not seen: $out"
for _ in 1 2 3; do guard >/dev/null; done
if [ "$(posts)" -eq 0 ]; then pass "four bad minutes post nothing"; else fail "posted early: $(cat "$SB/curl.log")"; fi
guard >/dev/null
if [ "$(posts)" -eq 1 ] && grep -q 'foundry container is not steady' "$SB/curl.log" && grep -q 'keeps restarting' "$SB/curl.log" && grep -q "channels/$channel/messages" "$SB/curl.log" &&
  ! grep -v '^STDIN' "$SB/curl.log" | grep -q "$token"; then
  pass "the fifth bad minute posts one line naming the container, token on stdin only"
else
  fail "post: $(cat "$SB/curl.log")"
fi
for _ in 1 2 3 4; do guard >/dev/null; done
if [ "$(posts)" -eq 1 ]; then pass "further bad minutes post nothing"; else fail "reposted: $(posts)"; fi
dstate running foundry
for _ in 1 2 3 4; do guard >/dev/null; done
if [ "$(posts)" -eq 1 ]; then pass "four good minutes post nothing yet"; else fail "early recovery: $(cat "$SB/curl.log")"; fi
guard >/dev/null
guard >/dev/null
if [ "$(posts)" -eq 2 ] && grep -q 'foundry container is steady again' "$SB/curl.log"; then pass "the fifth good minute posts 'steady again', once"; else fail "recovery: $(cat "$SB/curl.log")"; fi

# 5b. a crash every third minute: bad, good, good, bad, ... still reaches the alert, and no 'steady again' in between
new_pi
run_stage >/dev/null
guard >/dev/null # baseline
for i in 1 2 3 4; do
  echo "$i" >"$FAKE_DOCKER_DIR/restartcount-bridge"
  guard >/dev/null
  guard >/dev/null
  guard >/dev/null
done
if [ "$(posts)" -eq 0 ]; then pass "four slow crashes post nothing yet"; else fail "early slow crash post: $(cat "$SB/curl.log")"; fi
echo 5 >"$FAKE_DOCKER_DIR/restartcount-bridge"
guard >/dev/null
if [ "$(posts)" -eq 1 ] && grep -q 'bridge container is not steady' "$SB/curl.log"; then pass "the fifth slow crash posts once"; else fail "slow crash post: $(cat "$SB/curl.log")"; fi

# 6. a rising restart count, an unhealthy container
new_pi
run_stage >/dev/null
guard >/dev/null # baseline
for i in 1 2 3 4; do echo "$i" >"$FAKE_DOCKER_DIR/restartcount-bridge"; guard >/dev/null; done
if [ "$(posts)" -eq 0 ]; then pass "a restart count that rises four minutes in a row posts nothing yet"; else fail "early restarts post"; fi
echo 5 >"$FAKE_DOCKER_DIR/restartcount-bridge"
guard >/dev/null
if [ "$(posts)" -eq 1 ] && grep -q 'bridge container is not steady' "$SB/curl.log" && grep -q 'after a crash' "$SB/curl.log"; then pass "the fifth rising minute posts once (restart count)"; else fail "restart-count post: $(cat "$SB/curl.log")"; fi
echo unhealthy >"$FAKE_DOCKER_DIR/health-dashboard"
for _ in 1 2 3 4 5; do guard >/dev/null; done
if [ "$(posts)" -eq 3 ] && grep -q 'bridge container is steady again' "$SB/curl.log" && grep -q 'dashboard container is not steady' "$SB/curl.log" && grep -q 'health check keeps failing' "$SB/curl.log"; then pass "the bridge recovers (steady again); an unhealthy dashboard posts after five minutes"; else fail "unhealthy post: $(cat "$SB/curl.log")"; fi

# 7. stopped on purpose, healthy
new_pi
run_stage >/dev/null
dstate exited foundry
for _ in 1 2 3 4 5 6 7 8 9 10; do guard >/dev/null; done
if [ "$(posts)" -eq 0 ]; then pass "an exited container (the nightly backup) and healthy ones post nothing"; else fail "posted for exited: $(cat "$SB/curl.log")"; fi

# 7b. a health check on an exited container is not read (the backup stop can leave the last health status behind)
new_pi
run_stage >/dev/null
dstate exited foundry
echo unhealthy >"$FAKE_DOCKER_DIR/health-foundry"
for _ in 1 2 3 4 5 6 7; do guard >/dev/null; done
if [ "$(posts)" -eq 0 ]; then pass "an exited container that last reported unhealthy posts nothing"; else fail "posted for exited+unhealthy: $(cat "$SB/curl.log")"; fi

# 7c. docker.service stopped: no docker call at all (a call would wake the daemon through its socket)
new_pi
run_stage >/dev/null
mkdir -p "$SB/sysd"
printf '%s\n' '#!/usr/bin/env bash' 'exit 3' >"$BIN/systemctl"
chmod +x "$BIN/systemctl"
: >"$FAKE_DOCKER_CALLS"
dstate restarting foundry
for _ in 1 2 3 4 5 6; do out="$(guard GUARD_SYSTEMD_DIR="$SB/sysd")"; rc=$?; done
if [ "$rc" -eq 0 ] && echo "$out" | grep -q 'docker.service is not running' && [ ! -s "$FAKE_DOCKER_CALLS" ] && [ "$(posts)" -eq 0 ]; then
  pass "docker.service stopped: the minute run makes no docker call and posts nothing"
else
  fail "docker stopped (exit $rc): $out; calls: $(cat "$FAKE_DOCKER_CALLS")"
fi
out="$(guard GUARD_SYSTEMD_DIR="$SB/sysd" DRY=1)"; rc=$?
if [ "$rc" -eq 1 ] && echo "$out" | grep -q 'docker.service is not running'; then pass "DRY=1 with docker.service stopped exits 1"; else fail "dry docker stopped (exit $rc): $out"; fi

# 7d. Docker off for good (stage 24 FORCE=1 rollback): the units path, no container guard wanted, no CHECK failure
new_pi nocontainers
touch "$SB/t/dockerdown"
printf '%s\n' '#!/usr/bin/env bash' 'case "${1:-}" in is-enabled) case "${*: -1}" in docker.*) echo disabled; exit 1 ;; *) echo enabled; exit 0 ;; esac ;; is-active) case "${*: -1}" in docker.*) exit 3 ;; *) exit 0 ;; esac ;; esac' 'exit 0' >"$BIN/systemctl"
printf '%s\n' '#!/usr/bin/env bash' 'exit 1' >"$BIN/pgrep"
chmod +x "$BIN/systemctl" "$BIN/pgrep"
printf '%s\n' 'have_systemd() { return 0; }' >>"$SB/override.sh"
out="$(run_stage DRY_RUN=1)"; rc=$?
if [ "$rc" -eq 0 ] && echo "$out" | grep -q 'no container guard' && ! echo "$out" | grep -q 'would write foundry-ai-tool-container-guard'; then
  pass "Docker off for good (rollback with FORCE=1): no container guard wanted"
else
  fail "forced rollback (exit $rc): $out"
fi

# 8. DRY=1
new_pi
run_stage >/dev/null
dstate restarting gm-browser
rm -rf "$SB/gstate"
out="$(guard DRY=1)"; rc=$?
if [ "$rc" -eq 1 ] && echo "$out" | grep -q 'gm-browser status=restarting' && [ "$(posts)" -eq 0 ] && [ ! -e "$SB/gstate" ]; then
  pass "DRY=1: exit 1 on a bad container, no post, no state kept"
else
  fail "dry guard (exit $rc): $out"
fi
dstate running gm-browser
out="$(guard DRY=1)"; rc=$?
if [ "$rc" -eq 0 ] && echo "$out" | grep -q 'containers: checked 4'; then pass "DRY=1: exit 0 when all four are fine"; else fail "dry guard ok (exit $rc): $out"; fi

# 8b. the Discord bot container: present is watched like the other four, absent is skipped
new_pi
run_stage >/dev/null
out="$(guard DRY=1)"
if echo "$out" | grep -q 'containers: checked 4' && ! echo "$out" | grep -q 'discord-bot'; then pass "no bot container: the guard checks four and says nothing about the bot"; else fail "bot absent: $out"; fi
dstate running discord-bot
out="$(guard DRY=1)"
if echo "$out" | grep -q 'containers: checked 5' && echo "$out" | grep -q 'discord-bot status=running'; then pass "bot container present: the guard checks five"; else fail "bot present: $out"; fi
dstate restarting discord-bot
for _ in 1 2 3 4; do guard >/dev/null; done
if [ "$(posts)" -eq 0 ]; then pass "four bad bot minutes post nothing"; else fail "bot posted early: $(cat "$SB/curl.log")"; fi
guard >/dev/null
if [ "$(posts)" -eq 1 ] && grep -q 'discord-bot container is not steady' "$SB/curl.log" && grep -q "channels/$channel/messages" "$SB/curl.log"; then
  pass "the fifth bad minute posts one line for the discord-bot container"
else
  fail "bot post: $(cat "$SB/curl.log")"
fi
dstate running discord-bot
for _ in 1 2 3 4 5; do guard >/dev/null; done
if [ "$(posts)" -eq 2 ] && grep -q 'discord-bot container is steady again' "$SB/curl.log"; then pass "five good bot minutes post 'steady again'"; else fail "bot recovery: $(cat "$SB/curl.log")"; fi

# 8c. the assistant GM watcher's cap marker: one line to #gm-bot, once; one more when the marker is gone
new_pi
run_stage >/dev/null
gm="$SB/gmprofile"
mkdir -p "$gm"
guard GUARD_GM_PROFILE="$gm" >/dev/null
if [ "$(posts)" -eq 0 ]; then pass "no cap marker: nothing about the GM link is posted"; else fail "gm link posted without a marker: $(cat "$SB/curl.log")"; fi
echo '{"at":"2026-12-05T20:00:00.000Z"}' >"$gm/link-cap-alert.json"
out="$(guard DRY=1 GUARD_GM_PROFILE="$gm")"; rc=$?
if [ "$rc" -eq 1 ] && echo "$out" | grep -q 'cap marker present' && [ "$(posts)" -eq 0 ]; then pass "DRY=1: the marker makes the check exit 1 and posts nothing"; else fail "dry marker (exit $rc): $out"; fi
guard GUARD_GM_PROFILE="$gm" >/dev/null
guard GUARD_GM_PROFILE="$gm" >/dev/null
if [ "$(posts)" -eq 1 ] && grep -q 'no GM connection' "$SB/curl.log" && grep -q 'AI tools will not work' "$SB/curl.log" && grep -q 'gm-browser' "$SB/curl.log"; then
  pass "the marker posts one plain line, once"
else
  fail "gm link post: $(cat "$SB/curl.log")"
fi
rm -f "$gm/link-cap-alert.json"
guard GUARD_GM_PROFILE="$gm" >/dev/null
guard GUARD_GM_PROFILE="$gm" >/dev/null
if [ "$(posts)" -eq 2 ] && grep -q 'have their GM connection again' "$SB/curl.log"; then pass "the marker gone posts 'connection again', once"; else fail "gm link recovery: $(cat "$SB/curl.log")"; fi
dstate restarting gm-browser
for _ in 1 2 3 4 5; do guard GUARD_GM_PROFILE="$gm" >/dev/null; done
if [ "$(posts)" -eq 3 ] && grep -q 'gm-browser container is not steady' "$SB/curl.log" && grep -q 'GM link of the AI tools' "$SB/curl.log"; then
  pass "a bad gm-browser container's line names the GM link"
else
  fail "gm-browser text: $(cat "$SB/curl.log")"
fi
# a frozen page has its own line and its own recovery; an unhealthy gm-browser adds no second line while a marker stands
new_pi
run_stage >/dev/null
gm="$SB/gmprofile"
mkdir -p "$gm"
echo '{}' >"$gm/page-cap-alert.json"
dstate running gm-browser
echo unhealthy >"$FAKE_DOCKER_DIR/health-gm-browser"
out="$(guard DRY=1 GUARD_GM_PROFILE="$gm")"
echo "$out" | grep -q 'gm-browser status=running.*health=unhealthy -> ok' || fail "marker should hide the unhealthy line: $out"
for _ in 1 2 3 4 5 6; do guard GUARD_GM_PROFILE="$gm" >/dev/null; done
if [ "$(posts)" -eq 1 ] && grep -q 'GM browser of the AI tools is frozen' "$SB/curl.log" && ! grep -q 'not steady' "$SB/curl.log"; then
  pass "the page cap posts its own line once, and an unhealthy gm-browser adds no second line"
else
  fail "gm page post: $(cat "$SB/curl.log")"
fi
rm -f "$gm/page-cap-alert.json"
guard GUARD_GM_PROFILE="$gm" >/dev/null
if [ "$(posts)" -eq 2 ] && grep -q 'GM browser of the AI tools answers again' "$SB/curl.log"; then pass "the page marker gone posts its own recovery"; else fail "gm page recovery: $(cat "$SB/curl.log")"; fi

# 8c. the tunnel (cloudflared) container: absent is skipped, present is watched like the others
new_pi
run_stage >/dev/null
out="$(guard DRY=1)"
if echo "$out" | grep -q 'containers: checked 4' && ! echo "$out" | grep -q 'tunnel'; then pass "no tunnel container: the guard checks four and says nothing about the tunnel"; else fail "tunnel absent: $out"; fi
dstate running tunnel
out="$(guard DRY=1)"
if echo "$out" | grep -q 'containers: checked 5' && echo "$out" | grep -q 'tunnel status=running'; then pass "tunnel container present: the guard checks it"; else fail "tunnel present: $out"; fi
dstate restarting tunnel
for _ in 1 2 3 4; do guard >/dev/null; done
if [ "$(posts)" -eq 0 ]; then pass "four bad tunnel minutes post nothing"; else fail "tunnel posted early: $(cat "$SB/curl.log")"; fi
guard >/dev/null
if [ "$(posts)" -eq 1 ] && grep -q 'tunnel container is not steady' "$SB/curl.log" && grep -q "channels/$channel/messages" "$SB/curl.log"; then
  pass "the fifth bad minute posts one line for the tunnel container"
else
  fail "tunnel post: $(cat "$SB/curl.log")"
fi
dstate running tunnel
for _ in 1 2 3 4 5; do guard >/dev/null; done
if [ "$(posts)" -eq 2 ] && grep -q 'tunnel container is steady again' "$SB/curl.log"; then pass "five good tunnel minutes post 'steady again'"; else fail "tunnel recovery: $(cat "$SB/curl.log")"; fi

# 9. a silent daemon
new_pi
run_stage >/dev/null
dstate restarting foundry
touch "$SB/t/dockerdown"
for _ in 1 2 3 4 5 6; do out="$(guard)"; rc=$?; done
rm -f "$SB/t/dockerdown"
if [ "$rc" -eq 0 ] && echo "$out" | grep -q 'the Docker daemon does not answer' && [ "$(posts)" -eq 0 ]; then pass "a silent daemon: the run says so and posts nothing"; else fail "daemon down (exit $rc): $out"; fi

# 10. alert.sh limits
: >"$SB/curl.log"
out="$( (export PATH="$BIN:$PATH" DISCORD_TOKEN="$token" GAMENIGHT_WATCH_CHANNEL_ID="$channel"; "$dest/alert.sh" container 'x;rm' restarting; "$dest/alert.sh" container foundry 'bad reason'; "$dest/alert.sh" container-ok '../x') 2>&1)"
if [ "$(posts)" -eq 0 ] && [ "$(echo "$out" | grep -c refusing)" -eq 3 ]; then pass "alert.sh refuses an odd container name or reason"; else fail "alert limits: $out"; fi
if ! grep -rq "$token" "$unit_dir" "$dest"; then pass "no unit or script holds the token"; else fail "token in files"; fi

# 10b. the backup alert names the way back that fits the stack: docker start on Compose (the disabled foundry.service file would start a
# second Foundry on the same data), systemctl start on units
# The alert runs as the foundry user, which cannot use the Docker socket: the stand-in docker refuses everything and the stack is
# told by the unit's wants symlink alone (no symlink = foundry.service disabled = cut over).
printf '%s\n' '#!/usr/bin/env bash' 'echo permission denied >&2' 'exit 1' >"$BIN/docker"
chmod +x "$BIN/docker"
mkdir -p "$SB/wants"
: >"$SB/curl.log"
(export PATH="$BIN:$PATH" DISCORD_TOKEN="$token" GAMENIGHT_WATCH_CHANNEL_ID="$channel" FOUNDRY_WANTS_DIR="$SB/wants"; "$dest/alert.sh" unit foundry-backup.service) >/dev/null 2>&1
if [ "$(posts)" -eq 1 ] && grep -q 'if Foundry is down, docker start foundry-ai-tool-pi-foundry-1;' "$SB/curl.log" && ! grep -q 'systemctl start foundry.service' "$SB/curl.log"; then
  pass "the backup alert on Compose (docker unreachable, foundry.service disabled) names docker start, not foundry.service"
else fail "backup alert on Compose: $(cat "$SB/curl.log")"; fi
: >"$SB/curl.log"
touch "$SB/wants/foundry.service"
(export PATH="$BIN:$PATH" DISCORD_TOKEN="$token" GAMENIGHT_WATCH_CHANNEL_ID="$channel" FOUNDRY_WANTS_DIR="$SB/wants"; "$dest/alert.sh" unit foundry-backup.service) >/dev/null 2>&1
rm -f "$SB/wants/foundry.service"
if [ "$(posts)" -eq 1 ] && grep -q 'if Foundry is down, systemctl start foundry.service;' "$SB/curl.log"; then
  pass "the backup alert with foundry.service enabled keeps the systemctl line"
else fail "backup alert on units: $(cat "$SB/curl.log")"; fi

# 11. UNDO
: >"$FAKE_DOCKER_DIR/events"
: >"$FAKE_DOCKER_CALLS"
out="$(run_stage UNDO=1)"; rc=$?
if [ "$rc" -eq 0 ] && [ ! -e "$dest" ] && [ ! -e "$unit_dir/foundry-ai-tool-container-guard.service" ] && [ ! -e "$unit_dir/foundry-ai-tool-container-guard.timer" ] &&
  [ -z "$(cat "$FAKE_DOCKER_DIR/events")" ] && ! grep -qE '^docker (stop|restart|rm|compose)' "$FAKE_DOCKER_CALLS"; then
  pass "UNDO removes the container guard and touches no container"
else
  fail "undo (exit $rc): $out"
fi

[ "$fails" -eq 0 ] && echo "ALL SCENARIOS OK" || exit 1
