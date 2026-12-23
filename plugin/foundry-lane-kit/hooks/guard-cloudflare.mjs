#!/usr/bin/env node
// PreToolUse guard for the Cloudflare connector's `execute` tool (Claude Code hook).
//
// The connector exposes `mcp__<connector id>__execute`, which runs JavaScript that calls
// `cloudflare.request({ method, path, ... })`. The tool used to sit on the allow list, so reads and
// writes ran with no prompt. The user decided (2026-11-11) that Claude carries out the Cloudflare
// changes it proposes, and that the APP enforces the approval, not good manners.
//
// This hook makes the app ask ("ask") unless the code is on a strict allow-list. The code is parsed
// (acorn) and only this shape runs without a prompt:
//   - every use of the name `cloudflare` is the callee object of `cloudflare.request(<one inline
//     object>)` (no alias, destructuring, bracket access, optional call or spread of it);
//   - the code is exactly one async arrow function; it does not assign to properties, patterns,
//     globals or undeclared names (also not through for-of/for-in targets) and does not `delete`;
//   - the options object has only plain method/path/query/body/headers properties (no getters,
//     methods, toJSON or other keys), and
//   - that object has exactly one `method` property, written plainly (not computed, not a getter,
//     not shorthand, not a spread, no escaped name) with the string literal 'GET';
//   - the code does not use a blocklist of escape hatches (eval, Function, globalThis, this,
//     import(), prototype and descriptor tricks, fetch, computed property names, HTML-style
//     comment markers). The blocklist is best effort on top of the strict shape above; it also
//     makes other connectors' execute code that uses these names ask.
// Code that never mentions "cloudflare" and has none of those escapes (another connector's execute)
// passes. A parse error, a missing parser, a non-string `code` or an odd payload asks (fail closed).
// The reason lists the methods and paths found.
//
// An "ask" only reaches the user in some permission modes. In the others (bypass permissions and the
// like) it goes through unprompted (measured 2026-11-13), so there every "ask" above is a "deny".
// The mode rule is the one in guard-remote-commands.mjs (`finalDecision`).
//
// Anything the hook cannot read as GET-only asks, even when it is harmless. Whether "ask" beats an
// allow-list entry was tested headless (see PR); if the user's `.claude/settings.local.json` still
// allows the tool and no prompt appears, remove that entry.
//
// If the hook process itself fails (crash, timeout, missing file) Claude Code lets the call run;
// the user accepted that residual risk on 2026-11-11.

import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

let acorn = null;
try {
  acorn = await import(pathToFileURL((await import('node:module')).createRequire(path.join(process.env.CLAUDE_PROJECT_DIR || process.cwd(), 'x.js')).resolve('acorn')).href);
} catch {
  acorn = null; // asks for every call below
}

// The mode rule shared with the Pi guard. A hook that crashes lets the call run, so a broken
// sibling file must not take this guard down: without it every "ask" is a "deny".
let finalDecision = () => 'deny';
try {
  const m = await import('./guard-remote-commands.mjs');
  // A renamed or removed export must not leave an undefined call that would crash the hook.
  if (typeof m.finalDecision === 'function') finalDecision = m.finalDecision;
} catch {
  // keep the fail-closed default
}

const MAX_CODE = 200_000;
// Names that can reach the Cloudflare object, or build a call, without writing `cloudflare.request(`.
const ESCAPES = new Set([
  'eval',
  'Function',
  'AsyncFunction',
  'globalThis',
  'global',
  'self',
  'window',
  'Reflect',
  'Proxy',
  'process',
  'require',
  'module',
  'arguments',
  'fetch',
]);
// Dangerous even as a property name (`x.constructor`, `Object.getPrototypeOf`, `String.prototype`).
const PROP_ESCAPES = new Set([
  'constructor',
  'prototype',
  '__proto__',
  '__defineGetter__',
  '__defineSetter__',
  'defineProperty',
  'defineProperties',
  'setPrototypeOf',
  'getPrototypeOf',
  'getOwnPropertyDescriptor',
  'getOwnPropertyDescriptors',
  'prepareStackTrace',
  'captureStackTrace',
  'getThis',
  'getFunction',
  '__lookupGetter__',
  '__lookupSetter__',
  'assign',
]);

