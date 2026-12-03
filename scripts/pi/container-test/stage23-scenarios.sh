#!/usr/bin/env bash
# Pi stage 23 (scripts/pi/remote/23-docker.sh, Docker and the images for deploy/pi/compose.yml) in a Debian 13 ARM64
# container with the real lib.sh and stand-ins for apt, dpkg, docker, systemctl, tailscale and id. Everything the stage writes
# goes into a sandbox folder (lib.sh's paths are pointed there after it is sourced), so the scenarios change nothing outside
# /tmp and also run in Git Bash. Each scenario starts from a fresh fake Pi; the last line is ALL SCENARIOS OK when every one passed:
#   docker run --rm --platform linux/arm64 -v "<repo>:/repo:ro" <IMAGE> bash /repo/scripts/pi/container-test/stage23-scenarios.sh
# (scripts/pi/docker-compose.test.mjs runs it with PI_STAGE23_CONTAINER=1.) STAGE=<file> runs it against another copy of the script.
# Scenarios: dry run; refusals (no compose.yml in the checkout, no snapshot, no foundry user); a first run on trixie names
# (docker.io, docker-compose, docker-buildx) with the .env, the build and no start; a second run; extra .env lines kept; the
# compose-v2 name preferred; apt-get update only without candidates; Compose too old; a failing build; SKIP_BUILD; the node
# and unit-file sources of the tailnet name; no group change for any user.
set -uo pipefail
. "$(dirname "${BASH_SOURCE[0]:-/nonexistent}")/lib.sh" || { echo "REFUSED: container-test/lib.sh not found"; exit 98; }

REPO="${REPO:-/repo}"
STAGE="${STAGE:-$REPO/scripts/pi/remote/23-docker.sh}"
LIB="$REPO/scripts/pi/remote/lib.sh"
LIBSTACK="$(dirname "$LIB")/lib-stack.sh" # the Compose helpers, piped after lib.sh (pi-lib-split)

root="$(mktemp -d)"
trap 'rm -rf "${root:?}"' EXIT

# A fresh fake Pi in $SB: stand-in commands in $BIN, state in $FAKE, the tool checkout, DietPi's snapshot stats.
new_pi() { # opts: nocompose, nosnapshot, nouser, v2
  SB="$root/pi.$((++n))"
  BIN="$SB/bin"
  FAKE="$SB/fake"
  mkdir -p "$BIN" "$FAKE/pkgs" "$SB/tool/app/deploy/pi" "$SB/dietpi" "$SB/etc"
  : >"$FAKE/calls"
  if [[ " $* " != *" nocompose "* ]]; then
    : >"$SB/tool/app/deploy/pi/compose.yml"
    : >"$SB/tool/app/deploy/pi/Dockerfile"
  fi
  if [[ " $* " == *" nosnapshot "* ]]; then
    echo "2020-01-01_01:25:00  Backup completed" >"$SB/stats"
  else
    echo "$(date +%F)_01:25:00  Backup completed" >"$SB/stats"
  fi
  if [[ " $* " == *" v2 "* ]]; then
    printf '%s\n' docker.io docker-cli docker-compose-v2 docker-compose docker-buildx >"$FAKE/candidates"
  else
    printf '%s\n' docker.io docker-cli docker-compose docker-buildx >"$FAKE/candidates"
  fi
  [[ " $* " != *" nouser "* ]] && echo 996 >"$FAKE/uid"
  echo 2.26.1 >"$FAKE/compose_version"
  write_stubs
}

write_stubs() {
  # Every stand-in logs its call line to $FAKE/calls.
  stub() { printf '#!/usr/bin/env bash\nF="%s"\necho "%s $*" >>"$F/calls"\n%s\n' "$FAKE" "$1" "$2" >"$BIN/$1"; chmod +x "$BIN/$1"; }
  stub id '
case "$*" in
  "-u") echo 0 ;;
  "-u foundry") [ -f "$F/uid" ] && cat "$F/uid" || exit 1 ;;
  "-g foundry") [ -f "$F/uid" ] && cat "$F/uid" || exit 1 ;;
  *) /usr/bin/id "$@" ;;
