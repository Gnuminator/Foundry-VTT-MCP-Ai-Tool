// scripts/pi/remote/set-user-password.sh and .mjs: a new password for one user in one world on the Pi.
//   node --test scripts/pi/set-user-password.test.mjs                        the database half and the script as text
//   PI_PASSWORD_CONTAINER=1 node --test scripts/pi/set-user-password.test.mjs  also runs it in the ARM64 container
// - the database half: the fake classic-level of the container test and a stand-in for Foundry's auth.mjs (same PBKDF2);
//   only password and passwordSalt of the one user change, and the refusals write nothing;
// - in the container (scripts/pi/container-test/set-user-password-scenarios.sh): the whole script with a real terminal,
//   on units and containers, the refusals, undo, and the old database coming back when a check fails.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { pbkdf2Sync } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { runStageContainer } from './container-test/run-stage-container.mjs';
import { assertOnlyPasswordChanged, findUser, run } from './remote/set-user-password.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const file = path.join(repo, 'scripts/pi/remote/set-user-password.sh');
const code = readFileSync(file, 'utf8')
  .split('\n')
  .filter(l => !l.trim().startsWith('#'))
  .join('\n');

const salt = 'aabbccdd';
const hash = pw => pbkdf2Sync(pw, salt, 1000, 64, 'sha512').toString('hex');
const user = (id, name, role, pw) => [
  `!users!${id}`,
  JSON.stringify({ _id: id, name, role, color: '#123456', password: hash(pw), passwordSalt: salt }),
];
const USERS = [
  user('a', 'Gamemaster', 4, 'one'),
  user('b', 'TestGM', 4, 'two'),
  user('c', 'Player', 1, 'x'),
];

const root = mkdtempSync(path.join(os.tmpdir(), 'set-user-password-'));
after(() => rmSync(root, { recursive: true, force: true }));
const app = path.join(root, 'app');
mkdirSync(path.join(app, 'dist', 'core'), { recursive: true });
writeFileSync(
  path.join(app, 'dist', 'core', 'auth.mjs'),
  `import crypto from 'node:crypto';
const h = (p, s) => crypto.pbkdf2Sync(p, s, 1000, 64, 'sha512').toString('hex');
export const createPassword = p => { const salt = crypto.randomBytes(32).toString('hex'); return { hash: h(p, salt), salt }; };
export const testPassword = (p, x, s) => h(p, s) === x;
`
);
const level = path.join(repo, 'scripts/pi/container-test/fake-classic-level');
let n = 0;
const database = (entries = USERS) => {
  const dir = path.join(root, `db${n++}`);
  mkdirSync(dir);
  writeFileSync(path.join(dir, 'fake-docs.json'), JSON.stringify(entries));
  return dir;
};
const read = dir => JSON.parse(readFileSync(path.join(dir, 'fake-docs.json'), 'utf8'));
const call = (mode, dbDir, extra = {}) =>
  run({ mode, levelPath: level, appDir: app, dbDir, name: 'TestGM', ...extra });

