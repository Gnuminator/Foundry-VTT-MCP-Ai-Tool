#!/usr/bin/env bash
# Stage 30: the player connector's Pi side (D-136, backlog player-connector-pi). Players call POST https://<player host>/mcp/player
# with their own Cloudflare Access service token; the dashboard maps the token to one Foundry user and serves the read-only player
# tool set. The Cloudflare side (service tokens, Access application, tunnel route, DNS) is made by the PC script
# scripts/pi/player-connector-cloudflare.mjs, which also sends the login table to the Pi as /root/player-connector.json.new (the
# secrets go from Cloudflare straight into that file; no transcript, repo or vault sees them). This stage then:
#   1. checks the table (endpoint, audience, players with a Client ID, a secret and a 16-character Foundry user id, no duplicates;
#      only counts are printed) and installs it as $TOOL_ETC/player-connector.json (foundry:foundry, 0600), then removes the source;
#   2. writes $TOOL_ETC/player-connector.env (root:foundry 0640: FOUNDRY_AI_PLAYER_CONNECTOR=on and the path of the table) and a
#      systemd drop-in on the dashboard and on the bridge that reads it (the bridge reads the file's denyTerms list). The units
#      themselves (stage 5) are not edited. FOUNDRY_AI_PLAYER_CONNECTOR_DEV_USER must not be set anywhere: the stage refuses if it is;
#   3. adds the player host (taken from the table's endpoint) to DASHBOARD_ALLOWED_HOSTS in dashboard-access.env (a copy of the
#      file is kept next to it; set-dashboard-access.sh writes that file whole, so run this stage again after it);
#   4. restarts the bridge and the dashboard only if something they read changed (require_quiet: no players online, no recording);
#   5. checks: the dashboard answers 401 to /mcp/player with no token, 421 for an unlisted name, the units run as $FOUNDRY_USER
#      (the table is 0600 foundry), the ports 31414 to 31416 listen exactly as before the run and the bridge control port answers
#      on loopback. A failed check makes the run end with exit 1 (the install stays in place; CHECK=1 repeats the checks).
#      CHECK=1 has no "before" to compare the ports with: it prints them and fails on the control port check.
# The remote part (backlog remote-player-connector-pi): players who add the table as a Claude custom connector sign in with their email
# through Cloudflare Access Managed OAuth (hostname player-remote). The PC script sends only that part, as
# /root/player-connector.remote.json.new ({appAudience, emailPlayers [{email, userId}], remoteEndpoint}; no secrets); this stage merges
# the three keys into the installed table and leaves the service-token players, endpoint and audience as they are. The table check then
# also needs appAudience (different from audience), lowercase emails and 16-character user ids without duplicates (counts only), and the
# remote host is added to DASHBOARD_ALLOWED_HOSTS next to the player host.
# A new players table sent alone keeps the installed remote part. The check on the remote host (401 with no login) does not prove the
# email login: an older dashboard build answers 401 there too, so deploy only after the dashboard with the app login is on the Pi.
# It changes no port, no firewall, no tunnel setting and no GM connector. The tunnel route lives in Cloudflare (remotely managed).
#
# On a Pi that runs the stack as containers (D-142, D-153; use_stack in lib-stack.sh finds out) the same table, env file and allowed hosts
# apply, but the services read them differently, so the stage does this instead of the drop-ins and restarts:
#   - deploy/pi/compose.yml gives the bridge and the dashboard $TOOL_ETC/player-connector.env as an optional env_file; the stage
#     refuses (nothing changed) while the deployed compose.yml does not have that line: deploy the newest release first;
#   - the containers do not mount /etc, so the table is also copied to $TOOL_DATA/player-connector/player-connector.json (foundry,
#     0600, in a 0700 folder; the data folder is mounted at the same path in both) and the env file points there. The table in $TOOL_ETC
#     stays the one that matters: a stage 30 run on units (after stage 24 MODE=rollback) points the env file back at it;
#   - the environment: line of the dashboard in compose.yml wins over dashboard-access.env, so the allowed hosts go into deploy/pi/.env
#     too (stack_env_set DASHBOARD_ALLOWED_HOSTS). Stage 23 keeps the hosts already in that line;
#   - only the bridge and the dashboard container are recreated (a restart does not read an env file again), alone, on a quiet Pi.
#
# Modes (environment, before bash):
#   DRY_RUN=1  print what a real run would do; changes nothing, needs no snapshot
#   CHECK=1    read-only: the same checks on what is installed; exit 1 when one fails
#   UNDO=1     remove the drop-ins and the env file, take the player hosts out of the allowed hosts, restart; the table is kept (secrets)
# A real run (and UNDO) needs a dietpi-backup snapshot from today and the user's OK. The PC script must have sent the table first.
#   cat scripts/pi/remote/lib.sh scripts/pi/remote/lib-stack.sh scripts/pi/remote/30-player-connector.sh | ssh foundry-pi 'DRY_RUN=1 bash -s'
#   cat scripts/pi/remote/lib.sh scripts/pi/remote/lib-stack.sh scripts/pi/remote/30-player-connector.sh | ssh foundry-pi 'bash -s'
#   cat scripts/pi/remote/lib.sh scripts/pi/remote/lib-stack.sh scripts/pi/remote/30-player-connector.sh | ssh foundry-pi 'CHECK=1 bash -s'
# Tests only: SRC_FILE, REMOTE_SRC_FILE and UNIT_DIR (TOOL_ETC and NODE_DIR are set by lib.sh, so they are not overrides).

