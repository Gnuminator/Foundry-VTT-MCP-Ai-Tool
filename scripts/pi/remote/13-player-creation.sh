#!/usr/bin/env bash
# Stage 13: let players make their own level-1 characters in Actor Studio at session 0 (decisions D-112 and
# D-113, docs/dev/PI-SETUP.md). Two parts: (A) install our Actor Studio fork build, (B) in each world, set the
# Foundry and Actor Studio settings that character creation needs.
#   scp scripts/pi/remote/player-creation-settings.mjs foundry-pi:/root/ && cat scripts/pi/remote/lib.sh scripts/pi/remote/lib-stack.sh scripts/pi/remote/lib-gm-passwords.sh scripts/pi/remote/13-player-creation.sh | ssh foundry-pi 'bash -s'
# The scp copies the in-browser part (the stage installs it into /opt/foundry-ai-tool/gm-browser/ and removes the
# upload, the same way stage 5 handles assistant-gm.mjs). Environment variables go in front of bash:
#   ... | ssh foundry-pi 'WORLD=curse-of-strahd bash -s'
# Take a snapshot first (dietpi-backup 1) and get the user's OK: this stops Foundry for a few minutes.
# Env: WORLD (curse-of-strahd), KIT_WORLD (strahd-kit for curse-of-strahd, any other
#   WORLD must set it; empty skips it), SETTINGS_DRIVER (the uploaded .mjs,
#   default /root/player-creation-settings.mjs), STUDIO_VERSION + STUDIO_SHA256 (override the pinned build; give
#   both or neither), STUDIO_ZIP (a local zip under /var/lib/foundry-import/ instead of the download; needs
#   STUDIO_SHA256, and the zip's module.json must say STUDIO_VERSION), FORCE (1 stops Foundry even when people
#   are online; default 0 refuses), ALLOW_DOWNGRADE (1 replaces an installed build newer than STUDIO_VERSION;
#   default 0 refuses).
# What it does:
#   A. The pinned build (below) comes from the fork's GitHub release, must match STUDIO_SHA256, and is inspected
#      before anything is extracted (no absolute paths, no .., no links, module.json says id foundryvtt-actor-studio
#      and the pinned version). If that version is already installed, part A is skipped. Otherwise the services
#      stop, the old module folder moves to /var/lib/foundry-import/prev-<stamp>/modules/ (never deleted) and the
#      new one takes its place, owned by the Foundry user like the other modules.
#   Before anything stops: with the Assistant GM browser stopped, /api/status must answer and count no one
#   online (FORCE=1 overrides both).
#   B. For each world, the kit copy first so a failure stops the run before the real world (Foundry runs it, headless Chromium joins as the world's GM with the login in
#      /etc/foundry-ai-tool/world-<id>.env, never printed): Foundry's ACTOR_CREATE permission includes the Player
#      and Trusted Player roles (the roles already there stay), Actor Studio's enableEquipmentSelection is on and
#      its compendiumSources are the seven-book trim's (stage 22): the Player's Handbook pack plus the matching
#      aitool-content pack per kind, items and equipment = PHB equipment + aitool-content.items, no dnd5e.* pack
#      (run stage 22 first, then this stage), and the ability score methods are standard array and
#      point buy on, manual entry and rolling off. The values before and after are printed and read
#      back after a reload (player-creation-settings.mjs). Safe to run again: nothing changes the second time.
#      Before each world starts, its settings database is copied to /var/lib/foundry-import/prev-<stamp>/worlds/.
#   Afterwards options.json launches the world it launched before, and Foundry and the Assistant GM browser
#   start again if they ran before the stage (the stage waits for "joined world"). If the run fails after Foundry
#   was stopped, options.json is put back (and the old module, if the install had not finished) and both are put
#   back the same way. A build newer than the pinned one is never replaced without ALLOW_DOWNGRADE=1. Space is checked first (20%
#   free warns, under 5% stops). Without systemd (a test container) part B is skipped with a warning.
#   On a Pi that runs the stack as containers (D-142, D-153; use_stack in lib-stack.sh finds out) both parts work the same way: Foundry and
#   the Assistant GM browser are the two existing containers, stopped with docker stop and started with docker start or docker restart
#   (never recreated, never removed: the module folder, the worlds and options.json are bind mounts of $FOUNDRY_DATA). The settings
#   driver still runs on the host (its own Chromium joins the world as the GM while the Assistant GM is stopped). "Joined world" is
#   read from the Assistant GM container's log since the start this run made.