// Built-in globals (this runtime's) plus the web globals a sandbox is likely to have.
const GLOBAL_NAMES = new Set([
  ...Object.getOwnPropertyNames(globalThis),
  'Request',
  'Response',
  'Headers',
  'URL',
  'URLSearchParams',
  'fetch',
  'crypto',
  'caches',
  'FormData',
  'Blob',
  'TextEncoder',
  'TextDecoder',
  'console',
  'setTimeout',
  'structuredClone',
]);
// The only option keys a read may carry; each must be a plain `key: value` (or shorthand) property.
/** An object, array or string/number/boolean/null literal tree with plain keys and no template or call. */
function isLiteralTree(node) {
  if (node.type === 'Literal') return true;
  if (node.type === 'ArrayExpression')
    return node.elements.every(e => e !== null && isLiteralTree(e));
  if (node.type === 'ObjectExpression')
    return node.properties.every(
      p =>
        p.type === 'Property' &&
        !p.computed &&
        p.kind === 'init' &&
        !p.method &&
        isLiteralTree(p.value)
    );
  return false;
}

const OVERRIDE_HEADER = /^x-(http-)?method(-override)?$/i;
/** True when a literal headers object names a method-override header (any quoting of the key). */
function hasOverrideHeader(node) {
  return (
    node.type === 'ObjectExpression' &&
    node.properties.some(p => OVERRIDE_HEADER.test(String(p.key.name ?? p.key.value ?? '')))
  );
}

const OPTION_KEYS = new Set(['method', 'path', 'query', 'body', 'headers']);

function children(node) {
  const out = [];
  for (const [k, v] of Object.entries(node)) {
    if (k === 'type' || k === 'start' || k === 'end') continue;
    if (Array.isArray(v)) for (const x of v) if (x && typeof x.type === 'string') out.push(x);
    if (v && typeof v.type === 'string') out.push(v);
  }
  return out;
}

const textOf = n => {
  if (!n) return '(none)';
  if (n.type === 'Literal' && typeof n.value === 'string') return n.value;
  if (n.type === 'TemplateLiteral') return n.quasis.map(q => q.value.cooked ?? '').join('${..}');
  return '(computed)';
};

/** Names bound by a list of binding patterns (identifiers, destructuring, defaults, rest). */
function declaredIds(patterns) {
  const out = [];
  const visit = n => {
    if (!n) return;
    if (n.type === 'Identifier') out.push(n.name);
    else if (n.type === 'ObjectPattern')
      n.properties.forEach(p => visit(p.type === 'RestElement' ? p.argument : p.value));
    else if (n.type === 'ArrayPattern') n.elements.forEach(visit);
    else if (n.type === 'AssignmentPattern') visit(n.left);
    else if (n.type === 'RestElement') visit(n.argument);
  };
  patterns.forEach(visit);
  return out;
}

const keyName = p => {
  if (p.computed) return null;
  if (p.key.type === 'Identifier') return p.key.name;
  if (p.key.type === 'Literal') return String(p.key.value);
  return null;
};

