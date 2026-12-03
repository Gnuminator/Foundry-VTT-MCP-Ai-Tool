#!/usr/bin/env bash
# Writes /etc/foundry-ai-tool/dashboard-access.env (the dashboard's Cloudflare Access settings and the
# GM token) and restarts the dashboard (on the Docker stack: recreates the dashboard container, D-153). docs/dev/REMOTE-ACCESS.md, Part C, step 10.
#
# YOU run this, in your own SSH session, AFTER the `cogm` Access application exists (you need its AUD tag).
# Stage 5 already adds the line that makes the dashboard read this file; on an older Pi the check below
# stops and says so. Claude does not run it. It needs lib.sh and lib-stack.sh beside it (for the players-online and
# recording checks and the Compose helpers), so copy all three over and run it with a terminal:
#   scp scripts\pi\remote\lib.sh scripts\pi\remote\lib-stack.sh scripts\pi\remote\set-dashboard-access.sh foundry-pi:/tmp/
#   ssh -t foundry-pi bash /tmp/set-dashboard-access.sh
# On a Pi that runs the stack as containers (use_stack in lib-stack.sh finds out) the same file is written, the allowed hosts also go
# into deploy/pi/.env (compose's environment: wins over an env_file, so that is the value the container gets), and the dashboard
# container is RECREATED (a restart would keep the old values); only the dashboard is touched. The token is never printed
# except once on the terminal, as before.
# Restarting a running dashboard drops the GM's and the players' dashboard pages, so it refuses while players are
# online in Foundry or a Discord recording runs (before it asks for anything). To go on anyway:
#   ssh -t foundry-pi FORCE=1 bash /tmp/set-dashboard-access.sh
# It asks for what it needs; each can also be given as an option (--team, --aud, --emails, --host,
# --ts-name). The GM token is made here (under umask 077) and shown once, on the terminal only. An
# existing token is kept unless you add --rotate-token (the GM then opens the one-time link again).
#
# What it writes (root:foundry, 0640, replaced whole in one step):
#   CF_ACCESS_TEAM_DOMAIN  <team>.cloudflareaccess.com
#   CF_ACCESS_AUD          the cogm Access application's Application Audience tag
#   GM_EMAILS              who is the GM when they come through Cloudflare
#   DASHBOARD_ALLOWED_HOSTS  <the Pi's Tailscale name>,<cogm host>  (this file's value replaces the unit's)
#   GM_DASHBOARD_TOKEN     lets the GM in over Tailscale, where there is no Cloudflare login

lib="$(dirname "${BASH_SOURCE[0]}")/lib.sh"
[ -f "$lib" ] || {
  echo "ERROR: $lib is missing: copy lib.sh next to this script (see the top of this file)" >&2
  exit 1
}
libstack="$(dirname "${BASH_SOURCE[0]}")/lib-stack.sh"
[ -f "$libstack" ] || {
  echo "ERROR: $libstack is missing: copy lib-stack.sh next to this script (see the top of this file)" >&2
  exit 1
}
# shellcheck source=lib.sh
. "$lib"
# shellcheck source=lib-stack.sh
. "$libstack"
# lib.sh sets umask 022; this script writes the GM token, so it is strict again (the settings file gets its mode below).
umask 077

file="$TOOL_ETC/dashboard-access.env"
unit=foundry-ai-tool-dashboard.service
UNIT_DIR="${UNIT_DIR:-/etc/systemd/system}" # a test sandbox sets it

team="" aud="" emails="" host="" ts_name="" rotate=0
while [ "$#" -gt 0 ]; do
  case "$1" in
    --team) team="${2:-}"; shift 2 ;;
    --aud) aud="${2:-}"; shift 2 ;;
    --emails) emails="${2:-}"; shift 2 ;;
    --host) host="${2:-}"; shift 2 ;;
    --ts-name) ts_name="${2:-}"; shift 2 ;;
    --rotate-token) rotate=1; shift ;;
    *) die "unknown option: $1 (use --team, --aud, --emails, --host, --ts-name, --rotate-token)" ;;
  esac
done

need_lib_stack
require_root
use_stack "set-dashboard-access (it restarts or recreates the dashboard)"
# Before anything is asked or checked: a refusal costs nothing then (a stopped dashboard needs no check).
if [ "$STACK" = containers ]; then
  rc=0
  svc_active dashboard || rc=$?
  [ "$rc" != 2 ] || die "the Docker daemon does not answer, so whether the dashboard container runs is unknown. Look at: systemctl status docker. Nothing was changed"
  [ "$rc" != 0 ] || require_quiet "recreating the dashboard container (it drops the dashboard pages that are open)"
else
  require_quiet_if_active "$unit" "restarting the dashboard (it drops the dashboard pages that are open)"
