/**
 * Dashboard pre-flight (I-068): the bridge checklist plus GM Actions and the /player page, and
 * the GM-only route.
 */
import type { Server } from 'http';
import type { AddressInfo } from 'net';

import type { PreflightChecksResult } from '@gnuminator/shared';
import { afterEach, describe, expect, it } from 'vitest';

import { createDashboard, type Dashboard } from './app.js';
import { config, type Config } from './config.js';
import { Logger } from './logger.js';
import { playerTextChunks, runDashboardPreflight } from './preflight.js';

const BRIDGE: PreflightChecksResult = {
  ready: true,
  checks: [{ id: 'foundry-link', label: 'Foundry connected', status: 'ok', detail: 'Connected.' }],
  scan: null,
  bridgeVersion: '0.19.0',
  moduleVersion: '0.19.0',
};

function tools(opts: { bridge?: PreflightChecksResult | Error; secret?: string } = {}): {
  callTool: <T>(name: string, args?: Record<string, unknown>) => Promise<T>;
  texts: string[];
} {
  const texts: string[] = [];
  const callTool = <T>(name: string, args: Record<string, unknown> = {}): Promise<T> => {
    if (name === 'get-preflight') {
      return opts.bridge instanceof Error
        ? Promise.reject(opts.bridge)
        : Promise.resolve((opts.bridge ?? BRIDGE) as T);
    }
    if (name === 'check-secret-terms') {
      const text = String(args.text);
      texts.push(text);
      const hit = opts.secret && text.includes(opts.secret);
      return Promise.resolve({ matches: hit ? [{ category: 'c', term: opts.secret }] : [] } as T);
    }
    return Promise.reject(new Error(`unknown tool ${name}`));
  };
  return { callTool, texts };
}

describe('playerTextChunks', () => {
  it('collects every string and keeps each piece within the 5000-character limit', () => {
    const long = 'x'.repeat(12_000);
    const chunks = playerTextChunks({ a: 'Wolf 1', b: [{ c: long }], n: 3, e: '' });
    expect(chunks.every(c => c.length <= 5000)).toBe(true);
    expect(chunks.join('')).toContain('Wolf 1');
    expect(chunks.join('').replace(/\n/g, '').length).toBe('Wolf 1'.length + long.length);
  });

  it('returns nothing for an empty state', () => {
    expect(playerTextChunks({ combat: null, events: [] })).toEqual([]);
  });
});

describe('runDashboardPreflight player vault staleness', () => {
  const NOW = Date.parse('2026-11-16T20:00:00.000Z');
  const vault = async (
    health: Parameters<typeof runDashboardPreflight>[0]['playerVaultHealth'],
    uptimeMs = 3_600_000
  ): Promise<{ status: string; detail: string } | undefined> => {
    const result = await runDashboardPreflight({
      callTool: tools().callTool,
      gmActionsEnabled: false,
      sessionSwitches: null,
      playerState: {},
      playerVaultHealth: health,
      now: () => NOW,
      uptimeMs,
    });
    return result.checks.find(c => c.id === 'player-vault');
  };

  it('adds no row when the player vaults are off', async () => {
    expect(await vault(null)).toBeUndefined();
  });

  it('is ok after a recent clean pass', async () => {
    const check = await vault({
      lastCleanPassAt: NOW - 60_000,
      failed: [],
      lastWriteAt: NOW - 3_600_000,
    });
    expect(check?.status).toBe('ok');
  });

  it('does not call an old pass stale while Foundry is not connected', async () => {
    const result = await runDashboardPreflight({
      callTool: tools({
        bridge: {
          ...BRIDGE,
          checks: [
            { id: 'foundry-link', label: 'Foundry connected', status: 'fail', detail: 'No.' },
          ],
        },
      }).callTool,
      gmActionsEnabled: false,
      sessionSwitches: null,
      playerState: {},
      playerVaultHealth: { lastCleanPassAt: NOW - 3_600_000, failed: [], lastWriteAt: null },
      now: () => NOW,
    });
    expect(result.checks.find(c => c.id === 'player-vault')?.status).toBe('ok');
  });

  it('is only info before the first pass while the dashboard has just started', async () => {
    const none = { lastCleanPassAt: null, failed: [], lastWriteAt: null };
    expect((await vault(none, 30_000))?.status).toBe('info');
    expect((await vault(none, 10 * 60_000))?.status).toBe('unknown');
    // A player whose vault failed is a warning at once.
    expect((await vault({ ...none, failed: ['Mira'] }, 30_000))?.status).toBe('warn');
  });

  it('warns on an old pass, a failed player, and is unknown before the first pass', async () => {
    expect(
      (await vault({ lastCleanPassAt: NOW - 3_600_000, failed: [], lastWriteAt: null }))?.status
    ).toBe('warn');
    const failed = await vault({
      lastCleanPassAt: NOW - 60_000,
      failed: ['Mira'],
      lastWriteAt: null,
    });
    expect(failed?.status).toBe('warn');
    expect(failed?.detail).toContain('Mira');
    expect((await vault({ lastCleanPassAt: null, failed: [], lastWriteAt: null }))?.status).toBe(
      'unknown'
    );
  });
});

