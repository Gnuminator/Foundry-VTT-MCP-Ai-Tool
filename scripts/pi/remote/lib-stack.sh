#!/usr/bin/env bash
# The Compose helpers of the Orange Pi stage scripts (use_stack, the svc_* and stack_* helpers): split out of lib.sh so each file
# stays under the 1000-line limit (backlog pi-lib-split). It is NOT sourced by lib.sh: a stage that needs it is run with it piped
# in between, in this order:
#   cat scripts/pi/remote/lib.sh scripts/pi/remote/lib-stack.sh scripts/pi/remote/<stage>.sh | ssh foundry-pi 'bash -s'
# and calls need_lib_stack (lib.sh) as its first step, so a run without this file stops before it changes anything.
# scripts/pi/lib-stack-split.test.mjs lists the stages that need it and checks every command, doc and test that runs one.
# It uses lib.sh (out, say, ok, warn, die, containers_of, require_quiet, ...) and lib.sh needs nothing from it except the
# bot_* helpers (bot_logs_hint, bot_recreate) and the cftunnel_* helpers (cftunnel_wait_ready, cftunnel_recreate), which the bot
# and tunnel stages carry it for.

# ---- Day two on the stack: units or containers (backlog pi-compose-day-two, D-149) ----------------------------------------
# A stage that has to start, stop or restart Foundry, the bridge, the dashboard or the Assistant GM browser calls
# `use_stack "<what>"` right after require_root (instead of refuse_when_cut_over) and then drives the four services only
# through the svc_* helpers below. use_stack sets STACK to "units" (no container of the live project exists: the systemd
# units run them, exactly as before) or "containers" (the stack was cut over: the containers run them and the units are
# off). The units path of every helper runs the very systemctl commands the stages ran before, so a Pi on systemd behaves
# as it did. Never overridden by FORCE=1. A silent Docker daemon is "unknown" and refuses (fail closed), as before.
# A unit and a container running together (a mixed state) refuses too: two copies of one service.
STACK=units
# discord-bot (the recorder, compose profile discord-bot) is the fifth: it has a container only after stage 24 MODE=bot, so every
# loop over this list treats "no container" as "still a unit" (use_stack, containers_stale and containers_apply do).
STACK_SERVICES="foundry bridge dashboard gm-browser discord-bot"

# svc_unit SERVICE: the systemd unit of a stack service.
svc_unit() {
  case "$1" in
    foundry) echo foundry.service ;;
    bridge) echo foundry-ai-tool-bridge.service ;;
    dashboard) echo foundry-ai-tool-dashboard.service ;;
    gm-browser) echo foundry-ai-tool-gm-browser.service ;;
    discord-bot) echo "$BOT_UNIT" ;;
    *) return 1 ;;
  esac
}

use_stack() {
  local what="$1" ids s st_ids
  STACK=units
  command -v docker >/dev/null 2>&1 || return 0
  if ! ids="$(containers_of "$COMPOSE_LIVE_PROJECT" "" -a)"; then
    docker_cannot_return && return 0
    die "the Docker daemon does not answer, so whether the stack runs as containers is unknown: $what is refused (it could start a systemd unit next to a container). Look at: systemctl status docker. Nothing was changed"
  fi
  # A Syncthing container (profile syncthing, st_use) is not a stack container: alone it must not read as "the stack was cut over".
  if [ -n "$ids" ]; then
    st_ids="$(containers_of "$COMPOSE_LIVE_PROJECT" syncthing -a 2>/dev/null || true)"
    [ -z "$st_ids" ] || ids="$(printf '%s\n' "$ids" | grep -vxF -f <(printf '%s\n' "$st_ids") || true)"
  fi
  [ -n "$ids" ] || return 0
  if have_systemd; then
    for s in $STACK_SERVICES; do
      # The bot is a unit until stage 24 MODE=bot moves it: a bot unit next to the four containers is the normal state then.
      if [ "$s" = discord-bot ] && [ -z "$(containers_of "$COMPOSE_LIVE_PROJECT" discord-bot -a 2>/dev/null || true)" ]; then continue; fi
      ! systemctl is-active --quiet "$(svc_unit "$s")" 2>/dev/null ||
        die "$(svc_unit "$s") runs next to the containers of $COMPOSE_LIVE_PROJECT (a mixed state, two copies of one service): $what is refused. Look: deploy/pi/deployed-state.sh; then stage 24 MODE=rollback. Nothing was changed"
    done
  fi
  STACK=containers
}

