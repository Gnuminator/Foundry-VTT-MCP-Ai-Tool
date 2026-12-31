#!/usr/bin/env bash
# Stage 39: restore ONE world from the Pi's own nightly restic snapshots (stage 6 made the repository), and nothing else:
# no other world, no module, no system, no settings file. Run from the PC (lib.sh, lib-stack.sh, then this file):
#   cat scripts/pi/remote/lib.sh scripts/pi/remote/lib-stack.sh scripts/pi/remote/39-restore-world.sh | ssh foundry-pi 'bash -s'                                    list the snapshots
#   cat scripts/pi/remote/lib.sh scripts/pi/remote/lib-stack.sh scripts/pi/remote/39-restore-world.sh | ssh foundry-pi 'WORLD=strahd-kit bash -s'                  list, and say which hold that world
#   cat scripts/pi/remote/lib.sh scripts/pi/remote/lib-stack.sh scripts/pi/remote/39-restore-world.sh | ssh foundry-pi 'MODE=restore WORLD=strahd-kit CHECK=1 bash -s'   dry run
#   /boot/dietpi/dietpi-backup 1                                                                                                      (then the user's OK)
#   cat scripts/pi/remote/lib.sh scripts/pi/remote/lib-stack.sh scripts/pi/remote/39-restore-world.sh | ssh foundry-pi 'MODE=restore WORLD=strahd-kit bash -s'    the restore
# Modes (environment, before bash):
#   MODE=list (default)  read only: the snapshots, newest first; with WORLD also whether each one holds it
#   MODE=restore         WORLD required; SNAPSHOT=<id from the list> (default: the newest snapshot that holds WORLD)
#   MODE=undo            WORLD and PREV=prev-<time> required: puts the world that a restore (or stage 11) moved aside back
#   CHECK=1              with restore or undo: a dry run. It brings the world into a scratch folder, checks it there and removes
#                        it again; no service is stopped and nothing under the Foundry data folder changes
#   FORCE=1              the players and recording check only, never the snapshot check
# Order: the world comes into a scratch folder under /var/lib/foundry-import and is checked there (world.json names WORLD, the
# users and settings databases exist, every database opens with Foundry's own classic-level, read on a second copy) BEFORE
# anything stops. It also tries the GM logins the Pi holds (world-<WORLD>.env, assistant-gm.env, test-gm.env) against the snapshot's users:
# a snapshot from before a password or user changed restores the old users, and the output names what no longer matches. Then:
# refuse while players are online, stop the Assistant GM and Foundry and read them back stopped, move the current world to
# /var/lib/foundry-import/prev-<time>/worlds/<WORLD> (never deleted), install, start both and read back healthy. A step that
# fails after the swap puts the old world back (the restored copy is then kept in prev-<time>/failed/).
# Only the world folder comes back: images and other files outside Data/worlds/<WORLD> stay as they are now.
# Safe to run again. The real run is logged in /var/lib/foundry-import/restore-run-<time>.log.
need_lib_stack
require_root

MODE="${MODE:-list}"
WORLD="${WORLD:-}"
SNAPSHOT="${SNAPSHOT:-}"
PREV="${PREV:-}"
CHECK="${CHECK:-}"
IMPORT=/var/lib/foundry-import
BACKUP_REPO=/var/lib/foundry-backup/restic
PASS_FILE="$TOOL_ETC/restic-pi.pass"

