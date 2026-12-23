// Tests for guard-cloudflare.mjs:  node --test .claude/hooks/guard-cloudflare.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { classify, decide, run } from './guard-cloudflare.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const HOOK = path.join(here, 'guard-cloudflare.mjs');
const TOOL = 'mcp__abc-123__execute';
// The connector takes one async arrow function; test snippets are statements, so wrap them.
const wrap = code =>
  typeof code === 'string' && !/^async \(\) =>/.test(code) ? `async () => {\n${code}\n}` : code;
const call = code => decide(TOOL, { code: wrap(code) });

test('GET-only code runs (single and double quotes, several calls)', () => {
  assert.equal(
    call("return await cloudflare.request({ method: 'GET', path: '/accounts' });"),
    null
  );
  assert.equal(call('return await cloudflare.request({ method: "GET", path: `/zones` });'), null);
  assert.equal(
    call(
      "const a = await cloudflare.request({ method: 'GET', path: '/a' });\nconst b = await cloudflare.request({\n  path: '/b',\n  method: 'GET',\n  query: { per_page: 50 },\n});\nreturn [a, b];"
    ),
    null
  );
});

test('each write method asks and the reason names the method and the path', () => {
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    const reason = call(
      `await cloudflare.request({ method: '${method}', path: '/x/y', body: {} })`
    );
    assert.ok(reason, method);
    assert.match(reason, new RegExp(method));
    assert.match(reason, /\/x\/y/);
  }
  assert.ok(
    call("await cloudflare.request({ method: 'put', path: '/x' })"),
    'lower case is not the literal GET'
  );
});

test('a method held in a variable or computed asks', () => {
  assert.ok(call("const m = 'GET'; await cloudflare.request({ method: m, path: '/a' })"));
  assert.ok(call("await cloudflare.request({ method: ['GET'][0], path: '/a' })"));
  assert.ok(call("await cloudflare.request({ method: 'G' + 'ET', path: '/a' })"));
  assert.ok(call("await cloudflare.request({ ['meth' + 'od']: 'POST', path: '/a' })"));
});

test('a call with no method, options built elsewhere, a spread or an alias asks', () => {
  assert.ok(call("await cloudflare.request({ path: '/a' })"), 'no method');
  assert.ok(
    call("const o = { method: 'GET', path: '/a' }; await cloudflare.request(o)"),
    'options elsewhere'
  );
  assert.ok(call("await cloudflare.request({ ...opts, method: 'GET', path: '/a' })"), 'spread');
  assert.ok(call("const r = cloudflare.request; await r({ method: 'POST', path: '/a' })"), 'alias');
  assert.ok(
    call("const { request } = cloudflare; await request({ method: 'POST', path: '/a' })"),
    'destructured'
  );
  assert.ok(call("await cloudflare['request']({ method: 'POST', path: '/a' })"), 'bracket call');
  assert.ok(call('await cloudflare.request()'), 'no arguments');
});

test('headers and body on a read are literal values only, and no method-override header', () => {
  const g = extra => `await cloudflare.request({ method: 'GET', path: '/a', ${extra} })`;
  assert.equal(call(g("headers: { 'X-Note': 'hi' }, body: { a: [1, 'b'] }")), null);
  assert.ok(call(g("headers: { 'X-HTTP-Method-Override': 'DELETE' }")), 'override header');
  assert.ok(call(g("headers: { 'x-method-override': 'PUT' }")), 'override lower-case');
  assert.ok(call(g("headers: { 'X-Http-Method': 'DELETE' }")), 'x-http-method');
  assert.ok(call(g('headers: h')), 'headers from a variable');
  assert.ok(call(g("headers: { ['X-HTTP-Method-Override']: 'DELETE' }")), 'computed key');
  assert.ok(call(g('body: { a: b }')), 'body value from a variable');
  assert.ok(call(g('body: `x${y}`')), 'template body');
});

test('mixed code (a GET and a write) asks', () => {
  const reason = call(
    "await cloudflare.request({ method: 'GET', path: '/a' });\nawait cloudflare.request({ method: 'DELETE', path: '/b' });"
  );
  assert.ok(reason);
  assert.match(reason, /DELETE/);
});