# svc_cid SERVICE [-a]: the container id of a stack service (-a: a stopped one too); empty when there is none. Returns 1
# when the Docker daemon does not answer (unknown is not "no container": a caller must not read it as "nothing to stop").
svc_cid() {
  local ids
  ids="$(containers_of "$COMPOSE_LIVE_PROJECT" "$1" "${2:-}" 2>/dev/null)" || return 1
  printf '%s' "$ids" | head -n 1
}
# svc_active SERVICE: runs now. Returns 0 running, 1 not running, 2 unknown (containers only: the Docker daemon does not answer).
# Most callers read 2 as "not running" (they test only for 0); a caller where that would be unsafe tests for 1 as in stage 21.
svc_active() {
  local cid
  if [ "$STACK" = containers ]; then
    cid="$(svc_cid "$1")" || return 2
    [ -n "$cid" ] || return 1
  else
    systemctl is-active --quiet "$(svc_unit "$1")" || return 1
  fi
}
# svc_wanted SERVICE: runs now, or is set up to run (enabled unit, existing container): "it was part of the stack". On
# containers it means "the container exists", so an Assistant GM container someone stopped on purpose is started again by
# a stage that stopped it; the units only restart an enabled one.
svc_wanted() {
  if [ "$STACK" = containers ]; then
    [ -n "$(svc_cid "$1" -a)" ]
  else
    systemctl is-active --quiet "$(svc_unit "$1")" || systemctl is-enabled --quiet "$(svc_unit "$1")" 2>/dev/null
  fi
}
# stack_docker ARGS: plain docker. Every stage bundle carries lib.sh, and the remote-command guard asks for any bundle that
# spells out a container stop, restart or remove. Only the five use_stack stages and this file call stack_docker and
# stack_compose (cutover-guard.test.mjs pins that list and the verbs), so the verbs go through this wrapper instead of
# making all 20 bundles ask; the guard asks for stack_docker / stack_compose verbs written in a command or in any file
# that is not a stage script, so the wrapper is no way around the rule.
stack_docker() { docker "$@"; }
# svc_stop SERVICE: stops it (a stopped one is fine). Containers: docker stop on the existing container, which keeps the
# 90 s grace of the compose file; nothing is recreated or removed.
svc_stop() {
  local cid
  if [ "$STACK" = containers ]; then
    cid="$(svc_cid "$1")" || {
      warn "the Docker daemon does not answer, so whether the $1 container runs is unknown: it was not stopped"
      return 1
    }
    [ -z "$cid" ] && return 0
    stack_docker stop "$cid" >/dev/null || return 1
    # Read it back: a stop that returned but left the container running must not pass (a failed stop already returned above).
    [ "$(timeout 20 docker inspect -f '{{.State.Running}}' "$cid" 2>/dev/null || true)" != true ] || {
      warn "the $1 container ($cid) is not confirmed stopped"
      return 1
    }
  else
    systemctl stop "$(svc_unit "$1")"
  fi
}
# svc_start SERVICE: starts it. Containers: docker start on the existing container (a missing container is an error).
svc_start() {
  local cid
  if [ "$STACK" = containers ]; then
    cid="$(svc_cid "$1" -a)"
    [ -n "$cid" ] || {
      warn "no container of the service $1 in $COMPOSE_LIVE_PROJECT"
      return 1
    }
    docker start "$cid" >/dev/null
  else
    systemctl start "$(svc_unit "$1")"
  fi
}
# svc_restart SERVICE: restarts it, starts it when stopped.
svc_restart() {
  local cid
  if [ "$STACK" = containers ]; then
    cid="$(svc_cid "$1" -a)"
    [ -n "$cid" ] || {
      warn "no container of the service $1 in $COMPOSE_LIVE_PROJECT"
      return 1
    }
    stack_docker restart "$cid" >/dev/null
  else
    systemctl restart "$(svc_unit "$1")"
  fi
}
# svc_try_restart SERVICE: restarts it only when it runs (a stopped one stays stopped).
svc_try_restart() {
  if [ "$STACK" = containers ]; then
    ! svc_active "$1" || svc_restart "$1"
  else
    systemctl try-restart "$(svc_unit "$1")"
  fi
}
# svc_logs_hint SERVICE: the command to read its log, for messages.
svc_logs_hint() {
  if [ "$STACK" = containers ]; then
    echo "docker logs --tail 50 \$(docker ps -aq --filter label=com.docker.compose.project=$COMPOSE_LIVE_PROJECT --filter label=com.docker.compose.service=$1)"
  else
    echo "journalctl -u $(svc_unit "$1") -n 50"
  fi
}
# svc_logs SERVICE [SINCE]: the service's log lines since SINCE (a "YYYY-MM-DD HH:MM:SS" time; without it the last 200 lines),
# plain text, no timestamps; nothing when the service has no container or the daemon does not answer. Never fails: callers
# grep the output. Containers: docker logs (stdout and stderr); units: journalctl -u.
svc_logs() {
  local cid
  if [ "$STACK" = containers ]; then
    cid="$(svc_cid "$1" -a)" || return 0
    [ -n "$cid" ] || return 0
    if [ -n "${2:-}" ]; then
      docker logs --since "$(date -d "$2" +%s 2>/dev/null || echo 0)" "$cid" 2>&1 || true
    else
      docker logs --tail 200 "$cid" 2>&1 || true
    fi
  elif [ -n "${2:-}" ]; then
    journalctl -u "$(svc_unit "$1")" --since "$2" --no-pager -o cat 2>/dev/null || true
  else
    journalctl -u "$(svc_unit "$1")" -n 200 --no-pager -o cat 2>/dev/null || true
  fi
}
# svc_gm_log SINCE: the Assistant GM browser's log lines since SINCE (a "YYYY-MM-DD HH:MM:SS" time); nothing when unknown.
svc_gm_log() { svc_logs gm-browser "$1"; }
# svc_gm_joined SINCE [WORLD]: the Assistant GM browser logged "joined world [WORLD]" since SINCE.
svc_gm_joined() {
  [ -n "${1:-}" ] || return 1 # no start time: an old join line must not count
  [ "$(svc_gm_log "$1" | grep -c "\[assistant-gm\] joined world${2:+ $2 }" || true)" -gt 0 ]
}

