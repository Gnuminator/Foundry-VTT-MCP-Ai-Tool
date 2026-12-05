import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { resolveRootPath, rootFolder } from './data-folder.mjs';

test('a root folder stays at the drive root without a data folder', () => {
  assert.equal(rootFolder('FoundryAI', '', '/drive'), path.join('/drive', 'FoundryAI'));
});

test('a root folder follows the move, and the old place answers until then', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'rootf-'));
  try {
    const drive = path.join(root, 'drive');
    const data = path.join(root, 'data');
    assert.equal(rootFolder('FoundryAI', data, drive), path.join(data, 'FoundryAI'));
    mkdirSync(path.join(drive, 'FoundryAI'), { recursive: true });
    assert.equal(rootFolder('FoundryAI', data, drive), path.join(drive, 'FoundryAI'));
    assert.equal(
      resolveRootPath('C:\\FoundryAI\\module-archive', data, drive),
      path.join(drive, 'FoundryAI', 'module-archive')
    );
    mkdirSync(path.join(data, 'FoundryAI'), { recursive: true });
    assert.equal(
      resolveRootPath('C:\\FoundryAI\\module-archive', data, drive),
      path.join(data, 'FoundryAI', 'module-archive')
    );
    assert.equal(resolveRootPath('C:/FoundryAI', data, drive), path.join(data, 'FoundryAI'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test(
  'Get-DataFolder (data-folder.ps1) follows the same rule as dataFolder()',
  { skip: process.platform !== 'win32' },
  () => {
    const root = mkdtempSync(path.join(tmpdir(), 'dataf-'));
    const ps1 = path.join(import.meta.dirname, 'data-folder.ps1');
    const run = (/** @type {string} */ dataDir, /** @type {string} */ home) => {
      const r = spawnSync(
        'powershell',
        ['-NoProfile', '-Command', `. '${ps1}'; Get-DataFolder 'FoundrySessions'`],
        { encoding: 'utf8', env: { ...process.env, USERPROFILE: home, FVTT_DATA_DIR: dataDir } }
      );
      assert.equal(r.status, 0, r.stderr);
      return r.stdout.trim();
    };
    try {
      const home = path.join(root, 'home');
      const data = path.join(root, 'data');
      const legacy = path.join(home, 'Documents', 'FoundrySessions');
      assert.equal(run('', home), legacy, 'no data folder: the old place');
      assert.equal(
        run(data, home),
        path.join(data, 'FoundrySessions'),
        'nothing exists: the new place'
      );
      mkdirSync(legacy, { recursive: true });
      assert.equal(run(data, home), legacy, 'old folder exists, not moved yet: the old place');
      mkdirSync(path.join(data, 'FoundrySessions'), { recursive: true });
      assert.equal(run(data, home), path.join(data, 'FoundrySessions'), 'moved: the new place');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
);

test('the test servers and the campaign copies follow the data folder too', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'rootf-'));
  try {
    const drive = path.join(root, 'drive');
    const data = path.join(root, 'data');
    for (const name of [
      'FoundryTest',
      'FoundryTestB',
      'FoundryTestC',
      'FoundryTest-archive',
      'FoundryCampaign611',
      'FoundryCampaignKit',
    ]) {
      mkdirSync(path.join(drive, name), { recursive: true });
      assert.equal(
        resolveRootPath(`C:\\${name}\\data`, data, drive),
        path.join(drive, name, 'data'),
        `${name}: not moved yet`
      );
      mkdirSync(path.join(data, name), { recursive: true });
      assert.equal(
        resolveRootPath(`C:\\${name}\\data`, data, drive),
        path.join(data, name, 'data'),
        `${name}: moved`
      );
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test(
  'Resolve-RootPath (data-folder.ps1) follows the moved test servers like resolveRootPath()',
  { skip: process.platform !== 'win32' },
  () => {
    const root = mkdtempSync(path.join(tmpdir(), 'rootp-'));
    const ps1 = path.join(import.meta.dirname, 'data-folder.ps1');
    const names = [
      'FoundryTest',
      'FoundryTestB',
      'FoundryTestC',
      'FoundryTest-archive',
      'FoundryCampaign611',
      'FoundryCampaignKit',
    ];
    try {
      const data = path.join(root, 'data');
      mkdirSync(data, { recursive: true });
      for (const name of names) {
        const r = spawnSync(
          'powershell',
          ['-NoProfile', '-Command', `. '${ps1}'; Resolve-RootPath 'C:\\${name}\\data'`],
          { encoding: 'utf8', env: { ...process.env, FVTT_DATA_DIR: data } }
        );
        assert.equal(r.status, 0, r.stderr);
        // Nothing at C:\<name>\ moved yet on a machine without it: both resolvers say the new place.
        const expected = resolveRootPath(`C:\\${name}\\data`, data);
        assert.equal(r.stdout.trim(), expected, name);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
);

test('without a data folder a path comes back exactly as written', () => {
  for (const d of ['', undefined, 'relative']) {
    assert.equal(
      resolveRootPath('C:\\FoundryTest\\obsidian', d ?? '', '/drive'),
      'C:\\FoundryTest\\obsidian'
    );
  }
});

test('other paths come back unchanged', () => {
  for (const p of [
    'C:\\FoundryTestX\\app',
    'E:\\PiBackup',
    'C:\\FoundryAIX\\x',
    '/tmp/FoundryAI',
  ]) {
    assert.equal(resolveRootPath(p, 'D:\\data', '/drive'), p);
  }
});