case "$MODE" in list | restore | undo) ;; *) die "MODE must be list, restore or undo (got '$MODE'). Nothing was changed" ;; esac
case "$CHECK" in "" | 1) ;; *) die "CHECK must be 1 or left out (got '$CHECK'). Nothing was changed" ;; esac
[ -z "$CHECK" ] || [ "$MODE" != list ] || die "CHECK=1 goes with MODE=restore or MODE=undo (MODE=list only reads anyway). Nothing was changed"
[ -z "$WORLD" ] || [[ "$WORLD" =~ ^[a-z0-9][a-z0-9-]{0,63}$ ]] || die "WORLD '$WORLD' is not a world id (lowercase letters, digits, dashes). Nothing was changed"
[ "$MODE" = list ] || [ -n "$WORLD" ] || die "MODE=$MODE needs WORLD=<world id>. Nothing was changed"
[ -z "$SNAPSHOT" ] || [[ "$SNAPSHOT" =~ ^[0-9a-f]{8,64}$ ]] || die "SNAPSHOT '$SNAPSHOT' is not a snapshot id (8 or more of 0-9 a-f, as MODE=list shows). Nothing was changed"
[ -z "$SNAPSHOT" ] || [ "$MODE" != undo ] || die "MODE=undo takes PREV=prev-<time>, not SNAPSHOT. Nothing was changed"
[ -z "$PREV" ] || [ "$MODE" = undo ] || die "PREV goes with MODE=undo. Nothing was changed"
[ "$MODE" != undo ] || [[ "$PREV" =~ ^prev-[0-9]{8}-[0-9]{6}$ ]] || die "MODE=undo needs PREV=prev-<time>, the folder name a restore printed. Nothing was changed"

data="$FOUNDRY_DATA/Data"
world_dir="$data/worlds/$WORLD"
options="$FOUNDRY_DATA/Config/options.json"
level="$FOUNDRY_APP/node_modules/classic-level"
[ -x "$NODE_DIR/bin/node" ] || die "no Node at $NODE_DIR: run stage 2 first. Nothing was changed"

# ---- the restic repository ------------------------------------------------------------------------------------------
use_repository() {
  command -v restic >/dev/null 2>&1 || die "restic is not installed: run stage 6 first. Nothing was changed"
  [ -f "$BACKUP_REPO/config" ] || die "no restic repository at $BACKUP_REPO: run stage 6 first. Nothing was changed"
  [ -s "$PASS_FILE" ] || die "no repository password at $PASS_FILE: run stage 6 first. Nothing was changed"
  export RESTIC_REPOSITORY="$BACKUP_REPO" RESTIC_PASSWORD_FILE="$PASS_FILE"
}
# Read-only restic: --no-lock writes not even a lock file.
restic_ro() { restic --no-lock "$@" </dev/null; }
# "<short id> <time>" per snapshot, newest first.
snapshot_list() {
  restic_ro snapshots --json | "$NODE_DIR/bin/node" -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const a=JSON.parse(s)||[];a.sort((x,y)=>Date.parse(y.time)-Date.parse(x.time));for(const x of a)process.stdout.write((x.short_id||String(x.id).slice(0,8))+" "+x.time+"\n")})'
}
# 0 when the snapshot $1 holds WORLD. restic ls of a path the snapshot lacks prints only its header and exits 0.
holds_world() {
  local listing
  listing="$(restic_ro ls "$1" "$world_dir")" || die "restic could not list snapshot $1. Nothing was changed"
  grep -qxF "$world_dir/world.json" <<<"$listing"
}

if [ "$MODE" = list ]; then
  use_repository
  list="$(snapshot_list)" || die "restic could not list the snapshots in $BACKUP_REPO"
  [ -n "$list" ] || die "no snapshot in $BACKUP_REPO: has the nightly backup (stage 6) run?"
  say "snapshots in $BACKUP_REPO, newest first (read only)"
  while read -r id when; do
    note=""
    if [ -n "$WORLD" ]; then
      if holds_world "$id"; then note="  holds $WORLD"; else note="  no $WORLD"; fi
    fi
    out "    $id  ${when%.*}$note"
  done <<<"$list"
  ok "nothing was changed. Dry run of a restore: MODE=restore WORLD=<id> CHECK=1"
  exit 0
fi

