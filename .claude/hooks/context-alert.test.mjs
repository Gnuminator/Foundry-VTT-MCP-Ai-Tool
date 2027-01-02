// Tests for the context alert hook (context-alert.mjs): tail parsing, the 400k, 450k and 500k
// lines (300k and 350k for a lane that is not 3D), once per threshold, and silence on every
// failure.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  confirmedContextIn,
  contextFromTranscript,
  has3dMarker,
  is3dSession,
  WARN_AT,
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

const MAIN = { plan: 400_000, warn: 450_000, out: 500_000 };
const LANE = { plan: 300_000, warn: null, out: 350_000 };

test('the lines are 400k, 450k and 500k, and 300k and 350k for a lane', () => {
  assert.deepEqual([PLAN_AT, WARN_AT, OUT_AT], [400_000, 450_000, 500_000]);
  assert.deepEqual([LANE_PLAN_AT, LANE_OUT_AT], [300_000, 350_000]);
});

test('limitsFor: a lane (project dir under .claude/worktrees/) gets 300k and 350k, everything else 400k, 450k, 500k', () => {
  const main = MAIN;
  const lane = LANE;
  assert.deepEqual(limitsFor('C:\\P\\Foundry VTT AI Tool\\.claude\\worktrees\\lane-a-1'), lane);
  assert.deepEqual(limitsFor('C:/P/Foundry VTT AI Tool/.claude/worktrees/lane-a-1/packages'), lane);
  assert.deepEqual(limitsFor('/c/P/.CLAUDE/Worktrees/lane-a'), lane);
  assert.deepEqual(limitsFor('C:\\P\\Foundry VTT AI Tool'), main);
  assert.deepEqual(limitsFor('C:\\P\\.claude\\worktreesfoo\\a'), main);
  assert.deepEqual(limitsFor(undefined), main);
  assert.deepEqual(limitsFor(''), main);
});

test('run: a lane plans at 300k and is blocked at 350k with no second warning; the main checkout has three lines', () => {
  const { root, env, cleanup } = fixture();
  try {
    const laneCwd = 'C:\\P\\Foundry\\.claude\\worktrees\\lane-a-1';
    const mainCwd = 'C:\\P\\Foundry';
    const at = (ctx, name) => transcript(root, [turn(ctx)], name);
    const laneEnv = { ...env, CLAUDE_PROJECT_DIR: laneCwd };
    assert.equal(run(input(at(299_000, 'l1.jsonl'), { cwd: laneCwd }), laneEnv), '');
    const plan = JSON.parse(run(input(at(302_000, 'l2.jsonl'), { cwd: laneCwd }), laneEnv));
    assert.equal(plan.systemMessage, 'Context 302k: plan the handover (lane skill).');
    assert.match(plan.hookSpecificOutput.additionalContext, /302k tokens .*300k.*Blocked at 350k/);
    assert.doesNotMatch(plan.hookSpecificOutput.additionalContext, /Second warning/);
    assert.equal(run(input(at(345_000, 'l3.jsonl'), { cwd: laneCwd }), laneEnv), '');
    const out = JSON.parse(run(input(at(351_000, 'l4.jsonl'), { cwd: laneCwd }), laneEnv));
    assert.equal(out.systemMessage, 'Context 351k: hand over now.');
    assert.match(out.hookSpecificOutput.additionalContext, /block line 350k/);
    // the planner in the main checkout
    const go = (ctx, name) => run(input(at(ctx, name), { cwd: mainCwd, session_id: 'p' }), env);
    assert.equal(go(399_000, 'm0.jsonl'), '');
    const p = JSON.parse(go(402_000, 'm1.jsonl'));
    assert.match(
      p.hookSpecificOutput.additionalContext,
      /400k.*Second warning at 450k\. Blocked at 500k/
    );
    const w = JSON.parse(go(451_000, 'm2.jsonl'));
    assert.equal(w.systemMessage, 'Context 451k: second warning, hand over now.');
    assert.match(w.hookSpecificOutput.additionalContext, /second warning 450k.*Blocked at 500k/);
    const po = JSON.parse(go(501_000, 'm3.jsonl'));
    assert.equal(po.systemMessage, 'Context 501k: hand over now.');
    assert.match(po.hookSpecificOutput.additionalContext, /block line 500k/);
  } finally {
    cleanup();
  }
});

