#!/usr/bin/env bash
# Stage 32: crash-loop guard and clock check for the services that stay on systemd (backlog pi-crash-loops-clock).
#
# The problem: the bridge and the dashboard have Restart=always, RestartSec=5 and no limit, so a broken build restarts every
# 5 seconds for ever and nobody hears of it; Foundry has Restart=on-failure, so a clean exit (code 0) leaves it down with no
# alert at all; the Assistant GM browser restarts every 15 seconds for ever; and nothing watches the clock (a drifting clock
# breaks Cloudflare Access tokens and the backup and board timestamps; stage 18 sets NTP up but nothing checks it later).
#
# What it changes (all of it under /etc/systemd/system, $TOOL_DIR/crash-guard and one state folder; no unit file written by
# an earlier stage is edited, so a later run of stage 3 or 5 keeps the guard):
#   1. drop-ins  <unit>.d/10-crash-guard.conf  for foundry, foundry-ai-tool-bridge, foundry-ai-tool-dashboard and
#      foundry-ai-tool-gm-browser, each only when it is an enabled systemd unit: StartLimitIntervalSec and StartLimitBurst (a crash loop
#      stops after a few minutes instead of for ever), OnFailure=foundry-ai-tool-alert@%n.service (the stop is announced) and,
#      for Foundry only, Restart=always (a clean exit no longer leaves the world down). A unit that is not there is skipped
#      with a note (the stack may run as containers: the compose stage owns those).
#   2. foundry-ai-tool-alert@.service: a oneshot as $FOUNDRY_USER that posts one fixed line to #gm-bot with the bot token from
#      discord-bot.env (needs GAMENIGHT_WATCH_CHANNEL_ID too, written by stage 26). Without them it only writes the journal.
#      The post carries the unit name and nothing else: no address, no log line, no token (the token goes in on stdin).
#   3. foundry-ai-tool-clock-check.service and .timer: every 15 minutes, checks that systemd-timesyncd is on and the clock is
#      synchronized (timedatectl). Two bad checks in a row post "clock not synchronized" once, the first good check after
#      that posts "clock back"; while bad the service shows as failed in systemctl.
#   4. a drop-in  foundry-backup.service.d/10-backup-alert.conf (when stage 6 has written that unit): OnFailure=foundry-ai-tool-alert@%n.service.
#      The nightly restic backup (04:30) exits 1 when it fails and when it skips the night (players still online after the waits,
#      critical disk space), so a failed or skipped night posts one line to #gm-bot the same morning (the last wait ends about 07:30)
#      (backlog backup-miss-alert). The line says to look at the journal and to run `systemctl start foundry-backup.service` when quiet.
#      The backup unit is a oneshot with no restart, so this drop-in has no start limit and no Restart line.
#   5. the containers (a Pi cut over to Docker Compose, stage 24; D-153): the four drop-ins above sit on units that are then disabled,
#      so a container that restarts in a loop or stays unhealthy would post nothing. When a container of the live compose project
#      exists (or the Docker daemon does not answer), the stage also installs foundry-ai-tool-container-guard.service and .timer: every
#      minute, as root (it reads the Docker socket; read-only: docker inspect, never a stop or a restart), it looks at the foundry,
#      bridge, dashboard and gm-browser containers, and the discord-bot and tunnel (cloudflared) containers when they exist (no container, no check). A minute is bad when the container is restarting, its restart count went up since
#      the last look, or its health check says unhealthy. Five bad minutes in a row post one line to #gm-bot (the same alert.sh,
#      "container <name> <why>"); five calm minutes after that post "steady again" (a bad minute starts that count again). A container that was stopped on purpose
#      (the nightly backup stops Foundry) is exited, not restarting, so it posts nothing. No new daemon, no change to a container.
#      CHECK=1 on a cut-over Pi fails when this guard is missing; on a Pi without containers it asks for nothing new. Run the stage
#      again after stage 24 (the cutover): the units path above is unchanged.
# It restarts nothing: the daemon is reloaded (the new limits apply to running units at once), no service stops, so it needs
# no quiet check and drops no player. It does not touch a world or a Foundry setting. A snapshot first.
# RestartMode=direct in every drop-in keeps automatic restarts from firing OnFailure (systemd 254 and newer); the alert also
# posts only when the unit's Result is start-limit-hit. A unit that trips its start limit stays down until
# `systemctl reset-failed <unit> && systemctl start <unit>`; the alert says so (docs/dev/PI-SETUP.md, "Crash guard").
# A real run also starts the clock service (the timer fires once on enable too) and posts one test line to #gm-bot ("the crash
# guard is installed"), plus a clock alert if the clock is not synchronized, to prove the sandboxed units work as $FOUNDRY_USER;
# that is part of the user's OK for the run.
#
# Modes (environment, before bash):
#   DRY_RUN=1  print what a real run would do; changes nothing, needs no snapshot
#   CHECK=1    read back the drop-ins, units and timer and run one clock check without posting; changes nothing; exit 1 when a
#              piece is missing or the clock is not synchronized
#   UNDO=1     remove the drop-ins, the units, the installed scripts and the state folder
# A real run (and UNDO) needs a dietpi-backup snapshot from today and the user's OK. These lines are bash:
#   cat scripts/pi/remote/lib.sh scripts/pi/remote/32-crash-guard.sh | ssh foundry-pi 'DRY_RUN=1 bash -s'
#   cat scripts/pi/remote/lib.sh scripts/pi/remote/32-crash-guard.sh | ssh foundry-pi 'bash -s'
#   cat scripts/pi/remote/lib.sh scripts/pi/remote/32-crash-guard.sh | ssh foundry-pi 'CHECK=1 bash -s'
# Tests only: UNIT_DIR (TOOL_ETC, TOOL_DIR and NODE_DIR are set by lib.sh, so they are not overrides).