# ---- restore and undo ---------------------------------------------------------------------------------------------
use_stack "stage 39 (restore a world)"
[ -n "$CHECK" ] || require_recent_snapshot
[ -f "$options" ] || die "no $options: has Foundry started once (stage 3)? Nothing was changed"
[ -d "$level" ] || die "Foundry's classic-level is missing ($level): the restored databases could not be checked. Nothing was changed"
[ -d "$data/worlds" ] || die "no worlds folder at $data/worlds. Nothing was changed"
[ ! -L "$world_dir" ] || die "$world_dir is a link: look at it by hand before any restore. Nothing was changed"
[ ! -e "$TOOL_DATA/kit-session.env" ] || die "a kit session is up ($TOOL_DATA/kit-session.env exists): run kit-session.sh MODE=down first. Nothing was changed"
refuse_during_system_trial "stage 39"
# A oneshot service is "activating" while it runs; the nightly backup starts Foundry again in the middle of a swap. Asked
# here and again right before the stops: the restore from restic takes long enough for a backup to start meanwhile.
refuse_during_backup() {
  have_systemd || return 0
  case "$(systemctl is-active foundry-backup.service 2>/dev/null || true)" in
    active | activating | reloading) die "the restic backup is running (foundry-backup.service): wait for it to finish. Nothing was changed" ;;
  esac
}
refuse_during_backup

# The user's storage rule (stage 10): below 20% free it warns, below 5% it stops.
check_space() { # $1 a path on the filesystem
  local avail size pct
  read -r avail size < <(df --output=avail,size -B1 "$1" | tail -n1)
  [ "${size:-0}" -gt 0 ] || {
    warn "cannot read the free space of $1"
    return 0
  }
  pct=$((avail * 100 / size))
  if [ "$pct" -lt 5 ]; then die "space is critical on $1: $pct% free (under 5%). Free up space and run this stage again. Nothing was changed"; fi
  if [ "$pct" -lt 20 ]; then warn "space is low on $1: $pct% free (the rule is 20%); going on"; fi
}

stamp="$(date +%Y%m%d-%H%M%S)"
prev="$IMPORT/prev-$stamp"
work="$IMPORT/restore-$stamp"
[ ! -e "$prev" ] && [ ! -e "$work" ] || die "$prev or $work exists already: run the stage again in a moment. Nothing was changed"

stopped=0
moved_old=0
installed=0
was_foundry=0
was_gm=0
want_gm=0
# Removes the scratch folder, and after a failed run puts back what ran before. A restored copy that was already
# installed is kept in prev, never deleted.
on_exit() {
  set +e
  if [ "$stopped" = 1 ]; then put_back; fi
  rm -rf "${work:?}"
}
put_back() {
  if [ "$moved_old" = 1 ] || [ "$installed" = 1 ]; then
    warn "a step failed after the swap: putting the old world back"
    [ "$want_gm" != 1 ] || svc_stop gm-browser
    if ! svc_stop foundry; then
      warn "Foundry does not stop, so the worlds were not moved again: the restored $WORLD is installed and the old one is in $prev/worlds/$WORLD. Once Foundry stops, MODE=undo WORLD=$WORLD PREV=prev-$stamp puts it back"
      return 0
    fi
    # Also a half-copied folder (a move across filesystems that failed) must be out of the way first. mv -T everywhere:
    # plain mv would put a world inside a folder that is still there and call it done.
    if [ -e "$world_dir" ]; then
      if install -d -m 700 "$prev/failed" && mv -T "$world_dir" "$prev/failed/$WORLD"; then
        warn "the restored copy is kept in $prev/failed/$WORLD"
      else
        if [ "$moved_old" = 1 ]; then
          warn "the restored copy could NOT be moved aside and is still in $world_dir, so the old $WORLD stays in $prev/worlds/$WORLD. Foundry and the Assistant GM are left stopped. Fix what stopped the move, then MODE=undo WORLD=$WORLD PREV=prev-$stamp puts the old world back and starts them"
        else
          warn "the restored copy could NOT be moved aside and is still in $world_dir (there was no $WORLD before this run). Foundry and the Assistant GM are left stopped: look at that folder by hand before starting them"
        fi
        return 0
      fi
    fi
    if [ "$moved_old" = 1 ]; then
      if mv -T "$prev/worlds/$WORLD" "$world_dir"; then
        ok "the old $WORLD is back in $world_dir"
      else
        warn "the old $WORLD could NOT be moved back: it is in $prev/worlds/$WORLD"
      fi
    fi
  fi
  if [ "$was_foundry" = 1 ]; then svc_start foundry || warn "Foundry did not start again; see: $(svc_logs_hint foundry)"; fi
  if [ "$was_gm" = 1 ]; then svc_start gm-browser || warn "the Assistant GM did not start again; see: $(svc_logs_hint gm-browser)"; fi
  warn "the run did not finish: see the lines above for what runs now"
}
trap on_exit EXIT
trap '' HUP PIPE # a dropped SSH session must not cut the run while Foundry is stopped
install -d -m 700 "$IMPORT"
if [ -z "$CHECK" ]; then
  STAGE_LOG="$IMPORT/restore-run-$stamp.log"
  if (umask 077 && : >>"$STAGE_LOG") 2>/dev/null; then ok "this run is logged in $STAGE_LOG"; else STAGE_LOG=""; fi
