#!/usr/bin/env bash
# Stage 5 check: a throwaway world "pi-check" (dnd5e) that proves the whole chain on the Pi
# (Foundry, the module, the Assistant GM browser, the bridge, the dashboard). Never the campaign
# world. Run after 5-tool.sh:  cat scripts/pi/remote/lib.sh scripts/pi/remote/lib-stack.sh scripts/pi/remote/5-check-world.sh | ssh foundry-pi 'bash -s'
# On the Docker stack (a Pi cut over by stage 24, D-153) Foundry and the Assistant GM browser are containers and are driven through
# the lib-stack.sh svc_* helpers (use_stack); on systemd they are the units, as before. Nothing is recreated or removed except what
# svc_up_or_enable recreates when assistant-gm.env changed.
# Foundry launches the world by itself (options.json "world"), so no admin password is needed.
# Passwords are generated here and kept only in root-only files under /etc/foundry-ai-tool:
#   assistant-gm.env  the Assistant GM user (read by the foundry-ai-tool-gm-browser service, or on the Docker stack by the
#                     gm-browser container)
#   check-world.env   the world's Gamemaster user (to join the check world by hand:
#                     ssh foundry-pi cat /etc/foundry-ai-tool/check-world.env)
# Nothing is printed. CHECK_WORLD overrides the world below. dnd5e is installed only when none is: every world on
# the Pi shares that one folder and migrates to its version, so an installed dnd5e is never replaced here (stage 14
# changes the version). DND5E_VERSION (default 6.0.5) is the version a first install takes; given while another
# version is installed, the stage refuses.

need_lib_stack
require_root
require_recent_snapshot
use_stack "stage 5's check world"
require_arm64
[ -x "$NODE_DIR/bin/node" ] || die "Node is missing: run stage 2 first"
[ -f "$TOOL_DIR/gm-browser/assistant-gm.mjs" ] || die "run 5-tool.sh first"

world="${CHECK_WORLD:-pi-check}"
data="$FOUNDRY_DATA/Data"
options="$FOUNDRY_DATA/Config/options.json"
export PATH="$NODE_DIR/bin:$PATH"
# True when the services can be driven: the containers of the stack, or systemd (a test container has neither).
can_run_services() { [ "$STACK" = containers ] || have_systemd; }

json_get() { node -e 'const o=require(process.argv[1]);process.stdout.write(String(o[process.argv[2]]??""))' "$1" "$2"; }
new_password() { head -c 24 /dev/urandom | base64 | tr '+/' '-_' | tr -d '=\n'; }

# It launches the check world, which would migrate to a dnd5e version on trial.
refuse_during_system_trial "stage 5's check world"

say "the dnd5e system"
sys="$data/systems/dnd5e"
installed=""
[ ! -f "$sys/system.json" ] || installed="$(json_get "$sys/system.json" version)"
if [ -n "$installed" ]; then
  [ -z "${DND5E_VERSION:-}" ] || [ "$DND5E_VERSION" = "$installed" ] ||
    die "dnd5e $installed is installed, not DND5E_VERSION=$DND5E_VERSION: this stage never replaces it (every world runs on it; stage 14 changes the version). Nothing was changed"
  dnd5e_version="$installed"
  ok "dnd5e $installed installed (kept; stage 14 changes the version)"
else
  dnd5e_version="${DND5E_VERSION:-6.0.5}"
  url="https://github.com/foundryvtt/dnd5e/releases/download/release-$dnd5e_version/dnd5e-release-$dnd5e_version.zip"
  tmp="$(mktemp -d)"
  trap 'rm -rf "${tmp:?}"' EXIT
  curl -fsSL -o "$tmp/dnd5e.zip" "$url" || die "cannot download $url"
  unzip -q "$tmp/dnd5e.zip" -d "$tmp/dnd5e"
  [ "$(json_get "$tmp/dnd5e/system.json" id)" = "dnd5e" ] || die "the download is not the dnd5e system"
  [ "$(json_get "$tmp/dnd5e/system.json" version)" = "$dnd5e_version" ] || die "the download is not dnd5e $dnd5e_version"
  rm -rf "${sys:?}"
  mkdir -p "$data/systems"
  cp -a "$tmp/dnd5e" "$sys"
  chown -R "$FOUNDRY_USER:$FOUNDRY_USER" "$sys"
  chmod 755 "$sys"
  rm -rf "${tmp:?}"
  trap - EXIT
  ok "installed dnd5e $dnd5e_version"
