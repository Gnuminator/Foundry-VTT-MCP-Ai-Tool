#!/usr/bin/env bash
# The Syncthing Compose service (compose.yml, service syncthing, profile syncthing) against the REAL pinned image, ARM64, with a
# 1.29.5 home made by the same image. Like tunnel-image.sh it needs a Docker daemon (an ARM CI runner, or Docker Desktop with
# emulation) and runs on the host, not inside the Pi test image:
#   bash scripts/pi/container-test/syncthing-image.sh
# It uses its own compose project and the compose file's real service with one override (network_mode none, so the sandbox never
# touches the host's ports 22000, 21027 or 8384 and never reaches a peer or a relay). It never binds 31414 to 31416. The data
# folders live in the Docker ENGINE's /tmp (made through a helper container) so owners and modes are Linux's, as on the Pi. The
# last line is ALL SCENARIOS OK when every one passed. Scenarios:
#   1 the profile: a rehearsal (no COMPOSE_PROFILES) lists no syncthing, COMPOSE_PROFILES=syncthing lists it; the resolved service
#     is pinned by tag and digest, runs as FOUNDRY_UID:FOUNDRY_GID, has no-new-privileges, cpu_shares 256, the unit's flags and
#     home, the loopback GUI address, STNOUPGRADE, exactly two data mounts plus /etc/localtime read-only, and no depends_on, ports
#     or env_file
#   2 a missing home or vault folder fails the start and creates nothing (create_host_path false)
#   3 a 1.29.5 home with a device identity (made by the image): the container runs as uid 988 under no-new-privileges, the device ID
#     it reports is the one in the home, the version is 1.29.5, and everything it writes is owned by 988
#   4 curl is in the image and /rest/noauth/health answers OK; Docker reports the container healthy
#   5 after a folder is added and the container recreated: the folder, the device ID and the GUI address are still the same
#     (the home keeps its identity, folders and options across a container's life)
set -uo pipefail
. "$(dirname "${BASH_SOURCE[0]:-/nonexistent}")/lib.sh" || { echo "REFUSED: container-test/lib.sh not found"; exit 98; }

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="${REPO:-$(cd "$here/../../.." && pwd)}"
COMPOSE_FILE="$REPO/deploy/pi/compose.yml"
command -v docker >/dev/null || { echo "REFUSED: docker is needed"; exit 98; }
docker info >/dev/null 2>&1 || { echo "REFUSED: the Docker daemon does not answer"; exit 98; }
# Never on the live Pi: a host check only (CI runs the stack as project foundry-ai-tool-pi beside this test)
if [ -e /etc/foundry-ai-tool ] || [ -e /etc/systemd/system/foundry-ai-tool-syncthing.service ]; then
  echo "REFUSED: this looks like the live Pi (/etc/foundry-ai-tool or the Syncthing unit exists here)"
  exit 98
fi
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*'
PLATFORM=linux/arm64
export DOCKER_DEFAULT_PLATFORM=$PLATFORM
hostpath() { if command -v cygpath >/dev/null; then cygpath -m "$1"; else echo "$1"; fi; }

root="$(mktemp -d)"
P="syncimgtest$$"
BB=busybox:1.37
data="/tmp/syncimg-data-$$"
data_in_vm="${data/#\/tmp/\/h}"
vm() { docker run --rm --platform $PLATFORM -v /tmp:/h "$BB" sh -c "$1"; }
cleanup() {
  docker compose -p "$P" -f "$(hostpath "$COMPOSE_FILE")" -f "$(hostpath "$root/sandbox.yml")" --profile syncthing down --remove-orphans >/dev/null 2>&1
  vm "rm -rf ${data_in_vm:?}" >/dev/null 2>&1
  rm -rf "${root:?}"
}
trap cleanup EXIT

IMAGE="$(grep -oE 'syncthing/syncthing:[0-9][0-9.]*@sha256:[0-9a-f]{64}' "$COMPOSE_FILE" | head -1)"
[ -n "$IMAGE" ] || { echo "FAIL: no pinned syncthing image line in compose.yml"; exit 1; }
VERSION="${IMAGE#*:}"
VERSION="${VERSION%%@*}"

cat >"$root/sandbox.yml" <<'EOF'
services:
  syncthing:
    network_mode: none
EOF
UID_=988
export FOUNDRY_UID=$UID_ FOUNDRY_GID=$UID_ TOOL_DATA_DIR="$data" TOOL_ETC_DIR="$data" FOUNDRY_DATA_DIR="$(hostpath "$root")" FOUNDRY_APP_DIR="$(hostpath "$root")"
dc() { docker compose -p "$P" -f "$(hostpath "$COMPOSE_FILE")" -f "$(hostpath "$root/sandbox.yml")" "$@"; }
cid() { dc --profile syncthing ps -aq syncthing 2>/dev/null | head -1; }
st() { docker exec "$1" /bin/syncthing cli --home="$data/syncthing" "${@:2}"; }