esac'
  stub dpkg '[ "$1" = -s ] && [ -f "$F/pkgs/$2" ]'
  stub apt-cache '
if [ "$1" = policy ]; then
  if grep -qx "$2" "$F/candidates" 2>/dev/null; then echo "$2:"; echo "  Installed: (none)"; echo "  Candidate: 1.2.3-1"; else echo "N: Unable to locate package $2" >&2; fi
fi'
  stub apt-get '
case "$1" in
  update) [ ! -f "$F/candidates_after_update" ] || cp "$F/candidates_after_update" "$F/candidates" ;;
  install)
    for a in "$@"; do
      case "$a" in -*|install) continue ;; esac
      touch "$F/pkgs/$a"
    done
    # Debian 13: the `docker` command comes from docker-cli; docker.io only Recommends it (the Pi, 2026-11-15).
    if [ -f "$F/pkgs/docker-cli" ] || [ -f "$F/cli-bundled" ]; then cp "$F/docker-stub" "$(dirname "$0")/docker"; fi
    touch "$F/active-docker.service"
    ;;
esac'
  stub systemctl '
u=""; for a in "$@"; do case "$a" in *.service) u="$a" ;; esac; done
case "$1" in
  is-active) [ -f "$F/active-$u" ] && { [ "$2" = --quiet ] || echo active; exit 0; } || { [ "$2" = --quiet ] || echo inactive; exit 3; } ;;
  start|restart) touch "$F/active-$u" ;;
  show) ;;
esac
exit 0'
  stub tailscale '
[ -f "$F/no-tailscale" ] && exit 1
if [ "$1" = status ] && [ "$2" = --json ]; then
  printf "{\n  \"Self\": {\n    \"DNSName\": \"pi.tail1234.ts.net.\",\n    \"HostName\": \"pi\"\n  },\n  \"Peer\": {\n    \"x\": {\n      \"DNSName\": \"pc.tail1234.ts.net.\"\n    }\n  }\n}\n"
fi
exit 0'
  # The docker stand-in is kept apart: apt-get "installs" it by copying it to bin/ (so "docker not installed" is real).
  printf '#!/usr/bin/env bash\nF="%s"\nSBX="%s"\n' "$FAKE" "$SB" >"$FAKE/docker-stub"
  cat >>"$FAKE/docker-stub" <<'EOF'
echo "docker $*" >>"$F/calls"
case "$1" in
  --version) echo "Docker version 26.1.5, build 1234" ;;
  info)
    [ ! -f "$F/daemon-down" ] || exit 1
    # docker info -f ...LiveRestoreEnabled: "true" from the Nth ask on when live-restore-after holds N, else nothing
    if [ "$2" = -f ] && [ -f "$F/live-restore-after" ]; then
      c=$(($(cat "$F/live-restore-count" 2>/dev/null || echo 0) + 1)); echo "$c" >"$F/live-restore-count"
      if [ "$c" -ge "$(cat "$F/live-restore-after")" ]; then echo true; else echo false; fi
    fi ;;
  image)
    # docker image inspect [--format F] REF; a pulled Syncthing image records its index digest in $F/repodigest (a scenario can
    # write another one or set pull-wrong-digest to fake a re-tagged copy)
    if [ "$2" = inspect ] && [ "$3" = --format ]; then [ -f "$F/images/$5" ] && printf '["syncthing/syncthing@%s"]\n' "$(cat "$F/repodigest")"; exit; fi
    [ "$2" = inspect ] && [ -f "$F/images/$3" ] ;;
  pull)
    [ ! -f "$F/pull-fail" ] || { echo "pull error: network is unreachable"; exit 1; }
    mkdir -p "$F/images/syncthing"; touch "$F/images/$2"
    if [ -f "$F/pull-wrong-digest" ]; then echo "sha256:0000000000000000000000000000000000000000000000000000000000000000" >"$F/repodigest"; else echo "${2#*@}" >"$F/repodigest"; fi ;;
  ps) [ ! -f "$F/containers-up" ] || echo c0ffee123456 ;;
  compose)
    shift
    [ "$1" = version ] && { cat "$F/compose_version"; exit 0; }
    shift 2 # -f FILE
    case "$1" in
      build)
        [ ! -f "$F/build-fail" ] || { echo "build error: something broke"; exit 1; }
        mkdir -p "$F/images"
        for i in foundry-ai-tool-pi/foundry:local foundry-ai-tool-pi/app:local foundry-ai-tool-pi/gm-browser:local; do mkdir -p "$F/images/$(dirname "$i")"; touch "$F/images/$i"; done
        ;;
      config) printf 'foundry-ai-tool-pi/foundry:local\nfoundry-ai-tool-pi/app:local\nfoundry-ai-tool-pi/gm-browser:local\n' ;;
      up) echo "STARTED" >>"$F/calls" ;;
    esac
    ;;
