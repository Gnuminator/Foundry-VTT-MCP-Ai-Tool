#!/usr/bin/env bash
# scripts/pi/remote/set-user-password.sh in the Debian 13 ARM64 test container, as root, with real owners and modes and a
# real terminal for the hidden prompt (script(1)). There is no systemd and no Foundry here: stand-ins for systemctl,
# journalctl, curl, ss and sleep, the shared fake docker (bin/fake-docker) for a cut-over Pi, fake-classic-level for
# Foundry's LevelDB and a small auth.mjs with the same PBKDF2 as Foundry's.
#   docker run --rm --platform linux/arm64 -v "<repo>:/repo:ro" <IMAGE> bash /repo/scripts/pi/container-test/set-user-password-scenarios.sh
# The last line is ALL SCENARIOS OK when every one passed (scripts/pi/set-user-password.test.mjs runs it).
# DESTRUCTIVE: each scenario wipes the Foundry data folder and the tool's folders. It refuses to run anywhere but a container.
set -uo pipefail
. "$(dirname "${BASH_SOURCE[0]:-/nonexistent}")/lib.sh" || { echo "REFUSED: container-test/lib.sh not found"; exit 98; }
require_test_container

H=/repo/scripts/pi/container-test
R=/repo/scripts/pi/remote
LIB=$R/lib.sh
eval "$(grep -E '^(FOUNDRY_USER|FOUNDRY_APP|FOUNDRY_DATA|TOOL_DIR|TOOL_ETC|TOOL_DATA)=' "$LIB")"
IMPORT=/var/lib/foundry-import
data="$FOUNDRY_DATA/Data"
users="$data/worlds/curse-of-strahd/data/users"
STAGE=/tmp/stage/set-user-password.sh
BIN=/usr/local/sbin
NEW_PASS='Lila Flagermus 42 æøå'
id "$FOUNDRY_USER" >/dev/null 2>&1 || useradd --system --home-dir "$FOUNDRY_DATA" --shell /usr/sbin/nologin "$FOUNDRY_USER"
mkdir -p /opt/node24/bin /run/systemd/system /tmp/stage
ln -sf "$(command -v node)" /opt/node24/bin/node
# The files as the user copies them to the Pi's /tmp.
cp "$R/lib.sh" "$R/lib-stack.sh" "$R/set-user-password.sh" "$R/set-user-password.mjs" /tmp/stage/

install -m 755 "$H/bin/sleep" "$BIN/sleep"
install -m 755 "$H/bin/systemctl" "$BIN/systemctl"
install -m 755 "$H/bin/ss" "$BIN/ss"
cat >"$BIN/journalctl" <<'EOF'
#!/usr/bin/env bash
[ -f /tmp/gm-nojoin ] || echo '[assistant-gm] joined world curse-of-strahd as Assistant GM (GM: true, module active: true)'
exit 0
EOF
cat >"$BIN/curl" <<'EOF'
#!/usr/bin/env bash
# /api/status: nothing while Foundry is stopped; no world when /tmp/world-broken is there.
url="${*: -1}"
case "$url" in
  */api/status)
    if [ -f /tmp/dk/c/foundry ]; then
      [ "$(cat /tmp/dk/c/foundry)" = running ] || exit 7
    else
      [ ! -f /tmp/stopped-foundry.service ] || exit 7
    fi
    if [ -f /tmp/world-broken ]; then echo '{"active":false,"users":0}'; else
      echo "{\"active\":true,\"world\":\"curse-of-strahd\",\"users\":$(cat /tmp/users-online)}"
    fi
    ;;
  *) exit 22 ;;
esac
EOF
chmod 755 "$BIN/journalctl" "$BIN/curl"

# make_users FILE NAME:ROLE:PASSWORD...
make_users() {
  node -e '
const { pbkdf2Sync } = require("node:crypto");
const [file, ...spec] = process.argv.slice(1);
const salt = "00112233445566778899aabbccddeeff";
require("node:fs").writeFileSync(file, JSON.stringify(spec.map((s, i) => {
  const [name, role, pw] = s.split(":");
  return ["!users!u" + i, JSON.stringify({ _id: "u" + i, name, role: Number(role), color: "#cc28a0", passwordSalt: salt,
    password: pbkdf2Sync(pw, salt, 1000, 64, "sha512").toString("hex") })];
})));
' "$@"
}

