import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  LIVE_BRIDGE_PORTS,
  parseServerArg,
  readServers,
  resolveRoundtripTarget,
} from './roundtrip-target.mjs';

const servers = readServers();
const refused = /REFUSED/;

test('server A is the default and uses 3100 and 31514', () => {
  const t = resolveRoundtripTarget([], {});
  assert.equal(t.server, 'A');
  assert.equal(t.dashboardPort, 3100);
  assert.equal(t.controlPort, 31514);
  assert.equal(t.base, 'http://127.0.0.1:3100');
});

test('--server B uses its dashboard 3101 and control 31524, in both spellings', () => {
  for (const argv of [['--server', 'B'], ['--server=b']]) {
    const t = resolveRoundtripTarget(argv, {});
    assert.equal(t.server, 'B');
    assert.equal(t.base, 'http://127.0.0.1:3101');
    assert.equal(t.controlPort, 31524);
  }
});

test('an unknown server or --server without a value is an error', () => {
  assert.throws(() => parseServerArg(['--server', 'Z'], servers), /--server must be one of/);
  assert.throws(() => parseServerArg(['--server'], servers), /--server must be one of/);
});

test('no server of servers.json sits on a live bridge port', () => {
  for (const s of Object.values(servers)) {
    for (const port of [s.DashboardPort, s.ControlPort, s.LinkPort, s.FoundryPort]) {
      assert.ok(!LIVE_BRIDGE_PORTS.includes(port));
    }
  }
});

test('the live bridge ports are refused as dashboard and as control port', () => {
  for (const port of LIVE_BRIDGE_PORTS) {
    for (const server of Object.keys(servers)) {
      assert.throws(
        () =>
          resolveRoundtripTarget(['--server', server], { COGM_BASE: `http://127.0.0.1:${port}` }),
        refused
      );
      assert.throws(
        () =>
          resolveRoundtripTarget(['--server', server], { ROUNDTRIP_CONTROL_PORT: String(port) }),
        refused
      );
    }
  }
});

test("another server's ports and any other port are refused", () => {
  // B may not use A's dashboard (3100) or A's control port (31514), and A not B's.
  assert.throws(
    () => resolveRoundtripTarget(['--server', 'B'], { COGM_BASE: 'http://127.0.0.1:3100' }),
    refused
  );
  assert.throws(
    () => resolveRoundtripTarget(['--server', 'B'], { ROUNDTRIP_CONTROL_PORT: '31514' }),
    refused
  );
  assert.throws(() => resolveRoundtripTarget([], { COGM_BASE: 'http://127.0.0.1:3101' }), refused);
  assert.throws(
    () => resolveRoundtripTarget(['--server', 'B'], { COGM_BASE: 'http://127.0.0.1:8080' }),
    refused
  );
  assert.throws(
    () => resolveRoundtripTarget(['--server', 'B'], { ROUNDTRIP_CONTROL_PORT: '9999' }),
    refused
  );
});

test('a control port that is not a number is refused', () => {
  assert.throws(() => resolveRoundtripTarget([], { ROUNDTRIP_CONTROL_PORT: 'abc' }), refused);
});

test('a non-local host or a bad URL is refused, localhost is allowed', () => {
  assert.throws(
    () => resolveRoundtripTarget(['--server', 'B'], { COGM_BASE: 'http://example.com:3101' }),
    refused
  );
  assert.throws(() => resolveRoundtripTarget([], { COGM_BASE: 'not a url' }), refused);
  const t = resolveRoundtripTarget(['--server', 'B'], { COGM_BASE: 'http://localhost:3101' });
  assert.equal(t.base, 'http://127.0.0.1:3101');
});