fi
install -d -m 700 "$work" "$work/files"
check_space "$IMPORT"
check_space "$FOUNDRY_DATA"

# ---- 1. the world into the scratch folder -----------------------------------------------------------------------------
if [ "$MODE" = restore ]; then
  use_repository
  list="$(snapshot_list)" || die "restic could not list the snapshots in $BACKUP_REPO. Nothing was changed"
  chosen="" chosen_when=""
  if [ -n "$SNAPSHOT" ]; then
    read -r chosen chosen_when <<<"$(grep -m1 "^${SNAPSHOT:0:8} " <<<"$list" || true)" || true
    [ -n "$chosen" ] || die "there is no snapshot $SNAPSHOT (MODE=list shows them). Nothing was changed"
    holds_world "$chosen" || die "snapshot $chosen has no world $WORLD. Nothing was changed"
  else
    while read -r id when; do
      [ -n "$id" ] || continue
      if holds_world "$id"; then
        chosen="$id" chosen_when="$when"
        break
      fi
    done <<<"$list"
    [ -n "$chosen" ] || die "no snapshot in $BACKUP_REPO holds the world $WORLD. Nothing was changed"
  fi
  source_word="snapshot $chosen of ${chosen_when%.*}"
  say "restoring $WORLD from $source_word into the scratch folder"
  # A real restore holds a lock, so the nightly clean-up cannot remove data while it is read.
  lock=()
  [ -z "$CHECK" ] || lock=(--no-lock)
  restic "${lock[@]}" restore "$chosen" --target "$work/files" --include "$world_dir" </dev/null | tail -n 1 ||
    die "restic could not restore $WORLD from snapshot $chosen. Nothing was changed"
  staged="$work/files$world_dir"
else
  source_word="$IMPORT/$PREV"
  [ -d "$IMPORT/$PREV/worlds/$WORLD" ] && [ ! -L "$IMPORT/$PREV/worlds/$WORLD" ] ||
    die "there is no world in $IMPORT/$PREV/worlds/$WORLD. Nothing was changed"
  say "copying $WORLD from $source_word into the scratch folder (the folder there stays as it is)"
  staged="$work/files/$WORLD"
  cp -a "$IMPORT/$PREV/worlds/$WORLD" "$staged"
fi
[ -f "$staged/world.json" ] || die "no world.json came back from $source_word. Nothing was changed"
odd="$(find "$staged" ! -type f ! -type d -print -quit)"
[ -z "$odd" ] || die "the restored world holds a link or a special file ($odd): not installing it. Nothing was changed"

