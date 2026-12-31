#!/usr/bin/env bash
# Deployed-state check for the Orange Pi (backlog: pi-deployed-state-check). READ-ONLY: it changes nothing, so it
# runs without a snapshot or a stage review. From the PC:  deploy/pi/deployed-state.ps1   (or by hand:
#   ssh foundry-pi 'EXPECT_REF=v0.25.0 bash -s' < deploy/pi/deployed-state.sh )
#
# It reports, one line each ("ok:", "WARNING:", "FAIL:"), and exits 1 when anything FAILs:
#   containers  with Docker present: each container of the compose project, its health and restart count
#               (pi-docker-compose); once containers run, the systemd units must be retired (two copies = FAIL)
#   units       each systemd service active, its restart count, and a crash loop (decision 41)
#   env         names that a stage should have written, per env file (names only, never values)
#   packages    libicu (the GitHub runner), chromium, git
#   build       the deployed ref (stage 5's .tool-ref) against EXPECT_REF, the newest release tag, and the
#               Assistant GM helper against EXPECT_ASSISTANT_GM_SHA256 (deployed-state.ps1 fills both from the repo)
# EXPECT_ASSISTANT_GM_SOURCE says where that hash came from ("the v0.25.0 copy", "main's copy"), for the line.
# Without EXPECT_* the build lines say what is deployed and nothing more.
#   stage files every file a stage copies verbatim from the repo (deploy/pi/stage-files.txt) is hashed and compared with the
#               copy the release (or main) would write; one WARNING per stale file names the stage to rerun
#               (backlog pi-deployed-file-hashes). The wrapper passes the list and the expected hashes as STAGE_FILES_B64
#               and EXPECT_STAGE_SHAS_B64 (lines "repo-path sha256", from EXPECT_STAGE_SOURCE) plus
#               EXPECT_STAGE_MAIN_SHAS_B64 (main's copies: stages 29 and 35 install from main, so a match is "ahead", not behind); on the Pi alone the list comes from the deployed
#               build ($TOOL_DIR/app/deploy/pi/stage-files.txt) and the expected copy is that build's own file.
#
#   game night  (containers only) what a game night needs: Foundry's /api/status active on the expected world (EXPECT_WORLD,
#               curse-of-strahd; another world is a warning naming it), the bridge's Foundry module link connected, free space on
#               the data disk (a warning under DISK_WARN_GB, 10), the bot's status endpoint answering and logged in, and an
#               expected service with no container at all (its compose profile never created) as a FAIL. GAME_NIGHT_CHECKS=0 skips it.
#
# Paths and commands can be overridden by environment for the tests: TOOL_DIR, TOOL_ETC, COMPOSE_PROJECT, and
# SYSTEMCTL, DOCKER, LDCONFIG (command names looked up on PATH).

set -uo pipefail