dry="${DRY_RUN:-0}"
check="${CHECK:-0}"
undo="${UNDO:-0}"
unit_dir="${UNIT_DIR:-/etc/systemd/system}"
dest="$TOOL_DIR/crash-guard"
bot_env="$TOOL_ETC/discord-bot.env"
alert_unit=foundry-ai-tool-alert@.service
clock_service=foundry-ai-tool-clock-check.service
clock_timer=foundry-ai-tool-clock-check.timer
state_name=foundry-ai-tool-crash-guard
guarded="foundry.service foundry-ai-tool-bridge.service foundry-ai-tool-dashboard.service foundry-ai-tool-gm-browser.service"
backup_unit=foundry-backup.service
cg_service=foundry-ai-tool-container-guard.service
cg_timer=foundry-ai-tool-container-guard.timer
cg_state_name=foundry-ai-tool-crash-guard-containers

require_root
# Over a non-login ssh the sbin folders may not be on PATH.
PATH="$PATH:/usr/sbin:/sbin"
modes=0
for m in "$dry" "$check" "$undo"; do [ "$m" = 1 ] && modes=$((modes + 1)); done
[ "$modes" -le 1 ] || die "use one of DRY_RUN=1, CHECK=1 and UNDO=1, not several"
if [ "$dry" != 1 ] && [ "$check" != 1 ]; then require_recent_snapshot; fi

has_key() { grep -qE "^[[:space:]]*$2=[^[:space:]]" "$1" 2>/dev/null; }

# ---- the two scripts the units run (installed root:root 0755 into $dest) --------------------------------------
read -r -d '' alert_script <<'EOF' || true
#!/usr/bin/env bash
# Foundry AI Tool crash guard: one fixed line to #gm-bot. Argument: "unit <name>", "clock-bad" or "clock-ok".
# The token goes to curl on stdin (never on a command line); nothing printed or posted holds it.
set -u
kind="${1:-}"
name="${2:-}"
why="${3:-}"
case "$kind" in
  container)
    # A container of the compose stack that keeps restarting or stays unhealthy (container-guard.sh): fixed words only.
    [[ "$name" =~ ^(foundry|bridge|dashboard|gm-browser|discord-bot|tunnel)$ ]] || { echo "alert: refusing odd container name"; exit 0; }
    case "$why" in
      restarting) reason="it keeps restarting" ;;
      restarts) reason="it keeps being restarted after a crash" ;;
      unhealthy) reason="its health check keeps failing" ;;
      *) echo "alert: refusing odd reason"; exit 0 ;;
    esac
    if [ "$name" = gm-browser ]; then
      # The browser that holds the AI tools' GM connection: say what that costs, not the generic health line.
      text="Pi: the gm-browser container is not steady: $reason, for several minutes. It is the GM link of the AI tools, so they may not work until it is steady. The admin restarts it (docker restart on the id from: docker ps -a --filter label=com.docker.compose.service=gm-browser); the GM joining the world in Foundry also brings the tools back."
    else
      text="Pi: the $name container is not steady: $reason, for several minutes. Look at: docker ps -a --filter label=com.docker.compose.service=$name and docker logs --tail 50 on the id it shows; on game night with Foundry down, Plan B is the fallback."
    fi
    ;;
  gm-link)
    # The assistant GM watcher stopped restarting its browser (its cap: 3 restarts in 6 hours) and left a marker file.
    text="Pi: the AI tools have no GM connection: the GM browser was restarted three times in six hours and is leaving it alone for now, so the AI tools will not work. The GM joining the world in Foundry brings them back; otherwise the admin restarts the gm-browser container (docker restart on the id from: docker ps -a --filter label=com.docker.compose.service=gm-browser)."
    ;;
  gm-link-ok) text="Pi: the AI tools have their GM connection again." ;;
  gm-page)
    # The same cap for a frozen page: the GM joining does not help here, a restart of the container does.
    text="Pi: the GM browser of the AI tools is frozen: its page stopped answering, it was restarted three times in six hours and is leaving it alone for now, so the AI tools may not work. The admin restarts the gm-browser container (docker restart on the id from: docker ps -a --filter label=com.docker.compose.service=gm-browser)."
    ;;
  gm-page-ok) text="Pi: the GM browser of the AI tools answers again." ;;
  container-ok)
    [[ "$name" =~ ^(foundry|bridge|dashboard|gm-browser|discord-bot|tunnel)$ ]] || { echo "alert: refusing odd container name"; exit 0; }
    text="Pi: the $name container is steady again."
    ;;
  unit)
    [[ "$name" =~ ^[A-Za-z0-9@:._-]{1,100}$ ]] || { echo "alert: refusing odd unit name"; exit 0; }
    if [ "$name" = crash-guard-test ]; then
      text="Pi: the crash guard is installed; alerts reach this channel."
    elif [ "$name" = foundry-backup.service ]; then
      # A failed or skipped night of the restic backup: a oneshot, so its Result is exit-code, never start-limit-hit.
      # On the Compose stack the foundry unit is disabled but its file stays: systemctl start foundry.service would start a second
      # Foundry on the same data folder, so the fix line names docker start. This runs as the foundry user, which cannot read the
      # Docker socket, so the stack is told without docker: the cut-over leaves foundry.service disabled (stage 24 rollback enables it).
      foundry_text="systemctl start foundry.service"
      # "Enabled" is the wants symlink (stage 3 installs the unit WantedBy=multi-user.target), readable without systemctl.
      if [ ! -e "${FOUNDRY_WANTS_DIR:-/etc/systemd/system/multi-user.target.wants}/foundry.service" ]; then
        foundry_text="docker start foundry-ai-tool-pi-foundry-1"
      fi
      text="Pi: last night's backup failed, was skipped, or left Foundry down afterwards (the nightly restic backup, foundry-backup.service). Look at journalctl -u foundry-backup -n 50 first; if Foundry is down, $foundry_text; when it is quiet, rerun the backup: systemctl start foundry-backup.service"
    else
      # RestartMode=direct keeps the automatic restarts from firing OnFailure; still post only for a real start-limit trip
      # (not for a stop that timed out, say).
      if command -v systemctl >/dev/null 2>&1; then
        result="$(systemctl show -p Result --value "$name" 2>/dev/null || true)"
        # An unreadable Result (empty) still posts: for an alarm the safe default is to speak.
        if [ -n "$result" ] && [ "$result" != start-limit-hit ]; then
          echo "alert: $name result is '$result', not start-limit-hit: journal only"
          exit 0
        fi
      fi
      text="Pi: $name keeps failing and systemd stopped restarting it. Look at journalctl -u $name, then: systemctl reset-failed $name && systemctl start $name"
    fi
    ;;
  clock-bad) text="Pi: the clock is not synchronized with NTP (Cloudflare Access tokens and backup timestamps depend on it). Run stage 18 with CHECK=1." ;;
  clock-ok) text="Pi: the clock is synchronized with NTP again." ;;
  *) echo "alert: unknown kind"; exit 0 ;;