# ---- Porting a stage to the stack: the helpers every stage lane uses (backlog pi-compose-foundation, D-153) ---------------
# A stage that still calls refuse_when_cut_over is ported by replacing that line with `use_stack "<what>"` and its systemctl
# and journalctl calls on the four services (and the Discord bot, once it is a container) with the helpers here. Every helper
# has a units path that runs the very systemctl commands the stage ran before, so a Pi on systemd behaves as it did, and a
# containers path. Write NO stage-local docker code: only lib-stack.sh calls stack_docker and stack_compose (cutover-guard.test.mjs).
# After the port change that stage's file in scripts/pi/stack-stages.d/ from `refuse` to `use_stack`; add a containers
# scenario next to the units one (container-test/bin/fake-docker is the one stand-in for docker, see its header).
#
#   was (units)                                         now (units and containers)
#   systemctl start|stop|restart|try-restart UNIT       svc_start | svc_stop | svc_restart | svc_try_restart SERVICE
#   systemctl is-active UNIT                            svc_active SERVICE       (svc_wanted: running or set up to run)
#   enable_unit UNIT [DEPENDENCY_FILE...]               svc_up_or_enable SERVICE [DEPENDENCY_FILE...]
#   a changed env file, then restart the unit           stack_env_apply SERVICE NAME VALUE   (.env key + recreate; no restart)
#   systemctl daemon-reload + restart after a change    svc_recreate SERVICE
#   journalctl -u UNIT --since T                        svc_logs SERVICE [SINCE]
#   `systemctl is-active` after a start                 svc_wait_healthy SERVICE [SECONDS]
#   a command run on the host for the service           svc_exec SERVICE COMMAND [ARG...]
#   browser_joined UNIT                                 svc_gm_joined SINCE [WORLD]   (SINCE = the time the stage started it)
#   "see: journalctl -u UNIT" in a message              $(svc_logs_hint SERVICE)
#   systemctl show -p ... / is-enabled (a read)         svc_wanted / svc_active; svc_unit SERVICE names the unit
# Rules (the per-stage checklist, docs/dev/pi/stack-and-ops.md):
# - `docker restart` does not read an env file again: after changing /etc/foundry-ai-tool/*.env or deploy/pi/.env the container
#   is RECREATED (svc_recreate, or stack_env_apply for a deploy/pi/.env key), never svc_restart.
# - require_quiet "<what>" BEFORE anything that stops or recreates a running service, and before the file it depends on is written
#   (a refusal must leave the Pi as it was). svc_stop, svc_restart and svc_recreate do not ask: that is the stage's call.
# - svc_gm_joined takes the time the stage started the Assistant GM, never a fixed "last 3 minutes".
# - Never `docker compose config` (it prints secrets) and never --force-recreate (the two exceptions are
#   bot_recreate and cftunnel_recreate in lib.sh, each pinned by a test).

