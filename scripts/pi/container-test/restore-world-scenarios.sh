#!/usr/bin/env bash
# Stage 39 (scripts/pi/remote/39-restore-world.sh, restore one world from the Pi's restic snapshots) in the Debian 13 ARM64 test
# container, as root, with real owners and modes. There is no systemd, no restic and no Foundry here: stand-ins for systemctl,
# journalctl, curl, sleep and restic, the shared fake docker (bin/fake-docker) for a cut-over Pi and fake-classic-level for
# Foundry's LevelDB. The restic stand-in keeps each "snapshot" as a folder and answers snapshots --json, ls and restore --include
# the way restic does (ls of a path a snapshot lacks prints only the header and exits 0).
#   docker run --rm --platform linux/arm64 -v "<repo>:/repo:ro" <IMAGE> bash /repo/scripts/pi/container-test/restore-world-scenarios.sh
# The last line is ALL SCENARIOS OK when every one passed (scripts/pi/restore-world-stage.test.mjs runs it).
# DESTRUCTIVE: each scenario wipes the Foundry data folder and the tool's folders. It refuses to run anywhere but a container.
set -uo pipefail
. "$(dirname "${BASH_SOURCE[0]:-/nonexistent}")/lib.sh" || { echo "REFUSED: container-test/lib.sh not found"; exit 98; }
require_test_container

H=/repo/scripts/pi/container-test
STAGE=/repo/scripts/pi/remote/39-restore-world.sh
LIB=/repo/scripts/pi/remote/lib.sh
LIBSTACK=/repo/scripts/pi/remote/lib-stack.sh

eval "$(grep -E '^(FOUNDRY_USER|FOUNDRY_APP|FOUNDRY_DATA|TOOL_DIR|TOOL_ETC|TOOL_DATA)=' "$LIB")"
IMPORT=/var/lib/foundry-import
REPO_DIR=/var/lib/foundry-backup/restic
data="$FOUNDRY_DATA/Data"
S=/tmp/s39
BIN=/usr/local/sbin
id "$FOUNDRY_USER" >/dev/null 2>&1 || useradd --system --home-dir "$FOUNDRY_DATA" --shell /usr/sbin/nologin "$FOUNDRY_USER"
mkdir -p /opt/node24/bin /run/systemd/system
ln -sf "$(command -v node)" /opt/node24/bin/node

install -m 755 "$H/bin/sleep" "$BIN/sleep"
install -m 755 "$H/bin/systemctl" /tmp/systemctl.real
cat >"$BIN/systemctl" <<'EOF'
#!/usr/bin/env bash
# The shared stand-in, plus the nightly backup "running" when /tmp/s39/backup-running is there.
case "$*" in
  "is-active foundry-backup.service") if [ -f /tmp/s39/backup-running ]; then echo activating; else echo inactive; fi; exit 3 ;;