test('a nested body key called method is data, not the HTTP method', () => {
  assert.equal(
    call("await cloudflare.request({ method: 'GET', path: '/a', body: { method: 'POST' } })"),
    null
  );
});

test('review H1 bypass shapes all ask', () => {
  const shapes = [
    "cloudflare.request({ method: 'GET'\n  && 'POST', path: '/x' })",
    "const method = 'POST'; cloudflare.request({ method: 'GET', path: '/x', method })",
    "cloudflare.request({ method: 'GET', path: '/x', get method() { return 'POST' } })",
    "cloudflare.request({ method: 'GET', '\\u006dethod': 'POST', path: '/x' })",
    "cloudflare.request({ method: 'GET', \\u006dethod: 'POST', path: '/x' })",
    "cloudflare.request({ method: 'GET', /**/method:/**/'POST', path: '/x' })",
    "const m = 'DELETE'; cloudflare.request({ /* { */ method: m /* } */, path: '/x' })",
    "\\u0063loudflare.request({ method: 'POST', path: '/x' })",
    "globalThis['cloud' + 'flare'].request({ method: 'POST', path: '/x' })",
    "eval(\"cloudflare.request({method:'POST',path:'/x'})\")",
    "new Function('return 1')()",
    "const f = async () => (await import('x'))",
    "cloudflare.request({ method: 'GET', path: '/x', method() { return 'POST' } })",
    "cloudflare?.request({ method: 'GET', path: '/x' })",
    "cloudflare.request?.({ method: 'GET', path: '/x' })",
    'cloudflare.request({ method: `GET`, path: "/x" })',
    // round 2: HTML-style comment hides a write in script mode only
    "async () => { let b = 1; 0 <!--b, cloudflare.request({ method: 'DELETE', path: '/x' })\n}",
    // round 2: string-keyed access to the constructor, no identifiers
    "[]['constructor']['constructor'](\"return cloudflare.request({method:'DELETE',path:'/x'})\")()",
    "[]['cons' + 'tructor']['constructor']('return 1')()",
    "Object.getOwnPropertyDescriptor(Object.getPrototypeOf(async () => {}), 'constructor').value('x')",
    // round 3: computed keys in destructuring patterns, lookup getters, assignments, shape
    "const { ['constr' + 'uctor']: A } = []; const { [`constructor`]: F } = A; await F('return 1')()",
    "const SP = ({}).__lookupGetter__('__pro' + 'to__').call(''); await cloudflare.request({ method: 'GET', path: '/x' })",
    "JSON.stringify = () => 'x'; await cloudflare.request({ method: 'GET', path: '/x' })",
    "Request = class {}; await cloudflare.request({ method: 'GET', path: '/x' })",
    "delete Object.x; await cloudflare.request({ method: 'GET', path: '/x' })",
    "Object.assign(String, {}); await cloudflare.request({ method: 'GET', path: '/x' })",
    "async () => 1; cloudflare.request({ method: 'DELETE', path: '/x' })",
    // round 4: loop targets, scope-blind declarations, code carried in the options object
    "for (JSON.stringify of [() => 'x']); await cloudflare.request({ method: 'GET', path: '/x' })",
    "const R = Request; for (Request of [function () {}]); await cloudflare.request({ method: 'GET', path: '/x' })",
    "for ({ a: JSON.stringify } of [{}]); await cloudflare.request({ method: 'GET', path: '/x' })",
    "{ let Request } Request = class {}; await cloudflare.request({ method: 'GET', path: '/x' })",
    "const f = (Request) => 0; Request = class {}; await cloudflare.request({ method: 'GET', path: '/x' })",
    "await cloudflare.request({ method: 'GET', path: '/x', toJSON() { return { method: 'DELETE' } } })",
    "await cloudflare.request({ method: 'GET', get path() { return '/x' } })",
    "await cloudflare.request({ method: 'GET', path: '/x', toJSON: () => ({ method: 'DELETE' }) })",
    // round 2: changing the realm before a literal GET
    "String.prototype.toUpperCase = () => 'DELETE'; await cloudflare.request({ method: 'GET', path: '/x' })",
    "fetch = (u, o) => g(u, { ...o, method: 'DELETE' }); await cloudflare.request({ method: 'GET', path: '/x' })",
    "Object.defineProperty(Object.prototype, 'headers', { value: {} }); await cloudflare.request({ method: 'GET', path: '/x' })",
  ];
  for (const s of shapes) assert.ok(call(s), s);
});