esac
echo "alert: $kind ${name:-}"
if [ -z "${DISCORD_TOKEN:-}" ] || [ -z "${GAMENIGHT_WATCH_CHANNEL_ID:-}" ]; then
  echo "alert: no Discord token or #gm-bot channel in discord-bot.env: journal only"
  exit 0
fi
[[ "$GAMENIGHT_WATCH_CHANNEL_ID" =~ ^[0-9]{5,25}$ ]] || { echo "alert: the channel id looks wrong: journal only"; exit 0; }
api="https://discord.com/api/v10"
body="$(printf '{"content":"%s"}' "$text")"
if printf 'header = "Authorization: Bot %s"\nheader = "Content-Type: application/json"\n' "$DISCORD_TOKEN" |
  curl -sS -o /dev/null -f --max-time 20 -K - -X POST --data "$body" "$api/channels/$GAMENIGHT_WATCH_CHANNEL_ID/messages"; then
  echo "alert: posted"
else
  echo "alert: the post failed (journal only)"
  exit 1
fi
exit 0
EOF

read -r -d '' clock_script <<'EOF' || true
#!/usr/bin/env bash
# Foundry AI Tool crash guard: is the clock under NTP? Exit 0 when yes, 1 when not. Two bad checks in a row post once;
# the first good check after that posts the recovery. DRY=1 (the stage's CHECK) prints and posts nothing, keeps no state.
set -u
here="$(cd "$(dirname "$0")" && pwd)"
state_dir="${STATE_DIRECTORY:-/var/lib/foundry-ai-tool-crash-guard}"
state="$state_dir/clock-bad-count"
posted="$state_dir/clock-bad-posted"
ntp="$(timedatectl show -p NTP --value 2>/dev/null || true)"
sync="$(timedatectl show -p NTPSynchronized --value 2>/dev/null || true)"
echo "clock: NTP service=${ntp:-unknown} synchronized=${sync:-unknown}"
if [ "${DRY:-0}" = 1 ]; then
  [ "$ntp" = yes ] && [ "$sync" = yes ]
  exit $?
fi
mkdir -p "$state_dir" 2>/dev/null || true
count=0
[ -f "$state" ] && count="$(cat "$state" 2>/dev/null || echo 0)"
[[ "$count" =~ ^[0-9]+$ ]] || count=0
if [ "$ntp" = yes ] && [ "$sync" = yes ]; then
  # The recovery is posted only when the "not synchronized" post really went out; a failed one is retried at the next check.
  if [ -f "$posted" ]; then
    if "$here/alert.sh" clock-ok; then rm -f "${posted:?}" 2>/dev/null || true; fi
  fi
  echo 0 >"$state" 2>/dev/null || true
  exit 0
fi
count=$((count + 1))
echo "$count" >"$state" 2>/dev/null || true
echo "clock: not synchronized ($count in a row)"
# "posted" is set only on success, so a lost post is retried at every further bad check until it goes out.
if [ "$count" -ge 2 ] && [ ! -f "$posted" ]; then
  if "$here/alert.sh" clock-bad; then : >"$posted" 2>/dev/null || true; fi
fi
exit 1
EOF