test('limitsFor: a worktree project dir or a worktree transcript folder makes a lane', () => {
  const lane = LANE;
  const main = MAIN;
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
    const file = transcript(root, [turn(310_000)]);
    const laneDir = path.join(root, 'C--P-Foundry--claude-worktrees-lane-a-1');
    mkdirSync(laneDir);
    const laneFile = transcript(laneDir, [turn(310_000)]);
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
    // planner in the main checkout that cd-ed into a lane: the cwd does not count, quiet to 400k
    const p = run(input(file, { cwd: lane, session_id: 'p' }), {
      ...env,
      CLAUDE_PROJECT_DIR: main,
    });
    assert.equal(p, '');
  } finally {
    cleanup();
  }
});

test('run: silent under the plan line, plan line at 400k', () => {
  const { root, env, cleanup } = fixture();
  try {
    const below = transcript(root, [turn(399_000)]);
    assert.equal(run(input(below), env), '');
    const plan = transcript(root, [turn(402_000)], 'plan.jsonl');
    const out = JSON.parse(run(input(plan), env));
    assert.equal(out.systemMessage, 'Context 402k: plan the handover (lane skill).');
    assert.equal(out.hookSpecificOutput.hookEventName, 'PostToolUse');
    assert.match(out.hookSpecificOutput.additionalContext, /402k tokens .*400k.*Blocked at 500k/);
    assert.match(out.hookSpecificOutput.additionalContext, /write the handover prompt and stop/);
  } finally {
    cleanup();
  }
});

test('run: a subagent event (agent_id) prints nothing and leaves the state for the main thread', () => {
  const { root, env, cleanup } = fixture();
  try {
    const file = transcript(root, [turn(402_000)]);
    assert.equal(run(input(file, { agent_id: 'agent-1', agent_type: 'general-purpose' }), env), '');
    // agent_type alone marks a main thread started with --agent: it gets its line
    const out = JSON.parse(run(input(file, { agent_type: 'planner' }), env));
    assert.equal(out.systemMessage, 'Context 402k: plan the handover (lane skill).');
  } finally {
    cleanup();
  }
});

test('run: each line prints once per session (400, then 450, then 500)', () => {
  const { root, env, cleanup } = fixture();
  try {
    const at = (ctx, name) => transcript(root, [turn(ctx)], name);
    assert.ok(run(input(at(400_000, 'a.jsonl')), env));
    assert.equal(run(input(at(410_000, 'b.jsonl')), env), '');
    const warn = JSON.parse(
      run(input(at(451_000, 'c.jsonl'), { hook_event_name: 'UserPromptSubmit' }), env)
    );
    assert.equal(warn.systemMessage, 'Context 451k: second warning, hand over now.');
    assert.equal(warn.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
    assert.match(warn.hookSpecificOutput.additionalContext, /stop taking new work/);
    assert.match(warn.hookSpecificOutput.additionalContext, /write the handover prompt now/);
    assert.equal(run(input(at(470_000, 'd.jsonl')), env), '');
    assert.match(run(input(at(501_000, 'd2.jsonl')), env), /block line 500k/);
    assert.equal(run(input(at(520_000, 'd3.jsonl')), env), '');
    // Another session has its own state.
    assert.ok(run(input(at(410_000, 'e.jsonl'), { session_id: 'sess-2' }), env));
    // After a compact the context falls under the plan line and the lines can fire again.
    assert.equal(run(input(at(80_000, 'f.jsonl')), env), '');
    assert.ok(run(input(at(405_000, 'g.jsonl')), env));
  } finally {
    cleanup();
  }
});

test('run: a first reading above the block line prints only the block line', () => {
  const { root, env, cleanup } = fixture();
  try {
    const file = transcript(root, [turn(520_000)]);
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
    const file = transcript(root, [turn(410_000)]);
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
    // Two real readings above the block line: the line fires on the smaller one.
    const real = transcript(root, [turn(505_000), turn(512_000)], 'real.jsonl');
    assert.match(JSON.parse(run(input(real), env)).systemMessage, /Context 505k: hand over now/);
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
          cache_read_input_tokens: 1_010_000,
          iterations: [
            { type: 'message', input_tokens: 2, cache_read_input_tokens: 504_000 },
            ADVISOR_USAGE.iterations[1],
            { type: 'message', input_tokens: 2, cache_read_input_tokens: 506_000 },
          ],
        },
      },
    });
    const file = transcript(root, [turn(505_000), big]);
    // The last pass (506,002), not the summed top level and not 0.
    assert.equal(lastContextIn(readFileSync(file, 'utf8').split('\n')), 506_002);
    assert.match(JSON.parse(run(input(file), env)).systemMessage, /Context 505k: hand over now/);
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

