#!/usr/bin/env bash
# Stage 6: nightly restic backups on the Pi. The dietpi-backup snapshot (01:25) restores the whole
# system after a reflash; this one is the small, fast, versioned copy of the data that matters
# (Foundry's worlds, the tool's storage, the secrets), so one world or one file can be restored
# without touching the rest. Run from the PC:
#   cat scripts/pi/remote/lib.sh scripts/pi/remote/6-backup.sh | ssh foundry-pi 'bash -s'
# The repository lives on the Pi's own disk (/var/lib/foundry-backup/restic); this PC copies it to
# E:\PiBackup\restic every day (scripts/pi/pull-restic.ps1), so the Pi's disk is not the only copy.
# Before it runs, the backup calls the storage space check from stage 10 (skipped at critical).
# The same stage installs record-pull.sh: the PC's pull scripts call it after each successful copy,
# and the Discord bot DMs the owner when no copy has arrived for 3 days (PB-06).
# The repository password is generated here, kept in a root-only file and never printed.

require_root
require_recent_snapshot
[ -f "$FOUNDRY_APP/main.js" ] || die "Foundry is missing: run stage 3 first"

backup_root=/var/lib/foundry-backup
repo="$backup_root/restic"
pass_file="$TOOL_ETC/restic-pi.pass"
script_dir="$TOOL_DIR/backup"
backup_script="$script_dir/foundry-backup.sh"
record_script="$script_dir/record-pull.sh"
# Root-owned and outside /var/lib/foundry-ai-tool (which the foundry user owns), so a compromised foundry
# process cannot swap the folder for a symlink and make root write somewhere else.
pulls_dir=/var/lib/foundry-backup-pulls

say "restic"
apt_install restic
ok "$(restic version </dev/null)"

say "the repository"
install -d -m 0700 -o root -g root "$backup_root"
mkdir -p "$TOOL_ETC"
if [ -s "$pass_file" ]; then
  ok "password file $pass_file already exists (kept)"
else
  # umask 077 so the file is never readable by anyone else, not even for a moment.
  (umask 077 && head -c 32 /dev/urandom | base64 | tr -d '=\n' >"$pass_file")
  ok "generated $pass_file (root only, not printed)"
fi
chown root:root "$pass_file"
chmod 0600 "$pass_file"

export RESTIC_REPOSITORY="$repo"
export RESTIC_PASSWORD_FILE="$pass_file"
if [ -f "$repo/config" ]; then
  ok "repository $repo already initialised"
else
  restic init </dev/null >/dev/null
  ok "initialised $repo"
fi

say "the backup script"
install -d -m 0755 "$script_dir"
# Quoted heredoc: nothing in it is expanded here, the script runs on its own at night.
script_body="$(
  cat <<'BACKUP_SCRIPT'
#!/usr/bin/env bash
# Nightly restic backup of the Foundry data (written by scripts/pi/remote/6-backup.sh; edit it there).
set -euo pipefail

export RESTIC_REPOSITORY=/var/lib/foundry-backup/restic
export RESTIC_PASSWORD_FILE=/etc/foundry-ai-tool/restic-pi.pass

# Space pre-check (stage 10 installs the checker; without it the backup just runs). The checker
# records the result in the status file the bot and the dashboard read. Below 20% free it warns in
# the journal and the backup still runs; at critical (under 5% free on a disk the backup uses) it
# exits 3 and the backup is skipped, before Foundry is stopped. There is no "enough room for the
# data" test on purpose: restic stores only what changed and its repository shares the disk with
# the data it copies. A checker that fails, hangs (60 s limit) or exits with anything other than 3
# only warns: a broken check must never stop the backup.
space_check=/opt/foundry-ai-tool/space/space-check.sh
if [ -x "$space_check" ]; then
  space_rc=0
  timeout 60 "$space_check" --job "restic backup" </dev/null || space_rc=$?
  if [ "$space_rc" = 3 ]; then
    echo "ERROR: backup skipped: disk space is critical (see the lines above). Free up space, then run: systemctl start foundry-backup.service" >&2
    exit 1
  elif [ "$space_rc" = 124 ]; then
    echo "WARNING: the space check did not finish within 60 seconds; backing up anyway" >&2
  elif [ "$space_rc" != 0 ]; then
    echo "WARNING: the space check failed (exit $space_rc); backing up anyway" >&2
  fi