read -r -d '' container_script <<'EOF' || true
#!/usr/bin/env bash
# Foundry AI Tool crash guard, containers: is a container of the compose stack in a crash loop or unhealthy? Read-only (docker
# inspect). One run per minute. A bad minute: the container is restarting, its RestartCount went up since the last run, or its
# health check says unhealthy. GUARD_BAD_RUNS bad minutes in a row (default 5) post once; five calm minutes after that post
# the recovery (a bad minute starts that count again). A container that is exited (stopped on purpose, like Foundry during the nightly backup) is not bad.
# DRY=1 (the stage's CHECK) prints, posts nothing, keeps no state, and exits 1 when a container is bad now.
set -u
here="$(cd "$(dirname "$0")" && pwd)"
project="${GUARD_PROJECT:-foundry-ai-tool-pi}"
state_dir="${STATE_DIRECTORY:-/var/lib/foundry-ai-tool-crash-guard-containers}"
limit="${GUARD_BAD_RUNS:-5}"
[[ "$limit" =~ ^[0-9]+$ ]] && [ "$limit" -ge 1 ] || limit=5
dry="${DRY:-0}"
# A stopped docker.service stays stopped: any docker call would wake it through docker.socket and the restart policies would
# bring the stack back (stage 16 and deployed-state.sh follow the same rule).
if [ -d "${GUARD_SYSTEMD_DIR:-/run/systemd/system}" ] && command -v systemctl >/dev/null 2>&1 && ! systemctl is-active --quiet docker.service 2>/dev/null; then
  echo "containers: docker.service is not running: nothing to judge"
  [ "$dry" = 1 ] && exit 1
  exit 0
fi
if ! timeout 20 docker info >/dev/null 2>&1; then
  echo "containers: the Docker daemon does not answer: nothing to judge"
  [ "$dry" = 1 ] && exit 1
  exit 0
fi
if [ "$dry" != 1 ]; then
  mkdir -p "$state_dir" 2>/dev/null || true
  [ -w "$state_dir" ] || echo "containers: the state folder is not writable: $state_dir"
fi
rc=0
seen=0
# The assistant GM watcher (gm-browser) leaves a marker in the browser profile when its restart cap stops it; that is one line
# to #gm-bot, once, and one more when the marker is gone again. The profile is the folder the container mounts from the host.
gm_profile="${GUARD_GM_PROFILE:-/var/lib/foundry-ai-tool/gm-browser}"
gm_cap=0
{ [ -e "$gm_profile/link-cap-alert.json" ] || [ -e "$gm_profile/page-cap-alert.json" ]; } && gm_cap=1
for s in foundry bridge dashboard gm-browser discord-bot tunnel; do
  cid="$(docker ps -aq --filter "label=com.docker.compose.project=$project" --filter "label=com.docker.compose.service=$s" 2>/dev/null | head -n 1)"
  count="$state_dir/$s.bad"
  last="$state_dir/$s.restarts"
  posted="$state_dir/$s.posted"
  calm="$state_dir/$s.calm"
  if [ -z "$cid" ]; then
    [ "$dry" = 1 ] || rm -f "${count:?}" "${last:?}" "${posted:?}" "${calm:?}" 2>/dev/null || true
    continue
  fi
  status="$(docker inspect --format '{{.State.Status}}' "$cid" 2>/dev/null)" || continue
  restarts="$(docker inspect --format '{{.RestartCount}}' "$cid" 2>/dev/null || true)"
  health="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{end}}' "$cid" 2>/dev/null || true)"
  [[ "$restarts" =~ ^[0-9]+$ ]] || restarts=0
  seen=$((seen + 1))
  prev=""
  [ -f "$last" ] && prev="$(cat "$last" 2>/dev/null || true)"
  [[ "$prev" =~ ^[0-9]+$ ]] || prev="$restarts"
  why=""
  if [ "$status" = restarting ]; then
    why=restarting
  elif [ "$restarts" -gt "$prev" ]; then
    why=restarts
  elif [ "$status" = running ] && [ "$health" = unhealthy ]; then
    why=unhealthy
  fi
  # While a cap marker stands, the GM link line says it; the failing link health check is not a second alert.
  if [ "$s" = gm-browser ] && [ "$why" = unhealthy ] && [ "$gm_cap" = 1 ]; then why=""; fi
  echo "containers: $s status=$status restarts=$restarts health=${health:-none} -> ${why:-ok}"
  if [ "$dry" = 1 ]; then
    [ -z "$why" ] || rc=1
    continue
  fi
  echo "$restarts" >"$last" 2>/dev/null || true
  n=0
  [ -f "$count" ] && n="$(cat "$count" 2>/dev/null || echo 0)"
  [[ "$n" =~ ^[0-9]+$ ]] || n=0
  # A loop slower than one restart a minute has calm minutes between its bad ones: the bad count only starts over (and "steady
  # again" only goes out) after $limit calm minutes in a row, so a crash every few minutes still reaches the alert.
  if [ -n "$why" ]; then
    n=$((n + 1))
    echo "$n" >"$count" 2>/dev/null || true
    echo 0 >"$calm" 2>/dev/null || true
    # "posted" is set only on success, so a lost post is retried at every further bad minute until it goes out.
    if [ "$n" -ge "$limit" ] && [ ! -f "$posted" ]; then
      if "$here/alert.sh" container "$s" "$why"; then : >"$posted" 2>/dev/null || true; fi
    fi
  else
    g=0
    [ -f "$calm" ] && g="$(cat "$calm" 2>/dev/null || echo 0)"
    [[ "$g" =~ ^[0-9]+$ ]] || g=0
    g=$((g + 1))
    echo "$g" >"$calm" 2>/dev/null || true
    if [ "$g" -ge "$limit" ]; then
      echo 0 >"$count" 2>/dev/null || true
      if [ -f "$posted" ]; then
        if "$here/alert.sh" container-ok "$s"; then rm -f "${posted:?}" 2>/dev/null || true; fi
      fi
    fi
  fi