esac
EOF
  chmod +x "$FAKE/docker-stub"
}

# Runs the stage in a sandbox; env assignments as arguments. Output and "rc=N" go to $OUT and $RC.
run_stage() {
  local f="$SB/run.sh" kv
  {
    cat "$LIB" "$LIBSTACK"
    printf '%s\n' "have_systemd() { return 0; }" "sleep() { :; }" \
      "TOOL_DIR=$SB/tool" "TOOL_ETC=$SB/etc" "TOOL_DATA=$SB/data" "NODE_DIR=$SB/node24"
    cat "$STAGE"
  } >"$f"
  OUT="$(
    for kv in "$@"; do export "${kv?}"; done
    export PATH="$BIN:$PATH" DIETPI_DIR="$SB/dietpi" DIETPI_BACKUP_STATS="$SB/stats" DASHBOARD_UNIT="$SB/etc/dashboard.service" DOCKER_DAEMON_JSON="$SB/etc/docker-daemon.json"
    bash "$f" 2>&1
  )"
  RC=$?
  CALLS="$(cat "$FAKE/calls")"
}
envf() { echo "$SB/tool/app/deploy/pi/.env"; }
n=0

# 1. dry run
new_pi
run_stage DRY_RUN=1
if [ "$RC" -eq 0 ] && echo "$OUT" | grep -q 'dry run' && echo "$OUT" | grep -q 'docker.io' && [ ! -e "$(envf)" ] &&
  ! echo "$CALLS" | grep -qE 'apt-get (install|update)|compose.* build'; then pass "dry run prints the plan and changes nothing"; else fail "dry run (rc $RC): $OUT"; fi
if echo "$OUT" | grep -q 'would write .*docker-daemon.json: live-restore true' && [ ! -e "$SB/etc/docker-daemon.json" ]; then pass "dry run names the daemon.json it would write"; else fail "dry run daemon.json line: $OUT"; fi

# 2. refusals
new_pi nocompose
run_stage
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'compose.yml is missing' && ! echo "$CALLS" | grep -q apt-get; then pass "no compose.yml in the checkout is refused"; else fail "nocompose (rc $RC): $OUT"; fi
new_pi nosnapshot
run_stage
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'no dietpi-backup snapshot' && ! echo "$CALLS" | grep -q apt-get && [ ! -e "$(envf)" ]; then pass "no snapshot from today: nothing installed or written"; else fail "nosnapshot (rc $RC): $OUT"; fi
new_pi nouser
run_stage
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'foundry user does not exist' && ! echo "$CALLS" | grep -q apt-get; then pass "no foundry user is refused"; else fail "nouser (rc $RC): $OUT"; fi

