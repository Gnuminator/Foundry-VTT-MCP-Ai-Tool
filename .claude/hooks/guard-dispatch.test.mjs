// The dispatcher and its wiring:  node --test .claude/hooks/guard-dispatch.test.mjs
// This file is on the Opus list (guard-*), so weakening it takes an Opus review.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DEADLINE_MS, conclude, dispatch } from './guard-dispatch.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..', '..');
const settings = JSON.parse(readFileSync(path.join(here, '..', 'settings.json'), 'utf8'));
const DISPATCH = path.join(here, 'guard-dispatch.mjs');
const RANK = { deny: 3, ask: 2, allow: 1 };

const matching = (event, tool) =>
  settings.hooks[event]
    .filter(e => !e.matcher || e.matcher === '*' || new RegExp(`^(?:${e.matcher})$`).test(tool))
    .flatMap(e => e.hooks);
/** The hook files a settings command names, the dispatcher itself left out. */
const filesOf = command =>
  [...command.matchAll(/\.claude\/hooks\/([\w.-]+\.mjs)"/g)]
    .map(m => m[1])
    .filter(f => f !== 'guard-dispatch.mjs');

for (const tool of ['Bash', 'PowerShell']) {
  test(`a ${tool} call starts one Node process before the command and one after`, () => {
    for (const event of ['PreToolUse', 'PostToolUse']) {
      const hooks = matching(event, tool);
      assert.equal(hooks.length, 1, `${event}: ${hooks.map(h => h.command).join(' | ')}`);
      assert.match(
        hooks[0].command,
        /^node "\$CLAUDE_PROJECT_DIR\/\.claude\/hooks\/guard-dispatch\.mjs" /
      );
    }
  });
}

test('the shared shell entry blocks when it fails, and outlasts the deadline', () => {
  const [hook] = matching('PreToolUse', 'Bash');
  assert.equal(hook.onFailure, 'block');
  assert.ok(hook.timeout * 1000 > DEADLINE_MS);
  assert.deepEqual(filesOf(hook.command).sort(), [
    'context-stop.mjs',
    'guard-backlog.mjs',
    'guard-big-reads.mjs',
    'guard-python-stdin.mjs',
    'guard-remote-commands.mjs',
    'guard-shell-edits.mjs',
  ]);
});

test('the Pi check runs first, so that its child has the whole deadline', () => {
  assert.equal(filesOf(matching('PreToolUse', 'Bash')[0].command)[0], 'guard-remote-commands.mjs');
});

for (const [tool, wanted] of [
  ['Edit', ['context-stop', 'guard-backlog']],
  ['Write', ['context-stop', 'guard-backlog']],
  ['MultiEdit', ['context-stop', 'guard-backlog']],
  ['NotebookEdit', ['context-stop', 'guard-backlog']],
  ['Agent', ['context-stop', 'guard-model']],
  ['Task', ['context-stop', 'guard-model']],
  ['Read', ['guard-big-reads']],
]) {
  test(`a ${tool} call still runs ${wanted.join(' and ')}`, () => {
    const files = matching('PreToolUse', tool).flatMap(h => filesOf(h.command));
    for (const name of wanted) assert.ok(files.includes(`${name}.mjs`), `${name}: ${files}`);
  });
}

// The command line as the shell splits it: two paths that touch become one argument, and the hooks
// in it are then silently gone.
for (const event of ['PreToolUse', 'PostToolUse']) {
  test(`the ${event} command is quoted paths with one space between them`, () => {
    const [{ command }] = matching(event, 'Bash');
    assert.match(command, /^node "[^"\s]+\.mjs"(?: "[^"\s]+\.mjs")+$/);
  });
}

// --- the dispatcher answers as the single hooks did -------------------------------------------

const scratch = mkdtempSync(path.join(tmpdir(), 'guard-dispatch-'));
writeFileSync(path.join(scratch, 'big.txt'), 'line of text\n'.repeat(4000));
const env = { ...process.env, CLAUDE_PROJECT_DIR: path.join(repo, '.claude', 'worktrees', 'x') };

const runHook = (args, payload) => {
  const r = spawnSync(process.execPath, args, {
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env,
  });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim() ? JSON.parse(r.stdout).hookSpecificOutput : null;
};

const runSettings = (command, payload) => {
  const line = command.replaceAll('$CLAUDE_PROJECT_DIR', repo.replaceAll('\\', '/'));
  const r = spawnSync(line, { shell: true, input: JSON.stringify(payload), encoding: 'utf8', env });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim() ? JSON.parse(r.stdout).hookSpecificOutput : null;
};

const CASES = [
  ['allows a plain command', 'Bash', 'ls -la', undefined, undefined],
  ['python3', 'Bash', 'python3 -c 1', undefined, 'deny'],
  ['a sed edit of a repo file', 'Bash', "sed -i 's/a/b/' package.json", undefined, 'deny'],
  ['a Pi reboot, default mode', 'Bash', 'ssh foundry-pi sudo reboot', 'default', 'ask'],
  ['a Pi reboot, bypass mode', 'Bash', 'ssh foundry-pi sudo reboot', 'bypassPermissions', 'deny'],
  ['deleting the Pi root', 'Bash', "ssh foundry-pi 'rm -rf /'", 'default', 'deny'],
  [
    'a Backlog write from a lane',
    'Bash',
    'echo x >> "$HOME/Documents/Obsidian/vault/Dev/Foundry AI Tool/Backlog.md"',
    undefined,
    'deny',
  ],
  ['a whole dump of a big file', 'Bash', 'cat big.txt', undefined, 'deny'],
  ['a PowerShell dump of a big file', 'PowerShell', 'Get-Content big.txt', undefined, 'deny'],
];

for (const [name, tool, command, mode, want] of CASES) {
  test(`same answer as the hooks one by one: ${name}`, () => {
    const payload = {
      hook_event_name: 'PreToolUse',
      tool_name: tool,
      tool_input: { command },
      cwd: command.includes('big.txt') ? scratch : repo,
      ...(mode ? { permission_mode: mode } : {}),
    };
    const files = filesOf(matching('PreToolUse', tool)[0].command).map(f => path.join(here, f));
    const alone = files.map(f => runHook([f], payload)).filter(a => a?.permissionDecision);
    const strongest = alone.map(a => a.permissionDecision).sort((a, b) => RANK[b] - RANK[a])[0];
    // the command of settings.json itself, split by a shell as Claude Code does it
    const together = runSettings(matching('PreToolUse', tool)[0].command, payload);
    assert.equal(strongest, want);
    assert.equal(together?.permissionDecision, want);
    for (const a of alone.filter(x => x.permissionDecision === want)) {
      assert.ok(together.permissionDecisionReason.includes(a.permissionDecisionReason));
    }
  });
}

// --- a slow, broken or missing guard never lets a call pass -----------------------------------

const fake = (name, body) => {
  const file = path.join(scratch, name);
  writeFileSync(file, body);
  return file;
};
const denying = fake(
  'guard-denies.mjs',
  `export const run = () => JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'no' } });`
);
const quiet = fake('guard-quiet.mjs', `export const run = () => '';`);
const answer = (files, deadline = 5000) =>
  new Promise(resolve =>
    dispatch(files, { hook_event_name: 'PreToolUse' }, resolve, deadline)
  ).then(text => (text ? JSON.parse(text).hookSpecificOutput : null));

const BROKEN = {
  throws: fake('guard-throws.mjs', `export const run = () => { throw new Error('boom'); };`),
  'throws without a message': fake(
    'guard-mute.mjs',
    `export const run = () => { throw new Error(); };`
  ),
  'does not parse': fake('guard-syntax.mjs', 'export const run = () => {{{'),
  'is missing': path.join(scratch, 'guard-gone.mjs'),
  'has no run()': fake('guard-norun.mjs', 'export const x = 1;'),
  rejects: fake(
    'guard-rejects.mjs',
    `export const run = async () => { throw new Error('later'); };`
  ),
  'loops for ever': fake('guard-loops.mjs', `export const run = () => { for (;;); };`),
  'waits for ever': fake(
    'guard-waits.mjs',
    `export const run = () => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0); };`
  ),
  'ends the process': fake('guard-exits.mjs', `export const run = () => process.exit(0);`),
  'fails outside the call': fake(
    'guard-late.mjs',
    `export const run = () => new Promise(() => setTimeout(() => { throw new Error('late'); }, 10));`
  ),
};

for (const [name, file] of Object.entries(BROKEN)) {
  test(`a guard that ${name} denies`, async () => {
    const got = await answer([quiet, file], 2000);
    assert.equal(got?.permissionDecision, 'deny');
    assert.match(got.permissionDecisionReason, new RegExp(path.basename(file)));
  });

  test(`a guard that ${name} keeps the deny of the one before it`, async () => {
    const got = await answer([denying, file], 2000);
    assert.equal(got?.permissionDecision, 'deny');
    assert.match(got.permissionDecisionReason, /^no$/m);
  });
}

test('a hook that is not a guard and fails allows, as before', async () => {
  const file = fake('context-broken.mjs', `export const run = () => { throw new Error('x'); };`);
  assert.equal(await answer([quiet, file]), null);
});

test('a hook that is not a guard and hangs does not hide the guards answers', async () => {
  const hangs = fake('context-hangs.mjs', `export const run = () => { for (;;); };`);
  assert.equal(await answer([quiet, hangs], 1000), null);
  assert.equal((await answer([denying, hangs], 1000))?.permissionDecision, 'deny');
});

test('a broken guard blocks the real command line too, with exit 0 and the JSON', () => {
  const got = runHook([DISPATCH, BROKEN['does not parse']], { hook_event_name: 'PreToolUse' });
  assert.equal(got.permissionDecision, 'deny');
});

// A thread inside a system call cannot be stopped: the answer is out at the deadline, but the
// process ends only when the call returns. So such calls need a limit of their own under the hook's
// timeout (the Pi check's child: 8 s), and onFailure "block" is what is left past that.
test('a guard blocked in a system call past the deadline answers deny, and ends with the call', () => {
  const stuck = fake(
    'guard-stuck.mjs',
    `import { spawnSync } from 'node:child_process';
export const run = () => { spawnSync(process.execPath, ['-e', 'setTimeout(()=>{}, 60000)'], { timeout: 3000 }); return ''; };`
  );
  const script = `const { dispatch } = await import(${JSON.stringify(pathToFileURL(DISPATCH).href)});
dispatch([${JSON.stringify(stuck)}], { hook_event_name: 'PreToolUse' }, a => { process.stdout.write(a, () => process.exit(0)); }, 500);`;
  const started = Date.now();
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    encoding: 'utf8',
  });
  const took = Date.now() - started;
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, 'deny');
  assert.ok(took < 12_000, `${took} ms`);
});