dry="${DRY_RUN:-0}"
check="${CHECK:-0}"
undo="${UNDO:-0}"
src="${SRC_FILE:-/root/player-connector.json.new}"
unit_dir="${UNIT_DIR:-/etc/systemd/system}"
remote_src="${REMOTE_SRC_FILE:-/root/player-connector.remote.json.new}"
cfg="$TOOL_ETC/player-connector.json"
envf="$TOOL_ETC/player-connector.env"
access="$TOOL_ETC/dashboard-access.env"
# The hosts this stage ever put into DASHBOARD_ALLOWED_HOSTS (names only, one per line), so UNDO also takes out a host an earlier
# table had (a --remote-host that changed since).
hosts_rec="$TOOL_ETC/player-connector.hosts"
dash_base=http://127.0.0.1:3000
dash_unit=foundry-ai-tool-dashboard.service
bridge_unit=foundry-ai-tool-bridge.service
node="$NODE_DIR/bin/node"
dropin_name=player-connector.conf
fails=0
# A check of the real run that failed: counted, shown as a warning, and the run ends with exit 1 after the last check.
bad() { warn "$*"; fails=$((fails + 1)); }

need_lib_stack
require_root
use_stack "stage 30 (player connector; it restarts the bridge and the dashboard)"
# The table the services read: on units the installed one, in containers its copy under the data folder (the containers mount that
# folder, not /etc).
run_dir="$TOOL_DATA/player-connector"
if [ "$STACK" = containers ]; then cfg_run="$run_dir/player-connector.json"; else cfg_run="$cfg"; fi
stack_env="$(stack_dir)/.env"
modes=0
for m in "$dry" "$check" "$undo"; do [ "$m" = 1 ] && modes=$((modes + 1)); done
[ "$modes" -le 1 ] || die "use one of DRY_RUN=1, CHECK=1 and UNDO=1, not several"
if [ "$dry" != 1 ] && [ "$check" != 1 ]; then require_recent_snapshot; fi
[ -x "$node" ] || die "Node is missing: run stage 2 first"
[ -d "$TOOL_ETC" ] || die "$TOOL_ETC is missing: run stage 1 first"
if [ "$STACK" = containers ]; then
  grep -q 'player-connector\.env' "$(stack_dir)/compose.yml" 2>/dev/null || die "$(stack_dir)/compose.yml does not read player-connector.env: deploy the newest release first (stage 5 builds it, stage 24 recreates the containers). Nothing was changed"
  [ -f "$stack_env" ] || die "$stack_env is missing: run stage 23 first (it writes the compose settings). Nothing was changed"
  # The containers run as FOUNDRY_UID and the table is readable by $FOUNDRY_USER only: the two must be the same user.
  [ "$(env_file_value "$stack_env" FOUNDRY_UID)" = "$(id -u "$FOUNDRY_USER")" ] || die "FOUNDRY_UID in $stack_env is not the id of $FOUNDRY_USER: the containers could not read the table. Nothing was changed"
else
  for u in "$dash_unit" "$bridge_unit"; do
    [ -f "$unit_dir/$u" ] || die "$unit_dir/$u is missing: run stage 5 first"
    grep -q "^User=$FOUNDRY_USER\$" "$unit_dir/$u" || die "$u does not run as $FOUNDRY_USER: the table is readable by $FOUNDRY_USER only, so stop here. Nothing was changed"
  done
fi

# Prints "<endpoint host> <player count> <remote host or -> <email player count>" for a table, or exits 1 with the reason on stderr
# (never a value from the file).
table_summary() {
  "$node" -e '
    const fs = require("fs");
    let t;
    try { t = JSON.parse(fs.readFileSync(process.argv[1], "utf8")); } catch { console.error("not valid JSON"); process.exit(1); }
    const bad = m => { console.error(m); process.exit(1); };
    let u;
    try { u = new URL(String(t.endpoint)); } catch { bad("endpoint is not a URL"); }
    if (u.protocol !== "https:") bad("endpoint must be https");
    if (u.pathname !== "/mcp/player") bad("endpoint path must be /mcp/player");
    if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(u.hostname)) bad("endpoint host is not a plain name");
    const aud = (Array.isArray(t.audience) ? t.audience : [t.audience]).map(a => String(a ?? "").trim()).filter(Boolean);
    if (aud.length === 0 || aud.some(a => !/^[A-Za-z0-9]{32,128}$/.test(a))) bad("audience must be the Access application AUD tag(s)");
    if (!Array.isArray(t.players) || t.players.length === 0) bad("no players");
    const ids = new Set(), users = new Set();
    for (const p of t.players) {
      const c = String(p?.clientId ?? "").trim(), s = String(p?.clientSecret ?? "").trim(), x = String(p?.userId ?? "").trim();
      if (!c || !s) bad("a player has no clientId or clientSecret");
      if (!/^[A-Za-z0-9]{16}$/.test(x)) bad("a player has no 16-character Foundry userId");
      if (ids.has(c)) bad("a clientId appears twice");
      if (users.has(x)) bad("a userId appears twice");
      ids.add(c); users.add(x);
    }
    const hasRemote = ["appAudience", "emailPlayers", "remoteEndpoint"].some(k => t[k] !== undefined && t[k] !== null);
    let remoteHost = "-", emailCount = 0;
    if (hasRemote) {
      let r;
      try { r = new URL(String(t.remoteEndpoint)); } catch { bad("remoteEndpoint is not a URL"); }
      if (r.protocol !== "https:") bad("remoteEndpoint must be https");
      if (r.pathname !== "/mcp/player") bad("remoteEndpoint path must be /mcp/player");
      if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(r.hostname)) bad("remoteEndpoint host is not a plain name");
      const app = (Array.isArray(t.appAudience) ? t.appAudience : [t.appAudience]).map(a => String(a ?? "").trim()).filter(Boolean);
      if (app.length === 0 || app.some(a => !/^[A-Za-z0-9]{32,128}$/.test(a))) bad("appAudience must be the Access application AUD tag(s)");
      if (app.some(a => aud.includes(a))) bad("appAudience must differ from audience");
      if (!Array.isArray(t.emailPlayers) || t.emailPlayers.length === 0) bad("no emailPlayers");
      const emails = new Set(), eusers = new Set();
      for (const p of t.emailPlayers) {
        const e = String(p?.email ?? ""), x = String(p?.userId ?? "").trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) || e !== e.trim().toLowerCase()) bad("an emailPlayers entry has no lowercase email");
        if (!/^[A-Za-z0-9]{16}$/.test(x)) bad("an emailPlayers entry has no 16-character Foundry userId");
        if (emails.has(e)) bad("an email appears twice");
        if (eusers.has(x)) bad("an emailPlayers userId appears twice");
        emails.add(e); eusers.add(x);
      }
      remoteHost = r.hostname;
      emailCount = t.emailPlayers.length;
    }
    process.stdout.write(u.hostname + " " + t.players.length + " " + remoteHost + " " + emailCount);
  ' "$1"
}