TOOL_DIR="${TOOL_DIR:-/opt/foundry-ai-tool}"
TOOL_ETC="${TOOL_ETC:-/etc/foundry-ai-tool}"
SYSTEMCTL="${SYSTEMCTL:-systemctl}"
JOURNALCTL="${JOURNALCTL:-journalctl}"
DOCKER="${DOCKER:-docker}"
LDCONFIG="${LDCONFIG:-ldconfig}"
COMPOSE_PROJECT="${COMPOSE_PROJECT:-foundry-ai-tool-pi}"
# A restart count at or above this on a unit or container is a crash loop (decision 41).
LOOP_RESTARTS="${LOOP_RESTARTS:-5}"
# The Assistant GM leaves the game when the nightly backup (04:30) stops Foundry, exits 1 and systemd starts it again
# 15 s later, so its count grows by one a night (audit 2026-11-24). A systemd unit whose last start fell in the backup
# window (04:30 to 08:00, minutes of the day below) is that routine, whatever the count; a restart at any other time
# counts as before. A fast loop ends in the failed state (stage 32 start limit), which fails for every unit.
BACKUP_WINDOW_FROM=270
BACKUP_WINDOW_TO=480
# Restart counts only grow. A running unit or container whose last start is older than this many hours is not looping:
# its restarts are old (a network outage weeks ago, say). Docker resets the count on a daemon or host restart.
LOOP_RECENT_HOURS="${LOOP_RECENT_HOURS:-24}"
started_long_ago() { # $1 a start time `date -d` reads; false when it cannot be read
  local t
  [ -n "$1" ] || return 1
  t="$(date -d "$1" +%s 2>/dev/null)" || return 1
  [[ "$t" =~ ^[0-9]+$ ]] || return 1
  [ $(($(date +%s) - t)) -gt $((LOOP_RECENT_HOURS * 3600)) ]
}
started_in_backup_window() { # $1 "Tue 2026-11-24 04:31:16 CET" (ActiveEnterTimestamp); false when it cannot be read
  local hh mm
  hh="$(printf '%s' "$1" | sed -n 's/.* \([0-9][0-9]\):[0-9][0-9]:[0-9][0-9].*/\1/p')"
  mm="$(printf '%s' "$1" | sed -n 's/.* [0-9][0-9]:\([0-9][0-9]\):[0-9][0-9].*/\1/p')"
  [[ "$hh" =~ ^[0-9]+$ && "$mm" =~ ^[0-9]+$ ]] || return 1
  local t=$((10#$hh * 60 + 10#$mm))
  [ "$t" -ge "$BACKUP_WINDOW_FROM" ] && [ "$t" -le "$BACKUP_WINDOW_TO" ]
}

# Docker prints StartedAt in UTC ("2026-12-02T03:30:12.5Z"); the window is in the Pi's local time.
docker_local_time() { # $1 StartedAt; prints "Tue 2026-12-02 04:31:12 CET" (the ActiveEnterTimestamp shape), or nothing when it cannot be read
  date -d "$1" '+%a %Y-%m-%d %H:%M:%S %Z' 2>/dev/null || true
}

# The most restarts the nightly backup alone can explain: one per full day since the container was created, plus one.
# An unreadable creation time gives 0, so nothing counts as routine.
backup_restarts_possible() { # $1 Created ("2026-11-25T10:00:00.123456789Z")
  local c now
  c="$(date -d "$1" +%s 2>/dev/null)" || c=""
  now="$(date +%s)"
  [[ "$c" =~ ^[0-9]+$ ]] || { printf '0'; return; }
  printf '%s' $(((now - c) / 86400 + 1))
}

n_ok=0
n_warn=0
n_fail=0
ok() { printf '    ok: %s\n' "$*"; n_ok=$((n_ok + 1)); }
warn() { printf '    WARNING: %s\n' "$*"; n_warn=$((n_warn + 1)); }
fail() { printf '    FAIL: %s\n' "$*"; n_fail=$((n_fail + 1)); }
say() { printf '==> %s\n' "$*"; }

have() { command -v "$1" >/dev/null 2>&1; }

# ---- containers first: they decide which side of the cutover the units are on ---------------------------------
# After the compose cutover the systemd units stay installed but disabled, so a stopped unit is the expected state and
# a running unit next to its own running container is a port clash. Only containers of this compose project count
# (a GitHub runner's job containers must not show up here).
mode=systemd
running_services=" "
all_services=" " # every service that has a container, running or not (the game night section needs both lists)

say "containers"
# Ask docker only while its service runs: with docker.socket enabled and docker.service stopped, `docker ps` would
# socket-activate the daemon and `restart: unless-stopped` would bring containers back from a check that must not
# change anything. Without systemctl there is nothing to ask first, so docker is queried directly.
docker_up=yes
if have "$DOCKER" && have "$SYSTEMCTL" && ! "$SYSTEMCTL" is-active --quiet docker.service 2>/dev/null; then
  docker_up=no
fi
ps_failed=no
if ! have "$DOCKER"; then
  ok "no Docker on this host (the stack runs on systemd)"
elif [ "$docker_up" = no ]; then
  warn "docker is installed but not running (docker.service is not active): the containers were not checked"
else
  if rows="$("$DOCKER" ps -a --filter "label=com.docker.compose.project=$COMPOSE_PROJECT" \
    --format '{{.Names}}|{{.Label "com.docker.compose.service"}}' 2>/dev/null)"; then
    :
  else
    ps_failed=yes
    rows=""
  fi
  if [ "$ps_failed" = yes ]; then
    warn "docker ps failed: the containers were not checked"
  elif [ -z "$rows" ]; then
    ok "no containers in project $COMPOSE_PROJECT (the stack runs on systemd)"
  else
    mode=containers
    dash_name=""
    while IFS='|' read -r name service; do
      [ -n "$name" ] || continue
      line="$("$DOCKER" inspect -f '{{.State.Status}}|{{.RestartCount}}|{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}|{{.State.StartedAt}}|{{.Created}}|{{.Config.Image}}' "$name" 2>/dev/null)" || line=""
      IFS='|' read -r state restarts health started created image <<<"$line"
      [[ "$restarts" =~ ^[0-9]+$ ]] || restarts=0
      # The tunnel and Syncthing containers are pinned by tag and digest in compose.yml: name the tag so a rollback to an older one shows.
      img_note=""
      if { [ "$service" = tunnel ] || [ "$service" = syncthing ]; } && [ -n "$image" ]; then
        img_tag="${image%%@*}"
        case "$img_tag" in *:*) img_note="; image ${img_tag##*:}" ;; esac
      fi
      all_services="$all_services$service "
      [ "$state" = running ] && running_services="$running_services$service "
      if [ "$state" = running ] && [ "$service" = dashboard ]; then dash_name="$name"; fi
      # RestartCount only grows. The Assistant GM container exits once a night when the backup stops Foundry and its
      # restart policy brings it back (audit 2026-12-02), so a running gm-browser whose last start fell in the backup
      # window is that routine, whatever the count. A start at any other time, or state restarting, fails as before
      # (docker keeps no history of earlier starts, so the count is also bounded: the backup alone explains at most one
      # restart per night since the container was created, plus one for tonight; more means restarts at other times).
      routine=no
      if [ "$service" = gm-browser ] && [ "$state" = running ] && [ "$restarts" -gt 0 ] && started_in_backup_window "$(docker_local_time "$started")" &&
        [ "$restarts" -le "$(backup_restarts_possible "$created")" ]; then
        routine=yes
      fi
      old=no
      if [ "$state" = running ] && [ "$restarts" -gt 0 ] && started_long_ago "$started"; then old=yes; fi
      if [ "$state" = restarting ] || { [ "$restarts" -ge "$LOOP_RESTARTS" ] && [ "$routine" = no ] && [ "$old" = no ]; }; then
        fail "container $service is in a crash loop ($state, $restarts restarts)"
      elif [ "$state" != running ]; then
        fail "container $service is $state"
      elif [ "$health" = unhealthy ]; then
        fail "container $service is unhealthy"
      elif [ "$health" = none ]; then
        warn "container $service has no health check"
      elif [ "$health" != healthy ]; then
        warn "container $service health is $health"
      elif [ "$routine" = yes ]; then
        ok "container $service is running and healthy; $restarts restart(s), the last at the nightly backup (routine)"
      elif [ "$old" = yes ]; then
        ok "container $service is running and healthy; $restarts old restart(s), none in the last $LOOP_RECENT_HOURS h$img_note"
      elif [ "$restarts" -gt 0 ]; then
        warn "container $service is healthy but restarted $restarts time(s)$img_note"
      else
        ok "container $service is running and healthy, no restarts$img_note"
      fi
    done <<<"$rows"
    # The Cloudflare hosts live in dashboard-access.env (set-dashboard-access.sh, stage 30). A stage 23 rerun or a rebuild that
    # drops one leaves the dashboard answering 421 for that host: every host listed there must be in the container's value.
    if [ -n "$dash_name" ] && [ -f "$TOOL_ETC/dashboard-access.env" ]; then
      want_hosts="$(sed -n 's/^DASHBOARD_ALLOWED_HOSTS=//p' "$TOOL_ETC/dashboard-access.env" | tail -n 1 | tr -d "\"' ")"
      have_hosts="$("$DOCKER" inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$dash_name" 2>/dev/null | sed -n 's/^DASHBOARD_ALLOWED_HOSTS=//p' | tail -n 1)"
      missing_hosts=""
      for h in ${want_hosts//,/ }; do
        case ",$have_hosts," in *",$h,"*) ;; *) missing_hosts="$missing_hosts $h" ;; esac
      done
      if [ -z "$want_hosts" ]; then
        ok "dashboard-access.env lists no dashboard hosts to compare"
      elif [ -n "$missing_hosts" ]; then
        fail "the dashboard container refuses these hosts from dashboard-access.env (421):$missing_hosts; run stage 23, then stage 30 or set-dashboard-access.sh"
      else
        ok "the dashboard container allows every host in dashboard-access.env"
      fi
    fi
  fi
  # A rehearsal (stage 24 on other ports) is its own project and restarts with the daemon: never leave one behind.
  if [ "$ps_failed" = no ] && [ -n "$("$DOCKER" ps -aq --filter "label=com.docker.compose.project=$COMPOSE_PROJECT-rehearsal" 2>/dev/null)" ]; then
    warn "a rehearsal stack is present (project $COMPOSE_PROJECT-rehearsal): stage 24 MODE=down with the rehearsal ports stops it"
  fi