/** Analyse the code. Returns { kind: 'other' | 'read' | 'ask', calls, problems, mentions }. */
export function classify(code) {
  // Code that was not parsed can only be searched as text for the `cloudflare` name.
  const named = typeof code === 'string' && /cloudflare/i.test(code);
  const ask = (...problems) => ({ kind: 'ask', calls: [], problems, mentions: named });
  if (typeof code !== 'string') return ask('the code is not a string');
  if (code.length > MAX_CODE) return ask('the code is too long to check');
  if (!acorn) return ask('the parser (acorn) is not installed, run npm ci');
  if (code.includes('<!--') || code.includes('-->'))
    return ask('the code has an HTML-style comment marker');
  let ast;
  try {
    ast = acorn.parse(code, {
      ecmaVersion: 'latest',
      // Module mode (script mode reads "<!--" as a comment start). Cloudflare code must also be
      // exactly one async arrow function (checked below), so top-level parsing quirks do not apply.
      sourceType: 'module',
      allowReturnOutsideFunction: true,
      allowAwaitOutsideFunction: true,
    });
  } catch (e) {
    return ask(`the code does not parse (${String(e.message).replace(/\s*\(\d+:\d+\)$/, '')})`);
  }
  const problems = [];
  const calls = [];
  let mentions = false;
  const assigned = [];
  const declared = new Set();
  const walk = (node, parent, grand) => {
    if (node.type === 'Identifier' || node.type === 'PrivateIdentifier') {
      // `p.require` is a data field, not the global; only `.constructor` is dangerous as a property.
      const asProperty =
        (parent?.type === 'MemberExpression' && parent.property === node && !parent.computed) ||
        (parent?.type === 'Property' && parent.key === node && !parent.computed);
      if ((ESCAPES.has(node.name) && !asProperty) || PROP_ESCAPES.has(node.name)) {
        problems.push(`the code uses ${node.name}`);
      }
      if (node.name === 'cloudflare') {
        mentions = true;
        const isCallee =
          parent?.type === 'MemberExpression' &&
          parent.object === node &&
          !parent.computed &&
          !parent.optional &&
          parent.property.type === 'Identifier' &&
          parent.property.name === 'request' &&
          grand?.type === 'CallExpression' &&
          grand.callee === parent &&
          !grand.optional;
        if (!isCallee)
          problems.push('cloudflare is used other than as a direct cloudflare.request(...) call');
        else checkCall(grand);
      }
    }
    if (node.type === 'ThisExpression') problems.push('the code uses this');
    if (node.type === 'ImportExpression') problems.push('the code uses import()');
    if (node.type === 'MetaProperty')
      problems.push(`the code uses ${node.meta.name}.${node.property.name}`);
    // One generic rule for every computed key (member access, destructuring, object and class keys).
    if (
      node.computed === true &&
      !(
        node.type === 'MemberExpression' &&
        node.property.type === 'Literal' &&
        typeof node.property.value === 'number'
      )
    ) {
      problems.push('the code uses a computed property name');
    }
    if (node.type === 'Literal' && typeof node.value === 'string') {
      if (ESCAPES.has(node.value) || PROP_ESCAPES.has(node.value))
        problems.push(`the code names ${node.value} in a string`);
      // A string that spells the name only marks the code as Cloudflare-related; lookups are blocked above.
      if (/cloudflare/i.test(node.value)) mentions = true;
    }
    if (node.type === 'TemplateLiteral') {
      for (const q of node.quasis) {
        const t = q.value.cooked ?? q.value.raw;
        if (ESCAPES.has(t) || PROP_ESCAPES.has(t))
          problems.push(`the code names ${t} in a template`);
        if (/cloudflare/i.test(q.value.raw)) mentions = true;
      }
    }
    // Writes to anything that is not a local variable can change what a later call does.
    if (node.type === 'AssignmentExpression' || node.type === 'UpdateExpression') {
      const target = node.type === 'AssignmentExpression' ? node.left : node.argument;
      if (target.type !== 'Identifier') problems.push('the code assigns to a property or pattern');
      else assigned.push(target.name);
    }
    if (
      (node.type === 'ForOfStatement' || node.type === 'ForInStatement') &&
      node.left.type !== 'VariableDeclaration'
    ) {
      // `for (X of ...)` writes X on every pass.
      if (node.left.type !== 'Identifier')
        problems.push('the code assigns to a property or pattern');
      else assigned.push(node.left.name);
    }
    if (node.type === 'UnaryExpression' && node.operator === 'delete')
      problems.push('the code uses delete');
    if (node.type === 'VariableDeclarator' || /Function/.test(node.type)) {
      for (const id of declaredIds(
        node.type === 'VariableDeclarator'
          ? [node.id]
          : [...(node.params ?? []), node.id].filter(Boolean)
      )) {
        declared.add(id);
      }
    }
    for (const c of children(node)) walk(c, node, parent);
  };
  const checkCall = call => {
    if (call.arguments.length !== 1 || call.arguments[0].type !== 'ObjectExpression') {
      problems.push('a cloudflare.request call whose options are not one inline object');
      calls.push({ method: '(unknown)', path: '(unknown)' });
      return;
    }
    const props = call.arguments[0].properties;
    let method = null;
    let methodCount = 0;
    let pathText = '(none)';
    for (const p of props) {
      if (p.type !== 'Property') {
        problems.push('a cloudflare.request call with a spread');
        continue;
      }
      if (p.computed) {
        problems.push('a cloudflare.request call with a computed key');
        continue;
      }
      const name = keyName(p);
      if (!OPTION_KEYS.has(name) || p.kind !== 'init' || p.method) {
        problems.push(
          `a cloudflare.request option that is not a plain ${[...OPTION_KEYS].join('/')} property`
        );
        continue;
      }
      if (name === 'path') pathText = textOf(p.value);
      if (name === 'headers' || name === 'body') {
        // On a read these carry only written-out values: nothing computed, nothing that can
        // turn the GET into a write on the server side.
        if (!isLiteralTree(p.value)) problems.push(`the ${name} is not literal values only`);
        else if (name === 'headers' && hasOverrideHeader(p.value))
          problems.push('a method-override header');
      }
      if (name !== 'method') continue;
      methodCount++;
      const ok =
        p.kind === 'init' &&
        !p.shorthand &&
        !p.method &&
        p.value.type === 'Literal' &&
        typeof p.value.value === 'string';
      method = ok ? p.value.value : `(${p.value.type})`;
      if (!ok) problems.push('the method is not a plain string literal');
      else if (method !== 'GET') problems.push(`method is ${method}, not GET`);
    }
    if (methodCount === 0) {
      problems.push('a cloudflare.request call with no method');
      method = '(none)';
    } else if (methodCount > 1) {
      problems.push('a cloudflare.request call with more than one method');
    }
    calls.push({ method, path: pathText });
  };
  walk(ast, null, null);
  for (const name of assigned) {
    // `declared` is one flat set, so a name that is also a global is refused whatever its scope.
    if (!declared.has(name) || GLOBAL_NAMES.has(name)) {
      problems.push(`the code assigns to ${name}, which is global or not declared`);
    }
  }
  if (mentions) {
    // The connector wants one async arrow function; anything else around it is not what we analysed.
    const only = ast.body.length === 1 ? ast.body[0] : null;
    const fn = only?.type === 'ExpressionStatement' ? only.expression : null;
    if (!fn || fn.type !== 'ArrowFunctionExpression' || !fn.async) {
      problems.push('the code is not exactly one async arrow function');
    }
  }
  if (problems.length) return { kind: 'ask', calls, problems: [...new Set(problems)], mentions };
  return { kind: mentions ? 'read' : 'other', calls, problems: [], mentions };
}

