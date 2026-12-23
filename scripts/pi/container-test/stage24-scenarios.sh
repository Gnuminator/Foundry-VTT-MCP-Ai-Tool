#!/usr/bin/env bash
# Pi stage 24 (scripts/pi/remote/24-compose.sh, MODE=status|up|down|cutover|rollback) in a Debian 13 ARM64 container with the real
# lib.sh and stand-ins for systemctl, docker (compose ps/up/down/config, inspect, logs), ss and tailscale-free state. The stand-ins
# keep the units and the containers as files, so a cutover really flips them and a rollback really flips them back. Everything
# the stage writes goes into a sandbox folder (lib.sh's paths are pointed there after it is sourced); the scenarios change
# nothing outside /tmp and also run in Git Bash. The last line is ALL SCENARIOS OK when every one passed:
#   docker run --rm --platform linux/arm64 -v "<repo>:/repo:ro" <IMAGE> bash /repo/scripts/pi/container-test/stage24-scenarios.sh
# (scripts/pi/docker-compose.test.mjs runs it with PI_STAGE23_CONTAINER=1.) STAGE=<file> runs it against another copy of the script.
# Scenarios: bad MODE; status (clean, and a unit next to the stack = exit 1); up refused on live ports and on the live data folder
# while a unit runs, up on rehearsal ports beside the units, up with the units off, up on a busy port, up unhealthy, up without a
# snapshot; down (quiet check, the Assistant GM not counted); cutover (order of the stops, the record, the start), unhealthy ->
# automatic rollback, players online, no snapshot, a control port beyond loopback, a unit that will not stop, a port that stays
# busy, a rerun, a dry run; rollback (order, only the recorded units, a stack that will not go down); 19 a closed stdout;
# 20 up on the live ports refused, a rehearsal left running seen by status and down; 21 a rehearsal on live data folders or on
# one live port, a dry run writes no log, the cutover record is cleared after a rollback.
set -uo pipefail
. "$(dirname "${BASH_SOURCE[0]:-/nonexistent}")/lib.sh" || { echo "REFUSED: container-test/lib.sh not found"; exit 98; }

REPO="${REPO:-/repo}"
STAGE="${STAGE:-$REPO/scripts/pi/remote/24-compose.sh}"
LIB="$REPO/scripts/pi/remote/lib.sh"
LIBSTACK="$(dirname "$LIB")/lib-stack.sh" # the Compose helpers, piped after lib.sh (pi-lib-split)

root="$(mktemp -d)"
trap 'rm -rf "${root:?}"' EXIT
n=0
all_units="foundry.service foundry-ai-tool-bridge.service foundry-ai-tool-dashboard.service foundry-ai-tool-gm-browser.service"
botu=foundry-ai-tool-discord-bot.service
tunu=foundry-ai-tool-cloudflared.service
stu=foundry-ai-tool-syncthing.service
# A token-shaped file (base64 of {"a":..,"t":..,"s":..}); the secret part is the marker the scenarios grep every output for.
TUNSECRET=ZZsecretmarkerZZ

new_pi() { # opts: nosnapshot, nobrowser (no Assistant GM unit)
  SB="$root/pi.$((++n))"
  BIN="$SB/bin"
  FAKE="$SB/fake"
  mkdir -p "$BIN" "$FAKE/c" "$FAKE/logs" "$SB/tool/app/deploy/pi" "$SB/etc" "$SB/data" "$SB/foundry-app" "$SB/foundry-data" "$SB/dietpi"
  : >"$FAKE/calls"
  : >"$SB/tool/app/deploy/pi/compose.yml"
  echo "FOUNDRY_UID=996" >"$SB/tool/app/deploy/pi/.env"
  : >"$SB/etc/bridge.env"
  echo 0 >"$FAKE/online"
  echo 0 >"$FAKE/ctl_rc"
  if [[ " $* " == *" nosnapshot "* ]]; then echo "2020-01-01_01:25:00  Backup completed" >"$SB/stats"; else echo "$(date +%F)_01:25:00  Backup completed" >"$SB/stats"; fi
  local u
  for u in $all_units; do
    [[ "$u" == *gm-browser* && " $* " == *" nobrowser "* ]] && continue
    touch "$FAKE/exists-$u" "$FAKE/enabled-$u" "$FAKE/active-$u"
  done
  # opt "bot": the recorder bot as a running unit with a token, the image and the backup pulls folder in place
  if [[ " $* " == *" bot "* ]]; then
    touch "$FAKE/exists-$botu" "$FAKE/enabled-$botu" "$FAKE/active-$botu"
    echo "DISCORD_TOKEN=abcdefghijklmnop" >"$SB/etc/discord-bot.env"
    echo "FOUNDRY_AI_BOT_STATUS_PORT=31420" >>"$SB/etc/discord-bot.env"
    mkdir -p "$SB/pulls"
  fi
  # opt "tunnel": the Cloudflare tunnel as a running unit with a token file of the right shape
  if [[ " $* " == *" tunnel "* ]]; then
    touch "$FAKE/exists-$tunu" "$FAKE/enabled-$tunu" "$FAKE/active-$tunu"
    printf '{"a":"acct","t":"tun","s":"%s"}' "$TUNSECRET" | base64 | tr -d '\n' >"$SB/etc/cloudflared-token"
  fi
  # opt "syncthing": Syncthing as a running unit, with its settings (the "unit" side of the CLI stand-in) and the obsidian folder
  if [[ " $* " == *" syncthing "* ]]; then
    touch "$FAKE/exists-$stu" "$FAKE/enabled-$stu" "$FAKE/active-$stu"
    mkdir -p "$SB/data/obsidian/gm" "$FAKE/st/unit"
    local d="$FAKE/st/unit"
    echo TU7ANNM-EUV2WPV-AAAAAAA-BBBBBBB-CCCCCCC-DDDDDDD-EEEEEEE-Z47EVAC >"$d/id"
    echo 127.0.0.1:8384 >"$d/gui"
    printf '%s\n' TU7ANNM-EUV2WPV GA2KV7T-AAAAAAA 2N5YJN4-BBBBBBB >"$d/devices"
    echo foundry-gm-vault >"$d/folders"
    echo "$SB/data/obsidian/gm" >"$d/f-foundry-gm-vault-path"
    echo sendreceive >"$d/f-foundry-gm-vault-type"
    cp "$d/devices" "$d/f-foundry-gm-vault-devices"
    echo false >"$d/opt-natenabled"; echo -1 >"$d/opt-uraccepted"; echo false >"$d/opt-crenabled"
    echo true >"$d/opt-global-ann-enabled"; echo true >"$d/opt-local-ann-enabled"; echo true >"$d/opt-relays-enabled"
  fi
  write_stubs
}

write_stubs() {
  cat >"$BIN/curl" <<EOF
#!/usr/bin/env bash
F="$FAKE"
EOF
  cat >>"$BIN/curl" <<'EOF'
# cloudflared's /ready: connected while its container runs (and is not marked notready) or its unit is active
echo "curl $*" >>"$F/calls"
# Syncthing's REST db/status of a folder (the key comes on stdin and is never looked at): state and needTotalItems from files
case "$*" in
  *rest/db/status*)
    cat >/dev/null
    u="${@: -1}"; fid="${u##*folder=}"
    echo "{ \"state\": \"$(cat "$F/st/fstate-$fid" 2>/dev/null || echo idle)\", \"needTotalItems\": $(cat "$F/st/fneed-$fid" 2>/dev/null || echo 0) }"
    exit 0 ;;
esac
if { [ -f "$F/c/tunnel" ] && [ ! -f "$F/tunnel-notready" ]; } || [ -f "$F/active-foundry-ai-tool-cloudflared.service" ]; then echo '{"status":200,"readyConnections":4}'; exit 0; fi
exit 22
EOF
  chmod +x "$BIN/curl"
  cat >"$BIN/systemctl" <<EOF
#!/usr/bin/env bash
F="$FAKE"
EOF
  cat >>"$BIN/systemctl" <<'EOF'
echo "systemctl $*" >>"$F/calls"
u=""; now=0
for a in "$@"; do case "$a" in *.service) u="$a" ;; --now) now=1 ;; esac; done
case "$1" in
  is-active) if [ -f "$F/active-$u" ]; then [ "$2" = --quiet ] || echo active; exit 0; else [ "$2" = --quiet ] || echo inactive; exit 3; fi ;;
  is-enabled) if [ -f "$F/enabled-$u" ]; then echo enabled; exit 0; else echo disabled; exit 1; fi ;;
  cat) [ -f "$F/exists-$u" ] ;;
  disable) rm -f "$F/enabled-$u"; if [ "$now" = 1 ] && [ ! -f "$F/stuck-$u" ]; then rm -f "$F/active-$u"; fi ;;
  enable) [ -f "$F/exists-$u" ] || exit 1
    # two copies of one device ID: the Syncthing unit started while its container still exists
    if [ "$u" = foundry-ai-tool-syncthing.service ] && [ -f "$F/c/syncthing" ]; then touch "$F/two-copies"; fi
    touch "$F/enabled-$u"; if [ "$now" = 1 ] && [ ! -f "$F/startfail-$u" ]; then touch "$F/active-$u"; fi ;;
  start | restart) [ -f "$F/startfail-$u" ] || touch "$F/active-$u" ;;
  stop) rm -f "$F/active-$u" ;;
esac
exit 0
EOF
  cat >"$BIN/ss" <<EOF
#!/usr/bin/env bash
F="$FAKE"
EOF
  cat >>"$BIN/ss" <<'EOF'
p="${@: -1}"; p="${p##*:}"
[ ! -f "$F/ss-fail" ] || exit 1 # ss-fail: ss itself fails (port_busy must read that as busy)
if grep -qx "$p" "$F/busy" 2>/dev/null; then echo "LISTEN 0 511 127.0.0.1:$p 0.0.0.0:*"; fi
# busy-tailscale: tailscaled's Tailscale serve listeners, which never go away (ss prints the interface scope)
if grep -qx "$p" "$F/busy-tailscale" 2>/dev/null; then
  echo "LISTEN 0 4096 100.110.82.102%tailscale0:$p 0.0.0.0:*"
  echo "LISTEN 0 4096 [fd7a:115c:a1e0::8b01:52fb]%tailscale0:$p [::]:*"
fi
# busy-tailscale-wild: a wildcard bound to the tailscale device still clashes with the stack's binds
if grep -qx "$p" "$F/busy-tailscale-wild" 2>/dev/null; then echo "LISTEN 0 4096 0.0.0.0%tailscale0:$p 0.0.0.0:*"; fi
exit 0
EOF
  cat >"$BIN/docker" <<EOF
#!/usr/bin/env bash
F="$FAKE"
EOF
  cat >>"$BIN/docker" <<'EOF'
