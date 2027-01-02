#!/usr/bin/env bash
# Sets a new password for ONE user in ONE world on the Pi (for a user whose password is lost: Foundry lets only a full
# Gamemaster change a full Gamemaster's password, so it is written into the world's users database with Foundry stopped).
# Only that user's password and passwordSalt change; hash and salt come from Foundry's own createPassword.
#
# YOU run the real run, in your own terminal: the new password is typed twice at a hidden prompt, and is on no command
# line and in no log. For the user TestGM, and no other, it is also kept in $TOOL_ETC/test-gm.env (root only, keys
# TEST_GM_USER, TEST_GM_PASSWORD, TEST_GM_WORLD), written once the change stands; MODE=undo removes it. The Pi's
# backups hold that file like the other env files. Copy the files over first (from the merge commit), then run with a terminal:
#   scp scripts\pi\remote\lib.sh scripts\pi\remote\lib-stack.sh scripts\pi\remote\set-user-password.sh scripts\pi\remote\set-user-password.mjs foundry-pi:/tmp/
#   ssh foundry-pi DRY_RUN=1 WORLD=curse-of-strahd USER_NAME=TestGM bash /tmp/set-user-password.sh    the checks only (no terminal needed)
#   ssh -t foundry-pi WORLD=curse-of-strahd USER_NAME=TestGM bash /tmp/set-user-password.sh           the real run
# Settings (in front of bash):
#   WORLD, USER_NAME    required: the world id and the user's exact name
#   DRY_RUN=1           checks the world, the user and who is online; changes nothing, stops nothing, asks nothing
#   MODE=undo BACKUP=password-<time>   puts back that user's old password from the copy a real run kept (no prompt)
#   FORCE=1             the players and recording check only, never the snapshot check
#
# What a real run does: refuses without a dietpi-backup snapshot from today, while a human is online or a recording
# runs; asks for the password; stops the Assistant GM and Foundry; keeps a root-only copy of the users database in
# /var/lib/foundry-import/password-<time>/users; writes the two fields and reads the database back (every other record
# must be byte for byte the same); starts Foundry and the Assistant GM. When a write or a check fails, or Foundry does
# not come up with the world, the copy goes back by itself and both are started again.
# The way back: MODE=undo BACKUP=password-<time> (only that user's old password). The whole users database as it was is
# in /var/lib/foundry-import/password-<time>/users; the whole world is in the nightly restic snapshots (stage 39).
# Exit 0 done; 1 refused or failed, or done with a warning (see the lines); the run is logged in /var/lib/foundry-import/password-<time>.log.

here="$(dirname "${BASH_SOURCE[0]:-.}")"
for f in lib.sh lib-stack.sh set-user-password.mjs; do
  [ -f "$here/$f" ] || {
    echo "ERROR: $here/$f is missing: copy it next to this script (see the top of this file). Nothing was changed" >&2
    exit 1
  }
done
# shellcheck source=lib.sh
. "$here/lib.sh"
# shellcheck source=lib-stack.sh
. "$here/lib-stack.sh"

WORLD="${WORLD:-}"
USER_NAME="${USER_NAME:-}"
DRY_RUN="${DRY_RUN:-}"
MODE="${MODE:-}"
BACKUP="${BACKUP:-}"
IMPORT=/var/lib/foundry-import
js="$here/set-user-password.mjs"
level="$FOUNDRY_APP/node_modules/classic-level"
data="$FOUNDRY_DATA/Data"
options="$FOUNDRY_DATA/Config/options.json"
# The live ports on the Pi (shared/ports.json is not copied there).
foundry_port=30000
link_port=31415
world_dir="$data/worlds/$WORLD"
users_dir="$world_dir/data/users"