else
  echo "space check not installed (stage 10): backing up without it"
fi

# Foundry is stopped for the backup (below), which drops everyone who is playing. So while players are online the
# backup is skipped for now and tried again: every 30 minutes, six times (04:30 to 07:30 for the timer). If they are
# still there after that, the night is skipped with an ERROR line (run it when it is quiet:
# systemctl start foundry-backup.service), but never two nights in a row: a user who stays connected all night (a tab
# left open) must not stop the backup for good, so the night after a skip backs up anyway once the waits are over.
# The marker file below holds the date of the skipped night (date +%F; a finished backup removes it). Only a marker
# with yesterday's date counts: a run on the same day as the skip (a manual run, a stage 6 rerun in the evening) sees
# today's date, waits, and skips again without stopping Foundry; an older or empty marker (left by an earlier version
# of this script) counts as a fresh skip too.
# FOUNDRY_BACKUP_ANYWAY=1 in front of this script skips the wait (the stage's FORCE=1 uses it). A /api/status that
# cannot be read is looked at again twice, a minute apart (one slow answer on a busy Pi is not "nobody"), then does
# not hold the backup back: a hung Foundry has no players, and a backup that never runs is worse. The Assistant GM
# and the Kit GM browsers are not players once they have joined (same rule as require_quiet in lib.sh; keep the two
# in step).
# For tests only: FOUNDRY_BACKUP_SYSTEMD_DIR, FOUNDRY_BACKUP_RETRY_SECONDS, FOUNDRY_BACKUP_MAX_WAITS,
# FOUNDRY_BACKUP_UNKNOWN_SECONDS, FOUNDRY_BACKUP_SKIP_MARKER.
systemd_dir="${FOUNDRY_BACKUP_SYSTEMD_DIR:-/run/systemd/system}"
retry_seconds="${FOUNDRY_BACKUP_RETRY_SECONDS:-1800}"
max_waits="${FOUNDRY_BACKUP_MAX_WAITS:-6}"
unknown_seconds="${FOUNDRY_BACKUP_UNKNOWN_SECONDS:-60}"
skip_marker="${FOUNDRY_BACKUP_SKIP_MARKER:-/var/lib/foundry-backup/skipped-last-night}"