fi

# NRestarts is cumulative since the last manual start, so a slow loop at other times of day plus one backup restart
# would still read as routine by the start time alone. The journal's "Scheduled restart job" lines (one per automatic
# restart, logged when systemd schedules it, so at the backup stop for a routine one) tell them apart: this counts
# those of the last 7 days that fall outside the backup window. An unreadable journal counts as none (the old rule).
restarts_outside_window() { # $1 unit
  local line hh mm t n=0
  while IFS= read -r line; do
    hh="$(printf '%s' "$line" | sed -n 's/^[^ ]*T\([0-9][0-9]\):\([0-9][0-9]\):[0-9][0-9].*/\1/p')"
    mm="$(printf '%s' "$line" | sed -n 's/^[^ ]*T[0-9][0-9]:\([0-9][0-9]\):[0-9][0-9].*/\1/p')"
    [[ "$hh" =~ ^[0-9]+$ && "$mm" =~ ^[0-9]+$ ]] || continue
    t=$((10#$hh * 60 + 10#$mm))
    if [ "$t" -lt "$BACKUP_WINDOW_FROM" ] || [ "$t" -gt "$BACKUP_WINDOW_TO" ]; then n=$((n + 1)); fi
  done < <("$JOURNALCTL" -u "$1" --since "7 days ago" -o short-iso --no-pager -q 2>/dev/null | grep 'Scheduled restart job' || true)
  printf '%s' "$n"
}

# ---- units ---------------------------------------------------------------------------------------------------
check_unit() { # $1 unit name, $2 compose service it becomes, $3 "required" or "optional"
  local unit="$1" service="$2" need="$3" props active sub restarts outside=0
  props="$("$SYSTEMCTL" show "$unit" -p LoadState -p ActiveState -p SubState -p NRestarts -p ActiveEnterTimestamp 2>/dev/null)" || props=""
  if ! printf '%s\n' "$props" | grep -q '^LoadState=loaded'; then
    if [ "$mode" = containers ] || [ "$need" = optional ]; then ok "$unit is not installed"; else fail "$unit is not installed"; fi
    return
  fi
  active="$(printf '%s\n' "$props" | sed -n 's/^ActiveState=//p')"
  sub="$(printf '%s\n' "$props" | sed -n 's/^SubState=//p')"
  restarts="$(printf '%s\n' "$props" | sed -n 's/^NRestarts=//p')"
  [[ "$restarts" =~ ^[0-9]+$ ]] || restarts=0
  local routine=no
  if [ "$service" = gm-browser ] && [ "$active" = active ] && [ "$restarts" -gt 0 ] &&
    started_in_backup_window "$(printf '%s\n' "$props" | sed -n 's/^ActiveEnterTimestamp=//p')"; then
    routine=yes
    outside="$(restarts_outside_window "$unit")"
    [[ "$outside" =~ ^[0-9]+$ ]] || outside=0
    [ "$outside" -eq 0 ] || routine=no
  fi
  if [ "$mode" = containers ]; then
    case "$running_services" in
      *" $service "*)
        if [ "$active" = active ] || [ "$sub" = auto-restart ]; then
          fail "$unit is $active and the $service container is running too: two copies on the same ports"
        else
          ok "$unit is $active (retired; the $service container runs)"
        fi
        return
        ;;
    esac
    # No running container for it: judge the unit as on systemd (a rollback under way, or a stopped container).
  fi
  local old=no
  if [ "$active" = active ] && [ "$restarts" -gt 0 ] &&
    started_long_ago "$(printf '%s\n' "$props" | sed -n 's/^ActiveEnterTimestamp=//p')"; then old=yes; fi
  if [ "$sub" = auto-restart ] || { [ "$restarts" -ge "$LOOP_RESTARTS" ] && [ "$routine" = no ] && [ "$old" = no ]; } ||
    { [ "$active" = failed ] && [ "$restarts" -gt 0 ]; }; then
    fail "$unit is in a crash loop ($active/$sub, $restarts restarts)"
  elif [ "$active" != active ]; then
    # A unit that is installed but stopped is expected for the Assistant GM during a kit session.
    if [ "$need" = required ] && [ "$mode" = systemd ]; then fail "$unit is $active ($sub)"; else warn "$unit is $active ($sub)"; fi
  elif [ "$routine" = yes ]; then
    ok "$unit is active, $restarts restart(s) since it was last started by hand, the last one in the nightly backup window (the backup stops Foundry and it rejoins by itself)"
  elif [ "$old" = yes ]; then
    ok "$unit is active, $restarts old restart(s), none in the last $LOOP_RECENT_HOURS h"
  elif [ "$restarts" -gt 0 ]; then
    if [ "$outside" -gt 0 ]; then
      warn "$unit is active but restarted $restarts time(s) since it started, $outside of them in the last 7 days outside the nightly backup window"
    else
      warn "$unit is active but restarted $restarts time(s) since it started"
    fi
  else
    ok "$unit is active, no restarts"
  fi
}

say "units ($mode)"
if have "$SYSTEMCTL"; then
  check_unit foundry.service foundry required
  check_unit foundry-ai-tool-bridge.service bridge required
  check_unit foundry-ai-tool-dashboard.service dashboard required
  check_unit foundry-ai-tool-gm-browser.service gm-browser optional
  check_unit foundry-ai-tool-discord-bot.service discord-bot optional
  # The host tunnel until stage 24 moves it into the "tunnel" container; running next to that container is a clash (one token, two connectors).
  check_unit foundry-ai-tool-cloudflared.service tunnel optional
  # Syncthing runs on one side only: the host unit, or (24-compose.sh MODE=syncthing) the "syncthing" container.
  # Both running is two daemons on one device ID and one home folder, so it fails like the tunnel does.
  check_unit foundry-ai-tool-syncthing.service syncthing optional
else
  warn "no systemctl here: the units were not checked"
fi

# ---- game night ----------------------------------------------------------------------------------------------
# What a game night needs, read from the running stack (backlog deployed-state-game-night; audit G1 readiness 12). Only on
# the containers path, and read-only: GETs on loopback, one link_status line to the bridge, df. GAME_NIGHT_CHECKS=0 skips it.
# Paths, ports and commands can be overridden for the tests (CURL, DF, FOUNDRY_STATUS_URL, BRIDGE_CONTROL_HOST/PORT, ...).
CURL="${CURL:-curl}"
DF="${DF:-df}"
GAME_NIGHT_CHECKS="${GAME_NIGHT_CHECKS:-1}"
EXPECT_SERVICES="${EXPECT_SERVICES:-foundry bridge dashboard gm-browser}"
EXPECT_WORLD="${EXPECT_WORLD:-curse-of-strahd}"
FOUNDRY_STATUS_URL="${FOUNDRY_STATUS_URL:-http://127.0.0.1:30000/api/status}"
BRIDGE_CONTROL_HOST="${BRIDGE_CONTROL_HOST:-127.0.0.1}"
BRIDGE_CONTROL_PORT="${BRIDGE_CONTROL_PORT:-31414}"
DATA_DISK_PATH="${DATA_DISK_PATH:-/var/lib/foundry}"
DISK_WARN_GB="${DISK_WARN_GB:-10}"

json_string() { # $1 json text, $2 key: the first string value of that key, or nothing
  printf '%s' "$1" | sed -n "s/.*\"$2\" *: *\"\\([^\"]*\\)\".*/\\1/p" | head -n 1
}

# The bridge answers one JSON line to link_status; the Foundry module's socket is "module":"connected" (the same test as
# healthcheck.mjs link). Exit 0 connected, 1 answered without a module, 2 no answer. A subshell, so a refused
# connection cannot end this script.
bridge_link() (
  { exec 3<>"/dev/tcp/$BRIDGE_CONTROL_HOST/$BRIDGE_CONTROL_PORT"; } 2>/dev/null || exit 2
  printf '{"id":"link","method":"link_status"}\n' >&3
  line=""
  IFS= read -r -t 5 line <&3 || true
  [ -n "$line" ] || exit 2
  grep -Eq '"module" *: *"connected"' <<<"$line"
)

# Does something run this service without a container? Its unit is loaded and active.
unit_runs() { # $1 unit
  local props
  props="$("$SYSTEMCTL" show "$1" -p LoadState -p ActiveState 2>/dev/null)" || return 1
  printf '%s\n' "$props" | grep -q '^LoadState=loaded' && printf '%s\n' "$props" | grep -q '^ActiveState=active'
}
unit_loaded() { # $1 unit
  "$SYSTEMCTL" show "$1" -p LoadState 2>/dev/null | grep -q '^LoadState=loaded'
}

if [ "$mode" = containers ] && [ "$GAME_NIGHT_CHECKS" != 0 ]; then
  say "game night"
  # An expected service with no container at all (its compose profile was never created) runs nothing: FAIL. The
  # profile services (bot, tunnel, Syncthing) count only when their host unit is installed but not the one running them.
  for service in $EXPECT_SERVICES; do
    case "$all_services" in
      *" $service "*) ;;
      *) fail "service $service has no container (its compose profile was never created): nothing runs it" ;;
    esac
  done
  if have "$SYSTEMCTL"; then
    for pair in discord-bot:foundry-ai-tool-discord-bot.service tunnel:foundry-ai-tool-cloudflared.service syncthing:foundry-ai-tool-syncthing.service; do
      service="${pair%%:*}"
      unit="${pair#*:}"
      case "$all_services" in *" $service "*) continue ;; esac
      if unit_loaded "$unit" && ! unit_runs "$unit"; then
        fail "service $service has no container and $unit is not running: nothing runs it"
      fi
    done
  fi

  # Foundry: /api/status says whether a world is active and which. A trial or kit world is a warning that names it.
  case "$all_services" in
    *" foundry "*)
      body="$("$CURL" -fsS -m 5 "$FOUNDRY_STATUS_URL" 2>/dev/null)" || body=""
      if [ -z "$body" ]; then
        fail "Foundry's /api/status does not answer ($FOUNDRY_STATUS_URL)"
      elif ! printf '%s' "$body" | grep -Eq '"active" *: *true'; then
        fail "Foundry answers but no world is active (the setup screen shows); the players cannot join"
      else
        world="$(json_string "$body" world)"
        if [ "$world" = "$EXPECT_WORLD" ]; then
          ok "Foundry is active on world $EXPECT_WORLD"
        elif [ -n "$world" ]; then
          warn "Foundry is active on world $world, not $EXPECT_WORLD (a trial or kit session open?)"
        else
          warn "Foundry is active but /api/status names no world (expected $EXPECT_WORLD)"
        fi
      fi
      ;;
  esac

  # The bridge's module link: the Assistant GM browser (or a GM tab) holds the Foundry module's socket. Without it no tool
  # reaches the world. FAIL when the Assistant GM container runs and has no link; a warning otherwise (a kit session, a
  # stack without the Assistant GM, a stack that has just started).
  case "$all_services" in
    *" bridge "*)
      bridge_link
      rc=$?
      gm_runs=no
      case "$running_services" in *" gm-browser "*) gm_runs=yes ;; esac
      case "$rc" in
        0) ok "the bridge's Foundry module link is connected" ;;
        1)
          if [ "$gm_runs" = yes ]; then
            fail "the bridge has no Foundry module link although the Assistant GM container runs"
          else
            warn "the bridge has no Foundry module link (the Assistant GM container is not running)"
          fi
          ;;
        *) fail "the bridge's control port does not answer on $BRIDGE_CONTROL_HOST:$BRIDGE_CONTROL_PORT (link_status)" ;;
      esac
      ;;
  esac

  # Free space on the data disk.
  df_path="$DATA_DISK_PATH"
  [ -d "$df_path" ] || df_path=/
  free_kb="$("$DF" -Pk "$df_path" 2>/dev/null | awk 'NR==2 {print $4}')"
  if [[ "$free_kb" =~ ^[0-9]+$ ]]; then
    free_gb=$((free_kb / 1048576))
    if [ "$free_gb" -lt "$DISK_WARN_GB" ]; then
      warn "only $free_gb GB free on the data disk ($df_path); under $DISK_WARN_GB GB a recording or a backup may not fit"
    else
      ok "$free_gb GB free on the data disk ($df_path)"
    fi
  else
    warn "free space on the data disk could not be read ($df_path)"
  fi

  # The Discord bot: the status endpoint (port from discord-bot.env, set by stage 27) answers and says it is logged in.
  bot_runs=no
  case "$running_services" in *" discord-bot "*) bot_runs=yes ;; esac
  if [ "$bot_runs" = no ] && have "$SYSTEMCTL" && unit_runs foundry-ai-tool-discord-bot.service; then bot_runs=yes; fi
  if [ "$bot_runs" = yes ]; then
    bot_port="$(sed -n 's/^FOUNDRY_AI_BOT_STATUS_PORT=//p' "$TOOL_ETC/discord-bot.env" 2>/dev/null | tail -n 1 | tr -d "\"' ")"
    if ! [[ "$bot_port" =~ ^[0-9]+$ ]]; then
      warn "the bot's status endpoint is off (no FOUNDRY_AI_BOT_STATUS_PORT in discord-bot.env; stage 27): the recorder's health is not read"
    else
      # The host the bot listens on, read the way healthcheck.mjs botHealthy does: empty or 0.0.0.0 is loopback, :: is ::1.
      bot_host="$(sed -n 's/^FOUNDRY_AI_BOT_STATUS_HOST=//p' "$TOOL_ETC/discord-bot.env" 2>/dev/null | tail -n 1 | tr -d "\"' ")"
      case "$bot_host" in
        '' | 0.0.0.0) bot_host=127.0.0.1 ;;
        '::') bot_host='[::1]' ;;
        *:*) bot_host="[$bot_host]" ;;
      esac
      [[ "$bot_host" =~ ^[][A-Za-z0-9.:_-]+$ ]] || bot_host=127.0.0.1
      bot_body="$("$CURL" -fsS -m 5 "http://$bot_host:$bot_port/status" 2>/dev/null)" || bot_body=""
      if [ -z "$bot_body" ]; then
        fail "the bot's status endpoint does not answer on port $bot_port"
      elif printf '%s' "$bot_body" | grep -Eq '"loggedIn" *: *true'; then
        ok "the bot's status endpoint answers and the bot is logged in"
      elif printf '%s' "$bot_body" | grep -Eq '"loggedIn" *: *false'; then
        fail "the bot's status endpoint answers but the bot is not logged in to Discord"
      else
        warn "the bot's status endpoint answers, but this bot build does not say whether it is logged in (deploy the newest release)"
      fi
    fi
  fi