fresh_pi() {
  rm -rf "${FOUNDRY_DATA:?}" "${TOOL_DIR:?}" "${TOOL_ETC:?}" "${TOOL_DATA:?}" "${IMPORT:?}" "${FOUNDRY_APP:?}"
  rm -rf /tmp/dk
  rm -f "$BIN/docker" /tmp/units-off /tmp/gm-nojoin /tmp/nolink /tmp/world-broken /tmp/fake-level-drop-put /tmp/calls /tmp/stopped-*
  mkdir -p "$users" "$FOUNDRY_DATA/Config" "$TOOL_ETC" "$TOOL_DATA" "$FOUNDRY_APP/node_modules" "$FOUNDRY_APP/dist/core"
  cp -r "$H/fake-classic-level" "$FOUNDRY_APP/node_modules/classic-level"
  cat >"$FOUNDRY_APP/dist/core/auth.mjs" <<'EOF'
import crypto from 'node:crypto';
const hash = (p, s) => crypto.pbkdf2Sync(p, s, 1000, 64, 'sha512').toString('hex');
export const createPassword = p => { const salt = crypto.randomBytes(32).toString('hex'); return { hash: hash(p, salt), salt }; };
export const testPassword = (p, h, s) => hash(p, s) === h;
EOF
  echo '{}' >"$data/worlds/curse-of-strahd/world.json"
  make_users "$users/fake-docs.json" Gamemaster:4:gm-secret-1 "Assistant GM:3:agm-secret-2" TestGM:4:lost-secret-3 Player:1:player-secret-4
  printf 'GM_USER="Gamemaster"\nGM_PASSWORD="gm-secret-1"\n' >"$TOOL_ETC/world-curse-of-strahd.env"
  printf 'ASSISTANT_GM_USER="Assistant GM"\nASSISTANT_GM_PASSWORD="agm-secret-2"\n' >"$TOOL_ETC/assistant-gm.env"
  echo '{"world":"curse-of-strahd"}' >"$FOUNDRY_DATA/Config/options.json"
  chown -R "$FOUNDRY_USER:$FOUNDRY_USER" "$FOUNDRY_DATA"
  echo 0 >/tmp/users-online # the unit-mode stand-ins cannot count a joined GM browser (stage 25 tests that)
  rm -f /tmp/int-in-rollback
  : >/tmp/calls
  cp "$users/fake-docs.json" /tmp/users-before.json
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

# run VAR=value...: without a terminal; sets out and rc
run() {
  out="$(env WORLD=curse-of-strahd USER_NAME=TestGM "$@" setsid bash "$STAGE" 2>&1 </dev/null)"
  rc=$?
}
wait_for() { # TEXT PID
  local _
  for _ in $(seq 1 600); do
    grep -qF "$1" /tmp/tty.out 2>/dev/null && return 0
    kill -0 "$2" 2>/dev/null || return 1
    /bin/sleep 0.2
  done
  return 1
}
# run_tty FIRST SECOND VAR=value...: on a real terminal, typing the two passwords; sets out and rc
run_tty() {
  local one="$1" two="$2" pid
  shift 2
  rm -f /tmp/tty.in /tmp/tty.out
  mkfifo /tmp/tty.in
  : >/tmp/tty.out
  script -qefc "env WORLD=curse-of-strahd USER_NAME=TestGM $* bash $STAGE" /dev/null </tmp/tty.in >/tmp/tty.out 2>&1 &
  pid=$!
  exec 9>/tmp/tty.in
  wait_for 'New password:' "$pid" && { /bin/sleep 0.3; printf '%s\r' "$one" >&9; }
  wait_for 'The same again:' "$pid" && { /bin/sleep 0.3; printf '%s\r' "$two" >&9; }
  wait "$pid"
  rc=$?
  exec 9>&-
  out="$(tr -d '\r' </tmp/tty.out)"
}

# field NAME FIELD FILE; opens NAME PASSWORD
field() { node -e 'const [n,f,p]=process.argv.slice(1);console.log(JSON.parse(require("fs").readFileSync(p)).map(e=>JSON.parse(e[1])).find(u=>u.name===n)[f])' "$1" "$2" "${3:-$users/fake-docs.json}"; }
opens() {
  node -e 'const {pbkdf2Sync}=require("crypto");const [h,s,p]=process.argv.slice(1);process.exit(pbkdf2Sync(p,s,1000,64,"sha512").toString("hex")===h?0:1)' \
    "$(field "$1" password)" "$(field "$1" passwordSalt)" "$2"
}
others_same() { # every record but TestGM's is byte for byte the same as before
  node -e 'const f=p=>JSON.parse(require("fs").readFileSync(p)).filter(e=>JSON.parse(e[1]).name!=="TestGM");process.exit(JSON.stringify(f(process.argv[1]))===JSON.stringify(f(process.argv[2]))?0:1)' /tmp/users-before.json "$users/fake-docs.json"
}
same_file() { cmp -s /tmp/users-before.json "$users/fake-docs.json"; }
stops() { grep -E '^(stop|start|restart) ' /tmp/calls | tr '\n' ';'; }
untouched() { same_file && [ -z "$(stops)" ] && [ ! -e "$IMPORT" ]; }
secrets_shown() { grep -qE -- "$NEW_PASS|lost-secret-3|gm-secret-1|agm-secret-2" <<<"$out$(cat "$IMPORT"/*.log 2>/dev/null)$(cat "$IMPORT"/*/HOW-TO-UNDO.txt 2>/dev/null)"; }
backup_dir() { find "$IMPORT" -mindepth 1 -maxdepth 1 -type d -name 'password-*' | sort | tail -n 1; }
no_scratch() { [ -z "$(find /tmp -maxdepth 1 -name 'set-user-password.*')" ]; }

# 1. dry run
fresh_pi
run DRY_RUN=1
if [ "$rc" = 0 ] && grep -q 'user "TestGM" (Gamemaster)' <<<"$out" && grep -q 'dry run' <<<"$out" && untouched && no_scratch && ! secrets_shown; then
  pass "dry run: finds the user, changes and stops nothing"
else fail "dry run (rc $rc): $out; $(stops)"; fi

# 2. refusals: nothing stopped, nothing changed
refuse() { # refuse TEXT VAR=value...
  local want="$1"
  shift
  fresh_pi
  run "$@"
  if [ "$rc" != 0 ] && grep -qF "$want" <<<"$out" && untouched && no_scratch; then pass "refused: $*"; else fail "refusal $* (rc $rc): $out; $(stops)"; fi
}
refuse 'no world nowhere' WORLD=nowhere
refuse 'set WORLD=' WORLD='../x'
refuse 'no user "Nobody"' USER_NAME=Nobody
refuse 'no user "testgm"' USER_NAME=testgm
refuse 'set USER_NAME=' USER_NAME=
refuse 'is kept in' USER_NAME=Gamemaster
refuse 'is kept in' USER_NAME='assistant gm'
refuse 'MODE must be' MODE=delete
refuse 'needs BACKUP=' MODE=undo BACKUP=../../etc
refuse 'BACKUP goes with' BACKUP=password-20260101-000000
refuse 'no terminal'
fresh_pi
make_users "$users/fake-docs.json" TestGM:4:a "testgm :4:b"
cp "$users/fake-docs.json" /tmp/users-before.json
run
if [ "$rc" != 0 ] && grep -q 'more than one user' <<<"$out" && untouched; then pass "refused: two users named alike"; else fail "duplicate (rc $rc): $out"; fi
fresh_pi
echo 3 >/tmp/users-online
run
if [ "$rc" != 0 ] && grep -q 'player(s) are online' <<<"$out" && untouched; then pass "refused while a human is online"; else fail "online (rc $rc): $out"; fi

# 3. refusals at the prompt
prompt_refuse() { # prompt_refuse TEXT FIRST SECOND
  fresh_pi
  run_tty "$2" "$3"
  if [ "$rc" != 0 ] && grep -qF "$1" <<<"$out" && untouched && no_scratch && ! secrets_shown; then pass "refused at the prompt: $1"; else fail "prompt $1 (rc $rc): $out; $(stops)"; fi
}
prompt_refuse 'the password is empty' '' ''
prompt_refuse 'the two passwords differ' "$NEW_PASS" "$NEW_PASS x"
prompt_refuse 'starts or ends with a space' ' padded' ' padded'
prompt_refuse 'control character' $'ab\tcd' $'ab\tcd'
prompt_refuse 'holds both' "a'b\"c" "a'b\"c"

# 4. the real run, on units
fresh_pi
run_tty "$NEW_PASS" "$NEW_PASS"
b="$(backup_dir)"
if [ "$rc" = 0 ] && opens TestGM "$NEW_PASS" && others_same && [ "$(field TestGM color)" = '#cc28a0' ] && [ "$(field TestGM role)" = 4 ] && no_scratch && ! secrets_shown; then
  pass "real run: the new password opens TestGM, every other record unchanged, no secret shown or logged"
else fail "real run (rc $rc): $out"; fi
if [ "$(stops)" = "stop foundry-ai-tool-gm-browser.service;stop foundry.service;start foundry.service;start foundry-ai-tool-gm-browser.service;" ] &&
  grep -q 'the Assistant GM joined' <<<"$out" && grep -q 'bridge link is back' <<<"$out"; then
  pass "real run: stopped, written, started and read back"
else fail "real run order: $(stops); $out"; fi
if cmp -s /tmp/users-before.json "$b/users/fake-docs.json" && [ "$(stat -c '%U %a' "$IMPORT")" = 'root 700' ] && [ "$(stat -c '%U %a' "$b")" = 'root 700' ] &&
  [ "$(stat -c '%U' "$users/fake-docs.json")" = foundry ] && grep -q 'MODE=undo' "$b/HOW-TO-UNDO.txt"; then
  pass "real run: the old database kept root only with the way back, the live one still foundry's"
else fail "backup: $(ls -lR "$IMPORT") $(ls -l "$users")"; fi
login=$TOOL_ETC/test-gm.env
kept() { bash -c '. "$0"; env_file_value "$1" "$2"' "$LIB" "$login" "$1"; }
if [ "$(stat -c '%U %a' "$login")" = 'root 600' ] && [ "$(kept TEST_GM_PASSWORD)" = "$NEW_PASS" ] && [ "$(kept TEST_GM_USER)" = TestGM ] &&
  [ "$(kept TEST_GM_WORLD)" = curse-of-strahd ] && [ -z "$(find "$TOOL_ETC" -name '.test-gm.env.*')" ]; then
  pass "real run: the login is kept in test-gm.env, root only"
else fail "test-gm.env: $(ls -la "$TOOL_ETC")"; fi

# 4b. the kept login is for another world: said before anything is written
cp -p "$login" "$login.kept"
printf 'TEST_GM_WORLD=strahd-kit\nTEST_GM_USER="TestGM"\nTEST_GM_PASSWORD="x"\n' >"$login"
run DRY_RUN=1
if [ "$rc" = 0 ] && grep -q 'holds the TestGM login for strahd-kit' <<<"$out" && [ "$(kept TEST_GM_WORLD)" = strahd-kit ]; then
  pass "another world's kept login: warned"
else fail "other world login (rc $rc): $out"; fi
mv "$login.kept" "$login" # the undo below removes the login of its own world only

# 5. undo puts back only that user's old password
node -e 'const fs=require("fs");const f=process.argv[1];const a=JSON.parse(fs.readFileSync(f));const i=a.findIndex(e=>JSON.parse(e[1]).name==="Player");const u=JSON.parse(a[i][1]);u.color="#000000";a[i][1]=JSON.stringify(u);fs.writeFileSync(f,JSON.stringify(a))' "$users/fake-docs.json"
/bin/sleep 1.1
run MODE=undo BACKUP="$(basename "$b")"
if [ "$rc" = 0 ] && opens TestGM lost-secret-3 && [ "$(field Player color)" = '#000000' ] && [ ! -e "$login" ] && ! secrets_shown; then
  pass "undo: the old password is back, a later change to another user is kept"
else fail "undo (rc $rc): $out"; fi

# 6. a cut-over Pi (containers): only Foundry and the Assistant GM are stopped and started
fresh_pi
cut_over_pi
run_tty "$NEW_PASS" "$NEW_PASS"
if [ "$rc" = 0 ] && opens TestGM "$NEW_PASS" && others_same && [ "$(tr '\n' ';' </tmp/dk/events)" = "stop gm-browser;stop foundry;start foundry;start gm-browser;" ] &&
  [ -z "$(stops)" ]; then
  pass "containers: the Assistant GM and Foundry only, both started again"
else fail "containers (rc $rc): $out; $(cat /tmp/dk/events); $(stops)"; fi

# 7. a write that does not read back: the old database returns by itself
fresh_pi
touch /tmp/fake-level-drop-put
run_tty "$NEW_PASS" "$NEW_PASS"
if [ "$rc" != 0 ] && grep -q 'the write or its check failed' <<<"$out" && grep -q 'the old users database is back' <<<"$out" && same_file &&
  [ "$(stops | grep -o 'start foundry.service' | wc -l)" -ge 1 ] && [ ! -f /tmp/stopped-foundry.service ] && [ ! -f /tmp/stopped-foundry-ai-tool-gm-browser.service ] &&
  [ ! -e "$login" ]; then
  pass "a failed check: the old database is back and both are started"
else fail "failed write (rc $rc): $out; $(stops)"; fi

# 8. Foundry does not come up with the world after the write: the old database returns
fresh_pi
touch /tmp/world-broken
run_tty "$NEW_PASS" "$NEW_PASS"
if [ "$rc" != 0 ] && grep -q 'does not answer' <<<"$out" && grep -q 'the old users database is back' <<<"$out" && same_file && [ ! -f /tmp/stopped-foundry.service ]; then
  pass "Foundry not up after the write: the old database is back and both are started"
else fail "broken world (rc $rc): $out; $(stops)"; fi

# 9. the Assistant GM not joining is reported, the change stays (it cannot be caused by it)
fresh_pi
touch /tmp/gm-nojoin /tmp/nolink
run_tty "$NEW_PASS" "$NEW_PASS"
if [ "$rc" = 1 ] && grep -q 'has not joined' <<<"$out" && opens TestGM "$NEW_PASS"; then
  pass "no join: warned and exit 1, the new password stays"
else fail "no join (rc $rc): $out"; fi

# 10. a second Ctrl-C while the old database is being put back does not cut it short
fresh_pi
cat >"$BIN/cp" <<'EOF'
#!/usr/bin/env bash
if [ -f /tmp/int-in-rollback ] && [[ "${*: -1}" == *.restore ]]; then
  : >/tmp/int-sent
  pkill -INT -f '^bash /tmp/stage/set-user-password.sh'
  /bin/sleep 0.5
fi
exec /usr/bin/cp "$@"
EOF
chmod 755 "$BIN/cp"
rm -f /tmp/int-sent
touch /tmp/world-broken /tmp/int-in-rollback
run_tty "$NEW_PASS" "$NEW_PASS"
rm -f "$BIN/cp"
if [ "$rc" != 0 ] && [ -f /tmp/int-sent ] && grep -q 'the old users database is back' <<<"$out" && same_file && [ ! -f /tmp/stopped-foundry.service ] &&
  [ ! -e "$users.restore" ]; then
  pass "Ctrl-C during the way back: it still finishes and starts both"
else fail "interrupted rollback (rc $rc): $out; $(stops)"; fi

# 11. undo refuses a backup of another world
fresh_pi
run_tty "$NEW_PASS" "$NEW_PASS"
b="$(basename "$(backup_dir)")"
mkdir -p "$data/worlds/strahd-kit/data/users"
echo '{}' >"$data/worlds/strahd-kit/world.json"
cp "$users/fake-docs.json" "$data/worlds/strahd-kit/data/users/"
: >/tmp/calls
run MODE=undo BACKUP="$b" WORLD=strahd-kit
if [ "$rc" != 0 ] && grep -q "is not of 'TestGM' in strahd-kit" <<<"$out" && opens TestGM "$NEW_PASS" && [ -z "$(stops)" ]; then
  pass "undo: a backup of another world is refused"
else fail "other world's backup (rc $rc): $out; $(stops)"; fi

# 12. a password with a quote is kept readable; another user's password is not kept
fresh_pi
run_tty "it's \$HOME # 1" "it's \$HOME # 1"
if [ "$rc" = 0 ] && [ "$(kept TEST_GM_PASSWORD)" = "it's \$HOME # 1" ]; then pass "a quote, a \$ and a # are kept as typed"; else fail "quoting (rc $rc): $out"; fi
fresh_pi
run_tty "$NEW_PASS" "$NEW_PASS" USER_NAME=Player
if [ "$rc" = 0 ] && opens Player "$NEW_PASS" && [ ! -e "$login" ]; then pass "another user's password is not kept"; else fail "Player (rc $rc): $out"; fi

if [ "$fails" = 0 ]; then echo "ALL SCENARIOS OK"; else
  echo "$fails scenario(s) failed"
  exit 1
fi