esac
exec /tmp/systemctl.real "$@"
EOF
cat >"$BIN/journalctl" <<'EOF'
#!/usr/bin/env bash
# The Assistant GM unit joined unless /tmp/gm-nojoin is there.
[ -f /tmp/gm-nojoin ] || echo '[assistant-gm] joined world curse-of-strahd as Assistant GM (GM: true, module active: true)'
exit 0
EOF
cat >"$BIN/curl" <<'EOF'
#!/usr/bin/env bash
# /api/status: nothing while Foundry is stopped (unit or container); no world when the launched world's folder holds BROKEN.
url="${*: -1}"
case "$url" in
  */api/status)
    if [ -f /tmp/dk/c/foundry ]; then
      [ "$(cat /tmp/dk/c/foundry)" = running ] || exit 7
    else
      [ ! -f /tmp/stopped-foundry.service ] || exit 7
    fi
    world="$(sed -n 's/.*"world": *"\([^"]*\)".*/\1/p' /var/lib/foundry/Config/options.json)"
    if [ -f "/var/lib/foundry/Data/worlds/$world/BROKEN" ]; then
      echo "{\"active\":false,\"users\":$(cat /tmp/s39/users)}"
    else
      echo "{\"active\":true,\"world\":\"$world\",\"users\":$(cat /tmp/s39/users)}"
    fi
    ;;
  *) exit 22 ;;
esac
EOF
cat >"$BIN/restic" <<'EOF'
#!/usr/bin/env bash
# snapshots /tmp/s39/snaps/<id>/... with their time in /tmp/s39/times/<id>. Every call is logged to /tmp/s39/restic-calls.
echo "restic $*" >>/tmp/s39/restic-calls
[ -n "${RESTIC_REPOSITORY:-}" ] && [ -s "${RESTIC_PASSWORD_FILE:-/nonexistent}" ] || { echo "Fatal: no repository or password" >&2; exit 1; }
[ "${1:-}" != --no-lock ] || shift
cmd="$1"
shift
case "$cmd" in
  snapshots)
    out="["
    for t in /tmp/s39/times/*; do
      id="$(basename "$t")"
      out="$out{\"id\":\"${id}0000000000000000\",\"short_id\":\"$id\",\"time\":\"$(cat "$t")\"},"
    done
    echo "${out%,}]"
    ;;
  ls)
    id="$1" path="$2"
    echo "snapshot $id filtered by [$path]:"
    [ -d "/tmp/s39/snaps/$id$path" ] || exit 0
    echo "$path"
    find "/tmp/s39/snaps/$id$path" -mindepth 1 -maxdepth 1 | sed "s|^/tmp/s39/snaps/$id||"
    ;;
  restore)
    id="$1"
    shift
    target="" include=""
    while [ $# -gt 0 ]; do
      case "$1" in
        --target) target="$2"; shift ;;
        --include) include="$2"; shift ;;
      esac
      shift
    done
    [ ! -f /tmp/s39/restore-fail ] || { echo "Fatal: fake restore failure" >&2; exit 1; }
    [ ! -f /tmp/s39/backup-starts ] || : >/tmp/s39/backup-running # the backup begins while the world is restored
    mkdir -p "$target$(dirname "$include")"
    [ ! -d "/tmp/s39/snaps/$id$include" ] || cp -a "/tmp/s39/snaps/$id$include" "$target$include"
    echo "Summary: Restored 9 files/dirs in 0:00"
    ;;
  *) echo "fake restic: unknown $cmd" >&2; exit 1 ;;
esac
EOF
cat >"$BIN/mv" <<'EOF'
#!/usr/bin/env bash
# mv, failing for a move into a prev-<time>/failed folder when /tmp/s39/mv-fail is there.
if [ -f /tmp/s39/mv-fail ]; then case "${*: -1}" in */failed/*) echo "fake mv: cannot move" >&2; exit 1 ;; esac; fi
exec /usr/bin/mv "$@"
EOF
chmod 755 "$BIN/systemctl" "$BIN/journalctl" "$BIN/curl" "$BIN/restic" "$BIN/mv"

GM_PASS=gsecret-of-then
AGM_PASS=asecret-of-then

# make_world DIR ID SOURCE [GM_PASSWORD]: a world folder whose users database holds a Gamemaster and an Assistant GM
make_world() {
  local d="$1" id="$2" src="$3" gm="${4:-$GM_PASS}" db
  mkdir -p "$d/data/users" "$d/data/settings" "$d/packs"
  printf '{"id":"%s","title":"%s","system":"dnd5e","systemVersion":"6.0.0","coreVersion":"14.370"}\n' "$id" "$id from $src" >"$d/world.json"
  echo "$src" >"$d/MARK"
  for db in users settings; do
    echo MANIFEST-000001 >"$d/data/$db/CURRENT"
    : >"$d/data/$db/LOCK"
  done
  echo '[["!settings!a","{\"key\":\"core.x\"}"]]' >"$d/data/settings/fake-docs.json"
  node -e '
const { pbkdf2Sync } = require("node:crypto");
const salt = "00112233445566778899aabbccddeeff";
const user = (id, name, role, pw) => ["!users!" + id, JSON.stringify({ _id: id, name, role, passwordSalt: salt,
  password: pbkdf2Sync(pw, salt, 1000, 64, "sha512").toString("hex") })];
require("node:fs").writeFileSync(process.argv[1], JSON.stringify([user("u1", "Gamemaster", 4, process.argv[2]), user("u2", "Assistant GM", 3, process.argv[3])]));
' "$d/data/users/fake-docs.json" "$gm" "$AGM_PASS"
}
snap() { # snap ID TIME WORLD...: a snapshot holding those worlds
  local id="$1" w
  echo "$2" >"$S/times/$id"
  shift 2
  for w in "$@"; do make_world "$S/snaps/$id$data/worlds/$w" "$w" "$id"; done
}

fresh_pi() {
  rm -rf "${FOUNDRY_DATA:?}" "${TOOL_DIR:?}" "${TOOL_ETC:?}" "${TOOL_DATA:?}" "${IMPORT:?}" "${S:?}" /var/lib/foundry-backup
  rm -rf /tmp/dk
  rm -f "$BIN/docker" /tmp/units-off /tmp/foundry-container-down /tmp/stopfail /tmp/gm-nojoin /tmp/calls /tmp/stopped-*
  mkdir -p "$S/snaps" "$S/times" "$data/worlds" "$FOUNDRY_DATA/Config" "$TOOL_ETC" "$TOOL_DATA" "$IMPORT" "$REPO_DIR"
  mkdir -p "$FOUNDRY_APP/node_modules"
  rm -rf "${FOUNDRY_APP:?}/node_modules/classic-level"
  cp -r "$H/fake-classic-level" "$FOUNDRY_APP/node_modules/classic-level"
  chmod 700 "$IMPORT"
  : >"$REPO_DIR/config"
  echo repo-password >"$TOOL_ETC/restic-pi.pass"
  printf 'GM_USER="Gamemaster"\nGM_PASSWORD="%s"\n' "$GM_PASS" >"$TOOL_ETC/world-curse-of-strahd.env"
  printf 'ASSISTANT_GM_USER="Assistant GM"\nASSISTANT_GM_PASSWORD="%s"\n' "$AGM_PASS" >"$TOOL_ETC/assistant-gm.env"
  chmod 600 "$TOOL_ETC"/*
  echo '{"world":"curse-of-strahd"}' >"$FOUNDRY_DATA/Config/options.json"
  make_world "$data/worlds/curse-of-strahd" curse-of-strahd the-broken-night
  make_world "$data/worlds/other-world" other-world the-pi
  chown -R "$FOUNDRY_USER:$FOUNDRY_USER" "$FOUNDRY_DATA"
  snap aaaa1111 2026-12-20T04:30:05.123456789+01:00 curse-of-strahd
  snap bbbb2222 2026-12-22T04:30:05.123456789+01:00 curse-of-strahd
  snap cccc3333 2026-12-23T04:30:05.123456789+01:00 other-world
  echo 0 >"$S/users"
  : >/tmp/calls
}
cut_over_pi() {
  install -m 755 "$H/bin/fake-docker" "$BIN/docker"
  mkdir -p /tmp/dk/c
  local s
  for s in foundry bridge dashboard gm-browser; do
    echo running >"/tmp/dk/c/$s"
    echo "NODE_ENV=production" >"/tmp/dk/env-$s"
  done
  : >/tmp/dk/events
  echo "1 [assistant-gm] joined world curse-of-strahd as Assistant GM (GM: true, module active: true)" >/tmp/dk/log-gm-browser
  touch /tmp/units-off
}

# run VAR=value...: the stage as the PC pipes it; sets out and rc
run() {
  out="$(cat "$LIB" "$LIBSTACK" "$STAGE" | env "$@" bash -s 2>&1)"
  rc=$?
}
mark() { cat "$data/worlds/$1/MARK" 2>/dev/null; }
prev_dir() { find "$IMPORT" -mindepth 1 -maxdepth 1 -type d -name 'prev-*' | sort | tail -n 1; }
no_scratch() { [ -z "$(find "$IMPORT" -mindepth 1 -maxdepth 1 -name 'restore-2*' -type d)" ]; }
stops() { grep -E '^(stop|start|restart) ' /tmp/calls | tr '\n' ';'; }
events() { tr '\n' ';' </tmp/dk/events; }
untouched() { [ "$(mark curse-of-strahd)" = the-broken-night ] && [ -z "$(prev_dir)" ] && no_scratch && [ -z "$(stops)" ]; }
secrets_shown() { echo "$out" | grep -qE "$GM_PASS|$AGM_PASS|repo-password|gsecret-now"; }

# 1. list: read only, newest first
fresh_pi
run
if [ "$rc" = 0 ] && [ "$(echo "$out" | grep -oE '(aaaa1111|bbbb2222|cccc3333)  ' | tr -d ' \n')" = cccc3333bbbb2222aaaa1111 ] && untouched &&
  ! grep -v -- '--no-lock' "$S/restic-calls" | grep -q .; then
  pass "list: the three snapshots newest first, every restic call with --no-lock, nothing changed"
else fail "list (rc $rc): $out; $(cat "$S/restic-calls")"; fi

fresh_pi
run WORLD=curse-of-strahd
if [ "$rc" = 0 ] && echo "$out" | grep -q 'cccc3333 .*no curse-of-strahd' && echo "$out" | grep -q 'bbbb2222 .*holds curse-of-strahd' && untouched; then
  pass "list with WORLD: says which snapshots hold it"
else fail "list WORLD (rc $rc): $out"; fi

# 2. dry run
fresh_pi
run MODE=restore WORLD=curse-of-strahd CHECK=1
if [ "$rc" = 0 ] && echo "$out" | grep -q 'snapshot bbbb2222' && echo "$out" | grep -q 'dry run: no service stopped' &&
  echo "$out" | grep -q '2 databases open' && echo "$out" | grep -q 'the login of "Gamemaster".*opens' && untouched && ! secrets_shown; then
  pass "dry run: newest snapshot that holds the world, checked in the scratch folder, nothing stopped or changed"
else fail "dry run (rc $rc): $out; calls $(stops)"; fi

# 3. the restore, on units
fresh_pi
run MODE=restore WORLD=curse-of-strahd
p="$(prev_dir)"
if [ "$rc" = 0 ] && [ "$(mark curse-of-strahd)" = bbbb2222 ] && [ "$(cat "$p/worlds/curse-of-strahd/MARK")" = the-broken-night ] && no_scratch && ! secrets_shown; then
  pass "restore: the newest snapshot's world installed, the old one kept in prev, no scratch left"
else fail "restore (rc $rc): $out"; fi
if [ "$(stops)" = "stop foundry-ai-tool-gm-browser.service;stop foundry.service;start foundry.service;start foundry-ai-tool-gm-browser.service;" ] &&
  echo "$out" | grep -q 'both read back stopped' && echo "$out" | grep -q 'Foundry is up and runs curse-of-strahd' && echo "$out" | grep -q 'the Assistant GM joined the world'; then
  pass "restore: Assistant GM and Foundry stopped, then started and read back"
else fail "restore order: $(stops); $out"; fi
if [ "$(stat -c '%U:%G %a' "$data/worlds/curse-of-strahd")" = "foundry:foundry 755" ] &&
  [ "$(stat -c '%U:%G %a' "$data/worlds/curse-of-strahd/data/users/CURRENT")" = "foundry:foundry 644" ]; then
  pass "restore: owner foundry, folders 755, files 644"
else fail "restore modes: $(stat -c '%U:%G %a' "$data/worlds/curse-of-strahd" "$data/worlds/curse-of-strahd/data/users/CURRENT")"; fi
stamp="${p##*/}"
if echo "$out" | grep -q "MODE=undo WORLD=curse-of-strahd PREV=$stamp" && ls "$IMPORT"/restore-run-*.log >/dev/null 2>&1 &&
  [ "$(mark other-world)" = the-pi ] && echo "$out" | grep -q 'do not use Undo on entries from before this run'; then
  pass "restore: prints the undo, logs the run, leaves other worlds alone"
