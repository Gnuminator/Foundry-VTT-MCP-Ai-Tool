/**
 * The GM write routes in the real app, bridge stubbed (audit 2026-12-03, gap 1): the /api/tool
 * gate (GM Actions off, confirm, destructive confirm, reads free), the live sweep helper, the
 * draft tray, the omens steps, tool permissions and the two switches on /api/control. Tests only:
 * the gate itself is not changed here. Each GM-only write also refuses a player token.
 */
import type { AddressInfo } from 'net';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { createDashboard, type Dashboard } from './app.js';
import { config, type AuthConfig, type Config } from './config.js';
import { parseAllowedHosts } from './host-allowlist.js';
import { Logger } from './logger.js';

const GM_TOKEN = 'gm-token-for-the-write-route-test';
const PLAYER_TOKEN = 'player-token-for-the-write-route-test';
const AUTH: AuthConfig = {
  ...config.auth,
  splitEnabled: true,
  gmToken: GM_TOKEN,
  playerToken: PLAYER_TOKEN,
  gmEmails: [],
};

const callTool = vi.fn();
const drafts = vi.fn();
const omens = vi.fn();
const toolPermissions = vi.fn();
const liveSweep = vi.fn();

function fakeBridge(): Record<string, unknown> {
  return {
    isConnected: true,
    listTools: (): Promise<unknown[]> => Promise.resolve([]),
    callTool: <T>(name: string, args?: unknown): Promise<T> => {
      callTool(name, args);
      if (name === 'get-world-info') {
        return Promise.resolve({ id: 'write-route-world', title: 'Write route world' } as T);
      }
      return Promise.resolve({ done: name } as T);
    },
    drafts: (action: string, params: unknown): Promise<unknown> => {
      drafts(action, params);
      return Promise.resolve({ ok: true, action });
    },
    omens: (action: string, params: unknown): Promise<unknown> => {
      omens(action, params);
      return Promise.resolve({ ok: true, action });
    },
    toolPermissions: (params: unknown): Promise<unknown> => {
      toolPermissions(params);
      return Promise.resolve({ ok: true });
    },
    liveSweep: (request: unknown): Promise<unknown> => {
      liveSweep(request);
      return Promise.resolve({ swept: true });
    },
  };
}

interface Harness {
  port: number;
  dashboard: Dashboard;
  close(): Promise<void>;
}
const running: Harness[] = [];

afterEach(async () => {
  vi.clearAllMocks();
  await Promise.all(running.splice(0).map(h => h.close()));
});

async function start(): Promise<Harness> {
  const testConfig: Config = {
    ...config,
    host: '127.0.0.1',
    allowedHosts: parseAllowedHosts(''),
    stateDir: '',
    auth: AUTH,
  };
  const dashboard = createDashboard({
    config: testConfig,
    logger: new Logger('error', 'write-route-test'),
    client: fakeBridge() as never,
  });
  const server = dashboard.app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', () => resolve()));
  const harness: Harness = {
    port: (server.address() as AddressInfo).port,
    dashboard,
    close: () =>
      new Promise<void>(resolve => {
        dashboard.close();
        server.close(() => resolve());
      }),
  };
  running.push(harness);
  return harness;
}

async function loadWorld(h: Harness): Promise<void> {
  h.dashboard.handlers.onStatus({
    controlChannel: 'connected',
    foundry: 'reachable',
    lastError: null,
    lastPollAt: null,
    foundryDownSince: null,
  });
  await vi.waitFor(
    async () => {
      const res = await fetch(`http://127.0.0.1:${h.port}/api/state`, {
        headers: { 'x-cogm-token': GM_TOKEN },
      });
      expect(((await res.json()) as { prefs: unknown }).prefs).not.toBeNull();
    },
    { timeout: 5000 }
  );
}

async function post(
  h: Harness,
  path: string,
  body: unknown,
  token: string = GM_TOKEN
): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await fetch(`http://127.0.0.1:${h.port}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-cogm-token': token },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

async function gmActionsOn(h: Harness): Promise<boolean> {
  const res = await fetch(`http://127.0.0.1:${h.port}/api/tools`, {
    headers: { 'x-cogm-token': GM_TOKEN },
  });
  return ((await res.json()) as { gmActionsEnabled: boolean }).gmActionsEnabled;
}

async function gmActions(h: Harness, on: boolean): Promise<void> {
  await post(h, '/api/control', { action: 'set-gm-actions', value: on });
}

/** Calls of one tool name that reached the bridge (the world load also calls the bridge). */
function toolCalls(name: string): unknown[][] {
  return callTool.mock.calls.filter(c => c[0] === name);
}

