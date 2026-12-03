#!/usr/bin/env bash
# The cloudflared Compose service (compose.yml, service tunnel, profile tunnel) against the REAL pinned image, ARM64, with
# a made-up token and no network. Unlike the stage scenarios in this folder it needs a Docker daemon (an ARM CI
# runner, or Docker Desktop with emulation) and runs on the host, not inside the Pi test image:
#   bash scripts/pi/container-test/tunnel-image.sh
# It uses its own compose project and the compose file's real service with one override (network_mode none, so the sandbox
# never touches the host's ports 20241 or 30000 and can never reach Cloudflare). It never binds 31414 to 31416. The token is
# a random made-up value; the checks look for it in every output a person or a log could read. The last line is
# ALL SCENARIOS OK when every one passed. Scenarios:
#   1 the profile: a rehearsal (no COMPOSE_PROFILES) lists no tunnel, COMPOSE_PROFILES=tunnel lists it, and the file pins the
#     image by tag and a sha256 digest, with the hardening the plan asks for (checked on the resolved service)
#   2 a missing token file fails the start, creates nothing at the path and leaves no container
#   3 a token file (0600 where the folder honours it): the container starts as uid 0, reads the file through --token-file and
#     names the tunnel id from it in its log (it then gives up without a network and Docker restarts it); inspect shows restart always, read-only root, all capabilities dropped,
#     no-new-privileges, a read-only token mount and no environment value that holds the token
#   4 the token is in no docker inspect, docker logs, compose output or the resolved compose config
#   5 `tunnel ready` exits non-zero while nothing is connected (the container's own healthcheck command) and 0 once /ready
#     answers 200 (a stand-in answers on the metrics address in a second sandbox)
#   6 a token that is not a token ends the container (the file is really read, the check in 3 is not a coincidence)
set -uo pipefail
. "$(dirname "${BASH_SOURCE[0]:-/nonexistent}")/lib.sh" || { echo "REFUSED: container-test/lib.sh not found"; exit 98; }

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="${REPO:-$(cd "$here/../../.." && pwd)}"
COMPOSE_FILE="$REPO/deploy/pi/compose.yml"
command -v docker >/dev/null || { echo "REFUSED: docker is needed"; exit 98; }
docker info >/dev/null 2>&1 || { echo "REFUSED: the Docker daemon does not answer"; exit 98; }
# Never on the live Pi: it would pull images and start a container outside a stage script
# (a host check only: CI runs the stack as project foundry-ai-tool-pi beside this test, so a container check would refuse there)
if [ -e /etc/foundry-ai-tool ] || [ -e /etc/systemd/system/foundry-ai-tool-cloudflared.service ]; then
  echo "REFUSED: this looks like the live Pi (/etc/foundry-ai-tool or the cloudflared unit exists here)"
  exit 98
fi
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*'
PLATFORM=linux/arm64
export DOCKER_DEFAULT_PLATFORM=$PLATFORM

# Windows Git Bash needs a mixed path for a bind source Docker Desktop reads
hostpath() { if command -v cygpath >/dev/null; then cygpath -m "$1"; else echo "$1"; fi; }

root="$(mktemp -d)"
P="tunnelimgtest$$"
S="tunnelimgstub$$"
cleanup() {
  docker compose -p "$P" -f "$(hostpath "$COMPOSE_FILE")" --profile tunnel down --remove-orphans >/dev/null 2>&1
  docker rm -f "$S" "${P}-ready" >/dev/null 2>&1
  vm "rm -rf ${etc_in_vm:?}" >/dev/null 2>&1
  rm -rf "${root:?}"
}
trap cleanup EXIT

# the pin: read from the compose file, so the test follows a bump
IMAGE="$(grep -E '^[[:space:]]+image: cloudflare/cloudflared:' "$COMPOSE_FILE" | head -1 | sed -E 's/^[[:space:]]+image:[[:space:]]+//')"
[ -n "$IMAGE" ] || { echo "FAIL: no cloudflared image line in compose.yml"; exit 1; }

