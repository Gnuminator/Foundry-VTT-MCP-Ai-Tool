// node --test .claude/hooks/guard-big-reads.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { LIMIT_BYTES, dumpedFiles, run } from './guard-big-reads.mjs';

const root = mkdtempSync(path.join(os.tmpdir(), 'big-reads-test-'));
const vault = path.join(root, 'vault');
const tmp = path.join(root, 'tmp');
const skill = path.join(root, 'skills', 'x');
mkdirSync(vault);
mkdirSync(skill, { recursive: true });
const env = { FOUNDRY_AI_OBSIDIAN_DIR: vault };

const make = (file, content) => {
  writeFileSync(file, content);
  return file;
};
const line = `${'x'.repeat(99)}\n`;
const long = make(path.join(vault, 'Long.md'), 'line\n'.repeat(400));
const short = make(path.join(vault, 'Short.md'), 'line\n'.repeat(50));
const outside = make(path.join(root, 'Outside.md'), 'line\n'.repeat(400));
const big = make(path.join(root, 'big.mjs'), line.repeat(1000));
const bigNote = make(path.join(vault, 'Big.md'), line.repeat(1000));
const oneLine = make(path.join(root, 'min.json'), 'x'.repeat(LIMIT_BYTES * 2));
const picture = make(path.join(root, 'shot.PNG'), line.repeat(1000));
const skillFile = make(path.join(skill, 'SKILL.md'), line.repeat(1000));
make(path.join(root, 'half-a.py'), line.repeat(150));
make(path.join(root, 'half-b.py'), line.repeat(150));

const go = input => run(input, { env, tmp });
const read = (file_path, extra = {}, session_id = 's1') => ({
  tool_name: 'Read',
  session_id,
  cwd: root,
  tool_input: { file_path, ...extra },
});
const shell = (command, tool_name = 'Bash', extra = {}) => ({
  tool_name,
  cwd: root,
  tool_input: { command },
  ...extra,
});
const decision = out => (out ? JSON.parse(out).hookSpecificOutput.permissionDecision : undefined);

test('a network share is never looked at, so a dead one cannot stall the hook', () => {
  assert.deepEqual(dumpedFiles('cat //deadhost/share/big.mjs', root), []);
  assert.deepEqual(
    dumpedFiles("Get-Content '\\\\deadhost\\share\\big.mjs'", root, 'PowerShell'),
    []
  );
});

test('a big file read whole is denied with a part size that passes', () => {
  const out = go(read(big));
  assert.equal(decision(out), 'deny');
  const reason = JSON.parse(out).hookSpecificOutput.permissionDecisionReason;
  const limit = Number(/limit (\d+) or less/.exec(reason)[1]);
  assert.equal(go(read(big, { limit })), '');
  assert.equal(go(read(big, { offset: 500, limit })), '');
  assert.match(go(read(bigNote)), /note-reader/);
});

test('parts over the limit are denied too: a huge limit or an early offset is no way round', () => {
  assert.equal(decision(go(read(big, { limit: 100000 }))), 'deny');
  assert.equal(decision(go(read(big, { offset: 1 }))), 'deny');
  assert.equal(go(read(big, { offset: 900 })), '');
});

test('pictures, SKILL.md, one-line files, subagents and missing files are never stopped', () => {
  assert.equal(go(read(picture)), '');
  assert.equal(go(read(skillFile)), '');
  assert.equal(go(read(oneLine)), '');
  assert.equal(go({ ...read(big), agent_id: 'a1' }), '');
  assert.equal(go(read(path.join(root, 'nope.txt'))), '');
  assert.equal(go(null), '');
});