# svc_run_id SERVICE: names the current run of a service's container (its creation time and start time); empty when it does not
# run. Two reads that differ mean it was recreated or restarted in between. Containers only. Read-only.
svc_run_id() {
  local cid
  svc_active "$1" || return 0
  cid="$(svc_cid "$1" 2>/dev/null || true)"
  [ -n "$cid" ] || return 0
  timeout 20 docker inspect -f '{{.Created}} {{.State.StartedAt}}' "$cid" 2>/dev/null || true
}
# svc_started_epoch SERVICE: when the running container started (epoch seconds), empty when unknown. Containers only. Read-only.
svc_started_epoch() {
  local cid t
  cid="$(svc_cid "$1" 2>/dev/null || true)"
  [ -n "$cid" ] || return 0
  t="$(timeout 20 docker inspect -f '{{.State.StartedAt}}' "$cid" 2>/dev/null || true)"
  [ -z "$t" ] || date -d "$t" +%s 2>/dev/null || true
}

# svc_recreate SERVICE: applies a changed setting and leaves a NEW run of the service (call it only when something changed).
# Containers: `compose up -d --no-deps SERVICE` (compose recreates it when its image or configuration, including the .env values
# it reads, changed; a stopped or missing one is started; the other three are untouched), and when the service ran and compose saw
# no change (a changed file under a bind mount), a restart. Units: daemon-reload,
# then restart (a stopped unit starts), which is what enable_unit does after a changed unit or env file. Returns 1 when the
# service did not come back (callers add `|| die "... see: $(svc_logs_hint SERVICE)"`).
svc_recreate() {
  local before after
  if [ "$STACK" = containers ]; then
    before="$(svc_run_id "$1")"
    stack_compose up -d --no-deps "$1" >/dev/null || {
      warn "docker compose could not bring up the $1 container"
      return 1
    }
    # Compose recreates only for a change it can see (image, config, the env values). A change in a bind-mounted file (options.json,
    # the join page) is invisible to it: a service that ran and is still the same run is restarted, as the units path always does.
    after="$(svc_run_id "$1")"
    if [ -n "$before" ] && [ "$before" = "$after" ]; then svc_restart "$1" || return 1; fi
  else
    systemctl daemon-reload
    systemctl restart "$(svc_unit "$1")"
  fi
}