# random made-up token: base64 of the JSON shape cloudflared parses (account tag, tunnel id, secret)
rnd() { od -An -N16 -tx1 /dev/urandom | tr -d ' \n'; }
acct="$(rnd)"
tid="$(rnd | sed -E 's/^(.{8})(.{4})(.{4})(.{4})(.{12}).*$/\1-\2-\3-\4-\5/')"
sec="$(rnd)$(rnd)"
token="$(printf '{"a":"%s","t":"%s","s":"%s"}' "$acct" "$tid" "$sec" | base64 | tr -d '\n')"
# the strings that must never show: the whole token, and its secret part
secrets=("$token" "$sec")

# The token folder lives in the Docker ENGINE's /tmp (the VM's on Docker Desktop, the host's on Linux), made through a helper
# container, so root-only modes and the missing-file rule behave as on the Pi (a Windows folder shared into the VM ignores both).
BB=busybox:1.37
etc="/tmp/tunnelimg-etc-$$"
vm() { docker run --rm --platform $PLATFORM -v /tmp:/h "$BB" sh -c "$1"; }
vm "mkdir -p ${etc/#\/tmp/\/h}" || { echo "REFUSED: cannot prepare a folder through the engine"; exit 98; }
etc_in_vm="${etc/#\/tmp/\/h}"
put_token() { printf '%s' "$1" | docker run -i --rm --platform $PLATFORM -v /tmp:/h "$BB" sh -c "umask 077; cat >$etc_in_vm/cloudflared-token; chown 0:0 $etc_in_vm/cloudflared-token; chmod 600 $etc_in_vm/cloudflared-token"; }
mkdir -p "$root/data" "$root/apps"
cat >"$root/sandbox.yml" <<'EOF'
services:
  tunnel:
    network_mode: none
EOF
export FOUNDRY_UID=1000 FOUNDRY_GID=1000 TOOL_ETC_DIR="$etc" TOOL_DATA_DIR="$(hostpath "$root/data")" \
  FOUNDRY_DATA_DIR="$(hostpath "$root/data")" FOUNDRY_APP_DIR="$(hostpath "$root/apps")"
dc() { docker compose -p "$P" -f "$(hostpath "$COMPOSE_FILE")" -f "$(hostpath "$root/sandbox.yml")" "$@"; }

leaks() { # leaks <file>: succeeds when a secret string is in the file
  local s
  for s in "${secrets[@]}"; do grep -qF -- "$s" "$1" && return 0; done
  return 1
}
cid() { dc --profile tunnel ps -aq tunnel 2>/dev/null | head -1; }

# --- 1 the profile and the resolved service (only the tunnel service is read out of the config; it holds no value of the token)
list_off="$(COMPOSE_PROFILES='' dc config --services 2>&1)"
list_on="$(COMPOSE_PROFILES=tunnel dc config --services 2>&1)"
if ! grep -qx tunnel <<<"$list_off" && grep -qx tunnel <<<"$list_on"; then pass "1 a rehearsal lists no tunnel service, the tunnel profile does"; else fail "1 profile: off=[$list_off] on=[$list_on]"; fi
dc --profile tunnel config --format json >"$root/config.json" 2>"$root/config.err"
node --input-type=module -e '
import { readFileSync } from "node:fs";
const svc = JSON.parse(readFileSync(process.argv[1], "utf8")).services.tunnel;
const bad = [];
if (!/^cloudflare\/cloudflared:[0-9][0-9.]*@sha256:[0-9a-f]{64}$/.test(svc.image)) bad.push("image not pinned by tag and digest: " + svc.image);
if (svc.restart !== "always") bad.push("restart " + svc.restart);
if (String(svc.user) !== "0:0") bad.push("user " + svc.user);
if (JSON.stringify(svc.cap_drop) !== "[\"ALL\"]") bad.push("cap_drop");
if (svc.read_only !== true) bad.push("read_only");
if (!(svc.security_opt || []).includes("no-new-privileges:true")) bad.push("no-new-privileges");
if (svc.depends_on) bad.push("depends_on");
if (!(svc.profiles || []).includes("tunnel") || svc.profiles.length !== 1) bad.push("profiles");
const cmd = svc.command.join(" ");
if (/(^| )--token( |=|$)/.test(cmd)) bad.push("token on the command line");
if (!cmd.includes("--token-file /run/secrets/tunnel-token") || !cmd.includes("--metrics 127.0.0.1:20241") || !cmd.includes("--no-autoupdate")) bad.push("command " + cmd);
if (JSON.stringify(svc.environment ?? {}) !== "{}") bad.push("environment is not empty");
if (svc.env_file) bad.push("env_file");
const v = svc.volumes ?? [];
if (v.length !== 1 || v[0].read_only !== true || v[0].bind?.create_host_path !== false || v[0].target !== "/run/secrets/tunnel-token" || !String(v[0].source).endsWith("/cloudflared-token")) bad.push("volumes " + JSON.stringify(v));
const t = (svc.healthcheck?.test ?? []).join(" ");
if (t !== "CMD cloudflared tunnel --metrics 127.0.0.1:20241 ready") bad.push("healthcheck " + t);
if (bad.length) { console.log(bad.join("; ")); process.exit(1); }
' "$(hostpath "$root/config.json")"
if [ $? -eq 0 ]; then pass "1 the resolved service is pinned and hardened as planned"; else fail "1 resolved service (see the line above)"; fi