# After the cutover (stage 24 MODE=cutover) Foundry is the container "foundry" of compose project foundry-ai-tool-pi and
# foundry.service is off, so the night's backup stops and starts that container instead. "stack" is systemd or containers.
# Docker installed but silent is an unknown state, and an unknown state fails the night rather than copy a LevelDB a
# container may be writing (the board and the bot see the failed unit), unless foundry.service runs (a cut-over Pi has the
# units off) or systemd will not start docker (stage 24's FORCE=1 rollback switches it off on purpose).
live_project=foundry-ai-tool-pi
stack=systemd
foundry_cid=""
docker_off() { # 0 when systemd runs, docker.service and docker.socket are neither enabled nor active, and no container is left
  local u
  [ -d "$systemd_dir" ] || return 1
  # live-restore (stage 23) keeps containers running under containerd when dockerd is stopped
  # A missing pgrep (exit 127) is "cannot tell", never "no container": only exit 1 (no match) passes. Same rule as shim_state in lib.sh.
  local shim_rc=0
  command -v pgrep >/dev/null 2>&1 || return 1
  pgrep -f containerd-shim >/dev/null 2>&1 || shim_rc=$?
  [ "$shim_rc" = 1 ] || return 1
  for u in docker.service docker.socket; do
    if systemctl is-active --quiet "$u" 2>/dev/null; then return 1; fi
    [ "$(systemctl is-enabled "$u" 2>/dev/null || true)" != enabled ] || return 1
  done
}
if command -v docker >/dev/null 2>&1; then
  if timeout 20 docker info >/dev/null 2>&1; then
    # A failing docker ps is an unknown state, not "no containers" (a failure inside [ -n "$(...)" ] would be invisible).
    if ! ids="$(docker ps -aq --filter "label=com.docker.compose.project=$live_project" 2>/dev/null)"; then
      echo "ERROR: backup failed: docker ps failed, so it is unknown whether Foundry runs as a container that may be writing its data. Nothing was copied. Look at: systemctl status docker" >&2
      exit 1
    fi
    [ -z "$ids" ] || stack=containers
  # units-path: the Docker daemon does not answer, so only a units Foundry can be told apart here (a read, never a start)
  elif [ -d "$systemd_dir" ] && systemctl is-active --quiet foundry.service; then
    echo "WARNING: the Docker daemon does not answer, but foundry.service runs: backing up the unit's Foundry" >&2
  elif ! docker_off; then
    echo "ERROR: backup failed: the Docker daemon does not answer and foundry.service is not running, so it is unknown whether Foundry runs as a container that may be writing its data. Nothing was copied. Look at: systemctl status docker" >&2
    exit 1
  fi
fi

# foundry_running: 0 when Foundry runs now (and sets foundry_cid in the containers case).
foundry_running() {
  if [ "$stack" = containers ]; then
    local ids
    if ! ids="$(docker ps -q --filter "label=com.docker.compose.project=$live_project" --filter "label=com.docker.compose.service=foundry" 2>/dev/null)"; then
      echo "ERROR: backup failed: docker ps failed, so it is unknown whether the foundry container runs. Nothing was copied" >&2
      exit 1
    fi
    foundry_cid="$(printf '%s\n' "$ids" | head -n 1)"
    [ -n "$foundry_cid" ]
  else
    [ -d "$systemd_dir" ] && systemctl is-active --quiet foundry.service
  fi
}

# gm_container_joined: 0 when the Assistant GM container joined the world in its current run (same rule as lib.sh).
gm_container_joined() {
  local cid started
  cid="$(docker ps -q --filter "label=com.docker.compose.project=$live_project" --filter "label=com.docker.compose.service=gm-browser" 2>/dev/null | head -n 1 || true)"
  [ -n "$cid" ] || return 1
  started="$(docker inspect -f '{{.State.StartedAt}}' "$cid" 2>/dev/null || true)"
  [ -n "$started" ] || return 1
  [ "$(docker logs --since "$started" "$cid" 2>&1 | grep -c '\[assistant-gm\] joined world' || true)" -gt 0 ]
}

# kit_gm_container_joined: 0 when the Kit GM container (a kit session on the cut-over stack) runs and joined the world in its
# current run (the same rule as kit_container_joined in lib.sh).
kit_gm_container_joined() {
  local name=foundry-ai-tool-kit-gm-browser started
  [ "$(docker inspect -f '{{.State.Running}}' "$name" 2>/dev/null || true)" = true ] || return 1
  started="$(docker inspect -f '{{.State.StartedAt}}' "$name" 2>/dev/null || true)"
  [ -n "$started" ] || return 1
  [ "$(docker logs --since "$started" "$name" 2>&1 | grep -c '\[assistant-gm\] joined world' || true)" -gt 0 ]
}

