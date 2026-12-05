#!/usr/bin/env bash
# Stage 24: run the Pi stack as containers instead of (or beside) the systemd units (backlog pi-docker-compose).
# Needs stage 23 first (Docker, the images, deploy/pi/.env). Design and settings: deploy/pi/README.md.
#
# Every mode that changes something needs a dietpi-backup snapshot from today (/boot/dietpi/dietpi-backup 1) and the
# user's OK first (pi-work skill). Never on a game-night day. MODE=status and DRY_RUN=1 change nothing and need neither.
#
#   MODE=status    read-only: each systemd unit (enabled, active), each container (state, health, restarts); exit 1 when a
#                  unit and the stack run at the same time (two copies of one service)
#   MODE=up        start a REHEARSAL stack (docker compose up -d, then wait for foundry, bridge and dashboard). Refused on the
#                  live ports (30000, 31414, 31415, 3000, any one of them): the live stack is started by MODE=cutover only.
#                  Refused on the live data folders whatever state the units are in: a second
#                  Foundry on the live data folder corrupts it. A rehearsal sets other ports and its own data folders in the
#                  ssh line; it runs as its own compose project (foundry-ai-tool-pi-rehearsal) and never touches the live
#                  stack. For example (deploy/pi/test.env has the ports):
#                    ssh foundry-pi 'MODE=up FOUNDRY_HTTP_PORT=30100 BRIDGE_CONTROL_PORT=31614 BRIDGE_LINK_PORT=31615 \
#                      DASHBOARD_PORT=3300 FOUNDRY_DATA_DIR=/var/lib/foundry-rehearsal TOOL_DATA_DIR=/var/lib/foundry-ai-tool-rehearsal bash -s'
#                  (Under TEST_ALLOW_CUTOVER=1, tests only, the live project can start and then asks for a quiet table.)
#   MODE=down      stop and remove the containers (the data folders are bind mounts and stay). Asks for a quiet table first
#                  when the stack uses a live port. Use the same ports as the `up` (the project name follows them).
#   MODE=cutover   the live switch: stop and disable the units (reverse dependency order), start the live project on the live
#                  ports, wait for healthy; an unhealthy stack rolls back by itself. Asks for a quiet table and a snapshot from
#                  today. After it the nightly backup (6-backup.sh) stops and starts the Foundry CONTAINER, and every stage that
#                  would start, restart or enable one of the four units refuses (refuse_when_cut_over in lib.sh) until
#                  MODE=rollback. Two sittings: a rehearsal on other ports first (MODE=up), the cutover later
#                  (deploy/pi/README.md, Cutover and rollback).
#   MODE=rollback  ONE command back to systemd: stop every container of the live project, then enable and start the units in
#                  dependency order (foundry, bridge, dashboard, gm-browser), the ones cutover recorded, else every installed
#                  one. Needs no quiet table (it is the way out) and only warns without a snapshot from today. Containers are
#                  found by label, so a missing compose file or .env does not hide them; a bot that MODE=bot moved goes back to its
#                  unit too (the profile is taken out of .env, the unit enabled and started), and so does a tunnel that MODE=tunnel moved; with the Docker daemon down it
#                  refuses (the containers come back with the daemon) unless FORCE=1, which first disables docker.service.
#                  Syncthing is the same: every container is stopped and removed BEFORE any unit is started (never both), and
#                  the Syncthing unit goes on again when MODE=syncthing moved it (compose-syncthing.state).
#   MODE=bot      move the Discord recorder bot from its systemd unit into the stack (the fifth service, compose profile
#                  discord-bot): stop and disable the unit, write COMPOSE_PROFILES=discord-bot into deploy/pi/.env, start the
#                  container, wait for its "Logged in as" line; a bot that does not log in rolls back to the unit by itself.
#                  Needs the stack cut over first, a snapshot from today and no recording in progress; the settings file
#                  (discord-bot.env) and the recordings folder stay as they are, the container uses both. Voice (UDP) works
#                  as before (host networking). A rerun on a Pi where the bot already runs as a container only checks it.
#   MODE=bot-restart  recreate the bot container so it reads discord-bot.env again (after a token or settings change; the
#                  stages 26, 27 and set-discord-token refuse to touch the unit once the container runs). No recording in progress.
#   MODE=bot-back  only the bot goes back to its unit (container removed, profile out of .env, unit enabled and started); the other
#                  four containers keep running. Also the way out of a MODE=bot that was cut off. No recording in progress.
#                  MODE=bot also adds FOUNDRY_AI_BOT_STATUS_PORT (default 3110, BOT_STATUS_PORT) to discord-bot.env and
#                  WATCH_RECORDER_STATUS_URL to gamenight-watch.env when missing (append only), so the game-night watch sees
#                  the bot with its unit off, and it continues an earlier MODE=bot that stopped the unit and did not finish.
#   MODE=tunnel    move the Cloudflare tunnel from its systemd unit (foundry-ai-tool-cloudflared.service) into the stack (the sixth
#                  service, compose profile tunnel). Needs the stack cut over first, a snapshot from today, a quiet table (no players
#                  online, no recording) and the token file (cloudflared-token) in the shape of a tunnel token (checked, never printed).
#                  The pinned image is pulled FIRST: a failed pull changes nothing. Then: record compose-tunnel.state, stop and disable
#                  the unit, add tunnel to COMPOSE_PROFILES in deploy/pi/.env (next to discord-bot), start the container and wait up to
#                  TUNNEL_WAIT (90) seconds for healthy and http://127.0.0.1:20241/ready = 200; otherwise it goes back to the unit by
#                  itself. Expect 10 to 20 seconds without the tunnel. A rerun on a Pi where the tunnel already runs as a container only
#                  checks it; one that was cut off after the unit was stopped goes on from the record.
#   MODE=tunnel-restart  recreate the tunnel container (after a token change). Quiet table. Until the item that ports
#                  set-tunnel-token.sh and stage 12 lands (pi-compose-cloudflared-stages) they start the host UNIT: do not run them
#                  while the tunnel is a container; change the token after MODE=tunnel-back, or write the file by hand and MODE=tunnel-restart.
#   MODE=tunnel-back  only the tunnel goes back to its unit (container removed, profile out of .env, record removed, unit enabled and
#                  started); the other containers keep running. Also the way out of a MODE=tunnel that was cut off. Quiet table.
#   MODE=syncthing  move Syncthing (the vault sync) from its systemd unit (foundry-ai-tool-syncthing.service) into the stack (the
#                  seventh service, compose profile syncthing). Needs the stack cut over first, a snapshot from today, a quiet table
#                  (no players online, no recording) and the pinned image already on the Pi (stage 23 pulls it; a missing image
#                  refuses). Not on a game-night day or the day before (the user's OK, like every mode here). Before anything
#                  changes it reads the UNIT through `syncthing cli` (device ID, GUI address, options, every folder with path, type and
#                  device list, the device list) and refuses unless every folder is idle with nothing left to fetch and there is no
#                  .sync-conflict-* file under the obsidian folder. Then: record all of it in compose-syncthing.state, stop and disable
#                  the unit, add syncthing to COMPOSE_PROFILES in deploy/pi/.env (next to discord-bot and tunnel), start the container
#                  and wait up to WAIT_TIMEOUT seconds for healthy; then every recorded value is read again INSIDE the container and
#                  must be equal. Any mismatch, or no health: it goes back to the unit by itself (container removed, profile out,
#                  record removed, unit enabled and started). Two copies with one device ID and one home folder never run: a
#                  container next to an active or enabled unit is refused. Expect a short sync gap (the PCs see the Pi disconnect for a
#                  few seconds). A rerun on a Pi where Syncthing already runs as a container only checks it; one that was cut off after
#                  the unit was stopped goes on from the record. The API key is never printed (it stays in config.xml).
#   MODE=syncthing-back  only Syncthing goes back to its unit (container stopped and removed, profile out of .env, record removed, unit
#                  enabled and started, `syncthing cli show system` on the unit answers the recorded device ID); the other containers
#                  keep running. Also the way out of a MODE=syncthing that was cut off. Quiet table.
# FOUNDRY_DATA_DIR and TOOL_DATA_DIR must be absolute paths for up and cutover (compose and this script would resolve a
# relative one against different folders); down, rollback and status ignore the rule so the way out is never blocked.
# A .env value of FOUNDRY_HTTP_PORT, BRIDGE_CONTROL_PORT, BRIDGE_LINK_PORT, DASHBOARD_PORT, FOUNDRY_DATA_DIR,
# TOOL_DATA_DIR or FOUNDRY_APP_DIR with a $ (compose would expand it) or a backslash is refused for up and cutover too
# (the key is named, not the value): write the plain value. Down, rollback and status ignore that rule as well.
# Without MODE it is status. DRY_RUN=1 with any other mode checks everything and prints the plan.
#
# Not touched in any mode (except MODE=bot, bot-restart, bot-back, tunnel, tunnel-restart, tunnel-back, syncthing, syncthing-back and rollback, for the bot, the tunnel and Syncthing, and the status lines above): Tailscale (serve), the GitHub runner, the env files,
# Foundry's and the tool's data folders, the images. Nothing is deleted except the containers of `down` and `rollback`.
# Stages 3, 7 and the others that start or enable one of the four units refuse while the live project has containers (they
# would start a second copy): MODE=rollback first. Stages 5, 21, 25, switch-world and kit-session work on the containers
# (day two, D-149: use_stack in lib-stack.sh). deploy/pi/deployed-state.sh reports a unit and a container running together as
# FAIL. A stage 5 build on the units replaces the checkout and its .env, so after a rollback and a new stage 5 run stage 23
# again before the next cutover.
#
# Tunable: WAIT_TIMEOUT (seconds to wait for healthy, default 300; raise it for a big world on the Pi), PORT_WAIT.
# Tests only: TOOL_CHECKOUT, CUTOVER_STATE, TEST_ALLOW_CUTOVER (lets MODE=up start the live project without a cutover).

mode="${MODE:-status}"
dry="${DRY_RUN:-0}"
checkout="${TOOL_CHECKOUT:-$TOOL_DIR/app}"
compose_dir="$checkout/deploy/pi"
compose_file="$compose_dir/compose.yml"
env_file="$compose_dir/.env"
state_file="${CUTOVER_STATE:-$TOOL_DIR/compose-cutover.state}"
bot_state_file="${BOT_STATE:-$TOOL_DIR/compose-bot.state}" # exists while the bot runs as a container (MODE=bot wrote it)
bot_unit="$BOT_UNIT"
bot_image=foundry-ai-tool-pi/discord-bot:local
tunnel_state_file="${TUNNEL_STATE:-$TOOL_DIR/compose-tunnel.state}" # exists while the tunnel runs as a container (MODE=tunnel wrote it)
tunnel_unit=foundry-ai-tool-cloudflared.service
tunnel_token_file="$TOOL_ETC/cloudflared-token"
tunnel_metrics=127.0.0.1:20241
tunnel_wait="${TUNNEL_WAIT:-90}"
sth_state_file="${SYNCTHING_STATE:-$TOOL_DIR/compose-syncthing.state}" # exists while Syncthing runs as a container (MODE=syncthing wrote it; it holds the unit's settings)
sth_unit="${ST_UNIT:-foundry-ai-tool-syncthing.service}" # ST_UNIT is set by lib-stack.sh; need_lib_stack below gives the clear error when it is missing
sth_gui=127.0.0.1:8384
backup_pulls_dir="${BACKUP_PULLS_DIR:-/var/lib/foundry-backup-pulls}"
wait_timeout="${WAIT_TIMEOUT:-300}"
port_wait="${PORT_WAIT:-30}"
# Dependency order: Foundry first, the Assistant GM browser last. Stopping goes the other way round.
units=(foundry.service foundry-ai-tool-bridge.service foundry-ai-tool-dashboard.service foundry-ai-tool-gm-browser.service)
live_foundry_data="$FOUNDRY_DATA"