# Prints the remote file merged over the table "$1" (or over {} when it has no table) as JSON: only the three remote keys are taken from
# the remote file; everything else of the table stays. Exits 1 with a reason on stderr (never a value).
merge_remote() {
  "$node" -e '
    const fs = require("fs");
    const read = f => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { console.error("not valid JSON: " + f); process.exit(1); } };
    const base = process.argv[1] ? read(process.argv[1]) : {};
    const rem = read(process.argv[2]);
    if (!rem || typeof rem !== "object" || Array.isArray(rem)) { console.error("remote file is not an object"); process.exit(1); }
    for (const k of ["appAudience", "emailPlayers", "remoteEndpoint"]) {
      if (rem[k] === undefined) { console.error("remote file lacks " + k); process.exit(1); }
      base[k] = rem[k];
    }
    process.stdout.write(JSON.stringify(base, null, 2) + "\n");
  ' "$1" "$2"
}

# Field N (1 host, 2 players, 3 remote host or -, 4 email players) of a table_summary line.
sum_field() { printf '%s' "$1" | cut -d' ' -f"$2"; }
# The hosts a table needs in DASHBOARD_ALLOWED_HOSTS, one per line: the player host and the remote host when there is one.
table_hosts() { sum_field "$1" 1; echo; [ "$(sum_field "$1" 3)" = "-" ] || { sum_field "$1" 3; echo; }; }

# A key with a value in an env file, by name only.
has_key() { grep -qE "^[[:space:]]*$2=[^[:space:]]" "$1" 2>/dev/null; }

# The ports of the GM connectors, as the listening sockets show them (sorted, one line).
ports_line() { ss -ltnH 2>/dev/null | awk '{print $4}' | grep -E ':3141[456]$' | sort | tr '\n' ' ' || true; }

# The hosts of the installed table (else of the source), one per line: the player host and the remote host.
player_hosts() {
  local f="$cfg" s
  [ -f "$f" ] || f="$src"
  s="$(table_summary "$f")" || return 1
  table_hosts "$s"
}

# No DEV_USER anywhere the services read (env files, units, drop-ins): it would let any loopback call act as a player.
refuse_dev_user() {
  local hits
  hits="$(grep -rlE 'FOUNDRY_AI_PLAYER_CONNECTOR_DEV_USER' "$TOOL_ETC" "$unit_dir"/foundry-ai-tool-*.service "$unit_dir"/foundry-ai-tool-*.service.d 2>/dev/null || true)"
  [ -z "$hits" ] || die "FOUNDRY_AI_PLAYER_CONNECTOR_DEV_USER is set in: $hits. It is for local development only; remove it. Nothing was changed"
}

host_in_list() { # $1 comma list, $2 host
  case ",$1," in *",$2,"*) return 0 ;; esac
  return 1
}

# 0 when the running unit still holds the connector settings or has a unit file change it has not loaded (an UNDO cut off after the
# drop-in was removed: a rerun finds nothing to remove, but the service still runs on the old settings). Read-only.
unit_runs_old_settings() {
  local u="$1" pid
  have_systemd || return 1
  systemctl is-active --quiet "$u" 2>/dev/null || return 1
  [ "$(systemctl show -p NeedDaemonReload --value "$u" 2>/dev/null || true)" = yes ] && return 0
  pid="$(systemctl show -p MainPID --value "$u" 2>/dev/null || true)"
  case "$pid" in "" | 0 | *[!0-9]*) return 1 ;; esac
  [ -r "/proc/$pid/environ" ] && tr '\0' '\n' <"/proc/$pid/environ" 2>/dev/null | grep -q '^FOUNDRY_AI_PLAYER_CONNECTOR='
}

# Services (bridge, dashboard) and the checks: units need systemd, containers need the Docker daemon (svc_active answers 2 then).
have_services() { [ "$STACK" = containers ] || have_systemd; }

# Containers: the allowed hosts the dashboard container gets are the access file's list (the GM hosts, the player hosts) plus what
# deploy/pi/.env has (stage 23 wrote the tailnet name). $1: the access file's list with the player hosts already in it.
stack_hosts() {
  local list="$1" h
  for h in $(env_file_value "$stack_env" DASHBOARD_ALLOWED_HOSTS | tr ',' ' '); do
    host_in_list "$list" "$h" || list="${list:+$list,}$h"
  done
  printf '%s' "$list"
}

