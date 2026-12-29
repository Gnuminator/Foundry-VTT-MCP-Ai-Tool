/**
 * The SSH port forward the Pi runs sign in through. Since Foundry 14.371, a Pi with `proxySSL` on
 * marks the session cookie `Secure`, so joining over `http://foundry-pi:30000` reloads the join
 * page for ever; `http://127.0.0.1` works. The forward keeps the traffic on the tailnet and off the
 * public name and its login. Status checks carry no login and stay on the plain address.
 */
import { spawn } from 'node:child_process';
import { LIVE_BRIDGE_PORTS } from './contract.mjs';
import { EnvError } from './errors.mjs';
import { TEST_SERVERS } from './targets.mjs';

/** Local ports that belong to something else on the PC: never used for the forward. */
export function reservedPorts(servers = TEST_SERVERS) {
  const test = Object.values(servers).flatMap(s => [
    s.FoundryPort,
    s.ControlPort,
    s.LinkPort,
    s.DashboardPort,
  ]);
  // 30000, 30100, 31614, 31615: a local or Plan B Foundry and its rehearsal; 3200, 3300: control centre, rehearsal dashboard.
  return new Set([...LIVE_BRIDGE_PORTS, ...test, 30000, 30100, 31614, 31615, 3200, 3300]);
}

/** @param {number} port */
export function assertForwardPort(port) {
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new EnvError(`The forward port must be a whole number from 1024 to 65535, not ${port}.`);
  }
  if (reservedPorts().has(port)) {
    throw new EnvError(
      `REFUSED: port ${port} belongs to the live bridge or a local server; pick another pi.forwardPort.`
    );
  }
}

/** The arguments of the forward: loopback on both ends, fail at once when the port cannot be bound. */
export function forwardArgs(alias, localPort, remotePort) {
  return [
    '-N',
    '-o',
    'ExitOnForwardFailure=yes',
    '-o',
    'BatchMode=yes',
    '-o',
    'ConnectTimeout=10',
    '-o',
    'ServerAliveInterval=30',
    '-L',
    `127.0.0.1:${localPort}:127.0.0.1:${remotePort}`,
    alias,
  ];
}

const answers = async (/** @type {string} */ url, /** @type {typeof fetch} */ fetchImpl) => {
  try {
    const res = await fetchImpl(`${url}/api/status`, { signal: AbortSignal.timeout(3000) });
    return res.ok;
  } catch {
    return false;
  }
};

/**
 * Opens `ssh -N -L` to the Pi and waits until Foundry answers through it.
 * @param {{alias: string, localPort: number, remotePort: number, spawnImpl?: typeof spawn,
 *   fetchImpl?: typeof fetch, timeoutMs?: number, pollMs?: number}} o
 * @returns {Promise<{url: string, close: () => void, died: Promise<void>}>}
 */
export async function openPiForward({
  alias,
  localPort,
  remotePort,
  spawnImpl = spawn,
  fetchImpl = fetch,
  timeoutMs = 20000,
  pollMs = 250,
}) {
  assertForwardPort(localPort);
  if (!/^[A-Za-z0-9][A-Za-z0-9._@-]*$/.test(alias)) {
    throw new EnvError('The ssh alias of the Pi holds characters it must not.');
  }
  const url = `http://127.0.0.1:${localPort}`;
  // Something already answering there is not our forward, and must not get a login.
  if (await answers(url, fetchImpl)) {
    throw new EnvError(
      `REFUSED: something already answers on 127.0.0.1:${localPort}; close it (an old forward?) or pick another pi.forwardPort.`
    );
  }
  const child = spawnImpl('ssh', forwardArgs(alias, localPort, remotePort), {
    stdio: 'ignore',
    windowsHide: true,
  });
  let gone = false;
  let closing = false;
  // Settles only when ssh ends by itself, never on close().
  /** @type {Promise<void>} */
  const died = new Promise(resolve => {
    const ended = () => {
      gone = true;
      if (!closing) resolve();
    };
    child.on('exit', ended);
    child.on('error', ended);
  });
  const close = () => {
    closing = true;
    process.removeListener('exit', close);
    if (!gone) child.kill();
  };
  process.on('exit', close);
  const deadline = Date.now() + timeoutMs;
  while (!gone && Date.now() < deadline) {
    if (await answers(url, fetchImpl)) {
      if (!gone) return { url, close, died };
      break;
    }
    await new Promise(r => setTimeout(r, pollMs));
  }
  close();
  throw new EnvError(
    `The ssh forward to the Pi (${alias}, 127.0.0.1:${localPort}) did not come up: check "ssh ${alias}" works without a prompt and the port is free.`
  );
}