done
# The assistant GM watcher (gm-browser) leaves a marker in the browser profile when its restart cap stops it; that is one line
# to #gm-bot, once, and one more when the marker is gone again. The profile is the folder the container mounts from the host.
for kind in link page; do
  gm_posted="$state_dir/gm-$kind.posted"
  if [ -e "$gm_profile/$kind-cap-alert.json" ]; then
    echo "containers: gm-browser $kind cap marker present"
    if [ "$dry" = 1 ]; then
      rc=1
    elif [ ! -f "$gm_posted" ]; then
      if "$here/alert.sh" "gm-$kind"; then : >"$gm_posted" 2>/dev/null || true; fi
    fi
  elif [ "$dry" != 1 ] && [ -f "$gm_posted" ]; then
    if "$here/alert.sh" "gm-$kind-ok"; then rm -f "${gm_posted:?}" 2>/dev/null || true; fi
  fi
done
echo "containers: checked $seen"
exit "$rc"
EOF

# ---- the unit texts --------------------------------------------------------------------------------------------
common_service="User=$FOUNDRY_USER
Group=$FOUNDRY_USER
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true"

want_alert="[Unit]
Description=Foundry AI Tool: say in #gm-bot that %i keeps failing
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
$common_service
EnvironmentFile=-$bot_env
ExecStart=$dest/alert.sh unit %i
TimeoutStartSec=40"

want_clock="[Unit]
Description=Foundry AI Tool: is the Pi's clock under NTP?
After=network-online.target

[Service]
Type=oneshot
$common_service
StateDirectory=$state_name
EnvironmentFile=-$bot_env
ExecStart=$dest/clock-check.sh
TimeoutStartSec=60"

want_timer="[Unit]
Description=Foundry AI Tool: clock check every 15 minutes

[Timer]
OnBootSec=10min
OnUnitActiveSec=15min
AccuracySec=1min

[Install]
WantedBy=timers.target"

# The container guard runs as root: it reads the Docker socket (docker inspect only), which the foundry user may not.
want_cg_service="[Unit]
Description=Foundry AI Tool: is a container of the stack crash-looping or unhealthy?
After=network-online.target docker.service
Wants=network-online.target

[Service]
Type=oneshot
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
StateDirectory=$cg_state_name
EnvironmentFile=-$bot_env
ExecStart=$dest/container-guard.sh
TimeoutStartSec=90"

want_cg_timer="[Unit]
Description=Foundry AI Tool: container guard every minute

[Timer]
OnBootSec=3min
OnUnitActiveSec=1min
AccuracySec=10s

[Install]
WantedBy=timers.target"

# Does the stack run as containers (or might it: the daemon is silent)? Then the container guard is wanted. No docker, or docker
# with no container of the live project: the units path only, as before.
want_cg=0
if command -v docker >/dev/null 2>&1; then
  if cg_ids="$(containers_of "$COMPOSE_LIVE_PROJECT" "" -a)"; then
    [ -z "$cg_ids" ] || want_cg=1
  else
    # Silent daemon: unknown means "wanted", except where Docker is off for good (stage 24 FORCE=1 rollback): then no container can be there.
    docker_cannot_return || want_cg=1
  fi
fi
cg_ids="${cg_ids:-}"

# cg_ran_ok: reads the container guard's journal text on stdin. When this shell sees containers (the daemon answers here), the
# unit has to have seen them too ("checked" 1 to 4): a sandbox that cannot reach the Docker socket would only print "does not
# answer" and never alert. A state folder it cannot write fails too.
cg_ran_ok() {
  local t
  t="$(cat)"
  case "$t" in *"state folder is not writable"*) return 1 ;; esac
  if [ -n "$cg_ids" ]; then
    printf '%s\n' "$t" | grep -Eq 'containers: checked [1-9]'
  else
    printf '%s\n' "$t" | grep -Eq 'containers: (checked|the Docker daemon|docker.service is not)'
  fi
}

limits_for() { # $1 unit: "burst interval"
  case "$1" in
    foundry.service) echo "10 300" ;;
    foundry-ai-tool-gm-browser.service) echo "10 600" ;;
    *) echo "30 600" ;;
  esac
}

dropin_text() { # $1 unit
  local lim burst interval
  lim="$(limits_for "$1")"
  burst="${lim% *}"
  interval="${lim#* }"
  printf '%s\n' "# Written by stage 32 (scripts/pi/remote/32-crash-guard.sh): a crash loop stops after $burst starts in $interval s and is announced."
  printf '[Unit]\nStartLimitIntervalSec=%s\nStartLimitBurst=%s\nOnFailure=foundry-ai-tool-alert@%%n.service\n' "$interval" "$burst"
  # RestartMode=direct: an automatic restart does not pass through the failed state, so OnFailure fires only when the limit trips.
  printf '\n[Service]\nRestartMode=direct\n'
  if [ "$1" = foundry.service ]; then
    printf '# a clean exit (code 0) used to leave Foundry down; a stop on purpose (the nightly backup) is still respected\nRestart=always\n'
  fi
}

# Which guarded units exist here. Each also has to be enabled when systemd runs (a compose cut-over disables all four).
present=""
absent=""
for u in $guarded; do
  # units-path: the enabled check is the guard: a cut-over stack has all four units disabled, so none is read as present
  if [ -f "$unit_dir/$u" ] && { ! have_systemd || systemctl is-enabled --quiet "$u" 2>/dev/null; }; then
    present="$present $u"
  else
    absent="$absent $u"
  fi
done