# Containers: 0 when the SVC container does not have what a finished run leaves (the switch, the table path, for the dashboard also
# the allowed hosts $2); a stopped or missing container has nothing, so it counts as stale.
live_stale() {
  [ "$(svc_env_value "$1" FOUNDRY_AI_PLAYER_CONNECTOR)" = on ] || return 0
  [ "$(svc_env_value "$1" FOUNDRY_AI_PLAYER_CONNECTOR_CONFIG)" = "$cfg_run" ] || return 0
  if [ "$1" = dashboard ]; then [ "$(svc_env_value dashboard DASHBOARD_ALLOWED_HOSTS)" = "$2" ] || return 0; fi
  return 1
}
# Containers: 0 when the SVC container still has the switch.
live_has_switch() { [ -n "$(svc_env_value "$1" FOUNDRY_AI_PLAYER_CONNECTOR)" ]; }

# Containers: ask require_quiet when a bridge or dashboard container runs (or its state is unknown); with neither running nobody
# is restarted.
quiet_if_stack_running() {
  local s rc
  for s in dashboard bridge; do
    rc=0
    svc_active "$s" || rc=$?
    if [ "$rc" != 1 ]; then
      require_quiet "$1"
      return 0
    fi
  done
}

# Containers: the table's copy in the data folder, installed like the table (temp file, rename, foundry 0600).
sync_run_copy() {
  [ "$STACK" = containers ] || return 0
  [ ! -L "$run_dir" ] || die "$run_dir is a link: refused"
  install -d -m 0700 -o "$FOUNDRY_USER" -g "$FOUNDRY_USER" "$run_dir"
  if [ -f "$cfg_run" ] && cmp -s "$cfg" "$cfg_run"; then
    ok "$cfg_run unchanged"
  else
    # The copy is made by the foundry user itself (foundry_copy_file: temp file, rename; $cfg is foundry 0600, cp -a keeps the
    # mode), so nothing root-owned ever lands in the foundry-owned folder.
    foundry_copy_file "$cfg" "$cfg_run" || die "could not copy the table to $cfg_run"
    mark_changed "$cfg_run"
    ok "$cfg_run installed (the containers' copy, foundry, 0600)"
  fi
}

dropin_body="[Service]
EnvironmentFile=-$envf"
env_body="# Written by scripts/pi/remote/30-player-connector.sh (the player connector, D-136). Read by the bridge and the dashboard.
FOUNDRY_AI_PLAYER_CONNECTOR=on
FOUNDRY_AI_PLAYER_CONNECTOR_CONFIG=$cfg_run"

# ---- CHECK -------------------------------------------------------------------------------------------------
if [ "$check" = 1 ]; then
  say "check: the player connector on this Pi (read-only)"
  refuse_dev_user
  [ -f "$cfg" ] || die "$cfg is missing: run this stage first"
  summary="$(table_summary "$cfg")" || die "the installed table is not valid (see above)"
  host="$(sum_field "$summary" 1)"
  rhost="$(sum_field "$summary" 3)"
  ok "table: host $host, $(sum_field "$summary" 2) players (names, ids and secrets are not shown)"
  if [ "$rhost" = "-" ]; then warn "no remote part in the table (appAudience, emailPlayers, remoteEndpoint): the email sign-in is off"; else ok "remote part: host $rhost, $(sum_field "$summary" 4) email players (emails are not shown)"; fi
  mode="$(stat -c '%a %U' "$cfg")"
  [ "$mode" = "600 $FOUNDRY_USER" ] && ok "$cfg is 0600 $FOUNDRY_USER" || die "$cfg is '$mode', expected '600 $FOUNDRY_USER'"
  [ "$(cat "$envf" 2>/dev/null)" = "$env_body" ] && ok "$envf as expected" || die "$envf is missing or differs"
  hosts="$(sed -n 's/^DASHBOARD_ALLOWED_HOSTS=//p' "$access" 2>/dev/null | tail -n 1)"
  for h in $(table_hosts "$summary"); do
    host_in_list "$hosts" "$h" && ok "$h is in DASHBOARD_ALLOWED_HOSTS" || die "$h is not in DASHBOARD_ALLOWED_HOSTS ($access)"
  done
  if [ "$STACK" = containers ]; then
    mode="$(stat -c '%a %U' "$cfg_run" 2>/dev/null || true)"
    [ "$mode" = "600 $FOUNDRY_USER" ] && ok "$cfg_run is 0600 $FOUNDRY_USER" || die "$cfg_run is '$mode' (or missing), expected '600 $FOUNDRY_USER': run this stage again"
    cmp -s "$cfg" "$cfg_run" && ok "$cfg_run is the same table as $cfg" || die "$cfg_run differs from $cfg: run this stage again"
    chost="$(env_file_value "$stack_env" DASHBOARD_ALLOWED_HOSTS)"
    for h in $(table_hosts "$summary"); do
      host_in_list "$chost" "$h" && ok "$h is in DASHBOARD_ALLOWED_HOSTS of $stack_env" || die "$h is not in DASHBOARD_ALLOWED_HOSTS of $stack_env (the dashboard container gets that one): run this stage again"
    done
  else
    for u in "$dash_unit" "$bridge_unit"; do
      [ "$(cat "$unit_dir/$u.d/$dropin_name" 2>/dev/null)" = "$dropin_body" ] && ok "$u drop-in as expected" || die "$u has no player-connector drop-in"
    done
  fi
  if have_services; then
    for s in dashboard bridge; do svc_active "$s" && ok "$s is running" || die "$s is not running"; done
    if [ "$STACK" = containers ]; then
      for s in dashboard bridge; do
        live_stale "$s" "$chost" && die "the running $s container does not have the connector settings (switch, table path, allowed hosts): run this stage again, it recreates the container"
        ok "the $s container has the connector settings"
      done
      svc_exec dashboard test -r "$cfg_run" && ok "the dashboard container can read the table" || die "the dashboard container cannot read $cfg_run"
      svc_exec bridge test -r "$cfg_run" && ok "the bridge container can read the table" || die "the bridge container cannot read $cfg_run"
    fi
    code="$(curl -s -o /dev/null -w '%{http_code}' -X POST -H "Host: $host" -H 'content-type: application/json' -d '{}' $dash_base/mcp/player || true)"
    [ "$code" = 401 ] && ok "/mcp/player with no token: 401" || die "/mcp/player with no token gave '$code', expected 401"
    if [ "$rhost" != "-" ]; then
      code="$(curl -s -o /dev/null -w '%{http_code}' -X POST -H "Host: $rhost" -H 'content-type: application/json' -d '{}' $dash_base/mcp/player || true)"
      [ "$code" = 401 ] && ok "/mcp/player on $rhost with no login: 401" || die "/mcp/player on $rhost with no login gave '$code', expected 401"
    fi
    code="$(curl -s -o /dev/null -w '%{http_code}' -H 'Host: not-listed.example' $dash_base/ || true)"
    [ "$code" = 421 ] && ok "an unlisted name: 421" || die "an unlisted name gave '$code', expected 421"
    ok "ports 31414 to 31416 listening: $(ports_line)"
    cp_rc=0
    control_port_check 31414 || cp_rc=$?
    [ "$cp_rc" = 0 ] && ok "the bridge control port answers on loopback" || die "the bridge control port 31414 check returned $cp_rc (1 = no answer, 2 = a listener beyond loopback and the tailnet)"
  else
    warn "no systemd here (a test container?): the service checks are skipped"
  fi
  say "stage 30 check: ok"
  exit 0
