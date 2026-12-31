#!/usr/bin/env bash
# Stage 27: switch on the recorder bot's status endpoint and point the dashboard at it (backlog pi-bot-status-endpoint,
# item health-line-dots). The GM health line then shows the Recorder dot (a speaker silent for 15 minutes, a failed audio
# stream, the bot unable to rejoin); without it the dot is absent.
#
# What it changes, nothing else:
#   1. the bot's settings file $TOOL_ETC/discord-bot.env: the one line FOUNDRY_AI_BOT_STATUS_PORT=<port> is set (replaced
#      when present, else added at the end). The file also holds the Discord token: it is never printed and its mode and
#      owner stay. The bot listens on 127.0.0.1 only (FOUNDRY_AI_BOT_STATUS_HOST is not set here).
#   2. a systemd drop-in for the dashboard, /etc/systemd/system/foundry-ai-tool-dashboard.service.d/bot-status.conf, with
#      Environment=DASHBOARD_BOT_STATUS_URL=http://127.0.0.1:<port>/status. A drop-in, not dashboard.env: stage 7 rewrites
#      dashboard.env whole, and stage 5 rewrites the unit file, so neither would keep the line.
#   3. restarts the two services when (and only when) something changed and they run: the bot first, then the dashboard (on
#      containers a stopped dashboard container is also started, and RESTART_UNITS=1 has no effect).
#      A bot restart ends a Discord recording and a dashboard restart drops the open dashboard pages, so both go through
#      require_quiet (refuses while players are online or a recording runs; never run this on a game night).
#   4. the check: GET http://127.0.0.1:<port>/status must answer 200 with JSON; the top-level keys are shown, nothing else.
#      The dashboard's Recorder dot is then checked by eye (the GM health line).
# Before it writes anything it checks that the deployed bot build knows the status port and the dashboard build knows the
# URL setting (an older build ignores both settings: run stage 5, then stage 8 first).
#
# On a Pi that runs the stack as containers (D-142, D-153; use_stack in lib-stack.sh finds out) the dashboard container reads no systemd
# drop-in, so step 2 and the dashboard half of step 3 become this instead:
#   - the drop-in is still written (and removed by UNDO) so stage 23 and MODE=rollback agree with deploy/pi/.env;
#   - deploy/pi/compose.yml passes DASHBOARD_BOT_STATUS_URL from deploy/pi/.env to the dashboard (the stage refuses, nothing changed,
#     while the deployed compose.yml lacks that line: deploy the newest release first). The stage sets the key with stack_env_set and
#     recreates only the dashboard container (svc_recreate, never a restart: a restart does not read .env again), on a quiet Pi.
#     Stage 23 keeps the key when it rewrites .env, and copies it from the drop-in of a Pi that ran stage 27 on units;
#   - the dashboard build check runs inside the dashboard container (the deployed image, not the host folder);
#   - the bot half follows whichever the bot is: still the systemd unit (restarted as before), or a container (stage 24 MODE=bot):
#     the settings file is written, the container is NOT touched (it ends a recording and reads the file only when created), and the
#     stage says to run stage 24 with MODE=bot-restart; the status endpoint is checked only once the container has the port.
#
# Modes (environment, before bash):
#   DRY_RUN=1  print what a real run would do; changes nothing, needs no snapshot
#   UNDO=1     remove the bot line and the drop-in again (same restarts and guards; on containers also clears the .env key)
#   PORT=3110  the status port (1024 to 65535); default 3110
# A real run (and UNDO) needs a dietpi-backup snapshot from today and the user's OK. These lines are bash:
#   cat scripts/pi/remote/lib.sh scripts/pi/remote/lib-stack.sh scripts/pi/remote/27-bot-status.sh | ssh foundry-pi 'DRY_RUN=1 bash -s'
#   cat scripts/pi/remote/lib.sh scripts/pi/remote/lib-stack.sh scripts/pi/remote/27-bot-status.sh | ssh foundry-pi 'bash -s'
# A rerun after a cut-off run finishes the job: a service that started before its file changed is restarted, and an UNDO
# rerun restarts a dashboard whose process still carries DASHBOARD_BOT_STATUS_URL (read from /proc/<MainPID>/environ).
# RESTART_UNITS=1 (in front of bash) forces both unit restarts (no effect on containers). A dry run also reports a busy port.
# Tests only: TOOL_ETC, TOOL_DIR, DROPIN_DIR_BASE and PROC_ROOT point at stand-in folders.