// --- 3D sessions ---------------------------------------------------------------------------

const title = (customTitle, sessionId = 'sess-1') =>
  JSON.stringify({ type: 'custom-title', customTitle, sessionId });
const skillCall = (skill = '3d-character', extra = {}) =>
  JSON.stringify({
    type: 'assistant',
    message: { content: [{ type: 'tool_use', name: 'Skill', input: { skill } }] },
    ...extra,
  });
const skillText = text => ({ type: 'text', text });
const slashSkill = JSON.stringify({
  type: 'user',
  isMeta: true,
  message: {
    content: [
      skillText('Base directory for this skill: C:\\U\\.claude\\skills\\3d-character\n\n# 3D'),
    ],
  },
});
const mention = text => JSON.stringify({ type: 'user', message: { content: text } });
const filler = mention('x'.repeat(2000));
const bulk = n => Array.from({ length: n }, () => filler); // 600 lines is about 1.2 MB

test('has3dMarker: a 3D title or the session loading the 3D skill', () => {
  for (const t of [
    '3D: Ebbe hands',
    '3D characters (top lane)',
    'WORKING: 3D characters (top lane)',
    'SPARE: 3D top lane',
  ]) {
    assert.equal(has3dMarker([title(t)], 'sess-1'), true, t);
  }
  for (const t of [
    'Planner',
    'Higher context limit for 3D sessions',
    '3D skill: independent review',
    'REVIEWERS: 3D pictures',
    'PLANNER: 3D backlog',
    'SPARE: Ebbe hands',
    'Gideon v2 reserve 4',
  ]) {
    assert.equal(has3dMarker([title(t)], 'sess-1'), false, t);
  }
  assert.equal(has3dMarker([skillCall()], 'sess-1'), true);
  assert.equal(has3dMarker([slashSkill], 'sess-1'), true);
});

test('has3dMarker: a mention, a quote, another skill, a subagent and another session never count', () => {
  const lines = [
    mention('Start "3D: Ebbe" in party-3d with the 3d-character skill'),
    mention('Base directory for this skill: C:\\U\\.claude\\skills\\3d-character'),
    JSON.stringify({
      type: 'user',
      message: { content: [{ type: 'tool_result', content: title('3D: Ebbe') }] },
    }),
    skillCall('lane'),
    skillCall('3d-character-review'),
    skillCall('3d-character', { isSidechain: true }),
    title('3D: Ebbe', 'other'),
    '{"type":"custom-title","customTitle":"3D',
  ];
  assert.equal(has3dMarker(lines, 'sess-1'), false);
});

test('limitsFor: a 3D session gets the main-checkout lines, in a worktree too', () => {
  assert.deepEqual(limitsFor('C:\\P\\Foundry', undefined, true), MAIN);
  assert.deepEqual(limitsFor('C:\\P\\.claude\\worktrees\\a', undefined, true), MAIN);
});