echo "docker $*" >>"$F/calls"
svcs="foundry bridge dashboard gm-browser discord-bot tunnel syncthing"
base="foundry bridge dashboard gm-browser"
case "$1" in
  info) [ ! -f "$F/daemon-down" ] || exit 1 ;;
  image) [ ! -f "$F/missing-image" ] || exit 1
    case "$*" in *syncthing*) [ ! -f "$F/missing-st-image" ] || exit 1 ;; esac ;;
  exec)
    # docker exec [-i] CID CMD...: only the Syncthing container runs commands (the Syncthing CLI stand-in); any other service is a no-op
    shift; [ "${1:-}" != -i ] || shift
    s="${1#cid-}"; shift
    if [ "$s" = syncthing ]; then
      read -r st _ <"$F/c/syncthing" 2>/dev/null || exit 1
      [ "$st" = running ] || exit 1
      export ST_FAKE_WHO=container
      exec "$@" </dev/null
    fi ;;
  ps)
    # docker ps -q|-aq --filter label=com.docker.compose.project=P [--filter label=com.docker.compose.service=S]
    [ ! -f "$F/daemon-down" ] || exit 1
    shift; all=0; proj=""; want=""
    while [ $# -gt 0 ]; do
      case "$1" in
        -aq) all=1 ;;
        --filter) shift
          case "$1" in
            label=com.docker.compose.project=*) proj="${1#label=com.docker.compose.project=}" ;;
            label=com.docker.compose.service=*) want="${1#label=com.docker.compose.service=}" ;;
          esac ;;
      esac
      shift
    done
    for s in $svcs; do
      [ -f "$F/c/$s" ] || continue
      [ "$(cat "$F/p-$s" 2>/dev/null || echo foundry-ai-tool-pi)" = "$proj" ] || continue
      [ -z "$want" ] || [ "$want" = "$s" ] || continue
      read -r st h r <"$F/c/$s"
      [ "$all" = 1 ] || [ "$st" = running ] || continue
      # The real docker ps -q prints container ids, not names: the stand-in uses cid-<service> and strips it again.
      echo "cid-$s"
    done ;;
  update | stop) ;;
  rm) [ ! -f "$F/rm-fail" ] || exit 1
      for a in "$@"; do case "$a" in rm | -f) ;; *) rm -f "$F/c/${a#cid-}" ;; esac; done ;;
  inspect)
    case "$*" in
      *StartedAt*) echo 2026-11-03T10:00:00Z ;;
      *) last="${@: -1}"; cat "$F/c/${last#cid-}" 2>/dev/null || exit 1 ;;
    esac ;;
  logs) last="${@: -1}"; cat "$F/logs/${last#cid-}" 2>/dev/null; exit 0 ;;
  compose)
    proj="$5"
    # compose -f FILE -p PROJECT: like the real thing, it fails when the interpolation needs a .env that is gone
    envf="$(dirname "$3")/.env"
    [ -f "$envf" ] || exit 1
    shift 5
    prof=""
    if [ "$1" = --profile ]; then prof="$2"; shift 2; fi
    case "$1" in
      pull) [ ! -f "$F/pull-fail" ] || exit 1 ;;
      config)
        case "$2" in
          --services) for s in $base; do echo "$s"; done
            # a profiled service is listed only while deploy/pi/.env switches its profile on, as the real compose does
            ! grep -qE '^COMPOSE_PROFILES=.*discord-bot' "$envf" || echo discord-bot
            if grep -qE '^COMPOSE_PROFILES=.*tunnel' "$envf" || [ "$prof" = tunnel ]; then echo tunnel; fi
            ! grep -qE '^COMPOSE_PROFILES=.*syncthing' "$envf" || echo syncthing ;;
          --images) printf 'foundry-ai-tool-pi/foundry:local\nfoundry-ai-tool-pi/app:local\n'
            if grep -qE '^COMPOSE_PROFILES=.*syncthing' "$envf" || [ "$prof" = syncthing ]; then echo 'syncthing/syncthing:1.29.5@sha256:0000000000000000000000000000000000000000000000000000000000000000'; fi ;;
        esac ;;
      up)
        [ ! -f "$F/up-hard-fail" ] || exit 1
        # service names are the arguments that are neither a flag nor a flag's value; none = every service of the active profiles
        names=""; shift
        while [ $# -gt 0 ]; do case "$1" in --wait-timeout) shift ;; -*) ;; *) names="$names $1" ;; esac; shift; done
        if [ -z "$names" ]; then
          names="$base"
          ! grep -qE '^COMPOSE_PROFILES=.*discord-bot' "$envf" || names="$names discord-bot"
          ! grep -qE '^COMPOSE_PROFILES=.*tunnel' "$envf" || names="$names tunnel"
          ! grep -qE '^COMPOSE_PROFILES=.*syncthing' "$envf" || names="$names syncthing"
        fi
        for s in $names; do
          echo "running healthy 0" >"$F/c/$s"; echo "$proj" >"$F/p-$s"
          if [ "$s" = syncthing ]; then
            # the container starts with the unit's home: the same settings, unless a scenario says otherwise
            rm -rf "$F/st/container"; cp -r "$F/st/unit" "$F/st/container" 2>/dev/null || true
            if [ -f "$F/st-mismatch-id" ]; then echo OTHERDEVICE-AAAAAAA >"$F/st/container/id"; fi
            if [ -f "$F/st-mismatch-folder" ]; then echo /elsewhere >"$F/st/container/f-foundry-gm-vault-path"; fi
            if [ -f "$F/st-unhealthy" ]; then echo "running unhealthy 0" >"$F/c/syncthing"; fi
          fi
          if [ "$s" = discord-bot ]; then
            if [ -f "$F/bot-nologin" ]; then rm -f "$F/logs/discord-bot"; else echo "Logged in as Bot#0001" >"$F/logs/discord-bot"; fi
          fi
        done
        if [ -f "$F/tunnel-unhealthy" ] && [ -f "$F/c/tunnel" ]; then echo "running unhealthy 0" >"$F/c/tunnel"; fi
        if [ -f "$F/up-unhealthy" ]; then echo "running unhealthy 0" >"$F/c/bridge"; exit 1; fi
        if [ -f "$F/gm-unhealthy" ]; then echo "running unhealthy 0" >"$F/c/gm-browser"; exit 1; fi ;;
      down)
        [ ! -f "$F/down-fail" ] || exit 1
        for s in $svcs; do
          [ "$(cat "$F/p-$s" 2>/dev/null || echo foundry-ai-tool-pi)" = "$proj" ] && rm -f "$F/c/$s"
        done ;;
    esac ;;
esac
exit 0
EOF
  # Root for require_root; anything else is the real id.
  cat >"$BIN/id" <<'EOF'
#!/usr/bin/env bash
if [ "$*" = "-u" ]; then echo 0; else /usr/bin/id "$@"; fi
EOF
  # pgrep: no container process by default (exit 1 = no match). The image may not have procps at all, and a missing pgrep is
  # "cannot tell", so the stage always gets this stand-in.
  printf '#!/usr/bin/env bash\nexit 1\n' >"$BIN/pgrep"
  # runuser -u USER -- CMD...: the Syncthing CLI the unit way (host binary as the foundry user): answers from the unit's settings
  cat >"$BIN/runuser" <<'EOF'
#!/usr/bin/env bash
shift 3
export ST_FAKE_WHO=unit
exec "$@"
EOF
  # syncthing cli [--home=H] ARGS: a stand-in for the CLI. ST_FAKE_WHO says whether the unit or the container answers; the
  # answers are files under $F/st/<who>/ (id, gui, devices, folders, opt-NAME, f-FOLDER-path|type|devices). It answers nothing
  # when $F/st/<who>/down exists, and for the container only once the compose stand-in has created its folder. The API key
  # is a marker the scenarios grep every output for.
  cat >"$BIN/syncthing" <<EOF
#!/usr/bin/env bash
F="$FAKE"
EOF
  cat >>"$BIN/syncthing" <<'EOF'
d="$F/st/${ST_FAKE_WHO:-unit}"
[ "$1" = cli ] || exit 1
shift
case "$1" in --home=*) shift ;; esac
[ -d "$d" ] && [ ! -f "$d/down" ] || exit 1
# the unit answers only while it is active (and not while a scenario says its CLI is down); the container is checked by docker exec
if [ "${ST_FAKE_WHO:-unit}" = unit ]; then
  [ -f "$F/active-foundry-ai-tool-syncthing.service" ] && [ ! -f "$F/st-unit-down" ] || exit 1
fi
echo "syncthing cli $*" >>"$F/calls"
case "$*" in
  "show system") printf '{\n  "myID": "%s",\n  "uptime": 5\n}\n' "$(cat "$d/id")" ;;
  "config gui raw-address get") cat "$d/gui" ;;
  "config gui apikey get") echo STKEYMARKER-0123456789 ;;
  "config options "*" get") cat "$d/opt-$3" 2>/dev/null || echo false ;;
  "config devices list") cat "$d/devices" ;;
  "config folders list") cat "$d/folders" ;;
  "config folders "*" path get") cat "$d/f-$3-path" ;;
  "config folders "*" type get") cat "$d/f-$3-type" ;;
  "config folders "*" devices list") cat "$d/f-$3-devices" ;;
  *) exit 1 ;;
esac
exit 0
EOF
  chmod +x "$BIN/systemctl" "$BIN/ss" "$BIN/docker" "$BIN/id" "$BIN/pgrep" "$BIN/runuser" "$BIN/syncthing"
}

run_stage() { # env assignments as arguments
  local f="$SB/run.sh" kv
  {
    cat "$LIB" "$LIBSTACK"
    printf '%s\n' "have_systemd() { return 0; }" "sleep() { :; }" \
      "TOOL_DIR=$SB/tool" "TOOL_ETC=$SB/etc" "TOOL_DATA=$SB/data" "NODE_DIR=$SB/node24" \
      "FOUNDRY_APP=$SB/foundry-app" "FOUNDRY_DATA=$SB/foundry-data" "SYSTEM_TRIAL_DIR=$SB/system-trial" \
      'users_online() { cat "'"$FAKE"'/online"; }' \
      'control_port_check() { return "$(cat "'"$FAKE"'/ctl_rc")"; }'
    cat "$STAGE"
  } >"$f"
  OUT="$(
    export TEST_ALLOW_CUTOVER=1
    for kv in "$@"; do export "${kv?}"; done
    export PATH="$BIN:$PATH" DIETPI_DIR="$SB/dietpi" DIETPI_BACKUP_STATS="$SB/stats" PORT_WAIT=1 WAIT_TIMEOUT=5
    unset FOUNDRY_HTTP_PORT_UNSET
    bash "$f" 2>&1
  )"
  RC=$?
  CALLS="$(cat "$FAKE/calls")"
}
running_stack() { local s; for s in foundry bridge dashboard gm-browser; do echo "running healthy 0" >"$FAKE/c/$s"; done; }
unit_on() { [ -f "$FAKE/active-$1" ] && [ -f "$FAKE/enabled-$1" ]; }
unit_off() { [ ! -f "$FAKE/active-$1" ] && [ ! -f "$FAKE/enabled-$1" ]; }
all_on() { local u; for u in "$@"; do unit_on "$u" || return 1; done; }
all_off() { local u; for u in "$@"; do unit_off "$u" || return 1; done; }
stack_gone() { [ -z "$(ls "$FAKE/c")" ]; }
# order_ok PATTERN...: the first line matching each pattern comes later than the one before.
order_ok() {
  local prev=0 cur p
  for p in "$@"; do
    cur="$(echo "$CALLS" | grep -nE -- "$p" | head -n 1 | cut -d: -f1)"
    [ -n "$cur" ] && [ "$cur" -gt "$prev" ] || { echo "order: '$p' not after line $prev"; return 1; }
    prev="$cur"
  done
}
reh="FOUNDRY_HTTP_PORT=30100 BRIDGE_CONTROL_PORT=31614 BRIDGE_LINK_PORT=31615 DASHBOARD_PORT=3300"
bridge=foundry-ai-tool-bridge.service
dash=foundry-ai-tool-dashboard.service
gmb=foundry-ai-tool-gm-browser.service

# 1. MODE
new_pi
run_stage MODE=bogus
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'MODE must be'; then pass "an unknown MODE is refused"; else fail "mode (rc $RC): $OUT"; fi

# 2. status
new_pi
run_stage
if [ "$RC" -eq 0 ] && echo "$OUT" | grep -q 'foundry.service: enabled, active' && echo "$OUT" | grep -q 'foundry: no container' && [ "$(echo "$CALLS" | grep -cE 'systemctl (disable|enable|stop|start)|compose.* (up|down)')" -eq 0 ]; then
  pass "status (the default) reads units and containers and changes nothing"
else fail "status (rc $RC): $OUT"; fi
running_stack
run_stage MODE=status
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'at the same time'; then pass "status fails when a unit and the stack run together"; else fail "status mixed (rc $RC): $OUT"; fi