# 3. first run on trixie names
new_pi
run_stage
if [ "$RC" -eq 0 ]; then pass "first run exits 0"; else fail "first run (rc $RC): $OUT"; fi
if [ -f "$FAKE/pkgs/docker.io" ] && [ -f "$FAKE/pkgs/docker-cli" ] && [ -f "$FAKE/pkgs/docker-compose" ] && [ -f "$FAKE/pkgs/docker-buildx" ] && [ ! -f "$FAKE/pkgs/docker-compose-v2" ]; then
  pass "installs docker.io, docker-cli, docker-compose and docker-buildx (trixie names)"
else
  fail "packages: $(ls "$FAKE/pkgs")"
fi
if ! echo "$CALLS" | grep -q 'apt-get update'; then pass "no apt-get update when the candidates are known"; else fail "apt-get update ran: $CALLS"; fi
if grep -qx 'FOUNDRY_UID=996' "$(envf)" && grep -qx 'FOUNDRY_GID=996' "$(envf)" && grep -qx 'DASHBOARD_ALLOWED_HOSTS=pi.tail1234.ts.net' "$(envf)"; then
  pass ".env has the foundry ids and the tailnet name (Self, not the peer)"
else
  fail ".env: $(cat "$(envf)")"
fi
if echo "$CALLS" | grep -q 'docker compose -f deploy/pi/compose.yml build' && ! echo "$CALLS" | grep -qE 'STARTED|compose.* (up|down|start)'; then pass "builds the images and starts nothing"; else fail "calls: $CALLS"; fi
if echo "$CALLS" | grep -q 'systemctl enable docker.service' && ! echo "$CALLS" | grep -qE 'usermod|adduser|gpasswd|groupadd'; then pass "enables docker.service, changes no user"; else fail "calls: $CALLS"; fi
if echo "$OUT" | grep -q 'image foundry-ai-tool-pi/app:local'; then pass "reports each built image"; else fail "images: $OUT"; fi

if grep -q '"live-restore": true' "$SB/etc/docker-daemon.json" 2>/dev/null; then pass "a missing daemon.json gets live-restore"; else fail "daemon.json: $(cat "$SB/etc/docker-daemon.json" 2>&1)"; fi
# the file goes in through a .new file, so no .new is left behind
if [ ! -e "$SB/etc/docker-daemon.json.new" ]; then pass "no daemon.json.new is left after the write"; else fail "daemon.json.new left"; fi
# a move that leaves a broken file: the stage removes it and stops, so dockerd is not left with a file it cannot parse
new_pi
printf '#!/usr/bin/env bash\nlast="${@: -1}"\nrm -f "${@: -2:1}"\nprintf "{\\n" >"$last"\nexit 0\n' >"$BIN/mv"
chmod +x "$BIN/mv"
run_stage
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'incomplete after the move' && [ ! -e "$SB/etc/docker-daemon.json" ] && [ ! -e "$SB/etc/docker-daemon.json.new" ]; then pass "a daemon.json that is broken after the move is removed and the stage stops"; else fail "daemon.json broken (rc $RC): $OUT"; fi
# a .new file that cannot be written completely: the stage stops before anything is moved
new_pi
mkdir -p "$SB/etc/docker-daemon.json.new"
run_stage
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'could not be written completely' && [ ! -e "$SB/etc/docker-daemon.json" ]; then pass "a daemon.json.new that cannot be written stops the stage with no daemon.json"; else fail "daemon.json.new blocked (rc $RC): $OUT"; fi
# the reload is read back a few times: LiveRestoreEnabled turns true on the third ask
new_pi
echo 3 >"$FAKE/live-restore-after"
run_stage
if [ "$RC" -eq 0 ] && echo "$OUT" | grep -q 'live-restore is on (docker info)' && [ "$(cat "$FAKE/live-restore-count")" = 3 ]; then pass "docker info is asked again until live-restore reads true"; else fail "live-restore retry (rc $RC, asks $(cat "$FAKE/live-restore-count" 2>/dev/null)): $OUT"; fi
# an existing daemon.json is never rewritten: with live-restore it is accepted, without it only a warning
new_pi
printf '{"log-level": "warn"}\n' >"$SB/etc/docker-daemon.json"
run_stage
if [ "$RC" -eq 0 ] && [ "$(cat "$SB/etc/docker-daemon.json")" = '{"log-level": "warn"}' ] && echo "$OUT" | grep -q 'exists without "live-restore": true'; then pass "an existing daemon.json is kept and the missing live-restore is a warning"; else fail "daemon.json kept (rc $RC): $OUT"; fi