need_lib_stack
require_root
PATH="$PATH:/usr/sbin:/sbin"

case "$mode" in
  status | up | down | cutover | rollback | bot | bot-restart | bot-back | tunnel | tunnel-restart | tunnel-back | syncthing | syncthing-back) ;;
  *) die "MODE must be status, up, down, cutover, rollback, bot, bot-restart, bot-back, tunnel, tunnel-restart, tunnel-back, syncthing or syncthing-back (got '$mode'). Nothing was changed" ;;
esac
# An SSH drop must not leave a switch half done: ignore HUP and a closed stdout from here on and keep the story on the Pi.
if [ "$mode" != status ]; then
  trap '' HUP PIPE
fi
if [ "$mode" != status ] && [ "$dry" != 1 ]; then
  STAGE_LOG="$TOOL_DIR/compose-run-$(date +%Y%m%d-%H%M%S).log"
  if (umask 077 && : >>"$STAGE_LOG") 2>/dev/null; then ok "this run is logged in $STAGE_LOG"; else STAGE_LOG=""; fi
fi

# ---- helpers ---------------------------------------------------------------------------------------------------
# The value compose will use: the shell wins (even set but empty, which compose then replaces with the default) over
# deploy/pi/.env wins over the default in compose.yml. A .env value is read like compose does: leading and trailing
# whitespace dropped, an unquoted value ends at a ` #` comment, one pair of matching quotes removed.
effective() { # NAME DEFAULT; env_file_value is the one .env reader in lib.sh
  local v="${!1:-}"
  if [ -z "${!1+set}" ]; then v="$(env_file_value "$env_file" "$1")"; fi
  printf '%s' "${v:-$2}"
}
# Compose interpolates $VAR and ${VAR} and reads \" escapes in a .env value; effective() reads them literally. A value of the
# seven names with a $ or a backslash would mean one folder or port to compose and another to the live-folder check, so it
# is refused (key only, never the value). Only a value read from .env counts: a shell value reaches compose as it is.
check_env_file_literals() {
  local name
  for name in FOUNDRY_HTTP_PORT BRIDGE_CONTROL_PORT BRIDGE_LINK_PORT DASHBOARD_PORT FOUNDRY_DATA_DIR TOOL_DATA_DIR FOUNDRY_APP_DIR; do
    [ -z "${!name+set}" ] || continue
    case "$(env_file_value "$env_file" "$name")" in
      *'$'* | *'\'*) die "$env_file sets $name with a \$ or a backslash: compose would read it differently from this script's live-folder check. Write the plain value. Nothing was changed" ;;
    esac
  done
}
# True when the stack's data folders are, or sit inside or around, the live ones. Paths are canonicalised first, so a
# trailing slash, //, /./ or a symlink does not get past the refusal. Fails closed: when realpath cannot canonicalise a
# path the script stops, because a raw string compare would let those forms through.
canon() { realpath -m -- "$1" 2>/dev/null; }
overlaps() { # A B
  local a b
  a="$(canon "$1")" || die "cannot check the data folders (realpath -m failed for '$1'). Nothing was changed"
  b="$(canon "$2")" || die "cannot check the data folders (realpath -m failed for '$2'). Nothing was changed"
  a="$a/" b="$b/"
  case "$a" in "$b"*) return 0 ;; esac
  case "$b" in "$a"*) return 0 ;; esac
  return 1
}
# Both stack folders against both live folders, so a rehearsal Foundry folder set to the live tool folder (or the other way
# round) is caught too.
on_live_data() {
  local s l
  for s in "$foundry_data" "$tool_data"; do
    for l in "$live_foundry_data" "$TOOL_DATA"; do
      ! overlaps "$s" "$l" || return 0
    done
  done
  return 1
}
http_port="$(effective FOUNDRY_HTTP_PORT 30000)"
control_port="$(effective BRIDGE_CONTROL_PORT 31414)"
link_port="$(effective BRIDGE_LINK_PORT 31415)"
dash_port="$(effective DASHBOARD_PORT 3000)"
foundry_data="$(effective FOUNDRY_DATA_DIR "$live_foundry_data")"
tool_data="$(effective TOOL_DATA_DIR "$TOOL_DATA")"
foundry_app="$(effective FOUNDRY_APP_DIR "$FOUNDRY_APP")"
# Compose resolves a relative bind path against the compose file folder, this script against its own cwd: refuse both.
# Only for up and cutover, the modes that mount the data folders; down, rollback and status must never be blocked by it.
if [ "$mode" = up ] || [ "$mode" = cutover ]; then
  check_env_file_literals
  case "$foundry_data" in /*) ;; *) die "FOUNDRY_DATA_DIR must be an absolute path (got '$foundry_data'). Nothing was changed" ;; esac
  case "$tool_data" in /*) ;; *) die "TOOL_DATA_DIR must be an absolute path (got '$tool_data'). Nothing was changed" ;; esac
fi

# The live stack and a rehearsal are separate compose projects, so a rehearsal can never recreate or remove the live
# containers. A rehearsal is anything that uses none of the live ports.
live_project=foundry-ai-tool-pi
project="$live_project-rehearsal"
# Any one live port makes it the live project (a rehearsal that kept the live dashboard port still clashes with it).
if [ "$http_port" = 30000 ] || [ "$control_port" = 31414 ] || [ "$link_port" = 31415 ] || [ "$dash_port" = 3000 ]; then
  project="$live_project"
fi

dc() { docker compose -f "$compose_file" -p "$project" "$@"; }

# containers_of and daemon_known (containers by label, fail closed) are in lib.sh: the guard of the other stages uses them too.
need_daemon() { # $1 what
  daemon_known || die "the Docker daemon does not answer, so which containers exist is unknown (a stopped daemon brings its containers back when it starts): $1 is refused. systemctl status docker. Nothing was changed"
}
unit_active() { have_systemd && systemctl is-active --quiet "$1"; }
unit_enabled() { have_systemd && [ "$(systemctl is-enabled "$1" 2>/dev/null || true)" = enabled ]; }
unit_installed() { have_systemd && systemctl cat "$1" >/dev/null 2>&1; }
# A listener bound to the Pi's own tailscale interface (ss prints 100.x.y.z%tailscale0:PORT and [fd7a:...]%tailscale0:PORT)
# does not count: tailscaled serves the dashboard and control ports there permanently (Tailscale serve) and never lets go. Same interface-scope
# rule as control_port_check in lib.sh (not the address range): only a specific address counts as exempt, but unlike
# control_port_check a wildcard (0.0.0.0%tailscale0, [::]%tailscale0, *%tailscale0) is bound to the device and still clashes
# with the stack's own binds, so it stays busy. Any other listener counts. An ss that fails (missing, not allowed) reads as
# busy: a refusal is the safe side, a "free" port the stack then cannot bind is not.
port_busy() {
  local listeners
  listeners="$(ss -ltnH "sport = :$1" 2>/dev/null)" || return 0
  printf '%s\n' "$listeners" |
    awk 'NF && !($4 ~ /^([0-9.]+|\[[0-9a-fA-F:]+\])%tailscale[0-9]*:[0-9]+$/ && $4 !~ /^(0\.0\.0\.0|\[::\])%/) { f = 1 } END { exit !f }'
}
live_ports() { # prints the live ports this setup would use
  local p
  for p in "$http_port:30000" "$control_port:31414" "$link_port:31415" "$dash_port:3000"; do
    [ "${p%%:*}" != "${p##*:}" ] || printf '%s ' "${p%%:*}"
  done
}

# True when a container of the project runs. Unknown (daemon down) counts as running: callers then refuse.
stack_running() { # $1 project, default the current one
  local ids
  ids="$(containers_of "${1:-$project}")" || return 0
  [ -n "$ids" ]
}
# The first container id of a service of the current project ("-a": stopped ones too).
# Prints nothing and returns 1 when the daemon does not answer (unknown is not "none").
svc_container() {
  local ids
  ids="$(containers_of "$project" "$1" "${2:-}")" || return 1
  printf '%s
' "$ids" | head -n 1
}

# The services that must be healthy for the stack to count as up. The Assistant GM browser (gm-browser) is reported
# but is no gate: it is healthy only once the world runs, the Assistant GM joined and the module socket connected, which
# depends on the world and its module, not on the containers (and without assistant-gm.env it never joins).
gate_services="foundry bridge dashboard"
gm_service=gm-browser

# One line per service; returns 0 when every gate service has a running, healthy container. gm-browser's line is
# informational, with a WARNING when it is not healthy.
stack_report() {
  local svc cid line st h n bad=0 total=0 gate
  while read -r svc; do
    [ -n "$svc" ] || continue
    gate=1
    [ "$svc" != "$gm_service" ] || gate=0
    # The bot is never a gate, and a rehearsal never starts it (two bots on one token).
    if [ "$svc" = discord-bot ]; then
      [ "$project" = "$live_project" ] || continue
      gate=0
    fi
    # The tunnel is no gate either (it has its own way back), and a rehearsal never starts it (two connectors on one token).
    if [ "$svc" = tunnel ]; then
      [ "$project" = "$live_project" ] || continue
      gate=0
    fi
    # Syncthing is no gate either (an unhealthy one never rolls the stack back), and a rehearsal never starts it (one device ID, one home folder).
    if [ "$svc" = syncthing ]; then
      [ "$project" = "$live_project" ] || continue
      gate=0
    fi
    [ "$gate" = 0 ] || total=$((total + 1))
    cid="$(svc_container "$svc" -a)" || cid=""
    if [ -z "$cid" ]; then
      echo "    $svc: no container"
      [ "$gate" = 0 ] || bad=1
      continue
    fi
    line="$(docker inspect -f '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}} {{.RestartCount}}' "$cid" 2>/dev/null || true)"
    st="" h="" n=""
    read -r st h n <<<"$line" || true
    echo "    $svc: ${st:-unknown}, health ${h:-unknown}, restarts ${n:-?}"
    if ! { [ "$st" = running ] && [ "$h" = healthy ]; }; then
      if [ "$gate" = 1 ]; then bad=1; elif [ "$svc" = discord-bot ]; then warn "$svc is not healthy (journal: docker logs; the token, or Discord itself): not a reason to roll back"; elif [ "$svc" = tunnel ]; then warn "$svc is not healthy (docker logs of the tunnel container; the token, or no outbound access): MODE=tunnel-back puts only the tunnel back on its unit"; elif [ "$svc" = syncthing ]; then warn "$svc is not healthy (docker logs of the syncthing container): MODE=syncthing-back puts only Syncthing back on its unit"; else warn "$svc is not healthy (it needs the world, the Assistant GM login and the module): not a reason to roll back"; fi
    fi
  done < <(dc config --services 2>/dev/null || true)
  [ "$total" -gt 0 ] || return 1
  return "$bad"
}

# require_quiet for the stack: refuses while players are online (the Assistant GM container counts as one once it has
# joined) or a recording runs. Only for the live project (any live port makes it that); a rehearsal drops nobody.
require_quiet_stack() { # $1 what
  local online joined=0
  [ "$project" = "$live_project" ] || return 0
  if [ -n "$(svc_container foundry)" ]; then
    online="$(users_online)"
    if gm_container_joined; then joined=1; fi
    if [ "$online" = "?" ]; then
      refuse "cannot read who is online in Foundry (/api/status on port 30000), so $1 is not safe"
    elif [ "$online" -gt "$joined" ]; then
      refuse "$((online - joined)) player(s) are online in Foundry: $1 would drop them"
    fi
  fi
  require_no_recording "$1"
}

# What must be true before a compose start.
preflight_stack() {
  local img missing=""
  command -v docker >/dev/null 2>&1 || die "docker is not installed: run stage 23 first. Nothing was changed"
  command -v ss >/dev/null 2>&1 || die "ss (iproute2) is missing, so the port checks cannot run. Nothing was changed"
  timeout 20 docker info >/dev/null 2>&1 || die "the Docker daemon does not answer (systemctl status docker). Nothing was changed"
  [ -f "$compose_file" ] || die "$compose_file is missing: run stage 23 (it needs a tool build that has deploy/pi). Nothing was changed"
  grep -q '^FOUNDRY_UID=[0-9]' "$env_file" 2>/dev/null || die "$env_file has no FOUNDRY_UID: run stage 23 again (a new stage 5 build replaces the checkout and its .env). Nothing was changed"
  for img in $(dc config --images 2>/dev/null); do
    docker image inspect "$img" >/dev/null 2>&1 || missing="$missing $img"
  done
  [ -z "$missing" ] || die "image(s)$missing not built: run stage 23. Nothing was changed"
  [ -d "$foundry_app" ] && [ -d "$foundry_data" ] && [ -d "$tool_data" ] ||
    die "a folder the containers mount is missing ($foundry_app, $foundry_data, $tool_data): docker would create it as root. A rehearsal's folders are made once by hand: install -d -m 0750 -o $FOUNDRY_USER /var/lib/foundry-rehearsal /var/lib/foundry-ai-tool-rehearsal (deploy/pi/README.md). Nothing was changed"
  [ -f "$TOOL_ETC/bridge.env" ] || warn "$TOOL_ETC/bridge.env is missing: the bridge starts without its settings"
  check_env_values
}

# Compose expands $VAR in unquoted and double-quoted values, drops " #..." comments and unquotes; systemd does none of
# that. A value with one of those characters would reach the container differently from the unit: refuse, naming the
# file and key only (never the value; the files hold passwords).
check_env_values() {
  local f key bad=""
  for f in bridge dashboard dashboard-access assistant-gm discord-bot; do
    [ -f "$TOOL_ETC/$f.env" ] || continue
    while IFS= read -r key; do
      bad="$bad $f.env:$key"
    done < <(env_unsafe_keys "$TOOL_ETC/$f.env")
  done
  [ -z "$bad" ] || die "env value(s) with a \$, #, backslash, backtick or quote that compose reads differently from systemd:$bad. Change the value (letters, digits, spaces and - _ . / : + = are safe). Nothing was changed"
}
# Keys of a file whose value compose and systemd would read differently. A value wholly wrapped in double quotes with a
# safe inside (stages 5-check-world and 7 write them so the file can be sourced) reads the same in both: they strip the
# quotes. Compose also reads a line with leading whitespace or an `export ` prefix, so those are checked too. Prints keys
# only, never values.
env_unsafe_keys() {
  local pre='^[[:space:]]*(export[[:space:]]+)?'
  grep -E "${pre}[A-Za-z_][A-Za-z0-9_]*=.*[\$#\\\\\"'\`]" "$1" 2>/dev/null |
    grep -vE "${pre}[A-Za-z_][A-Za-z0-9_]*=\"[^\$#\\\\\"'\`]*\"\$" | sed -E 's/^[[:space:]]*(export[[:space:]]+)?//; s/=.*//' || true
}