need_lib_stack
require_root
test_env="$TOOL_ETC/test-gm.env"
keep_login=""
[ "${USER_NAME,,}" != testgm ] || keep_login=1
case "$DRY_RUN" in "" | 1) ;; *) die "DRY_RUN must be 1 or left out (got '$DRY_RUN'). Nothing was changed" ;; esac
case "$MODE" in "" | undo) ;; *) die "MODE must be undo or left out (got '$MODE'). Nothing was changed" ;; esac
[[ "$WORLD" =~ ^[a-z0-9][a-z0-9_-]{0,60}$ ]] || die "set WORLD=<world id> (lowercase letters, digits, dashes). Nothing was changed"
[ -n "$USER_NAME" ] && [ "${#USER_NAME}" -le 60 ] || die "set USER_NAME=<the user's exact name>. Nothing was changed"
if [ "$MODE" = undo ]; then
  [[ "$BACKUP" =~ ^password-[0-9]{8}-[0-9]{6}$ ]] || die "MODE=undo needs BACKUP=password-<time>, the folder a real run printed. Nothing was changed"
  [ -d "$IMPORT/$BACKUP/users" ] || die "no $IMPORT/$BACKUP/users. Nothing was changed"
else
  [ -z "$BACKUP" ] || die "BACKUP goes with MODE=undo. Nothing was changed"
fi
[ -x "$NODE_DIR/bin/node" ] || die "no Node at $NODE_DIR: run stage 2 first. Nothing was changed"
[ -d "$level" ] || die "Foundry's classic-level is missing ($level). Nothing was changed"
[ -f "$FOUNDRY_APP/dist/core/auth.mjs" ] || die "Foundry's password code is missing ($FOUNDRY_APP/dist/core/auth.mjs). Nothing was changed"
[ -f "$world_dir/world.json" ] || die "no world $WORLD under $data/worlds. Nothing was changed"
[ -d "$users_dir" ] && [ ! -L "$users_dir" ] && [ ! -L "$world_dir" ] ||
  die "$users_dir is not a plain folder (never launched, or a link). Nothing was changed"

# A login the Pi itself holds: changing it here would leave the env file wrong and break the Assistant GM or a stage.
for pair in "$TOOL_ETC/assistant-gm.env:ASSISTANT_GM_USER" "$TOOL_ETC/world-$WORLD.env:GM_USER" "$TOOL_ETC/world-$WORLD.env:EXTRA_GM_USER"; do
  held="$(env_file_value "${pair%:*}" "${pair##*:}")"
  [ "${held,,}" != "${USER_NAME,,}" ] ||
    die "the password of '$USER_NAME' is kept in ${pair%:*}: this script does not change it. Nothing was changed"
done
[ "${USER_NAME,,}" != "assistant gm" ] || die "the Assistant GM's password is kept on the Pi: this script does not change it. Nothing was changed"

use_stack "set a user's password"
# One file for TestGM, so a second world replaces the first one's login: say so before anything happens.
if [ -n "$keep_login" ] && [ "$MODE" != undo ]; then
  kept_world="$(env_file_value "$test_env" TEST_GM_WORLD)"
  [ -z "$kept_world" ] || [ "$kept_world" = "$WORLD" ] ||
    warn "$test_env holds the TestGM login for $kept_world: a real run replaces it with the one for $WORLD, and $kept_world's password is then only in the world itself"
fi
[ -n "$DRY_RUN" ] || require_recent_snapshot
[ ! -e "$TOOL_DATA/kit-session.env" ] || die "a kit session is up ($TOOL_DATA/kit-session.env exists): run kit-session.sh MODE=down first. Nothing was changed"
refuse_during_system_trial "set-user-password"
refuse_during_backup() {
  have_systemd || return 0
  case "$(systemctl is-active foundry-backup.service 2>/dev/null || true)" in
    active | activating | reloading) die "the restic backup is running (foundry-backup.service): wait for it to finish. Nothing was changed" ;;
  esac
}
refuse_during_backup