# browser_joined UNIT: 0 when the GM browser UNIT runs and has joined the world in its current run (matched on the
# systemd invocation id or, when that finds nothing, its main PID in this boot; not on a time; the same as browser_joined
# in lib.sh, and a test keeps the two bodies equal).
browser_joined() {
  local unit="$1" id pid
  systemctl is-active --quiet "$unit" || return 1
  id="$(systemctl show -p InvocationID --value "$unit" 2>/dev/null || true)"
  [ -n "$id" ] || return 1
  # grep -c reads everything: with pipefail, grep -q could stop early and make journalctl's SIGPIPE fail the pipeline.
  [ "$(journalctl "_SYSTEMD_INVOCATION_ID=$id" --no-pager -o cat 2>/dev/null | grep -c '\[assistant-gm\] joined world' || true)" -gt 0 ] && return 0
  # After a quick restart systemd can report an invocation id that the journal lines of the new run do not carry (seen on
  # the Pi 2026-11-17: the unit said cf157491, its lines said f434a47f), so the id finds nothing and the Assistant GM is
  # counted as a player. The main PID of a running unit is unique to the run within this boot (-b: a PID from an earlier boot can be the same
  # number, so older boots must not count), so a line this boot logged by it counts too.
  pid="$(systemctl show -p MainPID --value "$unit" 2>/dev/null || true)"
  case "$pid" in '' | 0 | *[!0-9]*) return 1 ;; esac
  [ "$(journalctl -b "_PID=$pid" "_SYSTEMD_UNIT=$unit" --no-pager -o cat 2>/dev/null | grep -c '\[assistant-gm\] joined world' || true)" -gt 0 ]
}

# Prints how many players are online in Foundry ("0" on the setup screen, which has no users field), or "?".
players_online() {
  local json users unit
  json="$(curl -fs --max-time 5 http://127.0.0.1:30000/api/status 2>/dev/null)" || {
    printf '?'
    return 0
  }
  users="$(printf '%s' "$json" | grep -o '"users" *: *[0-9]*' | grep -o '[0-9]*$' | head -n 1 || true)"
  users="${users:-0}"
  # On the containers path the GM browsers are containers (below); their units are disabled and asked about nothing.
  if [ "$stack" != containers ]; then
    for unit in foundry-ai-tool-gm-browser.service foundry-ai-tool-kit-gm-browser.service; do
      if [ "$users" -gt 0 ] && browser_joined "$unit"; then users=$((users - 1)); fi
    done
  fi
  if [ "$stack" = containers ] && [ "$users" -gt 0 ] && gm_container_joined; then users=$((users - 1)); fi
  if [ "$stack" = containers ] && [ "$users" -gt 0 ] && kit_gm_container_joined; then users=$((users - 1)); fi
  printf '%s' "$users"
}

if [ "${FOUNDRY_BACKUP_ANYWAY:-0}" != 1 ] && foundry_running; then
  waits=0
  unknown=0
  # Both dates are read now, not after the waits: a manual run that starts in the evening and waits past midnight
  # must still see the day it started on as "today".
  today="$(date +%F)"
  yesterday="$(date -d yesterday +%F 2>/dev/null || true)"
  [ -n "$yesterday" ] || echo "WARNING: could not work out yesterday's date; a skipped night will not make the next one back up anyway" >&2
  while :; do
    online="$(players_online)"
    if [ "$online" = "?" ]; then
      unknown=$((unknown + 1))
      if [ "$unknown" -le 2 ]; then
        echo "could not read who is online in Foundry ($unknown of 2 looks); looking again in $((unknown_seconds / 60)) minute(s)"
        sleep "$unknown_seconds" </dev/null
        continue
      fi
      echo "WARNING: could not read who is online in Foundry; backing up anyway" >&2
      break
    fi
    [ "$online" -gt 0 ] || break
    if [ "$waits" -ge "$max_waits" ]; then
      if [ -n "$yesterday" ] && [ "$(head -n 1 "$skip_marker" 2>/dev/null || true)" = "$yesterday" ]; then
        echo "WARNING: $online player(s) are still online in Foundry, but last night's backup was skipped too: backing up anyway" >&2
        break
      fi
      echo "ERROR: backup skipped for tonight: $online player(s) were still online in Foundry after $max_waits waits of $((retry_seconds / 60)) minutes. Run it when it is quiet: systemctl start foundry-backup.service (if tomorrow night is busy too, it backs up anyway)" >&2
      { mkdir -p "$(dirname "$skip_marker")" && printf '%s\n' "$today" >"$skip_marker"; } || echo "WARNING: could not write $skip_marker; tomorrow night will skip again if players are online" >&2
      exit 1
    fi
    waits=$((waits + 1))
    echo "$online player(s) online in Foundry: not stopping it for the backup; trying again in $((retry_seconds / 60)) minutes ($waits of $max_waits)"
    sleep "$retry_seconds" </dev/null
  done