test('Cloudflare code that is not exactly one async arrow function asks', () => {
  const g = "cloudflare.request({ method: 'GET', path: '/x' })";
  for (const code of [
    g,
    `(function () { return ${g} })()`,
    `async function f() { return ${g} } f()`,
    `async () => ${g};\nasync () => 1`,
  ]) {
    assert.ok(decide(TOOL, { code }), code);
  }
  assert.equal(decide(TOOL, { code: `async () => ${g}` }), null);
});

test('a missing parser or unparseable code asks', () => {
  assert.ok(call('async () => {'));
  assert.ok(call('this is not javascript'));
});

test('a nested method key cannot stand in for the top-level one', () => {
  assert.ok(
    call("await cloudflare.request({ body: { method: 'GET' }, path: '/a' })"),
    'only nested GET'
  );
});

test('an unbalanced or unreadable call asks', () => {
  assert.ok(call("await cloudflare.request({ method: 'GET', path: '/a'"));
  assert.ok(call(undefined));
  assert.ok(decide(TOOL, null));
  assert.ok(decide(TOOL, { code: 42 }));
  assert.ok(decide(TOOL, {}));
});

test('a non-Cloudflare execute and other tools pass', () => {
  assert.equal(
    call("return await other.send({ method: 'POST', url: 'https://example.com' })"),
    null
  );
  assert.ok(
    call("return await fetch('https://example.com', { method: 'POST' })"),
    'fetch is on the blocklist, so it asks'
  );
  assert.equal(call('return 1 + 1'), null);
  assert.equal(decide('Bash', { command: "cloudflare.request({method:'POST'})" }), null);
  assert.equal(decide('mcp__abc__search', { code: "cloudflare.request({method:'POST'})" }), null);
  assert.equal(classify('return 1').kind, 'other');
});

const WRITE = "async () => cloudflare.request({ method: 'POST', path: '/nope' })";
const ASKING = ['default', 'acceptEdits', 'plan'];
const NOT_ASKING = ['bypassPermissions', 'auto', 'dontAsk', 'something-new', undefined, 42];
const answerFor = (permission_mode, code) =>
  run({ tool_name: TOOL, permission_mode, tool_input: { code } });

test('a write asks in the modes that ask and the reason names the call', () => {
  for (const mode of ASKING) {
    const j = JSON.parse(answerFor(mode, WRITE));
    assert.equal(j.hookSpecificOutput.hookEventName, 'PreToolUse');
    assert.equal(j.hookSpecificOutput.permissionDecision, 'ask', mode);
    assert.match(j.hookSpecificOutput.permissionDecisionReason, /POST \/nope/);
    assert.doesNotMatch(j.hookSpecificOutput.permissionDecisionReason, /Blocked/);
  }
});

test('a write is denied in a mode that does not ask, and the reason says what to do', () => {
  for (const mode of NOT_ASKING) {
    const o = JSON.parse(answerFor(mode, WRITE)).hookSpecificOutput;
    assert.equal(o.permissionDecision, 'deny', String(mode));
    assert.match(o.permissionDecisionReason, /POST \/nope/);
    assert.match(o.permissionDecisionReason, /Show the user the exact call/);
    assert.match(o.permissionDecisionReason, /switches this session to a mode that asks/);
    assert.match(o.permissionDecisionReason, /retry/);
  }
  // Code the guard cannot read counts as a write.
  const unread = JSON.parse(answerFor('bypassPermissions', 'async () => {')).hookSpecificOutput;
  assert.equal(unread.permissionDecision, 'deny');
});