# 3. up refusals and starts. run_stage exports TEST_ALLOW_CUTOVER=1, so the live-port cases below (up with the units off,
# busy ports, unhealthy, no snapshot) exercise the cutover path of `up`; scenario 20 checks the refusal itself.
new_pi
run_stage MODE=up
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'live port(s) 30000 31414 31415 3000' && ! echo "$CALLS" | grep -q 'compose.* up'; then pass "up is refused on the live ports while a unit runs"; else fail "up live (rc $RC): $OUT"; fi
run_stage MODE=up $reh
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'rehearsal would use a live data folder' && ! echo "$CALLS" | grep -q 'compose.* up'; then pass "up is refused on rehearsal ports with the live data folders"; else fail "up data (rc $RC): $OUT"; fi
run_stage MODE=up $reh FOUNDRY_DATA_DIR="$SB/rfdata" TOOL_DATA_DIR="$SB/data/"
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'rehearsal would use a live data folder' && ! echo "$CALLS" | grep -q 'compose.* up'; then pass "a trailing slash on the live tool data folder does not get past the refusal"; else fail "up data slash (rc $RC): $OUT"; fi
# A rehearsal Foundry folder set to the live tool folder (the other kind) is caught too.
run_stage MODE=up $reh FOUNDRY_DATA_DIR="$SB/data" TOOL_DATA_DIR="$SB/rdata"
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'rehearsal would use a live data folder' && ! echo "$CALLS" | grep -q 'compose.* up'; then pass "the rehearsal Foundry folder on the live tool folder is refused"; else fail "up cross kind (rc $RC): $OUT"; fi
# A relative data folder is refused (compose and this script would resolve it against different folders).
run_stage MODE=up $reh FOUNDRY_DATA_DIR="rfdata" TOOL_DATA_DIR="$SB/rdata"
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'FOUNDRY_DATA_DIR must be an absolute path' && ! echo "$CALLS" | grep -q 'compose.* up'; then pass "a relative data folder is refused"; else fail "up relative (rc $RC): $OUT"; fi
# A quoted value in deploy/pi/.env is unquoted like compose does: the live tool folder in quotes is still refused as live
# data (without the strip it would start with a quote and hit the relative-path refusal instead).
cp "$SB/tool/app/deploy/pi/.env" "$SB/env.bak"
printf 'TOOL_DATA_DIR="%s"\n' "$SB/data" >>"$SB/tool/app/deploy/pi/.env"
run_stage MODE=up $reh FOUNDRY_DATA_DIR="$SB/rfdata"
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'rehearsal would use a live data folder' && ! echo "$CALLS" | grep -q 'compose.* up'; then pass "a quoted .env value is unquoted before the live folder compare"; else fail "up quoted env (rc $RC): $OUT"; fi
cp "$SB/env.bak" "$SB/tool/app/deploy/pi/.env"
# A trailing comment and whitespace in .env are dropped like compose does: the live tool folder with a comment is still refused.
printf 'TOOL_DATA_DIR=%s # live\n' "$SB/data" >>"$SB/tool/app/deploy/pi/.env"
run_stage MODE=up $reh FOUNDRY_DATA_DIR="$SB/rfdata"
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'rehearsal would use a live data folder' && ! echo "$CALLS" | grep -q 'compose.* up'; then pass "a .env value with a trailing comment is read like compose before the live folder compare"; else fail "up env trailing comment (rc $RC): $OUT"; fi
cp "$SB/env.bak" "$SB/tool/app/deploy/pi/.env"
printf '  TOOL_DATA_DIR = %s   # live\n' "$SB/data" >>"$SB/tool/app/deploy/pi/.env"
run_stage MODE=up $reh FOUNDRY_DATA_DIR="$SB/rfdata"
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'rehearsal would use a live data folder' && ! echo "$CALLS" | grep -q 'compose.* up'; then pass "a .env value with a comment and spaces is read like compose before the live folder compare"; else fail "up env comment (rc $RC): $OUT"; fi
# A shell value that is set but empty wins over .env (compose then takes the default, the live folder): a safe .env value
# behind it is not used.
cp "$SB/env.bak" "$SB/tool/app/deploy/pi/.env"
printf 'TOOL_DATA_DIR=%s\n' "$SB/rdata" >>"$SB/tool/app/deploy/pi/.env"
run_stage MODE=up $reh FOUNDRY_DATA_DIR="$SB/rfdata" TOOL_DATA_DIR=
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'rehearsal would use a live data folder' && ! echo "$CALLS" | grep -q 'compose.* up'; then pass "a set-but-empty shell value does not fall through to .env"; else fail "up empty shell (rc $RC): $OUT"; fi
cp "$SB/env.bak" "$SB/tool/app/deploy/pi/.env"
# Compose interpolates $VAR / ${VAR} and reads backslashes in a .env value; the live-folder check does not, so a .env value of
# the seven names with either is refused (key only). A shell value with a $ is no .env value and is not refused here.
printf 'TOOL_DATA_DIR=%s${X}\n' "$SB/data" >>"$SB/tool/app/deploy/pi/.env"
run_stage MODE=up $reh FOUNDRY_DATA_DIR="$SB/rfdata"
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'sets TOOL_DATA_DIR with a \$ or a backslash' && ! echo "$OUT" | grep -q '{X}' && ! echo "$CALLS" | grep -q 'compose.* up'; then pass "a .env value with a \$ is refused by key"; else fail "up env dollar (rc $RC): $OUT"; fi
cp "$SB/env.bak" "$SB/tool/app/deploy/pi/.env"
printf 'FOUNDRY_APP_DIR="%s\\x"\n' "$SB/foundry-app" >>"$SB/tool/app/deploy/pi/.env"
run_stage MODE=up $reh FOUNDRY_DATA_DIR="$SB/rfdata" TOOL_DATA_DIR="$SB/rdata"
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'sets FOUNDRY_APP_DIR with a \$ or a backslash' && ! echo "$CALLS" | grep -q 'compose.* up'; then pass "a .env value with a backslash is refused"; else fail "up env backslash (rc $RC): $OUT"; fi
cp "$SB/env.bak" "$SB/tool/app/deploy/pi/.env"
# A relative data folder with a $ in .env (up refuses both) must not block the way out: rollback and down ignore both rules.
printf 'TOOL_DATA_DIR=rel/${X}\n' >>"$SB/tool/app/deploy/pi/.env"
run_stage MODE=rollback
if [ "$RC" -eq 0 ] && echo "$OUT" | grep -q 'rolled back' && ! echo "$OUT" | grep -q 'must be an absolute path'; then pass "rollback is not blocked by a relative .env data folder"; else fail "rollback relative env (rc $RC): $OUT"; fi
running_stack # the rollback emptied the stack: start one so that stack_gone below proves the down
run_stage MODE=down
if [ "$RC" -eq 0 ] && ! echo "$OUT" | grep -q 'must be an absolute path' && ! echo "$OUT" | grep -q 'with a \$ or a backslash' && ! echo "$CALLS" | grep -q 'compose.* up' && stack_gone; then pass "down is not blocked by a relative .env data folder"; else fail "down relative env (rc $RC): $OUT"; fi
new_pi # rollback changed the units: start the next scenarios from a fresh Pi
# realpath that fails: the check fails closed instead of comparing raw strings.
mkdir -p "$SB/nort"
printf '#!/bin/sh\nexit 1\n' >"$SB/nort/realpath"
chmod +x "$SB/nort/realpath"
run_stage MODE=up $reh FOUNDRY_DATA_DIR="$SB/rfdata" TOOL_DATA_DIR="$SB/rdata" PATH="$SB/nort:$PATH"
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'cannot check the data folders' && ! echo "$CALLS" | grep -q 'compose.* up'; then pass "a failing realpath refuses instead of comparing raw paths"; else fail "up no realpath (rc $RC): $OUT"; fi
mkdir -p "$SB/rfdata" "$SB/rdata"
run_stage MODE=up $reh FOUNDRY_DATA_DIR="$SB/rfdata" TOOL_DATA_DIR="$SB/rdata"
if [ "$RC" -eq 0 ] && echo "$CALLS" | grep -qE 'compose.* up -d --no-build --wait .*foundry bridge dashboard$' && ! echo "$CALLS" | grep -qE 'compose.*--wait.*gm-browser' && ! echo "$CALLS" | grep -qE 'systemctl (disable|enable|stop|start)' && all_on $all_units; then
  pass "a rehearsal comes up beside the running units and touches none of them"
else fail "up rehearsal (rc $RC): $OUT"; fi
new_pi
for u in $all_units; do rm -f "$FAKE/active-$u" "$FAKE/enabled-$u"; done
run_stage MODE=up
if [ "$RC" -eq 0 ] && echo "$CALLS" | grep -q 'compose.* up' && echo "$OUT" | grep -q 'the stack runs and is healthy'; then pass "up on the live ports works while the units are off"; else fail "up off (rc $RC): $OUT"; fi
new_pi
for u in $all_units; do rm -f "$FAKE/active-$u" "$FAKE/enabled-$u"; done
DASH=3000 CTL=31414 # the live dashboard and bridge control ports (one place, so the port-literal ratchet stays down)
echo "$DASH" >"$FAKE/busy"
run_stage MODE=up
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q "port $DASH is already in use" && ! echo "$CALLS" | grep -q 'compose.* up'; then pass "up refuses a port something else holds"; else fail "up busy (rc $RC): $OUT"; fi
new_pi
for u in $all_units; do rm -f "$FAKE/active-$u" "$FAKE/enabled-$u"; done
touch "$FAKE/up-unhealthy"
run_stage MODE=up
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'not healthy' && ! echo "$CALLS" | grep -q 'compose.* down'; then pass "an unhealthy up exits 1 and leaves the stack for a look"; else fail "up unhealthy (rc $RC): $OUT"; fi
new_pi nosnapshot
for u in $all_units; do rm -f "$FAKE/active-$u" "$FAKE/enabled-$u"; done
run_stage MODE=up
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'no dietpi-backup snapshot' && ! echo "$CALLS" | grep -q 'compose.* up'; then pass "up needs a snapshot from today"; else fail "up nosnapshot (rc $RC): $OUT"; fi

# 4. down
new_pi
for u in $all_units; do rm -f "$FAKE/active-$u" "$FAKE/enabled-$u"; done
running_stack
run_stage MODE=down
if [ "$RC" -eq 0 ] && stack_gone && echo "$CALLS" | grep -q 'compose.* down'; then pass "down removes the containers"; else fail "down (rc $RC): $OUT"; fi
running_stack
echo 3 >"$FAKE/online"
: >"$FAKE/calls"
run_stage MODE=down
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'player(s) are online' && ! stack_gone && ! echo "$CALLS" | grep -q 'compose.* down'; then pass "down refuses while players are online"; else fail "down players (rc $RC): $OUT"; fi
echo 1 >"$FAKE/online"
echo '[assistant-gm] joined world' >"$FAKE/logs/gm-browser"
run_stage MODE=down
if [ "$RC" -eq 0 ] && stack_gone; then pass "the joined Assistant GM container is not counted as a player"; else fail "down gm (rc $RC): $OUT"; fi

# 5. cutover, happy path
new_pi
run_stage MODE=cutover
if [ "$RC" -eq 0 ] && all_off $all_units && [ "$(ls "$FAKE" | grep -c '^exists-')" -eq 4 ]; then pass "cutover disables and stops all four units and leaves them installed"; else fail "cutover (rc $RC): $OUT"; fi
if order_ok "disable --now $gmb" "disable --now $dash" "disable --now $bridge" "disable --now foundry.service" 'compose.* up -d --no-build --wait'; then
  pass "units stop in reverse dependency order, then the stack starts"
else fail "order: $CALLS"; fi
if [ "$(wc -l <"$SB/tool/compose-cutover.state")" -eq 4 ] && ! stack_gone && echo "$OUT" | grep -q 'cut over: the stack is healthy'; then pass "the record lists the units that were on, the stack is healthy"; else fail "state: $(cat "$SB/tool/compose-cutover.state" 2>&1) / $OUT"; fi

# 6. a rerun when already cut over, then the manual rollback (one command)
: >"$FAKE/calls"
run_stage MODE=cutover
if [ "$RC" -eq 0 ] && echo "$OUT" | grep -q 'already cut over' && ! echo "$CALLS" | grep -qE 'disable|compose.* (up|down)'; then pass "cutover again changes nothing"; else fail "cutover again (rc $RC): $OUT"; fi
: >"$FAKE/calls"
run_stage MODE=rollback
if [ "$RC" -eq 0 ] && stack_gone && all_on $all_units && echo "$OUT" | grep -q 'rolled back'; then pass "rollback: stack gone, all four units enabled and active"; else fail "rollback (rc $RC): $OUT"; fi
if order_ok 'compose.* down' "enable --now foundry.service" "enable --now $bridge" "enable --now $dash" "enable --now $gmb"; then pass "rollback stops the stack first, then starts the units in dependency order"; else fail "rollback order: $CALLS"; fi

# 7. cutover that does not hold: automatic rollback
new_pi
touch "$FAKE/up-unhealthy"
run_stage MODE=cutover
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'ROLLED BACK' && stack_gone && all_on $all_units; then pass "an unhealthy stack after the wait rolls back by itself"; else fail "auto rollback (rc $RC): $OUT"; fi
if order_ok "disable --now foundry.service" 'compose.* up' 'compose.* down' "enable --now foundry.service" "enable --now $gmb"; then pass "the automatic rollback runs after the failed start, in order"; else fail "auto order: $CALLS"; fi
new_pi
echo 2 >"$FAKE/ctl_rc"
run_stage MODE=cutover
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'ROLLED BACK' && all_on $all_units; then pass "a control port beyond loopback counts as unhealthy"; else fail "ctl (rc $RC): $OUT"; fi
new_pi
echo "$DASH" >"$FAKE/busy"
run_stage MODE=cutover
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'still in use' && all_on $all_units && ! echo "$CALLS" | grep -q 'compose.* up'; then pass "a port that stays busy rolls back before the stack starts"; else fail "busy (rc $RC): $OUT"; fi
new_pi
printf '%s\n%s\n' "$DASH" "$CTL" >"$FAKE/busy-tailscale"
run_stage MODE=cutover
if [ "$RC" -eq 0 ] && all_off $all_units && ! stack_gone && ! echo "$OUT" | grep -q 'still in use'; then pass "Tailscale serve listeners (%tailscale0) on the dashboard and control ports do not hold up the cutover"; else fail "tailscale busy (rc $RC): $OUT"; fi
new_pi
for u in $all_units; do rm -f "$FAKE/active-$u" "$FAKE/enabled-$u"; done
echo "$DASH" >"$FAKE/busy-tailscale"
run_stage MODE=up
if [ "$RC" -eq 0 ] && echo "$CALLS" | grep -q 'compose.* up'; then pass "up ignores a %tailscale0 listener on a live port"; else fail "up tailscale (rc $RC): $OUT"; fi
new_pi
echo "$DASH" >"$FAKE/busy-tailscale"
echo "$DASH" >"$FAKE/busy"
run_stage MODE=cutover
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'still in use' && all_on $all_units; then pass "a loopback listener next to the tailscale ones still counts as busy"; else fail "mixed busy (rc $RC): $OUT"; fi
new_pi
echo "$DASH" >"$FAKE/busy-tailscale-wild"
run_stage MODE=cutover
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'still in use' && all_on $all_units; then pass "a wildcard listener on the tailscale device still counts as busy"; else fail "wild busy (rc $RC): $OUT"; fi
new_pi
touch "$FAKE/ss-fail"
run_stage MODE=cutover
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'still in use' && all_on $all_units; then pass "an ss that fails reads as busy, not free"; else fail "ss fail (rc $RC): $OUT"; fi
new_pi
touch "$FAKE/stuck-foundry.service"
run_stage MODE=cutover
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'still enabled or active' && all_on $all_units && ! echo "$CALLS" | grep -q 'compose.* up'; then pass "a unit that will not stop rolls back; the stack never starts"; else fail "stuck (rc $RC): $OUT"; fi

