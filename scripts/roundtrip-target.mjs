/**
 * Which test server `live-roundtrip.mjs` talks to, and the guard that keeps it off everything else.
 * The servers come from scripts/test-env/servers.json (A, B, C); `--server B` picks one, A is the
 * default. Only that server's dashboard port and its bridge control port are ever allowed: the live
 * bridge (31414 to 31416) and any other port are refused.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const LIVE_BRIDGE_PORTS = Object.freeze([31414, 31415, 31416]);
export const LOOPBACK_HOSTS = Object.freeze(['127.0.0.1', 'localhost', '[::1]']);

const here = path.dirname(fileURLToPath(import.meta.url));

/** Ports of every test server, as servers.json names them. */
export function readServers(file = path.join(here, 'test-env', 'servers.json')) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

/**
 * The server named by `--server <name>` (or `--server=<name>`) in `argv`, "A" when absent.
 * Throws for a name servers.json does not have, or for `--server` without a value.
 */
export function parseServerArg(argv, servers = readServers()) {
  let value = null;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--server') {
      value = argv[i + 1] ?? '';
      break;
    }
    if (arg.startsWith('--server=')) {
      value = arg.slice('--server='.length);
      break;
    }
  }
  if (value === null) return 'A';
  const name = value.toUpperCase();
  if (!Object.hasOwn(servers, name)) {
    throw new Error(`--server must be one of ${Object.keys(servers).join(', ')} (got "${value}")`);
  }
  return name;
}

/**
 * The dashboard base URL and bridge control port for one run. Throws a message starting with
 * "REFUSED" when COGM_BASE or ROUNDTRIP_CONTROL_PORT point anywhere but the chosen server.
 * @param {string[]} argv
 * @param {Record<string, string | undefined>} env
 * @param {Record<string, {DashboardPort: number, ControlPort: number}>} servers
 */
export function resolveRoundtripTarget(argv, env = process.env, servers = readServers()) {
  const server = parseServerArg(argv, servers);
  const { DashboardPort: dashboardPort, ControlPort: defaultControl } = servers[server];

  const control = Number(env.ROUNDTRIP_CONTROL_PORT || defaultControl);
  if (LIVE_BRIDGE_PORTS.includes(control)) {
    throw new Error(`REFUSED: port ${control} is the live bridge.`);
  }
  if (control !== defaultControl) {
    throw new Error(
      `REFUSED: control port ${control} is not server ${server}'s (${defaultControl}). Only that port is allowed.`
    );
  }

  const raw = env.COGM_BASE || `http://127.0.0.1:${dashboardPort}`;
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`REFUSED: COGM_BASE "${raw}" is not a URL.`);
  }
  const port = Number(url.port || (url.protocol === 'https:' ? 443 : 80));
  if (LIVE_BRIDGE_PORTS.includes(port)) {
    throw new Error(
      `REFUSED: port ${port} is the live bridge. This script only uses the test dashboard.`
    );
  }
  if (!LOOPBACK_HOSTS.includes(url.hostname) || port !== dashboardPort) {
    throw new Error(
      `REFUSED: ${url.host} is not the test dashboard of server ${server}. Only 127.0.0.1:${dashboardPort} (or localhost) is allowed.`
    );
  }
  // 127.0.0.1 rather than localhost: localhost tries IPv6 first and is slow on Windows.
  const host = url.hostname === 'localhost' ? '127.0.0.1' : url.hostname;
  return { server, dashboardPort, controlPort: control, base: `http://${host}:${port}` };
}