else fail "restore summary: $out"; fi

# 4. undo that restore
/bin/sleep 1.1 # a new second, so the undo gets its own prev folder
: >/tmp/calls
run MODE=undo WORLD=curse-of-strahd PREV="$stamp"
p2="$(prev_dir)"
if [ "$rc" = 0 ] && [ "$(mark curse-of-strahd)" = the-broken-night ] && [ "$p2" != "$IMPORT/$stamp" ] &&
  [ "$(cat "$p2/worlds/curse-of-strahd/MARK")" = bbbb2222 ] && [ "$(cat "$IMPORT/$stamp/worlds/curse-of-strahd/MARK")" = the-broken-night ] && no_scratch; then
  pass "undo: the old world back, the restored one moved to a new prev, the first prev folder untouched"
else fail "undo (rc $rc): $out"; fi

# 5. a named snapshot
fresh_pi
run MODE=restore WORLD=curse-of-strahd SNAPSHOT=aaaa1111
if [ "$rc" = 0 ] && [ "$(mark curse-of-strahd)" = aaaa1111 ]; then pass "SNAPSHOT=: that snapshot"; else fail "SNAPSHOT (rc $rc): $out"; fi

# 6. a world the Pi no longer has, and one Foundry does not launch
fresh_pi
rm -rf "${data:?}/worlds/curse-of-strahd"
run MODE=restore WORLD=curse-of-strahd
if [ "$rc" = 0 ] && [ "$(mark curse-of-strahd)" = bbbb2222 ] && [ ! -e "$(prev_dir)/worlds/curse-of-strahd" ]; then
  pass "a world that is gone from the Pi is installed"
