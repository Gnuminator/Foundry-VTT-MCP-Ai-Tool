#!/usr/bin/env node
// Context alert hook (D-122): tells a session when its context passes the handover lines. Runs on
// PostToolUse (every tool) and UserPromptSubmit, so it must be fast: it reads only the last 512 KB
// of the transcript (transcripts reach tens of MB), no network. The one full-file read is the 3D
// check, once per session and only after a lane passes 300k.
//
// Rule (the user 2027-01-02, vault Reviews/Context limits 2027-01-02): a session in the main checkout
// and a 3D character session (see is3dSession; also in a worktree) plan the handover at 400k, get a
// second warning at 450k and are blocked at 500k. A lane (project dir under .claude/worktrees/, or a
// transcript in a worktree project folder) plans at 300k and is blocked at 350k, with no second
// warning. context-stop.mjs does the blocking.
//
// Context = input + cache read + cache creation tokens of the last main-thread assistant response
// (of its last sampling pass when the response has several, see contextOf), counted only when the
// response before it was at least as big (a backstop, see confirmedContextIn).
// Each line prints once per session (state: <tmp>/context-alert/<session_id>.json); the state
// resets when the context drops under the plan line again (after a /compact or a new start).
//
// Output: JSON with `systemMessage` (shown to the user) and `hookSpecificOutput.additionalContext`
// (for Claude), or nothing at all. Any failure prints nothing and exits 0: a hook must never block.
//
// Override (tests and checks): CONTEXT_ALERT_STATE_DIR.

