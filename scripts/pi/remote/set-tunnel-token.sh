#!/usr/bin/env bash
# Puts the Cloudflare Tunnel token into /etc/foundry-ai-tool/cloudflared-token (root only, 0600) and
# starts the tunnel service that stage 12 (12-tunnel.sh) installed. docs/dev/REMOTE-ACCESS.md, Part C.
#
# YOU run this, in your own SSH session; Claude never types or sees the token. It asks for the token
# on the terminal without showing it, so the token is on no command line, in no log and in no file
# except the root-only one. It needs lib.sh and lib-stack.sh beside it (for the players-online and recording
# checks and the Compose helpers), so copy all three over and run it with a terminal:
#   scp scripts\pi\remote\lib.sh scripts\pi\remote\lib-stack.sh scripts\pi\remote\set-tunnel-token.sh foundry-pi:/tmp/
#   ssh -t foundry-pi bash /tmp/set-tunnel-token.sh
# On a Pi where the tunnel runs as a container (stage 24 MODE=tunnel; cftunnel_mode in lib.sh finds out) the same file is written and
# the tunnel CONTAINER is recreated (it reads the file only when it starts); the cloudflared unit stays off (two connectors on one
# token). Otherwise it enables and restarts the unit as before.
# Restarting a running tunnel cuts the players' connection, so it refuses while players are online in Foundry
# or a Discord recording runs (before it asks for anything). To go on anyway:
#   ssh -t foundry-pi FORCE=1 bash /tmp/set-tunnel-token.sh
# Run it again to change the token (after "Refresh token" on the tunnel's page in Cloudflare).
# Paste either the token itself or the whole install command Cloudflare shows; the last word is used.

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

token_file="$TOOL_ETC/cloudflared-token"
unit=foundry-ai-tool-cloudflared.service
metrics=127.0.0.1:20241

need_lib_stack
require_root
cftunnel_mode "set-tunnel-token (it restarts the tunnel)"
# Before anything is asked or checked: a refusal costs nothing then (a stopped tunnel needs no check).
if [ "$CFTUNNEL_MODE" = container ]; then
  # A container that runs is recreated below: that cuts the players' connection like a unit restart.
  if [ -n "$(cftunnel_container)" ]; then require_quiet "recreating the tunnel container (it cuts the players' connection)"; fi
else
  require_quiet_if_active "$unit" "restarting the tunnel (it cuts the players' connection)"
fi
[ -d "$TOOL_ETC" ] || die "$TOOL_ETC is missing: run stages 1 and 12 first"
if [ "$CFTUNNEL_MODE" != container ]; then [ -f "/etc/systemd/system/$unit" ] || die "$unit is missing: run stage 12 (12-tunnel.sh) first"; fi
[ -r /dev/tty ] || die "no terminal: connect with ssh -t so the token can be typed without being shown"

say "the tunnel token"
echo "Paste the token from the Cloudflare tunnel page (it starts with eyJ) and press Enter."
echo "Nothing is shown while you paste; that is normal."
IFS= read -r -s -p "Tunnel token: " input </dev/tty
echo
# The last word: the token alone, or the end of "cloudflared service install <token>".
token="$(printf '%s' "$input" | tr -s '[:space:]' '\n' | awk 'NF { last = $0 } END { print last }')"
input=""
[ -n "$token" ] || die "nothing was entered; nothing was changed"
printf '%s' "$token" | grep -Eq '^[A-Za-z0-9+/=_-]{60,}$' ||
  die "that does not look like a tunnel token (a long run of letters and digits, no spaces); nothing was changed"
json="$(printf '%s' "$token" | base64 -d 2>/dev/null)" ||
  die "that is not a tunnel token (it is not base64); nothing was changed"
for key in a t s; do
  printf '%s' "$json" | grep -q "\"$key\"[[:space:]]*:" ||
    die "that is not a tunnel token (a tunnel token holds an account tag, a tunnel id and a secret); nothing was changed"
done
json=""

tmp="$(mktemp "$TOOL_ETC/.cloudflared-token.XXXXXX")"
trap 'rm -f "${tmp:?}"' EXIT
chmod 0600 "$tmp"
printf '%s\n' "$token" >"$tmp"
token=""
chown root:root "$tmp"
mv "$tmp" "$token_file"
trap - EXIT
ok "token written to $token_file (root only, not shown)"

say "the tunnel"
# A dropped SSH link must not cut the recreate halfway (the old container gone, the new one never started): ignored signals carry over to compose.
trap '' HUP PIPE
if [ "$CFTUNNEL_MODE" = container ]; then
  # The container reads the file when it starts: recreate it now and wait for healthy and connected (the token is never printed).
  cftunnel_recreate "the new token"
  say "done: the tunnel container runs on the new token. Public hostnames and Cloudflare Access are set in the Cloudflare dashboard (docs/dev/REMOTE-ACCESS.md, Part C)"
  exit 0
fi
if [ ! -d /run/systemd/system ]; then
  warn "no systemd here: the token is saved, the service was not started"
  exit 0
fi
systemctl daemon-reload
systemctl enable "$unit" >/dev/null 2>&1
systemctl restart "$unit"
ready=""
for _ in $(seq 1 45); do
  ready="$(curl -fs "http://$metrics/ready" 2>/dev/null || true)"
  case "$ready" in *'"status":200'*) break ;; esac
  sleep 2
done
systemctl is-active --quiet "$unit" || die "$unit is not running; ask Claude to check: journalctl -u $unit -n 30"
case "$ready" in
  *'"status":200'*) ok "connected to Cloudflare: $ready" ;;
  *) warn "the service runs but is not connected yet (wrong token, deleted tunnel, or no outbound access); ask Claude to check: journalctl -u $unit -n 30" ;;
esac
say "done: the tunnel runs. Public hostnames and Cloudflare Access are set in the Cloudflare dashboard (docs/dev/REMOTE-ACCESS.md, Part C)"
