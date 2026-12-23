/**
 * Where the dashboard listens (plan 0.7). Loopback by default, so only this
 * machine (and a local tunnel such as cloudflared) can reach it. Binding any
 * other interface exposes the GM controls to the network, so it is refused
 * unless a GM token of at least MIN_GM_TOKEN_LENGTH characters is configured:
 * without one every caller is treated as GM, and a short one can be guessed.
 * (A Cloudflare Access email header alone is not enough; it is trusted without
 * verifying the Access JWT.)
 */

/** 24 random bytes in base64 (the Pi's set-dashboard-access.sh) are exactly 32 characters. */
export const MIN_GM_TOKEN_LENGTH = 32;

export function isLoopbackHost(host: string): boolean {
  const h = host.trim().toLowerCase();
  return h === 'localhost' || h === '::1' || h === '[::1]' || /^127(\.\d{1,3}){3}$/.test(h);
}

/**
 * Why starting is refused when a GM/player split is required (`DASHBOARD_REQUIRE_SPLIT`) and none
 * is configured, or null when starting is fine. Without the split every visitor is the GM, so a
 * deployment that players can reach must not come up that way.
 */
export function splitRefusal(
  requireSplit: boolean | undefined,
  splitEnabled: boolean
): string | null {
  if (!requireSplit || splitEnabled) return null;
  return (
    'REFUSING TO START: DASHBOARD_REQUIRE_SPLIT is set, but no GM/player split is configured: ' +
    'GM_DASHBOARD_TOKEN and GM_EMAILS are both empty, so every visitor would be the GM and ' +
    'players would see spoilers. Set GM_DASHBOARD_TOKEN and/or GM_EMAILS. On the Orange Pi they ' +
    'live in /etc/foundry-ai-tool/dashboard-access.env (check that the file exists and has them): ' +
    'run scripts/pi/remote/set-dashboard-access.sh in your own SSH session, which writes it and ' +
    'recreates the dashboard (docs/dev/REMOTE-ACCESS.md, Part C, step 10).'
  );
}

/** Why binding `host` is refused, or null when it is allowed. Never echoes the token. */
export function bindRefusal(host: string, gmToken: string): string | null {
  if (isLoopbackHost(host)) return null;
  const token = gmToken.trim();
  if (!token) {
    return (
      `Refusing to listen on ${host}: that exposes the dashboard beyond this machine, and ` +
      'without GM_DASHBOARD_TOKEN every visitor is treated as the GM. Set GM_DASHBOARD_TOKEN, ' +
      'or keep DASHBOARD_HOST=127.0.0.1 (the default) and reach it through a tunnel.'
    );
  }
  if (token.length < MIN_GM_TOKEN_LENGTH) {
    return (
      `Refusing to listen on ${host}: GM_DASHBOARD_TOKEN is ${token.length} characters, and a ` +
      `dashboard reachable beyond this machine needs at least ${MIN_GM_TOKEN_LENGTH}. Make a ` +
      'random one (for example `openssl rand -hex 32`), or keep DASHBOARD_HOST=127.0.0.1 (the ' +
      'default) and reach it through a tunnel.'
    );
  }
  return null;
}
