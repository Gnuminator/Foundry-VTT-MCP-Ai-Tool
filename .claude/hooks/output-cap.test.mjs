// Shell output is capped at 12,000 characters:  node --test .claude/hooks/output-cap.test.mjs
// The live half asks Claude (Haiku, a few cents of the subscription) and runs only when asked for,
// from a session in the desktop app, so that CLAUDE_CODE_EXECPATH is the app's own Claude Code:
//   CLAUDE_CAP_LIVE=1 node --test .claude/hooks/output-cap.test.mjs
// Run it again when the setting, or the app, changes.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..', '..');
const CAP = 12_000;

test('the project caps shell output at 12,000 characters', () => {
  const settings = JSON.parse(readFileSync(path.join(here, '..', 'settings.json'), 'utf8'));
  assert.equal(settings.bashOutputMaxChars, CAP);
});

const live = process.env.CLAUDE_CAP_LIVE === '1';

test(
  'live: Bash and PowerShell keep 11,000 characters and save 20,000 to a file',
  { skip: !live },
  () => {
    const calls = [];
    for (const size of [11_000, 20_000]) {
      calls.push(['Bash', `node -e "process.stdout.write('x'.repeat(${size}))"`, size]);
      calls.push(['PowerShell', `'y' * ${size}`, size]);
    }
    const prompt = `This is a harness test. Run each command with the named tool, one tool call per message, in order, exactly as written, then reply "done".\n${calls.map(([tool, cmd], i) => `${i + 1}. ${tool}: ${cmd}`).join('\n')}`;
    const env = { ...process.env, CLAUDE_CODE_USE_POWERSHELL_TOOL: '1' };
    for (const k of Object.keys(env)) if (/^CLAUDE_CODE_(SESSION|CHILD|SSE)/.test(k)) delete env[k];
    const r = spawnSync(
      env.CLAUDE_CODE_EXECPATH || 'claude',
      [
        '-p',
        ...['--model', 'haiku', '--output-format', 'stream-json', '--verbose'],
        ...['--strict-mcp-config', '--max-turns', '12'],
        ...['--allowedTools', 'Bash', 'PowerShell'],
      ],
      { cwd: repo, env, input: prompt, encoding: 'utf8', timeout: 300_000, maxBuffer: 20e6 }
    );
    assert.equal(r.status, 0, r.stderr);
    const used = new Map();
    const results = [];
    for (const line of r.stdout.split('\n').filter(Boolean)) {
      const event = JSON.parse(line);
      for (const part of event.message?.content ?? []) {
        if (part.type === 'tool_use') used.set(part.id, part.name);
        if (part.type !== 'tool_result') continue;
        const text = Array.isArray(part.content)
          ? part.content.map(x => x.text ?? '').join('')
          : String(part.content);
        results.push([used.get(part.tool_use_id), text]);
      }
    }
    assert.deepEqual(
      results.map(([tool]) => tool),
      calls.map(([tool]) => tool)
    );
    results.forEach(([tool, text], i) => {
      const size = calls[i][2];
      if (size <= CAP) {
        assert.ok(text.length >= size, `${tool} ${size}: only ${text.length} characters came back`);
      } else {
        assert.ok(text.length < CAP / 2, `${tool} ${size}: ${text.length} characters came inline`);
        assert.match(text, /persisted-output|saved to/i, `${tool} ${size}: no saved file named`);
      }
    });
  }
);