else fail "gone world (rc $rc): $out"; fi
fresh_pi
echo '{"world":"other-world"}' >"$FOUNDRY_DATA/Config/options.json"
run MODE=restore WORLD=curse-of-strahd
if [ "$rc" = 0 ] && [ "$(mark curse-of-strahd)" = bbbb2222 ] && echo "$out" | grep -q 'the restored curse-of-strahd was not opened' &&
  grep -q '"world":"other-world"' "$FOUNDRY_DATA/Config/options.json"; then
  pass "Foundry launches another world: said, and options.json is not touched"
else fail "other launch (rc $rc): $out"; fi

# 7. a cut-over Pi: the containers
fresh_pi
cut_over_pi
run MODE=restore WORLD=curse-of-strahd
if [ "$rc" = 0 ] && [ "$(mark curse-of-strahd)" = bbbb2222 ] && [ "$(events)" = "stop gm-browser;stop foundry;start foundry;start gm-browser;" ] &&
  [ -z "$(stops)" ] && echo "$out" | grep -q 'the Assistant GM joined the world'; then
  pass "containers: only foundry and gm-browser stopped and started, no unit touched"
else fail "containers (rc $rc): $out; events $(events); units $(stops)"; fi

# 8. refused while players are online
fresh_pi
echo 2 >"$S/users"
run MODE=restore WORLD=curse-of-strahd
if [ "$rc" != 0 ] && echo "$out" | grep -q 'player(s) are online' && untouched; then
  pass "players online: refused, nothing stopped or changed"
