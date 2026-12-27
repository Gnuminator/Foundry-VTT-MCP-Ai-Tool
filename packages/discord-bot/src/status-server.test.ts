import type { AddressInfo } from 'node:net';

import { afterEach, describe, expect, it } from 'vitest';

import { DEFAULT_STATUS_HOST, parseStatusPort } from './config.js';
import { RecorderHealth, SILENCE_MS } from './rec/health.js';
import { startStatusServer } from './status-server.js';

const T = 1_000_000;
const servers: Array<{ close(): void }> = [];
afterEach(() => servers.splice(0).forEach(s => s.close()));

describe('RecorderHealth.problems', () => {
  it('waits a full window after an unmute, then names the age since the last packet', () => {
    const h = new RecorderHealth();
    h.join('u1', 'Mara', false, T);
    h.packet('u1', 'Mara', T);
    h.setMuted('u1', true, T + 60_000);
    const back = T + 30 * 60_000;
    h.setMuted('u1', false, back);
    expect(h.problems(back + SILENCE_MS - 1)).toEqual([]);
    expect(h.problems(back + SILENCE_MS)[0]?.text).toContain('45 min');
  });

  it('lists a silent speaker every time, and not a muted or departed one', () => {
    const h = new RecorderHealth();
    h.join('u1', 'Mara', false, T);
    h.join('u2', 'Brenna', true, T);
    h.join('u3', 'Aldric', false, T);
    h.leave('u3');
    expect(h.problems(T + SILENCE_MS - 1)).toEqual([]);
    const first = h.problems(T + SILENCE_MS);
    expect(first).toHaveLength(1);
    expect(first[0]?.text).toContain('Mara has not been recorded at all');
    h.silent(T + SILENCE_MS); // the one-time alert does not hide it from the line
    expect(h.problems(T + SILENCE_MS + 1)).toHaveLength(1);
    h.packet('u1', 'Mara', T + SILENCE_MS + 2);
    expect(h.problems(T + SILENCE_MS + 3)).toEqual([]);
  });

  it('shows a stream error until that speaker is heard again', () => {
    const h = new RecorderHealth();
    h.join('u1', 'Mara', false, T);
    h.streamError('u1', 'Mara', 'boom', T);
    expect(h.problems(T + 1)[0]).toMatchObject({ kind: 'stream' });
    h.packet('u1', 'Mara', T + 2);
    expect(h.problems(T + 3)).toEqual([]);
  });

  it('shows a failed rejoin from attempt 3 on, until the bot is back', () => {
    const h = new RecorderHealth();
    h.rejoinFailed(2, T);
    expect(h.problems(T)).toEqual([]);
    h.rejoinFailed(4, T + 1);
    expect(h.problems(T + 2)[0]).toMatchObject({ kind: 'rejoin' });
    expect(h.problems(T + 2)[0]?.text).toContain('attempt 4');
    h.rejoined();
    expect(h.problems(T + 3)).toEqual([]);
  });
});

describe('RecorderHealth mute', () => {
  it('drops a stream error when that speaker mutes', () => {
    const h = new RecorderHealth();
    h.join('u1', 'Mara', false, T);
    h.streamError('u1', 'Mara', 'boom', T);
    expect(h.problems(T + 1)).toHaveLength(1);
    h.setMuted('u1', true, T + 2);
    expect(h.problems(T + 3)).toEqual([]);
  });
});

describe('parseStatusPort', () => {
  it('takes a port from 1 to 65535 and nothing else', () => {
    expect(parseStatusPort('3110')).toBe(3110);
    expect(parseStatusPort('65535')).toBe(65535);
    for (const bad of [undefined, '', '0', '65536', '-1', 'abc', '31.5']) {
      expect(parseStatusPort(bad)).toBeUndefined();
    }
  });

  it('listens on this PC only unless told otherwise', () => {
    expect(DEFAULT_STATUS_HOST).toBe('127.0.0.1');
  });
});

describe('status endpoint', () => {
  it('answers 500 and reports the error when reading the status throws', async () => {
    const errors: Error[] = [];
    const server = startStatusServer(
      '127.0.0.1',
      0,
      () => {
        throw new Error('broken');
      },
      err => errors.push(err)
    );
    servers.push(server);
    await new Promise<void>(r => server.once('listening', r));
    const port = (server.address() as AddressInfo).port;
    expect((await fetch(`http://127.0.0.1:${port}/status`)).status).toBe(500);
    expect(errors.map(e => e.message)).toEqual(['broken']);
  });

  it('answers GET /status with the JSON and nothing else', async () => {
    const server = startStatusServer(
      '127.0.0.1',
      0,
      () => ({
        recording: true,
        problems: [{ kind: 'silent', text: 'Mara has not been recorded' }],
      }),
      () => undefined
    );
    servers.push(server);
    await new Promise<void>(r => server.once('listening', r));
    const port = (server.address() as AddressInfo).port;
    const ok = await fetch(`http://127.0.0.1:${port}/status`);
    expect(await ok.json()).toEqual({
      recording: true,
      problems: [{ kind: 'silent', text: 'Mara has not been recorded' }],
    });
    expect((await fetch(`http://127.0.0.1:${port}/other`)).status).toBe(404);
    expect((await fetch(`http://127.0.0.1:${port}/status`, { method: 'POST' })).status).toBe(404);
  });
});