# svc_wait_healthy SERVICE [SECONDS]: waits (default 60) until the service is up: a container with a health check until it is
# healthy (one without: until it runs), a unit until it is active. Returns 0 up; 1 when it is unhealthy, exited, or not up in
# time (a warning names the log to read). A restarting container (a crash loop) is never "up". Read-only.
svc_wait_healthy() {
  local svc="$1" secs="${2:-60}" cid st="" waited=0
  while :; do
    st=""
    if [ "$STACK" = containers ]; then
      cid="$(svc_cid "$svc" -a 2>/dev/null || true)"
      if [ -n "$cid" ]; then
        st="$(timeout 20 docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$cid" 2>/dev/null || true)"
      fi
      case "$st" in
        healthy | running) return 0 ;;
        exited | dead)
          warn "the $svc container is $st; see: $(svc_logs_hint "$svc")"
          return 1
          ;;
      esac
    elif systemctl is-active --quiet "$(svc_unit "$svc")" 2>/dev/null; then
      return 0
    fi
    [ "$waited" -lt "$secs" ] || break
    sleep 2
    waited=$((waited + 2))
  done
  warn "$svc is not up after ${secs}s (${st:-no container or unit state}); see: $(svc_logs_hint "$svc")"
  return 1
}

# svc_stays_up SERVICE: the service was just started and must still be running 3 seconds later, twice (a crash loop or an exit
# fails). Containers read State.Status only, never the health check: a service with a long health start period (gm-browser: its
# health is the world link, which the caller waits for itself) is "starting" for a minute and still fine. Units: is-active twice.
# Returns 0 up; 1 not up (a warning names the log to read). Read-only.
svc_stays_up() {
  local svc="$1" cid st i
  for i in 1 2; do
    sleep 3
    if [ "$STACK" = containers ]; then
      cid="$(svc_cid "$svc" -a 2>/dev/null || true)"
      st=""
      [ -z "$cid" ] || st="$(timeout 20 docker inspect -f '{{.State.Status}}' "$cid" 2>/dev/null || true)"
      [ "$st" = running ] || { warn "the $svc container is ${st:-missing} after its start; see: $(svc_logs_hint "$svc")"; return 1; }
    else
      systemctl is-active --quiet "$(svc_unit "$svc")" 2>/dev/null || { warn "$svc is not active after its start; see: $(svc_logs_hint "$svc")"; return 1; }
    fi
  done
}

# svc_exec SERVICE COMMAND [ARG...]: runs a command where the service runs. Containers: docker exec in the running container
# (no tty; fails when it is not running). Units: the command runs on the host, which is where the unit's program and files are.
# Returns the command's status. It NEVER reads the caller's stdin (stdin is closed for the command): a stage piped in over
# `ssh host bash -s` has the rest of its own script on stdin, and `docker exec -i` would eat it (the 2026-12-02 sitting: stage 27
# stopped with exit 0, stage 30 lost its last lines). A caller that feeds the command data uses svc_exec_stdin.
svc_exec() {
  svc_exec_stdin "$@" </dev/null
}

# svc_exec_stdin SERVICE COMMAND [ARG...]: svc_exec that passes its own stdin on to the command (docker exec -i). Only for a
# caller that pipes or redirects data into it explicitly: printf %s "$x" | svc_exec_stdin bridge tee /f
svc_exec_stdin() {
  local svc="$1" cid
  shift
  if [ "$STACK" = containers ]; then
    cid="$(svc_cid "$svc")" || {
      warn "the Docker daemon does not answer, so the $svc container cannot be reached"
      return 1
    }
    [ -n "$cid" ] || {
      warn "the $svc container is not running"
      return 1
    }
    stack_docker exec -i "$cid" "$@"
  else
    "$@"
  fi
}

