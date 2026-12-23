// node --test scripts/feature-switch-docs.test.mjs
//
// docs/gm/features.md (and its Danish twin) says it lists every feature switch. This reads the
// switches the module registers and fails when a page misses one, names one that does not exist, or
// says the wrong thing about whether it starts on.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const moduleSrc = path.join(repo, 'packages', 'foundry-module', 'src');

/** The properties of an object literal by name. */
const properties = node =>
  new Map(
    node.properties.filter(ts.isPropertyAssignment).map(p => [p.name.getText(), p.initializer])
  );

const text = node => (node && ts.isStringLiteralLike(node) ? node.text : null);

/** Every switch of the module: its Game Settings name and whether it starts on. */
function registeredSwitches() {
  const switches = [];
  const files = readdirSync(moduleSrc, { recursive: true })
    .map(String)
    .filter(f => f.endsWith('.ts') && !f.endsWith('.test.ts'));
  for (const file of files) {
    const source = ts.createSourceFile(
      file,
      readFileSync(path.join(moduleSrc, file), 'utf8'),
      ts.ScriptTarget.Latest,
      true
    );
    const visit = node => {
      if (ts.isCallExpression(node)) {
        const callee = node.expression.getText(source);
        const [first, , third] = node.arguments;
        if (callee === 'registerGuardedFeature' && ts.isObjectLiteralExpression(first)) {
          const feature = properties(first);
          const name = text(feature.get('name'));
          assert.ok(name, `${file}: a registerGuardedFeature name this test cannot read`);
          switches.push({
            name,
            on: feature.get('defaultEnabled')?.kind === ts.SyntaxKind.TrueKeyword,
          });
          const auto = feature.get('autoApply');
          // "Apply without confirming" always starts off (guarded-features.ts).
          if (auto) switches.push({ name: text(properties(auto).get('name')), on: false });
        } else if (
          callee === 'game.settings.register' &&
          third &&
          ts.isObjectLiteralExpression(third)
        ) {
          // The two "AI Tool: ..." switches that are plain settings, not guarded features.
          const setting = properties(third);
          const name = text(setting.get('name'));
          if (name === 'AI Tool: Allow Write Operations') {
            switches.push({
              name,
              on: setting.get('default')?.kind === ts.SyntaxKind.TrueKeyword,
            });
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return switches;
}

/**
 * The page cut into one block per switch: a `## ` section or a top-level bullet.
 * @param {string} page
 */
const blocks = page =>
  page
    .replace(/\r\n/g, '\n')
    .split(/^(?=## |- \*\*[^*\n]+\*\* \(")/m)
    .map(b => b.replace(/\s+/g, ' '));

const PAGES = [
  {
    file: 'docs/gm/features.md',
    startsOn: /Starts(:\*\*)? on\b/,
    startsOff: /Starts(:\*\*)? off\b/,
  },
  {
    file: 'docs/da/gm/features.md',
    startsOn: /Starter(:\*\*)? slået til\b/,
    startsOff: /Starter(:\*\*)? slået fra\b/,
  },
];

const switches = registeredSwitches();

test('the module source gives the switches', () => {
  assert.ok(switches.length > 20, `only ${switches.length} switches found`);
  assert.ok(switches.some(s => s.name === 'AI Tool: Allow Write Operations' && s.on));
  assert.ok(switches.some(s => s.name === 'AI Tool: Live play (writes)' && s.on));
});

for (const { file, startsOn, startsOff } of PAGES) {
  const page = readFileSync(path.join(repo, file), 'utf8');

  test(`${file} lists every switch with the right start state`, () => {
    const problems = [];
    for (const { name, on } of switches) {
      // The block that is about this switch: the one that names it and says how it starts.
      const about = blocks(page).filter(
        b => b.includes(`"${name}"`) || b.startsWith(`## ${name} `)
      );
      if (about.length === 0) {
        problems.push(`${name}: not listed`);
        continue;
      }
      const said = about.find(b => startsOn.test(b) || startsOff.test(b));
      if (!said) problems.push(`${name}: does not say how it starts`);
      else if (!(on ? startsOn : startsOff).test(said)) {
        problems.push(`${name}: starts ${on ? 'on' : 'off'} in the module`);
      }
    }
    assert.deepEqual(problems, []);
  });

  test(`${file} names no switch the module does not have`, () => {
    const known = new Set([...switches.map(s => s.name), 'AI Tool: GM windows']);
    const named = [...page.replace(/\s+/g, ' ').matchAll(/"(AI Tool: [^".]+)"/g)].map(m => m[1]);
    assert.ok(named.length > 10);
    assert.deepEqual(
      named.filter(name => !known.has(name)),
      []
    );
  });
}