fi

# ---- env names -----------------------------------------------------------------------------------------------
# Names only. A line "NAME=" or NAME="" (stage 7 writes quoted values) with nothing inside counts as missing.
env_has() { # $1 file, $2 extended regex of the name(s)
  [ -f "$1" ] && grep -Eq "^($2)=[\"']?[^\"']" "$1"
}
need_env() { # $1 file, $2 name regex, $3 level (fail|warn), $4 what breaks without it
  if [ ! -f "$1" ]; then
    $3 "$1 is missing ($4)"
  elif env_has "$1" "$2"; then
    ok "$(basename "$1") sets ${2//|/ or }"
  else
    $3 "$(basename "$1") has no ${2//|/ or } ($4)"
  fi
}

say "env (names only)"
need_env "$TOOL_ETC/dashboard.env" DASHBOARD_FOUNDRY_URL warn "the GM page cannot open Foundry, the Live window stays blank and the initiative ribbon shows initials; run stage 7 again with DASHBOARD_FOUNDRY_URL=https://play.<domain>"
need_env "$TOOL_ETC/dashboard.env" OBSIDIAN_VAULT_NAME warn "dashboard links into Obsidian stay off; run stage 7"
need_env "$TOOL_ETC/bridge.env" FOUNDRY_AI_OBSIDIAN_DIR warn "the Obsidian export has no folder; run stage 7"
need_env "$TOOL_ETC/bridge.env" FOUNDRY_AI_OPEN_BASE warn "'Open in Foundry' links stay off; run stage 7 with OPEN_BASE"
need_env "$TOOL_ETC/dashboard-access.env" 'GM_DASHBOARD_TOKEN|GM_EMAILS' warn "no GM/player split: on containers the dashboard refuses to start, on the systemd units everyone who reaches port 3000 is treated as the GM and sees spoilers; run set-dashboard-access.sh"
if [ -f "$TOOL_ETC/assistant-gm.env" ]; then
  need_env "$TOOL_ETC/assistant-gm.env" ASSISTANT_GM_PASSWORD warn "the headless GM cannot log in"