# svc_up_or_enable SERVICE [DEPENDENCY_FILE...]: the stand-in for enable_unit on a stack service: make sure it runs, and apply what
# changed. Units: exactly enable_unit "$(svc_unit SERVICE)" [DEPENDENCY_FILE...]. Containers: no container yet: compose creates
# and starts it; a stopped one is brought up through compose (recreated first when its configuration changed); a running one is
# left alone, unless a DEPENDENCY_FILE changed in this run (write_file or mark_changed) or is newer than the running container
# (a refused run left it on disk), or RESTART_UNITS=1, when it is asked require_quiet and recreated (svc_recreate).
# Waits for it to come up (svc_wait_healthy 60) and dies when it does not.
svc_up_or_enable() {
  local svc="$1" cid f why="" started=""
  shift
  if [ "$STACK" != containers ]; then
    enable_unit "$(svc_unit "$svc")" "$@"
    return
  fi
  cid="$(svc_cid "$svc" -a)" || die "the Docker daemon does not answer, so the $svc container cannot be started. Look at: systemctl status docker"
  if [ -z "$cid" ]; then
    say "creating the $svc container"
    svc_recreate "$svc" || die "the $svc container did not come up; see: $(svc_logs_hint "$svc")"
  elif ! svc_active "$svc"; then
    # Through compose, not docker start: a start does not read a changed env file again, compose recreates when it must.
    say "starting the $svc container"
    svc_recreate "$svc" || die "the $svc container did not start; see: $(svc_logs_hint "$svc")"
  else
    started="$(svc_started_epoch "$svc")"
    for f in "$@"; do
      if file_changed "$f"; then
        why="$f changed"
      elif [ -n "$started" ] && [ -f "$f" ] && [ "$(stat -c %Y "$f")" -gt "$started" ]; then
        # a refused recreate (require_quiet) leaves the new file on disk: the rerun must still apply it (as enable_unit does)
        why="$f is newer than the running container"
      fi
    done
    if [ "${RESTART_UNITS:-0}" = 1 ]; then why="RESTART_UNITS=1"; fi
    [ -n "$why" ] || return 0 # running and nothing changed: enable_unit only checks is-active, so a health check that is still failing is not this call's business
    if [ -n "$why" ]; then
      require_quiet "recreating the $svc container ($why)"
      say "recreating the $svc container ($why)"
      svc_recreate "$svc" || die "the $svc container did not come up; see: $(svc_logs_hint "$svc")"
    fi
  fi
  svc_wait_healthy "$svc" "${SVC_UP_WAIT:-60}" || die "the $svc container is not up; see: $(svc_logs_hint "$svc")"
}

# svc_env_value SERVICE NAME: the value NAME had when the service's container was created ("" when there is no container or
# NAME is not set in it). Containers only. Read-only.
svc_env_value() {
  local cid
  cid="$(svc_cid "$1" -a 2>/dev/null || true)"
  [ -n "$cid" ] || return 0
  timeout 20 docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$cid" 2>/dev/null |
    sed -n "s/^$2=//p" | tail -n 1 || true
}

