// node --test tools/gm-coach/build.test.mjs
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { inflateRawSync } from 'node:zlib';
import {
  DRAFT_STATUS,
  SKILL_NAME,
  build,
  cleanReferencePage,
  collectFiles,
  frontMatter,
} from './build.mjs';

/** The entries of a zip written by build.mjs (no data descriptors, no zip64). */
function readZip(buf) {
  const entries = new Map();
  let at = 0;
  while (buf.readUInt32LE(at) === 0x04034b50) {
    const packedSize = buf.readUInt32LE(at + 18);
    const nameLen = buf.readUInt16LE(at + 26);
    const extraLen = buf.readUInt16LE(at + 28);
    const name = buf.toString('utf8', at + 30, at + 30 + nameLen);
    const start = at + 30 + nameLen + extraLen;
    entries.set(name, inflateRawSync(buf.subarray(start, start + packedSize)).toString('utf8'));
    at = start + packedSize;
  }
  return entries;
}

test('SKILL.md front matter fits what claude.ai accepts', () => {
  const skill = readFileSync(new URL('./SKILL.md', import.meta.url), 'utf8');
  const { name, description } = frontMatter(skill);
  assert.equal(name, SKILL_NAME);
  assert.ok(name.length <= 64, 'name is at most 64 characters');
  assert.ok(
    description && description.length <= 200,
    `description is ${description?.length} characters, at most 200`
  );
});

test('cleanReferencePage drops automation, test-server and source sections', () => {
  const page = [
    '# Page',
    '',
    '## How to reach it',
    '',
    '- Click **Combat**.',
    'Sources: `C:/FoundryTest/app/x.mjs`,',
    '`C:/FoundryTest/app/y.mjs`',
    '',
    '- Next bullet stays.',
    '',
    '## Driving it from automation',
    '',
    '`game.combat.nextTurn()`',
    '',
    '## Safety in the test world',
    '',
    'Use a throwaway actor.',
    '',
    '## Sources',
    '',
    '- `C:/FoundryTest/app/z.mjs`',
    '',
  ].join('\n');
  const out = cleanReferencePage(page);
  assert.match(out, /Click \*\*Combat\*\*/);
  assert.match(out, /Next bullet stays/);
  assert.doesNotMatch(out, /x\.mjs|y\.mjs|z\.mjs|nextTurn|throwaway|Driving it|Safety in/);
});

