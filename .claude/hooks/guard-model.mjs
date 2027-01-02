#!/usr/bin/env node
// PreToolUse guard for Agent, Task and start_session (Claude Code hook).
//
// An unset `model` inherits the caller's, so an Opus session that starts a worker or a lane
// without one runs that worker on Opus (measured 2026-10-16: 110 unset subagents all ran Opus;
// PR #359 "Open": cards created without `model` from an Opus session). CLAUDE.md "Models" says to
// set `model` on every Agent call and every start_session. This hook refuses the call when it is
// blank and names the rule.
//
// Exempt, because the model is not a choice there:
//   - Agent/Task with `subagent_type: "fork"` (a fork always inherits the parent model).
//   - start_session with `context: "fork"`, or `target: "cloud"` (the model does not apply there).
//   - start_session with a `proposal_id` and no `prompt` (starting a card; its model was set when
//     the card was proposed).
//   - start_session with `initiation: "offer"` and no `prompt` (the title-only offer card).
//
// A start_session that needs a model also needs `effort: "medium"`: an unset effort inherits the
// caller's, and every session here runs at medium (the user, 2026-12-23).
//
// Still denied on purpose:
//   - An agent type whose definition sets its own model: the call's `model` wins over it, and
//     CLAUDE.md asks for one on every call. (The deny text then says "inherits"; read it as "not set".)
//   - start_session with a `preset`: a preset may not set a model.
//
// The two tools take different forms: Agent takes the aliases "sonnet", "haiku", "opus"; start_session
// takes a model id (MODEL_IDS in model-ids.mjs), so an alias there is denied (it may be ignored by
// the app). An id of an older model is denied on both.
//
// A search agent (SEARCH_AGENTS) on opus or fable is denied: searching and reading run on sonnet or
// haiku (the user, 2026-12-25). Other agent types may use opus, for design and risky reviews.
//
// Reads the hook payload (JSON) on stdin; prints a deny decision or nothing. Like the sibling
// hooks it fails open on an unparseable payload; a matched tool without `tool_input` is denied.

import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { MODEL_IDS, isCurrentModel } from './model-ids.mjs';

const AGENT_TOOLS = new Set(['Agent', 'Task']);
const SESSION_TOOLS = new Set(['mcp__ccd_session__start_session']);
export const SEARCH_AGENTS = new Set(['Explore', 'note-reader', 'web-fetch', 'claude-code-guide']);
const EXPENSIVE = /^(opus|fable)$|^claude-(opus|fable)-/;

const older = (/** @type {string} */ model) =>
  /^claude-/.test(model) && !isCurrentModel(model)
    ? `\`model: "${model}"\` is not a current model id (.claude/hooks/model-ids.mjs). Use "${MODEL_IDS.sonnet}", "${MODEL_IDS.haiku}" or "${MODEL_IDS.opus}".`
    : null;

const blank = v => typeof v !== 'string' || v.trim() === '';

/** The deny reason for a tool call, or null when the call is allowed. */
export function decide(toolName, input) {
  const args = input && typeof input === 'object' ? input : {};
  if (AGENT_TOOLS.has(toolName)) {
    const kind = String(args.subagent_type ?? '').trim();
    if (kind === 'fork') return null;
    if (!blank(args.model)) {
      const model = args.model.trim();
      if (SEARCH_AGENTS.has(kind) && EXPENSIVE.test(model)) {
        return `a "${kind}" agent searches and reads, so it runs on "sonnet" or "haiku", not "${model}". Opus is for design and risky reviews.`;
      }
      return older(model);
    }
    return 'this Agent call has no `model`, so it inherits the caller\'s (an Opus session starts Opus workers). Set `model` ("sonnet" for code, "haiku" for reading and simple edits, "opus" only for design and risky reviews).';
  }
  if (SESSION_TOOLS.has(toolName)) {
    if (String(args.context ?? '').trim() === 'fork') return null;
    if (String(args.target ?? '').trim() === 'cloud') return null;
    const noPrompt = blank(args.prompt);
    if (noPrompt && !blank(args.proposal_id)) return null;
    if (noPrompt && String(args.initiation ?? '').trim() === 'offer') return null;
    if (blank(args.model)) {
      return `this start_session call has no \`model\`, so the new session inherits the caller's (an Opus session starts Opus lanes). Set \`model\` to a full model id: "${MODEL_IDS.sonnet}" for coding lanes, "${MODEL_IDS.haiku}" for reading and mechanical work, "${MODEL_IDS.opus}" only for the planner, design and risky reviews.`;
    }
    if (!/^claude-/.test(args.model.trim())) {
      return `this start_session call sets \`model: "${args.model.trim()}"\`, but the tool takes a model id, and an alias it does not know may be ignored (the session then inherits the caller's). Use "${MODEL_IDS.sonnet}", "${MODEL_IDS.haiku}" or "${MODEL_IDS.opus}".`;
    }
    const stale = older(args.model.trim());
    if (stale) return stale;
    if (String(args.effort ?? '').trim() !== 'medium') {
      return 'this start_session call does not set `effort: "medium"`, so the new session inherits the caller\'s effort. Every session here runs at medium (the user, 2026-12-23); if the user asks for more on one session, they raise it with the effort picker after the start.';
    }
    return null;
  }
  return null;
}

export function run(input) {
  try {
    const reason = decide(String(input?.tool_name ?? ''), input?.tool_input);
    if (!reason) return '';
    return JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: `Blocked by .claude/hooks/guard-model.mjs (CLAUDE.md "Models": set \`model\` on every Agent call and every start_session): ${reason}`,
      },
    });
  } catch {
    return '';
  }
}

function main() {
  let input;
  try {
    input = JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    return; // not a payload we understand: allow
  }
  const out = run(input);
  if (out) process.stdout.write(`${out}\n`);
}

const self = fileURLToPath(import.meta.url);
if (
  process.argv[1] &&
  pathToFileURL(path.resolve(process.argv[1])).href === pathToFileURL(self).href
) {
  main();
}