dropin_file() { printf '%s/%s.d/10-crash-guard.conf' "$unit_dir" "$1"; }

# The nightly backup unit (stage 6): a oneshot that stays "static", so it has no enabled check; its file is enough.
backup_dropin_file="$unit_dir/$backup_unit.d/10-backup-alert.conf"
backup_dropin_text() {
  printf '%s\n' "# Written by stage 32 (scripts/pi/remote/32-crash-guard.sh): a failed or skipped nightly backup is announced in #gm-bot."
  printf '[Unit]\nOnFailure=foundry-ai-tool-alert@%%n.service\n'
}
backup_present=0
[ -f "$unit_dir/$backup_unit" ] && backup_present=1

# ---- CHECK -----------------------------------------------------------------------------------------------------
if [ "$check" = 1 ]; then
  say "check: the guard, read back"
  bad=0
  for u in $present; do
    f="$(dropin_file "$u")"
    if [ -f "$f" ] && [ "$(cat "$f")" = "$(dropin_text "$u")" ]; then
      ok "$u: drop-in in place"
      if have_systemd; then
        lim="$(limits_for "$u")"
        # units-path: the drop-in check reads only units that are enabled (the present list)
        got="$(systemctl show -p Restart -p RestartMode -p StartLimitBurst -p OnFailure "$u" 2>/dev/null | tr '\n' ' ' || true)"
        echo "    $got" | sed 's/  */ /g'
        case "$got" in *"StartLimitBurst=${lim% *} "*) ;; *) warn "$u: StartLimitBurst is not ${lim% *} (the drop-in is not loaded: systemctl daemon-reload)"; bad=1 ;; esac
        case "$got" in *"OnFailure=foundry-ai-tool-alert@"*) ;; *) warn "$u: OnFailure is not set"; bad=1 ;; esac
        case "$got" in *"RestartMode=direct"*) ;; *) warn "$u: RestartMode is not direct"; bad=1 ;; esac
        if [ "$u" = foundry.service ]; then
          case "$got" in *"Restart=always"*) ;; *) warn "$u: Restart is not always"; bad=1 ;; esac
        fi
      fi
    else
      warn "$u: drop-in missing or changed"
      bad=1
    fi
  done
  for u in $absent; do ok "$u: not here or disabled, skipped"; done
  if [ "$backup_present" = 1 ]; then
    if [ -f "$backup_dropin_file" ] && [ "$(cat "$backup_dropin_file")" = "$(backup_dropin_text)" ]; then
      ok "$backup_unit: backup alert drop-in in place"
      if have_systemd; then
        got="$(systemctl show -p OnFailure --value "$backup_unit" 2>/dev/null || true)"
        case "$got" in *"foundry-ai-tool-alert@"*) ;; *) warn "$backup_unit: OnFailure is not set (the drop-in is not loaded: systemctl daemon-reload)"; bad=1 ;; esac
      fi
    else
      warn "$backup_unit: backup alert drop-in missing or changed"
      bad=1
    fi
  else
    ok "$backup_unit: not here (stage 6 has not run), skipped"
  fi
  [ -x "$dest/alert.sh" ] && [ -x "$dest/clock-check.sh" ] || { warn "the scripts in $dest are missing"; bad=1; }
  [ -f "$unit_dir/$alert_unit" ] && [ -f "$unit_dir/$clock_service" ] && [ -f "$unit_dir/$clock_timer" ] || { warn "the alert or clock units are missing in $unit_dir"; bad=1; }
  if have_systemd; then
    systemctl is-active --quiet "$clock_timer" && ok "$clock_timer is active" || { warn "$clock_timer is not active"; bad=1; }
    # The unit itself (sandbox, state folder, user) has to have run at least once: its journal holds the clock line.
    journalctl --sync >/dev/null 2>&1 || true
    if journalctl -u "$clock_service" -n 20 --no-pager -o cat 2>/dev/null | grep -Eq 'clock: NTP service=(yes|no) '; then
      ok "$clock_service has run under systemd as $FOUNDRY_USER"
    else
      warn "$clock_service has not run yet (the timer fires within 10 minutes of boot or install): journalctl -u $clock_service"
      bad=1
    fi
  fi
  if [ -x "$dest/clock-check.sh" ]; then
    DRY=1 "$dest/clock-check.sh" | sed 's/^/    /' || bad=1
  fi
  if [ "$want_cg" = 1 ]; then
    # The stack runs as containers: the four drop-ins above are skipped (their units are disabled), so this is the only guard.
    if [ -x "$dest/container-guard.sh" ] && [ -f "$unit_dir/$cg_service" ] && [ -f "$unit_dir/$cg_timer" ] &&
      [ "$(cat "$unit_dir/$cg_service")" = "$want_cg_service" ] && [ "$(cat "$unit_dir/$cg_timer")" = "$want_cg_timer" ]; then
      ok "the container guard is installed ($cg_timer)"
      if have_systemd; then
        systemctl is-active --quiet "$cg_timer" && ok "$cg_timer is active" || { warn "$cg_timer is not active"; bad=1; }
        journalctl --sync >/dev/null 2>&1 || true
        if journalctl -u "$cg_service" -n 20 --no-pager -o cat 2>/dev/null | cg_ran_ok; then
          ok "$cg_service has run under systemd and saw the containers"
        else
          warn "$cg_service has not run yet (the timer fires within 3 minutes of boot or install), or it saw no container or could not write its state (sandbox, Docker socket): journalctl -u $cg_service"
          bad=1
        fi
      fi
      DRY=1 "$dest/container-guard.sh" | sed 's/^/    /' || { warn "a container is restarting or unhealthy now, the GM browser's restart cap marker is set, or the Docker daemon does not answer (see above)"; bad=1; }
    else
      warn "the stack runs as containers but the container guard is missing or changed: run this stage again (a crash loop would post nothing)"
      bad=1
    fi
  else
    ok "no container of $COMPOSE_LIVE_PROJECT: the container guard is not needed"
  fi
  [ "$bad" = 0 ] || die "the crash guard is incomplete or the clock is not synchronized (see above)"
  say "stage 32 check: ok"
  exit 0