describe('runDashboardPreflight', () => {
  it('adds Turn on for tonight and the player page to the bridge checks', async () => {
    const { callTool, texts } = tools();
    const result = await runDashboardPreflight({
      callTool,
      gmActionsEnabled: false,
      sessionSwitches: null,
      playerState: { combat: { combatants: [{ name: 'Wolf 1' }] } },
    });
    expect(result.ready).toBe(true);
    expect(result.checks.map(c => [c.id, c.status])).toEqual([
      ['foundry-link', 'ok'],
      ['ready', 'warn'],
      ['foundry-address', 'warn'],
      ['player-page', 'ok'],
    ]);
    expect(texts).toEqual(['Wolf 1']);
    expect(result.moduleVersion).toBe('0.19.0');
  });

  it('warns without DASHBOARD_FOUNDRY_URL, stays ready, and is ok once it is set', async () => {
    const { callTool } = tools();
    const base = { callTool, gmActionsEnabled: false, sessionSwitches: null, playerState: {} };
    const unset = await runDashboardPreflight(base);
    const warn = unset.checks.find(c => c.id === 'foundry-address');
    expect(warn?.status).toBe('warn');
    expect(warn?.detail).toContain('does not know Foundry’s address');
    expect(unset.ready).toBe(true);
    for (const foundryUrl of ['', '   ', 'not a url']) {
      const r = await runDashboardPreflight({ ...base, foundryUrl });
      expect(r.checks.find(c => c.id === 'foundry-address')?.status).toBe('warn');
    }
    const set = await runDashboardPreflight({ ...base, foundryUrl: 'http://localhost:30001' });
    expect(set.checks.find(c => c.id === 'foundry-address')?.status).toBe('ok');
  });

  it('fails on a secret term on /player', async () => {
    const { callTool } = tools({ secret: 'Sunsword' });
    const result = await runDashboardPreflight({
      callTool,
      gmActionsEnabled: true,
      sessionSwitches: null,
      playerState: { events: [{ text: 'They found the Sunsword' }] },
    });
    expect(result.ready).toBe(false);
    const byId = Object.fromEntries(result.checks.map(c => [c.id, c]));
    // The switches could not be read (null), so Ready is not claimed.
    expect(byId['ready']?.status).toBe('unknown');
    expect(byId['player-page']?.status).toBe('fail');
    expect(byId['player-page']?.detail).toContain('Sunsword');
  });

  it('never throws when the bridge does not answer; not ready', async () => {
    const { callTool } = tools({ bridge: new Error('Unknown tool: get-preflight') });
    const result = await runDashboardPreflight({
      callTool,
      gmActionsEnabled: false,
      sessionSwitches: null,
      playerState: {},
    });
    expect(result.ready).toBe(false);
    expect(result.checks[0]).toMatchObject({ id: 'bridge-checks', status: 'unknown' });
    expect(result.checks[0]?.detail).toContain('Unknown tool');
  });

  it('never throws when the bridge answers without a checks list; not ready', async () => {
    const { callTool } = tools({ bridge: { ready: true } as unknown as PreflightChecksResult });
    const result = await runDashboardPreflight({
      callTool,
      gmActionsEnabled: false,
      sessionSwitches: null,
      playerState: {},
    });
    expect(result.ready).toBe(false);
    expect(result.checks[0]).toMatchObject({ id: 'bridge-checks', status: 'unknown' });
    expect(result.checks[0]?.detail).toContain('without a list of checks');
    expect(result.scan).toBeNull();
  });
});

describe('GET /api/preflight', () => {
  const GM_TOKEN = 'gm-token-preflight';
  let dashboard: Dashboard | null = null;
  let server: Server | null = null;

  afterEach(async () => {
    dashboard?.close();
    if (server) await new Promise<void>(resolve => server!.close(() => resolve()));
    dashboard = null;
    server = null;
  });

  async function start(bridge?: PreflightChecksResult): Promise<string> {
    const { callTool } = tools(bridge ? { bridge } : {});
    const testConfig: Config = {
      ...config,
      auth: { ...config.auth, splitEnabled: true, gmToken: GM_TOKEN, playerToken: 'player-token' },
    };
    dashboard = createDashboard({
      config: testConfig,
      logger: new Logger('error', 'preflight'),
      client: {
        isConnected: true,
        listTools: (): Promise<unknown[]> => Promise.resolve([]),
        callTool: <T>(name: string, args?: Record<string, unknown>): Promise<T> =>
          name === 'get-world-info'
            ? Promise.reject(new Error('no world'))
            : callTool<T>(name, args),
      },
    });
    server = dashboard.app.listen(0, '127.0.0.1');
    await new Promise<void>(resolve => server!.once('listening', () => resolve()));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }

  it('answers the GM with the checklist', async () => {
    const base = await start();
    const res = await fetch(`${base}/api/preflight`, { headers: { 'X-CoGM-Token': GM_TOKEN } });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { checks: Array<{ id: string }> };
    expect(body.checks.map(c => c.id)).toEqual([
      'foundry-link',
      'ready',
      'foundry-address',
      'player-page',
    ]);
  });

  it('survives a bridge answer without checks and keeps serving', async () => {
    const base = await start({ ready: true } as unknown as PreflightChecksResult);
    const headers = { 'X-CoGM-Token': GM_TOKEN };
    const res = await fetch(`${base}/api/preflight`, { headers });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      ready: boolean;
      checks: Array<{ id: string; status: string }>;
    };
    expect(body.ready).toBe(false);
    expect(body.checks[0]).toMatchObject({ id: 'bridge-checks', status: 'unknown' });
    // The process is still up: a second request is answered too.
    expect((await fetch(`${base}/api/preflight`, { headers })).status).toBe(200);
  });

  it('refuses a player', async () => {
    const base = await start();
    const res = await fetch(`${base}/api/preflight`, {
      headers: { 'X-CoGM-Token': 'player-token' },
    });
    expect(res.status).toBeGreaterThanOrEqual(401);
    expect(res.status).toBeLessThan(404);
  });
});