fi

# ---- UNDO --------------------------------------------------------------------------------------------------
if [ "$undo" = 1 ]; then
  say "undo: the player connector off"
  tohosts=""
  [ ! -f "$cfg" ] || tohosts="$(player_hosts 2>/dev/null || true)"
  [ ! -f "$hosts_rec" ] || tohosts="$tohosts $(cat "$hosts_rec" 2>/dev/null || true)"
  hosts=""
  [ ! -f "$access" ] || hosts="$(sed -n 's/^DASHBOARD_ALLOWED_HOSTS=//p' "$access" | tail -n 1)"
  chosts=""
  [ "$STACK" != containers ] || chosts="$(env_file_value "$stack_env" DASHBOARD_ALLOWED_HOSTS)"
  # Only what is really there is undone, and only a service whose own input changes is restarted (a restart drops the GM link).
  restart_dash=0
  restart_bridge=0
  if [ -f "$envf" ]; then restart_dash=1 restart_bridge=1; fi
  [ ! -f "$unit_dir/$dash_unit.d/$dropin_name" ] || restart_dash=1
  [ ! -f "$unit_dir/$bridge_unit.d/$dropin_name" ] || restart_bridge=1
  if [ "$STACK" = containers ]; then
    # a container made while the switch was on keeps it until it is recreated, whatever the files say now
    if live_has_switch dashboard; then restart_dash=1; fi
    if live_has_switch bridge; then restart_bridge=1; fi
  else
    if unit_runs_old_settings "$dash_unit"; then restart_dash=1; fi
    if unit_runs_old_settings "$bridge_unit"; then restart_bridge=1; fi
  fi
  undo_host=0
  undo_chost=0
  for h in $tohosts; do
    if host_in_list "$hosts" "$h"; then undo_host=1 restart_dash=1; fi
    if host_in_list "$chosts" "$h"; then undo_chost=1 restart_dash=1; fi
  done
  if [ "$STACK" = containers ]; then
    if [ "$restart_dash" = 1 ] || [ "$restart_bridge" = 1 ]; then quiet_if_stack_running "undoing the player connector (recreating the dashboard and the bridge containers)"; fi
  else
    if [ "$restart_dash" = 1 ]; then require_quiet_if_active "$dash_unit" "undoing the player connector (restarting the dashboard)"; fi
    if [ "$restart_bridge" = 1 ]; then require_quiet_if_active "$bridge_unit" "undoing the player connector (restarting the bridge)"; fi
  fi
  # a drop-in left from before the cutover goes too: a rollback to units must not bring the setting back
  for u in "$dash_unit" "$bridge_unit"; do
    rm -f "${unit_dir:?}/$u.d/$dropin_name"
    rmdir "${unit_dir:?}/$u.d" 2>/dev/null || true
  done
  [ "$restart_dash" = 0 ] || mark_changed "$unit_dir/$dash_unit"
  [ "$restart_bridge" = 0 ] || mark_changed "$unit_dir/$bridge_unit"
  rm -f "${envf:?}"
  if [ "$STACK" = containers ]; then
    rm -f "${cfg_run:?}"
    rmdir "${run_dir:?}" 2>/dev/null || true
  fi
  # $1 a comma list: the list without the hosts of $tohosts. Plain string work (no sed pattern), so the dots of the host are not
  # wildcards; a recorded host that is not in the list is simply not found.
  without_player_hosts() {
    local new=",$1," h
    for h in $tohosts; do
      while [ "${new#*",$h,"}" != "$new" ]; do new="${new%%",$h,"*},${new#*",$h,"}"; done
    done
    new="${new#,}"
    printf '%s' "${new%,}"
  }
  if [ "$undo_host" = 1 ]; then
    new="$(without_player_hosts "$hosts")"
    tmp="$(mktemp "$TOOL_ETC/.dashboard-access.env.XXXXXX")"
    trap 'rm -f "${tmp:?}"' EXIT
    awk -v v="$new" '/^DASHBOARD_ALLOWED_HOSTS=/ { print "DASHBOARD_ALLOWED_HOSTS=" v; next } { print }' "$access" >"$tmp"
    chown --reference="$access" "$tmp"
    chmod --reference="$access" "$tmp"
    mv "$tmp" "$access"
    trap - EXIT
    mark_changed "$access"
    ok "the player hosts taken out of DASHBOARD_ALLOWED_HOSTS"
  fi
  if [ "$undo_chost" = 1 ]; then
    stack_env_set DASHBOARD_ALLOWED_HOSTS "$(without_player_hosts "$chosts")" || true
    ok "the player hosts taken out of DASHBOARD_ALLOWED_HOSTS of $stack_env"
  fi
  rm -f "${hosts_rec:?}"
  warn "$cfg is kept (it holds the players' secrets); delete it by hand when the connector is retired"
  if [ "$STACK" = containers ]; then
    # the files are gone, so nothing is newer than the container: name what must be recreated (file_changed answers for a marked name)
    [ "$restart_bridge" = 0 ] || mark_changed "stale:bridge"
    [ "$restart_dash" = 0 ] || mark_changed "stale:dashboard"
    svc_up_or_enable bridge "stale:bridge"
    svc_up_or_enable dashboard "stale:dashboard"
    for s in bridge dashboard; do
      ! live_has_switch "$s" || die "the $s container still has FOUNDRY_AI_PLAYER_CONNECTOR after the undo: see $(svc_logs_hint "$s")"
    done
    ok "the bridge and the dashboard containers run without the player connector"
  else
    enable_unit "$bridge_unit"
    enable_unit "$dash_unit" "$access"
  fi
  say "stage 30 undo done"
  exit 0
