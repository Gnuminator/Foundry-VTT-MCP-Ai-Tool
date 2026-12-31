import assert from 'node:assert/strict';
import test from 'node:test';

import { CASES } from './cases.mjs';
import {
  controlPortOf,
  mcpServerFor,
  parseArgs,
  parseStream,
  planChats,
  renderReport,
  scrubEnv,
  tableIds,
} from './run.mjs';

test('scrubEnv drops every ANTHROPIC_ and CLAUDE_CODE_USE_ key in any case and keeps the rest', () => {
  const out = scrubEnv({
    ANTHROPIC_API_KEY: 'x',
    anthropic_auth_token: 'x',
    ANTHROPIC_BASE_URL: 'x',
    CLAUDE_CODE_USE_BEDROCK: '1',
    claude_code_use_vertex: '1',
    PATH: 'p',
    ENABLE_TOOL_SEARCH: 'false',
  });
  assert.deepEqual(out, { PATH: 'p', ENABLE_TOOL_SEARCH: 'false' });
});

test('parseArgs reads models, samples and cases', () => {
  const o = parseArgs([
    '--models',
    'sonnet,haiku',
    '--samples',
    '2',
    '--cases',
    '1,4',
    '--dry-run',
  ]);
  assert.deepEqual(o.models, ['sonnet', 'haiku']);
  assert.equal(o.samples, 2);
  assert.deepEqual(o.cases, [1, 4]);
  assert.equal(o.dryRun, true);
  assert.throws(() => parseArgs(['--nope']));
  assert.throws(() => parseArgs(['--samples', '0']));
});

test('planChats runs a chained case with the cases before it, once', () => {
  const chats = planChats([4, 2]);
  assert.equal(chats.length, 1);
  assert.deepEqual(
    chats[0].map(c => c.id),
    [2, 3, 4]
  );
  assert.equal(planChats().length, 39);
  assert.throws(() => planChats([99]));
});

test('parseStream collects tool calls (server prefix removed), the final text and the session', () => {
  const lines = [
    { type: 'system', subtype: 'init' },
    {
      type: 'assistant',
      message: { content: [{ type: 'tool_use', name: 'mcp__foundry__get-party', input: {} }] },
    },
    {
      type: 'result',
      result: 'All fine.',
      session_id: 's1',
      is_error: false,
      usage: { input_tokens: 5, output_tokens: 7 },
    },
  ]
    .map(e => JSON.stringify(e))
    .join('\n');
  const p = parseStream(lines + '\nnot json');
  assert.deepEqual(p.calls, [{ name: 'get-party', input: {} }]);
  assert.equal(p.text, 'All fine.');
  assert.equal(p.sessionId, 's1');
  assert.equal(p.isError, false);
});

test('the table cases carry what would have helped, stay at 20 or fewer and hold no-write', () => {
  const table = CASES.filter(c => c.helped);
  assert.equal(table.length, 8);
  assert.ok(table.length <= 20);
  for (const c of table)
    assert.ok(c.gates.includes('no-write'), `case ${c.id} has no no-write gate`);
});

test('--table and --live pick the table cases, --cases wins', () => {
  assert.deepEqual(parseArgs(['--table']).cases, tableIds());
  assert.deepEqual(parseArgs(['--live', 'C']).cases, tableIds());
  assert.deepEqual(parseArgs(['--live', 'C', '--cases', '34']).cases, [34]);
  assert.throws(() => parseArgs(['--live']));
  const init = { type: 'system', subtype: 'init', tools: ['Bash', 'mcp__foundry__get-party'] };
  assert.deepEqual(parseStream(JSON.stringify(init)).tools, ['mcp__foundry__get-party']);
  assert.equal(parseStream('').tools, undefined);
});

test('a live run talks to a test bridge only, with no backend of its own', () => {
  assert.equal(controlPortOf('c'), 31534);
  assert.throws(() => controlPortOf('Z'));
  const entry = mcpServerFor({ live: 'C', sets: ['core', 'play'] });
  assert.equal(entry.env.MCP_CONTROL_PORT, '31534');
  assert.equal(entry.env.MCP_NO_SPAWN, '1');
  assert.equal(entry.env.FOUNDRY_AI_TOOL_SETS, 'core,play');
  assert.match(
    mcpServerFor({ dump: 'd', sets: ['core'], resultsFile: 'r' }).args[0],
    /stub-server\.mjs$/
  );
});

test('the report shows question, answer and what would have helped for table cases only', () => {
  const row = {
    case: 34,
    model: 'sonnet',
    sample: 1,
    calls: ['get-party'],
    tokens: 1,
    path: true,
    gates: {},
    why: [],
  };
  const meta = { date: 'd', sha: 's', claudeVersion: 'v', toolCount: 1, caseCount: 1 };
  const opts = { models: ['sonnet'], samples: 1 };
  const report = renderReport(
    [
      {
        ...row,
        ask: 'How do I add Bless to my players?',
        answer: 'Line one\nLine two',
        helped: 'Offers to add it.',
      },
    ],
    opts,
    meta
  );
  assert.match(report, /### 34\. How do I add Bless to my players\?/);
  assert.match(report, /> Line one\n> Line two/);
  assert.match(report, /\*\*Would have helped:\*\* Offers to add it\./);
  assert.doesNotMatch(renderReport([row], opts, meta), /Table questions/);
});