dry="${DRY_RUN:-0}"
undo="${UNDO:-0}"
port="${PORT:-3110}"
bot_unit=foundry-ai-tool-discord-bot.service
dash_unit=foundry-ai-tool-dashboard.service
env_file="$TOOL_ETC/discord-bot.env"
dropin_dir="${DROPIN_DIR_BASE:-/etc/systemd/system}/$dash_unit.d"
dropin="$dropin_dir/bot-status.conf"
bot_build="$TOOL_DIR/discord-bot/dist"
dash_build="$TOOL_DIR/app/packages/cogm-dashboard/dist"

need_lib_stack
require_root
use_stack "stage 27 (bot status; it restarts the dashboard)"
stack_env=""
bot_ctr=""
if [ "$STACK" = containers ]; then
  stack_env="$(stack_dir)/.env"
  # The bot is a container only after stage 24 MODE=bot; before that it stays a systemd unit next to the four containers.
  bot_ctr="$(bot_container -a)"
fi
case "$port" in '' | *[!0-9]*) die "PORT must be a number, got '$port'" ;; esac
[ "$port" -ge 1024 ] && [ "$port" -le 65535 ] || die "PORT must be between 1024 and 65535, got $port"
[ "$dry" = 1 ] || require_recent_snapshot

say "checking before anything is written"
[ -f "$env_file" ] || die "$env_file is missing: run stage 8 first"
if [ "$STACK" = containers ]; then
  grep -q 'DASHBOARD_BOT_STATUS_URL' "$(stack_dir)/compose.yml" 2>/dev/null ||
    die "$(stack_dir)/compose.yml does not pass DASHBOARD_BOT_STATUS_URL to the dashboard: deploy the newest release first (stage 5 builds it, stage 24 recreates the containers). Nothing was changed"
  [ -f "$stack_env" ] || die "$stack_env is missing: run stage 23 first (it writes the compose settings). Nothing was changed"
fi
if [ "$undo" != 1 ]; then
  # The bot: a container carries its build in the image (asked inside it), the unit's build is a host folder.
  if [ -n "$bot_ctr" ]; then
    if svc_active discord-bot; then
      svc_exec discord-bot grep -rqF FOUNDRY_AI_BOT_STATUS_PORT dist ||
        die "the bot container's build does not know FOUNDRY_AI_BOT_STATUS_PORT: run stage 5 with a release that has it. Nothing was changed"
    else
      warn "the bot container is not running: whether its build knows the status port was not checked"
    fi
  else
    [ -d "$bot_build" ] && grep -rqF FOUNDRY_AI_BOT_STATUS_PORT "$bot_build" ||
      die "the deployed bot build ($bot_build) does not know FOUNDRY_AI_BOT_STATUS_PORT: run stage 5 with a release that has it, then stage 8"
  fi
  if [ "$STACK" = containers ]; then
    rc=0
    svc_active dashboard || rc=$?
    case "$rc" in
      0) svc_exec dashboard grep -rqF DASHBOARD_BOT_STATUS_URL dist ||
        die "the dashboard container's build does not know DASHBOARD_BOT_STATUS_URL: run stage 5 with a release that has it. Nothing was changed" ;;
      2) die "the Docker daemon does not answer, so the dashboard container cannot be asked. Look at: systemctl status docker. Nothing was changed" ;;
      *) warn "the dashboard container is not running: whether its build knows DASHBOARD_BOT_STATUS_URL was not checked" ;;
    esac
    ok "the deployed builds know the settings"
  else
    [ -d "$dash_build" ] && grep -rqF DASHBOARD_BOT_STATUS_URL "$dash_build" ||
      die "the deployed dashboard build ($dash_build) does not know DASHBOARD_BOT_STATUS_URL: run stage 5 with a release that has it"
    ok "both deployed builds know the settings"
    # systemd lets an EnvironmentFile= value beat the drop-in's Environment=, so a URL already set in one of these files would
    # silently win over what this stage writes. (On containers compose's environment: line wins over the env files instead.)
    for f in "$TOOL_ETC/dashboard.env" "$TOOL_ETC/dashboard-access.env"; do
      if [ -f "$f" ] && grep -qE '^[[:space:]]*DASHBOARD_BOT_STATUS_URL=' "$f"; then
        die "$f already sets DASHBOARD_BOT_STATUS_URL and would override the drop-in: remove that line first (nothing was changed)"
      fi
    done
  fi
