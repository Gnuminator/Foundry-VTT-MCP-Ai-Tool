#!/usr/bin/env node
// PreToolUse guard against dumping a large file into the context (Claude Code hook on Read, Bash and
// PowerShell). Whole files were the biggest block of session context (vault note
// `Reviews/Context usage 2026-12-23.md`), so:
//   - Read of more than LIMIT_BYTES of one file is denied, with the part size that does pass. A read
//     with `offset`/`limit` passes when the part is small enough, so no file is ever out of reach.
//     This also covers the file a long command output was saved to.
//   - `cat` / `Get-Content` of more than LIMIT_BYTES straight to the output is denied. A pipe, a
//     redirect or a line count (`-TotalCount`, `-Tail`) passes.
//   - A whole vault note over LINE_LIMIT lines (but under LIMIT_BYTES) gets one hint per session to
//     use the `note-reader` agent. It is not denied.
// Never stopped: subagents (their context is thrown away), pictures, PDFs and notebooks, SKILL.md
// files (a skill is read whole), and a file of one or two lines (it cannot be read in parts).
// Any failure prints nothing and exits 0.
//
// scripts/backlog.mjs reads the vault with fs, not the Read tool, so it never meets this hook.

import { createHash } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readFileSync, readdirSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { maskQuotes, splitBodies } from './guard-shell-edits.mjs';

/** About 8,000 tokens. */
export const LIMIT_BYTES = 24_000;
export const LINE_LIMIT = 300;
const MAX_BYTES = 8 * 1024 * 1024;
/** Lines of a file over MAX_BYTES that one Read may ask for. */
const HUGE_FILE_PART = 200;
/** Read renders these instead of dumping text. */
const RENDERED = /\.(png|jpe?g|gif|webp|bmp|pdf|ipynb)$/i;

export function vaultDir(env = process.env) {
  return path.resolve(
    env.FOUNDRY_AI_OBSIDIAN_DIR || path.join(os.homedir(), 'Documents', 'Obsidian', 'vault')
  );
}

function inside(root, file) {
  const norm = p => (process.platform === 'win32' ? p.toLowerCase() : p);
  const rel = path.relative(norm(root), norm(file));
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

const exempt = file => RENDERED.test(file) || /^SKILL\.md$/i.test(path.basename(file));

/** The file's lines (newline kept), or null when it is missing, not a file or far too big to read. */
function readLines(file) {
  try {
    const st = statSync(file);
    if (!st.isFile()) return null;
    if (st.size > MAX_BYTES) return { size: st.size, lines: null };
    const text = readFileSync(file, 'utf8');
    return { size: st.size, lines: text.split(/(?<=\n)/) };
  } catch {
    return null;
  }
}

const deny = reason =>
  JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: `Blocked by .claude/hooks/guard-big-reads.mjs: ${reason}`,
    },
  });

/** Claims the once-per-session marker for this file; false when it was already claimed. */
function firstTime(sessionId, file, tmp) {
  try {
    const dir = path.join(tmp, 'foundry-note-reader');
    mkdirSync(dir, { recursive: true });
    const key = createHash('sha256').update(`${sessionId}|${file}`).digest('hex');
    closeSync(openSync(path.join(dir, key), 'wx'));
    return true;
  } catch {
    return false;
  }
}

function onRead(input, env, tmp) {
  const ti = input.tool_input ?? {};
  if (!ti.file_path) return '';
  const file = path.resolve(input.cwd || process.cwd(), String(ti.file_path));
  if (exempt(file)) return '';
  const found = readLines(file);
  if (!found) return '';
  const { size, lines } = found;
  // Too big to measure by line: a short part is let through.
  if (!lines && Number(ti.limit) > 0 && Number(ti.limit) <= HUGE_FILE_PART) return '';
  const partial = ti.offset != null || ti.limit != null;
  const isNote = inside(vaultDir(env), file) && /\.md$/i.test(file);

  let part = lines;
  if (lines && partial) {
    const start = Math.max(Number(ti.offset) || 1, 1) - 1;
    const end = Number(ti.limit) > 0 ? start + Number(ti.limit) : lines.length;
    part = lines.slice(start, end);
  }
  const bytes = part ? part.reduce((n, l) => n + Buffer.byteLength(l), 0) : size;
  if (bytes > LIMIT_BYTES && (!part || part.length > 2)) {
    const average = part ? bytes / part.length : 0;
    const fits = average
      ? `limit ${Math.max(Math.floor(LIMIT_BYTES / average), 1)} or less`
      : 'a small limit';
    const reader = isNote ? ' For a vault note, ask the "note-reader" agent (model "haiku").' : '';
    return deny(
      `this Read brings ${Math.round(bytes / 1000)}k characters of ${path.basename(file)} into your context for every later turn (limit ${LIMIT_BYTES / 1000}k). Grep for what you need, or Read one part with offset and ${fits}, or hand wide reading to a subagent (Explore, model "haiku").${reader}`
    );
  }

  if (partial || !isNote || !lines || lines.length <= LINE_LIMIT) return '';
  if (!firstTime(String(input.session_id ?? 'none'), file, tmp)) return '';
  return JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      additionalContext: `Hint (.claude/hooks/guard-big-reads.mjs): ${path.basename(file)} has ${lines.length} lines. Reading it whole keeps all of it in your context for every later turn. Prefer the Agent tool with subagent_type "note-reader" and model "haiku": give it the path and your questions, and it answers in 15 lines with quoted lines. If you need only one part, Grep for it and Read with offset and limit. Reading it whole still works; this hint is shown once per file.`,
    },
  });
}

