// Tests for guard-model.mjs:  node --test .claude/hooks/guard-model.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { SEARCH_AGENTS, decide, run } from './guard-model.mjs';
import { MODEL_IDS, isCurrentModel } from './model-ids.mjs';

const HOOK = path.join(path.dirname(fileURLToPath(import.meta.url)), 'guard-model.mjs');
const START = 'mcp__ccd_session__start_session';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OLD = ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-opus-5-1', 'claude-sonnet-4-5'];

test('an older model id is denied, on Agent and on start_session', () => {
  for (const model of OLD) {
    assert.match(decide('Agent', { prompt: 'x', model }), /not a current model id/, model);
    const call = { title: 't', prompt: 'p', initiation: 'user_asked', model, effort: 'medium' };
    assert.match(decide(START, call), /not a current model id/, model);
  }
});

test('current ids pass, also with a context suffix or a date stamp', () => {
  for (const model of [
    ...Object.values(MODEL_IDS),
    'claude-sonnet-5-6[1m]',
    'claude-haiku-5-5-20261101',
  ]) {
    assert.equal(decide('Agent', { prompt: 'x', model }), null, model);
  }
});

test('a search agent on opus or fable is denied, other agents may use opus', () => {
  for (const subagent_type of SEARCH_AGENTS) {
    for (const model of ['opus', 'fable', MODEL_IDS.opus]) {
      assert.match(decide('Agent', { prompt: 'x', subagent_type, model }), /"sonnet" or "haiku"/);
    }
    for (const model of ['sonnet', 'haiku']) {
      assert.equal(decide('Agent', { prompt: 'x', subagent_type, model }), null);
    }
  }
  for (const subagent_type of ['review-pi-ci', 'Plan', 'general-purpose', undefined]) {
    assert.equal(decide('Agent', { prompt: 'x', subagent_type, model: 'opus' }), null);
  }
});

// skills/planner/SKILL.md is left out: the lane audit-skills rewrites that line (2027-01-02).
test('no hook, agent, skill or script outside tests names an older model id', () => {
  const found = [];
  const walk = dir => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name !== 'node_modules') walk(file);
      } else if (/\.(mjs|js|json|md|ps1|sh)$/.test(e.name) && !/\.test\./.test(e.name)) {
        const rel = path.relative(REPO, file).replace(/\\/g, '/');
        if (rel === '.claude/skills/planner/SKILL.md') continue;
        for (const [id] of readFileSync(file, 'utf8').matchAll(
          /claude-(sonnet|opus|haiku|fable)-\d[\d-]*/g
        )) {
          if (!isCurrentModel(id)) found.push(`${rel}: ${id}`);
        }
      }
    }
  };
  for (const d of ['.claude/hooks', '.claude/agents', '.claude/skills', 'scripts']) {
    walk(path.join(REPO, d));
  }
  assert.deepEqual(found, []);
});

test('Agent and Task calls without a model are denied', () => {
  for (const tool of ['Agent', 'Task']) {
    assert.ok(decide(tool, { prompt: 'x' }), tool);
    assert.ok(decide(tool, { prompt: 'x', model: '' }), `${tool} empty`);
    assert.ok(decide(tool, { prompt: 'x', model: '   ' }), `${tool} blank`);
    assert.ok(decide(tool, { prompt: 'x', subagent_type: 'Explore' }), `${tool} typed agent`);
    assert.ok(decide(tool, null), `${tool} no input`);
  }
});

test('Agent and Task calls with a model pass', () => {
  for (const model of ['sonnet', 'haiku', 'opus', 'claude-sonnet-5-6']) {
    assert.equal(decide('Agent', { prompt: 'x', model }), null, model);
    assert.equal(decide('Task', { prompt: 'x', model }), null, model);
  }
});

test('a fork Agent call needs no model', () => {
  assert.equal(decide('Agent', { prompt: 'x', subagent_type: 'fork' }), null);
});

test('start_session without a model is denied (new sessions, cards and successors)', () => {
  for (const initiation of ['user_asked', 'own_initiative', 'offer']) {
    assert.ok(decide(START, { title: 't', prompt: 'do it', initiation }), initiation);
  }
  assert.ok(
    decide(START, { title: 't', prompt: 'do it', initiation: 'own_initiative', model: '' })
  );
  assert.ok(
    decide(START, { proposal_id: 'p1', prompt: 'new brief' }),
    'proposal_id with a prompt is a new brief'
  );
  assert.ok(decide(START, { title: 't', initiation: 'user_asked' }), 'title-only but not an offer');
});

