// @ts-check
// The GM pages that say which tool sets to switch on for a game night must all say the same:
// Core, Play and Prep (Play runs combat and marks the session; Prep reveals handouts and keeps the
// log). A page that names a different list, or none, fails here (audit G1 readiness, finding 6).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAGES = ['asking-claude.md', 'claude-plans.md', 'connect-claude-desktop.md', 'cookbook.md'];
const SETS = ['core', 'play', 'prep', 'build', 'admin'];
const NIGHT = /game night|spilaften/i;

/**
 * The sets named in each sentence that mentions a game night and a set list.
 * Code spans (`foundry-mcp-play`) are dropped first: they are connector names, not the list.
 * @param {string} text @returns {string[][]}
 */
export function gameNightSetLists(text) {
  const body = text
    .replace(/^---[\s\S]*?\n---/, '')
    .replace(/`[^`]*`/g, '')
    .replace(/\s+/g, ' ');
  return body
    .split(/(?<=[.;:!?])\s+/)
    .filter(s => NIGHT.test(s) && /\bcore\b/i.test(s))
    .map(s => SETS.filter(n => new RegExp(`\\b${n}\\b`, 'i').test(s)));
}

for (const dir of ['gm', 'da/gm']) {
  for (const page of PAGES) {
    test(`${dir}/${page} names Core, Play and Prep for a game night`, () => {
      const text = fs.readFileSync(path.join(root, 'docs', dir, page), 'utf8');
      const lists = gameNightSetLists(text);
      assert.ok(lists.length > 0, 'no sentence gives the game night sets');
      for (const l of lists) assert.deepEqual(l, ['core', 'play', 'prep']);
    });
  }
}

test('claude-plans no longer says before session 0', () => {
  for (const dir of ['gm', 'da/gm']) {
    const text = fs.readFileSync(path.join(root, 'docs', dir, 'claude-plans.md'), 'utf8');
    assert.doesNotMatch(text, /session 0/i);
  }
});

test('the guard catches a page with another list', () => {
  assert.deepEqual(gameNightSetLists('On game night switch on Core and Play only.'), [
    ['core', 'play'],
  ]);
  assert.deepEqual(gameNightSetLists('For prep, switch on Core and Prep.'), []);
});
