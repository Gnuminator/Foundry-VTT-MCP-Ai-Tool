// The nap through the app: the pages must not be told the fight from before the nap, the health
// ping never wakes it, and the status goes "waking" until the first fresh read is in.
import * as http from 'http';
import type { AddressInfo } from 'net';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { createDashboard, type Dashboard } from './app.js';
import { config, type Config } from './config.js';
import type { CombatState } from './feed/types.js';
import { parseAllowedHosts } from './host-allowlist.js';
import { Logger } from './logger.js';
import type { Nap } from './nap.js';

const HOUR = 60 * 60_000;

const bridge = {
  isConnected: true,
  listTools: (): Promise<unknown[]> => Promise.resolve([]),
  callTool: <T>(name: string): Promise<T> =>
    Promise.resolve(
      (name === 'get-world-info' ? { activeUsers: [{ name: 'Assistant GM' }] } : {}) as T
    ),
};

const FIGHT: CombatState = { active: true, round: 2, turn: 0, current: null, combatants: [] };

const running: Array<() => Promise<void>> = [];
afterEach(async () => {
  await Promise.all(running.splice(0).map(close => close()));
});

async function start(): Promise<{
  dashboard: Dashboard;
  get: (path: string) => Promise<Record<string, unknown>>;
  asleep: () => Promise<void>;
  wake: ReturnType<typeof vi.fn>;
  finishWake: () => void;
}> {
  let now = 1_000_000;
  let nap: Nap | null = null;
  const testConfig: Config = {
    ...config,
    host: '127.0.0.1',
    allowedHosts: parseAllowedHosts(''),
    stateDir: '',
  };
  const dashboard = createDashboard({
    config: testConfig,
    logger: new Logger('error', 'nap-test'),
    client: bridge,
    napNow: () => now,
    onNap: n => (nap = n),
  });
  let finishWake: () => void = () => undefined;
  const wake = vi.fn(() => new Promise<void>(resolve => (finishWake = resolve)));
  dashboard.onFeed({ pollNow: () => undefined, wake });
  const server = dashboard.app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', () => resolve()));
  running.push(
    () =>
      new Promise<void>(resolve => {
        dashboard.close();
        server.close(() => resolve());
      })
  );
  const port = (server.address() as AddressInfo).port;
  return {
    dashboard,
    wake,
    finishWake: () => finishWake(),
    async asleep(): Promise<void> {
      // The light check reads who is in the world, then an hour passes with no use.
      now += HOUR;
      await nap?.check();
      now += HOUR;
      await nap?.check();
      expect(nap?.asleep()).toBe(true);
    },
    get: path =>
      new Promise((resolve, reject) => {
        http
          .get({ host: '127.0.0.1', port, path, agent: false }, res => {
            let body = '';
            res.setEncoding('utf8');
            res.on('data', (c: string) => (body += c));
            res.on('end', () => resolve(JSON.parse(body) as Record<string, unknown>));
          })
          .on('error', reject);
      }),
  };
}

describe('the dashboard nap', () => {
  it('does not wake on the health ping, and never calls it waking', async () => {
    const h = await start();
    await h.asleep();
    const health = await h.get('/api/health');
    expect(health).not.toHaveProperty('waking');
    expect(h.wake).not.toHaveBeenCalled();
  });

  it('does not wake on the Discord bot polls', async () => {
    const h = await start();
    await h.asleep();
    await h.get('/api/player/state');
    await h.get('/api/omens/outbox').catch(() => undefined);
    expect(h.wake).not.toHaveBeenCalled();
  });

  it('answers a waking state read once the fresh combat is in', async () => {
    const h = await start();
    h.dashboard.handlers.onCombat(FIGHT);
    await h.asleep();
    const state = h.get('/api/state');
    await vi.waitFor(() => expect(h.wake).toHaveBeenCalledTimes(1));
    h.dashboard.handlers.onCombat({ ...FIGHT, round: 3 });
    h.finishWake();
    const first = await state;
    expect(first.combat).toMatchObject({ round: 3 });
    expect(first.status).not.toHaveProperty('waking');
  });

  it('drops the old fight when the wake never gets a combat answer', async () => {
    const h = await start();
    h.dashboard.handlers.onCombat(FIGHT);
    await h.asleep();
    const state = h.get('/api/state');
    await vi.waitFor(() => expect(h.wake).toHaveBeenCalledTimes(1));
    h.finishWake();
    expect((await state).combat).toBeNull();
  });
});
