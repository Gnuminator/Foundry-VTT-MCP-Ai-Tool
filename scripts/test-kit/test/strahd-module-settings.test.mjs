import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const strahd = JSON.parse(
  readFileSync(new URL('../../modules/strahd-modules.json', import.meta.url), 'utf8')
);

test("Monk's TokenBar never switches to Combat Turn: Not Your Turn does the turn blocking", () => {
  const mtb = strahd.modules.find(m => m.id === 'monks-tokenbar');
  // In Combat Turn mode Monk's blocks every player while the active combat is unstarted, and it
  // stays in that mode until no combat at all is left, so one empty leftover fight locks the table.
  assert.deepEqual(mtb.worldSettings, { 'change-to-combat': false });
});