# ---- 2. checked in the scratch folder, before anything stops -------------------------------------------------------------
say "checking the restored $WORLD"
verify_rc=0
(
  # The logins reach Node through the environment, never a command line, and are never printed.
  unset GM_USER GM_PASSWORD EXTRA_GM_USER EXTRA_GM_PASSWORD ASSISTANT_GM_USER ASSISTANT_GM_PASSWORD TEST_GM_USER TEST_GM_PASSWORD
  # Read the way compose reads them, never sourced: in an unquoted "Assistant GM" the second word would run as a command.
  load_login() { # FILE NAME...: exports each NAME the FILE gives a value
    local file="$1" name value
    shift
    for name in "$@"; do
      value="$(env_file_value "$file" "$name")"
      [ -z "$value" ] || export "$name=$value"
    done
  }
  load_login "$TOOL_ETC/assistant-gm.env" ASSISTANT_GM_USER ASSISTANT_GM_PASSWORD
  load_login "$TOOL_ETC/world-$WORLD.env" GM_USER GM_PASSWORD EXTRA_GM_USER EXTRA_GM_PASSWORD
  # The TestGM login set-user-password.sh keeps, when it is for this world.
  [ "$(env_file_value "$TOOL_ETC/test-gm.env" TEST_GM_WORLD)" != "$WORLD" ] || load_login "$TOOL_ETC/test-gm.env" TEST_GM_USER TEST_GM_PASSWORD
  "$NODE_DIR/bin/node" --input-type=module - "$level" "$staged" "$work/verify" "$WORLD" <<'NODE'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { pbkdf2Sync, timingSafeEqual } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
const [levelPath, worldDir, copyDir, id] = process.argv.slice(2);
// Short and printable: names and versions only, no document content leaves this script.
const clean = v => String(v ?? '?').replace(/[^\p{L}\p{N} ._'()/:-]/gu, '?').slice(0, 60);
const fail = message => {
  console.error(`ERROR: ${message}`);
  process.exit(1);
};
let world;
try {
  world = JSON.parse(readFileSync(path.join(worldDir, 'world.json'), 'utf8'));
} catch {
  fail('world.json is not readable JSON');
}
if (world.id !== id) fail(`world.json names the world ${clean(world.id)}, not ${id}`);
console.log(`    ok: world.json: "${clean(world.title)}" (Foundry ${clean(world.coreVersion)}, ${clean(world.system)} ${clean(world.systemVersion)})`);
const dbs = [];
for (const sub of ['data', 'packs']) {
  const dir = path.join(worldDir, sub);
  if (!existsSync(dir)) continue;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const files = readdirSync(path.join(dir, entry.name));
    if (files.includes('CURRENT')) dbs.push(`${sub}/${entry.name}`);
    else if (files.some(f => /\.(ldb|log)$/.test(f) || f.startsWith('MANIFEST')))
      fail(`${sub}/${entry.name} holds database files but no CURRENT (a torn copy)`);
  }
}
for (const needed of ['data/users', 'data/settings']) if (!dbs.includes(needed)) fail(`the world has no ${needed} database`);
const { ClassicLevel } = createRequire(path.join(levelPath, 'noop.js'))(levelPath);
const users = [];
let documents = 0;
for (const db of dbs) {
  // Opening a LevelDB writes to it: a second copy is read, the one to install stays as restic made it.
  const copy = path.join(copyDir, db);
  mkdirSync(path.dirname(copy), { recursive: true });
  cpSync(path.join(worldDir, db), copy, { recursive: true });
  rmSync(path.join(copy, 'LOCK'), { force: true });
  const level = new ClassicLevel(copy, { createIfMissing: false, valueEncoding: 'utf8' });
  try {
    await level.open();
    for await (const [, raw] of level.iterator()) {
      documents++;
      if (db === 'data/users') users.push(JSON.parse(raw));
    }
    await level.close();
  } catch (e) {
    fail(`the database ${db} does not open (${clean(e?.message)})`);
  }
}
console.log(`    ok: ${dbs.length} databases open (${documents} documents)`);
// Foundry's testPassword (dist/core/auth.mjs), as in lib-gm-passwords.sh.
function opens(user, password) {
  const hash = typeof user.password === 'string' ? user.password : '';
  if (typeof user.passwordSalt !== 'string') return hash === password;
  const stored = Buffer.from(hash, 'hex');
  const tried = pbkdf2Sync(password, user.passwordSalt, 1000, 64, 'sha512');
  return stored.length === tried.length && timingSafeEqual(stored, tried);
}
const env = process.env;
const logins = [
  [env.GM_USER, env.GM_PASSWORD, `world-${id}.env`],
  [env.EXTRA_GM_USER, env.EXTRA_GM_PASSWORD, `world-${id}.env`],
  [env.ASSISTANT_GM_USER || 'Assistant GM', env.ASSISTANT_GM_PASSWORD, 'assistant-gm.env'],
  [env.TEST_GM_USER, env.TEST_GM_PASSWORD, 'test-gm.env'],
];
let differs = 0;
for (const [name, password, file] of logins) {
  if (!name || password === undefined) continue;
  const user = users.find(u => u?.name === name);
  const why = !user ? 'has no such user' : !(user.role >= 3) ? 'has that user without a GM role' : !opens(user, password) ? 'has another password for that user' : '';
  if (!why) console.log(`    ok: the login of "${clean(name)}" in ${file} opens the restored world`);
  else {
    console.log(`    DIFFERS: "${clean(name)}" in ${file}: the restored world ${why}`);
    // TestGM is not the Assistant GM's login: it must not switch off the way back when the Assistant GM does not start.
    if (file === 'test-gm.env') console.log('    the TestGM login in test-gm.env is out of date for the restored world: run set-user-password.sh again after the restore');
    else differs++;
  }
}
if (!logins.some(([name, password]) => name && password !== undefined)) console.log('    no GM login file to try against the restored users');
process.exit(differs ? 3 : 0);
NODE
) || verify_rc=$?
login_differs=0
case "$verify_rc" in
  0) ;;
  3)
    login_differs=1
    warn "the Pi's login files do not match the restored users (DIFFERS above). The restore brings the users of then. The Assistant GM and the stages that join as GM cannot log in until they match: after the restore, open the world as a Gamemaster with the password it had then and, in User Management, set the passwords back to the ones in $TOOL_ETC"
    ;;
  *) die "the restored $WORLD did not pass the check (see above). Nothing was changed" ;;