# up: no systemd unit may run on the live ports or data folders.
conflict_guard() {
  local u active="" live=""
  # Enabled counts too: a unit stopped for the 04:30 backup is started again by it.
  for u in "${units[@]}"; do if unit_active "$u" || unit_enabled "$u"; then active="$active $u"; fi; done
  if [ -n "$active" ]; then
    live="$(live_ports)"
    [ -z "$live" ] || die "systemd unit(s)$active run or are enabled and the stack would use the live port(s) $live. Two copies on one port fail. For a rehearsal set other ports (deploy/pi/test.env). Nothing was changed"
    if on_live_data; then
      die "systemd unit(s)$active run or are enabled and the stack would share their data folder ($foundry_data, $tool_data): two Foundrys on one data folder corrupt it. Set FOUNDRY_DATA_DIR and TOOL_DATA_DIR for the rehearsal. Nothing was changed"
    fi
  elif ! stack_running; then
    for p in $http_port $control_port $link_port $dash_port; do
      ! port_busy "$p" || die "port $p is already in use by something that is not this stack (ss -ltnp). Nothing was changed"
    done
  fi
}

# Wait for the ports of a stopped Foundry and bridge to be released.
wait_ports_free() {
  local i=0 p busy
  while :; do
    busy=""
    for p in $http_port $control_port $link_port $dash_port; do port_busy "$p" && busy="$busy $p"; done
    [ -z "$busy" ] && return 0
    [ "$i" -ge "$port_wait" ] && { echo "$busy"; return 1; }
    sleep 1
    i=$((i + 1))
  done
}

# The stack after `up --wait`: all healthy, and the bridge control port answers on loopback only.
verify_stack() {
  local rc=0
  stack_report || rc=1
  if [ "$rc" = 0 ]; then
    control_port_check "$control_port" || {
      case "$?" in
        2) warn "the bridge control port $control_port listens beyond loopback" ;;
        *) warn "the bridge control port $control_port does not answer a ping" ;;
      esac
      rc=1
    }
  fi
  return "$rc"
}

# Start the project and wait for the gate services only: gm-browser is no gate (see gate_services) and would otherwise hold
# `--wait` for the whole timeout on a world without it.
start_stack() {
  # A rehearsal names its services: the shared .env may switch the bot's profile on, and a rehearsal must never start the bot.
  local only=""
  [ "$project" = "$live_project" ] || only="$gate_services $gm_service"
  # shellcheck disable=SC2086
  dc up -d --no-build $only >/dev/null 2>&1 || warn "docker compose up reported an error"
  # shellcheck disable=SC2086
  dc up -d --no-build --wait --wait-timeout "$wait_timeout" $gate_services >/dev/null 2>&1 ||
    warn "docker compose up --wait did not finish healthy within ${wait_timeout}s"
}