fi

# ---- the table ---------------------------------------------------------------------------------------------
say "the login table"
refuse_dev_user
use_src=0
newtab="$cfg"
cand="$(mktemp "$TOOL_ETC/.player-connector.cand.XXXXXX")"
trap 'rm -f "${cand:?}"' EXIT
if [ -f "$remote_src" ]; then
  # The remote part is merged over the new table when one was sent, else over the installed one; the players stay as they are.
  base=""
  if [ -f "$src" ]; then base="$src"; elif [ -f "$cfg" ]; then base="$cfg"; fi
  [ -n "$base" ] || die "no table to add the remote part to: neither $src nor $cfg exists. Run scripts/pi/player-connector-cloudflare.mjs for the players first. Nothing was changed"
  merge_remote "$base" "$remote_src" >"$cand" || die "$remote_src could not be merged (see above). Nothing was changed"
  summary="$(table_summary "$cand")" || die "the table with the remote part is not valid (see above). Nothing was changed"
  use_src=1
  newtab="$cand"
  ok "the remote part of $remote_src is merged over ${base}"
elif [ -f "$src" ]; then
  use_src=1
  newtab="$src"
  summary="$(table_summary "$src")" || die "$src is not a valid table (see above). Nothing was changed"
  # A new players table has no remote part: keep the installed one (the table's three remote keys are read from the installed file).
  if [ "$(sum_field "$summary" 3)" = "-" ] && [ -f "$cfg" ]; then
    old_summary="$(table_summary "$cfg" 2>/dev/null || true)"
    if [ -n "$old_summary" ] && [ "$(sum_field "$old_summary" 3)" != "-" ]; then
      merge_remote "$src" "$cfg" >"$cand" || die "the installed remote part could not be carried over (see above). Nothing was changed"
      summary="$(table_summary "$cand")" || die "the table with the installed remote part is not valid (see above). Nothing was changed"
      newtab="$cand"
      ok "the installed remote part is kept"
    fi
  fi
elif [ -f "$cfg" ]; then
  summary="$(table_summary "$cfg")" || die "$cfg is not a valid table (see above). Nothing was changed"
  ok "no new table at $src; the installed one is kept"
else
  die "no table: neither $src nor $cfg exists. Run scripts/pi/player-connector-cloudflare.mjs on the PC first (it sends the table here). Nothing was changed"
fi
host="$(sum_field "$summary" 1)"
rhost="$(sum_field "$summary" 3)"
ok "table: host $host, $(sum_field "$summary" 2) players (names, ids and secrets are not shown)"
if [ "$rhost" = "-" ]; then ok "no remote part (email sign-in off)"; else ok "remote part: host $rhost, $(sum_field "$summary" 4) email players (emails are not shown)"; fi
if [ -f "$access" ]; then
  has_key "$access" CF_ACCESS_TEAM_DOMAIN || die "$access has no CF_ACCESS_TEAM_DOMAIN: run set-dashboard-access.sh first (the player login is checked against the same team). Nothing was changed"
else
  die "$access is missing: run set-dashboard-access.sh first. Nothing was changed"
fi
# Without the line the dashboard falls back to the unit's own list (the tailnet name); writing a line with only the player host would
# lock the GM out of the dashboard, so stop and let the user look.
grep -q '^DASHBOARD_ALLOWED_HOSTS=[^[:space:]]' "$access" || die "$access has no DASHBOARD_ALLOWED_HOSTS line with a value: run set-dashboard-access.sh (it writes the GM hosts) and then this stage. Nothing was changed"
cur_hosts="$(sed -n 's/^DASHBOARD_ALLOWED_HOSTS=//p' "$access" | tail -n 1)"
[ -n "$cur_hosts" ] || die "$access: the last DASHBOARD_ALLOWED_HOSTS line is empty: run set-dashboard-access.sh. Nothing was changed"
new_hosts="$cur_hosts"
for h in $(table_hosts "$summary"); do
  host_in_list "$new_hosts" "$h" || new_hosts="${new_hosts:+$new_hosts,}$h"