# 3b. Debian 13 splits the command into docker-cli: without that package there is no docker and the stage says so;
# an archive without docker-cli (Debian 12) gets the command from docker.io
new_pi
printf '%s\n' docker.io docker-compose docker-buildx >"$FAKE/candidates"
run_stage
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'docker is not on PATH after the install' && [ ! -f "$FAKE/pkgs/docker-cli" ]; then pass "no docker-cli candidate and no docker command: the stage stops with the reason"; else fail "nocli (rc $RC): $OUT"; fi
new_pi
printf '%s\n' docker.io docker-compose docker-buildx >"$FAKE/candidates"
touch "$FAKE/cli-bundled"
run_stage
if [ "$RC" -eq 0 ] && [ ! -f "$FAKE/pkgs/docker-cli" ]; then pass "an archive without docker-cli (docker.io bundles the command) still works"; else fail "bundled (rc $RC): $OUT"; fi

# 4. second run: nothing to install, .env unchanged
before="$(cat "$(envf)")"
: >"$FAKE/calls"
run_stage
if [ "$RC" -eq 0 ] && ! echo "$CALLS" | grep -qE 'apt-get (install|update)' && echo "$OUT" | grep -q 'unchanged' && [ "$(cat "$(envf)")" = "$before" ]; then
  pass "a second run installs nothing and leaves the .env alone"
else
  fail "rerun (rc $RC): $OUT"
fi

# 5. extra .env lines are kept, the three names are rewritten
printf 'FOUNDRY_UID=1\nFOUNDRY_HTTP_PORT=30100\n# an old comment\nDASHBOARD_ALLOWED_HOSTS=old.example\n' >"$(envf)"
run_stage
if [ "$RC" -eq 0 ] && grep -qx 'FOUNDRY_HTTP_PORT=30100' "$(envf)" && grep -qx 'FOUNDRY_UID=996' "$(envf)" && [ "$(grep -c '^FOUNDRY_UID=' "$(envf)")" = 1 ]; then pass "other .env lines are kept, the managed names rewritten once"; else fail "keep (rc $RC): $(cat "$(envf)")"; fi

# 5a. the hosts already in the line (stage 30 writes the GM and player hosts there) are kept after the tailnet name, once
printf 'FOUNDRY_UID=1
DASHBOARD_ALLOWED_HOSTS=pi.tail1234.ts.net,gm.example,player.example
' >"$(envf)"
touch "$FAKE/containers-up"
# FORCE=1: with containers present the stage asks Foundry who is online before building, and the stand-in cannot answer
run_stage FORCE=1
first="$(cat "$(envf)")"
run_stage FORCE=1
if [ "$RC" -eq 0 ] && grep -qx 'DASHBOARD_ALLOWED_HOSTS=pi.tail1234.ts.net,gm.example,player.example' "$(envf)" && [ "$(cat "$(envf)")" = "$first" ]; then
  pass "on containers a rerun keeps the extra hosts of stage 30 and changes nothing the second time"
else
  fail "hosts kept (rc $RC): $(cat "$(envf)") $(echo "$OUT" | tail -n 6)"
fi