test('a payload that is not JSON allows, as every hook does', () => {
  const r = spawnSync(process.execPath, [DISPATCH, denying], { input: 'nope', encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
});

// --- merging ----------------------------------------------------------------------------------

const out = (decision, reason, extra = {}) =>
  JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      ...(decision ? { permissionDecision: decision, permissionDecisionReason: reason } : {}),
      ...extra,
    },
  });

test('deny beats ask beats allow, and only the winners give reasons', () => {
  const got = JSON.parse(
    conclude(
      [out('ask', 'a'), out('deny', 'b'), out('allow', 'c'), out('deny', 'd')],
      [],
      'PreToolUse'
    )
  ).hookSpecificOutput;
  assert.equal(got.permissionDecision, 'deny');
  assert.equal(got.permissionDecisionReason, 'b\nd');
});

test('after a call, notes and messages are joined and nothing is denied', () => {
  const a = JSON.stringify({
    systemMessage: 'one',
    hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: 'first' },
  });
  const b = JSON.stringify({
    systemMessage: 'two',
    hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: 'second' },
  });
  const got = JSON.parse(conclude([a, '', b], ['guard-x.mjs did not finish'], 'PostToolUse'));
  assert.equal(got.systemMessage, 'one two');
  assert.deepEqual(got.hookSpecificOutput, {
    hookEventName: 'PostToolUse',
    additionalContext: 'first\nsecond',
  });
});