test('shell dumps of big files are denied, alone, by glob, summed or after cd', () => {
  for (const command of [
    'cat big.mjs',
    'cat -n "big.mjs"',
    'echo start; cat big.mjs',
    'cat half-*.py',
    'cat half-a.py && cat half-b.py',
    `cd "${root.replace(/\\/g, '/')}" && cat big.mjs`,
  ]) {
    assert.equal(decision(go(shell(command))), 'deny', command);
  }
  for (const command of [
    'Get-Content big.mjs',
    'gc -Path big.mjs',
    'type big.mjs',
    'cat half-a.py,half-b.py',
  ]) {
    assert.equal(decision(go(shell(command, 'PowerShell'))), 'deny', command);
  }
});

test('filtered, redirected, counted and small output passes', () => {
  for (const command of [
    'cat half-a.py',
    'cat big.mjs | head -50',
    'cat big.mjs | grep x',
    'cat big.mjs > copy.mjs',
    'cat > new.txt <<EOF\ncat big.mjs\nEOF',
    'git commit -m "cat big.mjs"',
    '# cat big.mjs',
    'type cat',
  ]) {
    assert.equal(go(shell(command)), '', command);
  }
  for (const command of [
    'Get-Content big.mjs -TotalCount 40',
    'Get-Content big.mjs -Tail 5',
    'gc big.mjs | Select-String x',
  ]) {
    assert.equal(go(shell(command, 'PowerShell')), '', command);
  }
  assert.equal(go(shell('cat big.mjs', 'Bash', { agent_id: 'a1' })), '');
});

test('a file over 8 MB is denied whole but a short part passes', () => {
  const huge = make(path.join(root, 'huge.log'), line.repeat(90_000));
  assert.equal(decision(go(read(huge))), 'deny');
  assert.equal(decision(go(read(huge, { limit: 100000 }))), 'deny');
  assert.equal(go(read(huge, { offset: 1, limit: 20 })), '');
});

test('a command that runs over several lines, or in a group, is not taken for a dump', () => {
  for (const command of [
    'cat big.mjs \\\n  | grep x',
    '{ cat half-a.py; cat big.mjs; } > out.txt',
    '(\ncat big.mjs\n) | grep x',
  ]) {
    assert.equal(go(shell(command)), '', command);
  }
  for (const command of [
    'Get-Content big.mjs `\n  -TotalCount 40',
    'Get-Content big.mjs\n  | Select-String x',
    '$t = @(\n  Get-Content big.mjs\n)',
  ]) {
    assert.equal(go(shell(command, 'PowerShell')), '', command);
  }
});

test('throwing stderr away is still a dump, also after a closed group', () => {
  for (const command of ['cat big.mjs 2>/dev/null', 'cat big.mjs 2>&1', '(ls); cat big.mjs']) {
    assert.equal(decision(go(shell(command))), 'deny', command);
  }
  assert.equal(decision(go(shell('gc big.mjs 2>$null', 'PowerShell'))), 'deny');
});

test('a long vault note under the limit gets one hint per session, not a deny', () => {
  const out = JSON.parse(go(read(long)));
  assert.match(out.hookSpecificOutput.additionalContext, /note-reader/);
  assert.equal(out.hookSpecificOutput.permissionDecision, undefined);
  assert.equal(go(read(long)), '');
  assert.notEqual(go(read(long, {}, 's2')), '');
});

test('short notes, files outside the vault, partial reads and other tools stay quiet', () => {
  assert.equal(go(read(short, {}, 's3')), '');
  assert.equal(go(read(outside, {}, 's3')), '');
  assert.equal(go(read(long, { offset: 10, limit: 50 }, 's3')), '');
  assert.equal(go({ ...read(big, {}, 's3'), tool_name: 'Grep' }), '');
});

test('as a process: deny JSON for a big file, nothing on bad input', () => {
  const hook = path.join(path.dirname(fileURLToPath(import.meta.url)), 'guard-big-reads.mjs');
  const proc = stdin => spawnSync(process.execPath, [hook], { input: stdin, encoding: 'utf8' });
  assert.equal(decision(proc(JSON.stringify(read(big))).stdout), 'deny');
  assert.equal(proc('not json').stdout, '');
});