# 5a1. a daemon that does not answer counts as "containers may exist": the .env content keeps the vaults folder and the hosts
new_pi
run_stage
touch "$FAKE/daemon-down"
printf 'FOUNDRY_UID=1\nFOUNDRY_AI_PLAYER_VAULTS_DIR=/srv/player-vaults\nDASHBOARD_ALLOWED_HOSTS=pi.tail1234.ts.net,only-env.example\n' >"$(envf)"
fns="$(sed -n '/^stack_is_containers()/,/^}/p;/^bot_status_url()/,/^}/p;/^player_vaults_dir()/,/^}/p;/^build_env_content()/,/^}/p' "$STAGE")"
out="$(
  export PATH="$BIN:$PATH"
  cat "$LIB" - <<EOF | bash -s 2>&1
COMPOSE_LIVE_PROJECT=foundry-ai-tool-pi
env_file="$(envf)"
access_env="$SB/none-access.env"
player_dropin="$SB/none-player.conf"
botstatus_dropin="$SB/none-bot.conf"
uid=996
gid=996
$fns
build_env_content "pi.tail1234.ts.net"
EOF
)"
if echo "$out" | grep -qx 'FOUNDRY_AI_PLAYER_VAULTS_DIR=/srv/player-vaults' && echo "$out" | grep -qx 'DASHBOARD_ALLOWED_HOSTS=pi.tail1234.ts.net,only-env.example'; then
  pass "with a silent Docker daemon the .env content keeps the vaults folder and the hosts"
else
  fail "daemon down content: $out"
fi
rm -f "$FAKE/daemon-down"

# 5a2. a fresh .env (a rebuild or a first cutover) takes the hosts from dashboard-access.env, in order and once, and the player vaults
# folder from the .env when there is no drop-in
new_pi
printf 'GM_DASHBOARD_TOKEN=abc\nDASHBOARD_ALLOWED_HOSTS=gm.example,player.example,pi.tail1234.ts.net\n' >"$SB/etc/dashboard-access.env"
run_stage
if [ "$RC" -eq 0 ] && grep -qx 'DASHBOARD_ALLOWED_HOSTS=pi.tail1234.ts.net,gm.example,player.example' "$(envf)"; then
  pass "a fresh .env takes the Cloudflare hosts from dashboard-access.env after the tailnet name, each once"
else
  fail "access hosts (rc $RC): $(cat "$(envf)")"
fi
first="$(cat "$(envf)")"
run_stage
if [ "$RC" -eq 0 ] && [ "$(cat "$(envf)")" = "$first" ]; then pass "a rerun with the access file changes nothing"; else fail "access rerun: $(cat "$(envf)")"; fi
new_pi
run_stage # a first run installs Docker; the Pi under test already has it, with containers
touch "$FAKE/containers-up"
printf 'FOUNDRY_UID=1\nFOUNDRY_AI_PLAYER_VAULTS_DIR=/srv/player-vaults\n' >"$(envf)"
run_stage FORCE=1
if [ "$RC" -eq 0 ] && grep -qx 'FOUNDRY_AI_PLAYER_VAULTS_DIR=/srv/player-vaults' "$(envf)" && [ "$(grep -c '^FOUNDRY_AI_PLAYER_VAULTS_DIR=' "$(envf)")" = 1 ]; then
  pass "on containers without a drop-in the .env player vaults folder is kept, as the bot URL is"
else
  fail "vaults fallback (rc $RC): $(cat "$(envf)")"
fi
# on units the drop-in decides: no drop-in (stage 21 OFF=1) and an old .env value means empty; hosts the access file no longer lists go
new_pi
printf 'FOUNDRY_UID=1\nFOUNDRY_AI_PLAYER_VAULTS_DIR=/srv/player-vaults\nDASHBOARD_ALLOWED_HOSTS=pi.tail1234.ts.net,gone.example,gm.example\n' >"$(envf)"
printf 'DASHBOARD_ALLOWED_HOSTS=gm.example\n' >"$SB/etc/dashboard-access.env"
run_stage
if [ "$RC" -eq 0 ] && grep -qx 'FOUNDRY_AI_PLAYER_VAULTS_DIR=' "$(envf)" && grep -qx 'DASHBOARD_ALLOWED_HOSTS=pi.tail1234.ts.net,gm.example' "$(envf)"; then
  pass "on units the drop-in decides the vaults folder and the access file the hosts (an UNDO there is not undone by the .env)"