# ---- the bot -----------------------------------------------------------------------------------------------------
# bot_profile on|off: adds or removes discord-bot in COMPOSE_PROFILES of deploy/pi/.env (the other profiles stay). With the
# profile on, compose knows the bot service: config, up, down and the stage 5 recreate all see it.
bot_profile() { compose_profile discord-bot "$1"; }
tunnel_profile() { compose_profile tunnel "$1"; }
sth_profile() { compose_profile syncthing "$1"; }
compose_profile() { # NAME on|off: the same for every profile of the stack; the other profiles stay
  local cur new="" p
  [ -f "$env_file" ] || return 1
  cur="$(env_file_value "$env_file" COMPOSE_PROFILES)"
  for p in ${cur//,/ }; do [ "$p" = "$1" ] || new="${new:+$new,}$p"; done
  if [ "$2" = on ]; then new="${new:+$new,}$1"; fi
  stack_env_set COMPOSE_PROFILES "$new" || true
}
bot_cid() { svc_container discord-bot "${1:-}" || true; }
# True once the container's current run logged in to Discord (its own login line; never the whole log, a library could print the token).
bot_logged_in() {
  local cid started
  cid="$(bot_cid)"
  [ -n "$cid" ] || return 1
  started="$(docker inspect -f '{{.State.StartedAt}}' "$cid" 2>/dev/null || true)"
  [ -n "$started" ] || return 1
  [ "$(docker logs --since "$started" "$cid" 2>&1 | grep -c 'Logged in as' || true)" -gt 0 ]
}
wait_bot_login() {
  local i
  for i in $(seq 1 "${BOT_LOGIN_WAIT:-60}"); do
    bot_logged_in && return 0
    sleep 1
  done
  return 1
}
# Back to the unit after a failed MODE=bot: no container, no profile, the unit on again.
bot_back_to_unit() {
  local ids left
  ids="$(containers_of "$project" discord-bot -a | tr '\n' ' ')" || ids=""
  if [ -n "${ids// /}" ]; then
    # shellcheck disable=SC2086
    docker update --restart=no $ids >/dev/null 2>&1 || true
    # shellcheck disable=SC2086
    docker stop -t 60 $ids >/dev/null 2>&1 || warn "docker stop of the bot container reported an error"
    # shellcheck disable=SC2086
    docker rm -f $ids >/dev/null 2>&1 || warn "docker rm of the bot container reported an error"
  fi
  bot_profile off || true
  # Never start the unit next to a container that is still there (two bots on one token); the record stays so a retry works.
  left="$(containers_of "$project" discord-bot -a | tr '\n' ' ')" || left="unknown"
  if [ -n "${left// /}" ]; then
    warn "the bot container is still there (docker ps -a): the unit was not started"
    return 1
  fi
  systemctl enable --now "$bot_unit" >/dev/null 2>&1 || warn "systemctl enable --now $bot_unit failed"
  if unit_active "$bot_unit" && unit_enabled "$bot_unit"; then
    rm -f "${bot_state_file:?}"
    return 0
  fi
  return 1
}

# bot_wire_status: the game-night watch (stage 29) asks the unit whether the recorder runs; with the unit off on purpose it
# needs the bot's status address instead. Adds FOUNDRY_AI_BOT_STATUS_PORT to discord-bot.env and WATCH_RECORDER_STATUS_URL to
# gamenight-watch.env when they are missing (append only, owner and mode stay; never a value that is there). Stage 27 would
# do the first but refuses on a cut-over Pi. The watch is restarted to read it (it idles outside a marked session).
bot_wire_status() {
  local bot_env="$TOOL_ETC/discord-bot.env" watch_env="$TOOL_ETC/gamenight-watch.env" port changed=0
  port="$(sed -n 's/^FOUNDRY_AI_BOT_STATUS_PORT=\([0-9][0-9]*\)$/\1/p' "$bot_env" 2>/dev/null | tail -n 1)"
  if [ -z "$port" ]; then
    port="${BOT_STATUS_PORT:-3110}"
    { [[ "$port" =~ ^[0-9]+$ ]] && [ "$port" -ge 1024 ] && [ "$port" -le 65535 ]; } || die "BOT_STATUS_PORT must be a port from 1024 to 65535. Nothing was changed"
    if [ -n "$(tail -c 1 "$bot_env")" ]; then printf '\n' >>"$bot_env"; fi
    printf 'FOUNDRY_AI_BOT_STATUS_PORT=%s\n' "$port" >>"$bot_env"
    ok "discord-bot.env: FOUNDRY_AI_BOT_STATUS_PORT=$port added (the bot's status address, loopback only)"
  fi
  if [ -f "$watch_env" ]; then
    if grep -Eq '^[[:space:]]*WATCH_RECORDER_STATUS_URL=[^[:space:]]' "$watch_env"; then
      ok "gamenight-watch.env already has WATCH_RECORDER_STATUS_URL"
    else
      if [ -n "$(tail -c 1 "$watch_env")" ]; then printf '\n' >>"$watch_env"; fi
      printf 'WATCH_RECORDER_STATUS_URL=http://127.0.0.1:%s/status\n' "$port" >>"$watch_env"
      ok "gamenight-watch.env: WATCH_RECORDER_STATUS_URL added, so the watch sees the bot with its unit off"
      changed=1
    fi
  fi
  if [ "$changed" = 1 ]; then restart_gamenight_watch "the recorder status address"; fi
}

mode_bot() {
  local resume=0
  have_systemd || die "systemd is not running here: nothing to move the bot from"
  [ "$project" = "$live_project" ] || die "MODE=bot works on the live stack (ports and folders as in deploy/pi/.env), not on rehearsal ports. Nothing was changed"
  need_daemon "moving the Discord bot"
  preflight_stack
  stack_running || die "the stack does not run as containers (project $live_project): MODE=cutover first, the bot moves after it. Nothing was changed"
  if [ -n "$(bot_cid -a)" ] && ! unit_active "$bot_unit"; then
    say "the bot already runs in the stack"
    if [ -n "$(bot_cid)" ] && bot_logged_in; then ok "the container is up and logged in to Discord: nothing to do"; return 0; fi
    out "ERROR: the bot container exists but is not running or has not logged in (docker logs of the discord-bot container). MODE=bot-restart tries again; MODE=bot-back puts only the bot back on its unit (the stack keeps running); MODE=rollback takes the whole stack back" 1
    return 1
  fi
  unit_installed "$bot_unit" || die "$bot_unit is not installed: run stage 8 first. Nothing was changed"
  # An earlier MODE=bot that was cut off after it disabled the unit and before the container started left the record and no
  # container: go on from there instead of refusing.
  if [ -f "$bot_state_file" ] && ! unit_active "$bot_unit" && ! unit_enabled "$bot_unit"; then
    resume=1
    say "an earlier MODE=bot stopped the unit and did not finish (record $bot_state_file): going on from there"
  fi
  if [ "$resume" = 0 ] && ! unit_active "$bot_unit" && ! unit_enabled "$bot_unit"; then
    die "$bot_unit is neither running nor enabled (no token yet?): there is no bot to move. Run set-discord-token.ps1 first. Nothing was changed"
  fi
  docker image inspect "$bot_image" >/dev/null 2>&1 || die "the image $bot_image is not built (a stack from before the bot container): run stage 23, or stage 5 with a release that has it. Nothing was changed"
  [ -d "$backup_pulls_dir" ] || die "$backup_pulls_dir is missing (stage 6 writes it): the bot container mounts it read-only. Nothing was changed"
  grep -Eq '^DISCORD_TOKEN=[^[:space:]]+' "$TOOL_ETC/discord-bot.env" 2>/dev/null || die "$TOOL_ETC/discord-bot.env has no token: nothing to move. Nothing was changed"
  # Checked here, before anything is stopped; bot_wire_status runs after the disable and must not refuse.
  { [[ "${BOT_STATUS_PORT:-3110}" =~ ^[0-9]+$ ]] && [ "${BOT_STATUS_PORT:-3110}" -ge 1024 ] && [ "${BOT_STATUS_PORT:-3110}" -le 65535 ]; } || die "BOT_STATUS_PORT must be a port from 1024 to 65535. Nothing was changed"
  if [ "$dry" = 1 ]; then
    say "dry run: would add FOUNDRY_AI_BOT_STATUS_PORT to discord-bot.env and WATCH_RECORDER_STATUS_URL to gamenight-watch.env when they are missing, stop and disable $bot_unit, set COMPOSE_PROFILES=discord-bot in $env_file, start the discord-bot container and wait for its login line; rolls back to the unit by itself when it does not log in; nothing changed"
    return 0
  fi
  require_recent_snapshot
  require_no_recording "moving the Discord bot into the stack (stopping the unit ends a recording)"
  if [ "$resume" = 0 ]; then
    printf '%s\n' "$bot_unit" >"$bot_state_file.new"
    mv -f "$bot_state_file.new" "$bot_state_file"
    ok "recorded that $bot_unit was on ($bot_state_file)"
    say "stopping and disabling $bot_unit (it stays installed)"
    systemctl disable --now "$bot_unit" >/dev/null 2>&1 || warn "systemctl disable --now $bot_unit failed"
    if unit_active "$bot_unit" || unit_enabled "$bot_unit"; then
      systemctl enable --now "$bot_unit" >/dev/null 2>&1 || true
      rm -f "${bot_state_file:?}"
      die "$bot_unit is still enabled or active after disable --now; it was left on, nothing else changed"
    fi
    ok "$bot_unit stopped and disabled"
  fi
  bot_wire_status
  bot_profile on
  say "starting the bot container (up to ${BOT_LOGIN_WAIT:-60}s for the Discord login)"
  dc up -d --no-build discord-bot >/dev/null 2>&1 || warn "docker compose up reported an error"
  if wait_bot_login; then
    ok "the bot runs as a container and logged in to Discord. Back: MODE=bot-back (only the bot) or MODE=rollback (the whole stack). Look: deploy/pi/deployed-state.sh"
    return 0
  fi
  out "ERROR: the bot container did not log in to Discord in time: going back to the unit" 1
  if bot_back_to_unit; then die "ROLLED BACK: the bot runs as its systemd unit again, the container is gone"; fi
  die "ROLLBACK OF THE BOT FAILED: MODE=bot-back tries again; or systemctl enable --now $bot_unit by hand, then check docker ps"
}

# MODE=bot-back: only the bot goes back to its unit (container gone, profile out of .env, unit on); the other four containers
# keep running. The way out of a cut-off or failed MODE=bot without taking the table down.
mode_bot_back() {
  [ "$project" = "$live_project" ] || die "MODE=bot-back works on the live stack, not on rehearsal ports. Nothing was changed"
  have_systemd || die "systemd is not running here: nothing to move the bot to"
  need_daemon "putting the Discord bot back on its unit"
  { [ -n "$(bot_cid -a)" ] || [ -f "$bot_state_file" ]; } || die "the bot is its systemd unit already (no container, no record): nothing to do. Nothing was changed"
  unit_installed "$bot_unit" || die "$bot_unit is not installed: run stage 8 first. Nothing was changed"
  if [ "$dry" = 1 ]; then
    say "dry run: would stop and remove the discord-bot container, take discord-bot out of COMPOSE_PROFILES in $env_file and enable and start $bot_unit; nothing changed"
    return 0
  fi
  ( require_recent_snapshot ) || warn "no snapshot from today; going on (this is the way out)"
  require_no_recording "putting the Discord bot back on its unit (stopping the container ends a recording)"
  if bot_back_to_unit; then ok "the bot runs as its systemd unit again, the container is gone"; return 0; fi
  die "the unit did not come up: systemctl status $bot_unit, journalctl -u $bot_unit -n 20"
}

mode_bot_restart() {
  [ "$project" = "$live_project" ] || die "MODE=bot-restart works on the live stack, not on rehearsal ports. Nothing was changed"
  need_daemon "restarting the Discord bot container"
  [ -n "$(bot_cid -a)" ] || die "the bot does not run as a container (MODE=bot moves it): nothing to restart. Nothing was changed"
  preflight_stack
  if [ "$dry" = 1 ]; then
    say "dry run: would recreate the discord-bot container so it reads discord-bot.env again and wait for its login; nothing changed"
    return 0
  fi
  require_no_recording "restarting the Discord bot (it ends a recording)"
  say "recreating the bot container (it reads discord-bot.env when it is created)"
  dc up -d --no-build --force-recreate discord-bot >/dev/null 2>&1 || warn "docker compose up reported an error"
  if wait_bot_login; then ok "the bot restarted and logged in to Discord"; return 0; fi
  die "the bot container did not log in to Discord in ${BOT_LOGIN_WAIT:-60}s (docker logs of the discord-bot container); MODE=bot-back puts only the bot back on its unit, MODE=rollback takes the whole stack back"
}

# ---- the tunnel --------------------------------------------------------------------------------------------------
tunnel_cid() { svc_container tunnel "${1:-}" || true; }
# True when the token file holds something shaped like a tunnel token: base64 of JSON with the account tag (a), the tunnel id (t)
# and the secret (s) (the same test as stage 12). Prints nothing, never the token.
tunnel_token_ok() {
  local tok json
  tok="$(tr -d '[:space:]' <"$tunnel_token_file" 2>/dev/null)" || return 1
  [ -n "$tok" ] || return 1
  json="$(printf '%s' "$tok" | base64 -d 2>/dev/null)" || return 1
  printf '%s' "$json" | grep -q '"a"[[:space:]]*:' && printf '%s' "$json" | grep -q '"t"[[:space:]]*:' && printf '%s' "$json" | grep -q '"s"[[:space:]]*:'
}
# cloudflared's own readiness answer on its loopback metrics address: {"status":200,...} once it is connected to Cloudflare.
tunnel_ready() {
  case "$(curl -fs --max-time 5 "http://$tunnel_metrics/ready" 2>/dev/null || true)" in *'"status":200'*) return 0 ;; esac
  return 1
}
# The container runs and docker calls it healthy.
tunnel_healthy() {
  local cid line st="" h="" _rest
  cid="$(tunnel_cid)"
  [ -n "$cid" ] || return 1
  line="$(docker inspect -f '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$cid" 2>/dev/null || true)"
  read -r st h _rest <<<"$line" || true
  [ "$st" = running ] && [ "$h" = healthy ]
}
wait_tunnel() {
  local i
  for i in $(seq 1 "$tunnel_wait"); do
    if tunnel_healthy && tunnel_ready; then return 0; fi
    sleep 1
  done
  return 1
}
# Back to the unit after a failed MODE=tunnel (or MODE=tunnel-back): no container, no profile, the unit on again, the record gone.
tunnel_back_to_unit() {
  local ids left
  ids="$(containers_of "$project" tunnel -a | tr '\n' ' ')" || ids=""
  if [ -n "${ids// /}" ]; then
    # shellcheck disable=SC2086
    docker update --restart=no $ids >/dev/null 2>&1 || true
    # shellcheck disable=SC2086
    docker stop -t 30 $ids >/dev/null 2>&1 || warn "docker stop of the tunnel container reported an error"
    # shellcheck disable=SC2086
    docker rm -f $ids >/dev/null 2>&1 || warn "docker rm of the tunnel container reported an error"
  fi
  tunnel_profile off || true
  # Never start the unit next to a container that is still there (two connectors on one token and one metrics port); the record stays so a retry works.
  left="$(containers_of "$project" tunnel -a | tr '\n' ' ')" || left="unknown"
  if [ -n "${left// /}" ]; then
    warn "the tunnel container is still there (docker ps -a): the unit was not started"
    return 1
  fi
  systemctl enable --now "$tunnel_unit" >/dev/null 2>&1 || warn "systemctl enable --now $tunnel_unit failed"
  if unit_active "$tunnel_unit" && unit_enabled "$tunnel_unit"; then
    rm -f "${tunnel_state_file:?}"
    return 0
  fi
  return 1
}