# stack_env_apply SERVICE NAME VALUE: containers only (a units stage writes its env file and uses svc_up_or_enable or svc_recreate):
# makes the compose switch NAME=VALUE in deploy/pi/.env (an empty VALUE switches it off) and recreates SERVICE, alone, when its
# container does not have VALUE yet or is not running; nothing is restarted when the container already has it. require_quiet
# comes BEFORE the file is written, so a refusal leaves .env as it was (stage 21's rule). Returns 0 whether it recreated the
# container or found nothing to do (safe bare under set -e, so a rerun is a no-op); STACK_ENV_CHANGED is 1 when it recreated or
# started the container, else 0. Dies when the Docker daemon does not answer (nothing written), or the container did not come
# up with VALUE: compose.yml must pass NAME to that service.
stack_env_apply() {
  local svc="$1" name="$2" value="$3" live running=0 need=0 why="" rc=0
  STACK_ENV_CHANGED=0
  [ "$STACK" = containers ] || die "stack_env_apply is for the containers path (STACK=$STACK): a units stage writes its env file and calls svc_recreate"
  [ -f "$(stack_dir)/.env" ] || die "$(stack_dir)/.env is missing: run stage 23 first (it writes the compose settings). Nothing was changed"
  svc_active "$svc" || rc=$?
  [ "$rc" != 2 ] || die "the Docker daemon does not answer, so whether the $svc container runs is unknown: $name is not changed. Look at: systemctl status docker. Nothing was changed"
  if [ "$rc" = 0 ]; then running=1; fi
  live="$(svc_env_value "$svc" "$name")"
  if [ "$running" = 0 ]; then
    need=1 why="the $svc container is not running"
  elif [ "$live" != "$value" ]; then
    need=1 why="the running $svc container does not have $name"
  fi
  if [ "$running" = 1 ] && [ "$need" = 1 ]; then require_quiet "changing $name (recreates the $svc container)"; fi
  stack_env_set "$name" "$value" || true
  [ "$need" = 1 ] || return 0
  STACK_ENV_CHANGED=1
  say "recreating only the $svc container ($why)"
  svc_recreate "$svc" || die "the $svc container did not come up; see: $(svc_logs_hint "$svc")"
  svc_wait_healthy "$svc" 60 || die "the $svc container is not up after the recreate; see: $(svc_logs_hint "$svc")"
  [ "$(svc_env_value "$svc" "$name")" = "$value" ] ||
    die "the new $svc container does not have $name: check that deploy/pi/compose.yml passes it to that service"
  ok "$svc container recreated with $name"
}

# stack_dir: the deployed checkout's deploy/pi folder (compose.yml and .env). Tests set TOOL_CHECKOUT.
stack_dir() { printf '%s' "${TOOL_CHECKOUT:-$TOOL_DIR/app}/deploy/pi"; }
# stack_compose ARGS...: docker compose on the live project from the deployed checkout (its .env is read by compose itself).
stack_compose() {
  (cd "$(stack_dir)" && docker compose -p "$COMPOSE_LIVE_PROJECT" -f compose.yml "$@")
}
# stack_env_set NAME VALUE: sets NAME=VALUE in deploy/pi/.env (the compose switches; stage 23 writes the file). Replaces the last
# NAME= line or appends one, through a temp file and a rename, mode kept; returns 0 when the file changed, 1 when it already
# had that value. NAME is upper case letters, digits and _; VALUE is plain path/host characters (no $, quote, space or #), so
# compose and env_file_value read it the same way. Nothing is printed except through ok().
stack_env_set() {
  local name="$1" value="$2" f tmp
  f="$(stack_dir)/.env"
  [[ "$name" =~ ^[A-Z][A-Z0-9_]*$ ]] || die "stack_env_set: bad name '$name'"
  [[ "$value" =~ ^[A-Za-z0-9/._,:@+-]*$ ]] || die "stack_env_set: $name has a character compose would read differently (only letters, digits and /._,:@+- are written)"
  [ -f "$f" ] || die "$f is missing: run stage 23 first (it writes the compose settings). Nothing was changed"
  if grep -qE "^[[:space:]]*$name[[:space:]]*=" "$f" && [ "$(env_file_value "$f" "$name")" = "$value" ]; then return 1; fi
  tmp="$(mktemp "$f.XXXXXX")"
  { grep -vE "^[[:space:]]*$name[[:space:]]*=" "$f" || true; printf '%s=%s\n' "$name" "$value"; } >"$tmp"
  chmod --reference="$f" "$tmp"
  mv -f "$tmp" "$f"
  ok "$f: $name set"
}