test('start_session with a model id passes', () => {
  for (const model of ['claude-sonnet-5-6', 'claude-haiku-5-5', 'claude-opus-5-6']) {
    for (const initiation of ['user_asked', 'own_initiative']) {
      const call = { title: 't', prompt: 'p', initiation, model, effort: 'medium' };
      assert.equal(decide(START, call), null, model);
    }
  }
});

test('start_session with a model needs effort medium', () => {
  const call = { title: 't', prompt: 'p', initiation: 'user_asked', model: 'claude-sonnet-5-6' };
  for (const effort of [undefined, '', 'low', 'high', 'max', 5]) {
    assert.match(decide(START, { ...call, effort }), /effort: "medium"/, String(effort));
  }
});

test('start_session with an alias is denied: the tool takes ids and may ignore an alias', () => {
  for (const model of ['sonnet', 'haiku', 'opus', ' sonnet ']) {
    const reason = decide(START, { title: 't', prompt: 'p', initiation: 'user_asked', model });
    assert.match(reason, /claude-sonnet-5-6/, model);
  }
});

test('a model that is not a string counts as none', () => {
  assert.ok(decide('Agent', { prompt: 'x', model: 5 }));
  assert.ok(decide('Agent', { prompt: 'x', model: ['sonnet'] }));
  assert.ok(decide(START, { title: 't', prompt: 'p', model: 5 }));
  assert.ok(decide(START, { title: 't', prompt: 'p', model: ['claude-sonnet-5-6'] }));
});

test('start_session exemptions: fork, cloud, starting a proposal, the title-only offer', () => {
  assert.equal(decide(START, { title: 't', prompt: 'p', context: 'fork' }), null);
  assert.equal(
    decide(START, { title: 't', context: 'fork' }),
    null,
    'a fork needs no prompt either'
  );
  assert.equal(
    decide(START, { title: 't', prompt: 'p', initiation: 'user_asked', target: 'cloud' }),
    null
  );
  assert.equal(decide(START, { proposal_id: 'p1' }), null);
  assert.equal(decide(START, { title: 't', initiation: 'offer' }), null);
});

test('a preset does not stand in for a model', () => {
  assert.ok(decide(START, { title: 't', prompt: 'p', initiation: 'user_asked', preset: 'usual' }));
});

test('other tools are not this hook’s business', () => {
  assert.equal(decide('Bash', { command: 'ls' }), null);
  assert.equal(decide('mcp__ccd_session__hand_off_to_session', { title: 't' }), null);
});

test('the deny reason names the CLAUDE.md Models rule and the hook', () => {
  const out = JSON.parse(run({ tool_name: 'Agent', tool_input: { prompt: 'x' } }));
  assert.equal(out.hookSpecificOutput.hookEventName, 'PreToolUse');
  assert.equal(out.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(out.hookSpecificOutput.permissionDecisionReason, /CLAUDE\.md "Models"/);
  assert.match(out.hookSpecificOutput.permissionDecisionReason, /guard-model\.mjs/);
  assert.equal(run({ tool_name: 'Agent', tool_input: { prompt: 'x', model: 'haiku' } }), '');
});

test('run never throws on a malformed payload', () => {
  for (const input of [null, undefined, {}, { tool_name: 5 }, { tool_name: 'Agent' }]) {
    assert.doesNotThrow(() => run(input));
  }
  // On purpose: a matched tool with no tool_input is denied (no model), while unparseable JSON on
  // stdin is allowed (see the process test).
  assert.ok(run({ tool_name: 'Agent' }));
});

test('as a process: deny JSON on a blank model, nothing otherwise or on bad input', () => {
  const go = stdin => spawnSync(process.execPath, [HOOK], { input: stdin, encoding: 'utf8' });
  const deny = go(JSON.stringify({ tool_name: 'Agent', tool_input: { prompt: 'x' } }));
  assert.equal(deny.status, 0);
  assert.equal(JSON.parse(deny.stdout).hookSpecificOutput.permissionDecision, 'deny');
  const tool_input = { title: 't', prompt: 'p', model: 'claude-sonnet-5-6', effort: 'medium' };
  const ok = go(JSON.stringify({ tool_name: START, tool_input }));
  assert.equal(ok.status, 0);
  assert.equal(ok.stdout, '');
  assert.equal(go('not json').stdout, '');
});