# 8. cutover refusals change nothing
new_pi
echo 2 >"$FAKE/online"
run_stage MODE=cutover
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'player(s) are online' && ! echo "$CALLS" | grep -qE 'disable|compose.* up' && all_on $all_units; then pass "cutover refuses while players are online"; else fail "cutover players (rc $RC): $OUT"; fi
new_pi nosnapshot
run_stage MODE=cutover
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'no dietpi-backup snapshot' && ! echo "$CALLS" | grep -qE 'disable|compose.* up' && all_on $all_units; then pass "cutover needs a snapshot from today"; else fail "cutover snapshot (rc $RC): $OUT"; fi
new_pi
touch "$FAKE/missing-image"
run_stage MODE=cutover
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'not built' && ! echo "$CALLS" | grep -qE 'disable' && all_on $all_units; then pass "cutover without the images is refused before anything stops"; else fail "cutover images (rc $RC): $OUT"; fi
new_pi
run_stage MODE=cutover DRY_RUN=1
if [ "$RC" -eq 0 ] && echo "$OUT" | grep -q 'dry run' && ! echo "$CALLS" | grep -qE 'disable|compose.* up' && all_on $all_units && [ ! -e "$SB/tool/compose-cutover.state" ]; then pass "cutover DRY_RUN=1 prints the plan and changes nothing"; else fail "cutover dry (rc $RC): $OUT"; fi

# 9. rollback uses the record: no Assistant GM unit was on, so it is not started
new_pi nobrowser
run_stage MODE=cutover
touch "$FAKE/exists-$gmb"
run_stage MODE=rollback
if [ "$RC" -eq 0 ] && all_on foundry.service $bridge $dash && ! unit_on $gmb && ! echo "$CALLS" | grep -q "enable --now $gmb"; then pass "rollback starts only the units cutover recorded"; else fail "record (rc $RC): $OUT"; fi

# 10. rollback with a stack that will not go down starts no unit
new_pi
run_stage MODE=cutover
touch "$FAKE/down-fail" "$FAKE/rm-fail"
: >"$FAKE/calls"
run_stage MODE=rollback
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'still run after down' && ! echo "$CALLS" | grep -q 'enable --now' && all_off $all_units; then pass "rollback starts no unit while containers remain (two copies would clash)"; else fail "rollback blocked (rc $RC): $OUT"; fi

# 11. rollback needs neither a quiet table nor a snapshot
new_pi nosnapshot
for u in $all_units; do rm -f "$FAKE/active-$u" "$FAKE/enabled-$u"; done
echo 5 >"$FAKE/online"
run_stage MODE=rollback
if [ "$RC" -eq 0 ] && all_on $all_units && echo "$OUT" | grep -q 'no snapshot from today; going on'; then pass "rollback is the way out: a snapshot gap is a warning, not a stop"; else fail "rollback nosnap (rc $RC): $OUT"; fi

# 12. the refusal is lifted: MODE=cutover needs no test switch (TEST_ALLOW_CUTOVER=0 here), a dry run prints the plan, and a
# cutover followed by a rollback returns the same enabled and active units
new_pi
run_stage MODE=cutover TEST_ALLOW_CUTOVER=0 DRY_RUN=1
if [ "$RC" -eq 0 ] && echo "$OUT" | grep -q 'dry run: would stop and disable' && ! echo "$OUT" | grep -q 'not supported' && all_on $all_units && ! echo "$CALLS" | grep -qE 'disable|compose.* up'; then pass "MODE=cutover DRY_RUN=1 prints the plan without any test switch"; else fail "cutover dry (rc $RC): $OUT"; fi
before="$(for u in $all_units; do unit_on "$u" && echo "$u on" || echo "$u off"; done)"
run_stage MODE=cutover TEST_ALLOW_CUTOVER=0
if [ "$RC" -eq 0 ] && all_off $all_units && ! stack_gone; then pass "MODE=cutover runs without TEST_ALLOW_CUTOVER"; else fail "cutover (rc $RC): $OUT"; fi
run_stage MODE=rollback TEST_ALLOW_CUTOVER=0
after="$(for u in $all_units; do unit_on "$u" && echo "$u on" || echo "$u off"; done)"
if [ "$RC" -eq 0 ] && stack_gone && [ "$before" = "$after" ]; then pass "cutover then rollback returns the same enabled and active units"; else fail "round trip (rc $RC): before [$before] after [$after] $OUT"; fi

# 12b. an installed nightly backup script that predates the containers refuses the cutover (and a dry run); a current one passes
new_pi
mkdir -p "$SB/tool/backup"
echo 'systemctl stop foundry.service' >"$SB/tool/backup/foundry-backup.sh"
run_stage MODE=cutover TEST_ALLOW_CUTOVER=0
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'run stage 6 again first' && all_on $all_units && ! echo "$CALLS" | grep -qE 'disable|compose.* up'; then pass "a nightly backup script that does not know the containers refuses the cutover"; else fail "stale nightly (rc $RC): $OUT"; fi
run_stage MODE=cutover TEST_ALLOW_CUTOVER=0 DRY_RUN=1
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'run stage 6 again first'; then pass "the dry run says so too"; else fail "stale nightly dry (rc $RC): $OUT"; fi
echo 'docker ps -q --filter "label=com.docker.compose.project=foundry-ai-tool-pi"; stopped_started_at=x' >"$SB/tool/backup/foundry-backup.sh"
run_stage MODE=cutover TEST_ALLOW_CUTOVER=0
if [ "$RC" -eq 0 ] && all_off $all_units; then pass "a nightly backup script that knows the containers lets the cutover run"; else fail "current nightly (rc $RC): $OUT"; fi

# 13. the Docker daemon is down: containers may exist and come back with it, so nothing is assumed
new_pi
for u in $all_units; do rm -f "$FAKE/active-$u" "$FAKE/enabled-$u"; done
touch "$FAKE/daemon-down"
run_stage MODE=up
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'daemon does not answer' && ! echo "$CALLS" | grep -q 'compose.* up'; then pass "up is refused while the Docker daemon is down"; else fail "up daemon (rc $RC): $OUT"; fi
run_stage MODE=status
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'which containers exist is unknown'; then pass "status says the container state is unknown and exits 1"; else fail "status daemon (rc $RC): $OUT"; fi
run_stage MODE=rollback
if [ "$RC" -eq 1 ] && all_off $all_units && ! echo "$CALLS" | grep -qE 'enable --now|disable --now docker'; then pass "rollback with the daemon down starts no unit"; else fail "rollback daemon (rc $RC): $OUT"; fi
run_stage MODE=rollback FORCE=1
if [ "$RC" -eq 0 ] && all_on $all_units && order_ok 'disable --now docker.service docker.socket' "enable --now foundry.service"; then pass "FORCE=1 disables docker.service and docker.socket first, then starts the units"; else fail "rollback force (rc $RC): $OUT / $CALLS"; fi
# live-restore keeps containers running under containerd when dockerd is stopped: a shim left means no unit may start
new_pi
for u in $all_units; do rm -f "$FAKE/active-$u" "$FAKE/enabled-$u"; done
touch "$FAKE/daemon-down"
printf '#!/usr/bin/env bash\nexit 0\n' >"$BIN/pgrep"
run_stage MODE=rollback FORCE=1
if [ "$RC" -eq 1 ] && all_off $all_units && echo "$OUT" | grep -q 'containerd-shim' && ! echo "$CALLS" | grep -qE 'enable --now foundry'; then pass "FORCE=1 rollback with a container process left (live-restore) starts no unit"; else fail "rollback force shim (rc $RC): $OUT / $CALLS"; fi
# a pgrep that cannot run (exit 127, or any status above 1) is "cannot tell", not "no container": nothing starts
new_pi
for u in $all_units; do rm -f "$FAKE/active-$u" "$FAKE/enabled-$u"; done
touch "$FAKE/daemon-down"
printf '#!/usr/bin/env bash\nexit 127\n' >"$BIN/pgrep"
run_stage MODE=rollback FORCE=1
if [ "$RC" -eq 1 ] && all_off $all_units && echo "$OUT" | grep -q 'pgrep is missing or failed' && ! echo "$CALLS" | grep -qE 'enable --now foundry'; then pass "FORCE=1 rollback with a pgrep that exits 127 starts no unit (fail closed)"; else fail "rollback force pgrep 127 (rc $RC): $OUT / $CALLS"; fi

# 14. no deploy/pi/.env (a stage 5 replaced the checkout) but the containers run: found by label, rollback removes them
new_pi
for u in $all_units; do rm -f "$FAKE/active-$u" "$FAKE/enabled-$u"; done
running_stack
rm -f "$SB/tool/app/deploy/pi/.env"
run_stage MODE=status
if [ "$RC" -eq 0 ] && echo "$OUT" | grep -q 'container cid-foundry'; then pass "status lists the containers without a .env"; else fail "status no env (rc $RC): $OUT"; fi
run_stage MODE=rollback
if [ "$RC" -eq 0 ] && stack_gone && all_on $all_units && echo "$CALLS" | grep -q 'docker rm -f' && echo "$CALLS" | grep -q 'docker update --restart=no'; then
  pass "without a .env, rollback finds the containers by label, stops them and starts the units"
else fail "rollback no env (rc $RC): $OUT"; fi
new_pi
running_stack
rm -f "$SB/tool/app/deploy/pi/.env"
run_stage MODE=cutover
if [ "$RC" -eq 1 ] && ! echo "$CALLS" | grep -qE 'disable --now'; then pass "cutover stops nothing when the .env is gone"; else fail "cutover no env (rc $RC): $OUT"; fi

# 15. a rehearsal is its own compose project and never touches the live one
new_pi
for u in $all_units; do rm -f "$FAKE/active-$u" "$FAKE/enabled-$u"; done
mkdir -p "$SB/rfdata" "$SB/rdata"
run_stage MODE=up $reh FOUNDRY_DATA_DIR="$SB/rfdata" TOOL_DATA_DIR="$SB/rdata"
if [ "$RC" -eq 0 ] && echo "$CALLS" | grep -q -- '-p foundry-ai-tool-pi-rehearsal up' && ! echo "$CALLS" | grep -q -- '-p foundry-ai-tool-pi up'; then pass "a rehearsal up uses the project foundry-ai-tool-pi-rehearsal"; else fail "rehearsal project (rc $RC): $CALLS"; fi
run_stage MODE=down $reh FOUNDRY_DATA_DIR="$SB/rfdata" TOOL_DATA_DIR="$SB/rdata"
if [ "$RC" -eq 0 ] && echo "$CALLS" | grep -q -- '-p foundry-ai-tool-pi-rehearsal down'; then pass "a rehearsal down stops the rehearsal project"; else fail "rehearsal down (rc $RC): $CALLS"; fi
echo foundry-ai-tool-pi >"$FAKE/p-foundry"
running_stack
echo foundry-ai-tool-pi >"$FAKE/p-bridge"
run_stage MODE=down $reh FOUNDRY_DATA_DIR="$SB/rfdata" TOOL_DATA_DIR="$SB/rdata"
if ! stack_gone; then pass "a rehearsal down leaves the live containers alone"; else fail "rehearsal down touched live: $OUT"; fi

# 16. up on a running live stack asks for a quiet table
new_pi
for u in $all_units; do rm -f "$FAKE/active-$u" "$FAKE/enabled-$u"; done
running_stack
echo 3 >"$FAKE/online"
run_stage MODE=up
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'player(s) are online' && ! echo "$CALLS" | grep -q 'compose.* up'; then pass "up on a running live stack refuses while players are online"; else fail "up players (rc $RC): $OUT"; fi

# 17. a gm-browser that is not healthy does not roll back a cutover and does not fail the check
new_pi
touch "$FAKE/gm-unhealthy"
run_stage MODE=cutover
if [ "$RC" -eq 0 ] && all_off $all_units && ! stack_gone && echo "$OUT" | grep -q 'gm-browser is not healthy' && ! echo "$OUT" | grep -q 'ROLLED BACK'; then pass "the cutover gate is foundry, bridge and dashboard; gm-browser only warns"; else fail "gm unhealthy (rc $RC): $OUT"; fi

