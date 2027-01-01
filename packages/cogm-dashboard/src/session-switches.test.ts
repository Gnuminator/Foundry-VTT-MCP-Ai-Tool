/**
 * Turn on for tonight (D3, PB-17): the GM route turns the module's switches and GM Actions on,
 * End turns them off; the parser and the pre-flight row.
 */
import type { Server } from 'http';
import type { AddressInfo } from 'net';

import { afterEach, describe, expect, it } from 'vitest';

import { createDashboard, type Dashboard } from './app.js';
import { config, type Config } from './config.js';
import { Logger } from './logger.js';
import { parseSessionSwitches, readyCheck, type SessionSwitches } from './session-switches.js';

const GM_TOKEN = 'gm-token-ready';
const PLAYER_TOKEN = 'player-token-ready';

let dashboard: Dashboard | null = null;
let server: Server | null = null;

afterEach(async () => {
  dashboard?.close();
  if (server) await new Promise<void>(resolve => server!.close(() => resolve()));
  dashboard = null;
  server = null;
});

function moduleAnswer(on: boolean, changed: string[] = []): SessionSwitches {
  return {
    switches: [
      { id: 'writes', name: 'Allow Write Operations', on: true },
      { id: 'handouts', name: 'AI Tool: Handouts (writes)', on },
    ],
    ready: on ? { at: 1, turnedOn: ['handouts'] } : null,
    changed,
    failed: [],
  };
}

async function start(
  answer: (action: string) => Promise<unknown>,
  tool: (name: string, args?: Record<string, unknown>) => Promise<unknown> = () =>
    Promise.reject(new Error('no tools here'))
): Promise<{ base: string; calls: string[] }> {
  const calls: string[] = [];
  const client = {
    isConnected: true,
    listTools: (): Promise<unknown[]> => Promise.resolve([]),
    callTool: <T>(name: string, args?: Record<string, unknown>): Promise<T> =>
      tool(name, args) as Promise<T>,
    sessionSwitches: (action: string): Promise<unknown> => {
      calls.push(action);
      return answer(action);
    },
  };
  const testConfig: Config = {
    ...config,
    auth: { ...config.auth, splitEnabled: true, gmToken: GM_TOKEN, playerToken: PLAYER_TOKEN },
  };
  dashboard = createDashboard({
    config: testConfig,
    logger: new Logger('error', 'ready'),
    client,
  });
  server = dashboard.app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server!.once('listening', () => resolve()));
  const { port } = server.address() as AddressInfo;
  return { base: `http://127.0.0.1:${port}`, calls };
}

function post(base: string, body: unknown, token = GM_TOKEN): Promise<Response> {
  return fetch(`${base}/api/session/switches`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CoGM-Token': token },
    body: JSON.stringify(body),
  });
}

async function gmActions(base: string): Promise<boolean> {
  const res = await fetch(`${base}/api/session/switches`, {
    headers: { 'X-CoGM-Token': GM_TOKEN },
  });
  return ((await res.json()) as { gmActionsEnabled: boolean }).gmActionsEnabled;
}