mode_tunnel() {
  local resume=0 i busy
  have_systemd || die "systemd is not running here: nothing to move the tunnel from"
  [ "$project" = "$live_project" ] || die "MODE=tunnel works on the live stack (ports and folders as in deploy/pi/.env), not on rehearsal ports. Nothing was changed"
  need_daemon "moving the Cloudflare tunnel"
  preflight_stack
  stack_running || die "the stack does not run as containers (project $live_project): MODE=cutover first, the tunnel moves after it. Nothing was changed"
  if [ -n "$(tunnel_cid -a)" ] && ! unit_active "$tunnel_unit"; then
    say "the tunnel already runs in the stack"
    if tunnel_healthy && tunnel_ready; then ok "the container is healthy and cloudflared reports a connection: nothing to do"; return 0; fi
    out "ERROR: the tunnel container exists but is not healthy or not connected to Cloudflare (docker logs of the tunnel container). MODE=tunnel-restart tries again; MODE=tunnel-back puts only the tunnel back on its unit (the stack keeps running); MODE=rollback takes the whole stack back" 1
    return 1
  fi
  [ -z "$(tunnel_cid -a)" ] || die "the cloudflared unit is running next to the tunnel container (two connectors on one token): MODE=tunnel-back, or MODE=rollback. Nothing was changed"
  unit_installed "$tunnel_unit" || die "$tunnel_unit is not installed: run stage 12 first. Nothing was changed"
  # An earlier MODE=tunnel that was cut off after it disabled the unit and before the container ran left the record: go on from there.
  if [ -f "$tunnel_state_file" ] && ! unit_active "$tunnel_unit" && ! unit_enabled "$tunnel_unit"; then
    resume=1
    say "an earlier MODE=tunnel stopped the unit and did not finish (record $tunnel_state_file): going on from there"
  fi
  if [ "$resume" = 0 ] && ! unit_active "$tunnel_unit" && ! unit_enabled "$tunnel_unit"; then
    die "$tunnel_unit is neither running nor enabled (no token yet?): there is no tunnel to move. Run stage 12 and set-tunnel-token.ps1 first. Nothing was changed"
  fi
  [ -f "$tunnel_token_file" ] || die "$tunnel_token_file is missing: the container would not start. Run set-tunnel-token.ps1 first. Nothing was changed"
  tunnel_token_ok || die "$tunnel_token_file does not look like a tunnel token (base64 of JSON with a, t and s). Nothing was changed"
  command -v curl >/dev/null 2>&1 || die "curl is missing, so the tunnel's readiness cannot be read. Nothing was changed"
  [[ "$tunnel_wait" =~ ^[0-9]+$ ]] && [ "$tunnel_wait" -ge 1 ] || die "TUNNEL_WAIT must be a whole number of seconds. Nothing was changed"
  if [ "$dry" = 1 ]; then
    say "dry run: would pull the pinned image (before anything is stopped), stop and disable $tunnel_unit, set COMPOSE_PROFILES to include tunnel in $env_file, start the tunnel container and wait up to ${tunnel_wait}s for healthy and $tunnel_metrics/ready = 200; goes back to the unit by itself when it does not; nothing changed"
    return 0
  fi
  # Snapshot and quiet table before anything is downloaded or stopped.
  require_recent_snapshot
  require_quiet_stack "moving the tunnel (it is down for 10 to 20 seconds)"
  # The pinned image next: a Pi that cannot pull must not have lost its tunnel.
  say "pulling the pinned cloudflared image (nothing is stopped yet)"
  dc --profile tunnel pull tunnel >/dev/null 2>&1 || die "docker compose pull of the tunnel image failed (no outbound access to Docker Hub?). Nothing was changed"
  require_quiet_stack "moving the tunnel (a player may have joined during the pull)"
  if [ "$resume" = 0 ]; then
    printf '%s\n' "$tunnel_unit" >"$tunnel_state_file.new"
    mv -f "$tunnel_state_file.new" "$tunnel_state_file"
    ok "recorded that $tunnel_unit was on ($tunnel_state_file)"
    say "stopping and disabling $tunnel_unit (it stays installed)"
    systemctl disable --now "$tunnel_unit" >/dev/null 2>&1 || warn "systemctl disable --now $tunnel_unit failed"
    if unit_active "$tunnel_unit" || unit_enabled "$tunnel_unit"; then
      systemctl enable --now "$tunnel_unit" >/dev/null 2>&1 || true
      rm -f "${tunnel_state_file:?}"
      die "$tunnel_unit is still enabled or active after disable --now; it was left on, nothing else changed"
    fi
    ok "$tunnel_unit stopped and disabled"
  fi
  # The metrics port is the unit's until it has gone.
  for i in $(seq 1 "$port_wait"); do
    port_busy "${tunnel_metrics##*:}" || break
    sleep 1
  done
  if port_busy "${tunnel_metrics##*:}"; then busy=1; else busy=0; fi
  tunnel_profile on
  if [ "$busy" = 1 ]; then
    out "ERROR: port ${tunnel_metrics##*:} is still in use after the unit stopped: going back to the unit" 1
  else
    say "starting the tunnel container (up to ${tunnel_wait}s for healthy and ready)"
    dc up -d --no-build tunnel >/dev/null 2>&1 || warn "docker compose up reported an error"
    if wait_tunnel; then
      ok "the tunnel runs as a container: healthy, and cloudflared reports a connection to Cloudflare. Back: MODE=tunnel-back (only the tunnel) or MODE=rollback (the whole stack). Look: deploy/pi/deployed-state.sh"
      warn "set-tunnel-token.sh and stage 12 still start the cloudflared UNIT (not yet ported): do not run them now; MODE=tunnel-back first, or MODE=tunnel-restart after writing the token file by hand"
      return 0
    fi
    out "ERROR: the tunnel container was not healthy and connected within ${tunnel_wait}s: going back to the unit" 1
  fi
  if tunnel_back_to_unit; then die "ROLLED BACK: the tunnel runs as its systemd unit again, the container is gone"; fi
  die "ROLLBACK OF THE TUNNEL FAILED: MODE=tunnel-back tries again; or systemctl enable --now $tunnel_unit by hand, then check docker ps"
}

# MODE=tunnel-back: only the tunnel goes back to its unit; the other containers keep running. Also the way out of a cut-off MODE=tunnel.
mode_tunnel_back() {
  [ "$project" = "$live_project" ] || die "MODE=tunnel-back works on the live stack, not on rehearsal ports. Nothing was changed"
  have_systemd || die "systemd is not running here: nothing to move the tunnel to"
  need_daemon "putting the tunnel back on its unit"
  { [ -n "$(tunnel_cid -a)" ] || [ -f "$tunnel_state_file" ]; } || die "the tunnel is its systemd unit already (no container, no record): nothing to do. Nothing was changed"
  unit_installed "$tunnel_unit" || die "$tunnel_unit is not installed: run stage 12 first. Nothing was changed"
  if [ "$dry" = 1 ]; then
    say "dry run: would stop and remove the tunnel container, take tunnel out of COMPOSE_PROFILES in $env_file, remove the record and enable and start $tunnel_unit; nothing changed"
    return 0
  fi
  ( require_recent_snapshot ) || warn "no snapshot from today; going on (this is the way out)"
  ( require_quiet_stack "putting the tunnel back on its unit (it is down for 10 to 20 seconds)" ) || warn "the table is not quiet; going on (this is the way out)"
  if tunnel_back_to_unit; then
    ok "the tunnel runs as its systemd unit again, the container is gone"
    if tunnel_ready; then ok "cloudflared reports a connection to Cloudflare"; else warn "cloudflared does not report a connection yet (it can take a few seconds; journalctl -u $tunnel_unit -n 20)"; fi
    return 0
  fi
  die "the unit did not come up: systemctl status $tunnel_unit, journalctl -u $tunnel_unit -n 20"
}

mode_tunnel_restart() {
  [ "$project" = "$live_project" ] || die "MODE=tunnel-restart works on the live stack, not on rehearsal ports. Nothing was changed"
  need_daemon "restarting the tunnel container"
  [ -n "$(tunnel_cid -a)" ] || die "the tunnel does not run as a container (MODE=tunnel moves it): nothing to restart. Nothing was changed"
  unit_active "$tunnel_unit" && die "the cloudflared unit is running next to the tunnel container (two connectors on one token): MODE=tunnel-back, or MODE=rollback. Nothing was changed"
  preflight_stack
  [ -f "$tunnel_token_file" ] || die "$tunnel_token_file is missing: the container would not start. Nothing was changed"
  tunnel_token_ok || die "$tunnel_token_file does not look like a tunnel token (base64 of JSON with a, t and s). Nothing was changed"
  if [ "$dry" = 1 ]; then
    say "dry run: would recreate the tunnel container so it reads the token file again and wait for healthy and ready; nothing changed"
    return 0
  fi
  require_quiet_stack "restarting the tunnel (it is down for 10 to 20 seconds)"
  say "recreating the tunnel container (it reads the token file when it starts)"
  dc up -d --no-build --force-recreate tunnel >/dev/null 2>&1 || warn "docker compose up reported an error"
  if wait_tunnel; then ok "the tunnel restarted: healthy, and cloudflared reports a connection to Cloudflare"; return 0; fi
  die "the tunnel container was not healthy and connected within ${tunnel_wait}s (docker logs of the tunnel container; is the token the right one?); MODE=tunnel-back puts only the tunnel back on its unit, MODE=rollback takes the whole stack back"
}