else
  warn "$TOOL_ETC/assistant-gm.env is missing: the Assistant GM browser has no user (stage 5 check world / stage 11)"
fi

# ---- packages ------------------------------------------------------------------------------------------------
say "packages"
# Read the whole list first: grep -q quits at the first match, and under pipefail a real Pi's long
# `ldconfig -p` output would then end in SIGPIPE and read as "missing".
libs="$("$LDCONFIG" -p 2>/dev/null)" || libs=""
if grep -q 'libicuuc\.so' <<<"$libs"; then
  ok "libicu is installed"
else
  warn "libicu is missing: the GitHub runner (stage 17) stops without it"
fi
for cmd in chromium git; do
  if have "$cmd"; then ok "$cmd is installed"; else warn "$cmd is missing (stage 5 installs it)"; fi
done

# ---- build ---------------------------------------------------------------------------------------------------
# Stage 5 writes the ref it built to $TOOL_DIR/app/.tool-ref. The Pi runs release tags (D-126), so "main's build" is
# the newest vX.Y.Z tag: the wrapper passes it as EXPECT_REF and the count of main commits after it as
# EXPECT_MAIN_AHEAD. package.json's version is not compared: it only changes at a release, so a match proves nothing.
say "deployed build"
app="$TOOL_DIR/app"
if [ -f "$app/.tool-ref" ]; then
  have_ref="$(head -n 1 "$app/.tool-ref")"
  ahead=""
  [ -z "${EXPECT_MAIN_AHEAD:-}" ] || ahead="; main is ${EXPECT_MAIN_AHEAD} commit(s) past it"
  if [ -z "${EXPECT_REF:-}" ]; then
    ok "deployed ref is ${have_ref:-unknown} (no EXPECT_REF given)"
  elif [ "$have_ref" = "$EXPECT_REF" ]; then
    ok "deployed ref $have_ref is the newest release${ahead}"
  else
    warn "deployed ref is ${have_ref:-unknown}, the newest release is $EXPECT_REF${ahead}: deploy again (stage 5)"
  fi