done

c_hosts=""
[ "$STACK" != containers ] || c_hosts="$(stack_hosts "$new_hosts")"

if [ "$dry" = 1 ]; then
  say "dry run: nothing is changed. A real run would:"
  if [ "$use_src" = 1 ]; then ok "install the new table as $cfg (foundry, 0600) and remove $src and $remote_src"; else ok "keep the installed $cfg"; fi
  ok "write $envf (root:$FOUNDRY_USER 0640): the switch on, the table path"
  if [ "$STACK" = containers ]; then
    ok "copy the table to $cfg_run (foundry, 0600): the containers mount the data folder, not /etc"
    ok "DASHBOARD_ALLOWED_HOSTS: $cur_hosts -> $new_hosts (the access file), and $(env_file_value "$stack_env" DASHBOARD_ALLOWED_HOSTS) -> $c_hosts ($stack_env, the one the dashboard container gets)"
    ok "recreate the bridge and the dashboard container, alone, if something they read changed (refused while players are online or a recording runs)"
  else
    ok "write a drop-in $dropin_name on $dash_unit and on $bridge_unit"
    ok "DASHBOARD_ALLOWED_HOSTS: $cur_hosts -> $new_hosts"
    ok "restart the bridge and the dashboard if something they read changed (refused while players are online or a recording runs)"
  fi
  ok "ports 31414 to 31416 now: $(ports_line)"
  exit 0
fi

# A restart is coming when anything the services read will change: ask now, before the first write, so a refusal leaves everything as it
# was (a rerun after it then installs the table again).
will_change=0
if [ "$use_src" = 1 ]; then
  if [ -f "$cfg" ] && cmp -s "$newtab" "$cfg"; then :; else will_change=1; fi
fi
[ "$(cat "$envf" 2>/dev/null)" = "$env_body" ] || will_change=1
[ "$new_hosts" = "$cur_hosts" ] || will_change=1
if [ "$STACK" = containers ]; then
  # the copy, deploy/pi/.env and the live containers (a container made before compose.yml read the env file has nothing yet)
  { [ -f "$cfg_run" ] && cmp -s "$newtab" "$cfg_run"; } || will_change=1
  [ "$(env_file_value "$stack_env" DASHBOARD_ALLOWED_HOSTS)" = "$c_hosts" ] || will_change=1
  if live_stale bridge; then will_change=1; fi
  if live_stale dashboard "$c_hosts"; then will_change=1; fi
  if [ "$will_change" = 1 ]; then quiet_if_stack_running "recreating the dashboard and the bridge containers for the player connector"; fi
else
  for u in "$dash_unit" "$bridge_unit"; do
    [ "$(cat "$unit_dir/$u.d/$dropin_name" 2>/dev/null)" = "$dropin_body" ] || will_change=1
  done
  if [ "$will_change" = 1 ]; then
    require_quiet_if_active "$dash_unit" "restarting the dashboard for the player connector"
    require_quiet_if_active "$bridge_unit" "restarting the bridge for the player connector"
  fi
fi

ports_before="$(ports_line)"

# Remember every host this stage puts into DASHBOARD_ALLOWED_HOSTS: the record before, the hosts of the table installed now
# (an earlier install made before the record existed), and the hosts of the table coming in. It is written first, so it always
# covers at least what the files below hold, and through a temp file so a cut-off run leaves the old record whole.
rec_hosts="$(cat "$hosts_rec" 2>/dev/null || true)"
rec_old=""
if [ -f "$cfg" ]; then rec_old="$(table_hosts "$(table_summary "$cfg" 2>/dev/null || true)" 2>/dev/null || true)"; fi
for h in $rec_old $(table_hosts "$summary"); do
  case " $(printf '%s' "$rec_hosts" | tr '\n' ' ') " in *" $h "*) ;; *) rec_hosts="${rec_hosts:+$rec_hosts
}$h" ;; esac
done
if [ "$(cat "$hosts_rec" 2>/dev/null || true)" != "$rec_hosts" ]; then
  tmp="$(mktemp "$TOOL_ETC/.player-connector.hosts.XXXXXX")"
  trap 'rm -f "${tmp:?}" "${cand:?}"' EXIT
  printf '%s\n' "$rec_hosts" >"$tmp"
  chmod 0644 "$tmp"
  mv "$tmp" "$hosts_rec"
  trap 'rm -f "${cand:?}"' EXIT
  ok "$hosts_rec: the player hosts this stage has installed"
fi

if [ "$use_src" = 1 ]; then
  tmp="$(mktemp "$TOOL_ETC/.player-connector.json.XXXXXX")"
  trap 'rm -f "${tmp:?}" "${cand:?}"' EXIT
  cat "$newtab" >"$tmp"
  chown "$FOUNDRY_USER:$FOUNDRY_USER" "$tmp"
  chmod 0600 "$tmp"
  if [ -f "$cfg" ] && cmp -s "$tmp" "$cfg"; then
    rm -f "${tmp:?}"
    ok "$cfg unchanged"
  else
    mv "$tmp" "$cfg"
    mark_changed "$cfg"
    ok "$cfg installed (foundry, 0600)"
  fi
  rm -f "${src:?}" "${remote_src:?}"
  ok "$src and $remote_src removed"
