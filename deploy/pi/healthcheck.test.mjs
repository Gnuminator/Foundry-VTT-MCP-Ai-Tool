// Tests for deploy/pi/healthcheck.mjs: the container health checks, against small fake servers.
//   node --test deploy/pi/healthcheck.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  botHealthy,
  controlPing,
  httpOk,
  linkConnected,
  processRunning,
  run,
} from './healthcheck.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const dirs = [];
after(() => dirs.forEach(d => rmSync(d, { recursive: true, force: true })));

function listen(server) {
  return new Promise(resolve =>
    server.listen(0, '127.0.0.1', () => resolve(server.address().port))
  );
}

describe('healthcheck', () => {
  test('http: 2xx is healthy, 500 and a closed port are not', async () => {
    const server = http.createServer((req, res) => {
      res.statusCode = req.url === '/ok' ? 200 : 500;
      res.end('x');
    });
    const port = await listen(server);
    assert.equal(await httpOk(`http://127.0.0.1:${port}/ok`), null);
    assert.equal(await httpOk(`http://127.0.0.1:${port}/bad`), 'HTTP 500');
    server.close();
    assert.match(await httpOk(`http://127.0.0.1:${port}/ok`), /ECONN/);
  });

  test('control: an ok ping is healthy, other answers and silence are not', async () => {
    const good = net.createServer(s => s.on('data', () => s.write('{"id":"ping","ok":true}\n')));
    const odd = net.createServer(s => s.on('data', () => s.write('{"id":"ping","ok":false}\n')));
    const goodPort = await listen(good);
    const oddPort = await listen(odd);
    assert.equal(await controlPing(goodPort), null);
    assert.match(await controlPing(oddPort), /not ok/);
    good.close();
    odd.close();
    assert.match(await controlPing(goodPort), /ECONNREFUSED/);
  });

  test('link: healthy only when the bridge reports the module socket connected', async () => {
    const answer = module =>
      net.createServer(s =>
        s.on('data', () => s.write(`{"id":"link","result":{"ok":true,"module":"${module}"}}\n`))
      );
    const up = answer('connected');
    const down = answer('disconnected');
    const upPort = await listen(up);
    const downPort = await listen(down);
    assert.equal(await linkConnected(upPort), null);
    assert.match(await linkConnected(downPort), /no Foundry module socket/);
    up.close();
    down.close();
    assert.match(await linkConnected(upPort), /ECONNREFUSED/);
  });

  test('process: finds a command line in a fake /proc and says when there is none', () => {
    const proc = mkdtempSync(path.join(os.tmpdir(), 'hc-'));
    dirs.push(proc);
    mkdirSync(path.join(proc, '41'));
    writeFileSync(
      path.join(proc, '41', 'cmdline'),
      'node\0/app/gm-browser/assistant-gm.mjs\0run\0'
    );
    mkdirSync(path.join(proc, 'self'));
    assert.equal(processRunning('assistant-gm.mjs', proc), null);
    assert.match(processRunning('nothing-like-this', proc), /no process/);
  });

  test('bot: the status endpoint decides when its port is set; the process check decides when it is not', async () => {
    const proc = mkdtempSync(path.join(os.tmpdir(), 'hc-'));
    dirs.push(proc);
    mkdirSync(path.join(proc, '7'));
    writeFileSync(path.join(proc, '7', 'cmdline'), 'node\0dist/cli.js\0run\0');
    const empty = mkdtempSync(path.join(os.tmpdir(), 'hc-'));
    dirs.push(empty);

    const seen = [];
    const server = http.createServer((req, res) => {
      seen.push(req.url);
      res.statusCode = req.url === '/status' ? 200 : 404;
      res.end('{}');
    });
    const port = await listen(server);

    // answer: healthy through the endpoint, even though no process is visible (the endpoint is the evidence)
    assert.equal(
      await botHealthy('dist/cli.js run', { FOUNDRY_AI_BOT_STATUS_PORT: String(port) }, empty),
      null
    );
    assert.deepEqual(seen, ['/status']);
    // 0.0.0.0 and a host with odd characters are asked on loopback
    assert.equal(
      await botHealthy(
        'x',
        { FOUNDRY_AI_BOT_STATUS_PORT: String(port), FOUNDRY_AI_BOT_STATUS_HOST: '0.0.0.0' },
        empty
      ),
      null
    );
    assert.equal(
      await botHealthy(
        'x',
        { FOUNDRY_AI_BOT_STATUS_PORT: String(port), FOUNDRY_AI_BOT_STATUS_HOST: 'a b/c' },
        empty
      ),
      null
    );

    // no answer: a process is running but the endpoint is not, so the bot is unhealthy
    server.close();
    assert.match(
      await botHealthy('dist/cli.js run', { FOUNDRY_AI_BOT_STATUS_PORT: String(port) }, proc),
      /ECONN/
    );

    // unset or not a port: the process check, both ways
    for (const env of [
      {},
      { FOUNDRY_AI_BOT_STATUS_PORT: '' },
      { FOUNDRY_AI_BOT_STATUS_PORT: 'abc' },
      { FOUNDRY_AI_BOT_STATUS_PORT: '70000' },
    ]) {
      assert.equal(await botHealthy('dist/cli.js run', env, proc), null);
      assert.match(await botHealthy('dist/cli.js run', env, empty), /no process/);
    }
  });

  test('bot: a status that says loggedIn:false is unhealthy (incident 2026-12-15); a missing field or odd body is not', async () => {
    const empty = mkdtempSync(path.join(os.tmpdir(), 'hc-'));
    dirs.push(empty);
    let status = 200;
    let body = '';
    const server = http.createServer((req, res) => {
      res.statusCode = status;
      res.end(body);
    });
    const port = await listen(server);
    const env = { FOUNDRY_AI_BOT_STATUS_PORT: String(port) };
    const ask = () => botHealthy('dist/cli.js run', env, empty);

    body = '{"loggedIn":true,"recording":false,"problems":[]}';
    assert.equal(await ask(), null);

    body = '{"loggedIn":false,"recording":false,"problems":[]}';
    assert.match(await ask(), /not logged in to Discord/);

    // the bot's own login error line goes into the reason
    body =
      '{"loggedIn":false,"loginError":"EAI_AGAIN: getaddrinfo EAI_AGAIN discord.com","recording":false,"problems":[]}';
    assert.match(
      await ask(),
      /not logged in to Discord \(EAI_AGAIN: getaddrinfo EAI_AGAIN discord\.com\)/
    );

    // an older bot build has no loggedIn field; a body that is not JSON is not evidence of a logout
    for (const fine of ['{"recording":false,"problems":[]}', 'not json', '', 'null', '[]']) {
      body = fine;
      assert.equal(await ask(), null, `body ${JSON.stringify(fine)}`);
    }

    // a non-2xx answer is unhealthy whatever the body says
    status = 500;
    body = '{"loggedIn":true}';
    assert.equal(await ask(), 'HTTP 500');
    server.close();
  });

  test('bot: reads the port and host the way the bot does (IPv6 host, :: and Number()-style ports)', async t => {
    const empty = mkdtempSync(path.join(os.tmpdir(), 'hc-'));
    dirs.push(empty);
    const ok = http.createServer((req, res) => res.end('{}'));
    const port = await listen(ok);
    // the bot's parseStatusPort uses Number(): "+port" and "port.0" open the endpoint, so the check must ask it too
    assert.equal(await botHealthy('x', { FOUNDRY_AI_BOT_STATUS_PORT: `+${port}` }, empty), null);
    assert.equal(await botHealthy('x', { FOUNDRY_AI_BOT_STATUS_PORT: `${port}.0` }, empty), null);
    assert.equal(
      (await botHealthy('x', { FOUNDRY_AI_BOT_STATUS_PORT: '0' }, empty)) === null,
      false
    );
    ok.close();

    const v6 = http.createServer((req, res) => res.end('{}'));
    const v6port = await new Promise(resolve => {
      v6.once('error', () => resolve(0));
      v6.listen(0, '::1', () => resolve(v6.address().port));
    });
    if (!v6port) return t.skip('no IPv6 loopback on this machine');
    for (const host of ['::1', '::']) {
      assert.equal(
        await botHealthy(
          'x',
          { FOUNDRY_AI_BOT_STATUS_PORT: String(v6port), FOUNDRY_AI_BOT_STATUS_HOST: host },
          empty
        ),
        null
      );
    }
    v6.close();
  });

  test('run: usage errors are unhealthy, and the CLI exits 1 with the reason on stderr', async () => {
    assert.match(await run([]), /usage/);
    assert.match(await run(['control', 'abc']), /usage/);
    const r = spawnSync(
      process.execPath,
      [path.join(here, 'healthcheck.mjs'), 'http', 'http://127.0.0.1:1/'],
      {
        encoding: 'utf8',
      }
    );
    assert.equal(r.status, 1);
    assert.match(r.stderr, /^unhealthy: /);
  });
});