# --- 1 the profile and the resolved service
list_off="$(COMPOSE_PROFILES='' dc config --services 2>&1)"
list_on="$(COMPOSE_PROFILES=syncthing dc config --services 2>&1)"
if ! grep -qx syncthing <<<"$list_off" && grep -qx syncthing <<<"$list_on"; then pass "1 a rehearsal lists no syncthing service, the syncthing profile does"; else fail "1 profile: off=[$list_off] on=[$list_on]"; fi
dc --profile syncthing config --format json >"$root/config.json" 2>"$root/config.err"
node --input-type=module -e '
import { readFileSync } from "node:fs";
const [file, data] = process.argv.slice(1);
const svc = JSON.parse(readFileSync(file, "utf8")).services.syncthing;
const bad = [];
if (!/^syncthing\/syncthing:[0-9][0-9.]*@sha256:[0-9a-f]{64}$/.test(svc.image)) bad.push("image not pinned by tag and digest: " + svc.image);
if (String(svc.user) !== "988:988") bad.push("user " + svc.user);
if (!(svc.security_opt || []).includes("no-new-privileges:true")) bad.push("no-new-privileges");
if (Number(svc.cpu_shares) !== 256) bad.push("cpu_shares " + svc.cpu_shares);
if (svc.network_mode !== "none" && svc.network_mode !== "host") bad.push("network_mode " + svc.network_mode);
if (svc.depends_on) bad.push("depends_on");
if (svc.env_file) bad.push("env_file");
if (svc.ports) bad.push("ports");
if (!(svc.profiles || []).includes("syncthing") || svc.profiles.length !== 1) bad.push("profiles");
const cmd = svc.command.join(" ");
const want = ["serve","--no-browser", "--no-restart", "--no-default-folder", "--skip-port-probing", "--no-upgrade", "--home=" + data + "/syncthing", "--gui-address=127.0.0.1:8384"];
for (const w of want) if (!cmd.includes(w)) bad.push("command lacks " + w + ": " + cmd);
const env = svc.environment ?? {};
if (env.STNOUPGRADE !== "1" || env.HOME !== data || env.STGUIADDRESS !== "127.0.0.1:8384") bad.push("environment " + JSON.stringify(env));
const v = svc.volumes ?? [];
const targets = v.map(x => x.target).sort();
if (JSON.stringify(targets) !== JSON.stringify([data + "/obsidian", data + "/syncthing", "/etc/localtime"].sort())) bad.push("volume targets " + targets);
for (const x of v) {
  if (x.target === "/etc/localtime") { if (x.read_only !== true) bad.push("localtime is not read-only"); }
  else if (x.bind?.create_host_path !== false || x.read_only === true || x.source !== x.target) bad.push("data mount " + JSON.stringify(x));
}
const t = (svc.healthcheck?.test ?? []).join(" ");
if (!t.startsWith("CMD curl ") || !t.includes("http://127.0.0.1:8384/rest/noauth/health")) bad.push("healthcheck " + t);
if (bad.length) { console.log(bad.join("; ")); process.exit(1); }
' "$(hostpath "$root/config.json")" "$data"
if [ $? -eq 0 ]; then pass "1 the resolved service is pinned, same user, same flags and home, two data mounts only"; else fail "1 resolved service (see the line above)"; fi

# --- 2 a missing home or vault folder
out2="$root/up-missing.txt"
dc --profile syncthing up -d syncthing >"$out2" 2>&1
rc=$?
exists=no
vm "test -e $data_in_vm/syncthing || test -e $data_in_vm/obsidian" && exists=yes
if [ $rc -ne 0 ] && [ "$exists" = no ] && [ -z "$(cid)" ]; then pass "2 a missing home or vault folder fails the start, creates nothing and leaves no container"; else fail "2 missing folders: rc=$rc exists=$exists container=[$(cid)]: $(tail -2 "$out2")"; fi