need_lib_stack
require_root
require_recent_snapshot
use_stack "stage 13 (player creation)"
require_arm64

# The pinned build: the fork's 2.12.1-aitool.1 release (tag on commit 51a0a08f, upstream 2.12.1 merged in), sha256sum of its
# module.zip. For a newer build, set PINNED_SHA256=PENDING-RELEASE until its release exists: the stage then
# refuses to run unless the environment gives it a zip and a checksum (STUDIO_ZIP and STUDIO_SHA256).
# Stage 25 pins the same build (pinned.json in the PC module archive); `npm run studio:pin-check` fails when the
# two differ, so bump both together.
PINNED_VERSION=2.12.1-aitool.1
PINNED_SHA256=6b5724f65a18dd7a1f34ca01df2e198d0189739c5c173ff08840b8d696b65c81
MODULE_ID=foundryvtt-actor-studio
RELEASE_BASE=https://github.com/Gnuminator/foundryvtt-actor-studio/releases/download
MAX_ZIP_BYTES=209715200 # 200 MiB, far above the real module (about 7 MB unpacked)

WORLD="${WORLD:-curse-of-strahd}"
# The strahd-kit default is only for the campaign world, as in stage 11: another WORLD would set strahd-kit's settings too.
if [ "$WORLD" = curse-of-strahd ]; then
  KIT_WORLD="${KIT_WORLD-strahd-kit}"
else
  [ "${KIT_WORLD+set}" = set ] || die "WORLD=$WORLD needs KIT_WORLD set: KIT_WORLD= (no test copy) or KIT_WORLD=<id>. Nothing was changed"
fi
STUDIO_ZIP="${STUDIO_ZIP:-}"
SETTINGS_DRIVER="${SETTINGS_DRIVER:-/root/player-creation-settings.mjs}"
FORCE="${FORCE:-0}"
ALLOW_DOWNGRADE="${ALLOW_DOWNGRADE:-0}"
IMPORT=/var/lib/foundry-import
data="$FOUNDRY_DATA/Data"
options="$FOUNDRY_DATA/Config/options.json"
studio_dir="$data/modules/$MODULE_ID"
driver_dir="$TOOL_DIR/gm-browser"
stamp="$(date +%Y%m%d-%H%M%S)"
export PATH="$NODE_DIR/bin:$PATH"

say "checking the request"
for id in "$WORLD" ${KIT_WORLD:+"$KIT_WORLD"}; do
  [[ "$id" =~ ^[a-z0-9-]+$ ]] || die "'$id' is not a valid world id (lowercase letters, digits, dashes)"
done
[ -z "$KIT_WORLD" ] || [ "$KIT_WORLD" != "$WORLD" ] || die "KIT_WORLD must differ from WORLD"
case "$SETTINGS_DRIVER" in /root/*.mjs) ;; *) die "SETTINGS_DRIVER must be a .mjs file under /root/ (got $SETTINGS_DRIVER)" ;; esac
case "$SETTINGS_DRIVER" in */../* | */..) die "SETTINGS_DRIVER must not hold .." ;; esac
id "$FOUNDRY_USER" >/dev/null 2>&1 || die "no user $FOUNDRY_USER: run stage 1 first"
[ -f "$options" ] || die "no $options: has Foundry started once (stage 3)?"
[ -x "$NODE_DIR/bin/node" ] || die "no Node at $NODE_DIR: run stage 2 first"
[ ! -e "$TOOL_DATA/kit-session.env" ] || die "a kit session is up ($TOOL_DATA/kit-session.env exists): run kit-session.sh MODE=down first. Nothing was changed"
foundry_can_write "${options%/*}" || die "the $FOUNDRY_USER user cannot write in ${options%/*}, where options.json is changed. Nothing was changed"

# Which build: the pinned one, or the pair the environment gives (a test feed). A checksum is always checked.
if [ -n "$STUDIO_ZIP" ]; then
  [ -n "${STUDIO_SHA256:-}" ] || die "STUDIO_ZIP needs STUDIO_SHA256 (the sha256 of that zip)"