test('the build writes the folder and a zip with the skill folder at its root', () => {
  const out = mkdtempSync(path.join(tmpdir(), 'gm-coach-'));
  try {
    const { zipFile, files } = build(out);
    assert.ok(existsSync(path.join(out, SKILL_NAME, 'SKILL.md')));
    const entries = readZip(readFileSync(zipFile));
    assert.equal(entries.size, files.size);
    for (const name of entries.keys()) assert.ok(name.startsWith(`${SKILL_NAME}/`), name);
    assert.equal(entries.get(`${SKILL_NAME}/SKILL.md`), files.get('SKILL.md'));
    for (const folder of [
      'references/foundry/',
      'references/foundry-ui/',
      'references/gm/',
      'references/player/',
    ]) {
      assert.ok(
        [...files.keys()].some(n => n.startsWith(folder)),
        `has ${folder}`
      );
    }
    // The Foundry pages lose their automation sections.
    const sheets = files.get('references/foundry-ui/dnd5e-actor-sheets.md');
    assert.ok(sheets && !/^## Driving it from automation/m.test(sheets));
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('every Foundry page SKILL.md names exists', () => {
  const skill = readFileSync(new URL('./SKILL.md', import.meta.url), 'utf8');
  const out = mkdtempSync(path.join(tmpdir(), 'gm-coach-'));
  try {
    const { files } = build(out);
    const named = [
      ...skill.matchAll(/`(references\/(?:foundry|foundry-ui|gm|player)\/[^`]+\.md)`/g),
    ].map(m => m[1]);
    assert.ok(named.length >= 10);
    for (const name of named) assert.ok(files.has(name), `${name} is in the skill`);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('cleanReferencePage gives one status line and no marks, selectors or file paths', () => {
  const page = [
    '# Page',
    '',
    '> Status: DRAFT from documentation and the local source; not yet verified. The pass stamps',
    '',
    'Tag legend: every entry ends with `[unverified]`.',
    '',
    'Labels are read from `C:/FoundryTest/app/public/lang/en.json`.',
    '',
    '- **Name**: click it (`#world-config`, class `SetupMenu`). Automation: `input[name="name"]`',
    '  / `.document-name`. Gotcha: plain text. [unverified]',
    '- Roll with `/r 1d20` or `[[/r formula]]`. [verified]',
    '- The panel is inside `#ui-left` (`client/x.mjs`). [unverified: not clicked]',
    '',
  ].join('\n');
  const out = cleanReferencePage(page);
  assert.ok(out.includes(DRAFT_STATUS));
  assert.doesNotMatch(out, /unverified|\[verified\]|Tag legend|FoundryTest|#world-config|#ui-left/);
  assert.doesNotMatch(out, /Automation|input\[name|\.document-name|x\.mjs/);
  assert.match(out, /click it \(class `SetupMenu`\)\. Gotcha: plain text\./);
  assert.match(out, /`\/r 1d20` or `\[\[\/r formula\]\]`/);
  assert.match(out, /The panel is inside …\./);
});

test('a page without a status line gets one under its title', () => {
  const out = cleanReferencePage('# Page\n\nText.\n');
  assert.ok(out.startsWith(`# Page\n\n${DRAFT_STATUS}\n\nText.`));
});

test('a "verified on" status line is kept', () => {
  const stamp = '> Status: verified on Foundry 14.368 / dnd5e 6.0.5, 2026-12-01.';
  assert.ok(cleanReferencePage(`# Page\n\n${stamp}\n`).includes(stamp));
});

test('the packed Foundry UI pages carry no marks, selectors or local paths', () => {
  for (const [name, text] of collectFiles()) {
    if (!name.startsWith('references/foundry-ui/')) continue;
    assert.ok(text.includes(DRAFT_STATUS) || /> Status: verified on /.test(text), name);
    assert.doesNotMatch(text, /\[unverified|\[verified\]|C:\/|Automation:|localhost:30001/, name);
    assert.doesNotMatch(text, /`[#.][A-Za-z_-][^`\n]*`|\.mjs\b|\.hbs\b/, name);
  }
});

test('the plain Foundry pages are packed and links between pages resolve', () => {
  const files = collectFiles();
  assert.ok(files.has('references/foundry/combat.md'));
  // Pages in the repo that are not part of the skill.
  const outside = [/(^|\/)dev\//, /^\.\.\/\.\.\/README\.md$/];
  const dead = [];
  for (const [name, text] of files) {
    if (name.startsWith('references/foundry-ui/')) continue;
    for (const [, link] of text.matchAll(/\]\(([^)\s#]+\.md)(?:#[^)\s]*)?\)/g)) {
      if (/^[a-z]+:/i.test(link) || outside.some(re => re.test(link))) continue;
      const target = path.posix.join(path.posix.dirname(name), link);
      if (!files.has(target)) dead.push(`${name} -> ${link}`);
    }
  }
  assert.deepEqual(dead, []);
});

test('cleanReferencePage keeps the plain name of a form element', () => {
  const out = cleanReferencePage(
    'Fields have no `<input>` in Play mode; the name is a `<select name="userId">` (or `<textarea>`).\n'
  );
  assert.equal(
    out,
    'Fields have no input field in Play mode; the name is a dropdown (or text box).\n'
  );
  const files = collectFiles();
  assert.match(
    files.get('references/foundry-ui/dnd5e-actor-sheets.md'),
    /have no input field at all/
  );
  assert.match(files.get('references/foundry-ui/join-auth-users.md'), /a dropdown/);
});

test('SKILL.md drops the fixed opener and looks up house rules only for rulings', () => {
  const skill = readFileSync(new URL('./SKILL.md', import.meta.url), 'utf8');
  assert.doesNotMatch(skill, /From the\s+reference pages/);
  assert.doesNotMatch(skill, /verified against/);
  assert.match(skill, /plain rules question[\s\S]{0,120}needs no lookup/);
  assert.match(skill, /\*\*ruling\*\*/);
  assert.match(skill, /open `references\/gm\/right-now\.md` before any other page/);
});