fi

# Foundry keeps its worlds in LevelDB, which must not change while it is copied, so Foundry is
# stopped for the backup. The trap starts it again whatever happens, including a failed backup.
foundry_stopped=0
we_stopped_foundry=0
stopped_started_at=""
start_foundry() {
  if [ "$foundry_stopped" = 1 ]; then
    foundry_stopped=0
    if [ "$stack" = containers ]; then
      docker start "$foundry_cid" </dev/null >/dev/null || echo "WARNING: could not start the foundry container" >&2
      echo "the foundry container started again"
    else
      systemctl start foundry.service </dev/null || echo "WARNING: could not start foundry.service" >&2
      echo "foundry.service started again"
    fi
  fi
}
trap start_foundry EXIT

world_before=""
if foundry_running; then
  # The world that runs now, so the wait after the restart can tell a world from the setup screen (which answers too).
  world_before="$(curl -fs --max-time 5 http://127.0.0.1:30000/api/status 2>/dev/null | grep -o '"world" *: *"[A-Za-z0-9_.-]*"' | head -n 1 | sed 's/.*: *"\(.*\)"/\1/' || true)"
  if [ "$stack" = containers ]; then
    echo "stopping the foundry container for the backup"
    # The flag first: a stop that fails halfway must still be followed by a start.
    foundry_stopped=1
    we_stopped_foundry=1
    docker stop -t 90 "$foundry_cid" </dev/null >/dev/null
    # The worlds are copied only while the container is stopped.
    if [ "$(docker inspect -f '{{.State.Running}}' "$foundry_cid" 2>/dev/null || echo unknown)" != false ]; then
      echo "ERROR: backup failed: the foundry container is still running after docker stop, so the worlds were not copied" >&2
      exit 1
    fi
    # Its start time while stopped: restart: always (compose.yml) brings the container back when dockerd restarts (a
    # package upgrade, say), and that must not go unnoticed while restic copies.
    stopped_started_at="$(timeout 20 docker inspect -f '{{.State.StartedAt}}' "$foundry_cid" 2>/dev/null || echo unknown)"
  else
    echo "stopping foundry.service for the backup"
    systemctl stop foundry.service </dev/null
    foundry_stopped=1
    we_stopped_foundry=1
  fi
elif [ "$stack" = containers ]; then
  echo "the foundry container is not running: backing up as it is"
else
  echo "foundry.service is not running under systemd: backing up as it is"
fi

# Left out on purpose: Foundry's logs, the Chromium profiles of the Assistant GM and the kit session (rebuilt by logging in)
# and the recordings (this PC pulls them separately and the Pi deletes them after 7 days).
# The id of the snapshot this run made comes from restic's own summary line (--json), never from a listing: the repository
# holds snapshots of other path sets too, and "restic snapshots --latest 1" is per host and path set and lists oldest first.
# One status line per minute (RESTIC_PROGRESS_FPS), so the output stays small. Only the summary line is printed (below);
# a failed backup exits here (set -e).
copy_began="$(date -u +%s)"
backup_out="$(
  RESTIC_PROGRESS_FPS=0.0166 restic backup --json --tag nightly \
    --exclude /var/lib/foundry/Logs \
    --exclude /var/lib/foundry-ai-tool/gm-browser \
    --exclude /var/lib/foundry-ai-tool/kit-gm-browser \
    --exclude /var/lib/foundry-ai-tool/recordings \
    /var/lib/foundry /var/lib/foundry-ai-tool /etc/foundry-ai-tool </dev/null
)"
backup_id="$(printf '%s\n' "$backup_out" | grep '"message_type": *"summary"' | grep -o '"snapshot_id": *"[0-9a-f]*"' | grep -o '[0-9a-f]\{8,\}' | tail -n 1 || true)"
# restic's own summary (files, bytes, duration) for the journal: --json replaced its text summary.
printf '%s\n' "$backup_out" | grep '"message_type": *"summary"' | tail -n 1 || true
if [ -n "$backup_id" ]; then
  echo "restic made snapshot ${backup_id:0:8}"