else fail "online (rc $rc): $out; $(stops)"; fi

# 9. the restored world does not open: the old one comes back
fresh_pi
touch "$S/snaps/bbbb2222$data/worlds/curse-of-strahd/BROKEN"
run MODE=restore WORLD=curse-of-strahd
p="$(prev_dir)"
if [ "$rc" != 0 ] && [ "$(mark curse-of-strahd)" = the-broken-night ] && [ "$(cat "$p/failed/curse-of-strahd/MARK")" = bbbb2222 ] &&
  [ ! -f /tmp/stopped-foundry.service ] && [ ! -f /tmp/stopped-foundry-ai-tool-gm-browser.service ] && no_scratch; then
  pass "a restored world that does not open: the old one is back and running, the restored copy kept in prev/failed"
else fail "put back (rc $rc): $out; $(stops)"; fi

# 9b. the restored copy cannot be moved out of the way: the old world is not moved into it, and both stay stopped
fresh_pi
touch "$S/snaps/bbbb2222$data/worlds/curse-of-strahd/BROKEN" "$S/mv-fail"
run MODE=restore WORLD=curse-of-strahd
p="$(prev_dir)"
if [ "$rc" != 0 ] && echo "$out" | grep -q 'could NOT be moved aside' && ! echo "$out" | grep -q 'is back in' &&
  [ "$(mark curse-of-strahd)" = bbbb2222 ] && [ ! -e "$data/worlds/curse-of-strahd/curse-of-strahd" ] &&
  [ "$(cat "$p/worlds/curse-of-strahd/MARK")" = the-broken-night ] && [ -f /tmp/stopped-foundry.service ] && no_scratch; then
  pass "the restored copy cannot be moved aside: said, the old world stays in prev, nothing nested, Foundry left stopped"
else fail "mv fails (rc $rc): $out; $(stops)"; fi

# 10. a container step after the swap fails
fresh_pi
cut_over_pi
touch /tmp/dk/startfail-gm-browser
run MODE=restore WORLD=curse-of-strahd
if [ "$rc" != 0 ] && [ "$(mark curse-of-strahd)" = the-broken-night ] && [ "$(cat /tmp/dk/c/foundry)" = running ]; then
  pass "the Assistant GM container does not start: the old world is back, Foundry runs"
else fail "gm start (rc $rc): $out; events $(events)"; fi

