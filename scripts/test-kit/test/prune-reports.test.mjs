import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pruneReports } from '../lib/prune-reports.mjs';

function homeWith(names) {
  const home = mkdtempSync(path.join(tmpdir(), 'kit-prune-'));
  for (const n of names) mkdirSync(path.join(home, 'reports', n), { recursive: true });
  return home;
}

test('pruneReports keeps the newest folders and removes only older ones', () => {
  const names = ['20261001-100000-full', '20261002-100000-full', '20261003-100000-quick'];
  const home = homeWith(names);
  const removed = pruneReports(home, 2);
  assert.deepEqual(removed, ['20261001-100000-full']);
  assert.deepEqual(readdirSync(path.join(home, 'reports')).sort(), names.slice(1));
});

test('pruneReports leaves folders that are not run reports, and fewer than keep', () => {
  const home = homeWith(['20261001-100000-full', 'notes', '20261002-100000-full-2']);
  writeFileSync(path.join(home, 'reports', '20260101-000000-full'), 'a file');
  assert.deepEqual(pruneReports(home, 5), []);
  assert.ok(existsSync(path.join(home, 'reports', 'notes')));
  assert.ok(existsSync(path.join(home, 'reports', '20260101-000000-full')));
});

test('pruneReports never removes the newest folder and survives a missing reports folder', () => {
  const home = homeWith(['20261001-100000-full', '20261002-100000-full']);
  assert.deepEqual(pruneReports(home, 0), ['20261001-100000-full']);
  assert.deepEqual(pruneReports(path.join(home, 'nowhere')), []);
});