else
  echo "WARNING: could not read the snapshot id from restic's summary" >&2
fi

# The container must have stayed down for the whole copy; if it came back, the snapshot may be torn: fail the night (the
# next night copies again; the EXIT trap leaves Foundry running). A daemon that does not answer here is not "it came back":
# it is unknown, and the snapshot is kept (this run's id is not forgotten on a guess) with a note to look at it by hand.
if [ "$stack" = containers ] && [ "$we_stopped_foundry" = 1 ]; then
  running_now=unknown
  started_now=unknown
  # A timeout, so a hung daemon cannot hold the night here.
  running_now="$(timeout 20 docker inspect -f '{{.State.Running}}' "$foundry_cid" 2>/dev/null)" || running_now=unknown
  started_now="$(timeout 20 docker inspect -f '{{.State.StartedAt}}' "$foundry_cid" 2>/dev/null)" || started_now=unknown
  if [ "$running_now" = unknown ] || [ "$started_now" = unknown ] || [ -z "$running_now" ] || [ -z "$started_now" ]; then
    # inspect fails for a container that is gone too: a daemon that answers docker info means the container was removed.
    if timeout 20 docker info </dev/null >/dev/null 2>&1; then
      echo "ERROR: backup failed: the foundry container is gone after the copy (the Docker daemon answers, but inspect finds no container), so it is unknown whether it stayed down while the worlds were copied. The snapshot${backup_id:+ ${backup_id:0:8}} was kept: do not restore it until you have looked (docker ps -a; restic forget it if in doubt). The next night copies again" >&2
      exit 1
    fi
    echo "ERROR: backup failed: the Docker daemon did not answer after the copy, so it is unknown whether the foundry container stayed down while the worlds were copied. The snapshot${backup_id:+ ${backup_id:0:8}} was kept: do not restore it until you have looked (systemctl status docker; restic forget it if in doubt). The next night copies again" >&2
    exit 1
  fi
  # With no start time from before the copy, the container counts as started again when its StartedAt is unreadable or not
  # before the copy began.
  restarted=0
  if [ "$stopped_started_at" != unknown ]; then
    [ "$started_now" = "$stopped_started_at" ] || restarted=1
  else
    started_epoch="$(date -d "$started_now" +%s 2>/dev/null || echo 0)"
    [ "$started_epoch" -gt 0 ] && [ "$started_epoch" -lt "$copy_began" ] || restarted=1
  fi
  if [ "$running_now" != false ] || [ "$restarted" = 1 ]; then
    # The snapshot is already in the repository (and may be what "restic restore latest" picks): drop this run's own.
    if [ -n "$backup_id" ] && restic forget "$backup_id" </dev/null >/dev/null 2>&1; then
      torn_note="the torn snapshot ${backup_id:0:8} was removed from the repository"
    else
      torn_note="the torn snapshot${backup_id:+ ${backup_id:0:8}} could not be removed: do not restore the newest nightly (restic forget it)"
    fi
    echo "ERROR: backup failed: the foundry container started again while the worlds were being copied (restart policy after a Docker restart?), so the snapshot may be torn; $torn_note. The next night copies again" >&2
    exit 1
  fi
fi

start_foundry
rm -f "$skip_marker"

