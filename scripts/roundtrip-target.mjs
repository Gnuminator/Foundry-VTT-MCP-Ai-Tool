/**
 * Which test server `live-roundtrip.mjs` talks to, and the guard that keeps it off everything else.
 * The servers come from shared/ports.json (testA, testB, testC); `--server B` picks one, A is the
 * default. Only that server's dashboard port and its bridge control port are ever allowed: the live
 * bridge (its ports are in shared/ports.json) and any other port are refused.
 */
import { readFileSync } from 'node:fs';

const PORTS_FILE = new URL('../shared/ports.json', import.meta.url);

/** The live bridge's control, link and reserved ports, from the ports file. */
export function liveBridgePorts(file = PORTS_FILE) {
  const { ports, extra } = JSON.parse(readFileSync(file, 'utf8'));
  return [ports.live.control, ports.live.link, extra.liveReserved];
}

export const LIVE_BRIDGE_PORTS = Object.freeze(liveBridgePorts());
export const LOOPBACK_HOSTS = Object.freeze(['127.0.0.1', 'localhost', '[::1]']);

/** Ports of every test server, as {A: {DashboardPort, ControlPort, LinkPort, FoundryPort}, B, C}. */
export function readServers(file = PORTS_FILE) {
  const { ports } = JSON.parse(readFileSync(file, 'utf8'));
  const one = p => ({
    FoundryPort: p.foundry,
    ControlPort: p.control,
    LinkPort: p.link,
    DashboardPort: p.dashboard,
  });
  return { A: one(ports.testA), B: one(ports.testB), C: one(ports.testC) };
}

/**
 * The server named by `--server <name>` (or `--server=<name>`) in `argv`, "A" when absent.
 * Throws for a name the ports file does not have, or for `--server` without a value.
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
  // No explicit port means the scheme's default, which is never a test server's dashboard: 0 is refused.
  const port = Number(url.port || 0);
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