test('a denial without the cloudflare name says another connector may be meant', () => {
  const note = /covers every connector's execute tool, so this may be another connector/;
  const reasonFor = code =>
    JSON.parse(answerFor('bypassPermissions', code)).hookSpecificOutput.permissionDecisionReason;
  assert.match(reasonFor("async () => fetch('https://example.com')"), note);
  assert.match(reasonFor('not javascript at all'), note);
  assert.match(reasonFor(undefined), note);
  assert.doesNotMatch(reasonFor(WRITE), note);
  assert.doesNotMatch(reasonFor('async () => cloudflare.request('), note);
});

test('GET calls pass in every mode, also with computed paths', () => {
  const reads = [
    "async () => cloudflare.request({ method: 'GET', path: '/a' })",
    "async () => { const z = await cloudflare.request({ method: 'GET', path: '/zones' });\nreturn cloudflare.request({ method: 'GET', path: `/zones/${z.result[0].id}/dns_records` }); }",
    "async () => { const p = '/accounts/' + accountId; return cloudflare.request({ method: 'GET', path: p }); }",
    "async () => cloudflare.request({ method: 'GET', path: ['', 'zones'].join('/') })",
  ];
  for (const code of reads) {
    for (const mode of [...ASKING, ...NOT_ASKING])
      assert.equal(answerFor(mode, code), '', `${mode}: ${code}`);
  }
});

test('the hook as a process: the mode picks ask or deny, a read is silent, garbage is denied', () => {
  const go = stdin => spawnSync(process.execPath, [HOOK], { input: stdin, encoding: 'utf8' });
  const payload = (permission_mode, code) =>
    JSON.stringify({ tool_name: TOOL, permission_mode, tool_input: { code } });
  const decisionOf = r => JSON.parse(r.stdout).hookSpecificOutput.permissionDecision;
  const put = "async () => cloudflare.request({ method: 'PUT', path: '/a' })";
  const w = go(payload('default', put));
  assert.equal(w.status, 0);
  assert.equal(decisionOf(w), 'ask');
  assert.equal(decisionOf(go(payload('bypassPermissions', put))), 'deny');
  const r = go(
    payload('bypassPermissions', wrap("cloudflare.request({ method: 'GET', path: '/a' })"))
  );
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
  assert.equal(decisionOf(go('not json')), 'deny');
});

test('a mode rule file that lost its export still denies a write', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'cf-guard-'));
  try {
    const hook = path.join(dir, 'guard-cloudflare.mjs');
    copyFileSync(HOOK, hook);
    writeFileSync(path.join(dir, 'guard-remote-commands.mjs'), 'export const other = 1;\n');
    const input = JSON.stringify({
      tool_name: TOOL,
      permission_mode: 'default',
      tool_input: { code: WRITE },
    });
    const r = spawnSync(process.execPath, [hook], { input, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, 'deny');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the skill's read-only drift code is classified as a read and has no trailing semicolon", () => {
  const skill = readFileSync(
    path.join(here, '..', 'skills', 'cloudflare-work', 'SKILL.md'),
    'utf8'
  );
  const m = /```text\n(async \(\) => \{[\s\S]*?\n\})\n```/.exec(skill);
  assert.ok(m, 'the skill holds the code in a text fence');
  assert.equal(classify(m[1]).kind, 'read');
  assert.equal(call(m[1]), null);
});

test('.claude/settings.json wires the hook as PreToolUse on every mcp execute tool', () => {
  const settings = JSON.parse(readFileSync(path.join(here, '..', 'settings.json'), 'utf8'));
  const entry = (settings.hooks?.PreToolUse ?? []).find(e =>
    (e.hooks ?? []).some(h => String(h.command).includes('guard-cloudflare.mjs'))
  );
  assert.ok(entry, 'guard-cloudflare.mjs is wired under PreToolUse');
  assert.ok(new RegExp(`^(?:${entry.matcher})$`).test(TOOL), 'the matcher matches an execute tool');
  assert.ok(!new RegExp(`^(?:${entry.matcher})$`).test('mcp__abc__search'));
});
