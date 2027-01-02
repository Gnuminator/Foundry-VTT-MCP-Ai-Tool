// Tests for the context hard stop (context-stop.mjs): what is denied above the out line, what stays
// allowed, phantom doubled readings, subagents, and the lift under the line.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { limitsFor } from './context-alert.mjs';
import { REPO_ROOT, decide, insideRepo, run, shellWritesRepo } from './context-stop.mjs';

// The lane decision uses CLAUDE_PROJECT_DIR and the transcript path only, never the cwd, so the
// fixtures (empty env, transcripts in the temp dir) are always the planner's line.
const OUT = limitsFor(undefined, undefined).out;

const HOOK = path.join(path.dirname(fileURLToPath(import.meta.url)), 'context-stop.mjs');

function fixture() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'context-stop-test-'));
  const env = { CONTEXT_ALERT_STATE_DIR: path.join(root, 'state') };
  return { root, env, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

function turn(ctx, extra = {}) {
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

function transcript(root, contexts, name = 't.jsonl') {
  const file = path.join(root, name);
  writeFileSync(file, `${contexts.map(c => turn(c)).join('\n')}\n`);
  return file;
}

const inRepo = (...p) => path.join(REPO_ROOT, ...p);
const outside = (...p) => path.join(os.tmpdir(), 'somewhere', ...p);

function payload(file, tool_name, tool_input, extra = {}) {
  return {
    session_id: 's',
    transcript_path: file,
    cwd: REPO_ROOT,
    tool_name,
    tool_input,
    ...extra,
  };
}

test('above the out line: edits of repo files, Agent and repo-writing commands are denied', () => {
  const { root, env, cleanup } = fixture();
  try {
    const file = transcript(root, [510_000, 515_000]);
    const denied = [
      ['Edit', { file_path: inRepo('packages', 'x.ts') }],
      ['Write', { file_path: inRepo('a.md') }],
      ['MultiEdit', { file_path: inRepo('a.md') }],
      ['NotebookEdit', { notebook_path: inRepo('n.ipynb') }],
      ['Agent', { model: 'sonnet', prompt: 'x' }],
      ['Bash', { command: 'echo hi > out.txt' }],
      ['PowerShell', { command: 'Set-Content a.txt hello' }],
    ];
    for (const [tool, args] of denied) {
      const reason = decide(payload(file, tool, args), env);
      assert.match(
        reason ?? '',
        new RegExp(`block line \\(${OUT / 1000}k\\).*Hand over now`),
        tool
      );
      assert.doesNotMatch(reason ?? '', /Planner/, tool);
    }
    const out = JSON.parse(run(payload(file, 'Edit', { file_path: inRepo('a.ts') }), env));
    assert.equal(out.hookSpecificOutput.permissionDecision, 'deny');
    assert.match(out.hookSpecificOutput.permissionDecisionReason, /context-stop\.mjs.*510k/);
  } finally {
    cleanup();
  }
});

test('above the out line: reads, outside writes, vault and scratchpad stay allowed', () => {
  const { root, env, cleanup } = fixture();
  try {
    const file = transcript(root, [510_000, 515_000]);
    const allowed = [
      ['Read', { file_path: inRepo('a.ts') }],
      ['Grep', { pattern: 'x' }],
      ['Edit', { file_path: outside('Handoff', 'lane prompt.md') }],
      ['Write', { file_path: path.join(os.tmpdir(), 'scratchpad', 'n.txt') }],
      ['mcp__ccd_session__set_session_title', { title: 'x' }],
      ['Bash', { command: 'git add -A && git commit -m "a > b" && git push -u aitool b:b' }],
      ['Bash', { command: 'gh pr create --title x --body y' }],
      ['Bash', { command: "git commit -F - <<'EOF'\nuse sed -i and rm\nEOF" }],
      ['Bash', { command: 'git status && git diff aitool/main...HEAD | head -5' }],
      ['Bash', { command: 'cat a.ts > /dev/null 2>&1' }],
      [
        'Bash',
        { command: 'cd "C:/Users/chris/Documents/Obsidian/vault" && git add -A && git pull' },
      ],
      ['Bash', { command: 'echo note > "C:/Users/chris/Documents/Obsidian/vault/Dev/x.md"' }],
      ['Bash', { command: 'npm run foo -- t "handed over"' }],
      ['PowerShell', { command: 'Get-Content a.ts | Select-Object -First 3' }],
      // the block of 2027-01-02: a scratchpad path in a variable
      [
        'Bash',
        {
          command:
            'S="C:/x/scratchpad"; cat > "$S/who.mjs" <<\'EOF\'\nconsole.log(1)\nEOF\nnode "$S/who.mjs"',
        },
      ],
      ['Bash', { command: 'git checkout --detach aitool/main 2>&1' }],
      ['Bash', { command: 'git merge --abort' }],
    ];
    for (const [tool, args] of allowed) {
      assert.equal(decide(payload(file, tool, args), env), null, `${tool} ${JSON.stringify(args)}`);
    }
  } finally {
    cleanup();
  }
});

test('under the line, and after a compact, nothing is denied', () => {
  const { root, env, cleanup } = fixture();
  try {
    const args = { file_path: inRepo('a.ts') };
    assert.equal(decide(payload(transcript(root, [480_000, 490_000]), 'Edit', args), env), null);
    assert.equal(
      decide(payload(transcript(root, [480_000, 505_000], 'a.jsonl'), 'Edit', args), env),
      null
    );
    assert.ok(decide(payload(transcript(root, [505_000, 510_000], 'b.jsonl'), 'Edit', args), env));
    // after /compact the context falls and the deny lifts
    assert.equal(
      decide(
        payload(transcript(root, [505_000, 510_000, 90_000, 95_000], 'c.jsonl'), 'Edit', args),
        env
      ),
      null
    );
  } finally {
    cleanup();
  }
});

// The transcript of a desktop-app worktree session sits in a project folder named after the worktree.
function laneTranscript(root, contexts, name) {
  const dir = path.join(root, 'C--P-Foundry--claude-worktrees-lane-a-1');
  mkdirSync(dir, { recursive: true });
  return transcript(dir, contexts, name);
}

test('the block line is 350k for a lane (project dir or transcript folder) and 500k elsewhere', () => {
  const { root, env, cleanup } = fixture();
  try {
    const lane = 'C:\\P\\Foundry\\.claude\\worktrees\\lane-a-1';
    const agent = { model: 'sonnet', prompt: 'x' };
    const planner = (ctxs, name) =>
      decide(payload(transcript(root, ctxs, name), 'Agent', agent), env);
    const byTranscript = (ctxs, name) =>
      decide(payload(laneTranscript(root, ctxs, name), 'Agent', agent), env);
    const byProjectDir = (ctxs, name) =>
      decide(payload(transcript(root, ctxs, name), 'Agent', agent), {
        CLAUDE_PROJECT_DIR: lane,
      });
    // 360k: blocked for a lane, still fine for the planner
    assert.equal(planner([360_000, 362_000], 'a.jsonl'), null);
    assert.equal(byTranscript([345_000, 349_000], 'b.jsonl'), null);
    assert.equal(byProjectDir([345_000, 349_000], 'b2.jsonl'), null);
    assert.match(byTranscript([355_000, 360_000], 'd.jsonl') ?? '', /block line \(350k\)/);
    assert.match(byProjectDir([355_000, 360_000], 'd2.jsonl') ?? '', /block line \(350k\)/);
    assert.equal(planner([490_000, 495_000], 'c.jsonl'), null);
    assert.match(planner([505_000, 510_000], 'e.jsonl') ?? '', /block line \(500k\)/);
  } finally {
    cleanup();
  }
});

test('the payload cwd does not decide lane or planner: a planner that cd-ed into a worktree keeps 500k', () => {
  const { root, cleanup } = fixture();
  try {
    const lane = 'C:\\P\\Foundry\\.claude\\worktrees\\lane-a-1';
    const main = 'C:\\P\\Foundry';
    const agent = { model: 'sonnet', prompt: 'x' };
    const file = transcript(root, [360_000, 362_000]);
    const laneFile = laneTranscript(root, [360_000, 362_000], 'l.jsonl');
    // planner in the main checkout that cd-ed into a lane worktree: still allowed up to 500k
    assert.equal(
      decide(payload(file, 'Agent', agent, { cwd: lane }), { CLAUDE_PROJECT_DIR: main }),
      null
    );
    // desktop-app lane: project dir is the main checkout, transcript in the worktree folder,
    // cwd anywhere -> a lane, blocked at 350k
    assert.ok(
      decide(payload(laneFile, 'Agent', agent, { cwd: main }), { CLAUDE_PROJECT_DIR: main })
    );
    // a lane that cd-ed to the main checkout is still a lane
    assert.ok(decide(payload(file, 'Agent', agent, { cwd: main }), { CLAUDE_PROJECT_DIR: lane }));
  } finally {
    cleanup();
  }
});

test('a doubled phantom reading never stops a session', () => {
  const { root, env, cleanup } = fixture();
  try {
    const args = { file_path: inRepo('a.ts') };
    // Real triple 161,654 / 327,920 / 164,453 against the block line.
    for (const [i, seq] of [
      [161_654, 327_920],
      [327_920, 164_453],
      [161_654, 327_920, 164_453],
    ].entries()) {
      assert.equal(decide(payload(transcript(root, seq, `p${i}.jsonl`), 'Edit', args), env), null);
    }
    // Two big responses in a row are real.
    assert.ok(
      decide(payload(transcript(root, [505_000, 512_000], 'real.jsonl'), 'Edit', args), env)
    );
  } finally {
    cleanup();
  }
});

test('calls from a subagent are left alone; a missing transcript or bad input allows', () => {
  const { root, env, cleanup } = fixture();
  try {
    const file = transcript(root, [510_000, 515_000]);
    const args = { file_path: inRepo('a.ts') };
    assert.equal(
      decide(payload(file, 'Edit', args, { agent_id: 'a1', agent_type: 'Explore' }), env),
      null
    );
    assert.equal(decide(payload(path.join(root, 'missing.jsonl'), 'Edit', args), env), null);
    assert.equal(decide(payload(file, 'Edit', {}), env), null);
    // agent_type alone marks a main thread started with --agent: the stop still applies
    assert.ok(decide(payload(file, 'Edit', args, { agent_type: 'planner' }), env));
    assert.equal(decide(null, env), null);
    assert.equal(decide({ tool_name: 'Edit' }, env), null);
    assert.equal(run('text', env), '');
  } finally {
    cleanup();
  }
});

test('insideRepo: relative paths resolve against cwd, separators and case do not matter', () => {
  assert.equal(insideRepo('a/b.ts', REPO_ROOT), true);
  assert.equal(insideRepo('..', REPO_ROOT), false);
  assert.equal(insideRepo(inRepo('x').replace(/\//g, '\\'), os.tmpdir()), true);
  assert.equal(insideRepo(inRepo('x').toUpperCase(), os.tmpdir()), true);
  assert.equal(insideRepo(outside('x'), REPO_ROOT), false);
  assert.equal(insideRepo(`${REPO_ROOT}-other/x`, REPO_ROOT), false);
});

test('shellWritesRepo: writing verbs and redirects count, reading and quoted text do not', () => {
  const yes = [
    'echo x > a.txt',
    'cat a >> b',
    'sed -i s/a/b/ file.ts',
    'rm -rf dist',
    'mkdir foo && touch foo/a',
    'npm ci',
    'npm run build -w packages/shared',
    'npx prettier --write src/a.ts',
    'git checkout -b x',
    'git pull',
    'git stash push',
    'Remove-Item -Recurse dist',
    'Get-Content a | Out-File b.txt',
    "node -e \"require('fs').writeFileSync('a','b')\"",
    'python - <<\'EOF\'\nopen("a","w").write("x")\nEOF',
    'tee out.log',
  ];
  const no = [
    'ls -la',
    'git log --oneline -5 > /dev/null',
    'grep -rn "a > b" src',
    'npm test',
    'npm run foo -- t claimed',
    'node scripts/green.mjs --quick',
    'echo "rm -rf x" | head',
    'a=1; echo $a 2>&1',
    'cd /tmp && rm -rf foo',
  ];
  for (const c of yes) assert.equal(shellWritesRepo(c, REPO_ROOT), true, c);
  for (const c of no) assert.equal(shellWritesRepo(c, REPO_ROOT), false, c);
  // review L1 and L2 (Opus, round 1)
  for (const c of [
    'rm -rf packages/obsidian-plugin/dist',
    'npm run build -w packages/obsidian-plugin',
    `cp "${os.tmpdir()}/scratchpad/x.ts" packages/shared/src/x.ts`,
  ]) {
    assert.equal(shellWritesRepo(c, REPO_ROOT), true, c);
  }
  for (const c of [
    `node -e "process.stdout.write(require('./package.json').version)"`,
    `python -c "import json; print(open('apps.json').read())"`,
    'x=$(git rev-parse HEAD 2>/dev/null)',
    '(Test-Path x 2>$null)',
    'Set-Content $env:TEMP\\x.txt hi',
    'echo hi > $TMPDIR/x.txt',
    `cp a.ts "${os.tmpdir()}/scratchpad/a.ts"`,
    `cp "${os.tmpdir()}/scratchpad/h.md" "C:/Users/chris/Documents/Obsidian/vault/Dev/Foundry AI Tool/Handoff/x prompt.md"`,
    `git log | tee "C:/Users/chris/Documents/Obsidian/vault/Dev/Foundry AI Tool/x.md"`,
    `Copy-Item a -Destination "C:/Users/chris/Documents/Obsidian/vault/Dev/Foundry AI Tool/x.md" -Force`,
    `cp src "${os.tmpdir()}/scratchpad/a" 2>/dev/null`,
    "node scripts/x.mjs && git commit -F - <<'EOF'\nwriteFileSync\nEOF",
  ]) {
    assert.equal(shellWritesRepo(c, REPO_ROOT), false, c);
  }
  // an outside path elsewhere in the command does not exempt a repo write
  assert.equal(shellWritesRepo('npm ci 2>&1 | tee /tmp/ci.log', REPO_ROOT), true);
  assert.equal(shellWritesRepo('rm -rf dist && cat /tmp/x', REPO_ROOT), true);
  assert.equal(shellWritesRepo('npm test 2>&1 | tee /tmp/ci.log', REPO_ROOT), false);
  assert.equal(shellWritesRepo('cd /tmp/work && rm -rf foo && cd - && ls', REPO_ROOT), false);
  assert.equal(
    shellWritesRepo(`cd ${os.tmpdir()}/x && touch a; cd "${REPO_ROOT}" && touch b`, REPO_ROOT),
    true
  );
  // a command run from outside the repo that never names it is not a repo write
  assert.equal(shellWritesRepo('rm -rf foo', os.tmpdir()), false);
  assert.equal(shellWritesRepo(`rm ${REPO_ROOT}/a`, os.tmpdir()), true);
});

test('shellWritesRepo: variables set in the same command are filled in, both ways', () => {
  const outsideRepo = [
    'S="C:/x/scratchpad"; cat > "$S/x.mjs" <<\'EOF\'\nconsole.log(1)\nEOF',
    'S=/c/Users/u/scratchpad && echo x > ${S}/a.txt',
    'export S=/c/x/scratchpad; rm -rf $S/old',
    'A=1 S=/c/x/scratchpad; touch "$S/f"',
    'S=/c/x/scratchpad\nT="$S/b"; echo x > "$T"',
    'V="C:/Users/u/Obsidian/vault"; cp a.md "$V/x.md"',
    '$s = "C:\\x\\scratchpad"; Set-Content "$s\\a.txt" hi',
    "$S = 'C:\\x\\scratchpad'\nGet-Date | Out-File $s\\a.txt",
    'F=C:/FoundryAI; rm -rf "$F/run"',
    'S=/c/x/scratchpad; cd "$S" && rm -rf old',
    'S=/c/x/scratchpad # notes\necho x > "$S/a"',
    '$s = "C:\\x\\scratchpad" # n\nSet-Content "$s\\a.txt" hi',
  ];
  for (const c of outsideRepo) assert.equal(shellWritesRepo(c, REPO_ROOT), false, c);
  const inside = [
    'S=packages/shared; echo x > "$S/a.ts"',
    'S=/c/x/scratchpad; S=src; rm $S/a',
    'S=/c/x/scratchpad; S=$(pwd); echo x > "$S/a"', // unknown value: forgotten
    "S=/c/x/scratchpad; echo x > '$S/a'", // single quotes: the shell keeps $S literal
    'S=/c/x/scratchpad echo hi > "$S/a"', // env prefix: $S expands before it is set
    '$p = "src"; Remove-Item -Recurse "$p\\x"',
    'echo x > "$NOPE/a"',
  ];
  for (const c of inside) assert.equal(shellWritesRepo(c, REPO_ROOT), true, c);
  // a variable that points into the repo, from outside it
  const into = `R="${REPO_ROOT.replace(/\\/g, '/')}"; echo x > "$R/a.ts"`;
  assert.equal(shellWritesRepo(into, os.tmpdir()), true, into);
});

test('shellWritesRepo: C:/FoundryAI is outside the repo', () => {
  for (const c of [
    'echo x > C:/FoundryAI/out.txt',
    'mkdir -p /c/FoundryAI/logs',
    'Set-Content C:\\FoundryAI\\x.txt hi',
    'cp a.ts "C:/FoundryAI/a.ts"',
    'cd /c/FoundryAI && rm -rf old',
  ]) {
    assert.equal(shellWritesRepo(c, REPO_ROOT), false, c);
  }
  for (const c of ['echo x > src/FoundryAI/a', 'echo x > FoundryAI/a', 'rm /c/FoundryAIx']) {
    assert.equal(shellWritesRepo(c, REPO_ROOT), true, c);
  }
});

test('shellWritesRepo: the two handover git commands pass, other git writes do not', () => {
  for (const c of [
    'git checkout --detach',
    'git checkout --detach aitool/main',
    'git checkout -q --detach HEAD~1 2>&1',
    'git merge --abort',
    'git merge --abort 2>/dev/null; git status',
    'git checkout --detach aitool/main # release the branch',
    'git checkout --detach "aitool/main"',
  ]) {
    assert.equal(shellWritesRepo(c, REPO_ROOT), false, c);
  }
  for (const c of [
    'git checkout -f --detach',
    'git checkout --detach -- src',
    'git checkout --detach > src/x',
    'git checkout --detach && git checkout -- src',
    'git merge --abort && git merge aitool/main',
    'git merge aitool/main',
  ]) {
    assert.equal(shellWritesRepo(c, REPO_ROOT), true, c);
  }
});

test('the hook process: prints a deny as JSON, nothing on garbage stdin', () => {
  const { root, env, cleanup } = fixture();
  try {
    const file = transcript(root, [510_000, 515_000]);
    const spawn = stdin =>
      spawnSync(process.execPath, [HOOK], {
        input: stdin,
        encoding: 'utf8',
        env: { ...process.env, CLAUDE_PROJECT_DIR: '', ...env },
      });
    const r = spawn(JSON.stringify(payload(file, 'Edit', { file_path: inRepo('a.ts') })));
    assert.equal(r.status, 0);
    assert.equal(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, 'deny');
    for (const bad of ['not json', '', '{}']) {
      const g = spawn(bad);
      assert.equal(g.status, 0);
      assert.equal(g.stdout, '');
    }
  } finally {
    cleanup();
  }
});

test('a 3D lane is blocked at 500k, not at 350k; a lane that only mentions 3D still at 350k', () => {
  const { root, cleanup } = fixture();
  try {
    const state = name => ({
      CONTEXT_ALERT_STATE_DIR: path.join(root, name),
      CLAUDE_PROJECT_DIR: 'C:\\P\\Foundry\\.claude\\worktrees\\a',
    });
    const title = t => JSON.stringify({ type: 'custom-title', customTitle: t, sessionId: 's' });
    const file = (lines, name) => {
      const f = path.join(root, name);
      writeFileSync(f, `${lines.join('\n')}\n`);
      return f;
    };
    const d3 = ctx => file([title('3D: Ebbe'), turn(ctx)], `d${ctx}.jsonl`);
    const agent = { model: 'sonnet', prompt: 'x' };
    assert.equal(decide(payload(d3(360_000), 'Agent', agent), state('a')), null);
    assert.equal(decide(payload(d3(498_000), 'Agent', agent), state('a')), null);
    assert.match(decide(payload(d3(502_000), 'Agent', agent), state('a')) ?? '', /line \(500k\)/);
    const mention = JSON.stringify({ type: 'user', message: { content: 'see "3D: Ebbe"' } });
    const coding = file([title('Hook lows'), mention, turn(360_000)], 'p.jsonl');
    assert.match(decide(payload(coding, 'Agent', agent), state('b')) ?? '', /line \(350k\)/);
  } finally {
    cleanup();
  }
});