# 18. an env value compose would read differently from systemd is refused, naming the key and never the value
new_pi
for u in $all_units; do rm -f "$FAKE/active-$u" "$FAKE/enabled-$u"; done
printf 'GOOD=abc\nASSISTANT_PASSWORD=pa$$sw0rd-s3cret\n' >"$SB/etc/assistant-gm.env"
run_stage MODE=up
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'assistant-gm.env:ASSISTANT_PASSWORD' && ! echo "$OUT" | grep -q 's3cret' && ! echo "$CALLS" | grep -q 'compose.* up'; then pass "an env value with a dollar sign is refused by key, the value is never printed"; else fail "env values (rc $RC): $OUT"; fi

# 18b. a value wholly wrapped in double quotes with a safe inside (what stages 5-check-world and 7 write) passes; a quote
# with a $ inside, or a quote that is not wrapping the whole value, is still refused
new_pi
for u in $all_units; do rm -f "$FAKE/active-$u" "$FAKE/enabled-$u"; done
printf 'ASSISTANT_GM_USER="Assistant GM"\nASSISTANT_GM_PASSWORD="abc123-_.:/+="\n' >"$SB/etc/assistant-gm.env"
printf 'OBSIDIAN_VAULT_NAME="Strahd Vault"\n' >"$SB/etc/dashboard.env"
run_stage MODE=up
if [ "$RC" -eq 0 ] && echo "$CALLS" | grep -q 'compose.* up' && ! echo "$OUT" | grep -q 'env value'; then pass "values wholly wrapped in double quotes with a safe inside are accepted"; else fail "quoted env (rc $RC): $OUT"; fi
new_pi
for u in $all_units; do rm -f "$FAKE/active-$u" "$FAKE/enabled-$u"; done
printf 'A_ONE="pa$$sw0rd"\nB_TWO="abc"def\nC_THREE=abc"\nD_FOUR="a b"\n' >"$SB/etc/assistant-gm.env"
run_stage MODE=up
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'assistant-gm.env:A_ONE' && echo "$OUT" | grep -q 'assistant-gm.env:B_TWO' && echo "$OUT" | grep -q 'assistant-gm.env:C_THREE' && ! echo "$OUT" | grep -q 'D_FOUR' && ! echo "$OUT" | grep -q 'sw0rd'; then pass "a quoted value with a dollar, a partial wrap or a stray quote is still refused, by key"; else fail "bad quoted env (rc $RC): $OUT"; fi

new_pi
for u in $all_units; do rm -f "$FAKE/active-$u" "$FAKE/enabled-$u"; done
printf 'GOOD=abc\n  INDENT_KEY=pa$$sw0rd\nexport EXPORT_KEY=pa$$sw0rd\n' >"$SB/etc/assistant-gm.env"
run_stage MODE=up
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'assistant-gm.env:INDENT_KEY' && echo "$OUT" | grep -q 'assistant-gm.env:EXPORT_KEY' && ! echo "$OUT" | grep -q 'GOOD' && ! echo "$OUT" | grep -q 'sw0rd'; then pass "an indented or exported env line is checked too, by key"; else fail "indent env (rc $RC): $OUT"; fi

# 19. an SSH drop (stdout closed) mid-run does not stop the switch half way, and the run is logged on the Pi
new_pi
run_stage MODE=status
f="$SB/run.sh"
( export MODE=cutover PATH="$BIN:$PATH" DIETPI_DIR="$SB/dietpi" DIETPI_BACKUP_STATS="$SB/stats" PORT_WAIT=1 WAIT_TIMEOUT=5; bash "$f" 2>&1 | head -n 1 >/dev/null )
if all_off $all_units && ! stack_gone && ls "$SB"/tool/compose-run-*.log >/dev/null 2>&1; then pass "a closed stdout does not interrupt a cutover; the run is logged"; else fail "sigpipe: $(cat "$SB"/tool/compose-run-*.log 2>&1 | tail -5)"; fi

# 20. MODE=up on the live ports is the refused cutover; a rehearsal left running is seen by status and by a down without its ports
new_pi
for u in $all_units; do rm -f "$FAKE/active-$u" "$FAKE/enabled-$u"; done
run_stage MODE=up TEST_ALLOW_CUTOVER=0
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'would start the live stack next to the units' && ! echo "$CALLS" | grep -q 'compose.* up'; then pass "MODE=up on the live ports is refused"; else fail "up live refused (rc $RC): $OUT"; fi
mkdir -p "$SB/rfdata" "$SB/rdata"
run_stage MODE=up $reh FOUNDRY_DATA_DIR="$SB/rfdata" TOOL_DATA_DIR="$SB/rdata" TEST_ALLOW_CUTOVER=0
if [ "$RC" -eq 0 ]; then pass "a rehearsal up still works with the cutover refused"; else fail "rehearsal up (rc $RC): $OUT"; fi
run_stage MODE=status
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'a rehearsal is running'; then pass "status warns about a running rehearsal"; else fail "status rehearsal (rc $RC): $OUT"; fi
run_stage MODE=down
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'a rehearsal does' && ! stack_gone; then pass "down without the rehearsal ports leaves it and names the ports"; else fail "down rehearsal (rc $RC): $OUT"; fi

# 21. a rehearsal never touches live data folders or live ports (units off); a dry run logs nothing; the record is cleared
new_pi
for u in $all_units; do rm -f "$FAKE/active-$u" "$FAKE/enabled-$u"; done
run_stage MODE=up $reh TEST_ALLOW_CUTOVER=0
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'rehearsal would use a live data folder' && ! echo "$CALLS" | grep -q 'compose.* up'; then pass "a rehearsal on the live data folders is refused also with the units off"; else fail "rehearsal live data (rc $RC): $OUT"; fi
mkdir -p "$SB/rfdata" "$SB/rdata"
run_stage MODE=up FOUNDRY_HTTP_PORT=30100 BRIDGE_CONTROL_PORT=31614 BRIDGE_LINK_PORT=31615 FOUNDRY_DATA_DIR="$SB/rfdata" TOOL_DATA_DIR="$SB/rdata" TEST_ALLOW_CUTOVER=0
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'would start the live stack next to the units' && ! echo "$CALLS" | grep -q 'compose.* up'; then pass "one live port (the dashboard's 3000) makes it the live project, which is refused"; else fail "one live port (rc $RC): $OUT"; fi
new_pi
for u in $all_units; do rm -f "$FAKE/active-$u" "$FAKE/enabled-$u"; done
mkdir -p "$SB/rfdata" "$SB/rdata"
run_stage MODE=up $reh FOUNDRY_DATA_DIR="$SB/rfdata" TOOL_DATA_DIR="$SB/rdata" DRY_RUN=1 TEST_ALLOW_CUTOVER=0
if [ "$RC" -eq 0 ] && echo "$OUT" | grep -q 'dry run' && ! ls "$SB"/tool/compose-run-*.log >/dev/null 2>&1; then pass "a dry run writes no run log"; else fail "dry run log (rc $RC): $OUT"; fi
new_pi
run_stage MODE=cutover
if [ -f "$SB/tool/compose-cutover.state" ] && [ ! -e "$SB/tool/compose-cutover.state.new" ]; then pass "the cutover record is complete (written through a temp file)"; else fail "record: $(ls "$SB/tool")"; fi
run_stage MODE=rollback
if [ "$RC" -eq 0 ] && [ ! -e "$SB/tool/compose-cutover.state" ]; then pass "the cutover record is cleared after a successful rollback"; else fail "record kept (rc $RC): $OUT"; fi

# 22. the cutover is refused while a dnd5e system trial or a kit session is open (PR 967 review L2)
new_pi
mkdir -p "$SB/system-trial"
echo "phase=trial" >"$SB/system-trial/state"
run_stage MODE=cutover TEST_ALLOW_CUTOVER=0
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'system trial is open' && all_on $all_units && ! echo "$CALLS" | grep -qE 'disable --now|compose.* up'; then pass "cutover is refused while a system trial is open, nothing changed"; else fail "cutover trial (rc $RC): $OUT"; fi
echo "phase=switched" >"$SB/system-trial/state"
touch "$SB/data/kit-session.env"
run_stage MODE=cutover TEST_ALLOW_CUTOVER=0
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'kit session is up' && all_on $all_units && ! echo "$CALLS" | grep -qE 'disable --now|compose.* up'; then pass "cutover is refused while a kit session is up, nothing changed"; else fail "cutover kit (rc $RC): $OUT"; fi
rm -f "$SB/data/kit-session.env"

# 23. the Discord bot as a container: MODE=bot, bot-restart, rollback, status. A cut-over Pi (four containers, units off) with
# the bot unit still running is the start; BACKUP_PULLS_DIR points at the sandbox.
bot_pi() { # a cut-over stack and the bot as a unit
  new_pi bot
  for u in $all_units; do rm -f "$FAKE/active-$u" "$FAKE/enabled-$u"; done
  running_stack
  BOTENV="BACKUP_PULLS_DIR=$SB/pulls BOT_LOGIN_WAIT=2"
}
bot_c() { [ -f "$FAKE/c/discord-bot" ]; }
bot_profile_on() { grep -qE '^COMPOSE_PROFILES=.*discord-bot' "$SB/tool/app/deploy/pi/.env"; }

bot_pi
run_stage MODE=bot DRY_RUN=1 $BOTENV
if [ "$RC" -eq 0 ] && echo "$OUT" | grep -q 'dry run: would add FOUNDRY_AI_BOT_STATUS_PORT' && unit_on "$botu" && ! bot_c && ! bot_profile_on; then pass "bot dry run changes nothing"; else fail "bot dry (rc $RC): $OUT"; fi
run_stage MODE=bot $BOTENV
if [ "$RC" -eq 0 ] && unit_off "$botu" && bot_c && bot_profile_on && [ -f "$SB/tool/compose-bot.state" ] && echo "$OUT" | grep -q 'logged in to Discord' && order_ok "disable --now $botu" 'compose.* up -d --no-build discord-bot'; then
  pass "MODE=bot stops the unit, sets the profile, starts the container and sees its login"
else fail "bot (rc $RC): $OUT"; fi
run_stage MODE=bot $BOTENV
if [ "$RC" -eq 0 ] && echo "$OUT" | grep -q 'nothing to do'; then pass "a second MODE=bot only checks the running container"; else fail "bot rerun (rc $RC): $OUT"; fi
: >"$FAKE/calls"
run_stage MODE=bot-restart $BOTENV
if [ "$RC" -eq 0 ] && echo "$CALLS" | grep -q 'compose.* up -d --no-build --force-recreate discord-bot' && bot_c && ! echo "$CALLS" | grep -q 'systemctl'; then pass "MODE=bot-restart recreates the container and never touches the unit"; else fail "bot-restart (rc $RC): $OUT"; fi
run_stage MODE=status $BOTENV
if [ "$RC" -eq 0 ] && echo "$OUT" | grep -q 'discord-bot'; then pass "status lists the bot container beside the stack"; else fail "bot status (rc $RC): $OUT"; fi
# a rehearsal never starts the bot, even with the profile on in the shared .env
mkdir -p "$SB/rfdata" "$SB/rdata"
rm -f "$FAKE/c/discord-bot"
run_stage MODE=up $reh FOUNDRY_DATA_DIR="$SB/rfdata" TOOL_DATA_DIR="$SB/rdata" TEST_ALLOW_CUTOVER=0 $BOTENV
if echo "$CALLS" | grep -qE 'compose.* -p [^ ]*rehearsal.* up' && ! echo "$CALLS" | grep -E 'rehearsal.* up' | grep -q discord-bot && ! bot_c; then pass "a rehearsal names its services and never starts the bot"; else fail "rehearsal bot (rc $RC): $OUT / $CALLS"; fi
run_stage MODE=rollback
if [ "$RC" -eq 0 ] && unit_on "$botu" && ! bot_c && ! bot_profile_on && [ ! -e "$SB/tool/compose-bot.state" ]; then pass "rollback puts the bot unit back, clears the profile and the record"; else fail "bot rollback (rc $RC): $OUT"; fi

bot_pi
touch "$FAKE/bot-nologin"
run_stage MODE=bot $BOTENV
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'ROLLED BACK' && unit_on "$botu" && ! bot_c && ! bot_profile_on && [ ! -e "$SB/tool/compose-bot.state" ]; then pass "a bot that does not log in goes back to the unit by itself"; else fail "bot nologin (rc $RC): $OUT"; fi