# 11. Foundry does not stop: nothing moved
fresh_pi
cut_over_pi
touch /tmp/stopfail
run MODE=restore WORLD=curse-of-strahd
if [ "$rc" != 0 ] && [ "$(mark curse-of-strahd)" = the-broken-night ] && [ -z "$(prev_dir)" ] && [ "$(cat /tmp/dk/c/foundry)" = running ] &&
  [ "$(cat /tmp/dk/c/gm-browser)" = running ] && no_scratch; then
  pass "docker stop of foundry fails: no world folder touched, both containers running"
else fail "stop fails (rc $rc): $out; events $(events)"; fi

# 12. a restored world that fails the check: refused before anything stops
for case in no-current bad-db wrong-id no-users bad-json; do
  fresh_pi
  w="$S/snaps/bbbb2222$data/worlds/curse-of-strahd"
  case "$case" in
    no-current) echo x >"$w/data/settings/000003.ldb"; rm "$w/data/settings/CURRENT" ;;
    bad-db) echo 'not json' >"$w/data/settings/fake-docs.json" ;;
    wrong-id) echo '{"id":"another"}' >"$w/world.json" ;;
    no-users) rm -rf "${w:?}/data/users" ;;
    bad-json) echo '{' >"$w/world.json" ;;
  esac
  run MODE=restore WORLD=curse-of-strahd
  if [ "$rc" != 0 ] && echo "$out" | grep -q 'did not pass the check' && untouched; then
    pass "check: $case is refused before anything stops"
  else fail "check $case (rc $rc): $out; $(stops)"; fi
done

# 13. restic fails
fresh_pi
touch "$S/restore-fail"
run MODE=restore WORLD=curse-of-strahd
if [ "$rc" != 0 ] && echo "$out" | grep -q 'restic could not restore' && untouched; then
  pass "a failing restic restore: nothing stopped or changed"
else fail "restic fails (rc $rc): $out"; fi

# 14. the login files no longer match the restored users
fresh_pi
printf 'GM_USER="Gamemaster"\nGM_PASSWORD="gsecret-now"\n' >"$TOOL_ETC/world-curse-of-strahd.env"
run MODE=restore WORLD=curse-of-strahd
if [ "$rc" = 0 ] && [ "$(mark curse-of-strahd)" = bbbb2222 ] && echo "$out" | grep -q 'DIFFERS: "Gamemaster" in world-curse-of-strahd.env' &&
  echo "$out" | grep -q 'REMEMBER' && ! secrets_shown; then
  pass "another GM password: restored, and said which login no longer matches, no password printed"
else fail "login differs (rc $rc): $out"; fi

# 14a. a stale TestGM login (set-user-password.sh's test-gm.env) is tried for its world only
fresh_pi
printf 'TEST_GM_WORLD=curse-of-strahd\nTEST_GM_USER="Gamemaster"\nTEST_GM_PASSWORD="gsecret-now"\n' >"$TOOL_ETC/test-gm.env"
run MODE=restore WORLD=curse-of-strahd CHECK=1
if [ "$rc" = 0 ] && echo "$out" | grep -q 'DIFFERS: "Gamemaster" in test-gm.env' && ! secrets_shown; then
  pass "a stale TestGM login is named"
else fail "test-gm login (rc $rc): $out"; fi
fresh_pi
cut_over_pi
touch /tmp/dk/startfail-gm-browser
printf 'TEST_GM_WORLD=curse-of-strahd\nTEST_GM_USER="Gamemaster"\nTEST_GM_PASSWORD="gsecret-now"\n' >"$TOOL_ETC/test-gm.env"
run MODE=restore WORLD=curse-of-strahd
if [ "$rc" != 0 ] && [ "$(mark curse-of-strahd)" = the-broken-night ] && echo "$out" | grep -q 'run set-user-password.sh again' && ! secrets_shown; then
  pass "a stale TestGM login keeps the way back: the Assistant GM does not start, the old world returns"
else fail "test-gm rollback (rc $rc): $out; events $(events)"; fi
fresh_pi
printf 'TEST_GM_WORLD=another-world\nTEST_GM_USER="Gamemaster"\nTEST_GM_PASSWORD="gsecret-now"\n' >"$TOOL_ETC/test-gm.env"
run MODE=restore WORLD=curse-of-strahd CHECK=1
if [ "$rc" = 0 ] && ! echo "$out" | grep -q 'test-gm.env'; then
  pass "another world's TestGM login is not tried"
else fail "test-gm other world (rc $rc): $out"; fi