import {
  closeSync,
  fstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const PLAN_AT = 400_000;
export const WARN_AT = 450_000;
export const OUT_AT = 500_000;
export const LANE_PLAN_AT = 300_000;
export const LANE_OUT_AT = 350_000;
export const TAIL_BYTES = 512 * 1024;

// A lane works in a worktree under .claude/worktrees/; the planner and other sessions in the main
// checkout keep the higher lines. A path we cannot read as a lane gets the higher lines. Callers pass
// only what is fixed for the whole session: CLAUDE_PROJECT_DIR and the transcript path, never the
// payload cwd (it moves with every cd, so a planner that cds into a worktree would become a lane).
// In a session the desktop app starts in a worktree, CLAUDE_PROJECT_DIR is the main checkout (the
// hook command itself runs main's copy), but the transcript lives in a project folder named after
// the worktree: `...-Foundry-VTT-AI-Tool--claude-worktrees-<name>`.
const WORKTREE_DIR = /[\\/]\.claude[\\/]worktrees[\\/]/i;
const WORKTREE_PROJECT = /--claude-worktrees-/i;
export function isLane(projectDir, transcriptPath) {
  return (
    (typeof projectDir === 'string' && WORKTREE_DIR.test(projectDir)) ||
    (typeof transcriptPath === 'string' && WORKTREE_PROJECT.test(transcriptPath))
  );
}

// plan: plan the handover. warn: the second warning, or null. out: context-stop.mjs blocks new work.
export function limitsFor(projectDir, transcriptPath, is3d = false) {
  return !is3d && isLane(projectDir, transcriptPath)
    ? { plan: LANE_PLAN_AT, warn: null, out: LANE_OUT_AT }
    : { plan: PLAN_AT, warn: WARN_AT, out: OUT_AT };
}

// --- 3D sessions ---------------------------------------------------------------------------

// A session is 3D when its own transcript shows either marker:
//   1. it loaded the `3d-character` skill (3D spares load it when they take over), or
//   2. its own title is "3D: ...", "3D characters ..." or "3D top lane", also behind a status word
//      ("WORKING: 3D characters"). A review session ("3D skill: ...") is not.
// Both count in the main checkout and in a worktree alike.
// Only the session's own top-level records count: a mention, a quoted title or a subagent's skill
// load never does. A hit is remembered, so a later rename ("DONE: Ebbe") keeps the higher lines.
const THREE_D_TITLE =
  /^\s*(?:(?:WORKING|SPARE|READY|WAITING|BLOCKED|DONE):\s*)?3D(?::|\s+characters\b|\s+top lane\b)/;
const SKILL_NAME = /^(?:[\w-]+:)?3d-character$/;
const SKILL_LOADED = /^Base directory for this skill: [^\n]*[\\/]3d-character\s*(?:\n|$)/;

function textOf(content) {
  if (typeof content === 'string') return content;
  return Array.isArray(content) ? content.map(c => c?.text ?? '').join('') : '';
}

export function has3dMarker(lines, sessionId) {
  return lines.some(line => {
    if (!line.includes('3d-character') && !line.includes('"custom-title"')) return false;
    try {
      const j = JSON.parse(line);
      if (!j || j.isSidechain) return false;
      if (j.type === 'custom-title') {
        if (sessionId && j.sessionId && j.sessionId !== sessionId) return false;
        return THREE_D_TITLE.test(String(j.customTitle ?? ''));
      }
      if (j.type === 'assistant' && Array.isArray(j.message?.content)) {
        return j.message.content.some(
          c => c?.type === 'tool_use' && c.name === 'Skill' && SKILL_NAME.test(c.input?.skill ?? '')
        );
      }
      // a skill the user started as a slash command has no Skill tool call
      return (
        j.type === 'user' && j.isMeta === true && SKILL_LOADED.test(textOf(j.message?.content))
      );
    } catch {
      return false;
    }
  });
}

// --- the transcript tail -------------------------------------------------------------------

// A response that called a server-side tool (the advisor) is sampled more than once, and its
// top-level usage is the sum of those passes: a call at 164k reads 328k. `usage.iterations` lists
// the passes; the last one of type "message" is the context the session now holds ("advisor_message"
// entries are the advisor model's own read). All 210 multi-pass responses from 2026-10-23 to
// 2026-10-31 were advisor calls (vault Design/Phantom context readings 2026-10-31). A pass with no
// token counts at all is ignored, so an unknown shape falls back to the top level, never to 0.
const FIELDS = ['input_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens'];

// scripts/dev/usage-week.mjs imports contextOf, so a change here changes the weekly usage report
// as well as the hooks (they must read a response the same way).
export function contextOf(usage) {
  const n = v => (Number.isFinite(v) ? v : 0);
  const passes = Array.isArray(usage.iterations)
    ? usage.iterations.filter(
        it => it && it.type === 'message' && FIELDS.some(f => Number.isFinite(it[f]))
      )
    : [];
  const u = passes.length ? passes[passes.length - 1] : usage;
  return FIELDS.reduce((sum, f) => sum + n(u[f]), 0);
}

// The main-thread assistant responses with usage in the given text lines (a partial first line is
// the caller's business), newest first, as context sizes in tokens, at most `max`. A response
// written as several transcript lines shares one message id and counts once.
export function recentContextsIn(lines, max = 2) {
  const out = [];
  const seen = new Set();
  for (let i = lines.length - 1; i >= 0 && out.length < max; i--) {
    const line = lines[i];
    if (!line || !line.includes('"usage"')) continue;
    let j;
    try {
      j = JSON.parse(line);
    } catch {
      continue;
    }
    if (j?.type !== 'assistant' || j.isSidechain || !j.message?.usage) continue;
    const id = j.message.id;
    if (id) {
      if (seen.has(id)) continue;
      seen.add(id);
    }
    const ctx = contextOf(j.message.usage);
    if (ctx === 0 || j.message.model === '<synthetic>') continue; // an API error or interrupt note
    out.push(ctx);
  }
  return out;
}

// The last main-thread assistant response with usage in the given text lines.
// Returns the context in tokens, or null.
export function lastContextIn(lines) {
  const [last] = recentContextsIn(lines, 1);
  return last ?? null;
}

// The context to act on. An advisor call's top level reads about twice the real context (cache
// read 161,654 then 327,920 then 164,453), which caused 38 false handovers from 2026-10-23 to
// 2026-10-31 (and showed 574k and 607k for two that were due anyway); contextOf reads the last pass.
// As a backstop for any other one-off spike, a reading counts only when the response before it was
// also big, so the effective context is the smaller of the last two responses; with a single
// response it is that one.
export function confirmedContextIn(lines) {
  const [last, prev] = recentContextsIn(lines, 2);
  if (last === undefined) return null;
  return prev === undefined ? last : Math.min(last, prev);
}

// Reads the last `tailBytes` of a file; when the read starts mid-file the first (partial) line is
// dropped.
export function readTailLines(file, tailBytes = TAIL_BYTES) {
  const fd = openSync(file, 'r');
  try {
    const size = fstatSync(fd).size;
    const len = Math.min(size, tailBytes);
    const buf = Buffer.alloc(len);
    let got = 0;
    while (got < len) {
      const n = readSync(fd, buf, got, len - got, size - len + got);
      if (n <= 0) break;
      got += n;
    }
    const lines = buf.subarray(0, got).toString('utf8').split('\n');
    if (size > len) lines.shift();
    return lines;
  } finally {
    closeSync(fd);
  }
}

export function contextFromTranscript(file, tailBytes = TAIL_BYTES) {
  try {
    return confirmedContextIn(readTailLines(file, tailBytes));
  } catch {
    return null;
  }
}

// --- once per threshold --------------------------------------------------------------------

export function stateDirFor(env = process.env) {
  return env.CONTEXT_ALERT_STATE_DIR || path.join(os.tmpdir(), 'context-alert');
}

function stateFile(sessionId, env) {
  return path.join(stateDirFor(env), `${String(sessionId).replace(/[^\w.-]/g, '_')}.json`);
}

// level: 0 nothing announced, 1 the plan line, 2 the second warning, 3 the block line. is3d: this session is a 3D session.
// scanned: the whole transcript was checked for it, so later calls only need the tail.
function readState(sessionId, env) {
  try {
    const state = JSON.parse(readFileSync(stateFile(sessionId, env), 'utf8'));
    const level = [1, 2, 3].includes(state?.level) ? state.level : 0;
    return { level, is3d: state?.is3d === true, scanned: state?.scanned === true };
  } catch {
    return { level: 0, is3d: false, scanned: false };
  }
}

// Keeps the fields the patch does not name.
function writeState(sessionId, patch, env) {
  try {
    const state = { ...readState(sessionId, env), ...patch };
    mkdirSync(stateDirFor(env), { recursive: true });
    writeFileSync(stateFile(sessionId, env), JSON.stringify(state));
  } catch {
    // no state: the line may print again next time, never an error
  }
}

// Whether this is a 3D session (see has3dMarker). Callers ask only for a lane at LANE_PLAN_AT or
// above, the one case where it changes the lines. The first time the whole transcript is read, because a marker can sit anywhere in it;
// after that the tail. Any doubt or failure says no.
export function is3dSession(file, sessionId, { env = process.env, tailLines } = {}) {
  try {
    const key = sessionId || 'unknown';
    const state = readState(key, env);
    if (state.is3d) return true;
    const lines = state.scanned
      ? (tailLines ?? readTailLines(file))
      : readFileSync(file, 'utf8').split('\n');
    const is3d = has3dMarker(lines, sessionId);
    writeState(key, { is3d, scanned: true }, env);
    return is3d;
  } catch {
    return false;
  }
}

// --- the message ---------------------------------------------------------------------------

const k = tokens => `${Math.round(tokens / 1000)}k`;

export function messageFor(level, context, eventName, limits = limitsFor()) {
  const hookEventName = eventName || 'PostToolUse';
  const say = (system, additionalContext) => ({
    systemMessage: `Context ${k(context)}: ${system}`,
    hookSpecificOutput: { hookEventName, additionalContext },
  });
  if (level === 3) {
    return say(
      'hand over now.',
      `Context is ${k(context)} tokens (D-122 block line ${k(limits.out)}): new work is blocked. Write the handover prompt now (lane skill), then stop.`
    );
  }
  if (level === 2) {
    return say(
      'second warning, hand over now.',
      `Context is ${k(context)} tokens (D-122 second warning ${k(limits.warn)}): stop taking new work and write the handover prompt now (lane skill), then stop. Blocked at ${k(limits.out)}.`
    );
  }
  const warn = limits.warn ? ` Second warning at ${k(limits.warn)}.` : '';
  return say(
    'plan the handover (lane skill).',
    `Context is ${k(context)} tokens (D-122 handover line ${k(limits.plan)}): finish the current step, then write the handover prompt and stop.${warn} Blocked at ${k(limits.out)}.`
  );
}

// The whole decision for one hook call: the JSON to print, or '' for nothing.
export function run(input, env = process.env) {
  try {
    if (!input || typeof input !== 'object' || !input.transcript_path) return '';
    // A tool call inside a subagent carries agent_id and reads the parent's transcript: staying quiet
    // (and leaving the state alone) keeps the line for the main thread.
    if (input.agent_id) return '';
    const sessionId = input.session_id || 'unknown';
    const lines = readTailLines(input.transcript_path);
    const context = confirmedContextIn(lines);
    if (context === null) return '';
    // all are fixed for the session (see limitsFor and is3dSession); LANE_PLAN_AT is the lowest line
    const projectDir = env.CLAUDE_PROJECT_DIR;
    const is3d =
      isLane(projectDir, input.transcript_path) &&
      context >= LANE_PLAN_AT &&
      is3dSession(input.transcript_path, input.session_id, { env, tailLines: lines });
    const limits = limitsFor(projectDir, input.transcript_path, is3d);
    const level =
      context >= limits.out
        ? 3
        : limits.warn && context >= limits.warn
          ? 2
          : context >= limits.plan
            ? 1
            : 0;
    const { level: announced } = readState(sessionId, env);
    if (level === 0) {
      if (announced) writeState(sessionId, { level: 0 }, env);
      return '';
    }
    if (level <= announced) return '';
    writeState(sessionId, { level }, env);
    return JSON.stringify(messageFor(level, context, input.hook_event_name, limits));
  } catch {
    return '';
  }
}

function readStdin() {
  try {
    return readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

function main() {
  try {
    let input = null;
    try {
      input = JSON.parse(readStdin());
    } catch {
      return;
    }
    const out = run(input);
    if (out) process.stdout.write(`${out}\n`);
  } catch {
    // never block a tool call
  }
}

const self = fileURLToPath(import.meta.url);
if (
  process.argv[1] &&
  pathToFileURL(path.resolve(process.argv[1])).href === pathToFileURL(self).href
) {
  main();
}