# --- 3 a 1.29.5 home with a device identity, made by the image itself
vm "mkdir -p $data_in_vm/syncthing $data_in_vm/obsidian/gm && chown -R $UID_:$UID_ $data_in_vm && chmod 700 $data_in_vm/syncthing" || { echo "REFUSED: cannot prepare folders"; exit 98; }
docker run --rm --platform $PLATFORM --user $UID_:$UID_ -v /tmp:/h -e HOME="$data" -e STGUIADDRESS=127.0.0.1:8384 --entrypoint /bin/syncthing "$IMAGE" generate --home="$data_in_vm/syncthing" --no-default-folder >"$root/generate.txt" 2>&1
docker run --rm --platform $PLATFORM --user $UID_:$UID_ -v /tmp:/h --entrypoint /bin/syncthing "$IMAGE" --device-id --home="$data_in_vm/syncthing" >"$root/id.txt" 2>&1
devid="$(tr -d '\r\n ' <"$root/id.txt")"
[[ "$devid" =~ ^([A-Z0-9]{7}-){7}[A-Z0-9]{7}$ ]] || { fail "3 no device id from the generated home: $(head -3 "$root/id.txt")"; devid=""; }
# the home as the unit has it: the loopback GUI address and no folder yet (the image's `generate` leaves a default folder: removed)
out3="$root/up.txt"
if ! dc --profile syncthing up -d syncthing >"$out3" 2>&1; then fail "3 the container did not start: $(tail -3 "$out3")"; fi
sleep 15
c="$(cid)"
if [ -n "$c" ]; then
  info="$(docker inspect -f 'user={{.Config.User}} state={{.State.Status}} sec={{.HostConfig.SecurityOpt}} restart={{.HostConfig.RestartPolicy.Name}}' "$c")"
  uid_in="$(docker exec "$c" id -u 2>/dev/null)"
  if grep -q 'user=988:988' <<<"$info" && grep -q 'state=running' <<<"$info" && grep -q 'no-new-privileges' <<<"$info" && [ "$uid_in" = "$UID_" ]; then
    pass "3 the container runs as uid $UID_ under no-new-privileges ($info)"
  else fail "3 container: $info uid_in=[$uid_in]; logs: $(docker logs "$c" 2>&1 | tail -3)"; fi
  ver="$(docker exec "$c" /bin/syncthing --version 2>&1 | head -1)"
  if [[ "$ver" == *"v$VERSION "* ]]; then pass "3 the version is $VERSION"; else fail "3 version: $ver"; fi
  got_id="$(st "$c" show system 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{console.log(JSON.parse(s).myID)}catch{}})')"
  if [ -n "$devid" ] && [ "$got_id" = "$devid" ]; then pass "3 the device ID it reports is the one in the home"; else fail "3 device id: home=[$devid] container=[$got_id]; logs: $(docker logs "$c" 2>&1 | tail -3)"; fi
  other="$(vm "find $data_in_vm -not -user $UID_ | head -3")"
  if [ -z "$other" ]; then pass "3 everything under the data folders is owned by $UID_"; else fail "3 files not owned by $UID_: $other"; fi
else fail "3 no container after up"; fi

# --- 4 curl, the health endpoint, Docker's own verdict
if [ -n "${c:-}" ]; then
  h="$(docker exec "$c" curl -fsS -m 5 http://127.0.0.1:8384/rest/noauth/health 2>&1)"
  if grep -q '"OK"' <<<"$h"; then pass "4 curl is in the image and /rest/noauth/health answers OK"; else fail "4 health endpoint: $h"; fi
  status=""
  for _ in $(seq 1 30); do
    status="$(docker inspect -f '{{.State.Health.Status}}' "$c" 2>/dev/null)"
    [ "$status" = healthy ] && break
    sleep 6
  done
  if [ "$status" = healthy ]; then pass "4 Docker reports the container healthy"; else fail "4 health status [$status]"; fi
else fail "4 no container to ask"; fi

# --- 5 a folder added, the container recreated: identity, folder and GUI address stay
if [ -n "${c:-}" ]; then
  st "$c" config folders add --id foundry-gm-vault --label "Foundry GM vault" --path "$data/obsidian/gm" >/dev/null 2>&1
  gui_before="$(st "$c" config gui raw-address get 2>/dev/null | tr -d '\r\n')"
  dc --profile syncthing up -d --force-recreate syncthing >"$root/up5.txt" 2>&1
  sleep 15
  c2="$(cid)"
  folders="$(st "$c2" config folders list 2>/dev/null | tr -d '\r')"
  id2="$(st "$c2" show system 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{console.log(JSON.parse(s).myID)}catch{}})')"
  gui_after="$(st "$c2" config gui raw-address get 2>/dev/null | tr -d '\r\n')"
  if [ -n "$c2" ] && [ "$c2" != "$c" ] && grep -qx foundry-gm-vault <<<"$folders" && [ "$id2" = "$devid" ] && [ "$gui_after" = "127.0.0.1:8384" ] && [ "$gui_before" = "$gui_after" ]; then
    pass "5 a recreated container keeps the device ID, the folder and the GUI address (127.0.0.1:8384)"
  else
    home_id_after="$(docker run --rm --platform $PLATFORM --user $UID_:$UID_ -v /tmp:/h --entrypoint /bin/syncthing "$IMAGE" --device-id --home="$data_in_vm/syncthing" 2>&1 | tr -d '\r\n ')"
    fail "5 first id=[$devid] home id now=[$home_id_after] after recreate: new=$([ "$c2" != "$c" ] && echo yes || echo no) folders=[$folders] id=[$id2] gui before=[$gui_before] after=[$gui_after]"; fi
else fail "5 no container to recreate"; fi

echo
if [ "$fails" -eq 0 ]; then echo "ALL SCENARIOS OK"; else echo "FAILED: $fails"; exit 1; fi