esac

launch="$("$NODE_DIR/bin/node" -e 'const o=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));process.stdout.write(typeof o.world==="string"?o.world:"")' "$options")"

if [ -n "$CHECK" ]; then
  say "dry run: what the real run does"
  if [ -e "$world_dir" ]; then
    out "    moves $world_dir to $IMPORT/prev-<time>/worlds/$WORLD and installs the copy from $source_word"
  else
    out "    installs the copy from $source_word as $world_dir (there is no $WORLD on the Pi now)"
  fi
  out "    stops the Assistant GM and Foundry, then starts both again (Foundry launches ${launch:-no world})"
  out "    users online now: $(users_online) (the real run refuses while players are online)"
  ok "dry run: no service stopped, nothing under $FOUNDRY_DATA changed. The scratch copy is removed"
  exit 0
fi

# ---- 3. stop, swap ----------------------------------------------------------------------------------------------------
chown -R "$FOUNDRY_USER:$FOUNDRY_USER" "$staged"
find "$staged" -type d -exec chmod 755 {} +
find "$staged" -type f -exec chmod 644 {} +
[ "$(stat -c %d "$IMPORT")" = "$(stat -c %d "$FOUNDRY_DATA")" ] ||
  warn "$IMPORT and $FOUNDRY_DATA are on different filesystems: the world is copied instead of renamed"
svc_active foundry && was_foundry=1 || [ $? != 2 ] || die "the Docker daemon does not answer, so whether Foundry runs is unknown. Nothing was changed"
svc_active gm-browser && was_gm=1 || [ $? != 2 ] || die "the Docker daemon does not answer, so whether the Assistant GM runs is unknown. Nothing was changed"
if svc_wanted gm-browser; then want_gm=1; fi
refuse_during_backup
require_quiet "restoring $WORLD (it stops Foundry)"
say "stopping the Assistant GM and Foundry"
# Set before the stops: a stop that fails halfway must still be followed by a start.
stopped=1
[ "$want_gm" != 1 ] || svc_stop gm-browser || die "the Assistant GM did not stop, so no world folder was touched; see: $(svc_logs_hint gm-browser)"
svc_stop foundry || die "Foundry did not stop, so no world folder was touched; see: $(svc_logs_hint foundry)"
for s in gm-browser foundry; do
  rc=0
  svc_active "$s" || rc=$?
  [ "$rc" = 1 ] || die "$s does not read back as stopped, so no world folder was touched; see: $(svc_logs_hint "$s")"
