import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { EnvError } from '../lib/errors.mjs';
import {
  assertForwardPort,
  forwardArgs,
  openPiForward,
  reservedPorts,
} from '../lib/pi-forward.mjs';

/** A fake ssh child; `dies` makes it exit on the next tick. */
function fakeSpawn({ dies = false } = {}) {
  const calls = [];
  const spawnImpl = (cmd, args) => {
    const child = Object.assign(new EventEmitter(), {
      killed: false,
      kill() {
        this.killed = true;
      },
    });
    calls.push({ cmd, args, child });
    if (dies) setImmediate(() => child.emit('exit', 255));
    return child;
  };
  return { spawnImpl, calls };
}

/** Answers /api/status only once the fake ssh has started. */
const fetchAfterSpawn = calls => async () => {
  if (!calls.length) throw new TypeError('fetch failed');
  return { ok: true };
};

test('the forward binds loopback on both ends and fails at once when it cannot bind', () => {
  const args = forwardArgs('foundry-pi', 30500, 30000);
  assert.ok(args.includes('-N'));
  assert.ok(args.includes('ExitOnForwardFailure=yes'));
  assert.equal(args[args.indexOf('-L') + 1], '127.0.0.1:30500:127.0.0.1:30000');
  assert.equal(args.at(-1), 'foundry-pi');
});

test('the live bridge, test server and local Foundry ports are refused', () => {
  for (const port of [31414, 31415, 31416, 30000, 30001, 30002, 30003, 30100, 31515, 3100]) {
    assert.ok(reservedPorts().has(port), `${port} is reserved`);
    assert.throws(
      () => assertForwardPort(port),
      e => e instanceof EnvError,
      `${port}`
    );
  }
  assert.doesNotThrow(() => assertForwardPort(30500));
  assert.throws(() => assertForwardPort(80), /whole number/);
});

test('openPiForward answers with a loopback url and close kills ssh', async () => {
  const { spawnImpl, calls } = fakeSpawn();
  const forward = await openPiForward({
    alias: 'foundry-pi',
    localPort: 30500,
    remotePort: 30000,
    spawnImpl,
    fetchImpl: fetchAfterSpawn(calls),
    pollMs: 1,
  });
  assert.equal(forward.url, 'http://127.0.0.1:30500');
  assert.equal(calls[0].cmd, 'ssh');
  forward.close();
  assert.equal(calls[0].child.killed, true);
});

test('died settles when ssh ends by itself, not on close()', async () => {
  const open = async () => {
    const { spawnImpl, calls } = fakeSpawn();
    const forward = await openPiForward({
      alias: 'foundry-pi',
      localPort: 30500,
      remotePort: 30000,
      spawnImpl,
      fetchImpl: fetchAfterSpawn(calls),
      pollMs: 1,
    });
    let died = false;
    forward.died.then(() => (died = true));
    return { forward, child: calls[0].child, died: () => died };
  };
  const lost = await open();
  lost.child.emit('exit', 255);
  await new Promise(r => setImmediate(r));
  assert.equal(lost.died(), true);
  lost.forward.close();

  const closed = await open();
  closed.forward.close();
  closed.child.emit('exit', 0);
  await new Promise(r => setImmediate(r));
  assert.equal(closed.died(), false);
});

test('something already answering on the port is never signed in to', async () => {
  const { spawnImpl, calls } = fakeSpawn();
  await assert.rejects(
    openPiForward({
      alias: 'foundry-pi',
      localPort: 30500,
      remotePort: 30000,
      spawnImpl,
      fetchImpl: async () => ({ ok: true }),
    }),
    /already answers/
  );
  assert.equal(calls.length, 0);
});

test('an ssh that exits (port busy, no key) is reported, not waited for', async () => {
  const { spawnImpl } = fakeSpawn({ dies: true });
  await assert.rejects(
    openPiForward({
      alias: 'foundry-pi',
      localPort: 30500,
      remotePort: 30000,
      spawnImpl,
      fetchImpl: async () => {
        throw new TypeError('fetch failed');
      },
      pollMs: 1,
    }),
    /did not come up/
  );
});

test('an alias that could be read as an ssh option is refused', async () => {
  const { spawnImpl, calls } = fakeSpawn();
  await assert.rejects(
    openPiForward({ alias: '-oProxyCommand=x', localPort: 30500, remotePort: 30000, spawnImpl }),
    /ssh alias/
  );
  assert.equal(calls.length, 0);
});