fi
[ -d "$TOOL_ETC" ] || die "$TOOL_ETC is missing: run stage 1 first"
id "$FOUNDRY_USER" >/dev/null 2>&1 || die "the $FOUNDRY_USER user is missing: run stage 1 first"
if [ "$STACK" = containers ]; then
  [ -f "$(stack_dir)/compose.yml" ] || die "$(stack_dir)/compose.yml is missing: run stage 5 first"
  grep -q 'dashboard-access\.env' "$(stack_dir)/compose.yml" ||
    die "deploy/pi/compose.yml does not read dashboard-access.env yet: run stage 5 again first (with TOOL_REF set to the build already on the Pi)"
  [ -f "$(stack_dir)/.env" ] || die "$(stack_dir)/.env is missing: run stage 23 first (it writes the compose settings). Nothing was changed"
else
  [ -f "$UNIT_DIR/$unit" ] || die "$unit is missing: run stage 5 first"
  grep -q "^EnvironmentFile=-$file\$" "$UNIT_DIR/$unit" ||
    die "the dashboard service does not read $file yet: run stage 5 again first (with TOOL_REF set to the build already on the Pi; see Part C, step 10 in detail, part 1)"
fi

# True when a terminal can really be opened (the file exists even without one).
have_tty() { { : </dev/tty >/dev/tty; } 2>/dev/null; }

ask() { # ask <variable> <prompt>: asks on the terminal when the variable is still empty
  local name="$1" prompt="$2" value
  if [ -z "${!name}" ]; then
    have_tty || die "no terminal and no --${name//_/-} given: connect with ssh -t"
    IFS= read -r -p "$prompt" value </dev/tty
    printf -v "$name" '%s' "$value"
  fi
}

# The Pi's Tailscale name, if it can be read.
if [ -z "$ts_name" ] && command -v tailscale >/dev/null 2>&1 && [ -x "$NODE_DIR/bin/node" ] &&
  tailscale status >/dev/null 2>&1; then
  ts_name="$(tailscale status --json | "$NODE_DIR/bin/node" -e \
    'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const n=JSON.parse(s).Self?.DNSName||"";process.stdout.write(n.replace(/\.$/,""))})' 2>/dev/null || true)"
fi

say "the settings"
ask team "Cloudflare team name or domain (the part before .cloudflareaccess.com): "
ask aud "The cogm application's Application Audience (AUD) tag: "
ask emails "GM email addresses, separated by commas: "
ask host "The dashboard's public name (for example cogm.example.com): "
if [ -z "$ts_name" ]; then
  ask ts_name "The Pi's Tailscale name (for example foundry-pi.tail1234.ts.net; Enter to skip): "
fi

team="$(printf '%s' "$team" | tr 'A-Z' 'a-z' | tr -d '[:space:]' | sed -e 's#^https\?://##' -e 's#/*$##')"
case "$team" in *.cloudflareaccess.com) ;; *) team="$team.cloudflareaccess.com" ;; esac
printf '%s' "$team" | grep -Eq '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.cloudflareaccess\.com$' ||
  die "the team name '$team' is not valid (letters, digits, dashes)"
aud="$(printf '%s' "$aud" | tr -d '[:space:]')"
printf '%s' "$aud" | grep -Eq '^[A-Za-z0-9]{32,128}$' ||
  die "the AUD tag must be 32 to 128 letters and digits (copy it from the application's overview page in Cloudflare)"
emails="$(printf '%s' "$emails" | tr 'A-Z' 'a-z' | tr -d '[:space:]')"
[ -n "$emails" ] || die "give at least one GM email"
IFS=',' read -r -a email_list <<<"$emails"
for e in "${email_list[@]}"; do
  printf '%s' "$e" | grep -Eq '^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$' || die "'$e' is not a valid email address"
done
host="$(printf '%s' "$host" | tr 'A-Z' 'a-z' | tr -d '[:space:]')"
printf '%s' "$host" | grep -Eq '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' ||
  die "'$host' is not a valid host name"
ts_name="$(printf '%s' "$ts_name" | tr 'A-Z' 'a-z' | tr -d '[:space:]')"
if [ -n "$ts_name" ]; then
  printf '%s' "$ts_name" | grep -Eq '^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$' || die "'$ts_name' is not a valid Tailscale name"
  hosts="$ts_name,$host"
else
  warn "no Tailscale name: the dashboard will answer only to $host (the GM's Tailscale address would show 421)"
  hosts="$host"
fi
if [ "$STACK" = containers ] && [ -f "$TOOL_ETC/player-connector.env" ] && [ -f "$TOOL_ETC/player-connector.hosts" ]; then
  # Stage 30 added the player hosts to this list and to deploy/pi/.env; replacing both whole would answer the players with 421.
  while IFS= read -r ph; do
    ph="$(printf '%s' "$ph" | tr 'A-Z' 'a-z' | tr -d '[:space:]')"
    printf '%s' "$ph" | grep -Eq '^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$' || continue
    case ",$hosts," in *",$ph,"*) ;; *) hosts="$hosts,$ph" ;; esac
  done <"$TOOL_ETC/player-connector.hosts"
fi
ok "team $team, host $host, GM emails ${#email_list[@]}, allowed hosts $hosts"

say "the GM token"
token=""
if [ "$rotate" = 0 ] && [ -f "$file" ]; then
  token="$(sed -n 's/^GM_DASHBOARD_TOKEN=//p' "$file" | tail -n 1)"