# ---- Syncthing ---------------------------------------------------------------------------------------------------
# Syncthing (the GM vault sync) is the unit $sth_unit or the container of the compose service syncthing (profile syncthing):
# never both (one device ID, one home folder, one index). Every read of its settings goes through st_cli (lib-stack.sh), with
# ST_MODE telling it where to look. The API key is read into a variable only to call the loopback REST API and never printed.
sth_cid() { svc_container syncthing "${1:-}" || true; }
# The pinned image reference compose would use (profile syncthing, even while the profile is off in .env); empty when compose.yml has no such service.
sth_image() { dc --profile syncthing config --images 2>/dev/null | grep -E '^syncthing/syncthing:' | head -n 1 || true; }
# sth_snapshot: the settings that must be the same before and after the move, one line each; returns 1 when Syncthing does not
# answer or a value cannot be read (a value that cannot be read is no value to compare). Reads through st_cli: the unit or the container, as ST_MODE says.
sth_snapshot() {
  local id gui o v f folders
  id="$(st_cli show system 2>/dev/null | sed -n 's/.*"myID": "\([A-Z0-9-]*\)".*/\1/p')" || return 1
  [ -n "$id" ] || return 1
  gui="$(st_cli config gui raw-address get 2>/dev/null)" || return 1
  printf 'device %s\ngui %s\n' "$id" "$gui"
  for o in natenabled uraccepted crenabled global-ann-enabled local-ann-enabled relays-enabled; do
    v="$(st_cli config options "$o" get 2>/dev/null)" || return 1
    printf 'option %s %s\n' "$o" "$v"
  done
  v="$(st_cli config devices list 2>/dev/null | sort | tr '\n' ' ')" || return 1
  printf 'devices %s\n' "$v"
  folders="$(st_cli config folders list 2>/dev/null | sort)" || return 1
  [ -n "$folders" ] || return 1
  for f in $folders; do
    v="$(st_cli config folders "$f" path get 2>/dev/null)" || return 1
    printf 'folder %s path %s\n' "$f" "$v"
    v="$(st_cli config folders "$f" type get 2>/dev/null)" || return 1
    printf 'folder %s type %s\n' "$f" "$v"
    v="$(st_cli config folders "$f" devices list 2>/dev/null | sort | tr '\n' ' ')" || return 1
    printf 'folder %s devices %s\n' "$f" "$v"
  done
}
sth_key=""
sth_rest() { printf 'X-API-Key: %s\n' "$sth_key" | curl -fs --max-time 5 -H @- "http://$sth_gui/rest/$1" 2>/dev/null || true; }
# The unit is read (read-only) before anything changes: it answers, its GUI address is the one the container will use, every
# folder is idle with nothing left to fetch, and no conflict file waits. Sets sth_snap. Dies (nothing was changed) otherwise.
sth_snap=""
sth_preflight() {
  local f body busy="" conflicts
  ST_MODE=unit
  st_cli show system >/dev/null 2>&1 || die "Syncthing does not answer on its GUI address (journalctl -u $sth_unit -n 20), so its settings cannot be recorded. Nothing was changed"
  sth_snap="$(sth_snapshot)" || die "could not read Syncthing's settings through its CLI (device ID, options, folders). Nothing was changed"
  printf '%s\n' "$sth_snap" | grep -qx "gui $sth_gui" || die "the unit's GUI address is not $sth_gui (stage 7 sets it): the container would answer there. Nothing was changed"
  sth_key="$(st_cli config gui apikey get 2>/dev/null || true)"
  [ -n "$sth_key" ] || die "could not read Syncthing's API key (config.xml), so the folder states cannot be read. Nothing was changed"
  for f in $(printf '%s\n' "$sth_snap" | sed -n 's/^folder \([^ ]*\) path .*/\1/p'); do
    body="$(sth_rest "db/status?folder=$f" | tr -d ' \n')"
    if ! { printf '%s' "$body" | grep -q '"state":"idle"' && printf '%s' "$body" | grep -q '"needTotalItems":0'; }; then busy="$busy $f"; fi
  done
  sth_key=""
  [ -z "$busy" ] || die "folder(s)$busy are not idle with nothing left to fetch (scanning, syncing, or Syncthing does not say): wait for stage 20 to show 100 %, then run MODE=syncthing again. Nothing was changed"
  conflicts="$(find "$tool_data/obsidian" \( -name .stfolder -o -name .stversions -o -name .trash \) -prune -o -type f -name '*.sync-conflict-*' -print 2>/dev/null | head -n 5 || true)"
  [ -z "$conflicts" ] || die ".sync-conflict-* file(s) under $tool_data/obsidian (for example ${conflicts%%$'\n'*}): settle them first (stage 20 lists them). Nothing was changed"
  ok "Syncthing answers, every folder is idle with nothing left to fetch, no conflict file; device $(printf '%s\n' "$sth_snap" | sed -n 's/^device //p')"
}
# The container runs and docker calls it healthy.
sth_healthy() {
  local cid line st="" h="" _rest
  cid="$(sth_cid)"
  [ -n "$cid" ] || return 1
  line="$(docker inspect -f '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$cid" 2>/dev/null || true)"
  read -r st h _rest <<<"$line" || true
  [ "$st" = running ] && [ "$h" = healthy ]
}
wait_sth() {
  local i
  for i in $(seq 1 "$wait_timeout"); do
    if sth_healthy; then return 0; fi
    sleep 1
  done
  return 1
}
# The container answers the same as the unit did: every recorded line is read again INSIDE the container and must be equal.
# Prints what differs (device IDs, paths and option values only, nothing secret) and returns 1 when it is not.
sth_verify() {
  local i now="" diffs
  ST_MODE=container
  for i in $(seq 1 30); do
    if now="$(sth_snapshot 2>/dev/null)"; then break; fi
    now=""
    sleep 1
  done
  ST_MODE=unit
  if [ -z "$now" ]; then
    echo "Syncthing in the container does not answer through its CLI"
    return 1
  fi
  [ "$now" != "$(cat "$sth_state_file")" ] || return 0
  diffs="$(diff <(cat "$sth_state_file") <(printf '%s\n' "$now") | grep '^[<>]' | head -n 4 | tr '\n' ';' || true)"
  echo "differs from the unit's record (< unit, > container): $diffs"
  return 1
}
# Back to the unit after a failed MODE=syncthing (or MODE=syncthing-back): no container, no profile, the unit on again and answering
# with the recorded device ID, then the record is gone.
sth_back_to_unit() {
  local ids left want="" have="" i
  ids="$(containers_of "$project" syncthing -a | tr '\n' ' ')" || ids=""
  if [ -n "${ids// /}" ]; then
    # shellcheck disable=SC2086
    docker update --restart=no $ids >/dev/null 2>&1 || true
    # shellcheck disable=SC2086
    docker stop -t 30 $ids >/dev/null 2>&1 || warn "docker stop of the syncthing container reported an error"
    # shellcheck disable=SC2086
    docker rm -f $ids >/dev/null 2>&1 || warn "docker rm of the syncthing container reported an error"
  fi
  sth_profile off || true
  # Never start the unit next to a container that is still there (two copies of one device ID and one index); the record stays so a retry works.
  left="$(containers_of "$project" syncthing -a | tr '\n' ' ')" || left="unknown"
  if [ -n "${left// /}" ]; then
    warn "the syncthing container is still there (docker ps -a): the unit was not started"
    return 1
  fi
  systemctl enable --now "$sth_unit" >/dev/null 2>&1 || warn "systemctl enable --now $sth_unit failed"
  unit_active "$sth_unit" && unit_enabled "$sth_unit" || return 1
  ST_MODE=unit
  if [ -f "$sth_state_file" ]; then want="$(sed -n 's/^device //p' "$sth_state_file" | head -n 1)"; fi
  for i in $(seq 1 30); do
    have="$(st_cli show system 2>/dev/null | sed -n 's/.*"myID": "\([A-Z0-9-]*\)".*/\1/p' || true)"
    [ -z "$have" ] || break
    sleep 1
  done
  if [ -z "$have" ]; then
    warn "the Syncthing unit is on but does not answer through its CLI yet (journalctl -u $sth_unit -n 20); the record $sth_state_file stays"
    return 1
  fi
  if [ -n "$want" ] && [ "$have" != "$want" ]; then
    warn "the Syncthing unit answers with another device ID than the one recorded before the move; the record $sth_state_file stays"
    return 1
  fi
  rm -f "${sth_state_file:?}"
  return 0
}

mode_syncthing() {
  local resume=0 i busy why=""
  have_systemd || die "systemd is not running here: nothing to move Syncthing from"
  [ "$project" = "$live_project" ] || die "MODE=syncthing works on the live stack (ports and folders as in deploy/pi/.env), not on rehearsal ports. Nothing was changed"
  need_daemon "moving Syncthing"
  preflight_stack
  stack_running || die "the stack does not run as containers (project $live_project): MODE=cutover first, Syncthing moves after it. Nothing was changed"
  if [ -n "$(sth_cid -a)" ]; then
    if unit_active "$sth_unit" || unit_enabled "$sth_unit"; then
      die "$sth_unit is active or enabled next to the Syncthing container (two copies of one device ID and one index): MODE=syncthing-back, or MODE=rollback. Nothing was changed"
    fi
    say "Syncthing already runs in the stack"
    if sth_healthy; then
      # With the record of the unit's settings at hand, the container must still answer the same (a rerun is a check, not a free pass).
      if [ -f "$sth_state_file" ] && ! why="$(sth_verify)"; then
        out "ERROR: Syncthing as a container did not hold ($why): going back to the unit" 1
        if sth_back_to_unit; then die "ROLLED BACK: Syncthing runs as its systemd unit again, the container is gone"; fi
        die "ROLLBACK OF SYNCTHING FAILED: MODE=syncthing-back tries again; or systemctl enable --now $sth_unit by hand (after docker ps shows no syncthing container), then check docker ps"
      fi
      ok "the container is healthy: nothing to do"
      return 0
    fi
    out "ERROR: the Syncthing container exists but is not healthy (docker logs of the syncthing container). MODE=syncthing-back puts only Syncthing back on its unit (the stack keeps running); MODE=rollback takes the whole stack back" 1
    return 1
  fi
  unit_installed "$sth_unit" || die "$sth_unit is not installed: run stage 7 first. Nothing was changed"
  # An earlier MODE=syncthing that was cut off after it disabled the unit and before the container ran left the record: go on from there.
  if [ -f "$sth_state_file" ] && ! unit_active "$sth_unit" && ! unit_enabled "$sth_unit"; then
    resume=1
    say "an earlier MODE=syncthing stopped the unit and did not finish (record $sth_state_file): going on from there"
  fi
  if [ "$resume" = 0 ] && ! unit_active "$sth_unit" && ! unit_enabled "$sth_unit"; then
    die "$sth_unit is neither running nor enabled: there is no Syncthing to move. Run stage 7 first. Nothing was changed"
  fi
  [ -n "$(sth_image)" ] || die "deploy/pi/compose.yml has no syncthing service (an older checkout): run stage 5 with a release that has it, then stage 23. Nothing was changed"
  docker image inspect "$(sth_image)" >/dev/null 2>&1 || die "the pinned Syncthing image is not on this Pi: run stage 23 (it pulls it). Nothing was changed"
  command -v curl >/dev/null 2>&1 || die "curl is missing, so the folder states cannot be read. Nothing was changed"
  [[ "$wait_timeout" =~ ^[0-9]+$ ]] && [ "$wait_timeout" -ge 1 ] || die "WAIT_TIMEOUT must be a whole number of seconds. Nothing was changed"
  # The unit is read-only until here; a resume has no unit to read (the record holds what it said).
  if [ "$resume" = 0 ]; then sth_preflight; fi
  if [ "$dry" = 1 ]; then
    say "dry run: would record the unit's settings in $sth_state_file, stop and disable $sth_unit, set COMPOSE_PROFILES to include syncthing in $env_file, start the syncthing container and wait up to ${wait_timeout}s for healthy, then compare device ID, GUI address, options, devices and every folder inside the container with the record; goes back to the unit by itself when anything differs; nothing changed"
    return 0
  fi
  # Snapshot and quiet table before anything is stopped.
  require_recent_snapshot
  require_quiet_stack "moving Syncthing (the vault sync pauses for a few seconds)"
  if [ "$resume" = 0 ]; then
    printf '%s\n' "$sth_snap" >"$sth_state_file.new"
    mv -f "$sth_state_file.new" "$sth_state_file"
    ok "recorded the unit's Syncthing settings ($sth_state_file)"
    say "stopping and disabling $sth_unit (it stays installed)"
    systemctl disable --now "$sth_unit" >/dev/null 2>&1 || warn "systemctl disable --now $sth_unit failed"
    if unit_active "$sth_unit" || unit_enabled "$sth_unit"; then
      systemctl enable --now "$sth_unit" >/dev/null 2>&1 || true
      rm -f "${sth_state_file:?}"
      die "$sth_unit is still enabled or active after disable --now; it was left on, nothing else changed"
    fi
    ok "$sth_unit stopped and disabled"
  fi
  # The GUI port is the unit's until it has gone.
  for i in $(seq 1 "$port_wait"); do
    port_busy "${sth_gui##*:}" || break
    sleep 1
  done
  if port_busy "${sth_gui##*:}"; then busy=1; else busy=0; fi
  sth_profile on
  why=""
  if [ "$busy" = 1 ]; then
    why="port ${sth_gui##*:} is still in use after the unit stopped"
  else
    say "starting the syncthing container (up to ${wait_timeout}s for healthy)"
    dc up -d --no-build --no-deps syncthing >/dev/null 2>&1 || warn "docker compose up reported an error"
    if wait_sth; then
      if why="$(sth_verify)"; then
        ok "Syncthing runs as a container: healthy, and device ID, GUI address, options, devices and folders are the same as the unit's. Back: MODE=syncthing-back (only Syncthing) or MODE=rollback (the whole stack). Look: deploy/pi/deployed-state.sh"
        return 0
      fi
    else
      why="the container was not healthy within ${wait_timeout}s"
    fi
  fi
  out "ERROR: Syncthing as a container did not hold ($why): going back to the unit" 1
  if sth_back_to_unit; then die "ROLLED BACK: Syncthing runs as its systemd unit again, the container is gone"; fi
  die "ROLLBACK OF SYNCTHING FAILED: MODE=syncthing-back tries again; or systemctl enable --now $sth_unit by hand (after docker ps shows no syncthing container), then check docker ps"
}