elif [ -f "$app/package.json" ]; then
  warn "no $app/.tool-ref: the deployed ref is unknown (a build from before stage 5 wrote it)"
else
  fail "no build at $app (stage 5 has not run)"
fi
helper="$TOOL_DIR/gm-browser/assistant-gm.mjs"
if [ -f "$helper" ]; then
  have_sha="$(sha256sum "$helper" | awk '{print $1}')"
  if [ -z "${EXPECT_ASSISTANT_GM_SHA256:-}" ]; then
    ok "Assistant GM helper is $have_sha (no EXPECT_ASSISTANT_GM_SHA256 given)"
  elif [ "$have_sha" = "$EXPECT_ASSISTANT_GM_SHA256" ]; then
    ok "Assistant GM helper matches ${EXPECT_ASSISTANT_GM_SOURCE:-the repo copy}"
  else
    warn "Assistant GM helper differs from ${EXPECT_ASSISTANT_GM_SOURCE:-the repo copy}: copy scripts/pi/remote/assistant-gm.mjs and run stage 5 again"
  fi
else
  warn "no Assistant GM helper at $helper"
fi

# ---- stage files ---------------------------------------------------------------------------------------------
# A stage that copies a file from the repo (a browser driver, a watcher) leaves it where it is until the stage is run
# again, so a newer release can sit next to an older driver. A missing file means that stage has not run (not "behind").
say "stage files"
list=""
if [ -n "${STAGE_FILES_B64:-}" ]; then
  list="$(printf '%s' "$STAGE_FILES_B64" | base64 -d 2>/dev/null)" || list=""