fi

want_line="FOUNDRY_AI_BOT_STATUS_PORT=$port"
want_url="http://127.0.0.1:$port/status"
want_dropin="[Service]
# Written by scripts/pi/remote/27-bot-status.sh (edit it there): where the dashboard reads the recorder bot's status.
Environment=DASHBOARD_BOT_STATUS_URL=$want_url"

# The bot's current line, without printing the rest of the file (it holds the token).
cur_line="$(grep -E '^FOUNDRY_AI_BOT_STATUS_PORT=' "$env_file" | tail -n 1 || true)"
say "state before"
echo "    bot env line: ${cur_line:-none}"
if [ "$STACK" = containers ]; then
  cur_url="$(env_file_value "$stack_env" DASHBOARD_BOT_STATUS_URL)"
  dash_what="deploy/pi/.env setting"
  echo "    dashboard setting in $stack_env: ${cur_url:-none}"
  echo "    bot: $([ -n "$bot_ctr" ] && echo "a container" || echo "the systemd unit")"
else
  dash_what="dashboard drop-in"
  echo "    dashboard drop-in: $([ -f "$dropin" ] && echo present || echo none)"
fi

if [ "$undo" = 1 ]; then
  plan_env="remove the line"
  [ -n "$cur_line" ] || plan_env="nothing to do"
  if [ "$STACK" = containers ]; then
    plan_dropin="clear the setting"
    [ -n "$cur_url" ] || plan_dropin="nothing to do"
  else
    plan_dropin="remove the drop-in"
    [ -f "$dropin" ] || plan_dropin="nothing to do"
  fi
else
  plan_env="set $want_line"
  [ "$cur_line" != "$want_line" ] || plan_env="nothing to do"
  if [ "$STACK" = containers ]; then
    plan_dropin="set DASHBOARD_BOT_STATUS_URL=$want_url"
    [ "$cur_url" != "$want_url" ] || plan_dropin="nothing to do"
  else
    plan_dropin="write the drop-in ($want_url)"
    [ ! -f "$dropin" ] || [ "$(cat "$dropin")" != "$want_dropin" ] || plan_dropin="nothing to do"
  fi
fi
say "plan: bot env: $plan_env; $dash_what: $plan_dropin"
if [ "$STACK" = containers ]; then
  # kept in step with .env (stage 23 and MODE=rollback read it): the plan shows that write too
  if [ "$undo" = 1 ]; then
    plan_unit="remove the file"
    [ -f "$dropin" ] || plan_unit="nothing to do"
  else
    plan_unit="write the file ($want_url)"
    [ ! -f "$dropin" ] || [ "$(cat "$dropin")" != "$want_dropin" ] || plan_unit="nothing to do"
  fi
  say "plan: units drop-in $dropin: $plan_unit"
fi
if [ "$STACK" = containers ] && [ -n "$bot_ctr" ]; then
  say "plan: the bot container is not restarted by this stage: afterwards run stage 24 with MODE=bot-restart"
fi

# The port must be free unless the bot already holds it (the bot listens only after a restart, so a changed port is checked
# now). Checked in a dry run too, so the plan does not look fine on a busy port; without ss the check is skipped with a warning.
if [ "$undo" != 1 ] && [ "$plan_env" != "nothing to do" ]; then
  if command -v ss >/dev/null 2>&1; then
    if ss -ltn 2>/dev/null | awk '{print $4}' | grep -Eq "[:.]$port\$"; then
      die "port $port is already in use on this Pi (ss -ltn): pick another with PORT=<n>"
    fi
  else
    warn "ss is not installed: whether port $port is free was not checked"
  fi