else
  fail "units fallback (rc $RC): $(cat "$(envf)")"
fi
# one bad character in the access file loses only that source
new_pi
run_stage
touch "$FAKE/containers-up"
printf 'DASHBOARD_ALLOWED_HOSTS=pi.tail1234.ts.net,keep.example\n' >"$(envf)"
printf 'DASHBOARD_ALLOWED_HOSTS=bad host;x\n' >"$SB/etc/dashboard-access.env"
run_stage FORCE=1
if [ "$RC" -eq 0 ] && grep -qx 'DASHBOARD_ALLOWED_HOSTS=pi.tail1234.ts.net,keep.example' "$(envf)"; then
  pass "an odd character in the access file drops that source only"
else
  fail "bad access file (rc $RC): $(cat "$(envf)")"
fi

# 5b. the recovery state of the 2026-11-15 Pi: docker.io installed without the command, docker-cli has a candidate
new_pi
touch "$FAKE/pkgs/docker.io"
run_stage
if [ "$RC" -eq 0 ] && [ -f "$FAKE/pkgs/docker-cli" ] && [ -f "$FAKE/pkgs/docker-compose" ]; then pass "docker.io without the docker command: the rerun installs docker-cli"; else fail "recovery (rc $RC): $OUT"; fi

# 5c. the dry run names only the packages that have a candidate
new_pi
printf '%s\n' docker.io docker-compose >"$FAKE/candidates"
run_stage DRY_RUN=1
if [ "$RC" -eq 0 ] && echo "$OUT" | grep -q 'installs when missing.*: docker.io docker-compose$'; then pass "dry run leaves out docker-cli and docker-buildx without a candidate"; else fail "dry candidates (rc $RC): $OUT"; fi

# 6. compose-v2 name preferred; apt-get update only without candidates
new_pi v2
run_stage
if [ "$RC" -eq 0 ] && [ -f "$FAKE/pkgs/docker-compose-v2" ] && [ ! -f "$FAKE/pkgs/docker-compose" ]; then pass "docker-compose-v2 is preferred when the archive has it"; else fail "v2 (rc $RC): $OUT"; fi
new_pi
: >"$FAKE/candidates"
printf '%s\n' docker.io docker-cli docker-compose >"$FAKE/candidates_after_update"
run_stage
if [ "$RC" -eq 0 ] && echo "$CALLS" | grep -q 'apt-get update' && [ -f "$FAKE/pkgs/docker-compose" ]; then pass "apt-get update runs when no candidate is known"; else fail "update (rc $RC): $OUT"; fi
new_pi
: >"$FAKE/candidates"
run_stage
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'has an install candidate'; then pass "no candidate even after update is an error"; else fail "nocand (rc $RC): $OUT"; fi

# 7. Compose too old, failing build, SKIP_BUILD
new_pi
echo 2.20.1 >"$FAKE/compose_version"
run_stage
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q '2.24.0 or newer'; then pass "Compose older than 2.24 is refused"; else fail "old (rc $RC): $OUT"; fi
new_pi
touch "$FAKE/build-fail"
run_stage
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'image build failed' && echo "$OUT" | grep -q 'build error' && echo "$OUT" | grep -q 'Nothing was started'; then pass "a failing build stops with the log tail"; else fail "buildfail (rc $RC): $OUT"; fi
new_pi
run_stage SKIP_BUILD=1
if [ "$RC" -eq 0 ] && ! echo "$CALLS" | grep -q ' build' && [ -f "$(envf)" ]; then pass "SKIP_BUILD=1 builds nothing"; else fail "skip (rc $RC): $OUT"; fi