# A backup that left Foundry down is a failed night, not a success. foundry.service is Type=simple, so systemd calls it
# active the moment the process starts, before Node has had time to crash on a world that will not open. So "active" is
# not enough: Foundry must also answer /api/status, and when a world ran before the backup, the status must name some
# world (Foundry answers on the setup screen too, which is what a world that will not open leaves; a world switched by hand
# during the day is fine, Foundry launches the one in options.json). Give it up to FOUNDRY_BACKUP_ACTIVE_WAIT_TRIES (60)
# tries of about 2 s each, so about 120 s like the other world waits (a curl that hangs takes up to 5 s more per try,
# so a dead Foundry can take several minutes), else exit 1 with an ERROR line (the hourly board report and the bot see
# the failed unit). The clean-up below is left for the next night. For tests only: FOUNDRY_BACKUP_ACTIVE_WAIT_TRIES.
foundry_answers() {
  local json
  json="$(curl -fs --max-time 5 http://127.0.0.1:30000/api/status 2>/dev/null)" || return 1
  [ -z "$world_before" ] || printf '%s' "$json" | grep -q '"world" *: *"[A-Za-z0-9_.-][A-Za-z0-9_.-]*"'
}
foundry_up() {
  if [ "$stack" = containers ]; then
    [ "$(docker inspect -f '{{.State.Running}}' "$foundry_cid" 2>/dev/null || true)" = true ]
  else
    systemctl is-active --quiet foundry.service
  fi
}
if [ "$we_stopped_foundry" = 1 ]; then
  active_wait="${FOUNDRY_BACKUP_ACTIVE_WAIT_TRIES:-60}"
  active_tries=0
  until foundry_up && foundry_answers; do
    if [ "$active_tries" -ge "$active_wait" ]; then
      if [ "$stack" = containers ]; then
        echo "ERROR: the backup is done, but the foundry container is not running, not answering, or not back on a world${world_before:+ (world $world_before ran before the backup; Foundry may be on the setup screen)} after its restart. Look at: docker logs $foundry_cid; start it with: docker start $foundry_cid" >&2
      else
        echo "ERROR: the backup is done, but foundry.service is not active, not answering, or not back on a world${world_before:+ (world $world_before ran before the backup; Foundry may be on the setup screen)} after its restart. Look at: journalctl -u foundry -n 50; start it with: systemctl start foundry.service" >&2
      fi
      exit 1
    fi
    active_tries=$((active_tries + 1))
    sleep 2 </dev/null
  done
fi

# Foundry is back up before the slow clean-up starts. --keep-within: keep-daily alone keeps only the newest snapshot of a
# day, so a backup in the evening would remove that day's 04:30 one, the last good copy if a world broke during play.
restic forget --keep-daily 7 --keep-within 2d --prune </dev/null
echo "backup done"
BACKUP_SCRIPT
)"
write_file "$backup_script" 0755 "$script_body" || true
chown root:root "$backup_script"
chmod 0755 "$backup_script"

say "the record of the PC's copies (PB-06)"
# After each successful run, the PC's pull scripts call `record-pull.sh restic|snapshot` over SSH. It
# writes the Pi's own clock into $pulls_dir/<kind>.json, and the Discord bot (it runs here, as the
# foundry user) DMs the owner when a kind of copy (restic or snapshot) is older than 3 days. The folder is
# root:root 0755 (the bot only reads it, the helper writes it as root); the files hold no secrets.
# `install -d` would follow a symlink and re-own its target, so refuse a symlink first.
if [ -L "$pulls_dir" ]; then
  die "$pulls_dir is a symbolic link: remove it by hand (after looking at where it points), then run stage 6 again"
fi
install -d -m 0755 -o root -g root "$pulls_dir"
ok "$pulls_dir (root-owned; the bot only reads it)"
record_body="$(
  cat <<'RECORD_PULL'