fi
if [ "$dry" = 1 ]; then
  say "DRY_RUN=1: nothing changed"
  exit 0
fi

if [ "$plan_env" = "nothing to do" ] && [ "$plan_dropin" = "nothing to do" ] && [ "${plan_unit:-nothing to do}" = "nothing to do" ]; then
  ok "already set; nothing to write (a service that started before the files changed is still restarted below)"
fi
{
  # Both restarts are guarded before the first write: a refusal leaves everything as it was. A rerun after a partial run
  # (files written, restart refused or cut off) still restarts: enable_unit compares each file with the service start.
  require_quiet "restarting the recorder bot and the dashboard for the status endpoint"

  say "the bot's settings file"
  if [ "$plan_env" != "nothing to do" ]; then
    # A sibling temp file, then mv: a dropped connection never leaves the bot without its token. Owner and mode are copied
    # from the old file (root:foundry 0640). Nothing of the file is printed.
    tmp="$(mktemp "$(dirname "$env_file")/.discord-bot.env.XXXXXX")"
    trap 'rm -f "${tmp:?}"' EXIT
    # grep exits 1 when no line is left (fine) and 2 on a read error: only 0 and 1 are accepted. A copy that lost the token
    # line (a cut-off read) is never moved into place.
    grep_rc=0
    grep -vE '^FOUNDRY_AI_BOT_STATUS_PORT=' "$env_file" >"$tmp" || grep_rc=$?
    [ "$grep_rc" -le 1 ] || die "reading $env_file failed (grep exit $grep_rc). Nothing was changed"
    if grep -q '^DISCORD_TOKEN=' "$env_file" && ! grep -q '^DISCORD_TOKEN=' "$tmp"; then
      die "the new copy of $env_file lost its DISCORD_TOKEN line, so it is not used. Nothing was changed"
    fi
    if [ "$undo" != 1 ]; then printf '%s\n' "$want_line" >>"$tmp"; fi
    chown --reference="$env_file" "$tmp"
    chmod --reference="$env_file" "$tmp"
    mv "$tmp" "$env_file"
    trap - EXIT
    mark_changed "$env_file"
    ok "$env_file: $([ "$undo" = 1 ] && echo "status port line removed" || echo "$want_line")"
  else
    ok "$env_file already right"
  fi

  # The drop-in is kept in step on containers too (the unit is disabled there): stage 23 reads it before deploy/pi/.env and
  # stage 24 MODE=rollback brings the unit back, so a stale drop-in would undo an UNDO or a PORT change later.
  [ "$STACK" != containers ] || say "the dashboard setting: deploy/pi/.env is written with the recreate below"
  if [ "$undo" = 1 ]; then
    say "the dashboard drop-in"
    if [ -f "$dropin" ]; then
      rm -f "${dropin:?}"
      rmdir "$dropin_dir" 2>/dev/null || true
      mark_changed "$dropin"
      ok "removed $dropin"
    else
      ok "no drop-in"
    fi
  else
    say "the dashboard drop-in"
    mkdir -p "$dropin_dir"
    write_file "$dropin" 0644 "$want_dropin" || true
  fi

  say "restarts"
  # The bot half, for both stacks: a container is left alone (stage 24 MODE=bot-restart recreates it and checks the login), the
  # unit is restarted by enable_unit when its file or the settings file changed. A stopped bot (no token yet) stays stopped:
  # stage 8 and set-discord-token decide that, not this stage.
  bot_wants="$port"
  [ "$undo" != 1 ] || bot_wants=""
  if [ -n "$bot_ctr" ]; then
    if [ "$(svc_env_value discord-bot FOUNDRY_AI_BOT_STATUS_PORT)" = "$bot_wants" ]; then
      ok "the bot container already runs with this setting"
    else
      warn "the bot runs as a container: it reads $env_file only when it is created. Run stage 24 with MODE=bot-restart (snapshot first, a quiet Pi) to apply it; until then the status endpoint is not up and the Recorder dot stays grey"
    fi
  elif have_systemd; then
    [ "$STACK" = containers ] || systemctl daemon-reload
    if systemctl is-active --quiet "$bot_unit"; then
      enable_unit "$bot_unit" "$env_file"
    else
      warn "$bot_unit is not running (no token yet?): the setting is read when it starts"
    fi
  else
    warn "no systemd here (a test container?): the bot was not restarted"
  fi
  if [ "$STACK" = containers ]; then
    # compose passes the .env key to the dashboard: the key is set (or emptied) and only the dashboard container is recreated, alone,
    # when it does not have the value yet (a restart would not read .env again). An UNDO cut off after the key was cleared still
    # recreates a dashboard that carries the URL: the container itself is asked, not a file.
    dash_wants="$want_url"
    [ "$undo" != 1 ] || dash_wants=""
    stack_env_apply dashboard DASHBOARD_BOT_STATUS_URL "$dash_wants"
  elif have_systemd; then
    if systemctl is-active --quiet "$dash_unit"; then
      # After a cut-off UNDO the drop-in is gone, so no file says the running dashboard still has the old URL: ask the
      # process itself (its environment) and restart it when it still carries the setting.
      dash_stale=0
      if [ "$undo" = 1 ]; then
        dash_pid="$(systemctl show -p MainPID --value "$dash_unit" 2>/dev/null || true)"
        case "$dash_pid" in
          '' | 0 | *[!0-9]*) ;;
          *)
            # captured first, then matched: a `| grep -q` that stops early would SIGPIPE tr and read as "not set"
            dash_env="$(tr '\0' '\n' <"${PROC_ROOT:-/proc}/$dash_pid/environ" 2>/dev/null || true)"
            case "$dash_env" in DASHBOARD_BOT_STATUS_URL=* | *$'\n'DASHBOARD_BOT_STATUS_URL=*) dash_stale=1 ;; esac
            ;;
        esac
      fi
      if [ "$dash_stale" = 1 ]; then
        say "the running dashboard still has DASHBOARD_BOT_STATUS_URL (an earlier UNDO was cut off): restarting it"
        RESTART_UNITS=1 enable_unit "$dash_unit" "$dropin"
      else
        enable_unit "$dash_unit" "$dropin"
      fi
    else
      warn "$dash_unit is not running: the setting is read when it starts"
    fi
  else
    warn "no systemd here (a test container?): files written, nothing restarted"
  fi
}