# --- 2 a missing token file
out2="$root/up-missing.txt"
dc --profile tunnel up -d tunnel >"$out2" 2>&1
rc=$?
exists=no
vm "test -e $etc_in_vm/cloudflared-token" && exists=yes
if [ $rc -ne 0 ] && [ "$exists" = no ] && [ -z "$(cid)" ]; then pass "2 a missing token file fails the start, creates nothing and leaves no container"; else fail "2 missing token: rc=$rc exists=$exists container=[$(cid)]: $(tail -2 "$out2")"; fi

# --- 3 a token file (root:root 0600, made inside the engine)
put_token "$token"
modes="$(vm "stat -c '%u:%g %a' $etc_in_vm/cloudflared-token")"
[ "$modes" = "0:0 600" ] || fail "3 the token file is not root 0600: $modes"
out3="$root/up.txt"
if ! dc --profile tunnel up -d tunnel >"$out3" 2>&1; then fail "3 the container did not start: $(tail -3 "$out3")"; fi
sleep 12
c="$(cid)"
if [ -n "$c" ]; then
  state="$(docker inspect -f '{{.State.Status}}' "$c")"
  docker inspect "$c" >"$root/inspect.json"
  docker logs "$c" >"$root/logs.txt" 2>&1
  info="$(docker inspect -f 'user={{.Config.User}} restart={{.HostConfig.RestartPolicy.Name}} ro={{.HostConfig.ReadonlyRootfs}} capdrop={{.HostConfig.CapDrop}} sec={{.HostConfig.SecurityOpt}} net={{.HostConfig.NetworkMode}}' "$c")"
  mount_ro="$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/run/secrets/tunnel-token"}}{{.RW}}{{end}}{{end}}' "$c")"
  env_names="$(docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$c" | cut -d= -f1 | grep -vE '^$|^(PATH|SSL_CERT_FILE|HOME|NO_AUTOUPDATE)$' | tr '\n' ' ')" # the image's own defaults, none of them ours
  # With no network cloudflared gives up and Docker restarts it (restart: always), so running and restarting are both fine here
  if { [ "$state" = running ] || [ "$state" = restarting ]; } && grep -q 'user=0:0' <<<"$info" && grep -q 'restart=always' <<<"$info" && grep -q 'ro=true' <<<"$info" \
    && grep -q 'capdrop=\[ALL\]' <<<"$info" && grep -q 'no-new-privileges' <<<"$info" && [ "$mount_ro" = false ] && [ -z "$env_names" ]; then
    pass "3 the container runs as uid 0, hardened, with a read-only token mount and no environment value ($info)"
  else
    fail "3 container state=$state $info mount_rw=$mount_ro env=[$env_names]"
  fi
  if grep -q "Starting tunnel tunnelID=$tid" "$root/logs.txt" && ! grep -qiE 'token (is )?(not valid|invalid)|failed to (read|parse)|error parsing|no such file|permission denied' "$root/logs.txt"; then
    pass "3 the token file was read (the log names the tunnel id from it, no token or permission error)"
  else fail "3 the log complains about the token: $(grep -iE 'token|permission|no such' "$root/logs.txt" | head -3)"; fi