describe('POST /api/tool gate', () => {
  it('refuses a game-changing tool with GM Actions off (403 gm-actions-disabled)', async () => {
    const h = await start();
    const res = await post(h, '/api/tool', { name: 'send-chat-message', confirm: true });
    expect(res.status).toBe(403);
    expect(res.json.code).toBe('gm-actions-disabled');
    expect(toolCalls('send-chat-message')).toHaveLength(0);
  });

  it('answers 412 confirm-required without confirm', async () => {
    const h = await start();
    await gmActions(h, true);
    const res = await post(h, '/api/tool', { name: 'send-chat-message' });
    expect(res.status).toBe(412);
    expect(res.json.code).toBe('confirm-required');
    expect(toolCalls('send-chat-message')).toHaveLength(0);
  });

  it('answers 412 confirm-destructive-required for a destructive tool', async () => {
    const h = await start();
    await gmActions(h, true);
    const res = await post(h, '/api/tool', { name: 'undo-change', confirm: true });
    expect(res.status).toBe(412);
    expect(res.json.code).toBe('confirm-destructive-required');
    expect(toolCalls('undo-change')).toHaveLength(0);
  });

  it('reaches the bridge exactly once with all three given', async () => {
    const h = await start();
    await gmActions(h, true);
    const res = await post(h, '/api/tool', {
      name: 'undo-change',
      args: { changeId: 'c1' },
      confirm: true,
      confirmDestructive: true,
    });
    expect(res.status).toBe(200);
    expect(res.json.ok).toBe(true);
    const calls = toolCalls('undo-change');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.[1]).toMatchObject({
      changeId: 'c1',
      confirm: true,
      confirmDestructive: true,
    });
  });

  it('lets a read tool through with GM Actions off', async () => {
    const h = await start();
    const res = await post(h, '/api/tool', { name: 'get-party' });
    expect(res.status).toBe(200);
    expect(toolCalls('get-party')).toHaveLength(1);
  });

  it('refuses a player token', async () => {
    const h = await start();
    await gmActions(h, true);
    const res = await post(
      h,
      '/api/tool',
      { name: 'send-chat-message', confirm: true },
      PLAYER_TOKEN
    );
    expect(res.status).toBe(403);
    expect(toolCalls('send-chat-message')).toHaveLength(0);
  });
});

describe('POST /api/test/live-sweep', () => {
  it('answers 403 with GM Actions off and runs with it on', async () => {
    const h = await start();
    const off = await post(h, '/api/test/live-sweep', { mode: 'cleanup' });
    expect(off.status).toBe(403);
    expect(liveSweep).not.toHaveBeenCalled();
    await gmActions(h, true);
    const on = await post(h, '/api/test/live-sweep', { mode: 'cleanup' });
    expect(on.status).toBe(200);
    expect(liveSweep).toHaveBeenCalledTimes(1);
  });
});

describe('draft tray routes', () => {
  it.each([
    ['/api/drafts/publish', 'publish', { id: 'd1', rev: 2, confirmedTerms: ['x'] }],
    ['/api/drafts/edit', 'edit', { id: 'd1', text: 'new words' }],
    ['/api/drafts/discard', 'discard', { id: 'd1' }],
    ['/api/drafts/reopen', 'reopen', { id: 'd1', confirmUnsure: true }],
  ])('%s reaches the bridge once as %s and refuses a player', async (path, action, body) => {
    const h = await start();
    const denied = await post(h, path, body, PLAYER_TOKEN);
    expect(denied.status).toBe(403);
    expect(drafts).not.toHaveBeenCalled();
    const res = await post(h, path, body);
    expect(res.status).toBe(200);
    expect(drafts).toHaveBeenCalledTimes(1);
    expect(drafts.mock.calls[0]?.[0]).toBe(action);
    expect(drafts.mock.calls[0]?.[1]).toMatchObject(body);
  });
});

describe('omens routes', () => {
  it.each([
    ['/api/omens/decide', 'decide', { id: 'o1', decision: 'approve' }],
    ['/api/omens/player', 'set-player', { userId: 'u1', discordId: '123' }],
    ['/api/omens/claim', 'claim', { id: 'o1' }],
    ['/api/omens/finish', 'finish', { id: 'o1', ok: true }],
  ])('%s reaches the bridge once as %s and refuses a player', async (path, action, body) => {
    const h = await start();
    const denied = await post(h, path, body, PLAYER_TOKEN);
    expect(denied.status).toBe(403);
    expect(omens).not.toHaveBeenCalled();
    const res = await post(h, path, body);
    expect(res.status).toBe(200);
    expect(omens).toHaveBeenCalledTimes(1);
    expect(omens.mock.calls[0]?.[0]).toBe(action);
    expect(omens.mock.calls[0]?.[1]).toMatchObject(body);
  });
});

describe('tool permissions and /api/control switches', () => {
  it('POST /api/tool-permissions passes the change to the bridge, GM only', async () => {
    const h = await start();
    const body = { action: 'set', kind: 'tool', name: 'send-chat-message', policy: 'ask' };
    expect((await post(h, '/api/tool-permissions', body, PLAYER_TOKEN)).status).toBe(403);
    expect(toolPermissions).not.toHaveBeenCalled();
    expect((await post(h, '/api/tool-permissions', body)).status).toBe(200);
    expect(toolPermissions).toHaveBeenCalledWith({
      action: 'set',
      kind: 'tool',
      name: 'send-chat-message',
      policy: 'ask',
    });
  });

  it('set-theme saves a known theme, refuses an unknown one and a player', async () => {
    const h = await start();
    await loadWorld(h);
    const theme = 'veil';
    expect((await post(h, '/api/control', { action: 'set-theme', value: 'nope' })).status).toBe(
      400
    );
    expect(
      (await post(h, '/api/control', { action: 'set-theme', value: theme }, PLAYER_TOKEN)).status
    ).toBe(403);
    const ok = await post(h, '/api/control', { action: 'set-theme', value: theme });
    expect(ok.status).toBe(200);
    expect(ok.json.theme).toBe(theme);
  });

  it('toggle-gm-actions flips the switch, GM only', async () => {
    const h = await start();
    expect(await gmActionsOn(h)).toBe(false);
    const denied = await post(h, '/api/control', { action: 'toggle-gm-actions' }, PLAYER_TOKEN);
    expect(denied.status).toBe(403);
    expect(await gmActionsOn(h)).toBe(false);
    const on = await post(h, '/api/control', { action: 'toggle-gm-actions' });
    expect(on.status).toBe(200);
    expect(await gmActionsOn(h)).toBe(true);
    await post(h, '/api/control', { action: 'toggle-gm-actions' });
    expect(await gmActionsOn(h)).toBe(false);
  });
});