# 8. tailnet name sources: node snippet (a stand-in node), the dashboard unit, none
new_pi
mkdir -p "$SB/node24/bin"
printf '#!/usr/bin/env bash\ncat >/dev/null\nprintf node-name.ts.net\n' >"$SB/node24/bin/node"
chmod +x "$SB/node24/bin/node"
run_stage
if grep -qx 'DASHBOARD_ALLOWED_HOSTS=node-name.ts.net' "$(envf)"; then pass "uses node on the tailscale JSON when node exists (as stage 5 does)"; else fail "node: $(cat "$(envf)")"; fi
new_pi
touch "$FAKE/no-tailscale"
printf '[Service]\nEnvironment=DASHBOARD_ALLOWED_HOSTS=unit-name.ts.net\n' >"$SB/etc/dashboard.service"
run_stage
if grep -qx 'DASHBOARD_ALLOWED_HOSTS=unit-name.ts.net' "$(envf)"; then pass "without Tailscale the dashboard unit's value is used"; else fail "unit: $(cat "$(envf)")"; fi
new_pi
touch "$FAKE/no-tailscale"
run_stage
if [ "$RC" -eq 0 ] && grep -qx 'DASHBOARD_ALLOWED_HOSTS=' "$(envf)" && echo "$OUT" | grep -q 'WARNING: no tailnet name'; then pass "no name anywhere: empty value and a warning"; else fail "none (rc $RC): $OUT"; fi

# 9. the Syncthing image (compose profile syncthing): pulled by its pinned digest, the digest checked, nothing started
st_digest=sha256:1914deddb3be7808579f3ce0eb4a1c493daa2f01e8953c2d73ba52ee2b1b418a
st_ref="syncthing/syncthing:1.29.5@$st_digest"
st_compose() { printf '  syncthing:\n    image: %s\n' "$st_ref" >"$SB/tool/app/deploy/pi/compose.yml"; }
new_pi
st_compose
run_stage
if [ "$RC" -eq 0 ] && echo "$CALLS" | grep -qxF "docker pull $st_ref" && echo "$OUT" | grep -q "image $st_ref (digest checked)" && ! echo "$CALLS" | grep -qE 'STARTED|compose.* (up|down|start)'; then
  pass "pulls the pinned Syncthing image, checks the digest and starts nothing"
else fail "st pull (rc $RC): $OUT; calls: $CALLS"; fi
run_stage
if [ "$RC" -eq 0 ] && [ "$(echo "$CALLS" | grep -cF 'docker pull')" = 1 ]; then pass "a rerun pulls nothing again (the image is there with the right digest)"; else fail "st rerun (rc $RC): pulls $(echo "$CALLS" | grep -cF 'docker pull')"; fi
new_pi
st_compose
touch "$FAKE/pull-wrong-digest"
run_stage
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'recorded digest is not' && echo "$OUT" | grep -q 'nothing was started'; then pass "an image with another digest is refused"; else fail "st wrong digest (rc $RC): $OUT"; fi
new_pi
st_compose
touch "$FAKE/pull-fail"
run_stage
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'pulling .* failed' && echo "$OUT" | grep -q 'Nothing was started'; then pass "a failing pull stops with a clear line"; else fail "st pull fail (rc $RC): $OUT"; fi
new_pi
run_stage
if [ "$RC" -eq 0 ] && echo "$OUT" | grep -q 'no pinned Syncthing image' && ! echo "$CALLS" | grep -qF 'docker pull'; then pass "a checkout from before the service warns and pulls nothing"; else fail "st old checkout (rc $RC): $OUT"; fi
new_pi
st_compose
run_stage DRY_RUN=1
if [ "$RC" -eq 0 ] && echo "$OUT" | grep -q 'would pull the pinned Syncthing image' && ! echo "$CALLS" | grep -qF 'docker pull'; then pass "dry run names the pull and pulls nothing"; else fail "st dry (rc $RC): $OUT"; fi

if [ "$fails" -eq 0 ]; then echo "ALL SCENARIOS OK"; else echo "$fails scenario check(s) FAILED"; exit 1; fi