fi
rm -f "${cand:?}"
trap - EXIT
chown "$FOUNDRY_USER:$FOUNDRY_USER" "$cfg"
chmod 0600 "$cfg"
sync_run_copy

say "settings and drop-ins"
write_file "$envf" 0640 "$env_body" || true
chown "root:$FOUNDRY_USER" "$envf"
if [ "$STACK" = containers ]; then
  # no drop-ins: the containers read $envf through compose.yml. One left from before the cutover stays out of the way (it is
  # not read here; UNDO removes it, and stage 30 on units writes it again).
  :
else
  for u in "$dash_unit" "$bridge_unit"; do
    install -d -m 0755 "$unit_dir/$u.d"
    if write_file "$unit_dir/$u.d/$dropin_name" 0644 "$dropin_body"; then mark_changed "$unit_dir/$u"; fi
  done
fi

if [ "$new_hosts" != "$cur_hosts" ]; then
  cp -p "$access" "$access.before-player-connector"
  tmp="$(mktemp "$TOOL_ETC/.dashboard-access.env.XXXXXX")"
  trap 'rm -f "${tmp:?}"' EXIT
  awk -v v="$new_hosts" 'BEGIN { d = 0 } /^DASHBOARD_ALLOWED_HOSTS=/ { print "DASHBOARD_ALLOWED_HOSTS=" v; d = 1; next } { print } END { if (!d) print "DASHBOARD_ALLOWED_HOSTS=" v }' "$access" >"$tmp"
  chown --reference="$access" "$tmp"
  chmod --reference="$access" "$tmp"
  mv "$tmp" "$access"
  trap - EXIT
  mark_changed "$access"
  ok "DASHBOARD_ALLOWED_HOSTS now has the player hosts (old file: $access.before-player-connector)"
else
  ok "the player hosts are already in DASHBOARD_ALLOWED_HOSTS"
fi

say "the services"
if [ "$STACK" = containers ]; then
  # The dashboard container takes its allowed hosts from the environment: line of compose.yml (deploy/pi/.env), not from the access file.
  if stack_env_set DASHBOARD_ALLOWED_HOSTS "$c_hosts"; then mark_changed "$stack_env"; fi
  # A container made before compose.yml read the env file (or with other hosts) has nothing: name it so svc_up_or_enable recreates it
  # (a file_changed answer for a name that is no file; the files' own changes are named too).
  if live_stale bridge; then mark_changed "stale:bridge"; fi
  if live_stale dashboard "$c_hosts"; then mark_changed "stale:dashboard"; fi
  svc_up_or_enable bridge "$envf" "$cfg_run" "stale:bridge"
  svc_up_or_enable dashboard "$envf" "$cfg_run" "stale:dashboard"
else
  enable_unit "$bridge_unit" "$envf" "$cfg" "$unit_dir/$bridge_unit.d/$dropin_name"
  enable_unit "$dash_unit" "$envf" "$cfg" "$access" "$unit_dir/$dash_unit.d/$dropin_name"
fi

say "the check"
if ! have_services; then
  warn "no systemd here (a test container?): the service checks are skipped"
else
  sleep 2
  code=""
  for _ in $(seq 1 30); do
    code="$(curl -s -o /dev/null -w '%{http_code}' -X POST -H "Host: $host" -H 'content-type: application/json' -d '{}' $dash_base/mcp/player || true)"
    [ "$code" != 000 ] && [ -n "$code" ] && break
    sleep 1
  done
  [ "$code" = 401 ] && ok "/mcp/player with no token: 401" || bad "/mcp/player with no token gave '$code', expected 401 ($(svc_logs_hint dashboard))"
  if [ "$rhost" != "-" ]; then
    code="$(curl -s -o /dev/null -w '%{http_code}' -X POST -H "Host: $rhost" -H 'content-type: application/json' -d '{}' $dash_base/mcp/player || true)"
    [ "$code" = 401 ] && ok "/mcp/player on $rhost with no login: 401" || bad "/mcp/player on $rhost with no login gave '$code', expected 401"
  fi
  code="$(curl -s -o /dev/null -w '%{http_code}' -H 'Host: not-listed.example' $dash_base/ || true)"
  [ "$code" = 421 ] && ok "an unlisted name: 421" || bad "an unlisted name gave '$code', expected 421"
  ports_after="$(ports_line)"
  if [ "$ports_before" = "$ports_after" ]; then ok "ports 31414 to 31416 as before: $ports_after"; else bad "ports 31414 to 31416 changed: before '$ports_before', after '$ports_after'"; fi
  cp_rc=0
  for _ in $(seq 1 15); do
    cp_rc=0
    control_port_check 31414 || cp_rc=$?
    [ "$cp_rc" = 0 ] && break
    sleep 1
  done
  [ "$cp_rc" = 0 ] && ok "the bridge control port answers on loopback" || bad "the bridge control port 31414 check returned $cp_rc"
  if [ "$STACK" = containers ]; then
    for s in bridge dashboard; do
      if live_stale "$s" "$c_hosts"; then bad "the $s container does not have the connector settings (see: $(svc_logs_hint "$s"))"; else ok "the $s container has the connector settings"; fi
      svc_exec "$s" test -r "$cfg_run" && ok "the $s container can read the table" || bad "the $s container cannot read $cfg_run"
    done
  fi
fi
[ "$fails" = 0 ] || die "stage 30: $fails check(s) failed (see the warnings above). The install is in place; fix the cause and run it again with CHECK=1 (or UNDO=1 to take the install out)"
say "stage 30 done: player host $host. Next: the first call with each token, then '$(svc_logs_hint dashboard) | grep common_name' (the Client ID claim check), a no-token 401 and a GM-login 403 through Cloudflare"