done
ok "both read back stopped"

say "swapping $WORLD"
install -d -m 700 "$prev" "$prev/worlds"
if [ -e "$world_dir" ]; then
  mv -T "$world_dir" "$prev/worlds/$WORLD"
  moved_old=1
  ok "the old $WORLD moved to $prev/worlds/$WORLD"
else
  ok "there was no $WORLD on the Pi"
fi
mv -T "$staged" "$world_dir"
installed=1
ok "$WORLD installed from $source_word (owner $FOUNDRY_USER, folders 755, files 644)"

# ---- 4. start and read back -----------------------------------------------------------------------------------------------
# /api/status answers on the setup screen too, so the launched world must be named in it.
world_answers() {
  local json
  json="$(curl -fs --max-time 5 http://127.0.0.1:30000/api/status </dev/null 2>/dev/null)" || return 1
  [ -z "$launch" ] && return 0
  grep -Eq "\"world\" *: *\"$launch\"" <<<"$json"
}
say "starting Foundry"
svc_start foundry || die "Foundry did not start; see: $(svc_logs_hint foundry)"
svc_wait_healthy foundry 180 || die "Foundry is not healthy; see: $(svc_logs_hint foundry)"
up=0
for _ in $(seq 1 90); do
  if world_answers; then
    up=1
    break
  fi
  sleep 2
done
[ "$up" = 1 ] || die "Foundry does not answer with ${launch:-the setup screen} on port 30000; see: $(svc_logs_hint foundry)"
ok "Foundry is up${launch:+ and runs $launch}"

gm_note="the Assistant GM was not set up to run, so it was not started"
if [ "$want_gm" = 1 ]; then
  since="$(date '+%Y-%m-%d %H:%M:%S')"
  if [ "$login_differs" = 1 ]; then
    # Its login is known not to match (or another one is not): a failure here is expected, never a reason to undo.
    svc_start gm-browser || warn "the Assistant GM did not start; see: $(svc_logs_hint gm-browser)"
  else
    svc_start gm-browser || die "the Assistant GM did not start; see: $(svc_logs_hint gm-browser)"
    svc_stays_up gm-browser || die "the Assistant GM did not stay up; see: $(svc_logs_hint gm-browser)"
  fi
  gm_note="the Assistant GM was started but has not joined a world"
  if [ -n "$launch" ]; then
    for _ in $(seq 1 45); do
      if svc_gm_joined "$since"; then
        gm_note="the Assistant GM joined the world"
        break
      fi
      sleep 2
    done
  fi
  case "$gm_note" in
    *"joined the world") ok "$gm_note" ;;
    *) warn "$gm_note; see: $(svc_logs_hint gm-browser)" ;;
  esac
fi
stopped=0

say "summary"
out "    $WORLD restored from $source_word"
if [ "$moved_old" = 1 ]; then
  out "    the old $WORLD: $prev/worlds/$WORLD (kept; remove it later, only with the user's OK)"
  out "    undo: run this stage again with MODE=undo WORLD=$WORLD PREV=prev-$stamp (dietpi-backup 1 and the user's OK first)"
fi
[ "$launch" = "$WORLD" ] || out "    Foundry launches ${launch:-no world}, so the restored $WORLD was not opened: launch it once to see it opens"
out "    only the world folder came back: images outside it, modules and systems are as they were before the run"
out "    the Undo list and the session log are kept outside the world and still describe the world this run replaced: do not use Undo on entries from before this run"
[ "$login_differs" = 0 ] || out "    REMEMBER: the login files in $TOOL_ETC do not match the restored users (DIFFERS above)"