# MODE=syncthing-back: only Syncthing goes back to its unit; the other containers keep running. Also the way out of a cut-off MODE=syncthing.
mode_syncthing_back() {
  [ "$project" = "$live_project" ] || die "MODE=syncthing-back works on the live stack, not on rehearsal ports. Nothing was changed"
  have_systemd || die "systemd is not running here: nothing to move Syncthing to"
  need_daemon "putting Syncthing back on its unit"
  { [ -n "$(sth_cid -a)" ] || [ -f "$sth_state_file" ]; } || die "Syncthing is its systemd unit already (no container, no record): nothing to do. Nothing was changed"
  unit_installed "$sth_unit" || die "$sth_unit is not installed: run stage 7 first. Nothing was changed"
  if [ "$dry" = 1 ]; then
    say "dry run: would stop and remove the syncthing container, take syncthing out of COMPOSE_PROFILES in $env_file, enable and start $sth_unit, check that its CLI answers the recorded device ID and remove the record; nothing changed"
    return 0
  fi
  ( require_recent_snapshot ) || warn "no snapshot from today; going on (this is the way out)"
  ( require_quiet_stack "putting Syncthing back on its unit (the vault sync pauses for a few seconds)" ) || warn "the table is not quiet; going on (this is the way out)"
  if sth_back_to_unit; then
    ok "Syncthing runs as its systemd unit again, the container is gone, its CLI answers"
    return 0
  fi
  die "the unit did not come up or does not answer: systemctl status $sth_unit, journalctl -u $sth_unit -n 20"
}

# ---- rollback--------------------------------------------------------------------------------------------------
rollback_units_list() { # prints the units to start, one per line
  local u
  if [ -f "$state_file" ]; then
    for u in "${units[@]}"; do grep -qx "$u" "$state_file" && echo "$u"; done
  else
    for u in "${units[@]}"; do unit_installed "$u" && echo "$u"; done
  fi
  # The bot unit goes on again when MODE=bot moved it (the record) or when its container still exists.
  if { [ -f "$bot_state_file" ] || [ -n "$(bot_cid -a 2>/dev/null)" ]; } && unit_installed "$bot_unit"; then echo "$bot_unit"; fi
  # The tunnel unit goes on again when MODE=tunnel moved it (the record) or when its container still exists.
  if { [ -f "$tunnel_state_file" ] || [ -n "$(tunnel_cid -a 2>/dev/null)" ]; } && unit_installed "$tunnel_unit"; then echo "$tunnel_unit"; fi
  # The Syncthing unit goes on again when MODE=syncthing moved it (the record) or when its container still exists. The container is
  # always stopped and removed before this list is acted on (rollback_now): never both.
  if { [ -f "$sth_state_file" ] || [ -n "$(sth_cid -a 2>/dev/null)" ]; } && unit_installed "$sth_unit"; then echo "$sth_unit"; fi
  return 0
}

# Stop and remove the containers of a project. `compose down` first when the compose file and .env can be read (it stops in
# reverse dependency order); then whatever is left, found by label: restart policy off (so a daemon restart does not bring
# them back), a graceful stop, remove.
stop_project() { # $1 project; returns 1 when containers remain (or when that cannot be told)
  local ids left
  command -v docker >/dev/null 2>&1 || return 0
  if [ -f "$compose_file" ] && [ -f "$env_file" ]; then
    docker compose -f "$compose_file" -p "$1" down >/dev/null 2>&1 || warn "docker compose down reported an error"
  fi
  ids="$(containers_of "$1" "" -a | tr '\n' ' ')" || return 1
  if [ -n "${ids// /}" ]; then
    # shellcheck disable=SC2086
    docker update --restart=no $ids >/dev/null 2>&1 || warn "docker update --restart=no failed"
    # shellcheck disable=SC2086
    docker stop -t 90 $ids >/dev/null 2>&1 || warn "docker stop reported an error"
    # shellcheck disable=SC2086
    docker rm -f $ids >/dev/null 2>&1 || warn "docker rm reported an error"
  fi
  left="$(containers_of "$1" "" -a)" || return 1
  [ -z "$left" ]
}

rollback_now() {
  local u fail="" list shim
  have_systemd || die "no systemd here: nothing to roll back to"
  if ! daemon_known; then
    # The containers come back with the daemon (restart: always for Foundry, unless-stopped for the rest), next to the units we are about to start.
    [ "${FORCE:-0}" = 1 ] || {
      out "ERROR: the Docker daemon does not answer, so the containers cannot be stopped or counted, and they return when it starts. Nothing was changed. FORCE=1 disables docker.service and docker.socket first and goes on" 1
      return 1
    }
    warn "FORCE=1: the Docker daemon does not answer; disabling docker.service and docker.socket so no container returns"
    systemctl disable --now docker.service docker.socket >/dev/null 2>&1 || warn "systemctl disable --now docker.service docker.socket failed"
    # live-restore (stage 23) keeps containers running under containerd when dockerd stops: a shim left means a container
    # may still run on the data folders, so the units must not start next to it (same test as docker_cannot_return in lib.sh).
    shim=0
    shim_state || shim=$?
    if [ "$shim" = 2 ]; then
      out "ERROR: pgrep is missing or failed, so it is unknown whether a container process (containerd-shim) still runs: the units were NOT started (two copies could clash). Install procps (apt install procps), or reboot (docker is disabled, so no container returns), then run MODE=rollback again" 1
      return 1
    fi
    if [ "$shim" = 0 ]; then
      out "ERROR: a container process (containerd-shim) still runs after docker was disabled, so the units were NOT started (two copies would clash). Stop it with: ctr -n moby tasks ls (then kill the tasks), or reboot (docker is disabled, so no container returns). Then run MODE=rollback again" 1
      return 1
    fi
  else
    say "rollback: stopping the compose stack"
    if ! stop_project "$live_project"; then
      out "ERROR: containers of the stack still run after down; the units were NOT started (two copies would clash). Look at: docker ps" 1
      return 1
    fi
    ok "no container of the stack runs"
  fi
  list="$(rollback_units_list)"
  [ -n "$list" ] || { out "ERROR: no systemd unit to start (none installed, or the record lists none)" 1; return 1; }
  # The containers are gone: the bot's profile goes out of .env, so a later `compose up` does not start it next to its unit.
  if [ -f "$env_file" ]; then bot_profile off || true; tunnel_profile off || true; sth_profile off || true; fi
  say "rollback: enabling and starting the units in dependency order"
  while read -r u; do
    [ -n "$u" ] || continue
    if systemctl enable --now "$u" >/dev/null 2>&1; then :; else warn "systemctl enable --now $u failed"; fi
    sleep 2
    if unit_active "$u" && unit_enabled "$u"; then
      ok "$u enabled and active"
    else
      warn "$u is not enabled and active (journalctl -u $u -n 50)"
      fail="$fail $u"
    fi
  done <<<"$list"
  [ -z "$fail" ] || { out "ERROR: rollback incomplete, unit(s) not running:$fail" 1; return 1; }
  # The record said which units were on before the cutover; after a rollback it is stale.
  rm -f "${state_file:?}" "${bot_state_file:?}" "${tunnel_state_file:?}" "${sth_state_file:?}"
  ok "rolled back: the systemd units run, the containers are gone"
}

# ---- modes -----------------------------------------------------------------------------------------------------
mode_status() {
  local u both=0
  say "systemd units"
  for u in "${units[@]}"; do
    if unit_installed "$u"; then
      echo "    $u: $(systemctl is-enabled "$u" 2>/dev/null || true), $(systemctl is-active "$u" 2>/dev/null || true)"
      if unit_active "$u"; then both=$((both + 1)); fi
    else
      echo "    $u: not installed"
    fi
  done
  if unit_installed "$bot_unit"; then
    echo "    $bot_unit: $(systemctl is-enabled "$bot_unit" 2>/dev/null || true), $(systemctl is-active "$bot_unit" 2>/dev/null || true) (the recorder bot; MODE=bot moves it into the stack)"
  fi
  if unit_installed "$tunnel_unit"; then
    echo "    $tunnel_unit: $(systemctl is-enabled "$tunnel_unit" 2>/dev/null || true), $(systemctl is-active "$tunnel_unit" 2>/dev/null || true) (the Cloudflare tunnel; MODE=tunnel moves it into the stack)"
  fi
  if unit_installed "$sth_unit"; then
    echo "    $sth_unit: $(systemctl is-enabled "$sth_unit" 2>/dev/null || true), $(systemctl is-active "$sth_unit" 2>/dev/null || true) (the vault sync; MODE=syncthing moves it into the stack)"
  fi
  say "containers (project $project)"
  if ! daemon_known; then
    warn "the Docker daemon does not answer: which containers exist is unknown"
    return 1
  fi
  if command -v docker >/dev/null 2>&1; then
    if [ -f "$compose_file" ] && grep -q '^FOUNDRY_UID=[0-9]' "$env_file" 2>/dev/null; then
      stack_report || true
    else
      echo "    no compose file or no FOUNDRY_UID in $env_file (stage 23 not run, or stage 5 replaced the checkout): the per-service report is skipped"
      containers_of "$project" "" -a | sed 's/^/    container /'
    fi
    # Containers are found by label, so this holds without the compose file and .env.
    if [ "$both" -gt 0 ] && stack_running; then
      warn "a systemd unit and the stack run at the same time"
      return 1
    fi
    if unit_active "$bot_unit" && [ -n "$(bot_cid)" ]; then
      warn "the bot unit and the bot container run at the same time: two bots on one token (MODE=rollback, or stop the unit)"
      return 1
    fi
    if unit_active "$tunnel_unit" && [ -n "$(tunnel_cid)" ]; then
      warn "the cloudflared unit and the tunnel container run at the same time: two connectors on one token (MODE=tunnel-back, or MODE=rollback)"
      return 1
    fi
    if unit_active "$sth_unit" && [ -n "$(sth_cid)" ]; then
      warn "the Syncthing unit and the Syncthing container run at the same time: two copies of one device ID and one index (MODE=syncthing-back, or MODE=rollback)"
      return 1
    fi
    if [ "$project" = "$live_project" ] && stack_running "$live_project-rehearsal"; then
      warn "a rehearsal is running (project $live_project-rehearsal, restart: unless-stopped, it returns after a reboot): MODE=down with the rehearsal ports stops it"
      return 1
    fi
  else
    echo "    no docker (stage 23 not run)"
  fi
  return 0
}