else
  fail "3 no container after up"
  : >"$root/inspect.json"; : >"$root/logs.txt"
fi

# --- 4 the token is in no output
bad=""
for f in "$out2" "$out3" "$root/inspect.json" "$root/logs.txt" "$root/config.json" "$root/config.err"; do leaks "$f" && bad="$bad $(basename "$f")"; done
dc --profile tunnel ps -a >"$root/ps.txt" 2>&1
dc --profile tunnel logs --no-color tunnel >"$root/composelogs.txt" 2>&1
for f in "$root/ps.txt" "$root/composelogs.txt"; do leaks "$f" && bad="$bad $(basename "$f")"; done
if [ -z "$bad" ]; then pass "4 the token is in no docker inspect, docker logs, compose output or resolved config"; else fail "4 the token shows in:$bad"; fi

# --- 5 tunnel ready: not connected, then ready
if [ -n "${c:-}" ]; then
  docker exec "$c" cloudflared tunnel --metrics 127.0.0.1:20241 ready >"$root/ready1.txt" 2>&1
  rc1=$?
  if [ $rc1 -ne 0 ]; then pass "5 tunnel ready exits non-zero while nothing is connected (exit $rc1)"; else fail "5 tunnel ready exited 0 with no connection"; fi
else fail "5 no container to ask"; fi
# a stand-in /ready on 127.0.0.1:20241 in a sandbox of its own, asked with the image's own command
docker run -d --rm --name "$S" --network none --platform $PLATFORM --entrypoint "" busybox:1.37 \
  sh -c 'mkdir -p /www && echo "{\"status\":200,\"readyConnections\":4}" >/www/ready && exec httpd -f -p 127.0.0.1:20241 -h /www' >/dev/null 2>&1
sleep 3
docker run --rm --name "${P}-ready" --network "container:$S" --platform $PLATFORM "$IMAGE" tunnel --metrics 127.0.0.1:20241 ready >"$root/ready2.txt" 2>&1
rc2=$?
if [ $rc2 -eq 0 ]; then pass "5 tunnel ready exits 0 once /ready answers 200"; else fail "5 tunnel ready exit $rc2 against a 200: $(tail -2 "$root/ready2.txt")"; fi

# --- 6 a token that is not a token ends the container
dc --profile tunnel down --remove-orphans >/dev/null 2>&1
put_token "not-a-token"
dc --profile tunnel up -d tunnel >/dev/null 2>&1
sleep 8
c6="$(cid)"
st6="$(docker inspect -f '{{.State.Status}} restarts={{.RestartCount}}' "$c6" 2>/dev/null)"
docker logs "$c6" >"$root/logs6.txt" 2>&1
# cloudflared's own complaint about the file's content, and never a tunnel start (a good token logs "Starting tunnel")
if [ -n "$c6" ] && grep -qiE 'token.*(not valid|invalid)|invalid.*token|cannot (decode|parse)|failed to (decode|parse)' "$root/logs6.txt" \
  && ! grep -q 'Starting tunnel tunnelID=' "$root/logs6.txt" && { [ "${st6%% *}" != running ] || [ "${st6##*=}" -gt 0 ]; }; then
  pass "6 a bad token is refused by cloudflared ($st6): the file is really read"
else fail "6 bad token: container [$c6] state [$st6]: $(head -3 "$root/logs6.txt")"; fi

echo
if [ "$fails" -eq 0 ]; then echo "ALL SCENARIOS OK"; else echo "FAILED: $fails"; exit 1; fi