if [ "$undo" != 1 ]; then
  say "the check: GET $want_url"
  # A bot container answers only after it was created with the port (stage 24 MODE=bot-restart); the unit after its restart above.
  bot_up=0
  bot_hint="journalctl -u $bot_unit -n 20"
  if [ -n "$bot_ctr" ]; then
    bot_hint="$(svc_logs_hint discord-bot)"
    if svc_active discord-bot && [ "$(svc_env_value discord-bot FOUNDRY_AI_BOT_STATUS_PORT)" = "$port" ]; then bot_up=1; fi
  elif have_systemd && systemctl is-active --quiet "$bot_unit"; then
    bot_up=1
  fi
  if [ "$bot_up" = 1 ]; then
    got=""
    for _ in $(seq 1 20); do
      got="$(curl -fs --max-time 3 "$want_url" 2>/dev/null || true)"
      [ -n "$got" ] && break
      sleep 1
    done
    if [ -n "$got" ] && keys="$(printf '%s' "$got" | "$NODE_DIR/bin/node" -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const j=JSON.parse(s);if(!j||typeof j!=="object")process.exit(1);process.stdout.write(Object.keys(j).join(", "))}catch{process.exit(1)}})' 2>/dev/null)"; then
      ok "the bot answers with JSON; keys: $keys"
    else
      die "the bot does not answer JSON on $want_url: $bot_hint (the setting is in place; UNDO=1 removes it)"
    fi
  else
    warn "the bot is not running$([ -n "$bot_ctr" ] && echo " with the new setting (stage 24 MODE=bot-restart)"): the endpoint was not checked"
  fi
  echo "    Recorder dot: open the GM dashboard, health line; with a recording running it should show nothing wrong (grey 'unknown' means the dashboard cannot reach the bot)."
fi

say "stage 27 done: status port $port ($([ "$undo" = 1 ] && echo removed || echo set))"