#!/usr/bin/env bash
# Records that the PC copied the Pi's backups just now (written by scripts/pi/remote/6-backup.sh; edit it there).
#   record-pull.sh restic      pull-restic.ps1 finished a copy
#   record-pull.sh snapshot    pull-snapshot.ps1 finished a copy
# Writes <folder>/<kind>.json atomically: {"version":1,"kind":"restic","pulledAt":"2026-10-06T10:31:02Z"}.
# The only argument that works is restic or snapshot; nothing else is read or run. The folder is
# root-owned and outside the foundry user's tree; a symbolic link as the folder or as the target file
# is refused (exit 70). Environment (tests): FOUNDRY_AI_BACKUP_PULLS (the folder).
set -euo pipefail
kind="${1:-}"
case "$kind" in
restic | snapshot) ;;
*)
  echo "usage: record-pull.sh restic|snapshot" >&2
  exit 64
  ;;
esac
dir="${FOUNDRY_AI_BACKUP_PULLS:-/var/lib/foundry-backup-pulls}"
if [ -L "$dir" ]; then
  echo "refusing: $dir is a symbolic link" >&2
  exit 70
fi
mkdir -p "$dir"
if [ -L "$dir/$kind.json" ]; then
  echo "refusing: $dir/$kind.json is a symbolic link" >&2
  exit 70
fi
tmp="$(mktemp "$dir/.$kind.XXXXXX")"
trap 'rm -f "$tmp"' EXIT
printf '{"version":1,"kind":"%s","pulledAt":"%s"}\n' "$kind" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >"$tmp"
chmod 0644 "$tmp"
sync "$tmp" 2>/dev/null || true # best effort: flush the new file before it replaces the old one
# -T: the target is always a file, so a directory at that name is an error, never moved into
mv -fT "$tmp" "$dir/$kind.json"
trap - EXIT
echo "recorded: $kind copied to the PC"
RECORD_PULL
)"
write_file "$record_script" 0755 "$record_body" || true
chown root:root "$record_script"
chmod 0755 "$record_script"

say "the timer"
service_unit="[Unit]
Description=Foundry nightly restic backup (stops Foundry for a few minutes)
After=network-online.target

[Service]
Type=oneshot
ExecStart=$backup_script
Nice=10
IOSchedulingClass=idle
# Up to 3 hours of waiting for the players to leave (see the backup script), then the backup itself.
TimeoutStartSec=5h"

timer_unit="[Unit]
Description=Foundry nightly restic backup at 04:30 (dietpi-backup runs at 01:25, the PC copies at 12:30)

[Timer]
OnCalendar=*-*-* 04:30
# No catch-up run after a boot: a missed night must never stop Foundry during a game.
Persistent=false

[Install]
WantedBy=timers.target"

write_file /etc/systemd/system/foundry-backup.service 0644 "$service_unit" || true
write_file /etc/systemd/system/foundry-backup.timer 0644 "$timer_unit" || true
# The timer is enabled, not the service: the timer starts the service.
enable_unit foundry-backup.timer

if have_systemd; then
  say "one backup now (Foundry stops for a minute or two)"
  require_quiet "the first backup (it stops Foundry)"
  if [ "$FORCE" = 1 ]; then
    # Through systemd the script would wait for the players to leave (up to 3 hours): run it directly, without the wait.
    FOUNDRY_BACKUP_ANYWAY=1 "$backup_script" </dev/null ||
      die "the backup failed; see the lines above"
  else
    systemctl start foundry-backup.service </dev/null ||
      die "the backup failed; see: journalctl -u foundry-backup -n 50"
  fi
  ok "first backup done"
  systemctl list-timers foundry-backup.timer --no-pager </dev/null || true
else
  warn "no systemd here (a test container?): run $backup_script by hand to test it"
fi

say "snapshots"
restic snapshots --compact </dev/null || true

say "stage 6 done: restic repository $repo on the Pi, nightly at 04:30; this PC copies it once pull-restic.ps1 runs; the PC's copies are recorded in $pulls_dir by $record_script"