# ---- Syncthing: a host unit or a container (backlog pi-compose-syncthing-stages) ---------------------------------------------
# Syncthing (the GM vault sync) runs as the host unit ST_UNIT, or, after stage 24 MODE=syncthing, as the container of the
# compose service syncthing (profile syncthing, same home and folder paths inside and out, user 988). It is not one of the
# STACK_SERVICES: its mode is read on its own. A stage that talks to Syncthing calls st_use once (after require_root), then
# reaches it only through st_cli, st_exec and st_active, so the same stage text works for both. Nothing outside lib.sh,
# lib-stack.sh and 24-compose.sh names the unit or runs `syncthing cli` (compose-port-enforcement.test.mjs).
ST_UNIT=foundry-ai-tool-syncthing.service
ST_MODE=unit

# st_use: sets ST_MODE to "container" when a container of the service syncthing exists in the live project (running or not),
# else "unit". Dies when the unit and a container run together (two copies of one device ID and one index), and when the Docker
# daemon does not answer (unknown: it could be a container). Read-only.
st_use() {
  local ids
  ST_MODE=unit
  command -v docker >/dev/null 2>&1 || return 0
  if ! ids="$(containers_of "$COMPOSE_LIVE_PROJECT" syncthing -a)"; then
    docker_cannot_return && return 0
    # A silent daemon with the unit running: the unit holds the GUI port, so the CLI reaches it either way (a report must not
    # fail because dockerd hangs).
    if have_systemd && systemctl is-active --quiet "$ST_UNIT" 2>/dev/null; then
      warn "the Docker daemon does not answer; $ST_UNIT runs, so Syncthing is read as the unit"
      return 0
    fi
    die "the Docker daemon does not answer, so whether Syncthing runs as a container is unknown. Look at: systemctl status docker. Nothing was changed"
  fi
  [ -n "$ids" ] || return 0
  if have_systemd && systemctl is-active --quiet "$ST_UNIT" 2>/dev/null; then
    die "$ST_UNIT runs next to the Syncthing container (two copies of one device ID and one index): stop one of them. Look: deploy/pi/deployed-state.sh; then stage 24 MODE=syncthing-back. Nothing was changed"
  fi
  ST_MODE=container
}

# st_exec COMMAND [ARG...]: runs a command where Syncthing runs (container: docker exec; unit: on the host). Stdin is closed.
# Returns the command's status. STACK is put back whatever the command did (the other stack services keep their own mode).
st_exec() {
  local saved="$STACK" rc=0
  if [ "$ST_MODE" = container ]; then
    STACK=containers
    svc_exec syncthing "$@" || rc=$?
    STACK="$saved"
    return "$rc"
  fi
  "$@" </dev/null
}

# st_cli ARGS...: `syncthing cli` against this Pi's Syncthing and its home. Container: inside it (the image runs as 988 and the
# home path is the same inside and out). Unit: the host binary as the foundry user. Never reads the caller's stdin.
st_cli() {
  if [ "$ST_MODE" = container ]; then
    st_exec env HOME="$TOOL_DATA" syncthing cli --home="$TOOL_DATA/syncthing" "$@"
  else
    runuser -u "$FOUNDRY_USER" -- env HOME="$TOOL_DATA" syncthing cli --home="$TOOL_DATA/syncthing" "$@" </dev/null
  fi
}

# st_active: Syncthing runs now. Returns 0 running, 1 not running, 2 unknown (a unit without systemd, a test container; or the
# Docker daemon does not answer).
st_active() {
  local cid
  if [ "$ST_MODE" = container ]; then
    cid="$(svc_cid syncthing)" || return 2
    [ -n "$cid" ] || return 1
    return 0
  fi
  have_systemd || return 2
  systemctl is-active --quiet "$ST_UNIT" || return 1
}

# st_logs_hint: where to read Syncthing's log.
st_logs_hint() {
  if [ "$ST_MODE" = container ]; then
    printf 'docker logs %s' "$(svc_cid syncthing -a 2>/dev/null || true)"
  else
    printf 'journalctl -u %s -n 50' "$ST_UNIT"
  fi
}