# A profile left in COMPOSE_PROFILES (MODE=down keeps it) next to its unit would start the container next to the unit when the
# live project starts (cutover, up): two copies of one bot token, one tunnel token or one Syncthing device ID. Refuses before any change.
refuse_profile_next_to_unit() {
  local pair p u profiles
  profiles=",$(effective COMPOSE_PROFILES ''),"
  profiles="${profiles// /}"
  for pair in "discord-bot:$bot_unit:MODE=bot-back" "tunnel:$tunnel_unit:MODE=tunnel-back" "syncthing:$sth_unit:MODE=syncthing-back"; do
    p="${pair%%:*}"
    u="${pair#*:}"
    u="${u%%:*}"
    case "$profiles" in *",$p,"*) ;; *) continue ;; esac
    if unit_active "$u" || unit_enabled "$u"; then
      die "COMPOSE_PROFILES in $env_file includes $p while $u is active or enabled: starting the stack would start the $p container next to it (two copies). ${pair##*:} first (it puts the unit back and takes the profile out), or MODE=rollback. Nothing was changed"
    fi
  done
}

mode_up() {
  # The live project next to the stock units is the cutover (MODE=cutover does it safely); MODE=up is for rehearsal ports.
  if [ "$project" = "$live_project" ] && [ "${TEST_ALLOW_CUTOVER:-0}" != 1 ]; then
    die "MODE=up on the live ports (project $live_project) would start the live stack next to the units: use MODE=cutover for that, or rehearsal ports (deploy/pi/test.env) for a rehearsal. Nothing was changed"
  fi
  # A rehearsal on the live data folders is the same corruption as a second Foundry there, whatever the units are doing.
  if [ "$project" != "$live_project" ] && on_live_data; then
    die "the rehearsal would use a live data folder ($foundry_data, $tool_data): a second Foundry on it corrupts it, also with the units off. Set FOUNDRY_DATA_DIR and TOOL_DATA_DIR for the rehearsal. Nothing was changed"
  fi
  need_daemon "starting the stack"
  preflight_stack
  if [ "$project" = "$live_project" ]; then refuse_profile_next_to_unit; fi
  conflict_guard
  if [ "$dry" = 1 ]; then
    say "dry run: would run  docker compose -f $compose_file -p $project up -d --no-build, then wait for $gate_services  (ports $http_port $control_port $link_port $dash_port); nothing changed"
    return 0
  fi
  require_recent_snapshot
  # Starting the live project again can recreate running containers (new image, new environment): a quiet table first.
  if [ "$project" = "$live_project" ] && stack_running; then
    require_quiet_stack "starting the stack again (it can recreate running containers)"
  fi
  say "starting the stack"
  start_stack
  say "check"
  if verify_stack; then
    ok "the stack runs and is healthy"
  else
    out "ERROR: the stack is not healthy. It is left running for a look (docker compose -f $compose_file logs <service>); MODE=down stops it" 1
    return 1
  fi
}

mode_down() {
  command -v docker >/dev/null 2>&1 || die "no docker: nothing to stop"
  need_daemon "stopping the containers"
  if [ "$project" = "$live_project" ] && ! stack_running && stack_running "$live_project-rehearsal"; then
    die "no live container runs, but a rehearsal does (project $live_project-rehearsal): run MODE=down again with the rehearsal ports (FOUNDRY_HTTP_PORT=30100 BRIDGE_CONTROL_PORT=31614 BRIDGE_LINK_PORT=31615 DASHBOARD_PORT=3300 and its data folders). Nothing was changed"
  fi
  if [ "$dry" = 1 ]; then
    say "dry run: would stop and remove the containers of project $project; nothing changed"
    return 0
  fi
  require_recent_snapshot
  require_quiet_stack "stopping the containers"
  say "stopping the stack (project $project)"
  if ! stop_project "$project"; then
    out "ERROR: containers of the stack still run after down" 1
    return 1
  fi
  ok "no container of the stack runs"
  local u any=""
  for u in "${units[@]}"; do unit_active "$u" && any="$any $u"; done
  if [ -n "$any" ]; then
    ok "systemd unit(s) running:$any"
  else
    warn "neither the stack nor a systemd unit runs now: MODE=rollback (units) or MODE=up (stack) brings a side back"
  fi
}

mode_cutover() {
  local u existing=() was=() i
  have_systemd || die "systemd is not running here: nothing to cut over from"
  preflight_stack
  if [ "$project" = "$live_project" ]; then refuse_profile_next_to_unit; fi
  for u in "${units[@]}"; do
    if unit_installed "$u"; then existing+=("$u"); fi
  done
  [ "${#existing[@]}" -gt 0 ] || die "no systemd unit of the tool is installed: nothing to cut over from (MODE=up starts the stack)"
  for u in "${existing[@]}"; do
    if unit_active "$u" || unit_enabled "$u"; then was+=("$u"); fi
  done
  if [ "${#was[@]}" -eq 0 ] && stack_running; then
    say "already cut over"
    verify_stack && { ok "the units are off, the stack is healthy: nothing to do"; return 0; }
    out "ERROR: the units are off but the stack is not healthy. MODE=rollback goes back to the units" 1
    return 1
  fi
  # The cutover launches the live world: not while a dnd5e system trial or a kit session is open (afterwards stage 14 and
  # kit-session MODE=down would be refused, and the trial's world would be launched on the compose stack).
  refuse_during_system_trial "stage 24 MODE=cutover"
  [ ! -e "$TOOL_DATA/kit-session.env" ] || die "a kit session is up ($TOOL_DATA/kit-session.env exists, the Kit GM browser holds strahd-kit): run kit-session.sh MODE=down first. Nothing was changed"
  need_daemon "cutting over"
  # The nightly backup script is a file stage 6 wrote on the Pi, not this checkout: an old one only knows foundry.service and
  # would copy the worlds under the running container (or start the unit next to it). Refuse until stage 6 ran again.
  local nightly="$TOOL_DIR/backup/foundry-backup.sh"
  if [ -f "$nightly" ]; then
    # Two marks: it finds the stack by label, and it checks after the copy that the container stayed down (stopped_started_at).
    { grep -q 'label=com.docker.compose.project' "$nightly" && grep -q 'stopped_started_at' "$nightly"; } ||
      die "the nightly backup script ($nightly) does not know the containers yet: run stage 6 again first. Nothing was changed"
  else
    warn "no nightly backup script at $nightly (stage 6 not run?): the cutover goes on, but nothing backs the worlds up at night"
  fi
  stack_running && die "containers of the stack run while systemd units are enabled or active (${was[*]}): a mixed state. MODE=rollback first, or MODE=down. Nothing was changed"
  if [ "$dry" = 1 ]; then
    say "dry run: would stop and disable (in this order): $(for ((i = ${#existing[@]} - 1; i >= 0; i--)); do printf '%s ' "${existing[i]}"; done)"
    say "dry run: then docker compose up -d --wait on ports $http_port $control_port $link_port $dash_port; rolls back by itself when unhealthy; nothing changed"
    return 0
  fi
  require_recent_snapshot
  require_quiet "cutting over (it stops Foundry, the bridge, the dashboard and the Assistant GM)"
  if [ "${#was[@]}" -gt 0 ]; then
    # Written whole to a temp file and renamed, so an interrupted run never leaves a record with only some of the units.
    for u in "${was[@]}"; do printf '%s\n' "$u"; done >"$state_file.new"
    mv -f "$state_file.new" "$state_file"
    ok "recorded the units that were on in $state_file (${was[*]})"
  fi
  say "stopping and disabling the units (they stay installed)"
  for ((i = ${#existing[@]} - 1; i >= 0; i--)); do
    u="${existing[i]}"
    if ! systemctl disable --now "$u" >/dev/null 2>&1; then
      warn "systemctl disable --now $u failed"
    fi
    if unit_active "$u" || unit_enabled "$u"; then
      rollback_now || true
      die "$u is still enabled or active after disable --now; rolled back to the units, nothing else changed"
    fi
    ok "$u stopped and disabled"
  done
  say "waiting for the ports"
  if ! busy="$(wait_ports_free)"; then
    rollback_now || true
    die "port(s)$busy are still in use after ${port_wait}s with the units off; rolled back to the units"
  fi
  ok "ports $http_port $control_port $link_port $dash_port are free"
  say "starting the stack (up to ${wait_timeout}s for healthy)"
  start_stack
  say "check"
  if verify_stack; then
    ok "cut over: the stack is healthy and the units are off and disabled"
    ok "back: MODE=rollback. Look: deploy/pi/deployed-state.sh"
    return 0
  fi
  out "ERROR: the stack is not healthy after the wait: rolling back to the units" 1
  if rollback_now; then
    die "ROLLED BACK: the systemd units run again, the containers are gone (the cutover did not hold)"
  fi
  die "ROLLBACK FAILED: fix by hand (systemctl status; docker ps), then MODE=rollback again"
}

mode_rollback() {
  local list
  have_systemd || die "systemd is not running here: nothing to roll back to"
  list="$(rollback_units_list | tr '\n' ' ')"
  [ -n "$list" ] || die "no systemd unit to start (none installed, or the record $state_file lists none)"
  if [ "$dry" = 1 ]; then
    say "dry run: would stop the compose stack, then enable and start: $list; nothing changed"
    return 0
  fi
  # The way out must not be blocked by a missing snapshot: only a warning.
  ( require_recent_snapshot ) || warn "no snapshot from today; going on, a rollback restores the earlier state"
  if [ "$project" = "$live_project" ] && [ -n "$(svc_container foundry)" ]; then
    online="$(users_online)"
    [ "$online" = 0 ] || warn "Foundry reports $online user(s) online: the rollback drops them (the Assistant GM counts as one)"
  fi
  rollback_now
}

case "$mode" in
  status) mode_status ;;
  up) mode_up ;;
  down) mode_down ;;
  cutover) mode_cutover ;;
  rollback) mode_rollback ;;
  bot) mode_bot ;;
  bot-restart) mode_bot_restart ;;
  bot-back) mode_bot_back ;;
  tunnel) mode_tunnel ;;
  tunnel-restart) mode_tunnel_restart ;;
  tunnel-back) mode_tunnel_back ;;
  syncthing) mode_syncthing ;;
  syncthing-back) mode_syncthing_back ;;
esac