fi

say "the world $world"
wdir="$data/worlds/$world"
core="$(json_get "$FOUNDRY_APP/package.json" version)"
if [ -f "$wdir/world.json" ]; then
  ok "$world exists"
else
  install -d -m 0755 -o "$FOUNDRY_USER" -g "$FOUNDRY_USER" "$wdir"
  printf '%s\n' "{
  \"id\": \"$world\",
  \"title\": \"Pi check (throwaway, never the campaign)\",
  \"system\": \"dnd5e\",
  \"coreVersion\": \"$core\",
  \"systemVersion\": \"$dnd5e_version\",
  \"compatibility\": { \"minimum\": \"14\", \"verified\": \"14\" },
  \"description\": \"Stage 5 check world for the Foundry AI Tool on the Pi. Safe to delete.\"
}" >"$wdir/world.json"
  chown "$FOUNDRY_USER:$FOUNDRY_USER" "$wdir/world.json"
  ok "created $wdir"
fi

say "passwords (generated, never shown)"
assistant_env="$TOOL_ETC/assistant-gm.env"
world_env="$TOOL_ETC/check-world.env"
umask 077
if [ -f "$assistant_env" ]; then
  ok "$assistant_env exists"
else
  printf 'ASSISTANT_GM_USER="Assistant GM"\nASSISTANT_GM_PASSWORD="%s"\n' "$(new_password)" >"$assistant_env"
  ok "wrote $assistant_env"
fi
if [ -f "$world_env" ]; then
  ok "$world_env exists"
else
  printf 'CHECK_WORLD=%s\nPROVISION_GM_USER=Gamemaster\nPROVISION_GM_NEW_PASSWORD="%s"\n' "$world" "$(new_password)" >"$world_env"
  ok "wrote $world_env"
fi
umask 022
chown root:root "$assistant_env" "$world_env"
chmod 600 "$assistant_env" "$world_env"
# Read, never sourced: Compose env_file style leaves a value with a space unquoted (ASSISTANT_GM_USER=Assistant GM), and
# sourcing would run its tail as a command. env_file_value (lib.sh) is the reader; checked before anything is stopped.
gm_user="$(env_file_value "$assistant_env" ASSISTANT_GM_USER)"
gm_password="$(env_file_value "$assistant_env" ASSISTANT_GM_PASSWORD)"
pv_user="$(env_file_value "$world_env" PROVISION_GM_USER)"
pv_new_password="$(env_file_value "$world_env" PROVISION_GM_NEW_PASSWORD)"
{ [ -n "$gm_user" ] && [ -n "$gm_password" ]; } || die "$assistant_env gives no ASSISTANT_GM_USER or ASSISTANT_GM_PASSWORD. Nothing was provisioned"
{ [ -n "$pv_user" ] && [ -n "$pv_new_password" ]; } || die "$world_env gives no PROVISION_GM_USER or PROVISION_GM_NEW_PASSWORD. Nothing was provisioned"

say "Foundry launches $world by itself"
[ -f "$options" ] || die "no $options: has Foundry started once (stage 3)?"
world_switched_from=""
current="$(json_get "$options" world)"
if [ "$current" = "$world" ]; then
  ok "options.json already launches $world"
else
  [ -z "$current" ] || [ "${FORCE_WORLD:-}" = 1 ] ||
    die "options.json launches '$current'; this script never replaces another world (FORCE_WORLD=1 to override)"
  # Written by the foundry user (lib.sh), checked before Foundry stops: a Config folder or file it cannot reach would leave Foundry down.
  foundry_can_write "${options%/*}" || die "the $FOUNDRY_USER user cannot write in ${options%/*}, where options.json is changed. Foundry was not stopped"
  runuser -u "$FOUNDRY_USER" -- test -r "$options" || die "the $FOUNDRY_USER user cannot read $options. Foundry was not stopped"
  require_quiet "switching the launched world (it stops Foundry)"
  if can_run_services; then
    svc_stop foundry || die "Foundry did not stop, so options.json was not changed; see: $(svc_logs_hint foundry)"
  fi
  if ! foundry_edit_json "$options" 'o.world = a[0]' "$world"; then
    if can_run_services; then svc_start foundry || true; fi
    die "options.json could not be changed; Foundry was started again on '$current'"
  fi
  ok "options.json launches $world"
  world_switched_from="$current" # a failure later puts this world back (FORCE_WORLD run over another world)
  if can_run_services; then svc_start foundry; fi