stamp="$(date +%Y%m%d-%H%M%S)"
backup="$IMPORT/password-$stamp"
work=""
stopped=0
written=0
was_foundry=0
was_gm=0

db() { "$NODE_DIR/bin/node" "$js" "$1" "$level" "$FOUNDRY_APP" "$2" "$USER_NAME" "${3:-}" 2>&1; }
# A private copy of a users database (opening a LevelDB writes to it).
scratch_copy() {
  cp -a "$1" "$work/$2" || die "could not copy $1. Nothing was changed"
  rm -f "${work:?}/$2/LOCK"
}
gm_stop_both() {
  [ "$was_gm" != 1 ] || svc_stop gm-browser || return 1
  svc_stop foundry || return 1
  local s rc
  for s in gm-browser foundry; do
    [ "$s" != gm-browser ] || [ "$was_gm" = 1 ] || continue
    rc=0
    svc_active "$s" || rc=$?
    [ "$rc" = 1 ] || return 1
  done
}
launch=""
world_answers() {
  local json
  json="$(curl -fs --max-time 5 "http://127.0.0.1:$foundry_port/api/status" </dev/null 2>/dev/null)" || return 1
  [ -z "$launch" ] && return 0
  grep -Eq "\"world\" *: *\"$launch\"" <<<"$json"
}
wait_world() {
  local _
  for _ in $(seq 1 90); do
    ! world_answers || return 0
    sleep 2
  done
  return 1
}
# Runs when the script ends early with services stopped: the old users database first, then both started again.
put_back() {
  if [ "$written" = 1 ]; then
    warn "a step failed after the write: putting the old users database back"
    if ! gm_stop_both; then
      warn "Foundry does not stop, so nothing was moved. The old database is in $backup/users"
      return 0
    fi
    # Copied next to the live folder first and then renamed into place: a failed copy never leaves no database.
    rm -rf "${users_dir:?}.restore"
    if cp -a "$backup/users" "$users_dir.restore" && mv -T "$users_dir" "$backup/failed-users" && mv -T "$users_dir.restore" "$users_dir"; then
      ok "the old users database is back (the changed one is in $backup/failed-users)"
    else
      warn "the old users database could NOT be put back: it is in $backup/users. Foundry is left stopped"
      return 0
    fi
  fi
  if [ "$was_foundry" = 1 ]; then
    if svc_start foundry && wait_world; then ok "Foundry is up again${launch:+ and runs $launch}"; else
      warn "Foundry did NOT come back up; see: $(svc_logs_hint foundry)"
    fi
  fi
  [ "$was_gm" != 1 ] || svc_start gm-browser || warn "the Assistant GM did not start again; see: $(svc_logs_hint gm-browser)"
  warn "the run did not finish: see the lines above"
}
on_exit() {
  trap '' INT TERM HUP PIPE # a second Ctrl-C must not cut the way back halfway
  set +e
  [ "$stopped" != 1 ] || put_back
  [ -z "$work" ] || rm -rf "${work:?}"
}
trap on_exit EXIT
trap 'exit 130' INT TERM
work="$(mktemp -d /tmp/set-user-password.XXXXXX)" || die "no scratch folder. Nothing was changed"

say "checking $WORLD"
scratch_copy "$users_dir" check
found="$(db check "$work/check")" || die "${found#ERROR: }. Nothing was changed"
[[ "$found" == *"ok: "* ]] || die "the database check gave no answer. Nothing was changed"
out "$found"
if [ "$MODE" = undo ]; then
  printf '%s\n%s\n' "$WORLD" "$USER_NAME" | cmp -s - "$IMPORT/$BACKUP/of" ||
    die "the backup $BACKUP is not of '$USER_NAME' in $WORLD (see $IMPORT/$BACKUP/HOW-TO-UNDO.txt). Nothing was changed"
  scratch_copy "$IMPORT/$BACKUP/users" old
  found="$(db check "$work/old")" || die "the backup $BACKUP: ${found#ERROR: }. Nothing was changed"
