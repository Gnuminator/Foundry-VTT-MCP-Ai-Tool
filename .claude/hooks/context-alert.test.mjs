// Tests for the context alert hook (context-alert.mjs): tail parsing, the 200k and 250k
// lines (250k and 300k for a lane, 350k and 450k for a 3D session), once per threshold, and silence on every failure.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  confirmedContextIn,
  has3dTitle,
  is3dSession,
  THREE_D_OUT_AT,
  THREE_D_PLAN_AT,
  contextFromTranscript,
  contextOf,
  lastContextIn,
  limitsFor,
  messageFor,
  LANE_OUT_AT,
  LANE_PLAN_AT,
  run,
  OUT_AT,
  PLAN_AT,
} from './context-alert.mjs';

const HOOK = path.join(path.dirname(fileURLToPath(import.meta.url)), 'context-alert.mjs');

function fixture() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'context-alert-test-'));
  const env = { CONTEXT_ALERT_STATE_DIR: path.join(root, 'state') };
  return { root, env, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

function turn(ctx, extra = {}) {
  // Split the context over the three counted fields; output tokens must not count.
  const cacheRead = Math.floor(ctx * 0.9);
  const cacheCreate = Math.floor(ctx * 0.09);
  return JSON.stringify({
    type: 'assistant',
    message: {
      id: `msg-${ctx}`,
      usage: {
        input_tokens: ctx - cacheRead - cacheCreate,
        cache_read_input_tokens: cacheRead,
        cache_creation_input_tokens: cacheCreate,
        output_tokens: 5000,
      },
    },
    ...extra,
  });
}

function transcript(root, lines, name = 't.jsonl') {
  const file = path.join(root, name);
  writeFileSync(file, `${lines.join('\n')}\n`);
  return file;
}

const input = (file, extra = {}) => ({
  session_id: 'sess-1',
  transcript_path: file,
  hook_event_name: 'PostToolUse',
  ...extra,
});

test('lastContextIn: the last main-thread usage wins, sidechain and non-assistant lines are ignored', () => {
  const lines = [
    turn(100_000),
    turn(120_000),
    JSON.stringify({ type: 'user', message: { content: 'hi' } }),
    turn(900_000, { isSidechain: true }),
    '{"type":"assistant","message":{"usage":',
    'not json at all "usage"',
  ];
  assert.equal(lastContextIn(lines), 120_000);
  assert.equal(lastContextIn(['{}', '']), null);
});

test('contextFromTranscript: a partial first line of the tail is skipped', () => {
  const { root, cleanup } = fixture();
  try {
    // The old big turn is cut in half by a tiny tail; only whole lines after it may count.
    const file = transcript(root, [turn(300_000), turn(150_000)]);
    const lastLine = turn(150_000).length + 1;
    assert.equal(contextFromTranscript(file, lastLine + 10), 150_000);
    // A tail that starts inside the only usable line yields nothing rather than a half line.
    assert.equal(contextFromTranscript(file, lastLine - 20), null);
    assert.equal(contextFromTranscript(file), 150_000);
  } finally {
    cleanup();
  }
});

test('contextFromTranscript: only the tail is read from a large file', () => {
  const { root, cleanup } = fixture();
  try {
    const filler = JSON.stringify({ type: 'user', message: { content: 'x'.repeat(2000) } });
    const lines = [turn(390_000)];
    for (let i = 0; i < 600; i++) lines.push(filler); // about 1.2 MB after the first turn
    lines.push(turn(210_000));
    const file = transcript(root, lines);
    assert.equal(contextFromTranscript(file), 210_000);
    // The 390k turn is outside the last 512 KB: with no other turn in the tail there is no answer.
    const only = transcript(root, [turn(390_000), ...lines.slice(1, 601)], 'only.jsonl');
    assert.equal(contextFromTranscript(only), null);
  } finally {
    cleanup();
  }
});

test('the default lines are 200k and 250k, whatever the environment says', () => {
  assert.equal(PLAN_AT, 200_000);
  assert.equal(OUT_AT, 250_000);
});

test('limitsFor: a lane (project dir under .claude/worktrees/) gets 250k and 300k, everything else 200k and 250k', () => {
  const main = { plan: 200_000, out: 250_000 };
  const lane = { plan: 250_000, out: 300_000 };
  assert.equal(LANE_PLAN_AT, 250_000);
  assert.equal(LANE_OUT_AT, 300_000);
  assert.deepEqual(limitsFor('C:\\P\\Foundry VTT AI Tool\\.claude\\worktrees\\lane-a-1'), lane);
  assert.deepEqual(limitsFor('C:/P/Foundry VTT AI Tool/.claude/worktrees/lane-a-1/packages'), lane);
  assert.deepEqual(limitsFor('/c/P/.CLAUDE/Worktrees/lane-a'), lane);
  assert.deepEqual(limitsFor('C:\\P\\Foundry VTT AI Tool'), main);
  assert.deepEqual(limitsFor('C:\\P\\.claude\\worktreesfoo\\a'), main);
  assert.deepEqual(limitsFor(undefined), main);
  assert.deepEqual(limitsFor(''), main);
});

test('run: a lane stays quiet at 220k, plans at 250k, is out at 300k; the main checkout keeps 200k and 250k', () => {
  const { root, env, cleanup } = fixture();
  try {
    const laneCwd = 'C:\\P\\Foundry\\.claude\\worktrees\\lane-a-1';
    const mainCwd = 'C:\\P\\Foundry';
    const at = (ctx, name) => transcript(root, [turn(ctx)], name);
    const laneEnv = { ...env, CLAUDE_PROJECT_DIR: laneCwd };
    assert.equal(run(input(at(220_000, 'l1.jsonl'), { cwd: laneCwd }), laneEnv), '');
    const plan = JSON.parse(run(input(at(252_000, 'l2.jsonl'), { cwd: laneCwd }), laneEnv));
    assert.equal(plan.systemMessage, 'Context 252k: plan the handover (lane skill).');
    assert.match(plan.hookSpecificOutput.additionalContext, /252k tokens .*250k.*Out by 300k/);
    assert.equal(run(input(at(280_000, 'l3.jsonl'), { cwd: laneCwd }), laneEnv), '');
    const out = JSON.parse(run(input(at(301_000, 'l4.jsonl'), { cwd: laneCwd }), laneEnv));
    assert.equal(out.systemMessage, 'Context 301k: hand over now.');
    assert.match(out.hookSpecificOutput.additionalContext, /hard line 300k/);
    // the planner in the main checkout
    const p = JSON.parse(
      run(input(at(202_000, 'm1.jsonl'), { cwd: mainCwd, session_id: 'p' }), env)
    );
    assert.match(p.hookSpecificOutput.additionalContext, /200k.*Out by 250k/);
    const po = JSON.parse(
      run(input(at(251_000, 'm2.jsonl'), { cwd: mainCwd, session_id: 'p' }), env)
    );
    assert.equal(po.systemMessage, 'Context 251k: hand over now.');
  } finally {
    cleanup();
  }
});

test('limitsFor: a worktree project dir or a worktree transcript folder makes a lane', () => {
  const lane = { plan: 250_000, out: 300_000 };
  const main = { plan: 200_000, out: 250_000 };
  const wt =
    'C:\\Users\\u\\.claude\\projects\\C--P-Foundry-VTT-AI-Tool--claude-worktrees-lane-a\\s.jsonl';
  const mainT = 'C:\\Users\\u\\.claude\\projects\\C--P-Foundry-VTT-AI-Tool\\s.jsonl';
  assert.deepEqual(limitsFor('C:\\P\\Foundry', wt), lane);
  assert.deepEqual(limitsFor('C:\\P\\Foundry', wt.toUpperCase()), lane);
  assert.deepEqual(limitsFor('C:\\P\\Foundry\\.claude\\worktrees\\a', undefined), lane);
  assert.deepEqual(limitsFor('C:\\P\\Foundry', mainT), main);
  assert.deepEqual(limitsFor(undefined, undefined), main);
});

test('run: the desktop-app lane shape and the planner that cd-ed into a worktree', () => {
  const { root, env, cleanup } = fixture();
  try {
    const lane = 'C:\\P\\Foundry\\.claude\\worktrees\\lane-a-1';
    const main = 'C:\\P\\Foundry';
    const file = transcript(root, [turn(260_000)]);
    const laneDir = path.join(root, 'C--P-Foundry--claude-worktrees-lane-a-1');
    mkdirSync(laneDir);
    const laneFile = transcript(laneDir, [turn(260_000)]);
    // desktop-app lane: project dir is the main checkout, the transcript sits in the worktree
    // folder, the cwd is the worktree -> lane, plan line only
    const a = run(input(laneFile, { cwd: lane, session_id: 'a' }), {
      ...env,
      CLAUDE_PROJECT_DIR: main,
    });
    assert.match(a, /plan the handover/);
    // project dir is the worktree, cwd moved to main -> still a lane
    const l = run(input(file, { cwd: main, session_id: 'l' }), {
      ...env,
      CLAUDE_PROJECT_DIR: lane,
    });
    assert.match(l, /plan the handover/);
    // planner in the main checkout that cd-ed into a lane: the cwd does not count, still out at 250k
    const p = run(input(file, { cwd: lane, session_id: 'p' }), {
      ...env,
      CLAUDE_PROJECT_DIR: main,
    });
    assert.match(p, /hand over now/);
  } finally {
    cleanup();
  }
});

test('run: silent under the plan line, plan line at 200k, out line at 250k', () => {
  const { root, env, cleanup } = fixture();
  try {
    const below = transcript(root, [turn(199_000)]);
    assert.equal(run(input(below), env), '');
    const plan = transcript(root, [turn(202_000)], 'plan.jsonl');
    const out = JSON.parse(run(input(plan), env));
    assert.equal(out.systemMessage, 'Context 202k: plan the handover (lane skill).');
    assert.equal(out.hookSpecificOutput.hookEventName, 'PostToolUse');
    assert.match(out.hookSpecificOutput.additionalContext, /202k tokens .*200k.*Out by 250k/);
    assert.match(out.hookSpecificOutput.additionalContext, /write the handover prompt and stop/);
  } finally {
    cleanup();
  }
});

test('run: a subagent event (agent_id) prints nothing and leaves the state for the main thread', () => {
  const { root, env, cleanup } = fixture();
  try {
    const file = transcript(root, [turn(202_000)]);
    assert.equal(run(input(file, { agent_id: 'agent-1', agent_type: 'general-purpose' }), env), '');
    // agent_type alone marks a main thread started with --agent: it gets its line
    const out = JSON.parse(run(input(file, { agent_type: 'planner' }), env));
    assert.equal(out.systemMessage, 'Context 202k: plan the handover (lane skill).');
  } finally {
    cleanup();
  }
});

test('run: each line prints once per session (200 then 210 once, then 250 prints the out line)', () => {
  const { root, env, cleanup } = fixture();
  try {
    const at = (ctx, name) => transcript(root, [turn(ctx)], name);
    assert.ok(run(input(at(200_000, 'a.jsonl')), env));
    assert.equal(run(input(at(210_000, 'b.jsonl')), env), '');
    const out = JSON.parse(
      run(input(at(251_000, 'c.jsonl'), { hook_event_name: 'UserPromptSubmit' }), env)
    );
    assert.equal(out.systemMessage, 'Context 251k: hand over now.');
    assert.equal(out.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
    assert.match(out.hookSpecificOutput.additionalContext, /stop taking new work/);
    assert.match(out.hookSpecificOutput.additionalContext, /write the handover prompt now/);
    assert.equal(run(input(at(270_000, 'd.jsonl')), env), '');
    // Another session has its own state.
    assert.ok(run(input(at(210_000, 'e.jsonl'), { session_id: 'sess-2' }), env));
    // After a compact the context falls under the plan line and the lines can fire again.
    assert.equal(run(input(at(80_000, 'f.jsonl')), env), '');
    assert.ok(run(input(at(205_000, 'g.jsonl')), env));
  } finally {
    cleanup();
  }
});

test('run: a first reading above the out line prints only the out line', () => {
  const { root, env, cleanup } = fixture();
  try {
    const file = transcript(root, [turn(280_000)]);
    const out = JSON.parse(run(input(file), env));
    assert.match(out.systemMessage, /hand over now/);
    assert.equal(run(input(file), env), '');
  } finally {
    cleanup();
  }
});

test('run: the old low-mode switches (env and thresholds file) no longer move the lines', () => {
  const { root, env, cleanup } = fixture();
  try {
    const thresholds = path.join(root, 'th.json');
    writeFileSync(thresholds, JSON.stringify({ plan: 100_000, out: 120_000 }));
    const old = { ...env, CONTEXT_ALERT_LOW: '1', CONTEXT_ALERT_THRESHOLDS_FILE: thresholds };
    assert.equal(run(input(transcript(root, [turn(110_000)], 's.jsonl')), old), '');
  } finally {
    cleanup();
  }
});

test('run: a missing or empty transcript, bad input and no session id print nothing', () => {
  const { root, env, cleanup } = fixture();
  try {
    assert.equal(run(input(path.join(root, 'missing.jsonl')), env), '');
    assert.equal(run(input(transcript(root, [], 'empty.jsonl')), env), '');
    assert.equal(run(input(root), env), ''); // a directory
    assert.equal(run(null, env), '');
    assert.equal(run({}, env), '');
    assert.equal(run('text', env), '');
    // A missing session id still works (state key "unknown").
    const file = transcript(root, [turn(360_000)]);
    assert.ok(run({ transcript_path: file }, env));
  } finally {
    cleanup();
  }
});

// A real doubled reading (2026-10-28, cache read): one response, an advisor call, reported about
// twice the true context between two normal ones. 38 false handovers came from such readings.
const DOUBLED_TRIPLE = [161_654, 327_920, 164_453];

test('confirmedContextIn: a doubled reading between two normal ones never counts', () => {
  const [a, phantom, b] = DOUBLED_TRIPLE;
  assert.equal(confirmedContextIn([turn(a), turn(phantom)]), a);
  assert.equal(confirmedContextIn([turn(a), turn(phantom), turn(b)]), b);
  assert.equal(confirmedContextIn([turn(phantom), turn(b)]), b);
  // Both responses big: the smaller one is the confirmed context.
  assert.equal(confirmedContextIn([turn(260_000), turn(270_000)]), 260_000);
  assert.equal(confirmedContextIn([turn(270_000)]), 270_000);
  assert.equal(confirmedContextIn([]), null);
});

test('confirmedContextIn: lines of one response do not confirm each other, sidechains are skipped', () => {
  const phantom = turn(DOUBLED_TRIPLE[1]);
  assert.equal(confirmedContextIn([turn(DOUBLED_TRIPLE[0]), phantom, phantom]), DOUBLED_TRIPLE[0]);
  assert.equal(
    confirmedContextIn([turn(DOUBLED_TRIPLE[0]), turn(900_000, { isSidechain: true })]),
    DOUBLED_TRIPLE[0]
  );
});

test('run: the doubled triple stays silent, a real climb past the line still fires', () => {
  const { root, env, cleanup } = fixture();
  try {
    const [a, phantom, b] = DOUBLED_TRIPLE;
    assert.equal(run(input(transcript(root, [turn(a), turn(phantom)], 'p1.jsonl')), env), '');
    assert.equal(run(input(transcript(root, [turn(phantom), turn(b)], 'p2.jsonl')), env), '');
    // Two real readings above the out line: the line fires on the smaller one.
    const real = transcript(root, [turn(255_000), turn(262_000)], 'real.jsonl');
    assert.match(JSON.parse(run(input(real), env)).systemMessage, /Context 255k: hand over now/);
  } finally {
    cleanup();
  }
});

// The real usage of the doubled response above (2026-10-28, an advisor call): the top level sums
// the two executor passes (163,467 + 164,453 cache read), `iterations` holds each pass.
const ADVISOR_USAGE = {
  input_tokens: 4,
  cache_creation_input_tokens: 2730,
  cache_read_input_tokens: 327_920,
  output_tokens: 454,
  iterations: [
    {
      type: 'message',
      input_tokens: 2,
      cache_read_input_tokens: 163_467,
      cache_creation_input_tokens: 986,
    },
    {
      type: 'advisor_message',
      input_tokens: 163_867,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 0,
    },
    {
      type: 'message',
      input_tokens: 2,
      cache_read_input_tokens: 164_453,
      cache_creation_input_tokens: 1744,
    },
  ],
};
const advisorTurn = () =>
  JSON.stringify({ type: 'assistant', message: { id: 'msg-advisor', usage: ADVISOR_USAGE } });

test('contextOf: an advisor response counts its last pass, not the summed top level', () => {
  assert.equal(contextOf(ADVISOR_USAGE), 2 + 164_453 + 1744);
  assert.equal(contextOf({ ...ADVISOR_USAGE, iterations: [] }), 4 + 327_920 + 2730);
  assert.equal(contextOf({ input_tokens: 1, cache_read_input_tokens: 2, iterations: 'x' }), 3);
  // Shapes without a usable executor pass fall back to the top level, never to 0.
  const top = { input_tokens: 1, cache_read_input_tokens: 2 };
  const only = it => contextOf({ ...top, iterations: it });
  assert.equal(only([ADVISOR_USAGE.iterations[1]]), 3);
  assert.equal(only([{ input_tokens: 9 }, null]), 3);
  assert.equal(only([{ type: 'message' }]), 3);
  // The last executor pass wins, not the first one or the advisor's own read.
  assert.equal(only([...ADVISOR_USAGE.iterations, ADVISOR_USAGE.iterations[1]]), 166_199);
});

test('run: an advisor call whose last pass is past the out line still fires', () => {
  const { root, env, cleanup } = fixture();
  try {
    const big = JSON.stringify({
      type: 'assistant',
      message: {
        id: 'msg-advisor-big',
        usage: {
          ...ADVISOR_USAGE,
          cache_read_input_tokens: 510_000,
          iterations: [
            { type: 'message', input_tokens: 2, cache_read_input_tokens: 254_000 },
            ADVISOR_USAGE.iterations[1],
            { type: 'message', input_tokens: 2, cache_read_input_tokens: 256_000 },
          ],
        },
      },
    });
    const file = transcript(root, [turn(255_000), big]);
    // The last pass (256,002), not the summed top level and not 0.
    assert.equal(lastContextIn(readFileSync(file, 'utf8').split('\n')), 256_002);
    assert.match(JSON.parse(run(input(file), env)).systemMessage, /Context 255k: hand over now/);
  } finally {
    cleanup();
  }
});

test('run: two advisor calls in a row at 166k stay silent', () => {
  const { root, env, cleanup } = fixture();
  try {
    const second = advisorTurn().replace('msg-advisor', 'msg-advisor-2');
    const file = transcript(root, [turn(160_000), advisorTurn(), second]);
    assert.equal(lastContextIn(readFileSync(file, 'utf8').split('\n')), 166_199);
    assert.equal(run(input(file), env), '');
  } finally {
    cleanup();
  }
});

test('confirmedContextIn: zero-usage synthetic messages do not count as a response', () => {
  const synthetic = JSON.stringify({
    type: 'assistant',
    message: {
      id: 'syn',
      model: '<synthetic>',
      usage: { input_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    },
  });
  assert.equal(confirmedContextIn([turn(260_000), turn(262_000), synthetic]), 260_000);
});

test('messageFor: the event name defaults to PostToolUse', () => {
  const m = messageFor(1, 202_000);
  assert.equal(m.hookSpecificOutput.hookEventName, 'PostToolUse');
});

test('the hook process: prints the plan line as JSON, and nothing on garbage stdin or no stdin', () => {
  const { root, env, cleanup } = fixture();
  try {
    const file = transcript(root, [turn(210_000)]);
    const spawn = stdin =>
      spawnSync(process.execPath, [HOOK], {
        input: stdin,
        encoding: 'utf8',
        env: { ...process.env, CLAUDE_PROJECT_DIR: '', ...env },
      });
    const ok = spawn(JSON.stringify(input(file)));
    assert.equal(ok.status, 0);
    assert.equal(
      JSON.parse(ok.stdout).systemMessage,
      'Context 210k: plan the handover (lane skill).'
    );
    for (const bad of ['not json', '', '[1,2', JSON.stringify({ transcript_path: 5 })]) {
      const r = spawn(bad);
      assert.equal(r.status, 0);
      assert.equal(r.stdout, '');
    }
  } finally {
    cleanup();
  }
});

// --- 3D sessions ---------------------------------------------------------------------------

const title = (customTitle, sessionId = 'sess-1') =>
  JSON.stringify({ type: 'custom-title', customTitle, sessionId });
const filler = JSON.stringify({ type: 'user', message: { content: 'x'.repeat(2000) } });
const bulk = n => Array.from({ length: n }, () => filler); // 600 lines is about 1.2 MB

test('has3dTitle: the own title starts with 3D, with or without a status word', () => {
  for (const t of [
    '3D: Ebbe hands',
    '3D characters (top lane)',
    'WORKING: 3D characters (top lane)',
    'DONE: 3D: Gideon',
  ]) {
    assert.equal(has3dTitle([title(t)], 'sess-1'), true, t);
  }
  for (const t of [
    'Planner',
    'Higher context limit for 3D sessions',
    'DONE: Ebbe, jaw and hood',
    'Blender 3D modeling research',
    '3Dprinting',
  ]) {
    assert.equal(has3dTitle([title(t)], 'sess-1'), false, t);
  }
});

test('has3dTitle: a quoted title, another session and a mention never count', () => {
  const quoted = JSON.stringify({
    type: 'user',
    message: { content: [{ type: 'tool_result', content: title('3D: Ebbe hands') }] },
  });
  const mention = JSON.stringify({
    type: 'assistant',
    message: { content: [{ type: 'text', text: 'the 3D: Ebbe lane, "custom-title"' }] },
  });
  assert.equal(has3dTitle([quoted, mention], 'sess-1'), false);
  assert.equal(has3dTitle([title('3D: Ebbe', 'other')], 'sess-1'), false);
  assert.equal(has3dTitle(['{"type":"custom-title","customTitle":"3D', 'x'], 'sess-1'), false);
});

test('limitsFor: a 3D session gets 350k and 450k; a lane keeps the lane lines', () => {
  assert.equal(THREE_D_PLAN_AT, 350_000);
  assert.equal(THREE_D_OUT_AT, 450_000);
  assert.deepEqual(limitsFor('C:\\P\\Foundry', undefined, true), { plan: 350_000, out: 450_000 });
  assert.deepEqual(limitsFor('C:\\P\\.claude\\worktrees\\a', undefined, true), {
    plan: 250_000,
    out: 300_000,
  });
});

test('run: each kind of session gets its own lines', () => {
  const { root, env, cleanup } = fixture();
  try {
    const main = { ...env, CLAUDE_PROJECT_DIR: 'C:\\P\\Foundry' };
    const go = (name, lines, id = 'sess-1', e = main) =>
      run(input(transcript(root, lines, name), { session_id: id }), e);
    // 3D: quiet at 300k, plans at 350k, out at 450k
    const d3 = id => title('3D: Ebbe hands', id);
    assert.equal(go('a.jsonl', [d3('d'), turn(300_000)], 'd'), '');
    assert.match(go('b.jsonl', [d3('d'), turn(352_000)], 'd'), /350k.*Out by 450k/);
    assert.equal(go('c.jsonl', [d3('d'), turn(420_000)], 'd'), '');
    assert.match(go('e.jsonl', [d3('d'), turn(451_000)], 'd'), /hard line 450k/);
    // a planner that only mentions 3D keeps 200k and 250k
    const mentions = [
      title('Planner', 'p'),
      JSON.stringify({ type: 'user', message: { content: 'Start "3D: Ebbe" from party-3d' } }),
      turn(252_000),
    ];
    assert.match(go('p.jsonl', mentions, 'p'), /hard line 250k/);
    // a coding lane in a worktree, even with a 3D title
    const lane = { ...env, CLAUDE_PROJECT_DIR: 'C:\\P\\Foundry\\.claude\\worktrees\\a' };
    assert.match(
      go('l.jsonl', [title('3D: hook', 'l'), turn(301_000)], 'l', lane),
      /hard line 300k/
    );
    // no title at all
    assert.match(go('n.jsonl', [turn(252_000)], 'n'), /hard line 250k/);
  } finally {
    cleanup();
  }
});

test('is3dSession: found in the head of a big transcript, and kept after a rename', () => {
  const { root, env, cleanup } = fixture();
  try {
    const head = transcript(root, [title('3D: Ebbe'), ...bulk(600), turn(300_000)], 'h.jsonl');
    assert.equal(is3dSession(head, 'sess-1', env), true);
    // a title set late is seen in the tail, and survives once it has scrolled away
    const late = transcript(root, [...bulk(600), title('3D: Jorr', 's2')], 'late.jsonl');
    assert.equal(is3dSession(late, 's2', env), true);
    const gone = transcript(
      root,
      [title('Planner', 's2'), ...bulk(600), title('DONE: Jorr', 's2')],
      'gone.jsonl'
    );
    assert.equal(is3dSession(gone, 's2', env), true);
    // a title only in the middle of a file nobody had seen is missed: the normal lines
    const middle = transcript(
      root,
      [...bulk(300), title('3D: x', 's3'), ...bulk(300)],
      'mid.jsonl'
    );
    assert.equal(is3dSession(middle, 's3', env), false);
    assert.equal(is3dSession(path.join(root, 'missing.jsonl'), 's4', env), false);
  } finally {
    cleanup();
  }
});

test('run: the 3D mark survives a level reset after a compact', () => {
  const { root, env, cleanup } = fixture();
  try {
    const at = (lines, name) => run(input(transcript(root, lines, name)), env);
    assert.ok(at([title('3D: Ebbe'), turn(360_000)], 'a.jsonl'));
    assert.equal(at([turn(50_000)], 'b.jsonl'), '');
    assert.equal(at([turn(300_000)], 'c.jsonl'), '');
    assert.match(at([turn(352_000)], 'd.jsonl'), /350k/);
  } finally {
    cleanup();
  }
});