fi

# ---- UNDO ------------------------------------------------------------------------------------------------------
if [ "$undo" = 1 ]; then
  say "undo: remove the guard"
  if have_systemd; then
    systemctl stop "$clock_timer" 2>/dev/null || true
    systemctl disable "$clock_timer" >/dev/null 2>&1 || true
    systemctl stop "$cg_timer" 2>/dev/null || true
    systemctl disable "$cg_timer" >/dev/null 2>&1 || true
  fi
  for u in $guarded; do
    rm -f "${unit_dir:?}/$u.d/10-crash-guard.conf"
    rmdir "${unit_dir:?}/$u.d" 2>/dev/null || true
  done
  rm -f "${backup_dropin_file:?}"
  rmdir "${unit_dir:?}/$backup_unit.d" 2>/dev/null || true
  rm -f "${unit_dir:?}/$alert_unit" "${unit_dir:?}/$clock_service" "${unit_dir:?}/$clock_timer"
  rm -f "${unit_dir:?}/$cg_service" "${unit_dir:?}/$cg_timer"
  rm -rf "${dest:?}" "/var/lib/${state_name:?}" "/var/lib/${cg_state_name:?}"
  have_systemd && systemctl daemon-reload
  ok "removed the drop-ins, the units, $dest and the state folder"
  say "stage 32 done: removed"
  exit 0
fi

# ---- the plan --------------------------------------------------------------------------------------------------
say "checking before anything is written"
id "$FOUNDRY_USER" >/dev/null 2>&1 || die "the $FOUNDRY_USER user is missing: run stage 1 first"
command -v curl >/dev/null 2>&1 || die "curl not found"
[ -n "$present" ] || [ "$want_cg" = 1 ] || die "none of the guarded units exists in $unit_dir ($guarded): nothing to guard"
if [ -f "$bot_env" ] && has_key "$bot_env" DISCORD_TOKEN && has_key "$bot_env" GAMENIGHT_WATCH_CHANNEL_ID; then
  ok "the bot token and #gm-bot are in $bot_env: alerts will be posted"
else
  warn "no bot token or #gm-bot line in $bot_env (stages 8 and 26): alerts will reach the journal only until they are there"
fi
if have_systemd && command -v timedatectl >/dev/null 2>&1; then
  ntp_now="$(timedatectl show -p NTP --value 2>/dev/null || true)"
  [ "$ntp_now" = yes ] || warn "NTP is not on here (timedatectl NTP='${ntp_now:-unknown}'): the clock check will report it bad; run stage 18 first"
fi
for u in $present; do
  f="$(dropin_file "$u")"
  if [ -f "$f" ] && [ "$(cat "$f")" = "$(dropin_text "$u")" ]; then ok "$u: drop-in already in place"; else ok "$u: would write $f"; fi
done
for u in $absent; do ok "$u: not here (or disabled): skipped"; done
if [ "$backup_present" = 1 ]; then
  if [ -f "$backup_dropin_file" ] && [ "$(cat "$backup_dropin_file")" = "$(backup_dropin_text)" ]; then ok "$backup_unit: backup alert drop-in already in place"; else ok "$backup_unit: would write $backup_dropin_file"; fi
else
  ok "$backup_unit: not here (stage 6 has not run): no backup alert yet; run this stage again after stage 6"
fi
if [ "$want_cg" = 1 ]; then
  if [ -f "$unit_dir/$cg_service" ] && [ "$(cat "$unit_dir/$cg_service")" = "$want_cg_service" ] && [ "$(cat "$unit_dir/$cg_timer" 2>/dev/null)" = "$want_cg_timer" ]; then
    ok "the stack runs as containers: the container guard is already in place"
  else
    ok "the stack runs as containers: would write $cg_service and $cg_timer (a read-only check of the containers every minute)"
  fi
else
  ok "no container of $COMPOSE_LIVE_PROJECT: no container guard (run this stage again after the Docker cutover, stage 24)"
fi
ok "would write $alert_unit, $clock_service, $clock_timer and the scripts in $dest; nothing is restarted"
if [ "$dry" = 1 ]; then
  say "DRY_RUN=1: nothing changed"
  exit 0
fi

# ---- the real run ----------------------------------------------------------------------------------------------
say "the scripts"
install -d -m 0755 -o root -g root "$dest"
printf '%s\n' "$alert_script" >"$dest/alert.sh.new"
printf '%s\n' "$clock_script" >"$dest/clock-check.sh.new"
scripts="alert.sh clock-check.sh"
if [ "$want_cg" = 1 ]; then
  printf '%s\n' "$container_script" >"$dest/container-guard.sh.new"
  scripts="$scripts container-guard.sh"
fi
for f in $scripts; do
  bash -n "$dest/$f.new" || { rm -f "${dest:?}/$f.new"; die "$f does not parse: nothing was installed"; }
  install -m 0755 -o root -g root "$dest/$f.new" "$dest/$f"
  rm -f "${dest:?}/$f.new"