describe('/api/session/switches', () => {
  it('is GM only', async () => {
    const { base, calls } = await start(() => Promise.resolve(moduleAnswer(true)));
    expect((await post(base, { action: 'ready' }, PLAYER_TOKEN)).status).toBe(403);
    expect((await post(base, { action: 'ready' }, 'wrong')).status).toBe(401);
    expect(calls).toEqual([]);
  });

  it('refuses an unknown action', async () => {
    const { base, calls } = await start(() => Promise.resolve(moduleAnswer(true)));
    expect((await post(base, { action: 'get' })).status).toBe(400);
    expect((await post(base, { action: 'all-on' })).status).toBe(400);
    expect(calls).toEqual([]);
  });

  it('Ready turns the module switches and GM Actions on', async () => {
    const { base, calls } = await start(() => Promise.resolve(moduleAnswer(true, ['handouts'])));
    expect(await gmActions(base)).toBe(false);
    const res = await post(base, { action: 'ready' });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      ok: true,
      gmActionsEnabled: true,
      gmActionsChanged: true,
      switches: { changed: ['handouts'], ready: { turnedOn: ['handouts'] } },
    });
    expect(calls).toEqual(['get', 'ready']);
    expect(await gmActions(base)).toBe(true);
  });

  it('Ready leaves GM Actions off when Foundry dropped a switch', async () => {
    const { base } = await start(() =>
      Promise.resolve({ ...moduleAnswer(false), failed: ['handouts'] })
    );
    const res = await post(base, { action: 'ready' });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      ok: true,
      gmActionsEnabled: false,
      switches: { failed: ['handouts'] },
    });
    expect(await gmActions(base)).toBe(false);
  });

  it('Ready leaves GM Actions off when the module refuses', async () => {
    const { base } = await start(action =>
      action === 'ready' ? Promise.reject(new Error('Unknown method')) : Promise.resolve(null)
    );
    const res = await post(base, { action: 'ready' });
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({
      ok: false,
      error: 'Could not change the switches in Foundry. Check that the world is open.',
    });
    expect(await gmActions(base)).toBe(false);
  });

  it('End turns GM Actions off even when the module cannot be reached', async () => {
    let reachable = true;
    const { base } = await start(action =>
      reachable || action === 'get'
        ? Promise.resolve(moduleAnswer(action !== 'end'))
        : Promise.reject(new Error('Foundry is not connected'))
    );
    await post(base, { action: 'ready' });
    reachable = false;
    const res = await post(base, { action: 'end' });
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ gmActionsEnabled: false, gmActionsChanged: true });
    expect(await gmActions(base)).toBe(false);
  });

  /** `open` is what get-play-session answers; every mark is recorded. */
  function sessionTools(
    open: boolean | undefined,
    endedAt: string | null = null
  ): {
    marks: unknown[];
    tool: (name: string, args?: Record<string, unknown>) => Promise<unknown>;
  } {
    const marks: unknown[] = [];
    const tool = (name: string, args?: Record<string, unknown>): Promise<unknown> => {
      if (name === 'get-play-session') return Promise.resolve({ open, endedAt });
      if (name !== 'mark-play-session') return Promise.reject(new Error(`unexpected ${name}`));
      marks.push(args);
      open = true;
      return Promise.resolve({ success: true });
    };
    return { marks, tool };
  }

  it('Ready starts the play session when none is running, once', async () => {
    const { marks, tool } = sessionTools(false);
    const { base } = await start(() => Promise.resolve(moduleAnswer(true)), tool);
    const first = await (await post(base, { action: 'ready' })).json();
    const second = await (await post(base, { action: 'ready' })).json();
    expect(first).toMatchObject({ sessionStarted: true });
    expect(second).toMatchObject({ sessionStarted: false });
    expect(marks).toEqual([{ action: 'start' }]);
  });

  it.each([
    [5, 0],
    [3 * 60, 1],
  ])('Ready %s minutes after a session ended marks %s starts', async (minutes, expected) => {
    const endedAt = new Date(Date.now() - minutes * 60_000).toISOString();
    const { marks, tool } = sessionTools(false, endedAt);
    const { base } = await start(() => Promise.resolve(moduleAnswer(true)), tool);
    const answer = await (await post(base, { action: 'ready' })).json();
    expect(marks).toHaveLength(expected);
    expect(answer).toMatchObject({ sessionSkipped: expected === 0 });
  });

  it.each([true, undefined])(
    'Ready and End mark nothing when the session reads open=%s',
    async open => {
      const { marks, tool } = sessionTools(open);
      const { base } = await start(() => Promise.resolve(moduleAnswer(true)), tool);
      expect((await post(base, { action: 'ready' })).status).toBe(200);
      expect((await post(base, { action: 'end' })).status).toBe(200);
      expect(marks).toEqual([]);
    }
  );

  it('a session mark that fails does not fail Turn on', async () => {
    const { base } = await start(
      () => Promise.resolve(moduleAnswer(true)),
      name =>
        name === 'get-play-session'
          ? Promise.resolve({ open: false })
          : Promise.reject(new Error('vault is read only'))
    );
    const res = await post(base, { action: 'ready' });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, gmActionsEnabled: true });
  });

  it('the pre-flight shows the Ready row instead of the bridge write-switches row', async () => {
    const { base } = await start(() => Promise.resolve(moduleAnswer(false)));
    const res = await fetch(`${base}/api/preflight`, { headers: { 'X-CoGM-Token': GM_TOKEN } });
    const body = (await res.json()) as { checks: Array<{ id: string; status: string }> };
    const ready = body.checks.find(c => c.id === 'ready');
    expect(ready?.status).toBe('warn');
    expect(body.checks.some(c => c.id === 'write-switches')).toBe(false);
  });
});

describe('parseSessionSwitches', () => {
  it('reads the module answer and drops junk', () => {
    expect(
      parseSessionSwitches({
        switches: [{ id: 'writes', name: 'W', on: true }, { name: 'no id' }, 7],
        ready: { at: 5, turnedOn: ['handouts', 3] },
        changed: ['handouts'],
      })
    ).toEqual({
      switches: [{ id: 'writes', name: 'W', on: true }],
      ready: { at: 5, turnedOn: ['handouts'] },
      changed: ['handouts'],
      failed: [],
    });
  });

  it('answers null for anything else', () => {
    expect(parseSessionSwitches(null)).toBeNull();
    expect(parseSessionSwitches({ error: 'Access denied', success: false })).toBeNull();
  });
});

describe('readyCheck', () => {
  it('is ok only when every switch and GM Actions are on', () => {
    expect(readyCheck(moduleAnswer(true), true).status).toBe('ok');
    const off = readyCheck(moduleAnswer(false), false);
    expect(off.status).toBe('warn');
    expect(off.detail).toContain('AI Tool: Handouts (writes), GM Actions');
  });

  it('never says ready when the switches could not be read', () => {
    expect(readyCheck(null, false)).toMatchObject({ id: 'ready', status: 'warn' });
    expect(readyCheck(null, true)).toMatchObject({ id: 'ready', status: 'unknown' });
  });
});