bot_pi
run_stage MODE=bot BACKUP_PULLS_DIR="$SB/nopulls" BOT_LOGIN_WAIT=2
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'is missing' && unit_on "$botu" && ! bot_c; then pass "no backup pulls folder: refused, nothing changed"; else fail "bot nopulls (rc $RC): $OUT"; fi
echo "DISCORD_TOKEN=" >"$SB/etc/discord-bot.env"
run_stage MODE=bot $BOTENV
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'has no token' && unit_on "$botu" && ! bot_c; then pass "no token: refused, nothing changed"; else fail "bot notoken (rc $RC): $OUT"; fi
bot_pi
mkdir -p "$SB/data/recordings/s1/raw"
touch "$SB/data/recordings/s1/raw/a.opus"
run_stage MODE=bot $BOTENV
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'recording is in progress' && unit_on "$botu" && ! bot_c && ! bot_profile_on; then pass "a recording in progress refuses MODE=bot before anything changes"; else fail "bot recording (rc $RC): $OUT"; fi
bot_pi
rm -f "$FAKE"/c/*
run_stage MODE=bot $BOTENV
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'MODE=cutover first' && unit_on "$botu"; then pass "MODE=bot needs the cut-over stack"; else fail "bot no stack (rc $RC): $OUT"; fi
# MODE=bot-restart that never logs in again exits 1 (the stand-in's up rewrites the log: no stale "Logged in as" is left)
bot_pi
run_stage MODE=bot $BOTENV
touch "$FAKE/bot-nologin"
run_stage MODE=bot-restart $BOTENV
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'did not log in' && echo "$OUT" | grep -q 'MODE=bot-back'; then pass "bot-restart without a login exits 1 and names MODE=bot-back"; else fail "bot-restart nologin (rc $RC): $OUT"; fi
# MODE=bot-back: only the bot goes back, the four others keep running
rm -f "$FAKE/bot-nologin"
run_stage MODE=bot-back $BOTENV
if [ "$RC" -eq 0 ] && unit_on "$botu" && ! bot_c && ! bot_profile_on && [ ! -e "$SB/tool/compose-bot.state" ] && [ -f "$FAKE/c/foundry" ] && [ -f "$FAKE/c/bridge" ]; then pass "MODE=bot-back puts only the bot back on its unit"; else fail "bot-back (rc $RC): $OUT"; fi
run_stage MODE=bot-back $BOTENV
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'nothing to do'; then pass "MODE=bot-back with no container and no record does nothing"; else fail "bot-back none (rc $RC): $OUT"; fi
# a MODE=bot cut off after the unit was disabled (record, no container, unit off) goes on instead of refusing
bot_pi
printf '%s\n' "$botu" >"$SB/tool/compose-bot.state"
rm -f "$FAKE/active-$botu" "$FAKE/enabled-$botu"
run_stage MODE=bot $BOTENV
if [ "$RC" -eq 0 ] && echo "$OUT" | grep -q 'going on from there' && bot_c && bot_profile_on && unit_off "$botu"; then pass "a cut-off MODE=bot is continued, not refused"; else fail "bot resume (rc $RC): $OUT"; fi
# the status address: added to discord-bot.env and gamenight-watch.env when missing, kept when set
bot_pi
echo "DISCORD_TOKEN=abcdefghijklmnop" >"$SB/etc/discord-bot.env"
printf '#WATCH_FOUNDRY_URL=x\n' >"$SB/etc/gamenight-watch.env"
run_stage MODE=bot $BOTENV
if [ "$RC" -eq 0 ] && grep -qx 'FOUNDRY_AI_BOT_STATUS_PORT=3110' "$SB/etc/discord-bot.env" && grep -qx 'WATCH_RECORDER_STATUS_URL=http://127.0.0.1:3110/status' "$SB/etc/gamenight-watch.env" && ! echo "$OUT" | grep -q abcdefghijklmnop; then pass "MODE=bot wires the status address for the game-night watch and prints no token"; else fail "bot wire (rc $RC): $OUT"; fi
# a silent Docker daemon is unknown: the stages that would start the bot unit refuse; with no docker.service to come back they pass
bot_pi
guard_run() {
  {
    cat "$LIB" "$LIBSTACK"
    printf '%s\n' "have_systemd() { return 0; }" 'bot_mode "stage 8 (the recorder unit)"' 'echo PASSED $BOT_MODE'
  } >"$SB/guard.sh"
  OUT="$(PATH="$BIN:$PATH" bash "$SB/guard.sh" 2>&1)"
  RC=$?
}
touch "$FAKE/daemon-down" "$FAKE/active-docker.service"
guard_run
if [ "$RC" -ne 0 ] && echo "$OUT" | grep -q 'daemon does not answer'; then pass "a silent Docker daemon refuses the bot-unit stages"; else fail "guard silent (rc $RC): $OUT"; fi
rm -f "$FAKE/active-docker.service"
guard_run
if [ "$RC" -eq 0 ] && echo "$OUT" | grep -q 'PASSED unit'; then pass "no docker.service that can come back: the bot stages go on as the unit"; else fail "guard cannot return (rc $RC): $OUT"; fi
rm -f "$FAKE/daemon-down"
running_stack
echo "running healthy 0" >"$FAKE/c/discord-bot"
rm -f "$FAKE/active-$botu" "$FAKE/enabled-$botu"
guard_run
if [ "$RC" -eq 0 ] && echo "$OUT" | grep -q 'PASSED container'; then pass "a bot container puts the bot stages in container mode, no refusal"; else fail "guard container (rc $RC): $OUT"; fi
# a unit and the container at the same time is flagged
bot_pi
echo "running healthy 0" >"$FAKE/c/discord-bot"
touch "$FAKE/active-$botu"
run_stage MODE=status $BOTENV
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'two bots on one token'; then pass "status fails when the bot unit and the bot container run together"; else fail "bot mixed (rc $RC): $OUT"; fi

# 24. the Cloudflare tunnel as a container: MODE=tunnel, tunnel-restart, tunnel-back, rollback, status. A cut-over Pi (four
# containers, units off) with the cloudflared unit still running is the start; the token is a file of the right shape.
tun_pi() { # opts as new_pi (bot adds the recorder unit)
  new_pi tunnel "$@"
  for u in $all_units; do rm -f "$FAKE/active-$u" "$FAKE/enabled-$u"; done
  running_stack
  TUNENV="TUNNEL_WAIT=3"
}
tun_c() { [ -f "$FAKE/c/tunnel" ]; }
tun_profile_on() { grep -qE '^COMPOSE_PROFILES=.*tunnel' "$SB/tool/app/deploy/pi/.env"; }
no_secret() { ! echo "$OUT" | grep -q "$TUNSECRET" && ! echo "$CALLS" | grep -q "$TUNSECRET" && ! grep -rq "$TUNSECRET" "$SB/tool/app/deploy/pi/.env" "$FAKE/c" "$FAKE/logs" 2>/dev/null; }

tun_pi
run_stage MODE=tunnel DRY_RUN=1 $TUNENV
if [ "$RC" -eq 0 ] && echo "$OUT" | grep -q 'dry run: would pull the pinned image' && unit_on "$tunu" && ! tun_c && ! tun_profile_on && ! echo "$CALLS" | grep -qE 'compose.* (pull|up)'; then pass "tunnel dry run changes nothing, not even a pull"; else fail "tunnel dry (rc $RC): $OUT"; fi
run_stage MODE=tunnel $TUNENV
if [ "$RC" -eq 0 ] && unit_off "$tunu" && tun_c && tun_profile_on && [ -f "$SB/tool/compose-tunnel.state" ] && echo "$OUT" | grep -q 'the tunnel runs as a container' && order_ok 'compose.*pull tunnel' "disable --now $tunu" 'compose.* up -d --no-build tunnel' && no_secret; then
  pass "MODE=tunnel pulls first, stops the unit, sets the profile, starts the container and sees it ready; no token in any output"
else fail "tunnel (rc $RC): $OUT"; fi
if echo "$CALLS" | grep -E 'compose.*pull' | grep -q -- '--profile tunnel'; then pass "the pull names the tunnel profile (the profile is not on yet)"; else fail "tunnel pull profile: $CALLS"; fi
run_stage MODE=tunnel $TUNENV
if [ "$RC" -eq 0 ] && echo "$OUT" | grep -q 'nothing to do'; then pass "a second MODE=tunnel only checks the running container"; else fail "tunnel rerun (rc $RC): $OUT"; fi
run_stage MODE=status $TUNENV
if [ "$RC" -eq 0 ] && echo "$OUT" | grep -q "$tunu: disabled, inactive" && echo "$OUT" | grep -q 'tunnel: running, health healthy'; then pass "status shows the tunnel unit and container"; else fail "tunnel status (rc $RC): $OUT"; fi
run_stage MODE=tunnel-restart $TUNENV
if [ "$RC" -eq 0 ] && echo "$CALLS" | grep -q 'compose.* up -d --no-build --force-recreate tunnel' && tun_c && ! echo "$CALLS" | grep -qE 'systemctl (enable|start|restart)' && no_secret; then pass "tunnel-restart recreates the container and waits for ready"; else fail "tunnel restart (rc $RC): $OUT"; fi
# a tunnel next to the bot profile: both profiles in COMPOSE_PROFILES, both containers, each way back keeps the other
tun_pi bot
run_stage MODE=bot BACKUP_PULLS_DIR="$SB/pulls" BOT_LOGIN_WAIT=2
run_stage MODE=tunnel $TUNENV
if [ "$RC" -eq 0 ] && tun_c && bot_c && tun_profile_on && bot_profile_on && unit_off "$tunu" && unit_off "$botu"; then pass "the bot and the tunnel profiles live together in .env"; else fail "bot+tunnel (rc $RC): $OUT"; fi
run_stage MODE=tunnel-back $TUNENV
if [ "$RC" -eq 0 ] && unit_on "$tunu" && ! tun_c && ! tun_profile_on && bot_profile_on && bot_c && unit_off "$botu" && [ ! -e "$SB/tool/compose-tunnel.state" ] && [ -f "$FAKE/c/foundry" ]; then pass "tunnel-back puts only the tunnel back: the bot, its profile and the stack stay"; else fail "tunnel-back with bot (rc $RC): $OUT"; fi
run_stage MODE=tunnel-back $TUNENV
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'nothing to do'; then pass "tunnel-back with no container and no record does nothing"; else fail "tunnel-back none (rc $RC): $OUT"; fi
run_stage MODE=tunnel $TUNENV
run_stage MODE=rollback $TUNENV
if [ "$RC" -eq 0 ] && unit_on "$tunu" && unit_on "$botu" && ! tun_c && ! bot_c && ! tun_profile_on && ! bot_profile_on && [ ! -e "$SB/tool/compose-tunnel.state" ] && echo "$OUT" | grep -q "$tunu enabled and active"; then pass "rollback also puts the cloudflared unit back, clears the profile and the record"; else fail "tunnel rollback (rc $RC): $OUT"; fi
# rollback of a stack that never moved the tunnel leaves the unit alone
tun_pi
run_stage MODE=rollback $TUNENV
if [ "$RC" -eq 0 ] && unit_on "$tunu" && ! echo "$CALLS" | grep -q "enable --now $tunu"; then pass "rollback without a tunnel record does not touch the cloudflared unit"; else fail "rollback no record (rc $RC): $OUT"; fi
# a container that never gets ready: back to the unit by itself
tun_pi
touch "$FAKE/tunnel-notready"
run_stage MODE=tunnel $TUNENV
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'ROLLED BACK' && unit_on "$tunu" && ! tun_c && ! tun_profile_on && [ ! -e "$SB/tool/compose-tunnel.state" ] && no_secret; then pass "a tunnel that never connects rolls back to the unit by itself"; else fail "tunnel notready (rc $RC): $OUT"; fi
tun_pi
touch "$FAKE/tunnel-unhealthy"
run_stage MODE=tunnel $TUNENV
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'ROLLED BACK' && unit_on "$tunu" && ! tun_c; then pass "an unhealthy tunnel container rolls back to the unit by itself"; else fail "tunnel unhealthy (rc $RC): $OUT"; fi
# a cut-off MODE=tunnel (unit stopped, record written, no container): a rerun goes on; tunnel-back is the way out
tun_pi
printf '%s\n' "$tunu" >"$SB/tool/compose-tunnel.state"
rm -f "$FAKE/active-$tunu" "$FAKE/enabled-$tunu"
run_stage MODE=tunnel $TUNENV
if [ "$RC" -eq 0 ] && echo "$OUT" | grep -q 'going on from there' && tun_c && tun_profile_on && unit_off "$tunu"; then pass "a cut-off MODE=tunnel is continued from the record"; else fail "tunnel resume (rc $RC): $OUT"; fi
tun_pi
printf '%s\n' "$tunu" >"$SB/tool/compose-tunnel.state"
rm -f "$FAKE/active-$tunu" "$FAKE/enabled-$tunu"
run_stage MODE=tunnel-back $TUNENV
if [ "$RC" -eq 0 ] && unit_on "$tunu" && [ ! -e "$SB/tool/compose-tunnel.state" ]; then pass "tunnel-back is the way out of a cut-off MODE=tunnel"; else fail "tunnel-back cutoff (rc $RC): $OUT"; fi
# refusals change nothing
tun_pi
rm -f "$SB/etc/cloudflared-token"
run_stage MODE=tunnel $TUNENV
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'cloudflared-token is missing' && unit_on "$tunu" && ! tun_c && ! tun_profile_on && ! echo "$CALLS" | grep -qE 'compose.* (pull|up)'; then pass "a missing token refuses and changes nothing"; else fail "tunnel notoken (rc $RC): $OUT"; fi
echo "this-is-not-a-token-$TUNSECRET" >"$SB/etc/cloudflared-token"
run_stage MODE=tunnel $TUNENV
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'does not look like a tunnel token' && unit_on "$tunu" && ! tun_c && no_secret; then pass "a malformed token refuses, changes nothing and is never printed"; else fail "tunnel badtoken (rc $RC): $OUT"; fi
tun_pi
touch "$FAKE/pull-fail"
run_stage MODE=tunnel $TUNENV
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'pull of the tunnel image failed' && unit_on "$tunu" && ! tun_c && ! tun_profile_on && [ ! -e "$SB/tool/compose-tunnel.state" ] && ! echo "$CALLS" | grep -q "disable --now $tunu"; then pass "a failed pull stops nothing (the unit keeps running)"; else fail "tunnel pull fail (rc $RC): $OUT"; fi
tun_pi
echo 2 >"$FAKE/online"
run_stage MODE=tunnel $TUNENV
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'player(s) are online' && unit_on "$tunu" && ! tun_c && ! tun_profile_on && ! echo "$CALLS" | grep -qE 'compose.* pull'; then pass "players online refuse MODE=tunnel before any pull"; else fail "tunnel online (rc $RC): $OUT"; fi
tun_pi
mkdir -p "$SB/data/recordings/s1/raw"
touch "$SB/data/recordings/s1/raw/a.opus"
run_stage MODE=tunnel $TUNENV
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'recording is in progress' && unit_on "$tunu" && ! tun_c; then pass "a recording in progress refuses MODE=tunnel"; else fail "tunnel recording (rc $RC): $OUT"; fi
tun_pi nosnapshot
run_stage MODE=tunnel $TUNENV
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'no dietpi-backup snapshot' && unit_on "$tunu" && ! tun_c && ! echo "$CALLS" | grep -qE 'compose.* pull'; then pass "MODE=tunnel needs a snapshot from today, and pulls nothing before that"; else fail "tunnel nosnapshot (rc $RC): $OUT"; fi
tun_pi
rm -f "$FAKE/c/foundry" "$FAKE/c/bridge" "$FAKE/c/dashboard" "$FAKE/c/gm-browser"
run_stage MODE=tunnel $TUNENV
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'MODE=cutover first' && unit_on "$tunu"; then pass "MODE=tunnel needs the cut-over stack"; else fail "tunnel no stack (rc $RC): $OUT"; fi
tun_pi
rm -f "$FAKE/exists-$tunu" "$FAKE/enabled-$tunu" "$FAKE/active-$tunu"
run_stage MODE=tunnel $TUNENV
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -qE 'is not installed|neither running nor enabled' && ! tun_c; then pass "no cloudflared unit: nothing to move, refused"; else fail "tunnel no unit (rc $RC): $OUT"; fi
# the unit and the container together: status fails, MODE=tunnel and tunnel-restart refuse
tun_pi
echo "running healthy 0" >"$FAKE/c/tunnel"
run_stage MODE=status $TUNENV
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'two connectors on one token'; then pass "status fails when the unit and the tunnel container run together"; else fail "tunnel mixed (rc $RC): $OUT"; fi
run_stage MODE=tunnel $TUNENV
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'two connectors on one token' && unit_on "$tunu"; then pass "MODE=tunnel refuses next to a running unit and a container"; else fail "tunnel mixed run (rc $RC): $OUT"; fi
run_stage MODE=tunnel-restart $TUNENV
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'two connectors on one token'; then pass "tunnel-restart refuses next to a running unit"; else fail "tunnel mixed restart (rc $RC): $OUT"; fi
# tunnel-restart with no container; modes on rehearsal ports
tun_pi
run_stage MODE=tunnel-restart $TUNENV
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'does not run as a container'; then pass "tunnel-restart with no container refuses"; else fail "tunnel restart none (rc $RC): $OUT"; fi
run_stage MODE=tunnel $TUNENV $reh FOUNDRY_DATA_DIR="$SB/rfdata" TOOL_DATA_DIR="$SB/rdata"
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'not on rehearsal ports' && unit_on "$tunu"; then pass "MODE=tunnel is refused on rehearsal ports"; else fail "tunnel rehearsal (rc $RC): $OUT"; fi
# a rehearsal never starts the tunnel, even with the profile on in the shared .env
tun_pi
printf 'COMPOSE_PROFILES=tunnel\n' >>"$SB/tool/app/deploy/pi/.env"
mkdir -p "$SB/rfdata" "$SB/rdata"
run_stage MODE=up $reh FOUNDRY_DATA_DIR="$SB/rfdata" TOOL_DATA_DIR="$SB/rdata"
if echo "$CALLS" | grep -qE 'compose.* -p [^ ]*rehearsal.* up' && ! echo "$CALLS" | grep -E 'rehearsal.* up' | grep -q tunnel && ! tun_c; then pass "a rehearsal never starts the tunnel"; else fail "tunnel rehearsal up (rc $RC): $OUT"; fi
# a tunnel unit that will not stop: left on, nothing else changed
tun_pi
touch "$FAKE/stuck-$tunu"
run_stage MODE=tunnel $TUNENV
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'still enabled or active' && ! tun_c && ! tun_profile_on && [ ! -e "$SB/tool/compose-tunnel.state" ]; then pass "a unit that will not stop is left on and nothing else changes"; else fail "tunnel stuck (rc $RC): $OUT"; fi
# a busy metrics port after the unit stopped: back to the unit
tun_pi
echo 20241 >"$FAKE/busy"
run_stage MODE=tunnel $TUNENV PORT_WAIT=1
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'ROLLED BACK' && unit_on "$tunu" && ! tun_c && ! tun_profile_on; then pass "a metrics port that stays busy rolls back to the unit"; else fail "tunnel busy port (rc $RC): $OUT"; fi

# 25. Syncthing as a container: MODE=syncthing, syncthing-back, rollback, status. A cut-over Pi (four containers, units off) with the
# Syncthing unit running and a CLI stand-in that answers from files (the unit side, and the container side once compose created it).
sth_pi() { # opts as new_pi (bot adds the recorder unit)
  new_pi syncthing "$@"
  for u in $all_units; do rm -f "$FAKE/active-$u" "$FAKE/enabled-$u"; done
  running_stack
}
st_c() { [ -f "$FAKE/c/syncthing" ]; }
st_profile_on() { grep -qE '^COMPOSE_PROFILES=.*syncthing' "$SB/tool/app/deploy/pi/.env"; }
st_rec() { [ -f "$SB/tool/compose-syncthing.state" ]; }
st_no_key() { ! echo "$OUT" | grep -q STKEYMARKER && ! echo "$CALLS" | grep -q STKEYMARKER && ! grep -rq STKEYMARKER "$SB/tool" "$FAKE/c" "$FAKE/logs" 2>/dev/null; }
# nothing changed: the unit still runs, no container, no profile, no record, nothing stopped
st_untouched() { unit_on "$stu" && ! st_c && ! st_profile_on && ! st_rec && ! echo "$CALLS" | grep -qE "disable --now $stu|compose.* up"; }

sth_pi
run_stage MODE=syncthing DRY_RUN=1
if [ "$RC" -eq 0 ] && echo "$OUT" | grep -q 'dry run: would record the unit' && st_untouched; then pass "syncthing dry run reads the unit and changes nothing"; else fail "syncthing dry (rc $RC): $OUT"; fi
run_stage MODE=syncthing
if [ "$RC" -eq 0 ] && unit_off "$stu" && st_c && st_profile_on && st_rec && echo "$OUT" | grep -q 'Syncthing runs as a container' &&
  grep -q '^device TU7ANNM-' "$SB/tool/compose-syncthing.state" && grep -q '^folder foundry-gm-vault path ' "$SB/tool/compose-syncthing.state" &&
  order_ok 'config folders foundry-gm-vault path get' "disable --now $stu" 'compose.* up -d --no-build --no-deps syncthing' && st_no_key && [ ! -f "$FAKE/two-copies" ]; then
  pass "MODE=syncthing records the unit first, stops it, sets the profile, starts the container and finds every value equal; no API key in any output or file"
else fail "syncthing (rc $RC): $OUT"; fi
run_stage MODE=syncthing
if [ "$RC" -eq 0 ] && echo "$OUT" | grep -q 'nothing to do'; then pass "a second MODE=syncthing only checks the running container"; else fail "syncthing rerun (rc $RC): $OUT"; fi
run_stage MODE=status
if [ "$RC" -eq 0 ] && echo "$OUT" | grep -q "$stu: disabled, inactive" && echo "$OUT" | grep -q 'syncthing: running, health healthy'; then pass "status shows the Syncthing unit and container"; else fail "syncthing status (rc $RC): $OUT"; fi
run_stage MODE=syncthing-back DRY_RUN=1
if [ "$RC" -eq 0 ] && echo "$OUT" | grep -q 'dry run: would stop and remove the syncthing container' && st_c && st_rec && unit_off "$stu"; then pass "syncthing-back dry run changes nothing"; else fail "syncthing-back dry (rc $RC): $OUT"; fi
run_stage MODE=syncthing-back
if [ "$RC" -eq 0 ] && unit_on "$stu" && ! st_c && ! st_profile_on && ! st_rec && [ ! -f "$FAKE/two-copies" ] && echo "$OUT" | grep -q 'its CLI answers' &&
  order_ok 'docker rm -f cid-syncthing' "enable --now $stu" && [ -f "$FAKE/c/foundry" ]; then
  pass "syncthing-back removes the container first, puts the unit back, sees its CLI answer and clears the profile and the record"
else fail "syncthing-back (rc $RC): $OUT"; fi
run_stage MODE=syncthing-back
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'nothing to do'; then pass "syncthing-back with no container and no record does nothing"; else fail "syncthing-back none (rc $RC): $OUT"; fi
# the other profiles live beside it, and each way back keeps the other
sth_pi bot
run_stage MODE=bot BACKUP_PULLS_DIR="$SB/pulls" BOT_LOGIN_WAIT=2
run_stage MODE=syncthing
if [ "$RC" -eq 0 ] && st_c && bot_c && st_profile_on && bot_profile_on && unit_off "$stu" && unit_off "$botu"; then pass "the bot and the syncthing profiles live together in .env"; else fail "bot+syncthing (rc $RC): $OUT"; fi
run_stage MODE=syncthing-back
if [ "$RC" -eq 0 ] && unit_on "$stu" && ! st_c && ! st_profile_on && bot_profile_on && bot_c && unit_off "$botu"; then pass "syncthing-back keeps the bot and its profile"; else fail "syncthing-back with bot (rc $RC): $OUT"; fi
# rollback: the container is stopped before the unit is started (never both), the profile and the record go
sth_pi bot
run_stage MODE=bot BACKUP_PULLS_DIR="$SB/pulls" BOT_LOGIN_WAIT=2
run_stage MODE=syncthing
run_stage MODE=rollback
if [ "$RC" -eq 0 ] && unit_on "$stu" && unit_on "$botu" && ! st_c && ! st_profile_on && ! bot_profile_on && ! st_rec && [ ! -f "$FAKE/two-copies" ] &&
  order_ok 'compose.* down' "enable --now $stu" && echo "$OUT" | grep -q "$stu enabled and active"; then
  pass "rollback stops the Syncthing container before it starts the unit, and clears the profile and the record"
else fail "syncthing rollback (rc $RC): $OUT"; fi
sth_pi
run_stage MODE=rollback
if [ "$RC" -eq 0 ] && unit_on "$stu" && ! echo "$CALLS" | grep -q "enable --now $stu"; then pass "rollback without a Syncthing record leaves its unit alone"; else fail "syncthing rollback no record (rc $RC): $OUT"; fi
# anything that differs inside the container: back to the unit by itself, one ERROR line
sth_pi
touch "$FAKE/st-mismatch-id"
run_stage MODE=syncthing
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'ROLLED BACK' && echo "$OUT" | grep -q 'differs from the unit' && [ "$(echo "$OUT" | grep -c 'did not hold')" -eq 1 ] &&
  unit_on "$stu" && ! st_c && ! st_profile_on && ! st_rec && [ ! -f "$FAKE/two-copies" ]; then
  pass "another device ID in the container rolls back to the unit by itself"
else fail "syncthing mismatch id (rc $RC): $OUT"; fi
sth_pi
touch "$FAKE/st-mismatch-folder"
run_stage MODE=syncthing
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'ROLLED BACK' && echo "$OUT" | grep -q 'path /elsewhere' && unit_on "$stu" && ! st_c && ! st_rec; then pass "another folder path in the container rolls back to the unit by itself"; else fail "syncthing mismatch folder (rc $RC): $OUT"; fi
sth_pi
touch "$FAKE/st-unhealthy"
run_stage MODE=syncthing
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'ROLLED BACK' && echo "$OUT" | grep -q 'not healthy within' && unit_on "$stu" && ! st_c && ! st_profile_on && ! st_rec; then pass "an unhealthy Syncthing container rolls back to the unit by itself"; else fail "syncthing unhealthy (rc $RC): $OUT"; fi
sth_pi
echo 8384 >"$FAKE/busy"
run_stage MODE=syncthing PORT_WAIT=1
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'ROLLED BACK' && unit_on "$stu" && ! st_c && ! st_profile_on && ! st_rec; then pass "a GUI port that stays busy rolls back to the unit"; else fail "syncthing busy port (rc $RC): $OUT"; fi
# a cut-off MODE=syncthing (unit stopped, record written, no container): a rerun goes on; syncthing-back is the way out
sth_cutoff() {
  sth_pi
  run_stage MODE=syncthing
  rm -f "$FAKE/c/syncthing"
  sed -i '/^COMPOSE_PROFILES=/d' "$SB/tool/app/deploy/pi/.env"
}
sth_cutoff
run_stage MODE=syncthing
if [ "$RC" -eq 0 ] && echo "$OUT" | grep -q 'going on from there' && st_c && st_profile_on && unit_off "$stu" && st_rec; then pass "a cut-off MODE=syncthing is continued from the record"; else fail "syncthing resume (rc $RC): $OUT"; fi
sth_cutoff
run_stage MODE=syncthing-back
if [ "$RC" -eq 0 ] && unit_on "$stu" && ! st_rec && ! st_c; then pass "syncthing-back is the way out of a cut-off MODE=syncthing"; else fail "syncthing-back cutoff (rc $RC): $OUT"; fi
# refusals change nothing
sth_pi
rm -f "$FAKE/c/foundry" "$FAKE/c/bridge" "$FAKE/c/dashboard" "$FAKE/c/gm-browser"
run_stage MODE=syncthing
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'MODE=cutover first' && st_untouched; then pass "MODE=syncthing needs the cut-over stack"; else fail "syncthing no stack (rc $RC): $OUT"; fi
sth_pi nosnapshot
run_stage MODE=syncthing
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'no dietpi-backup snapshot' && st_untouched; then pass "MODE=syncthing needs a snapshot from today"; else fail "syncthing nosnapshot (rc $RC): $OUT"; fi
sth_pi
touch "$FAKE/missing-st-image"
run_stage MODE=syncthing
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'pinned Syncthing image is not on this Pi' && st_untouched; then pass "a missing pinned image refuses (stage 23 pulls it)"; else fail "syncthing no image (rc $RC): $OUT"; fi
sth_pi
echo scanning >"$FAKE/st/fstate-foundry-gm-vault"
run_stage MODE=syncthing
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'not idle with nothing left to fetch' && st_untouched; then pass "a folder that is not idle refuses"; else fail "syncthing busy folder (rc $RC): $OUT"; fi
sth_pi
echo 3 >"$FAKE/st/fneed-foundry-gm-vault"
run_stage MODE=syncthing
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'not idle with nothing left to fetch' && st_untouched; then pass "a folder with items left to fetch refuses"; else fail "syncthing need items (rc $RC): $OUT"; fi
sth_pi
touch "$SB/data/obsidian/gm/note.sync-conflict-20260101-120000-ABCDEFG.md"
run_stage MODE=syncthing
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'sync-conflict' && st_untouched; then pass "a .sync-conflict file under the obsidian folder refuses"; else fail "syncthing conflict (rc $RC): $OUT"; fi
sth_pi
echo 127.0.0.1:9999 >"$FAKE/st/unit/gui"
run_stage MODE=syncthing
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q "GUI address is not 127.0.0.1:8384" && st_untouched; then pass "a GUI address other than 127.0.0.1:8384 refuses"; else fail "syncthing gui (rc $RC): $OUT"; fi
sth_pi
echo 2 >"$FAKE/online"
run_stage MODE=syncthing
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'player(s) are online' && st_untouched; then pass "players online refuse MODE=syncthing before the unit is stopped"; else fail "syncthing online (rc $RC): $OUT"; fi
sth_pi
mkdir -p "$SB/data/recordings/s1/raw"
touch "$SB/data/recordings/s1/raw/a.opus"
run_stage MODE=syncthing
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'recording is in progress' && st_untouched; then pass "a recording in progress refuses MODE=syncthing"; else fail "syncthing recording (rc $RC): $OUT"; fi
sth_pi
rm -f "$FAKE/exists-$stu" "$FAKE/enabled-$stu" "$FAKE/active-$stu"
run_stage MODE=syncthing
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -qE 'is not installed|neither running nor enabled' && ! st_c; then pass "no Syncthing unit: nothing to move, refused"; else fail "syncthing no unit (rc $RC): $OUT"; fi
sth_pi
run_stage MODE=syncthing $reh FOUNDRY_DATA_DIR="$SB/rfdata" TOOL_DATA_DIR="$SB/rdata"
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'not on rehearsal ports' && unit_on "$stu"; then pass "MODE=syncthing is refused on rehearsal ports"; else fail "syncthing rehearsal (rc $RC): $OUT"; fi
sth_pi
touch "$FAKE/stuck-$stu"
run_stage MODE=syncthing
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'still enabled or active' && ! st_c && ! st_profile_on && ! st_rec; then pass "a unit that will not stop is left on and nothing else changes"; else fail "syncthing stuck (rc $RC): $OUT"; fi
# two copies: the unit and the container together. status fails, MODE=syncthing refuses and stops nothing, syncthing-back cures it
sth_pi
echo "running healthy 0" >"$FAKE/c/syncthing"
run_stage MODE=status
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'two copies of one device ID'; then pass "status fails when the Syncthing unit and container run together"; else fail "syncthing mixed (rc $RC): $OUT"; fi
run_stage MODE=syncthing
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'two copies of one device ID' && unit_on "$stu" && ! echo "$CALLS" | grep -qE "disable --now $stu|docker (stop|rm)"; then pass "MODE=syncthing refuses next to a running unit and a container, and stops nothing"; else fail "syncthing mixed run (rc $RC): $OUT"; fi
# a container next to an enabled (but stopped) unit is two copies too
rm -f "$FAKE/active-$stu"
run_stage MODE=syncthing
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'two copies of one device ID'; then pass "an enabled unit next to the container is refused too"; else fail "syncthing enabled+container (rc $RC): $OUT"; fi
run_stage MODE=syncthing-back
if [ "$RC" -eq 0 ] && unit_on "$stu" && ! st_c && [ -f "$FAKE/c/foundry" ]; then pass "syncthing-back cures a unit next to a container"; else fail "syncthing-back mixed (rc $RC): $OUT"; fi
# a rehearsal never starts Syncthing, even with the profile on in the shared .env
sth_pi
printf 'COMPOSE_PROFILES=syncthing\n' >>"$SB/tool/app/deploy/pi/.env"
mkdir -p "$SB/rfdata" "$SB/rdata"
run_stage MODE=up $reh FOUNDRY_DATA_DIR="$SB/rfdata" TOOL_DATA_DIR="$SB/rdata"
if echo "$CALLS" | grep -qE 'compose.* -p [^ ]*rehearsal.* up' && ! echo "$CALLS" | grep -E 'rehearsal.* up' | grep -q syncthing && ! st_c; then pass "a rehearsal never starts Syncthing"; else fail "syncthing rehearsal up (rc $RC): $OUT"; fi

# review round: a rerun is a check against the record, a left-over profile next to its unit is refused, a unit that does not answer
sth_pi
run_stage MODE=syncthing
echo OTHERDEVICE-AAAAAAA >"$FAKE/st/container/id"
run_stage MODE=syncthing
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'ROLLED BACK' && echo "$OUT" | grep -q 'differs from the unit' && unit_on "$stu" && ! st_c && ! st_profile_on && ! st_rec && [ ! -f "$FAKE/two-copies" ]; then
  pass "a rerun of MODE=syncthing checks the container against the record and goes back when it differs"
else fail "syncthing rerun mismatch (rc $RC): $OUT"; fi
sth_pi
run_stage MODE=syncthing
run_stage MODE=down
touch "$FAKE/active-$stu" "$FAKE/enabled-$stu"
: >"$FAKE/calls"
run_stage MODE=cutover
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'includes syncthing while' && echo "$OUT" | grep -q 'MODE=syncthing-back' && ! st_c && [ ! -f "$FAKE/two-copies" ] && unit_on "$stu" && [ "$(echo "$CALLS" | grep -c 'compose.* up')" -eq 0 ] && [ "$(echo "$CALLS" | grep -c "disable --now")" -eq 0 ]; then
  pass "MODE=cutover refuses a left-over syncthing profile next to the unit, before anything changes"
else fail "cutover profile+unit (rc $RC): $OUT"; fi
run_stage MODE=up
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'includes syncthing while' && ! st_c; then pass "MODE=up on the live ports refuses it too"; else fail "up profile+unit (rc $RC): $OUT"; fi
sth_pi
rm -f "$FAKE/active-$stu"
run_stage MODE=syncthing
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'Syncthing does not answer' && ! st_c && ! st_profile_on && ! st_rec && ! echo "$CALLS" | grep -qE "disable --now $stu|compose.* up"; then
  pass "a unit whose CLI does not answer refuses before anything changes"
else fail "syncthing unit silent (rc $RC): $OUT"; fi
sth_pi
run_stage MODE=syncthing
touch "$FAKE/st-unit-down"
run_stage MODE=syncthing-back
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'does not answer through its CLI' && st_rec && ! st_c && ! st_profile_on; then
  pass "syncthing-back with the unit's CLI silent fails, keeps the record and leaves no container"
else fail "syncthing-back silent unit (rc $RC): $OUT"; fi

# 40. a compose.yml that requires the GM/player split (the repo's own): cutover and up refuse before anything changes while
# no env file sets it; rollback never asks; the files and spellings compose reads are accepted
split_pi() { new_pi; cp "$REPO/deploy/pi/compose.yml" "$SB/tool/app/deploy/pi/compose.yml"; }
refused_split() { [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'run set-dashboard-access.sh first' && echo "$OUT" | grep -q 'Nothing was changed' && ! echo "$CALLS" | grep -qE 'compose.* up|systemctl (disable|enable|stop|start)' && all_on $all_units; }
passed_split() { ! echo "$OUT" | grep -q 'run set-dashboard-access.sh first'; }
split_pi
run_stage MODE=cutover
if refused_split; then pass "cutover without the GM/player split refuses, units untouched"; else fail "split cutover (rc $RC): $OUT"; fi
printf 'GM_DASHBOARD_TOKEN=\nGM_EMAILS=" , "\n' >"$SB/etc/dashboard-access.env"
run_stage MODE=cutover DRY_RUN=1
if refused_split; then pass "empty values are no split, also in a dry run"; else fail "split empty (rc $RC): $OUT"; fi
printf 'GM_DASHBOARD_TOKEN=abc\n' >"$SB/etc/dashboard.env"
printf 'GM_DASHBOARD_TOKEN=\n' >"$SB/etc/dashboard-access.env"
run_stage MODE=cutover
if refused_split; then pass "an empty line in the later file wins, as compose reads it"; else fail "split override (rc $RC): $OUT"; fi
split_pi
for u in $all_units; do rm -f "$FAKE/active-$u" "$FAKE/enabled-$u"; done
run_stage MODE=up
if [ "$RC" -eq 1 ] && echo "$OUT" | grep -q 'run set-dashboard-access.sh first' && ! echo "$CALLS" | grep -q 'compose.* up'; then pass "up without the GM/player split refuses"; else fail "split up (rc $RC): $OUT"; fi
split_pi
printf 'CF_ACCESS_AUD=abc\nGM_EMAILS=gm@example.com\nGM_DASHBOARD_TOKEN=abc_DEF-123\n' >"$SB/etc/dashboard-access.env"
run_stage MODE=cutover DRY_RUN=1
if [ "$RC" -eq 0 ] && passed_split && ! echo "$OUT" | grep -q 'abc_DEF-123'; then pass "the access file set-dashboard-access.sh writes passes, the token is not printed"; else fail "split today (rc $RC): $OUT"; fi
printf '  export GM_EMAILS="gm@example.com"\r\n' >"$SB/etc/dashboard-access.env"
run_stage MODE=cutover DRY_RUN=1
if passed_split; then pass "an exported, quoted line with CRLF is read as compose reads it"; else fail "split spelling (rc $RC): $OUT"; fi
rm -f "$SB/etc/dashboard-access.env"
echo 'DASHBOARD_REQUIRE_SPLIT=0' >>"$SB/tool/app/deploy/pi/.env"
run_stage MODE=cutover DRY_RUN=1
if [ "$RC" -eq 0 ] && passed_split; then pass "DASHBOARD_REQUIRE_SPLIT=0 in deploy/pi/.env is the way past"; else fail "split off (rc $RC): $OUT"; fi
split_pi
printf 'GM_EMAILS=gm@example.com\n' >"$SB/etc/dashboard-access.env"
run_stage MODE=cutover
rm -f "$SB/etc/dashboard-access.env"
run_stage MODE=rollback
if passed_split && all_on $all_units; then pass "rollback never asks for the split"; else fail "split rollback (rc $RC): $OUT"; fi

if [ "$fails" -eq 0 ]; then echo "ALL SCENARIOS OK"; else echo "$fails scenario check(s) FAILED"; exit 1; fi