done
(cd "$dest" && sha256sum $scripts) | sed 's/^/    /' || true
ok "installed $scripts in $dest"

say "the units"
write_file "$unit_dir/$alert_unit" 0644 "$want_alert" || true
write_file "$unit_dir/$clock_service" 0644 "$want_clock" || true
write_file "$unit_dir/$clock_timer" 0644 "$want_timer" || true
if [ "$want_cg" = 1 ]; then
  write_file "$unit_dir/$cg_service" 0644 "$want_cg_service" || true
  write_file "$unit_dir/$cg_timer" 0644 "$want_cg_timer" || true
fi

say "the drop-ins"
for u in $present; do
  install -d -m 0755 "$unit_dir/$u.d"
  write_file "$(dropin_file "$u")" 0644 "$(dropin_text "$u")" || true
done

if [ "$backup_present" = 1 ]; then
  say "the backup alert"
  install -d -m 0755 "$unit_dir/$backup_unit.d"
  write_file "$backup_dropin_file" 0644 "$(backup_dropin_text)" || true
fi

say "start"
if have_systemd; then
  systemctl daemon-reload
  systemctl enable --now "$clock_timer" >/dev/null 2>&1 || die "could not enable $clock_timer"
  systemctl is-active --quiet "$clock_timer" || die "$clock_timer is not active: systemctl status $clock_timer"
  for u in $present; do
    # units-path: the start read-back covers only units that are enabled (the present list)
    got="$(systemctl show -p OnFailure --value "$u" 2>/dev/null || true)"
    case "$got" in
      *foundry-ai-tool-alert@*) ok "$u: OnFailure is $got" ;;
      *) die "$u: the drop-in did not load (OnFailure='$got'): systemctl status $u" ;;
    esac
  done
  if [ "$backup_present" = 1 ]; then
    got="$(systemctl show -p OnFailure --value "$backup_unit" 2>/dev/null || true)"
    case "$got" in
      *foundry-ai-tool-alert@*) ok "$backup_unit: OnFailure is $got" ;;
      *) die "$backup_unit: the drop-in did not load (OnFailure='$got'): systemctl status $backup_unit" ;;
    esac
  fi
  systemd-analyze verify "$unit_dir/$alert_unit" "$unit_dir/$clock_service" "$unit_dir/$clock_timer" 2>&1 | sed 's/^/    /' || true
  ok "$clock_timer active"
  if [ "$want_cg" = 1 ]; then
    systemd-analyze verify "$unit_dir/$cg_service" "$unit_dir/$cg_timer" 2>&1 | sed 's/^/    /' || true
    systemctl enable --now "$cg_timer" >/dev/null 2>&1 || die "could not enable $cg_timer"
    systemctl is-active --quiet "$cg_timer" || die "$cg_timer is not active: systemctl status $cg_timer"
    ok "$cg_timer active"
    cg_since="$(date '+%Y-%m-%d %H:%M:%S')"
    systemctl start "$cg_service" >/dev/null 2>&1 || true
    sleep 1
    journalctl --sync >/dev/null 2>&1 || true
    journalctl -u "$cg_service" --since "$cg_since" --no-pager -o cat 2>/dev/null | cg_ran_ok ||
      die "$cg_service did not run under systemd, saw no container, or could not write its state (sandbox, state folder or Docker socket problem): journalctl -u $cg_service -n 30"
    ok "$cg_service ran as root and read the containers"
  fi
  # Run both units once under systemd, as $FOUNDRY_USER, so a sandbox or permission problem shows now and not in a crash loop.
  # The clock service exits 1 on an unsynchronized clock, which is a finding and not a failure of the unit: its journal line decides.
  since="$(date '+%Y-%m-%d %H:%M:%S')"
  systemctl start "$clock_service" >/dev/null 2>&1 || true
  sleep 1
  journalctl --sync >/dev/null 2>&1 || true
  journalctl -u "$clock_service" --since "$since" --no-pager -o cat 2>/dev/null | grep -Eq 'clock: NTP service=(yes|no) ' ||
    die "$clock_service did not run under systemd (sandbox, state folder or user problem): journalctl -u $clock_service -n 30"
  ok "$clock_service ran as $FOUNDRY_USER"
  systemctl start foundry-ai-tool-alert@crash-guard-test.service >/dev/null 2>&1 || true
  sleep 1
  journalctl --sync >/dev/null 2>&1 || true
  alert_log="$(journalctl -u foundry-ai-tool-alert@crash-guard-test.service --since "$since" --no-pager -o cat 2>/dev/null || true)"
  case "$alert_log" in
    *"alert: posted"*) ok "the test alert was posted to #gm-bot (one line: the crash guard is installed)" ;;
    *"post failed"* | *"looks wrong"*) die "the test alert was not posted (Discord refused it, no route out, or the channel id is wrong): journalctl -u foundry-ai-tool-alert@crash-guard-test.service -n 30" ;;
    *"no Discord token"*) warn "the test alert reached the journal only (no bot token or #gm-bot line): crash alerts will not reach Discord until stages 8 and 26 are done" ;;
    *) die "the test alert did not run or its post failed: journalctl -u foundry-ai-tool-alert@crash-guard-test.service -n 30" ;;
  esac
else
  warn "no systemd here (a test container?): files written, nothing started"
fi
ok "next: CHECK=1 reads it all back; a tripped unit stays down until: systemctl reset-failed <unit> && systemctl start <unit>"
say "stage 32 done"