# 14b. an unquoted value with a space in a login file (compose reads it whole; a shell would run its second word)
fresh_pi
printf 'ASSISTANT_GM_USER=Assistant GM\nASSISTANT_GM_PASSWORD=%s\n' "$AGM_PASS" >"$TOOL_ETC/assistant-gm.env"
run MODE=restore WORLD=curse-of-strahd CHECK=1
if [ "$rc" = 0 ] && echo "$out" | grep -q 'the login of "Assistant GM" in assistant-gm.env opens' && ! echo "$out" | grep -q 'not found' && ! secrets_shown; then
  pass "an unquoted 'Assistant GM' is read, not run"
else fail "unquoted env (rc $rc): $out"; fi

# 15. request refusals
refuse() { # refuse TEXT VAR=value...
  local want="$1"
  shift
  fresh_pi
  run "$@"
  if [ "$rc" != 0 ] && echo "$out" | grep -qF "$want" && untouched; then pass "refused: $*"; else fail "refusal $* (rc $rc): $out"; fi
}
refuse 'needs WORLD=' MODE=restore
refuse 'is not a world id' MODE=restore WORLD='../x'
refuse 'is not a world id' WORLD=Curse
refuse 'MODE must be' MODE=delete WORLD=curse-of-strahd
refuse 'CHECK=1 goes with' CHECK=1
refuse 'is not a snapshot id' MODE=restore WORLD=curse-of-strahd SNAPSHOT=latest
refuse 'there is no snapshot' MODE=restore WORLD=curse-of-strahd SNAPSHOT=dddd4444
refuse 'has no world curse-of-strahd' MODE=restore WORLD=curse-of-strahd SNAPSHOT=cccc3333
refuse 'no snapshot in' MODE=restore WORLD=nowhere
refuse 'needs PREV=' MODE=undo WORLD=curse-of-strahd PREV=../../etc
refuse 'there is no world in' MODE=undo WORLD=curse-of-strahd PREV=prev-20260101-000000
fresh_pi
touch "$S/backup-running"
run MODE=restore WORLD=curse-of-strahd
if [ "$rc" != 0 ] && echo "$out" | grep -q 'backup is running' && untouched; then pass "refused while the nightly backup runs"; else fail "backup running (rc $rc): $out"; fi
fresh_pi
touch "$S/backup-starts"
run MODE=restore WORLD=curse-of-strahd
if [ "$rc" != 0 ] && echo "$out" | grep -q 'checking the restored' && echo "$out" | grep -q 'backup is running' && untouched; then
  pass "a backup that starts during the restore from restic: refused before anything stops"
else fail "backup starts (rc $rc): $out; $(stops)"; fi
fresh_pi
: >"$TOOL_DATA/kit-session.env"
run MODE=restore WORLD=curse-of-strahd
if [ "$rc" != 0 ] && echo "$out" | grep -q 'kit session is up' && untouched; then pass "refused while a kit session is up"; else fail "kit session (rc $rc): $out"; fi

# 16. the snapshot rule: the real run needs today's dietpi-backup snapshot (NO_SNAPSHOT=1 lifts it), the dry run does not
mkdir -p /tmp/dietpi
fresh_pi
run MODE=restore WORLD=curse-of-strahd DIETPI_DIR=/tmp/dietpi DIETPI_BACKUP_STATS=/tmp/nostats FORCE=1
if [ "$rc" != 0 ] && echo "$out" | grep -q 'no dietpi-backup snapshot completed today' && untouched; then
  pass "no snapshot today: refused, also with FORCE=1"
else fail "snapshot (rc $rc): $out"; fi
fresh_pi
run MODE=restore WORLD=curse-of-strahd CHECK=1 DIETPI_DIR=/tmp/dietpi DIETPI_BACKUP_STATS=/tmp/nostats
if [ "$rc" = 0 ] && untouched; then pass "the dry run needs no snapshot"; else fail "dry run snapshot (rc $rc): $out"; fi
fresh_pi
run MODE=restore WORLD=curse-of-strahd NO_SNAPSHOT=1 DIETPI_DIR=/tmp/dietpi DIETPI_BACKUP_STATS=/tmp/nostats
if [ "$rc" = 0 ] && [ "$(mark curse-of-strahd)" = bbbb2222 ]; then pass "NO_SNAPSHOT=1 goes on"; else fail "NO_SNAPSHOT (rc $rc): $out"; fi

[ "$fails" -eq 0 ] && echo "ALL SCENARIOS OK" || exit 1