elif [ -n "${STUDIO_VERSION:-}" ] || [ -n "${STUDIO_SHA256:-}" ]; then
  { [ -n "${STUDIO_VERSION:-}" ] && [ -n "${STUDIO_SHA256:-}" ]; } || die "give STUDIO_VERSION and STUDIO_SHA256 together, or neither"
fi
STUDIO_VERSION="${STUDIO_VERSION:-$PINNED_VERSION}"
STUDIO_SHA256="${STUDIO_SHA256:-$PINNED_SHA256}"
STUDIO_SHA256="${STUDIO_SHA256,,}"
if [ "$STUDIO_SHA256" = "pending-release" ]; then
  die "the pinned Actor Studio build $PINNED_VERSION has no release yet (PENDING-RELEASE): give STUDIO_ZIP (a zip under $IMPORT/) and STUDIO_SHA256, or pin the published release in this script"
fi
[[ "$STUDIO_SHA256" =~ ^[0-9a-f]{64}$ ]] || die "STUDIO_SHA256 must be 64 hex digits"
[[ "$STUDIO_VERSION" =~ ^[A-Za-z0-9][A-Za-z0-9._+-]*$ ]] || die "'$STUDIO_VERSION' is not a valid version"
if [ -n "$STUDIO_ZIP" ]; then
  real="$(realpath -e -- "$STUDIO_ZIP" 2>/dev/null)" || die "no such zip: $STUDIO_ZIP"
  case "$real" in "$IMPORT"/*.zip) ;; *) die "STUDIO_ZIP must be a .zip under $IMPORT/ (got $real)" ;; esac
  [ -f "$real" ] || die "$real is not a regular file"
  STUDIO_ZIP="$real"
fi

# options.json "world" is what Foundry launches. Part B changes it per world; the first value is saved here and
# put back at the end and when the run fails (see on_exit).
set_world() {
  # Written by the foundry user (foundry_edit_json in lib.sh: temp file + rename, no root write in its folder).
  foundry_edit_json "$options" 'o.world = a[0] || null' "$1"
  world_changed=1
}
orig_world="$(node -e 'const o=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));process.stdout.write(o.world||"")' "$options")"
world_changed=0
# Part B launches each world and then the one launched before: during an open dnd5e trial (stage 14) that may only
# be the kit world.
refuse_during_system_trial "stage 13" "$WORLD" ${KIT_WORLD:+"$KIT_WORLD"} ${orig_world:+"$orig_world"}
json_field() { # $1 a .json file, $2 a top-level key; prints the value when it is a string
  node -e 'try{const v=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"))[process.argv[2]];process.stdout.write(typeof v==="string"?v:"")}catch{}' "$1" "$2"
}

# The user's storage rule (2026-10-06, stage 10): every job checks its source and its destination for 20%
# free; below 20% it warns and goes on, below 5% it stops. Integer percent, rounded down.
check_space() { # $1 a path on the filesystem, $2 what to call it
  local avail size pct
  read -r avail size < <(df --output=avail,size -B1 "$1" | tail -n1)
  [ "${size:-0}" -gt 0 ] || {
    warn "cannot read the free space of $2"
    return 0
  }
  pct=$((avail * 100 / size))
  if [ "$pct" -lt 5 ]; then
    die "space is critical on $2: $pct% free (under 5%). Free up space and run this stage again"
  elif [ "$pct" -lt 20 ]; then
    warn "space is low on $2: $pct% free (the rule is 20%); going on"
  else
    ok "$2: $pct% free"
  fi
}

# True when the services can be driven: the containers of the stack, or systemd (a test container has neither).
can_run_services() { [ "$STACK" = containers ] || have_systemd; }

# What part B needs. Checked before anything is stopped or changed.
run_b=0
# The kit copy goes first: a failure there stops the run before the real world is touched.
worlds=()
[ -z "$KIT_WORLD" ] || worlds+=("$KIT_WORLD")
worlds+=("$WORLD")
if can_run_services; then
  run_b=1
  for id in "${worlds[@]}"; do
    [ -f "$data/worlds/$id/world.json" ] || die "world $id is not installed ($data/worlds/$id/world.json): run stage 11 first, or leave it out (KIT_WORLD= for the kit world)"
    [ -f "$TOOL_ETC/world-$id.env" ] || die "no $TOOL_ETC/world-$id.env (the GM login stage 11 writes): run stage 11 first"
  done
  [ -f "$TOOL_DIR/app/package.json" ] || die "the tool is not built at $TOOL_DIR/app: run stage 5 first"
else
  warn "no systemd here (a test container?): part B (the world settings) will be skipped"
fi

say "the in-browser part"
if [ -f "$SETTINGS_DRIVER" ]; then
  install -d -m 755 "$driver_dir"
  install -m 0644 "$SETTINGS_DRIVER" "$driver_dir/player-creation-settings.mjs"
  rm -f "$SETTINGS_DRIVER"
  ok "installed $driver_dir/player-creation-settings.mjs"
elif [ -f "$driver_dir/player-creation-settings.mjs" ]; then
  ok "already installed (no new copy in $SETTINGS_DRIVER)"
else
  die "no $SETTINGS_DRIVER: scp scripts/pi/remote/player-creation-settings.mjs foundry-pi:/root/ first"
fi

install -d -m 700 "$IMPORT"
work="$IMPORT/work-$stamp"
prev="$IMPORT/prev-$stamp"
install -d -m 700 "$work"
# install_state: 0 nothing moved, 1 the module swap is under way, 2 done. A failure in state 1 puts the old
# module folder back. A failure after the services stopped puts options.json, Foundry and the Assistant GM
# browser back as they were, so the Pi is never left in a half state.
install_state=0
stopped=0
was_foundry=0
foundry_stopped=0
was_gm_browser=0
on_exit() {
  if [ "$install_state" = 1 ]; then
    rm -rf "${studio_dir:?}"
    if [ -d "$prev/modules/$MODULE_ID" ]; then
      mv "$prev/modules/$MODULE_ID" "$studio_dir" || true
    fi
    rmdir "$prev/modules" "$prev" 2>/dev/null || true
    warn "the Actor Studio swap did not finish: the old module folder is back (if there was one)"
  fi
  if [ "$stopped" = 1 ] && can_run_services; then
    if [ "$world_changed" = 1 ]; then
      set_world "$orig_world" || true
      warn "options.json restored to launch '${orig_world:-no world}'"
    fi
    if [ "$was_foundry" = 1 ] && [ "$foundry_stopped" = 1 ]; then
      svc_restart foundry || true
    elif [ "$was_foundry" = 1 ]; then
      : # never stopped (people were online) or already back on its world: leave it running
    else
      svc_stop foundry 2>/dev/null || true
    fi
    if [ "$was_gm_browser" = 1 ]; then
      svc_active gm-browser || svc_start gm-browser || true
    fi
    warn "the run did not finish: Foundry and the Assistant GM browser are back as they were before it"
    if [ "$install_state" = 2 ]; then warn "Actor Studio $STUDIO_VERSION stays installed (part A had finished)"; fi
    if [ -d "$prev" ]; then warn "old copies are in $prev"; fi
  fi
  rm -rf "${work:?}"
}
trap on_exit EXIT

# ---- part A: the Actor Studio build ----------------------------------------------------------------------
say "Actor Studio $STUDIO_VERSION"
installed_version=""
if [ -f "$studio_dir/module.json" ] && [ "$(json_field "$studio_dir/module.json" id)" = "$MODULE_ID" ]; then
  installed_version="$(json_field "$studio_dir/module.json" version)"
fi
need_install=1
if [ "$installed_version" = "$STUDIO_VERSION" ]; then
  need_install=0
  ok "$MODULE_ID $installed_version is already installed: part A skipped"
elif [ -n "$installed_version" ] &&
  [ "$(printf '%s\n' "$STUDIO_VERSION" "$installed_version" | sort -V | tail -n1)" = "$installed_version" ]; then
  # Foundry's own Update (the manifest points at the fork's latest release) can install a newer build.
  if [ "$ALLOW_DOWNGRADE" = 1 ]; then
    warn "installed $installed_version is newer than $STUDIO_VERSION; ALLOW_DOWNGRADE=1, replacing it"
  else
    die "installed $MODULE_ID $installed_version is newer than $STUDIO_VERSION: pin the newer release in this script, or ALLOW_DOWNGRADE=1 to go back"
  fi
else
  ok "installed: ${installed_version:-nothing}; wanted: $STUDIO_VERSION"
fi

check_space "$IMPORT" "$IMPORT"
check_space "$FOUNDRY_DATA" "$FOUNDRY_DATA"
if [ "$need_install" = 1 ]; then
  apt_install unzip curl ca-certificates
  zip="$work/module.zip"
  if [ -n "$STUDIO_ZIP" ]; then
    zip="$STUDIO_ZIP"
    ok "using the local zip $zip"
  else
    url="$RELEASE_BASE/$STUDIO_VERSION/module.zip"
    say "downloading $url"
    curl --proto '=https' --proto-redir '=https' -fsSL --retry 3 --max-time 300 --max-filesize "$MAX_ZIP_BYTES" -o "$zip" "$url" || die "the download failed (is there a release $STUDIO_VERSION?)"
  fi
  actual="$(sha256sum "$zip" | cut -d' ' -f1)"
  [ "$actual" = "$STUDIO_SHA256" ] || die "the checksum does not match (expected $STUDIO_SHA256, got $actual): nothing was extracted"
  ok "sha256 matches"

  say "inspecting the zip before extracting"
  unzip -Z1 "$zip" >"$work/names" || die "cannot read the zip"
  unzip -Z "$zip" | grep -E '^[-dlbcps?][-rwxsStT]' | cut -c1 >"$work/types" || true
  [ "$(wc -l <"$work/names")" = "$(wc -l <"$work/types")" ] || die "the zip listing is inconsistent (odd file names)"
  bad=0
  while IFS= read -r t; do
    case "$t" in - | d) ;; *)
      bad=1
      break
      ;;
    esac
  done <"$work/types"
  [ "$bad" = 0 ] || die "the zip holds links, devices or other special entries; only files and folders are accepted"
  has_module_json=0
  nfiles=0
  while IFS= read -r name; do
    n="${name#./}"
    n="${n%/}"
    if [ -z "$n" ] || [ "$n" = "." ]; then continue; fi
    case "$n" in /*) die "refusing an absolute path: $name" ;; esac
    case "$n" in *\\*) die "refusing a path with a backslash: $name" ;; esac
    case "/$n/" in /../* | */../* | */./*) die "refusing a path with .. or . parts: $name" ;; esac
    [ "$n" != "module.json" ] || has_module_json=1
    nfiles=$((nfiles + 1))
  done <"$work/names"
  [ "$has_module_json" = 1 ] || die "the zip has no module.json at its top level"
  total="$(unzip -Zt "$zip" | awk 'NR==1{print $3}')"
  [[ "$total" =~ ^[0-9]+$ ]] || die "cannot read the unpacked size of the zip"
  [ "$total" -le "$MAX_ZIP_BYTES" ] || die "the zip unpacks to $total bytes, over the $MAX_ZIP_BYTES limit"
  free_import="$(df --output=avail -B1 "$IMPORT" | tail -n1 | tr -d ' ')"
  free_data="$(df --output=avail -B1 "$FOUNDRY_DATA" | tail -n1 | tr -d ' ')"
  if [ "$free_import" -le $((total * 3)) ] || [ "$free_data" -le $((total * 3)) ]; then
    die "not enough free space for $total bytes (three times is needed in $IMPORT and $FOUNDRY_DATA)"
  fi
  ok "$nfiles entries, $total bytes, only files and folders, all inside the module folder"

  say "extracting and checking module.json"
  install -d -m 700 "$work/extract"
  unzip -q "$zip" -d "$work/extract" || die "extracting failed"
  stray="$(find "$work/extract" ! -type f ! -type d | head -n 3)"
  [ -z "$stray" ] || die "the extracted tree holds links or special files: $stray"
  [ "$(json_field "$work/extract/module.json" id)" = "$MODULE_ID" ] || die "module.json id is not $MODULE_ID"
  got_version="$(json_field "$work/extract/module.json" version)"
  [ "$got_version" = "$STUDIO_VERSION" ] || die "module.json says version '$got_version', expected '$STUDIO_VERSION'"
  ok "module.json: $MODULE_ID $got_version"
  chown -R "$FOUNDRY_USER:$FOUNDRY_USER" "$work/extract"
  find "$work/extract" -type d -exec chmod 755 {} +
  find "$work/extract" -type f -exec chmod 644 {} +
fi

# ---- stop, swap, settings ---------------------------------------------------------------------------------
if can_run_services; then
  # Remember what ran, so a failed run starts only that again.
  # svc_active answers 2 when the Docker daemon does not answer: unknown is not "not running" (the online check below and the undo
  # in on_exit depend on these two), so it refuses before anything changes.
  for s in foundry gm-browser; do
    rc=0
    svc_active "$s" || rc=$?
    [ "$rc" != 2 ] || die "the Docker daemon does not answer, so whether $s runs is unknown. Nothing was changed"
    if [ "$rc" = 0 ]; then
      if [ "$s" = foundry ]; then was_foundry=1; else was_gm_browser=1; fi
    fi
  done
  say "stopping the Assistant GM browser and Foundry"
  stopped=1
  svc_stop gm-browser 2>/dev/null || true
  # Nobody may be playing: with the Assistant GM browser gone, /api/status counts the people still online.
  # An answer that cannot be read counts as "?" (unknown), not as nobody; the setup screen has no users field
  # and counts as 0.
  if [ "$was_foundry" = 1 ]; then
    online=""
    for _ in $(seq 1 10); do
      online="$(curl -fs http://127.0.0.1:30000/api/status 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const u=JSON.parse(s).users;process.stdout.write(String(Number.isInteger(u)?u:0))}catch{process.stdout.write("?")}})')" || online="?"
      [ "$online" != 0 ] || break
      sleep 2
    done
    if [ "$online" = "?" ]; then
      if [ "$FORCE" = 1 ]; then
        warn "cannot read who is online (/api/status); FORCE=1, stopping Foundry anyway"
      else
        die "cannot read who is online in Foundry (/api/status on port 30000): check it runs, or FORCE=1 to stop Foundry anyway"
      fi
    elif [ "$online" != 0 ]; then
      if [ "$FORCE" = 1 ]; then
        warn "$online user(s) still online; FORCE=1, stopping Foundry anyway"
      else
        die "$online user(s) are online in Foundry: run this when nobody plays (or FORCE=1 to stop Foundry anyway)"
      fi
    fi
  fi
  foundry_stopped=1
  svc_stop foundry
fi

if [ "$need_install" = 1 ]; then
  say "installing Actor Studio $STUDIO_VERSION"
  install -d -m 755 -o "$FOUNDRY_USER" -g "$FOUNDRY_USER" "$data/modules"
  if [ -e "$studio_dir" ]; then
    install -d -m 700 "$prev" "$prev/modules"
    mv "$studio_dir" "$prev/modules/$MODULE_ID"
    ok "the old $MODULE_ID (${installed_version:-no version}) moved to $prev/modules/$MODULE_ID"
  fi
  # Only now: a failure before this point leaves the old folder where it was, and on_exit must not
  # remove it (state 1 removes $studio_dir, which from here on is at most a part of the new copy).
  install_state=1
  mv "$work/extract" "$studio_dir"
  install_state=2
  ok "$MODULE_ID $STUDIO_VERSION installed in $studio_dir"
fi

# /join answers 200 even when no world runs (an error page), so look for the join form's template.
world_up() { curl -fs http://127.0.0.1:30000/join 2>/dev/null | grep -q 'id="join-game"'; }
wait_for_world() { # $1 world id
  local up=0
  for _ in $(seq 1 60); do
    if world_up; then
      up=1
      break
    fi
    sleep 2
  done
  [ "$up" = 1 ] || die "$1 is not running on port 30000 (see: $(svc_logs_hint foundry))"
}

world_settings() { # $1 world id: Foundry runs it, the GM's browser sets and verifies the settings
  local id="$1" envf="$TOOL_ETC/world-$1.env"
  say "player creation settings in $id"
  # Foundry is stopped here, so the settings database can be copied as it is.
  if [ -d "$data/worlds/$id/data/settings" ]; then
    install -d -m 700 "$prev" "$prev/worlds" "$prev/worlds/$id"
    cp -a "$data/worlds/$id/data/settings" "$prev/worlds/$id/settings"
    ok "the settings of $id before this run: $prev/worlds/$id/settings"
  else
    warn "$id has no data/settings folder to back up"
  fi
  set_world "$id"
  svc_start foundry
  wait_for_world "$id"
  ok "$id is running"
  (
    set -a
    # shellcheck disable=SC1090
    . "$envf"
    set +a
    [ -n "${GM_USER:-}" ] && [ -n "${GM_PASSWORD:-}" ] || {
      echo "ERROR: $envf has no GM_USER and GM_PASSWORD" >&2
      exit 1
    }
    # The login stays in the environment (exported by the sourced file), never on a command line. runuser
    # resets HOME to the Foundry user's home (the Foundry data folder), so env sets it after the switch.
    export WORLD="$id"
    runuser -u "$FOUNDRY_USER" -- env HOME="$TOOL_DATA" TOOL_APP="$TOOL_DIR/app" \
      FOUNDRY_URL=http://127.0.0.1:30000 CHROMIUM=/usr/bin/chromium \
      node "$driver_dir/player-creation-settings.mjs"
  ) || die "the settings for $id failed or did not verify (see the lines above)"
  ok "$id: settings set and read back"
  svc_stop foundry
}

if [ "$run_b" = 1 ]; then
  for id in "${worlds[@]}"; do world_settings "$id"; done

  say "Foundry launches ${orig_world:-no world} again"
  set_world "$orig_world"
  world_changed=0
  ok "options.json launches ${orig_world:-no world}"
  # Foundry and the Assistant GM browser end as they were before the run (the same as on_exit).
  since="$(date '+%Y-%m-%d %H:%M:%S')"
  if [ "$was_foundry" = 1 ]; then
    svc_restart foundry
    if [ -n "$orig_world" ]; then
      wait_for_world "$orig_world"
      ok "$orig_world is running"
    fi
    # Foundry is back: a later failure (the Assistant GM browser) must not make on_exit restart it
    # again and drop the players who joined in the meantime.
    foundry_stopped=0
  else
    ok "Foundry was not running before this run: left stopped"
  fi
  if [ "$was_gm_browser" = 1 ]; then
    svc_restart gm-browser
    if [ "$STACK" = containers ]; then
      # a container that exits or loops right after its start fails the run (its health check is the join wait below)
      svc_stays_up gm-browser || die "the Assistant GM container did not stay up after its start; see: $(svc_logs_hint gm-browser)"
    else
      sleep 2
      svc_active gm-browser || die "the Assistant GM browser did not start; see: $(svc_logs_hint gm-browser)"
    fi
  else
    ok "the Assistant GM browser was not running before this run: left off"
  fi
  if [ "$was_gm_browser" = 1 ] && [ "$was_foundry" = 1 ] && [ -n "$orig_world" ]; then
    joined=0
    for _ in $(seq 1 45); do
      if svc_gm_joined "$since"; then
        joined=1
        break
      fi
      sleep 2
    done
    svc_logs gm-browser | tail -n 5 | grep 'assistant-gm' || true
    if [ "$joined" = 1 ]; then
      ok "the Assistant GM browser joined the world"
    else
      warn "no 'joined world' yet; see: $(svc_logs_hint gm-browser)"
    fi
  fi
else
  warn "no systemd here (a test container?): part B was skipped, and Foundry and the Assistant GM browser were not touched"
fi

say "cleaning up"
stopped=0
trap - EXIT
rm -rf "${work:?}"
prev_note="nothing was replaced, so there is no prev folder"
if [ -d "$prev" ]; then
  prev_note="old copies kept in $prev ($(du -sh "$prev" | cut -f1)); remove them later, only with the user's OK"
fi

# Read-only closing check (lib-gm-passwords.sh; it clears the traps, which this stage has cleared above).
if declare -F gm_passwords_notice >/dev/null; then
  gm_passwords_notice
else
  warn "lib-gm-passwords.sh was not in the pipe, so the GM password check was skipped: run gm-passwords.sh (docs/dev/PI-SETUP.md)"
fi

say "summary"
echo "    Actor Studio: $(json_field "$studio_dir/module.json" version) ($([ "$need_install" = 1 ] && echo installed || echo "already there, skipped"))"
if [ "$run_b" = 1 ]; then
  echo "    player creation settings set and verified in: ${worlds[*]}"
  echo "    Foundry launches: ${orig_world:-no world}"
else
  echo "    player creation settings: skipped (no systemd)"
fi
echo "    $prev_note"