fi
new_token=0
if [ -z "$token" ]; then
  token="$(head -c 24 /dev/urandom | base64 | tr '+/' '-_' | tr -d '=\n')"
  [ "${#token}" -ge 30 ] || die "could not make a token"
  new_token=1
  ok "a new token was made (shown once, below)"
else
  ok "the existing token is kept (add --rotate-token to make a new one)"
fi

say "the settings file"
tmp="$(mktemp "$TOOL_ETC/.dashboard-access.env.XXXXXX")"
trap 'rm -f "${tmp:?}"' EXIT
{
  echo "# Written by scripts/pi/remote/set-dashboard-access.sh; run it again to change this (the file is replaced whole)."
  echo "# Read by the dashboard service after dashboard.env. Holds the GM token: root and the foundry group only."
  echo "CF_ACCESS_TEAM_DOMAIN=$team"
  echo "CF_ACCESS_AUD=$aud"
  echo "GM_EMAILS=$emails"
  echo "DASHBOARD_ALLOWED_HOSTS=$hosts"
  echo "GM_DASHBOARD_TOKEN=$token"
} >"$tmp"
chown "root:$FOUNDRY_USER" "$tmp"
chmod 0640 "$tmp"
mv "$tmp" "$file"
trap - EXIT
ok "$file written (root:$FOUNDRY_USER, 0640)"

say "the dashboard"
if [ "$STACK" != containers ] && ! have_systemd; then
  warn "no systemd here: the file is written, the dashboard was not restarted"
else
  if [ "$STACK" = containers ]; then
    # compose's environment: beats an env_file, so the hosts go into deploy/pi/.env too (the value the container gets)
    stack_env_set DASHBOARD_ALLOWED_HOSTS "$hosts" || true
  fi
  svc_recreate dashboard || die "the dashboard did not come back; see: $(svc_logs_hint dashboard)"
  svc_wait_healthy dashboard 60 || die "the dashboard is not up; see: $(svc_logs_hint dashboard)"
  up=0
  for _ in $(seq 1 30); do
    code_up="$(curl -s -o /dev/null -w '%{http_code}' -H "Host: $host" http://127.0.0.1:3000/api/health || true)"
    if [ -n "$code_up" ] && [ "$code_up" != 000 ]; then up=1; break; fi
    sleep 1
  done
  [ "$up" = 1 ] || warn "/api/health has not answered yet; see: $(svc_logs_hint dashboard)"
  code_ok="$(curl -s -o /dev/null -w '%{http_code}' -H "Host: $host" http://127.0.0.1:3000/ || true)"
  code_bad="$(curl -s -o /dev/null -w '%{http_code}' -H "Host: not-listed.example" http://127.0.0.1:3000/ || true)"
  if [ "$code_ok" != 421 ] && [ "$code_bad" = 421 ]; then
    ok "the dashboard answers to $host ($code_ok) and refuses other names (421)"
  else
    warn "host check unexpected: $host gave $code_ok, an unlisted name gave $code_bad (expected not 421, and 421)"
  fi
  if [ "$STACK" = containers ] && [ "$(svc_env_value dashboard DASHBOARD_ALLOWED_HOSTS)" != "$hosts" ]; then
    die "the new dashboard container does not have DASHBOARD_ALLOWED_HOSTS=$hosts: check that deploy/pi/compose.yml passes it to that service (see $(stack_dir)/.env)"
  fi
  # The Access settings and the token reach the container through its env_file, which compose may not have noticed changing:
  # read each one back from the container (names only in a message, never the token).
  if [ "$STACK" = containers ]; then
    for name in CF_ACCESS_TEAM_DOMAIN CF_ACCESS_AUD GM_DASHBOARD_TOKEN; do
      want="$(sed -n "s/^$name=//p" "$file" | tail -n 1)"
      [ "$(svc_env_value dashboard "$name")" = "$want" ] && continue
      hint=""
      [ "$new_token" != 1 ] || hint=" The new GM token is in $file (grep GM_DASHBOARD_TOKEN $file); a rerun keeps it and does not show the link again."
      die "the dashboard container does not have the new $name from $file: compose did not pick up the changed file. Run the script again (it recreates the dashboard container) or check with stage 24 MODE=status.$hint"
    done
  fi
fi

if [ "$new_token" = 1 ]; then
  say "the GM's one-time link (shown only here; not saved anywhere else)"
  if have_tty; then
    {
      echo
      echo "  Give the GM this link, to open once in his browser over Tailscale:"
      if [ -n "$ts_name" ]; then
        echo "    http://$ts_name:3000/?token=$token"
      else
        echo "    http://<the Pi's Tailscale name>:3000/?token=$token"
      fi
      echo "  The browser remembers it and takes the token out of the address bar, but its history may still list"
      echo "  this first visit: open the link in a private window, or delete that history entry afterwards."
      echo "  It is also in $file (root and the foundry group can read it)."
      echo
    } >/dev/tty
  else
    warn "no terminal to show the token on; read it with: grep GM_DASHBOARD_TOKEN $file"
  fi
fi
say "done. Next: add the cogm route in the Cloudflare tunnel (Part C, step 10 in detail, part 3)"