// The hook matches `execute` on every connector, so a stopped call need not be a Cloudflare one.
const OTHER_CONNECTOR =
  " No `cloudflare` name was seen: this guard covers every connector's execute tool, so this may be another connector.";

/** Why a tool call needs the user's approval, or null when it may run. */
export function decide(toolName, input) {
  if (!/^mcp__.+__execute$/.test(toolName)) return null;
  const code = input && typeof input === 'object' ? input.code : undefined;
  if (typeof code !== 'string') {
    return `the execute call has no readable \`code\`, so it cannot be classified.${OTHER_CONNECTOR}`;
  }
  const r = classify(code);
  if (r.kind !== 'ask') return null;
  const seen = r.calls.map(c => `${c.method} ${c.path}`);
  const list = seen.length ? ` Calls found: ${[...new Set(seen)].join('; ')}.` : '';
  const other = r.mentions ? '' : OTHER_CONNECTOR;
  return `this Cloudflare call is not provably read-only (${r.problems.join('; ')}).${list}${other}`;
}

/** The hook's JSON answer for a call that needs approval, by the session's permission mode. */
function answer(reason, mode) {
  const decision = finalDecision('ask', mode);
  const next =
    decision === 'ask'
      ? 'Approve only the change the user was shown. If this prompt did not appear, remove the allow entry for this execute tool from .claude/settings.local.json.'
      : `Blocked: this session runs in "${mode ?? 'an unknown'}" permission mode, where an approval prompt would be answered without the user. Show the user the exact call in chat first; then the user switches this session to a mode that asks (the default permission mode), you retry the same call and they confirm the prompt. A read is not blocked when the guard can see it is one: only literal method: 'GET' calls, no computed keys, property assignment, this, delete, or non-literal headers or body.`;
  return JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: decision,
      permissionDecisionReason: `Cloudflare guard (.claude/hooks/guard-cloudflare.mjs): ${reason} ${next}`,
    },
  });
}

export function run(input) {
  let reason;
  try {
    reason = decide(String(input?.tool_name ?? ''), input?.tool_input);
  } catch {
    reason = 'the guard failed to classify this execute call (failing closed).';
  }
  if (!reason) return '';
  const mode = typeof input?.permission_mode === 'string' ? input.permission_mode : undefined;
  return answer(reason, mode);
}

function main() {
  let input;
  try {
    input = JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    // Unparseable payload on a matched execute tool: fail closed (the mode is unknown too).
    process.stdout.write(`${answer('the hook payload could not be read (failing closed).')}\n`);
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
