import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const stage5 = readFileSync(path.join(here, 'remote', '5-tool.sh'), 'utf8');

const compose = readFileSync(
  path.join(here, '..', '..', 'deploy', 'pi', 'compose.yml'),
  'utf8'
).replace(/\r\n/g, '\n');
const composeBridge = compose.slice(
  compose.indexOf('\n  bridge:\n'),
  compose.indexOf('\n  dashboard:\n')
);

test('the container bridge logs at info into the mounted data folder, not its own /tmp', () => {
  const dataDir = '${TOOL_DATA_DIR:-/var/lib/foundry-ai-tool}';
  assert.ok(composeBridge.includes('\n      LOG_LEVEL: ${LOG_LEVEL:-info}\n'));
  assert.ok(composeBridge.includes(`\n      LOG_FILE_PATH: ${dataDir}/logs/mcp-server.log\n`));
  assert.ok(composeBridge.includes(`\n      - ${dataDir}:${dataDir}\n`), 'the folder is mounted');
});

// The bridge unit is the text between its [Unit] block and the dashboard unit.
const bridgeUnit = stage5.slice(
  stage5.indexOf('bridge_unit="'),
  stage5.indexOf('dashboard_unit="')
);

test('the Pi bridge logs at info into a file under the data dir, not the private /tmp', () => {
  assert.match(bridgeUnit, /^Environment=LOG_LEVEL=info$/m);
  assert.match(bridgeUnit, /^Environment=LOG_FILE_PATH=\$TOOL_DATA\/logs\/mcp-server\.log$/m);
});

test('the log settings come before bridge.env, so bridge.env can override them', () => {
  const log = bridgeUnit.indexOf('LOG_FILE_PATH=');
  const env = bridgeUnit.indexOf('EnvironmentFile=-$TOOL_ETC/bridge.env');
  assert.ok(log > 0 && env > log);
});

test('the log folder is inside the unit ReadWritePaths and is made by the stage', () => {
  const rw = stage5.match(/^ReadWritePaths=([^\s"]+)"?$/m);
  const logPath = bridgeUnit.match(/^Environment=LOG_FILE_PATH=(\S+)$/m);
  assert.ok(rw && logPath);
  assert.ok(logPath[1].startsWith(`${rw[1]}/`));
  assert.ok(stage5.includes('"$TOOL_DATA/logs"'), 'the stage creates the log folder with an owner');
});