fi
if can_run_services; then
  svc_active foundry || svc_start foundry
fi
# /join answers 200 even when no world runs (an error page), so look for the join form's template.
world_up() { curl -fs http://127.0.0.1:30000/join 2>/dev/null | grep -q 'id="join-game"'; }
for _ in $(seq 1 60); do
  world_up && break
  sleep 2
done
# Without systemd (a test container) Foundry is started by hand; run this script again then.
world_up || die "$world is not running on port 30000: Foundry shows no active game session (is the licence signed? see: $(svc_logs_hint foundry))"
ok "$world is running"

say "provision: the module, the Assistant GM user, the bridge user"
require_quiet "stopping the Assistant GM browser to provision it"
gm_was_running=0
if can_run_services; then
  svc_active gm-browser && gm_was_running=1
  svc_stop gm-browser 2>/dev/null || true
fi
(
  runuser -u "$FOUNDRY_USER" -- env HOME="$TOOL_DATA" TOOL_APP="$TOOL_DIR/app" \
    FOUNDRY_URL=http://127.0.0.1:30000 CHROMIUM=/usr/bin/chromium \
    ASSISTANT_GM_USER="$gm_user" ASSISTANT_GM_PASSWORD="$gm_password" \
    PROVISION_GM_USER="$pv_user" PROVISION_GM_PASSWORD="" \
    PROVISION_GM_NEW_PASSWORD="$pv_new_password" \
    node "$TOOL_DIR/gm-browser/assistant-gm.mjs" provision
) || {
  # A failed provisioning must not leave the Assistant GM stopped when it was running: start it again as it was.
  if [ "$gm_was_running" = 1 ]; then
    svc_start gm-browser >/dev/null 2>&1 || warn "could not start the Assistant GM again; see: $(svc_logs_hint gm-browser)"
  fi
  # The run switched Foundry off another world: put that world back, so a failed check does not leave the campaign unlaunched.
  if [ -n "$world_switched_from" ] && can_run_services; then
    if svc_stop foundry && foundry_edit_json "$options" 'o.world = a[0]' "$world_switched_from"; then
      svc_start foundry || warn "could not start Foundry again; see: $(svc_logs_hint foundry)"
      warn "options.json launches '$world_switched_from' again"
    else
      svc_start foundry >/dev/null 2>&1 || true
      warn "could not put '$world_switched_from' back in $options; it still launches $world"
    fi
  fi
  die "provisioning failed (see the lines above)"
}

if can_run_services; then
  gm_since="$(date '+%Y-%m-%d %H:%M:%S')" # only a join line of this start counts
  # Containers: compose up (recreates when assistant-gm.env changed, else starts the stopped one) and a stays-up check, not
  # svc_up_or_enable: its 60 s health wait is shorter than a world join (the gm-browser health is the world link); the loop below waits.
  if [ "$STACK" = containers ]; then
    svc_recreate gm-browser || die "the Assistant GM container did not come up; see: $(svc_logs_hint gm-browser)"
    svc_stays_up gm-browser || die "the Assistant GM container did not stay up after its start; see: $(svc_logs_hint gm-browser)"
  else
    svc_up_or_enable gm-browser "$assistant_env"
  fi
  for _ in $(seq 1 45); do
    svc_gm_joined "$gm_since" && break
    sleep 2
  done
  svc_logs gm-browser | tail -n 5 | grep 'assistant-gm' || true
  if svc_logs bridge "$(date -d '-3 min' '+%Y-%m-%d %H:%M:%S')" | grep -qi 'foundry.*connect'; then
    ok "the bridge reports a Foundry connection"
  else
    warn "no Foundry connection in the bridge log yet; see: $(svc_logs_hint bridge)"
  fi
fi

say "check world ready: Claude runs the end-to-end check from the PC over Tailscale"