elif [ -f "$app/deploy/pi/stage-files.txt" ]; then
  list="$(cat "$app/deploy/pi/stage-files.txt")"
fi
expect_shas=""
[ -z "${EXPECT_STAGE_SHAS_B64:-}" ] || expect_shas="$(printf '%s' "$EXPECT_STAGE_SHAS_B64" | base64 -d 2>/dev/null)" || expect_shas=""
expect_main_shas=""
[ -z "${EXPECT_STAGE_MAIN_SHAS_B64:-}" ] || expect_main_shas="$(printf '%s' "$EXPECT_STAGE_MAIN_SHAS_B64" | base64 -d 2>/dev/null)" || expect_main_shas=""
if [ -z "$list" ]; then
  warn "no stage file list (the deployed build has no deploy/pi/stage-files.txt and none was passed): the stage files were not compared"
else
  behind=0
  ahead=0
  current=0
  absent=0
  while IFS='|' read -r stage rel repo_path; do
    case "$stage" in '' | '#'*) continue ;; esac
    [ -n "$rel" ] && [ -n "$repo_path" ] || continue
    installed="$TOOL_DIR/$rel"
    if [ ! -f "$installed" ]; then
      absent=$((absent + 1))
      continue
    fi
    want="$(printf '%s\n' "$expect_shas" | awk -v p="$repo_path" '$1 == p {print $2; exit}')"
    from="${EXPECT_STAGE_SOURCE:-the release copy}"
    main_want="$(printf '%s\n' "$expect_main_shas" | awk -v p="$repo_path" '$1 == p {print $2; exit}')"
    if [ -z "$want" ] && [ -f "$app/$repo_path" ]; then
      want="$(sha256sum "$app/$repo_path" | awk '{print $1}')"
      from="the deployed build's copy"
    fi
    if [ -z "$want" ]; then
      warn "$installed: no copy of $repo_path to compare with"
      continue
    fi
    have="$(sha256sum "$installed" | awk '{print $1}')"
    if [ "$have" = "$want" ]; then
      current=$((current + 1))
    elif [ -n "$main_want" ] && [ "$have" = "$main_want" ]; then
      # Stages 29 and 35 install from main at the merge commit, so a file can be newer than the release.
      ahead=$((ahead + 1))
      ok "$installed matches main's copy of $repo_path (ahead of $from)"
    else
      behind=$((behind + 1))
      warn "$installed differs from $from of $repo_path${main_want:+ and from main}: run stage $stage again"
    fi
  done <<<"$list"
  if [ "$behind" -eq 0 ]; then
    ok "stage files: $current match, $ahead ahead of the release, $absent not installed, 0 behind"
  else
    printf '    stage files: %d behind, %d match, %d ahead, %d not installed\n' "$behind" "$current" "$ahead" "$absent"
  fi
fi

printf 'deployed-state: %d ok, %d warning(s), %d failed\n' "$n_ok" "$n_warn" "$n_fail"
[ "$n_fail" -eq 0 ]