fi

if [ -n "$DRY_RUN" ]; then
  # Reported, not refused: a dry run stops nothing.
  (require_quiet "a real run") || warn "a real run would be refused right now"
  ok "dry run: nothing stopped, nothing changed. A real run needs a dietpi-backup snapshot from today"
  exit 0
fi
require_quiet "setting a password (it stops Foundry)"

password=""
if [ "$MODE" != undo ]; then
  { : </dev/tty; } 2>/dev/null || die "no terminal: connect with ssh -t so the password can be typed without being shown. Nothing was changed"
  say "the new password for '$USER_NAME' (nothing is shown while you type; that is normal)"
  IFS= read -r -s -p "New password: " password </dev/tty || die "nothing was entered. Nothing was changed"
  echo
  IFS= read -r -s -p "The same again: " again </dev/tty || die "nothing was entered. Nothing was changed"
  echo
  [ -n "$password" ] || die "the password is empty. Nothing was changed"
  [ "$password" = "$again" ] || die "the two passwords differ. Nothing was changed"
  again=""
  [ -z "$keep_login" ] || [[ "$password" != *\'* || "$password" != *\"* ]] ||
    die "the password holds both ' and \", which $test_env cannot keep: use only one of them. Nothing was changed"
  [[ "$password" != *[[:cntrl:]]* ]] || die "the password holds a control character (an arrow or Tab key?). Nothing was changed"
  [[ "$password" != [[:space:]]* && "$password" != *[[:space:]] ]] || die "the password starts or ends with a space. Nothing was changed"
  require_quiet "setting a password (it stops Foundry)"
fi

trap '' HUP PIPE # a dropped SSH session must not cut the run while Foundry is stopped
install -d -m 700 "$IMPORT" "$backup"
STAGE_LOG="$backup.log"
(umask 077 && : >>"$STAGE_LOG") 2>/dev/null || STAGE_LOG=""
say "set-user-password: '$USER_NAME' in $WORLD${MODE:+ (undo from $BACKUP)}"
launch="$("$NODE_DIR/bin/node" -e 'const o=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));process.stdout.write(typeof o.world==="string"?o.world:"")' "$options")"

svc_active foundry && was_foundry=1 || [ $? != 2 ] || die "the Docker daemon does not answer, so whether Foundry runs is unknown. Nothing was changed"
svc_active gm-browser && was_gm=1 || [ $? != 2 ] || die "the Docker daemon does not answer, so whether the Assistant GM runs is unknown. Nothing was changed"
refuse_during_backup
say "stopping the Assistant GM and Foundry"
# Set before the stops: a stop that fails halfway must still be followed by a start.
stopped=1
gm_stop_both || die "Foundry or the Assistant GM did not stop, so the database was not touched; see: $(svc_logs_hint foundry)"
ok "both read back stopped"

owner="$(stat -c %u:%g "$users_dir")"
cp -a "$users_dir" "$backup/users" || die "could not keep a copy of the users database, so it was not touched"
printf '%s\n%s\n' "$WORLD" "$USER_NAME" >"$backup/of" # MODE=undo refuses a backup of another world or user
undo="MODE=undo BACKUP=password-$stamp WORLD=$WORLD USER_NAME=$(printf '%q' "$USER_NAME")"
cat >"$backup/HOW-TO-UNDO.txt" <<EOF
A copy of $users_dir from before the password of '$USER_NAME' was changed.
To put only that user's old password back (snapshot first), with the files of set-user-password.sh in /tmp:
  $undo bash /tmp/set-user-password.sh
To put the whole old database back: stop the Assistant GM and Foundry, replace $users_dir with $backup/users (cp -a), start them.
EOF
ok "the users database is kept in $backup/users (root only; the way back is in $backup/HOW-TO-UNDO.txt)"

say "writing the two fields"
written=1
rc=0
if [ "$MODE" = undo ]; then
  rm -rf "${work:?}/old"
  scratch_copy "$IMPORT/$BACKUP/users" old
  result="$(db restore "$users_dir" "$work/old")" || rc=$?
else
  # printf is a bash builtin: the password goes through a pipe, never a command line.
  result="$(printf '%s' "$password" | db set "$users_dir")" || rc=$?
fi
chown -R "$owner" "$users_dir"
out "$result"
[ "$rc" = 0 ] && [[ "$result" == *"ok: "* ]] || die "the write or its check failed"

if [ "$was_foundry" = 1 ]; then
  say "starting Foundry"
  svc_start foundry || die "Foundry did not start; see: $(svc_logs_hint foundry)"
  svc_wait_healthy foundry 180 || die "Foundry is not healthy; see: $(svc_logs_hint foundry)"
  wait_world || die "Foundry does not answer with ${launch:-the setup screen}; see: $(svc_logs_hint foundry)"
  ok "Foundry is up${launch:+ and runs $launch}"
fi
# From here the change stands: what follows cannot be caused by it (every other record is unchanged).
trap '' INT TERM # until the Assistant GM is started again
stopped=0

# The login file, after the change stands: env_file_value reads a quoted value up to the next quote of the same kind.
write_login() {
  local q="'" tmp
  [[ "$password" != *\'* ]] || q='"'
  tmp="$(umask 077 && mktemp "$TOOL_ETC/.test-gm.env.XXXXXX")" || return 1
  if printf 'TEST_GM_WORLD=%s\nTEST_GM_USER="%s"\nTEST_GM_PASSWORD=%s%s%s\n' "$WORLD" "$USER_NAME" "$q" "$password" "$q" >"$tmp" &&
    chmod 600 "$tmp" && mv -T "$tmp" "$test_env"; then
    return 0
  fi
  rm -f "${tmp:?}"
  return 1
}
problem=0
if [ -n "$keep_login" ] && [ "$MODE" != undo ]; then
  if write_login; then ok "the login is kept in $test_env (root only)"; else
    warn "the password is changed, but it could NOT be kept in $test_env: remove any old copy of that file, or run again"
    problem=1
  fi
elif [ -n "$keep_login" ] && [ "$(env_file_value "$test_env" TEST_GM_WORLD)" = "$WORLD" ]; then
  if rm -f "$test_env"; then ok "removed $test_env: it held the password that was just undone"; else
    warn "$test_env still holds the password that was just undone: remove it"
    problem=1
  fi
fi
password=""
if [ "$was_gm" = 1 ]; then
  since="$(date '+%Y-%m-%d %H:%M:%S')"
  svc_start gm-browser || warn "the Assistant GM did not start; see: $(svc_logs_hint gm-browser)"
  trap 'exit 130' INT TERM
  joined=0
  for _ in $(seq 1 45); do
    if svc_gm_joined "$since"; then
      joined=1
      break
    fi
    sleep 2
  done
  if [ "$joined" = 1 ]; then ok "the Assistant GM joined the world"; else
    warn "the Assistant GM has not joined; see: $(svc_logs_hint gm-browser)"
    problem=1
  fi
  linked=0
  for _ in $(seq 1 15); do
    if [ -n "$(ss -Htn state established "( sport = :$link_port )" 2>/dev/null)" ]; then
      linked=1
      break
    fi
    sleep 2
  done
  if [ "$linked" = 1 ]; then ok "the bridge link is back (a connection on port $link_port)"; else
    warn "no connection on the bridge's port $link_port yet"
    problem=1
  fi
else
  warn "the Assistant GM was not running before: it is left stopped"
fi

if [ "$MODE" = undo ]; then
  say "done: '$USER_NAME' has the old password again"
else
  say "done: log in as '$USER_NAME' with the new password. The way back: $undo"
fi
exit "$problem"