/** Words of one simple command, quotes removed. */
function words(segment) {
  return (segment.match(/"(?:\\.|[^"\\])*"|'[^']*'|[^\s"']+/g) ?? []).map(w =>
    w.replace(/^(["'])([\s\S]*)\1$/, '$2')
  );
}

function localPath(word, cwd) {
  let p = word;
  if (process.platform === 'win32') p = p.replace(/^\/([a-zA-Z])(?=\/|$)/, '$1:');
  if (p === '~' || p.startsWith('~/') || p.startsWith('~\\')) p = os.homedir() + p.slice(1);
  return path.resolve(cwd, p);
}

/** The files a path word names; a `*` or `?` in the last part is matched against its folder. */
function expand(word, cwd) {
  const full = localPath(word, cwd);
  // A network share is never looked at: a dead one holds `statSync` for longer than the hook may take.
  if (/^[\\/]{2}/.test(word) || /^[\\/]{2}/.test(full)) return [];
  const base = path.basename(full);
  if (!/[*?]/.test(base)) return [full];
  const re = new RegExp(
    `^${base
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '.*')
      .replace(/\?/g, '.')}$`,
    'i'
  );
  try {
    return readdirSync(path.dirname(full))
      .filter(f => re.test(f))
      .map(f => path.join(path.dirname(full), f));
  } catch {
    return [];
  }
}

/** How deep in `{ }` and `( )` the masked text stands after `shape`. */
function depthAfter(depth, shape) {
  for (const c of shape) {
    if (c === '{' || c === '(') depth++;
    else if ((c === '}' || c === ')') && depth > 0) depth--;
  }
  return depth;
}

/**
 * The files a command prints whole: `cat` and `Get-Content` segments without a pipe or redirect.
 * A command inside `{ }` or `( )` is left alone: what happens to its output is decided outside.
 */
export function dumpedFiles(command, startCwd, tool = 'Bash') {
  // Join a command that runs over several lines: a trailing `\` (or PowerShell backtick), or a next
  // line that starts with a pipe.
  const continuation = tool === 'PowerShell' ? /`\n/g : /\\\n/g;
  const outer = splitBodies(command)
    .outer.replace(continuation, '  ')
    .replace(/\n(?=[ \t]*\|(?!\|))/g, ' ');
  const masked = maskQuotes(outer);
  let depth = 0;
  const names = tool === 'PowerShell' ? /^(cat|gc|type|get-content)$/i : /^(cat)$/;
  const files = [];
  let cwd = startCwd || process.cwd();
  let from = 0;
  const separators = /&&|\|\||;|\n|$/g;
  let m;
  while ((m = separators.exec(masked)) !== null) {
    const shape = masked.slice(from, m.index);
    const segment = outer.slice(from, m.index);
    from = m.index + m[0].length;
    const [name, ...args] = words(segment.trim());
    if (name && /^(cd|set-location)$/i.test(name) && args.length) {
      cwd = localPath(args[args.length - 1], cwd);
    } else if (
      name &&
      depth === 0 &&
      names.test(name) &&
      // Throwing stderr away does not stop the file from being printed.
      !/[|<>]/.test(shape.replace(/2>\s*(?:&1|\/dev\/null|\$null)/g, ''))
    ) {
      const counted = args.some(a => /^-(totalcount|head|first|tail|last)/i.test(a));
      if (!(tool === 'PowerShell' && counted)) {
        for (const a of args) {
          if (a.startsWith('-')) continue;
          for (const part of tool === 'PowerShell' ? a.split(',') : [a]) {
            if (part) files.push(...expand(part, cwd));
          }
        }
      }
    }
    depth = depthAfter(depth, shape);
    if (m.index >= masked.length) break;
  }
  return files;
}

function onShell(input) {
  const command = input.tool_input?.command;
  if (typeof command !== 'string') return '';
  let total = 0;
  const big = [];
  for (const file of dumpedFiles(command, input.cwd, input.tool_name)) {
    if (exempt(file)) continue;
    try {
      const st = statSync(file);
      if (!st.isFile()) continue;
      total += st.size;
      big.push(path.basename(file));
    } catch {
      /* not a file we can see */
    }
  }
  if (total <= LIMIT_BYTES) return '';
  return deny(
    `this command prints ${Math.round(total / 1000)}k characters of ${big.slice(0, 5).join(', ')} into your context for every later turn (limit ${LIMIT_BYTES / 1000}k). Search with Grep, Read one part with offset and limit, pipe through a filter or head, or hand wide reading to a subagent (Explore, model "haiku").`
  );
}

export function run(input, { env = process.env, tmp = os.tmpdir() } = {}) {
  try {
    if (!input || input.agent_id) return '';
    if (input.tool_name === 'Read') return onRead(input, env, tmp);
    if (input.tool_name === 'Bash' || input.tool_name === 'PowerShell') return onShell(input);
    return '';
  } catch {
    return '';
  }
}

function main() {
  let input;
  try {
    input = JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    return;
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
