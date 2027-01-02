// Every hook is wired in .claude/settings.json:  node --test .claude/hooks/guard-registration.test.mjs
// This file is on the Opus list (guard-*), so weakening it takes an Opus review.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const settings = JSON.parse(readFileSync(path.join(here, '..', 'settings.json'), 'utf8'));
// modules other hooks or scripts import; they are not run by Claude Code
const HELPERS = new Set(['best-ms.mjs', 'model-ids.mjs']);
const hooks = readdirSync(here).filter(f => f.endsWith('.mjs') && !f.endsWith('.test.mjs'));
const guards = hooks.filter(f => /^guard-.*\.mjs$/.test(f));
const commands = Object.values(settings.hooks ?? {})
  .flat()
  .flatMap(e => e.hooks ?? [])
  .filter(h => h.type === 'command')
  .map(h => String(h.command));

test('there are guard hooks to check', () => {
  assert.ok(guards.length >= 4, guards.join(', '));
});

for (const hook of hooks.filter(f => !HELPERS.has(f))) {
  test(`${hook} is a command in settings.json`, () => {
    assert.ok(
      commands.some(c => c.includes(`.claude/hooks/${hook}"`)),
      `${hook} is not registered in .claude/settings.json (a helper module goes in HELPERS)`
    );
  });
}

test('every registered hook has a file', () => {
  for (const c of commands) {
    const file = /\.claude\/hooks\/([\w.-]+\.mjs)/.exec(c)?.[1];
    assert.ok(!file || hooks.includes(file), `${file} is registered but missing`);
  }
});

test('context-stop runs before the calls it stops', () => {
  const entry = (settings.hooks?.PreToolUse ?? []).find(e =>
    (e.hooks ?? []).some(h => String(h.command).includes('context-stop.mjs'))
  );
  assert.ok(entry, 'context-stop.mjs is not under PreToolUse');
});

test('no settings file switches every hook off', () => {
  assert.notEqual(settings.disableAllHooks, true);
});

for (const guard of guards) {
  test(`${guard} is wired under hooks.PreToolUse with a matcher`, () => {
    const entry = (settings.hooks?.PreToolUse ?? []).find(e =>
      (e.hooks ?? []).some(h => h.type === 'command' && String(h.command).includes(guard))
    );
    assert.ok(entry, `${guard} is not registered under PreToolUse in .claude/settings.json`);
    assert.ok(String(entry.matcher ?? '').length > 0, `${guard} has no matcher`);
    assert.doesNotThrow(
      () => new RegExp(`^(?:${entry.matcher})$`),
      `${guard} matcher is not a regex`
    );
  });
}