describe('set-user-password.mjs', () => {
  test('set writes only password and passwordSalt of the one user', async () => {
    const dir = database();
    const msg = await call('set', dir, { password: 'Lila æøå 42' });
    assert.match(msg, /written for "TestGM" \(Gamemaster\); the other 2 records are unchanged/);
    const now = read(dir);
    assert.deepEqual([now[0], now[2]], [USERS[0], USERS[2]]);
    const before = JSON.parse(USERS[1][1]);
    const doc = JSON.parse(now[1][1]);
    assert.equal(
      doc.password,
      pbkdf2Sync('Lila æøå 42', doc.passwordSalt, 1000, 64, 'sha512').toString('hex')
    );
    assert.notEqual(doc.passwordSalt, before.passwordSalt);
    assert.deepEqual(
      { ...doc, password: 0, passwordSalt: 0 },
      { ...before, password: 0, passwordSalt: 0 }
    );
    assert.ok(!msg.includes(doc.password) && !msg.includes('Lila'));
  });

  test('restore puts back the old two fields and keeps later changes to others', async () => {
    const dir = database();
    const backup = path.join(root, `backup${n++}`);
    cpSync(dir, backup, { recursive: true });
    await call('set', dir, { password: 'new' });
    const later = read(dir);
    later[2][1] = later[2][1].replace('#123456', '#000000');
    writeFileSync(path.join(dir, 'fake-docs.json'), JSON.stringify(later));
    await call('restore', dir, { backupDir: backup });
    assert.deepEqual(read(dir)[1], USERS[1]);
    assert.match(read(dir)[2][1], /#000000/);
  });

  test('restore refuses a backup whose user is another record', async () => {
    const dir = database();
    const backup = database([user('zz', 'TestGM', 4, 'old')]);
    await assert.rejects(call('restore', dir, { backupDir: backup }), /another record/);
    assert.deepEqual(read(dir), USERS);
  });

  test('check writes nothing; a refusal writes nothing', async () => {
    const dir = database();
    assert.equal(await call('check', dir), 'user "TestGM" (Gamemaster)');
    await assert.rejects(call('set', dir, { password: '' }), /empty/);
    await assert.rejects(call('set', dir, { name: 'Nobody', password: 'p' }), /no user "Nobody"/);
    const two = database([...USERS, user('d', 'testgm ', 4, 'z')]);
    await assert.rejects(call('set', two, { password: 'p' }), /more than one user/);
    assert.deepEqual(read(dir), USERS);
    assert.equal(read(two).length, 4);
    assert.deepEqual(read(two)[1], USERS[1]);
  });

  test('the name must match exactly', () => {
    assert.equal(findUser(USERS, 'TestGM').key, '!users!b');
    assert.throws(() => findUser(USERS, 'testgm'), /no user/);
  });

  test('the read-back check refuses any other change', () => {
    const after_ = USERS.map(e => [...e]);
    const fields = { password: 'h', passwordSalt: 's' };
    after_[1][1] = JSON.stringify({ ...JSON.parse(USERS[1][1]), ...fields });
    assertOnlyPasswordChanged(USERS, after_, '!users!b', fields);
    const role = after_.map(e => [...e]);
    role[1][1] = JSON.stringify({ ...JSON.parse(role[1][1]), role: 1 });
    assert.throws(
      () => assertOnlyPasswordChanged(USERS, role, '!users!b', fields),
      /something else/
    );
    const other = after_.map(e => [...e]);
    other[2][1] = other[2][1].replace('#123456', '#000000');
    assert.throws(
      () => assertOnlyPasswordChanged(USERS, other, '!users!b', fields),
      /another record/
    );
    assert.throws(
      () => assertOnlyPasswordChanged(USERS, after_.slice(1), '!users!b', fields),
      /number of records/
    );
  });
});

describe('set-user-password.sh as text', () => {
  test('it parses', () => {
    const r = spawnSync('bash', ['-n', file], { encoding: 'utf8' });
    if (r.error) return; // no bash here
    assert.equal(r.status, 0, r.stderr);
  });

  test('the password is never an argument or an export, and the only file is test-gm.env', () => {
    const uses = code.split('\n').filter(l => /\$\{?password\b/.test(l) || /\$\{?again\b/.test(l));
    const kept = uses.filter(l => l.includes('TEST_GM_PASSWORD='));
    assert.equal(kept.length, 1);
    assert.match(kept[0], /^\s*if printf .*>"\$tmp" &&$/);
    assert.match(code, /tmp="\$\(umask 077 && mktemp "\$TOOL_ETC\/\.test-gm\.env\.XXXXXX"\)"/);
    for (const l of uses.filter(l => l !== kept[0]))
      assert.match(l, /^\s*\[|\[\[ |printf '%s' "\$password" \| db set/, l);
    assert.doesNotMatch(code, /export.*password|set -x/);
  });

  test('the dry run and every check come before the prompt and the stop', () => {
    const dry = code.indexOf('ok "dry run');
    const prompt = code.indexOf('"New password: "');
    const stop = code.indexOf('gm_stop_both || die');
    const copy = code.indexOf('cp -a "$users_dir" "$backup/users"');
    const write = code.indexOf('db set "$users_dir"');
    assert.ok(dry > 0 && prompt > dry && stop > prompt && copy > stop && write > copy);
  });
});

const containerReason = !process.env.PI_PASSWORD_CONTAINER
  ? 'set PI_PASSWORD_CONTAINER=1 to run the script in a Docker ARM64 container'
  : spawnSync('docker', ['version'], { encoding: 'utf8' }).status !== 0 && 'no Docker here';
// In CI a missing Docker is a failure, not a skip: the step would go green without running a scenario.
const noDockerInCi = Boolean(process.env.CI) && containerReason === 'no Docker here';

test('the container suite has Docker when CI asks for it', { skip: !noDockerInCi }, () => {
  assert.fail('PI_PASSWORD_CONTAINER=1 and CI are set, but `docker version` failed');
});

describe('set-user-password.sh in an ARM64 container', { skip: containerReason }, () => {
  test('every scenario passes', () => {
    const res = runStageContainer('set-user-password-scenarios.sh', { timeout: 20 * 60_000 });
    const out = `${res.stdout ?? ''}\n${res.stderr ?? ''}${res.error ? `\n${res.error.message}` : ''}`;
    assert.match(out, /ALL SCENARIOS OK/, out);
    assert.doesNotMatch(out, /^FAIL:/m, out);
  });
});
