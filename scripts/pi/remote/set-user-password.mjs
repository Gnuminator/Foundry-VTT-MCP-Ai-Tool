// The database half of set-user-password.sh: sets one user's password in a world's users database.
// Run by that script with Foundry stopped (the database must not be open by anyone else):
//   node set-user-password.mjs <mode> <classic-level dir> <Foundry app dir> <users db dir> <user name> [<backup users db dir>]
//   check    finds the user and prints name and role; changes nothing (run it on a copy: opening a LevelDB writes to it)
//   set      reads the new password from stdin (all of it, no newline added) and writes that user's password and passwordSalt
//   restore  writes back that user's password and passwordSalt from the backup database (open a copy of the backup)
// Hash and salt come from Foundry's own createPassword (dist/core/auth.mjs). Only those two fields of that one record are
// written; afterwards the database is read again and every other record must be byte for byte the same. Never prints a
// password, hash or salt. Exit: 0 done; 2 refused, nothing written; 4 the database did not read back right after a write.
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const FIELDS = ['password', 'passwordSalt'];
const ROLES = ['none', 'Player', 'Trusted Player', 'Assistant GM', 'Gamemaster'];
const clean = v =>
  String(v ?? '')
    .replace(/[^\p{L}\p{N} ._'()/:-]/gu, '?')
    .slice(0, 60);
const fold = v =>
  String(v ?? '')
    .trim()
    .toLowerCase();

class Refusal extends Error {}

/** Every [key, raw value] of the database, in order. */
async function readAll(level) {
  const entries = [];
  for await (const [key, raw] of level.iterator()) entries.push([String(key), String(raw)]);
  return entries;
}

/** The one user record with exactly this name; a second name that differs only in case or spaces refuses too. */
export function findUser(entries, name) {
  const users = entries
    .filter(([key]) => key.startsWith('!users!'))
    .map(([key, raw]) => ({ key, doc: JSON.parse(raw) }));
  const exact = users.filter(u => u.doc?.name === name);
  const alike = users.filter(u => fold(u.doc?.name) === fold(name));
  if (!exact.length) {
    const names = users.map(u => `"${clean(u.doc?.name)}"`).join(', ');
    throw new Refusal(`no user "${clean(name)}" in this world (users: ${names})`);
  }
  if (exact.length > 1 || alike.length > 1)
    throw new Refusal(`more than one user is named like "${clean(name)}" (${alike.length})`);
  return exact[0];
}

/** Throws when anything but the two fields of the one record differs from before. */
export function assertOnlyPasswordChanged(before, after, key, fields) {
  const now = new Map(after);
  if (now.size !== before.length || after.length !== before.length)
    throw new Error('the number of records changed');
  for (const [k, raw] of before) {
    if (!now.has(k)) throw new Error('a record is gone');
    if (k !== key) {
      if (now.get(k) !== raw) throw new Error('another record changed');
      continue;
    }
    const old = JSON.parse(raw);
    const doc = JSON.parse(now.get(k));
    for (const field of FIELDS)
      if (doc[field] !== fields[field]) throw new Error(`${field} did not read back`);
    for (const field of FIELDS) {
      delete old[field];
      delete doc[field];
    }
    if (JSON.stringify(old) !== JSON.stringify(doc))
      throw new Error("something else in the user's record changed");
  }
}

async function withLevel(levelPath, dbDir, run) {
  const { ClassicLevel } = createRequire(path.join(levelPath, 'noop.js'))(levelPath);
  const level = new ClassicLevel(dbDir, { createIfMissing: false, valueEncoding: 'utf8' });
  await level.open();
  try {
    return await run(level);
  } finally {
    await level.close().catch(() => {});
  }
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

export async function run({ mode, levelPath, appDir, dbDir, name, backupDir, password }) {
  if (!['check', 'set', 'restore'].includes(mode)) throw new Refusal(`unknown mode ${clean(mode)}`);

  let fields;
  let auth;
  let oldKey;
  if (mode === 'set') {
    auth = await import(pathToFileURL(path.join(appDir, 'dist', 'core', 'auth.mjs')).href);
    if (!password) throw new Refusal('the new password is empty');
    const made = auth.createPassword(password);
    fields = { password: made.hash, passwordSalt: made.salt };
  } else if (mode === 'restore') {
    const old = await withLevel(levelPath, backupDir, async level =>
      findUser(await readAll(level), name)
    );
    oldKey = old.key;
    fields = { password: old.doc.password, passwordSalt: old.doc.passwordSalt };
    if (FIELDS.some(f => typeof fields[f] !== 'string'))
      throw new Refusal('the backup has no password hash and salt for this user');
  }

  const found = await withLevel(levelPath, dbDir, async level => {
    const before = await readAll(level);
    const user = findUser(before, name);
    if (mode === 'check') return { user };
    if (oldKey && oldKey !== user.key)
      throw new Refusal("the backup's user is another record (made again since?)");
    await level.put(user.key, JSON.stringify({ ...user.doc, ...fields }), { sync: true });
    return { user, before };
  });

  const role = ROLES[found.user.doc.role] ?? `role ${clean(found.user.doc.role)}`;
  if (mode === 'check') return `user "${clean(name)}" (${role})`;

  // A fresh open reads what is on disk, not what this process remembers.
  const after = await withLevel(levelPath, dbDir, readAll);
  assertOnlyPasswordChanged(found.before, after, found.user.key, fields);
  if (mode === 'set') {
    const doc = findUser(after, name).doc;
    if (!auth.testPassword(password, doc.password, doc.passwordSalt))
      throw new Error("Foundry's own testPassword does not accept the new password");
  }
  const what = mode === 'set' ? 'the new password is written' : 'the old password is back';
  return `${what} for "${clean(name)}" (${role}); the other ${after.length - 1} records are unchanged`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, levelPath, appDir, dbDir, name, backupDir] = process.argv.slice(2);
  try {
    const password = mode === 'set' ? await readStdin() : undefined;
    console.log(
      `    ok: ${await run({ mode, levelPath, appDir, dbDir, name, backupDir, password })}`
    );
  } catch (e) {
    console.error(`ERROR: ${String(e?.message ?? e).slice(0, 400)}`);
    process.exitCode = e instanceof Refusal ? 2 : 4;
  }
}