test('run: each kind of session gets its own lines', () => {
  const { root, env, cleanup } = fixture();
  try {
    const main = { ...env, CLAUDE_PROJECT_DIR: 'C:\\P\\Foundry' };
    const lane = { ...env, CLAUDE_PROJECT_DIR: 'C:\\P\\Foundry\\.claude\\worktrees\\a' };
    const go = (lines, id, e = main) =>
      run(input(transcript(root, lines, `${id}.jsonl`), { session_id: id }), e);
    const d3 = id => title('3D: Ebbe hands', id);
    // 3D in the main checkout and in a worktree alike: 400k, 450k, 500k
    for (const [e, p] of [
      [main, 'm'],
      [lane, 'w'],
    ]) {
      assert.equal(go([d3(`${p}a`), turn(399_000)], `${p}a`, e), '');
      assert.match(go([d3(`${p}b`), turn(402_000)], `${p}b`, e), /400k.*Blocked at 500k/);
      assert.match(go([d3(`${p}c`), turn(452_000)], `${p}c`, e), /second warning 450k/);
      assert.match(go([d3(`${p}d`), turn(501_000)], `${p}d`, e), /block line 500k/);
    }
    // a 3D-titled spare in a worktree, before it has loaded anything
    assert.equal(go([title('3D: Gideon v2 reserve 4', 'r'), turn(355_000)], 'r', lane), '');
    // a spare in a worktree with no 3D in its title, after it took over
    const spare = [title('Gideon v2 reserve 4', 's'), skillCall(), turn(355_000)];
    assert.equal(go(spare, 's', lane), '');
    // a planner or lane that only mentions Ebbe or 3D keeps its own lines
    const planner = [title('Planner', 'p'), mention('3D: Ebbe, 3d-character'), turn(402_000)];
    assert.match(go(planner, 'p'), /400k/);
    const coding = [title('Hook lows', 'l'), mention('3D: Ebbe in party-3d'), turn(351_000)];
    assert.match(go(coding, 'l', lane), /block line 350k/);
  } finally {
    cleanup();
  }
});

test('is3dSession: a marker in the middle of a big transcript counts, also after a rename', () => {
  const { root, env, cleanup } = fixture();
  try {
    const big = (name, marker) =>
      transcript(root, [...bulk(300), marker, ...bulk(300), title('DONE: Jorr')], name);
    assert.equal(is3dSession(big('skill.jsonl', skillCall()), 'k1', { env }), true);
    assert.equal(is3dSession(big('title.jsonl', title('3D: Jorr', 'k2')), 'k2', { env }), true);
    // once scanned, only the tail is read: a later skill load is still found, and the hit stays
    const file = transcript(root, [title('Gideon v2 reserve 4'), turn(200_000)], 'r.jsonl');
    assert.equal(is3dSession(file, 'k3', { env }), false);
    writeFileSync(file, `${skillCall()}\n`, { flag: 'a' });
    assert.equal(is3dSession(file, 'k3', { env }), true);
    writeFileSync(file, `${title('DONE: Gideon', 'k3')}\n`);
    assert.equal(is3dSession(file, 'k3', { env }), true);
    assert.equal(is3dSession(path.join(root, 'missing.jsonl'), 'k4', { env }), false);
  } finally {
    cleanup();
  }
});

test('run: a 3D session renamed halfway keeps its lines, also after a compact', () => {
  const { root, env, cleanup } = fixture();
  try {
    const lane = { ...env, CLAUDE_PROJECT_DIR: 'C:\\P\\Foundry\\.claude\\worktrees\\a' };
    const at = (lines, name) => run(input(transcript(root, lines, name)), lane);
    assert.ok(at([title('3D: Ebbe'), turn(405_000)], 'a.jsonl'));
    assert.equal(at([turn(50_000)], 'b.jsonl'), '');
    assert.equal(at([title('SPARE: Ebbe'), turn(360_000)], 'c.jsonl'), '');
    assert.match(at([title('DONE: Ebbe'), turn(402_000)], 'd.jsonl'), /400k/);
  } finally {
    cleanup();
  }
});

test('the hook process: prints the plan line as JSON, and nothing on garbage stdin or no stdin', () => {
  const { root, env, cleanup } = fixture();
  try {
    const file = transcript(root, [turn(410_000)]);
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
      'Context 410k: plan the handover (lane skill).'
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
