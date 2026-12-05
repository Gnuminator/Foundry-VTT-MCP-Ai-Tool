// Game-night safety in the Pi stage scripts (backlog pi-stage-safety, deep review r37 S1 to S5, R8; D-126 q26, q28):
//   node --test scripts/pi/pi-stage-safety.test.mjs
// The helpers in scripts/pi/remote/lib.sh run in bash with systemctl, curl and sleep replaced by shell functions
// (no systemd, no Pi needed), and the stages are checked as text for what they must and must not contain.
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const remote = join(repo, 'scripts', 'pi', 'remote');
const posix = p => p.replace(/\\/g, '/');
const read = rel => readFileSync(join(repo, rel), 'utf8');
const lib = posix(join(remote, 'lib.sh'));
const libStack = posix(join(remote, 'lib-stack.sh'));

const roots = [];
after(() => roots.forEach(d => rmSync(d, { recursive: true, force: true })));
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'pi-safety-'));
  roots.push(d);
  return d;
};

// Replaces the things that need a Pi. STATE is a space separated list of active units; `systemctl` logs its calls.
// `users` and `readable` stand in for Foundry's /api/status.
const stubs = ({ active = '', users = 0, readable = true } = {}) => `
source "${lib}"
source "${libStack}"
CALLS=""
ACTIVE=" ${active} "
have_systemd() { return 0; }
sleep() { :; }
systemctl() {
  CALLS="$CALLS|$*"
  case "$1" in
    is-active) case "$ACTIVE" in *" \${@: -1} "*) return 0 ;; esac; return 1 ;;
    stop) ACTIVE="\${ACTIVE/ \${@: -1} / }" ;;
    start | restart) ACTIVE="$ACTIVE\${@: -1} " ;;
    show)
      case "$*" in
        *InvocationID*) printf '%s\\n' "\${INVOCATION:-}" ;;
        *MainPID*) printf '%s\\n' "\${MAIN_PID:-}" ;;
        *) printf '%s\\n' "\${SHOW_TS:-}" ;;
      esac ;;
  esac
  return 0
}
# JOURNAL is the log of the run with invocation id JOURNAL_ID (or main PID JOURNAL_PID); asking for any other run gives nothing.
journalctl() {
  case "$*" in
    *"_SYSTEMD_INVOCATION_ID=\${JOURNAL_ID:-none}"*) printf '%s\\n' "\${JOURNAL:-}" ;;
    "-b "*"_PID=\${JOURNAL_PID:-none} "*) printf '%s\\n' "\${JOURNAL:-}" ;;
  esac
}
curl() { ${readable ? `echo '{"active":true,"users":${users}}'` : 'return 22'}; }
NODE_DIR="${posix(process.execPath.replace(/[\\/]node(\.exe)?$/, ''))}/.."
mkdir -p "$NODE_DIR/bin" 2>/dev/null || true
`;

// The node the helper calls is NODE_DIR/bin/node: make a small folder with a link to the running node.
function nodeDir() {
  const d = tmp();
  mkdirSync(join(d, 'bin'));
  // A script that forwards to this node works on Windows (Git bash) and Linux alike.
  writeFileSync(
    join(d, 'bin', 'node'),
    `#!/usr/bin/env bash\nexec "${posix(process.execPath)}" "$@"\n`,
    { mode: 0o755 }
  );
  return posix(d);
}

function run(body, opts = {}, env = {}) {
  const nd = nodeDir();
  // The node folder goes in through the environment, never into the shell text (CodeQL: shell command built from environment values).
  const script =
    stubs(opts).replace(/NODE_DIR=.*\nmkdir.*\n/, 'NODE_DIR="$PI_TEST_NODE_DIR"\n') + body;
  // The script runs from a file, not from a `bash -c` string, so no command text is built from the node path (CodeQL).
  const file = join(tmp(), 'run.sh');
  writeFileSync(file, script);
  const r = spawnSync('bash', [posix(file)], {
    encoding: 'utf8',
    env: { ...process.env, ...env, PI_TEST_NODE_DIR: nd },
  });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

describe('enable_unit restarts only when something changed (S1)', () => {
  const unit = 'foo.service';
  const path = `/etc/systemd/system/${unit}`;
  const restarts = out => (out.match(/\|restart /g) || []).length;
  const calls = out => out.split('CALLS:')[1] || '';

  test('a running unit with nothing changed is not restarted', () => {
    const r = run(`enable_unit ${unit}; echo "CALLS:$CALLS"`, { active: unit });
    assert.equal(r.status, 0, r.out);
    assert.equal(restarts(calls(r.out)), 0, r.out);
    assert.match(r.out, /not restarted/);
  });

  test('a changed unit file restarts it', () => {
    const r = run(`mark_changed ${path}; enable_unit ${unit}; echo "CALLS:$CALLS"`, {
      active: unit,
    });
    assert.equal(r.status, 0, r.out);
    assert.equal(restarts(calls(r.out)), 1, r.out);
  });

  test('a changed dependency file (its EnvironmentFile) restarts it, an unchanged one does not', () => {
    const changed = run(
      `mark_changed /etc/x.env; enable_unit ${unit} /etc/x.env; echo "CALLS:$CALLS"`,
      { active: unit }
    );
    assert.equal(restarts(calls(changed.out)), 1, changed.out);
    const same = run(`enable_unit ${unit} /etc/x.env; echo "CALLS:$CALLS"`, { active: unit });
    assert.equal(restarts(calls(same.out)), 0, same.out);
  });

  test('write_file marks a file as changed only when its content changed', () => {
    const d = tmp();
    const f = posix(join(d, 'a.conf'));
    const r = run(
      `write_file ${f} 0644 hello; file_changed ${f} && echo FIRST_CHANGED
       LIB_CHANGED=" "; write_file ${f} 0644 hello || true; file_changed ${f} && echo SECOND_CHANGED || echo SECOND_SAME`
    );
    assert.match(r.out, /FIRST_CHANGED/);
    assert.match(r.out, /SECOND_SAME/);
    assert.doesNotMatch(r.out, /SECOND_CHANGED/);
  });

  test('a file written after the service started still restarts it on a later run (H1)', () => {
    const d = tmp();
    const env = posix(join(d, 'x.env'));
    writeFileSync(join(d, 'x.env'), 'A=1\n'); // written now, e.g. by an earlier run whose restart was refused
    const past = new Date(Date.now() - 3600_000).toISOString();
    const newer = run(
      `enable_unit ${unit} ${env}; echo "CALLS:$CALLS"`,
      { active: unit },
      { SHOW_TS: past }
    );
    assert.equal(restarts(calls(newer.out)), 1, newer.out);
    assert.match(newer.out, /newer than the running service/);
    const future = new Date(Date.now() + 3600_000).toISOString();
    const older = run(
      `enable_unit ${unit} ${env}; echo "CALLS:$CALLS"`,
      { active: unit },
      { SHOW_TS: future }
    );
    assert.equal(restarts(calls(older.out)), 0, older.out);
  });

  test('a stopped unit is started, and RESTART_UNITS=1 restarts a running one', () => {
    const stopped = run(`enable_unit ${unit}; echo "CALLS:$CALLS"`);
    assert.match(calls(stopped.out), /\|start foo\.service/, stopped.out);
    const forced = run(
      `enable_unit ${unit}; echo "CALLS:$CALLS"`,
      { active: unit },
      { RESTART_UNITS: '1' }
    );
    assert.equal(restarts(calls(forced.out)), 1, forced.out);
  });

  test('a restart is refused while players are online (FORCE=1 goes on)', () => {
    const body = `mark_changed ${path}; enable_unit ${unit}; echo "CALLS:$CALLS"`;
    const refused = run(body, { active: `${unit} foundry.service`, users: 3 });
    assert.notEqual(refused.status, 0, refused.out);
    assert.match(refused.out, /3 player\(s\) are online/);
    assert.equal(restarts(calls(refused.out)), 0);
    const forced = run(body, { active: `${unit} foundry.service`, users: 3 }, { FORCE: '1' });
    assert.equal(forced.status, 0, forced.out);
    assert.equal(restarts(calls(forced.out)), 1, forced.out);
  });
});

describe('require_quiet: players online and active recordings (S2, R8)', () => {
  test('nobody online passes', () => {
    const r = run('require_quiet "the test"; echo PASSED', { active: 'foundry.service', users: 0 });
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /PASSED/);
  });

  // The race: the Assistant GM browser is running and Foundry already counts it, but its "joined world" line is not in
  // the journal yet. Only that shape is retried; a player beyond the GM browsers refuses on the first reading.
  // The counter file lives in a folder the test removes; sleep is stubbed, so the retries are instant.
  const raceActive = 'foundry.service foundry-ai-tool-gm-browser.service';
  const counted = (body, users, env = {}) => {
    const c = join(tmp(), 'reads');
    writeFileSync(c, '');
    const r = run(
      `c="${posix(c)}"; users_online() { echo x >>"$c"; printf '%s' "${users}"; }
daemon_known() { return 0; }
${body}`,
      { active: raceActive },
      { INVOCATION: 'run-2', JOURNAL_ID: 'run-2', ...env }
    );
    return { ...r, reads: readFileSync(c, 'utf8').split('\n').filter(Boolean).length };
  };

  test('a GM browser whose joined line shows up late passes after a retry (the race)', () => {
    // The journal gets the joined line on the third look; before that the browser is active but not joined.
    const r = counted(
      'j=$(mktemp); journalctl() { echo x >>"$j"; if [ "$(wc -l <"$j")" -ge 3 ]; then echo "$JOINED"; fi; }\n' +
        'require_quiet "the test"; rm -f "$j"; echo PASSED',
      1,
      { JOINED: joinedLine }
    );
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /PASSED/);
    assert.match(r.out, /reading again/, 'the retry says that it waits');
    assert.ok(r.reads > 1 && r.reads <= 6, `reads=${r.reads}`);
  });

  test('a silent Docker daemon: no retry loop, the refusal comes on the first reading (PR 1044 L1)', () => {
    const r = counted('daemon_known() { return 1; }; require_quiet "the test"; echo PASSED', 1);
    assert.notEqual(r.status, 0, r.out);
    assert.match(r.out, /1 player\(s\) are online/);
    assert.equal(r.reads, 1);
  });

  test('gm_browsers_pending counts an Assistant GM container that runs but has not joined', () => {
    const waiting = run(
      'live_container() { echo cid-gm; }; gm_container_joined() { return 1; }; gm_browsers_pending'
    );
    assert.equal(waiting.status, 0, waiting.out);
    assert.equal(waiting.out.trim(), '1');
    const joined = run(
      'live_container() { echo cid-gm; }; gm_container_joined() { return 0; }; gm_browsers_pending'
    );
    assert.equal(joined.out.trim(), '0');
    const none = run(
      'live_container() { :; }; gm_container_joined() { return 1; }; gm_browsers_pending'
    );
    assert.equal(none.out.trim(), '0');
  });

  test('a GM browser that never joins still refuses after the retries', () => {
    const r = counted('require_quiet "the test"; echo PASSED', 1);
    assert.notEqual(r.status, 0, r.out);
    assert.match(r.out, /1 player\(s\) are online/);
    assert.equal(r.reads, 6);
  });

  test('a real player beyond the GM browsers refuses on the first reading', () => {
    // 2 users, the GM browser is active but not joined: the excess (2) is more than the one browser that could explain it.
    const r = counted('require_quiet "the test"; echo PASSED', 2);
    assert.notEqual(r.status, 0, r.out);
    assert.match(r.out, /2 player\(s\) are online/);
    assert.equal(r.reads, 1);
  });

  test('an unreadable count refuses at once, without retries', () => {
    const r = counted('require_quiet "the test"; echo PASSED', '?');
    assert.notEqual(r.status, 0, r.out);
    assert.match(r.out, /cannot read who is online/);
    assert.equal(r.reads, 1);
  });

  test('FORCE=1 on the retry path still goes on after the retries', () => {
    const r = counted('require_quiet "the test"; echo PASSED', 1, { FORCE: '1' });
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /PASSED/);
  });

  test('players online refuse, and the message names the count', () => {
    const r = run('require_quiet "the test"; echo PASSED', { active: 'foundry.service', users: 2 });
    assert.notEqual(r.status, 0);
    assert.match(r.out, /2 player\(s\) are online/);
    assert.match(r.out, /FORCE=1/);
    assert.doesNotMatch(r.out, /PASSED/);
  });

  // The Assistant GM user is subtracted only once it has joined in its current run: the journal of the unit's current
  // systemd invocation has "[assistant-gm] joined world" (backlog pi-stage-safety-2, PR #432 L6; PR #446 L5). The
  // Kit GM browser of a kit session is the same program and counts the same way.
  const gmActive = 'foundry.service foundry-ai-tool-gm-browser.service';
  const kitActive = 'foundry.service foundry-ai-tool-kit-gm-browser.service';
  const thisRun = { INVOCATION: 'run-2', JOURNAL_ID: 'run-2' };
  const joinedLine =
    '[assistant-gm] joined world curse-of-strahd as Assistant GM (GM: true, module active: true)';
  const quiet = (users, env, active = gmActive) =>
    run('require_quiet "the test"; echo PASSED', { active, users }, env);

  test('the Assistant GM browser counts as one user once it has joined', () => {
    const env = { ...thisRun, JOURNAL: joinedLine };
    const only = quiet(1, env);
    assert.equal(only.status, 0, only.out);
    const plusPlayer = quiet(2, env);
    assert.notEqual(plusPlayer.status, 0);
    assert.match(plusPlayer.out, /1 player\(s\) are online/);
  });

  test('the Kit GM browser counts the same way, and both together are two users', () => {
    const env = { ...thisRun, JOURNAL: joinedLine };
    assert.equal(quiet(1, env, kitActive).status, 0);
    const both =
      'foundry.service foundry-ai-tool-gm-browser.service foundry-ai-tool-kit-gm-browser.service';
    assert.equal(quiet(2, env, both).status, 0);
    const three = quiet(3, env, both);
    assert.notEqual(three.status, 0);
    assert.match(three.out, /1 player\(s\) are online/);
  });

  test('an Assistant GM that runs but has not joined (no world, login failing) is not subtracted', () => {
    const waiting = quiet(1, {
      ...thisRun,
      JOURNAL: '[assistant-gm] no world is running at http://127.0.0.1:30000; trying again in 30 s',
    });
    assert.notEqual(waiting.status, 0, waiting.out);
    assert.match(waiting.out, /1 player\(s\) are online/);
    const empty = quiet(1, thisRun);
    assert.notEqual(empty.status, 0, empty.out);
  });

  test('a join from an earlier run of the service does not count: only the current invocation does', () => {
    // The browser left the game and systemd started it again (invocation run-2); the line belongs to run-1.
    const r = quiet(1, { INVOCATION: 'run-2', JOURNAL_ID: 'run-1', JOURNAL: joinedLine });
    assert.notEqual(r.status, 0, r.out);
    assert.match(r.out, /1 player\(s\) are online/);
  });

  test('a run whose journal lines carry another invocation id than systemd reports is found by its main PID', () => {
    // Seen on the Pi 2026-11-17: after a quick restart the unit said one id and its lines carried another.
    const r = quiet(1, {
      INVOCATION: 'run-2',
      JOURNAL_ID: 'other-id',
      MAIN_PID: '4242',
      JOURNAL_PID: '4242',
      JOURNAL: joinedLine,
    });
    assert.equal(r.status, 0, r.out);
  });

  test('a PID match does not count a line from another process', () => {
    const r = quiet(1, {
      INVOCATION: 'run-2',
      JOURNAL_ID: 'other-id',
      MAIN_PID: '4242',
      JOURNAL_PID: '9999',
      JOURNAL: joinedLine,
    });
    assert.notEqual(r.status, 0, r.out);
  });

  test('when the invocation id cannot be read the Assistant GM is not subtracted (errs towards refusing)', () => {
    const r = quiet(1, { JOURNAL_ID: 'run-2', JOURNAL: joinedLine });
    assert.notEqual(r.status, 0, r.out);
    assert.match(r.out, /1 player\(s\) are online/);
  });

  test('a service that is stopped is not subtracted even if its journal once said it joined', () => {
    const r = run(
      'require_quiet "the test"; echo PASSED',
      { active: 'foundry.service', users: 1 },
      { ...thisRun, JOURNAL: joinedLine }
    );
    assert.notEqual(r.status, 0, r.out);
  });

  test('an unreadable /api/status refuses unless FORCE=1', () => {
    const refused = run('require_quiet "the test"; echo PASSED', {
      active: 'foundry.service',
      readable: false,
    });
    assert.notEqual(refused.status, 0);
    assert.match(refused.out, /cannot read who is online/);
    const forced = run(
      'require_quiet "the test"; echo PASSED',
      { active: 'foundry.service', readable: false },
      { FORCE: '1' }
    );
    assert.equal(forced.status, 0, forced.out);
    assert.match(forced.out, /FORCE=1: going on/);
  });

  test('a silent Docker daemon while Foundry answers on port 30000: the players are counted anyway (PR 967 L4)', () => {
    const silent = 'daemon_known() { return 1; }\ncontainers_of() { return 1; }\n';
    const refused = run(silent + 'require_quiet "the test"; echo PASSED', { active: '', users: 2 });
    assert.notEqual(refused.status, 0, refused.out);
    assert.match(refused.out, /2 player\(s\) are online/);
    const empty = run(silent + 'require_quiet "the test"; echo PASSED', { active: '', users: 0 });
    assert.equal(empty.status, 0, empty.out);
    // nothing answers on port 30000 and the daemon is silent: nobody to drop
    const none = run(silent + 'require_quiet "the test"; echo PASSED', {
      active: '',
      readable: false,
    });
    assert.equal(none.status, 0, none.out);
  });

  test('a Foundry that is not running has no players to drop', () => {
    const r = run('require_quiet "the test"; echo PASSED', { active: '', readable: false });
    assert.equal(r.status, 0, r.out);
  });

  test('recording_active: a fresh raw/ without session.json is a recording; a finished or old one is not', () => {
    const d = tmp();
    const fresh = join(d, '2026-10-18-2000', 'raw');
    mkdirSync(fresh, { recursive: true });
    writeFileSync(join(fresh, '1-gnu.rec'), 'x');
    const done = join(d, 'done', 'raw');
    mkdirSync(done, { recursive: true });
    writeFileSync(join(done, '1-gnu.rec'), 'x');
    writeFileSync(join(done, 'session.json'), '{}');
    const old = join(d, 'crashed', 'raw');
    mkdirSync(old, { recursive: true });
    writeFileSync(join(old, '1-gnu.rec'), 'x');
    const longAgo = new Date(Date.now() - 3 * 3600 * 1000);
    utimesSync(join(old, '1-gnu.rec'), longAgo, longAgo);
    utimesSync(old, longAgo, longAgo);

    const only = name => {
      const dir = tmp();
      const src = join(d, name);
      // Link-free copy: one session folder per case.
      mkdirSync(join(dir, name, 'raw'), { recursive: true });
      const files = { fresh: '1-gnu.rec', done: '1-gnu.rec', crashed: '1-gnu.rec' };
      writeFileSync(join(dir, name, 'raw', files[name]), 'x');
      if (name === 'done') writeFileSync(join(dir, name, 'raw', 'session.json'), '{}');
      if (name === 'crashed') utimesSync(join(dir, name, 'raw', files[name]), longAgo, longAgo);
      void src;
      return posix(dir);
    };
    const probe = dir => run(`recording_active ${dir} && echo ACTIVE || echo QUIET`).out;
    assert.match(probe(only('fresh')), /ACTIVE/);
    assert.match(probe(only('done')), /QUIET/);
    assert.match(probe(only('crashed')), /QUIET/);
    assert.match(probe(posix(join(d, 'nothing-here'))), /QUIET/);
  });

  test('a long break in a recording still counts while the bot runs since before the session (M2)', () => {
    const mk = () => {
      const d = tmp();
      const raw = join(d, 'night', 'raw');
      mkdirSync(raw, { recursive: true });
      writeFileSync(join(raw, '1-gnu.rec'), 'x');
      const t = new Date(Date.now() - 30 * 60_000); // quiet for 30 minutes
      utimesSync(join(raw, '1-gnu.rec'), t, t);
      utimesSync(raw, t, t);
      return posix(d);
    };
    const bot = 'foundry-ai-tool-discord-bot.service';
    const before = new Date(Date.now() - 3600_000).toISOString(); // the bot started an hour ago, session 30 minutes ago
    const running = run(
      `recording_active ${mk()} && echo ACTIVE || echo QUIET`,
      { active: bot },
      { SHOW_TS: before }
    );
    assert.match(running.out, /ACTIVE/, running.out);
    const after = new Date(Date.now() - 10 * 60_000).toISOString(); // bot restarted after the folder: a crash leftover
    const leftover = run(
      `recording_active ${mk()} && echo ACTIVE || echo QUIET`,
      { active: bot },
      { SHOW_TS: after }
    );
    assert.match(leftover.out, /QUIET/, leftover.out);
    const stopped = run(
      `recording_active ${mk()} && echo ACTIVE || echo QUIET`,
      {},
      { SHOW_TS: before }
    );
    assert.match(stopped.out, /QUIET/, stopped.out);
    // A session the bot converted after a crash (or failed to) is finished, whatever it changed after the start.
    for (const marker of ['convert-report.json', 'convert-failed.json']) {
      const d = mk();
      writeFileSync(join(d, 'night', 'raw', marker), '{}');
      const done = run(
        `recording_active ${d} && echo ACTIVE || echo QUIET`,
        { active: bot },
        { SHOW_TS: before }
      );
      assert.match(done.out, /QUIET/, `${marker}: ${done.out}`);
    }
  });

  test('a running recording refuses a stop or restart, FORCE=1 goes on', () => {
    const d = tmp();
    mkdirSync(join(d, 'night', 'raw'), { recursive: true });
    writeFileSync(join(d, 'night', 'raw', '1-gnu.rec'), 'x');
    // TOOL_DATA/recordings is where the helper looks.
    mkdirSync(join(d, 'recordings'));
    mkdirSync(join(d, 'recordings', 'night', 'raw'), { recursive: true });
    writeFileSync(join(d, 'recordings', 'night', 'raw', '1-gnu.rec'), 'x');
    const body = `TOOL_DATA=${posix(d)}; require_no_recording "stopping the bot"; echo PASSED`;
    const refused = run(body);
    assert.notEqual(refused.status, 0, refused.out);
    assert.match(refused.out, /recording is in progress/);
    const forced = run(body, {}, { FORCE: '1' });
    assert.equal(forced.status, 0, forced.out);
    assert.match(forced.out, /PASSED/);
  });
});

describe('require_recent_snapshot (S4)', () => {
  // `lines` are the stats file's content, in dietpi-backup's format: "2026-10-18_09:46:24  Backup completed".
  const snap = (lines, env = {}) => {
    const d = tmp();
    const dir = join(d, 'dietpi');
    mkdirSync(dir);
    const stats = join(d, 'stats');
    if (lines !== null) writeFileSync(stats, lines);
    return run(
      'require_recent_snapshot; echo PASSED',
      {},
      { DIETPI_DIR: posix(dir), DIETPI_BACKUP_STATS: posix(stats), ...env }
    );
  };
  const day = offsetDays => {
    const t = new Date(Date.now() - offsetDays * 86400_000);
    const p = n => String(n).padStart(2, '0');
    return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`;
  };

  test('a snapshot that completed today passes', () => {
    const r = snap(`${day(0)}_01:25:19  Backup starting\n${day(0)}_01:25:28  Backup completed\n`);
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /snapshot from today/);
  });

  test('yesterday refuses and says how to take one', () => {
    const r = snap(`${day(1)}_01:25:19  Backup starting\n${day(1)}_01:25:28  Backup completed\n`);
    assert.notEqual(r.status, 0);
    assert.match(r.out, /no dietpi-backup snapshot completed today/);
    assert.match(r.out, /dietpi-backup 1/);
  });

  test('a backup that started or was cancelled today does not count (M1)', () => {
    const r = snap(
      `${day(1)}_01:25:28  Backup completed\n${day(0)}_09:00:00  Backup starting\n${day(0)}_09:00:01  Backup cancelled: Insufficient free space\n`
    );
    assert.notEqual(r.status, 0, r.out);
  });

  test('no snapshot at all refuses; only NO_SNAPSHOT=1 goes on, FORCE=1 does not (M3)', () => {
    const none = snap(null);
    assert.notEqual(none.status, 0);
    assert.match(none.out, /no dietpi-backup snapshot completed today/);
    assert.notEqual(snap(null, { FORCE: '1' }).status, 0);
    const skipped = snap(null, { NO_SNAPSHOT: '1' });
    assert.equal(skipped.status, 0, skipped.out);
    assert.match(skipped.out, /NO_SNAPSHOT=1/);
  });

  test('off DietPi (a test container) the check is skipped', () => {
    const r = run(
      'require_recent_snapshot; echo PASSED',
      {},
      { DIETPI_DIR: '/nonexistent-dietpi-dir' }
    );
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /skipped/);
  });
});

describe('warn_dashboard_split (S3)', () => {
  const split = content => {
    const d = tmp();
    if (content !== null) writeFileSync(join(d, 'dashboard-access.env'), content);
    return run(`TOOL_ETC=${posix(d)}; warn_dashboard_split && echo SPLIT_ON || echo SPLIT_OFF`);
  };

  test('warns when the access file is missing or has neither a token nor emails', () => {
    for (const c of [null, 'CF_ACCESS_AUD=abc\n', 'GM_DASHBOARD_TOKEN=\n']) {
      const r = split(c);
      assert.match(r.out, /split is OFF/, r.out);
      assert.match(r.out, /SPLIT_OFF/);
    }
  });

  test('says nothing alarming when a token or emails are set, and never prints them', () => {
    for (const c of ['GM_DASHBOARD_TOKEN=s3cretvalue\n', 'GM_EMAILS=gm@example.com\n']) {
      const r = split(c);
      assert.match(r.out, /SPLIT_ON/, r.out);
      assert.doesNotMatch(r.out, /s3cretvalue|gm@example\.com/);
      assert.doesNotMatch(r.out, /WARNING/);
    }
  });
});

describe('the stages', () => {
  // 29-gamenight-watch is left out on purpose too: DRY_RUN and CHECK need no snapshot, so it checks it after its mode check
  // (scripts/pi/gamenight-watch-stage.test.mjs covers the order and the refusal).
  // 27-bot-status is left out on purpose too: DRY_RUN needs no snapshot, so it checks it right after its PORT check
  // (scripts/pi/bot-status-stage.test.mjs covers the refusal).
  // 18-time-sync is left out on purpose: it checks the snapshot just before its first write, so DRY_RUN and CHECK need none
  // (scripts/pi/time-sync.test.mjs covers the refusal). 20-vault-sync is read-only and asks for a snapshot only with
  // SET_TIMEZONE=1 (scripts/pi/vault-sync.test.mjs). 21-player-vault is read-only in its report mode and asks for the snapshot in
  // every mode that changes something (scripts/pi/player-vault.test.mjs). 31-gm-vault-peers works the same way (report is
  // read-only, ADD and REMOVE ask for the snapshot; scripts/pi/gm-vault-peers.test.mjs).
  const stages = [
    '1-health',
    '2-node',
    '3-foundry',
    '4-tailscale',
    '5-tool',
    '5-check-world',
    '6-backup',
    '7-vault',
    '8-recorder',
    '9-ssh-log',
    '10-space-check',
    '11-world',
    '12-tunnel',
    '13-player-creation',
    '15-ssh-keys-only',
    '16-board-status',
  ];

  test('every stage checks for a snapshot from today right after require_root', () => {
    for (const s of stages) {
      const text = read(`scripts/pi/remote/${s}.sh`);
      assert.match(text, /^require_root\nrequire_recent_snapshot$/m, `${s}.sh`);
    }
  });

  test('stages that stop or restart a service check first', () => {
    const quiet = {
      '3-foundry': 'require_quiet',
      '5-tool': 'require_quiet',
      '5-check-world': 'require_quiet',
      '6-backup': 'require_quiet',
      '7-vault': 'svc_up_or_enable', // containers path; the units path (enable_unit foundry-ai-tool-bridge.service) calls require_quiet before a restart
      '8-recorder': 'require_no_recording',
      '27-bot-status': 'require_quiet',
      '11-world': 'require_quiet',
      '12-tunnel': 'require_quiet',
      '21-player-vault': 'enable_unit "$dashboard_unit"', // enable_unit calls require_quiet before a restart; OFF asks first
      '30-player-connector': 'require_quiet_if_active', // before the first write, when a restart is coming
    };
    for (const [s, fn] of Object.entries(quiet)) {
      assert.ok(read(`scripts/pi/remote/${s}.sh`).includes(fn), `${s}.sh calls ${fn}`);
    }
  });

  test('2-node.sh pins a Node version and swaps instead of emptying /opt/node24', () => {
    const text = read('scripts/pi/remote/2-node.sh');
    assert.match(text, /NODE_VERSION="\$\{NODE_VERSION:-v24\.\d+\.\d+\}"/);
    assert.doesNotMatch(text, /latest-v24/);
    assert.doesNotMatch(text, /rm -rf "\$\{NODE_DIR:\?\}"\/\*/);
    assert.match(text, /mv "\$new" "\$NODE_DIR"/);
  });

  test('3-foundry.sh no longer empties the program folder before the copy', () => {
    const text = read('scripts/pi/remote/3-foundry.sh');
    assert.doesNotMatch(text, /rm -rf "\$\{FOUNDRY_APP:\?\}"\/\*/);
    assert.match(text, /mv "\$new" "\$FOUNDRY_APP"/);
    // The stop in the install flow comes after the check (the rollback in stage3_exit stops it too, and sits above).
    assert.ok(
      text.indexOf('require_quiet') < text.indexOf('foundry_stopped=1\n    svc_stop foundry')
    );
  });

  test('stage 5 posts the deployed release to #changelog, only for a new tag build, never fatally', () => {
    const text = read('scripts/pi/remote/5-tool.sh');
    assert.match(text, /\[ "\$prev_ref" = "\$ref" \] \|\| built_new=1/);
    assert.match(text, /dash_ok=1/);
    assert.match(text, /\[ "\$\{dash_ok:-\}" = 1 \]/);
    assert.match(text, /\[ "\$\{built_new:-\}" = 1 \]/);
    assert.match(text, /announce\.mjs" deploy "\$ref" \|\| true/);
    assert.ok(text.indexOf('announce.mjs" deploy') < text.indexOf('say "stage 5 done'));
  });

  test('stage 5 ends with the read-only stage 33 check as a warning, never fatal', () => {
    const text = read('scripts/pi/remote/5-tool.sh');
    assert.match(text, /CHECK=1 timeout 60 bash -s/);
    assert.match(text, /warn "stage 33 check: /);
    assert.ok(text.indexOf('stage 33 check') < text.indexOf('say "stage 5 done'));
    assert.doesNotMatch(
      text,
      /\/tmp\/stage33-check/,
      'the check output stays in a variable, not a fixed /tmp file'
    );
  });

  // The block itself, run in bash against a stand-in stage 33 (and a lib.sh that only has to exist).
  describe('stage 5 stage 33 check block', () => {
    const text = read('scripts/pi/remote/5-tool.sh');
    const start = text.indexOf('stage33="$app/scripts/pi/remote/33-obsidian-plugin.sh"');
    const end = text.indexOf('say "stage 5 done');
    assert.ok(start > 0 && end > start);
    const block = text.slice(start, end);
    const run = stage33Body => {
      const d = tmp();
      const app = join(d, 'app');
      mkdirSync(join(app, 'scripts', 'pi', 'remote'), { recursive: true });
      writeFileSync(join(app, 'scripts', 'pi', 'remote', 'lib.sh'), '# stand-in\n');
      writeFileSync(join(app, 'scripts', 'pi', 'remote', '33-obsidian-plugin.sh'), stage33Body);
      const script = `ok() { echo "OK: $*"; }\nwarn() { echo "WARN: $*"; }\napp="${posix(app)}"\n${block}\n`;
      const file = join(d, 'block.sh');
      writeFileSync(file, script);
      const r = spawnSync('bash', [posix(file)], { encoding: 'utf8' });
      return `${r.stdout}${r.stderr}`;
    };

    test('a matching plugin is an ok line', () => {
      assert.match(
        run('exit 0\n'),
        /^OK: stage 33 check: the GM vault's Obsidian plugin matches this build/m
      );
    });
    test('the check saying "not in step" tells the operator to run stage 33', () => {
      const out = run('echo "stage 33 check: not in step (run this stage)"; exit 1\n');
      assert.match(
        out,
        /WARN: stage 33 check: the GM vault's Obsidian plugin is not in step with this build: run stage 33 next/
      );
    });
    test('a check that could not run is not reported as "not in step"', () => {
      const out = run('echo "die: the GM vault is missing"; exit 1\n');
      assert.match(out, /WARN: stage 33 check could not run \(exit 1\)/);
      assert.match(out, /die: the GM vault is missing/);
      assert.doesNotMatch(out, /run stage 33 next/);
    });
  });

  test('stage 5 and 12 warn when the dashboard split is off', () => {
    assert.match(read('scripts/pi/remote/5-tool.sh'), /warn_dashboard_split/);
    assert.match(read('scripts/pi/remote/12-tunnel.sh'), /warn_dashboard_split/);
  });

  test('stage 8 keeps the recordings out of dietpi-backup, once', () => {
    const text = read('scripts/pi/remote/8-recorder.sh');
    assert.match(text, /dietpi_filter=\/boot\/dietpi\/\.dietpi-backup_inc_exc/);
    assert.match(text, /exclude_line="- \$rec_dir\/"/);
    assert.match(text, /grep -qxF -- "\$exclude_line"/);
  });

  test('the Syncthing ignore list on the Pi and on the PC drops Obsidian plugins (D-126 q28)', () => {
    const pi = read('scripts/pi/remote/7-vault.sh');
    const pc = read('scripts/pi/setup-syncthing-pc.ps1');
    for (const line of ['.obsidian/plugins', '.obsidian/community-plugins.json']) {
      assert.ok(pi.includes(`\n${line}\n`), `7-vault.sh ignores ${line}`);
      assert.ok(pc.includes(`'${line}'`), `setup-syncthing-pc.ps1 ignores ${line}`);
    }
  });

  test('the token script restarts the bot because its settings file changed', () => {
    const text = read('scripts/pi/remote/set-discord-token.sh');
    assert.match(text, /mark_changed "\$env_file"\nenable_unit "\$unit" "\$env_file"/);
  });

  test('7-vault.sh has no unused bridge_changed / dashboard_changed (PR #432 round 3 L2)', () => {
    const text = read('scripts/pi/remote/7-vault.sh');
    assert.doesNotMatch(text, /bridge_changed|dashboard_changed/);
    assert.match(text, /write_file "\$TOOL_ETC\/bridge\.env" 0640 "\$bridge_env" \|\| true/);
  });
});

// A stage's swap of a program folder (stages 2 and 3) must never leave the folder missing or empty, whichever rename
// fails (PR #432 Opus review L3, L8). The stage text runs after lib.sh in bash, with the things that need a Pi replaced.
describe('the swaps in stages 2 and 3 survive a failing mv', () => {
  const failMv = `
rm() {
  case "$*" in
    *"$FOUNDRY_APP.prev"*) if [ "\${FAIL_RM_PREV:-0}" = 1 ]; then return 1; fi ;;
    *"$FOUNDRY_APP.failed"*) if [ "\${FAIL_RM_FAILED:-0}" = 1 ]; then return 1; fi ;;
  esac
  command rm "$@"
}
mv() {
  if [ "\${FAIL_MV:-0}" = 1 ] && [ "$1" = "$NEW_PATH" ] && [ "$2" = "$TARGET_PATH" ]; then echo "mv: simulated failure" >&2; return 1; fi
  command mv "$@"
}
`;

  describe('stage 2 (Node)', () => {
    const setup = () => {
      const root = tmp();
      mkdirSync(join(root, 'node24', 'bin'), { recursive: true });
      writeFileSync(join(root, 'node24', 'bin', 'node'), '#!/bin/sh\necho v24.20.0\n', {
        mode: 0o755,
      });
      const prelude = `
NODE_DIR=${posix(root)}/node24
NEW_PATH="$NODE_DIR.new"; TARGET_PATH="$NODE_DIR"
require_root() { :; }; require_recent_snapshot() { :; }; require_arm64() { :; }
ln() { :; }
node() { echo v24.21.0; }; npm() { echo 11.0.0; }
sha256sum() { echo "abc123  -"; }
curl() {
  local out=""
  while [ $# -gt 0 ]; do if [ "$1" = -o ]; then out="$2"; shift; fi; shift; done
  if [ -n "$out" ]; then echo x >"$out"; else echo "abc123  node-v24.21.0-linux-arm64.tar.xz"; fi
}
tar() {
  local dir=""
  while [ $# -gt 0 ]; do if [ "$1" = -C ]; then dir="$2"; fi; shift; done
  mkdir -p "$dir/bin"; printf '#!/bin/sh\\necho v24.21.0\\n' >"$dir/bin/node"; chmod +x "$dir/bin/node"
}
${failMv}
`;
      return { root, prelude };
    };
    const stage2 = read('scripts/pi/remote/2-node.sh');
    // As a file, like stage 3, not a `bash -c` string (no command text is built from the paths).
    const go = (fail, root, prelude) => {
      const scriptFile = join(root, 'stage2.sh');
      writeFileSync(scriptFile, `source "${lib}"\nsource "${libStack}"\n${prelude}\n${stage2}`);
      return spawnSync('bash', [posix(scriptFile)], {
        encoding: 'utf8',
        env: { ...process.env, FAIL_MV: fail ? '1' : '0' },
      });
    };
    const version = file => readFileSync(file, 'utf8').match(/v24\.\d+\.\d+/)?.[0];

    test('control: without a failure the new Node is in place and the old one is kept as .prev', () => {
      const { root, prelude } = setup();
      const r = go(false, root, prelude);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.equal(version(join(root, 'node24', 'bin', 'node')), 'v24.21.0');
      assert.equal(version(join(root, 'node24.prev', 'bin', 'node')), 'v24.20.0');
    });

    test('the second rename failing puts the old Node back: /opt/node24 is never missing or empty', () => {
      const { root, prelude } = setup();
      const r = go(true, root, prelude);
      assert.notEqual(r.status, 0, r.stdout + r.stderr);
      assert.match(r.stderr, /the old one is back in place/);
      assert.equal(version(join(root, 'node24', 'bin', 'node')), 'v24.20.0', r.stdout + r.stderr);
      assert.ok(
        !existsSync(join(root, 'node24.prev')),
        'the .prev folder was moved back, not copied'
      );
    });
  });

  describe('stage 3 (Foundry)', () => {
    const stage3 = read('scripts/pi/remote/3-foundry.sh');
    const setup = () => {
      const root = tmp();
      mkdirSync(join(root, 'foundry'));
      writeFileSync(join(root, 'foundry', 'main.js'), 'old');
      writeFileSync(join(root, 'foundryvtt.zip'), 'zip');
      const prelude = `
FOUNDRY_APP=${posix(root)}/foundry; FOUNDRY_ZIP=${posix(root)}/foundryvtt.zip
NEW_PATH="$FOUNDRY_APP.new"; TARGET_PATH="$FOUNDRY_APP"
require_root() { :; }; require_recent_snapshot() { :; }; require_arm64() { :; }
write_file() { return 0; }; chown() { :; }; hostname() { echo pi; }
unzip() { printf new >"$4/main.js"; printf '{"version":"14.999"}' >"$4/package.json"; }
systemctl() {
  printf '|%s' "$*" >>"$CALLS_LOG"
  local u="\${@: -1}"
  case "$1" in
    is-active) case "$ACTIVE" in *" $u "*) return 0 ;; esac; return 1 ;;
    stop) ACTIVE="\${ACTIVE/ $u / }" ;;
    start | restart)
      # A Foundry program that does not start: the new one (its main.js says "new") when FAIL_NEW_START=1.
      if [ "$u" = foundry.service ] && [ "\${FAIL_NEW_START:-0}" = 1 ] && [ "$(cat "$FOUNDRY_APP/main.js")" = new ]; then return 1; fi
      ACTIVE="$ACTIVE$u " ;;
    show) printf '\\n' ;;
  esac
  return 0
}
${failMv}
`;
      return { root, prelude };
    };
    const go = (root, prelude, env) => {
      const nd = nodeDir();
      const script =
        stubs({ active: 'foundry.service', users: 0 }).replace(
          /NODE_DIR=.*\nmkdir.*\n/,
          `NODE_DIR="${nd}"\n`
        ) +
        prelude +
        stage3;
      // The systemctl calls go to a file: the stage may exit (its EXIT trap rolls back) before it could print them.
      const callsLog = join(root, 'calls.log');
      writeFileSync(callsLog, '');
      // As a file, not `bash -c`: the Windows command line ends at about 8,000 characters and cut this script off.
      const scriptFile = join(root, 'stage3.sh');
      writeFileSync(scriptFile, script);
      const r = spawnSync('bash', [posix(scriptFile)], {
        encoding: 'utf8',
        env: { ...process.env, CALLS_LOG: posix(callsLog), ...env },
      });
      return {
        status: r.status,
        out: `${r.stdout}${r.stderr}`,
        calls: readFileSync(callsLog, 'utf8'),
      };
    };

    test('control: without a failure the new program runs, the old one is .prev and the zip is removed', () => {
      const { root, prelude } = setup();
      const r = go(root, prelude, {});
      assert.equal(r.status, 0, r.out);
      assert.equal(readFileSync(join(root, 'foundry', 'main.js'), 'utf8'), 'new');
      assert.equal(readFileSync(join(root, 'foundry.prev', 'main.js'), 'utf8'), 'old');
      assert.ok(
        !existsSync(join(root, 'foundryvtt.zip')),
        'the zip is removed once the new program runs'
      );
    });

    test('FOUNDRY_EXPECT_VERSION refuses a zip of another version before anything stops', () => {
      const { root, prelude } = setup();
      const r = go(root, prelude, { FOUNDRY_EXPECT_VERSION: '14.369' });
      assert.notEqual(r.status, 0, r.out);
      assert.match(
        r.out,
        /holds Foundry 14\.999, not FOUNDRY_EXPECT_VERSION=14\.369\. Nothing was changed/
      );
      assert.equal(readFileSync(join(root, 'foundry', 'main.js'), 'utf8'), 'old');
      assert.ok(existsSync(join(root, 'foundryvtt.zip')));
      assert.doesNotMatch(r.calls, /stop foundry/, 'Foundry was not stopped');
    });

    test('FOUNDRY_EXPECT_VERSION matches the zip by prefix (14.999 and 14.999.0)', () => {
      for (const want of ['14.999', '14.999.0']) {
        const { root, prelude } = setup();
        const r = go(root, prelude, { FOUNDRY_EXPECT_VERSION: want });
        if (want === '14.999') assert.equal(r.status, 0, r.out);
        else
          assert.notEqual(r.status, 0, 'a longer expectation than the zip version does not match');
      }
    });

    test('FOUNDRY_EXPECT_VERSION with no zip compares the installed program: another version refuses, the same passes the check', () => {
      for (const [want, refused] of [
        ['14.369', true],
        ['14.368', false],
      ]) {
        const { root, prelude } = setup();
        rmSync(join(root, 'foundryvtt.zip'));
        writeFileSync(join(root, 'foundry', 'package.json'), '{"version":"14.368.0"}');
        const r = go(root, prelude, { FOUNDRY_EXPECT_VERSION: want });
        if (refused) {
          assert.notEqual(r.status, 0, r.out);
          assert.match(
            r.out,
            /installed Foundry is 14\.368\.0, not FOUNDRY_EXPECT_VERSION=14\.369\. Nothing was changed/
          );
          assert.doesNotMatch(r.calls, /stop foundry/);
        } else {
          assert.match(r.out, /Foundry already installed/, r.out);
        }
      }
    });

    test('the second rename failing puts the old program back and starts Foundry again', () => {
      const { root, prelude } = setup();
      const r = go(root, prelude, { FAIL_MV: '1' });
      assert.notEqual(r.status, 0, r.out);
      assert.match(r.out, /putting the old program back/);
      assert.equal(readFileSync(join(root, 'foundry', 'main.js'), 'utf8'), 'old', r.out);
      assert.ok(!existsSync(join(root, 'foundry.prev')), 'moved back');
      assert.ok(!existsSync(join(root, 'foundry.failed')));
      assert.ok(!existsSync(join(root, 'foundry.new')), 'the staged copy is removed');
      assert.ok(
        existsSync(join(root, 'foundryvtt.zip')),
        'the zip stays so the stage can be run again'
      );
      assert.match(
        r.calls,
        /\|stop foundry\.service.*\|stop foundry\.service\|start foundry\.service$/,
        'stopped for the swap, then Foundry is started again last'
      );
    });

    test('a new program that does not start is replaced by the old one, and Foundry is started again', () => {
      const { root, prelude } = setup();
      const r = go(root, prelude, { FAIL_NEW_START: '1' });
      assert.notEqual(r.status, 0, r.out);
      assert.equal(readFileSync(join(root, 'foundry', 'main.js'), 'utf8'), 'old', r.out);
      assert.ok(!existsSync(join(root, 'foundry.failed')), 'the failed program is removed');
      assert.ok(existsSync(join(root, 'foundryvtt.zip')));
      // stop (the swap), start (the new one, fails), stop (the rollback), start (the old one, works)
      assert.match(r.out, /the old Foundry program is back/);
      assert.match(
        r.calls,
        /\|stop foundry\.service.*\|start foundry\.service\|stop foundry\.service\|start foundry\.service\s*$/
      );
    });

    test('a failing rm inside the rollback does not end it halfway (no set -e in the trap)', () => {
      const { root, prelude } = setup();
      const r = go(root, prelude, { FAIL_MV: '1', FAIL_RM_FAILED: '1' });
      assert.notEqual(r.status, 0, r.out);
      assert.equal(readFileSync(join(root, 'foundry', 'main.js'), 'utf8'), 'old', r.out);
      assert.match(r.calls, /\|start foundry\.service\s*$/, 'Foundry is started again');
    });

    test('.prev that cannot be removed: the running program stays and is not swapped for a half-deleted .prev', () => {
      const { root, prelude } = setup();
      mkdirSync(join(root, 'foundry.prev'));
      writeFileSync(join(root, 'foundry.prev', 'main.js'), 'stale prev');
      const r = go(root, prelude, { FAIL_RM_PREV: '1' });
      assert.notEqual(r.status, 0, r.out);
      assert.equal(readFileSync(join(root, 'foundry', 'main.js'), 'utf8'), 'old', r.out);
      assert.equal(readFileSync(join(root, 'foundry.prev', 'main.js'), 'utf8'), 'stale prev');
      assert.match(r.calls, /\|start foundry\.service\s*$/, 'Foundry is started again');
    });

    test('the zip is kept when Foundry has started but does not answer yet', () => {
      const { root, prelude } = setup();
      const r = go(
        root,
        prelude.replace(
          'write_file() { return 0; }',
          `write_file() { return 0; }; curl() { case "$*" in *api/status*) echo '{"active":true,"users":0}' ;; *) return 22 ;; esac; }`
        ),
        {}
      );
      assert.equal(r.status, 0, r.out);
      assert.match(r.out, /the zip is kept until it answers/);
      assert.ok(existsSync(join(root, 'foundryvtt.zip')));
    });

    test('stage3-stack-scenarios.sh (a cut-over Pi: the foundry container, the shared fake docker)', () => {
      const r = spawnSync(
        'bash',
        [join(repo, 'scripts/pi/container-test/stage3-stack-scenarios.sh')],
        { encoding: 'utf8', env: { ...process.env, REPO: repo }, timeout: 600000 }
      );
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.ok(r.stdout.includes('ALL SCENARIOS OK'), r.stdout);
    });

    test('a failure before Foundry was stopped changes nothing (no rollback, no stop)', () => {
      const { root, prelude } = setup();
      const r = go(root, prelude.replace('unzip() {', 'unzip() { return 9;'), {});
      assert.notEqual(r.status, 0, r.out);
      assert.doesNotMatch(r.out, /putting the old program back/);
      assert.equal(readFileSync(join(root, 'foundry', 'main.js'), 'utf8'), 'old');
      assert.ok(existsSync(join(root, 'foundryvtt.zip')));
    });
  });
});

// The nightly backup (the script 6-backup.sh writes to the Pi) waits for players to leave instead of stopping Foundry
// under them (r37 S7). The script is cut out of the stage and run with fake systemctl, curl, sleep, restic and journalctl.
describe('the nightly backup waits while players are online (r37 S7)', () => {
  const stage6 = read('scripts/pi/remote/6-backup.sh');
  const body = stage6.match(/<<'BACKUP_SCRIPT'\n([\s\S]*?)\nBACKUP_SCRIPT\n/)?.[1];

  // The script dates its marker with `date +%F` and `date -d yesterday +%F`; the test's fake date answers with a fixed
  // calendar day (the 15th, "n days ago" counts back from it), so no test depends on the real clock.
  const dayAgo = n => `2026-03-${String(15 - n).padStart(2, '0')}`;
  // The full id restic's --json summary reports for the snapshot a run makes (64 hex digits).
  const NEW_ID = 'abc12345' + 'f'.repeat(56);

  // users: the number curl reports per look (the list is consumed by each sleep; the last one stays).
  // marker: the text of an existing skip marker ('' is one from an earlier version of the script), or null for none.
  // midnightAfterFirstSleep: the fake clock moves on one day when the first sleep ends (a run that waits past midnight).
  function nightly({
    users = [0],
    active = 'foundry.service',
    env = {},
    curlFails = false,
    marker = null,
    midnightAfterFirstSleep = false,
    docker = 'none', // 'none' (installed, no container of the stack), 'live' (cut over), 'down' (the daemon is silent)
    gmJoined = false, // the Assistant GM container has joined the world
  } = {}) {
    const d = tmp();
    const bin = join(d, 'bin');
    mkdirSync(bin);
    if (marker !== null) {
      mkdirSync(join(d, 'marker'));
      writeFileSync(join(d, 'marker', 'skipped-last-night'), marker);
    }
    const log = join(d, 'calls.log');
    const seq = join(d, 'users.seq');
    writeFileSync(seq, users.join('\n') + '\n');
    writeFileSync(log, '');
    const tool = (name, text) =>
      writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${text}\n`, { mode: 0o755 });
    tool(
      'systemctl',
      `echo "systemctl $*" >>"$LOG"
case "$1" in
  stop) [ "\${RESTART_FAILS:-0}" = 1 ] && touch "$LOG.down" ;;
  start) touch "$LOG.started"; [ "\${RESTART_FAILS:-0}" = 1 ] || rm -f "$LOG.down" ;;
  is-active) [ "\${@: -1}" = foundry.service ] && [ -f "$LOG.down" ] && exit 1
    case " $ACTIVE " in *" \${@: -1} "*) exit 0 ;; esac; exit 1 ;;
  show) case "$*" in *InvocationID*) echo "\${INVOCATION:-}" ;; *MainPID*) echo "\${MAIN_PID:-}" ;; *) echo "\${SHOW_TS:-}" ;; esac ;;
esac
exit 0`
    );
    tool(
      'curl',
      `# CURL_FAILS: the status is unreadable while the players are looked at (before the restart). CRASH_AFTER_START: Foundry
# was started but never answers (the unit is "active", Node died).
if [ "\${CURL_FAILS:-0}" = 1 ] && [ ! -f "$LOG.started" ]; then exit 22; fi
if [ "\${CRASH_AFTER_START:-0}" = 1 ] && [ -f "$LOG.started" ]; then exit 22; fi
# SETUP_AFTER_START: Foundry answers after the restart, but from the setup screen (no world in the status).
if [ "\${SETUP_AFTER_START:-0}" = 1 ] && [ -f "$LOG.started" ]; then echo '{"active":false,"version":"14.368"}'; exit 0; fi
# SWITCHED_AFTER_START: the world was switched by hand during the day, so a different one launches.
if [ "\${SWITCHED_AFTER_START:-0}" = 1 ] && [ -f "$LOG.started" ]; then echo '{"active":true,"world":"another-world","users":0}'; exit 0; fi
echo "{\\"active\\":true,\\"world\\":\\"curse-of-strahd\\",\\"users\\":$(head -n 1 "$SEQ")}"`
    );
    // The fake date: today and yesterday come from two files; the first sleep may move the clock past midnight.
    const days = join(d, 'days');
    mkdirSync(days);
    writeFileSync(join(days, 'today'), dayAgo(0));
    writeFileSync(join(days, 'yesterday'), dayAgo(1));
    if (midnightAfterFirstSleep) {
      writeFileSync(join(days, 'today.next'), `2026-03-16`);
      writeFileSync(join(days, 'yesterday.next'), dayAgo(0));
    }
    tool(
      'date',
      `case "$*" in
  "+%F") cat "$DAYS/today" ;;
  "-d yesterday +%F") if [ "\${FAKE_NO_YESTERDAY:-0}" = 1 ]; then exit 1; fi; cat "$DAYS/yesterday" ;;
  *) exec /usr/bin/date "$@" ;;
esac`
    );
    tool(
      'sleep',
      `echo "sleep $*" >>"$LOG"
for f in today yesterday; do if [ -f "$DAYS/$f.next" ]; then mv "$DAYS/$f.next" "$DAYS/$f"; fi; done
tail -n +2 "$SEQ" >"$SEQ.next"; if [ -s "$SEQ.next" ]; then mv "$SEQ.next" "$SEQ"; else rm -f "$SEQ.next"; fi`
    );
    // RESTIC_RESTARTS=1: Docker restarted during the copy and restart: always brought Foundry back (it runs); 2: it came back and
    // stopped again (a new StartedAt, not running).
    // RESTIC_DAEMON_DIES=1: the Docker daemon stops answering during the copy (docker info and inspect fail afterwards).
    // The repository holds two snapshots of two path sets, oldest first (as restic lists them): an older one of another
    // path set, and the one this run makes, which only the --json summary of "restic backup" names (NEW_SNAPSHOT_ID).
    tool(
      'restic',
      `echo "restic $*" >>"$LOG"
if [ "$1" = backup ]; then
  # RESTIC_EXIT: restic fails (the repository is full, say). RESTIC_REMOVES=1: the container is gone after the copy.
  [ "\${RESTIC_EXIT:-0}" = 0 ] || exit "$RESTIC_EXIT"
  touch "$LOG.copied"
  [ "\${RESTIC_REMOVES:-0}" != 1 ] || touch "$LOG.gone"
  [ -z "\${RESTIC_RESTARTS:-}" ] || { touch "$LOG.restarted"; [ "$RESTIC_RESTARTS" = 1 ] && rm -f "$LOG.cstopped"; }
  [ "\${RESTIC_DAEMON_DIES:-0}" != 1 ] || touch "$LOG.daemondead"
  case "$*" in *--json*) echo '{"message_type":"status","percent_done":0.5}'
    [ "\${NO_SUMMARY:-0}" = 1 ] || echo '{"message_type":"summary","files_new":3,"snapshot_id":"'"$NEW_SNAPSHOT_ID"'"}' ;; esac
fi
if [ "$1" = snapshots ]; then echo '[{"short_id":"old11111","paths":["/srv/other"],"tags":["nightly"]},{"short_id":"abc12345","paths":["/var/lib/foundry"],"tags":["nightly"]}]'; fi
exit 0`
    );
    // pgrep: PGREP_RC 1 (default) = no containerd-shim, 0 = one runs (live-restore), 127 = pgrep cannot run.
    tool('pgrep', 'exit "${PGREP_RC:-1}"');
    // The docker stand-in (always there, so the PC's own docker never decides): DOCKER=none|live|down. In "live" the
    // stack is cut over: containers foundry and gm-browser of project foundry-ai-tool-pi; "docker stop" stops the
    // foundry one (STOP_FAILS=1: it keeps running) and "docker start" brings it back (RESTART_FAILS=1: it does not).
    tool(
      'docker',
      `echo "docker $*" >>"$LOG"
case "$1" in
  info) [ "$DOCKER" != down ] || exit 1; [ ! -f "$LOG.daemondead" ] || exit 1; exit 0 ;;
  ps)
    svc=""; for a in "$@"; do case "$a" in label=com.docker.compose.service=*) svc="\${a#label=com.docker.compose.service=}" ;; esac; done
    [ "$DOCKER" != pserr ] || exit 1
    [ "$DOCKER" = live ] || exit 0
    case "$svc" in
      foundry) [ -f "$LOG.cstopped" ] || echo cid-foundry ;;
      gm-browser) echo cid-gm ;;
      "") echo cid-foundry; echo cid-gm ;;
    esac ;;
  stop) [ "\${STOP_EXIT:-0}" != 1 ] || exit 1; [ "\${STOP_FAILS:-0}" = 1 ] || touch "$LOG.cstopped" ;;
  start) [ "\${START_EXIT:-0}" != 1 ] || exit 1; touch "$LOG.started"; [ "\${RESTART_FAILS:-0}" = 1 ] || rm -f "$LOG.cstopped" ;;
  inspect)
    [ ! -f "$LOG.daemondead" ] || exit 1
    [ ! -f "$LOG.gone" ] || exit 1
    case "$*" in
      *StartedAt*) if [ "\${STARTEDAT_FAILS_BEFORE:-0}" = 1 ] && [ ! -f "$LOG.copied" ]; then exit 1; fi
        if [ "\${STARTEDAT_AFTER:-0}" = 1 ] && [ -f "$LOG.copied" ]; then echo 2099-01-01T00:00:00Z; exit 0; fi
        if [ -f "$LOG.restarted" ]; then echo 2026-11-11T04:30:00Z; else echo 2026-11-11T04:00:00Z; fi ;;
      *) if [ -f "$LOG.cstopped" ]; then echo false; else echo true; fi ;;
    esac ;;
  logs) [ "\${GM_JOINED:-0}" != 1 ] || echo "[assistant-gm] joined world curse-of-strahd" ;;
esac
exit 0`
    );
    // JOURNAL is the log of the run with invocation id JOURNAL_ID; any other run has nothing.
    tool(
      'journalctl',
      'case "$*" in *"_SYSTEMD_INVOCATION_ID=${JOURNAL_ID:-none}"*) printf "%s\\n" "${JOURNAL:-}" ;; "-b "*"_PID=${JOURNAL_PID:-none} "*) printf "%s\\n" "${JOURNAL:-}" ;; esac'
    );
    const script = join(d, 'foundry-backup.sh');
    writeFileSync(script, body, { mode: 0o755 });
    const r = spawnSync('bash', ['-c', 'export PATH="$BIN:$PATH"; exec bash "$SCRIPT"'], {
      encoding: 'utf8',
      env: {
        ...process.env,
        // On PATH a drive letter's colon would split the entry: C:\x becomes /c/x (Git bash), unchanged on Linux.
        BIN: posix(bin).replace(/^([A-Za-z]):/, (_, drive) => `/${drive.toLowerCase()}`),
        SCRIPT: posix(script),
        LOG: posix(log),
        SEQ: posix(seq),
        DAYS: posix(days),
        ACTIVE: active,
        DOCKER: docker,
        GM_JOINED: gmJoined ? '1' : '0',
        NEW_SNAPSHOT_ID: NEW_ID,
        CURL_FAILS: curlFails ? '1' : '0',
        FOUNDRY_BACKUP_SYSTEMD_DIR: posix(d),
        FOUNDRY_BACKUP_SKIP_MARKER: posix(join(d, 'marker', 'skipped-last-night')),
        ...env,
      },
    });
    const calls = readFileSync(log, 'utf8');
    return {
      status: r.status,
      out: `${r.stdout}${r.stderr}`,
      calls,
      sleeps: (calls.match(/^sleep /gm) || []).length,
      marker: existsSync(join(d, 'marker', 'skipped-last-night')),
      markerText: existsSync(join(d, 'marker', 'skipped-last-night'))
        ? readFileSync(join(d, 'marker', 'skipped-last-night'), 'utf8').trim()
        : null,
    };
  }

  test('the script was found in the stage', () => {
    assert.ok(
      body && body.includes('restic backup'),
      'could not cut the nightly script out of 6-backup.sh'
    );
  });

  // The nightly script is a stand-alone file, so it keeps its own copy of lib.sh's shim_state. Its two lines that decide
  // "no container" (pgrep missing is "cannot tell", pgrep exit 1 is the only "none") must read the same in both.
  test('the shim check of the nightly script and of lib.sh read the same (the two copies are tied)', () => {
    const lib = read('scripts/pi/remote/lib.sh');
    const shimFn = lib.match(/shim_state\(\) \{\n([\s\S]*?)\n\}/)?.[1];
    assert.ok(shimFn, 'could not cut shim_state out of lib.sh');
    for (const line of [
      'command -v pgrep >/dev/null 2>&1',
      'pgrep -f containerd-shim >/dev/null 2>&1',
    ]) {
      assert.ok(shimFn.includes(line), `lib.sh shim_state lost: ${line}`);
      assert.ok(body.includes(line), `the nightly script lost: ${line}`);
    }
  });

  test('nobody online: Foundry stops at once and the backup runs', () => {
    const r = nightly({ users: [0] });
    assert.equal(r.status, 0, r.out);
    assert.equal(r.sleeps, 0);
    assert.match(r.calls, /systemctl stop foundry\.service/);
    assert.match(r.calls, /restic backup/);
  });

  test('players online: it does not stop Foundry, waits 30 minutes and tries again until they are gone', () => {
    const r = nightly({ users: [3, 1, 0] });
    assert.equal(r.status, 0, r.out);
    assert.equal(r.sleeps, 2, r.calls);
    assert.match(r.calls, /sleep 1800/);
    assert.match(
      r.out,
      /3 player\(s\) online in Foundry: not stopping it for the backup; trying again in 30 minutes \(1 of 6\)/
    );
    assert.ok(
      r.calls.indexOf('sleep') < r.calls.indexOf('systemctl stop foundry.service'),
      'the stop comes after the waiting'
    );
  });

  test('players still there after six waits: the night is skipped with an ERROR, Foundry never stopped, no backup, a marker is left', () => {
    const r = nightly({ users: [2] });
    assert.notEqual(r.status, 0, r.out);
    assert.equal(r.sleeps, 6, r.calls);
    assert.match(r.out, /ERROR: backup skipped for tonight: 2 player\(s\) were still online/);
    assert.doesNotMatch(r.calls, /systemctl stop foundry\.service/);
    assert.doesNotMatch(r.calls, /restic/);
    assert.ok(r.marker, 'the skipped night is recorded');
    assert.equal(r.markerText, dayAgo(0), 'the marker holds the date of the skipped night');
  });

  test('never two skipped nights in a row: with a marker dated yesterday it backs up anyway after the waits, and the marker goes', () => {
    const r = nightly({ users: [2], marker: dayAgo(1) });
    assert.equal(r.status, 0, r.out);
    assert.equal(r.sleeps, 6, r.calls);
    assert.match(r.out, /last night's backup was skipped too: backing up anyway/);
    assert.match(r.calls, /systemctl stop foundry\.service/);
    assert.match(r.calls, /restic backup/);
    assert.ok(!r.marker, 'a finished backup removes the marker');
  });

  test('a marker dated today (a manual run or a stage 6 rerun the evening after a skip) never stops Foundry under players', () => {
    const r = nightly({ users: [2], marker: dayAgo(0) });
    assert.notEqual(r.status, 0, r.out);
    assert.equal(r.sleeps, 6, r.calls);
    assert.match(r.out, /ERROR: backup skipped for tonight/);
    assert.doesNotMatch(r.out, /backing up anyway/);
    assert.doesNotMatch(r.calls, /systemctl stop foundry\.service/);
    assert.doesNotMatch(r.calls, /restic/);
    assert.equal(r.markerText, dayAgo(0));
  });

  test('a run that starts the evening after a skip and waits past midnight still counts its start day as today', () => {
    const r = nightly({ users: [2], marker: dayAgo(0), midnightAfterFirstSleep: true });
    assert.notEqual(r.status, 0, r.out);
    assert.equal(r.sleeps, 6, r.calls);
    assert.doesNotMatch(r.out, /backing up anyway/);
    assert.doesNotMatch(r.calls, /systemctl stop foundry\.service/);
    assert.doesNotMatch(r.calls, /restic/);
    assert.equal(r.markerText, dayAgo(0), 'dated with the day the run started');
  });

  test('no way to work out yesterday: a warning, and a skipped night does not force the next one', () => {
    const r = nightly({ users: [2], marker: dayAgo(1), env: { FAKE_NO_YESTERDAY: '1' } });
    assert.notEqual(r.status, 0, r.out);
    assert.match(r.out, /WARNING: could not work out yesterday's date/);
    assert.doesNotMatch(r.calls, /systemctl stop foundry\.service/);
  });

  test('an older marker (a night in between had no skip) is a fresh skip: no backup anyway, the marker is re-dated', () => {
    const r = nightly({ users: [2], marker: dayAgo(3) });
    assert.notEqual(r.status, 0, r.out);
    assert.doesNotMatch(r.calls, /systemctl stop foundry\.service/);
    assert.doesNotMatch(r.calls, /restic/);
    assert.equal(r.markerText, dayAgo(0));
  });

  test('an empty marker from the earlier version of the script is not trusted either', () => {
    const r = nightly({ users: [2], marker: '' });
    assert.notEqual(r.status, 0, r.out);
    assert.doesNotMatch(r.calls, /systemctl stop foundry\.service/);
    assert.equal(r.markerText, dayAgo(0));
  });

  test('a backup that leaves Foundry down fails with an ERROR line after waiting for it', () => {
    const r = nightly({
      users: [0],
      env: { RESTART_FAILS: '1', FOUNDRY_BACKUP_ACTIVE_WAIT_TRIES: '3' },
    });
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /ERROR: the backup is done, but foundry\.service is not active/);
    assert.equal(r.sleeps, 3);
    assert.match(r.calls, /restic backup/);
    assert.doesNotMatch(r.calls, /restic forget/);
  });

  // After the cutover (stage 24) Foundry is the container "foundry" of project foundry-ai-tool-pi and foundry.service is off:
  // the backup stops and starts the container, and copies the worlds only while it is stopped (pi-compose-cutover).
  describe('on a cut-over Pi (the stack runs as containers)', () => {
    const cut = (o = {}) => nightly({ docker: 'live', active: '', ...o });
    const at = (calls, re) => calls.search(re);

    test('nobody online: the container is stopped, the worlds are copied, the container is started, systemd is left alone', () => {
      const r = cut({ users: [0] });
      assert.equal(r.status, 0, r.out);
      assert.match(r.out, /stopping the foundry container for the backup/);
      assert.ok(at(r.calls, /docker stop/) >= 0);
      assert.ok(
        at(r.calls, /docker stop/) < at(r.calls, /restic backup/),
        'stopped before the copy'
      );
      assert.ok(
        at(r.calls, /restic backup/) < at(r.calls, /docker start/),
        'started after the copy'
      );
      assert.doesNotMatch(r.calls, /systemctl (stop|start) foundry\.service/);
      assert.match(r.calls, /restic forget/);
    });

    test('players online: it waits like the unit does and does not stop the container; the Assistant GM container is not a player', () => {
      const wait = cut({ users: [3, 0] });
      assert.equal(wait.status, 0, wait.out);
      assert.equal(wait.sleeps, 1, wait.calls);
      assert.ok(at(wait.calls, /sleep 1800/) < at(wait.calls, /docker stop/));
      const gm = cut({ users: [1], gmJoined: true });
      assert.equal(gm.status, 0, gm.out);
      assert.equal(gm.sleeps, 0, gm.calls);
      assert.match(gm.calls, /docker stop/);
    });

    test('a container that is still running after docker stop: no copy, an ERROR, and the start still follows', () => {
      const r = cut({ users: [0], env: { STOP_FAILS: '1' } });
      assert.equal(r.status, 1, r.out);
      assert.match(r.out, /still running after docker stop/);
      assert.doesNotMatch(r.calls, /restic/);
      assert.match(r.calls, /docker start/);
    });

    test('a container that does not come back fails the night, naming docker', () => {
      const r = cut({
        users: [0],
        env: { RESTART_FAILS: '1', FOUNDRY_BACKUP_ACTIVE_WAIT_TRIES: '3' },
      });
      assert.equal(r.status, 1, r.out);
      assert.match(r.out, /the foundry container is not running, not answering/);
      assert.match(r.out, /docker start cid-foundry/);
      assert.doesNotMatch(r.calls, /restic forget/);
    });

    test('a docker stop that exits non-zero: no copy, status 1, and the start still follows', () => {
      const r = cut({ users: [0], env: { STOP_EXIT: '1' } });
      assert.equal(r.status, 1, r.out);
      assert.doesNotMatch(r.calls, /restic/);
      assert.match(r.calls, /docker start/);
    });

    test('a docker start that exits non-zero: a warning, and the night fails because Foundry is not up', () => {
      const r = cut({
        users: [0],
        env: { START_EXIT: '1', FOUNDRY_BACKUP_ACTIVE_WAIT_TRIES: '3' },
      });
      assert.equal(r.status, 1, r.out);
      assert.match(r.out, /WARNING: could not start the foundry container/);
      assert.doesNotMatch(r.calls, /restic forget/);
    });

    test('Docker restarted during the copy and restart: always brought Foundry back: the torn snapshot fails the night (PR 967 round 2 L2)', () => {
      const r = cut({ users: [0], env: { RESTIC_RESTARTS: '1' } });
      assert.equal(r.status, 1, r.out);
      assert.match(r.out, /started again while the worlds were being copied/);
      assert.match(r.out, /torn snapshot abc12345 was removed/);
      // This run's own snapshot (from the --json summary), not the oldest one the repository lists first.
      assert.match(r.calls, new RegExp(`restic forget ${NEW_ID}\\n`));
      assert.doesNotMatch(r.calls, /restic forget old11111/);
      assert.doesNotMatch(r.calls, /restic snapshots/);
      assert.doesNotMatch(r.calls, /restic forget --keep/);
    });

    test('the container came back and stopped again during the copy (new StartedAt): also a failed night', () => {
      const r = cut({ users: [0], env: { RESTIC_RESTARTS: '2' } });
      assert.equal(r.status, 1, r.out);
      assert.match(r.out, /started again while the worlds were being copied/);
      assert.match(r.calls, new RegExp(`restic forget ${NEW_ID}\\n`));
    });

    test('a torn copy with no snapshot id in the summary forgets nothing and says so', () => {
      const r = cut({ users: [0], env: { RESTIC_RESTARTS: '1', NO_SUMMARY: '1' } });
      assert.equal(r.status, 1, r.out);
      assert.match(r.out, /torn snapshot could not be removed/);
      assert.doesNotMatch(r.calls, /restic forget/);
    });

    test('the Docker daemon stops answering during the copy: the night fails and the snapshot is not forgotten', () => {
      const r = cut({ users: [0], env: { RESTIC_DAEMON_DIES: '1' } });
      assert.equal(r.status, 1, r.out);
      assert.match(r.out, /Docker daemon did not answer after the copy/);
      assert.match(r.out, /snapshot abc12345 was kept/);
      assert.doesNotMatch(r.calls, /restic forget/);
    });

    test('restic fails: the night fails, nothing is forgotten and the container is started again (PR 1013 L3)', () => {
      const r = cut({ users: [0], env: { RESTIC_EXIT: '1' } });
      assert.notEqual(r.status, 0, r.out);
      assert.doesNotMatch(r.calls, /restic forget/);
      assert.match(r.calls, /docker start/);
    });

    test('the container is gone after the copy while the daemon answers: said so, not called a silent daemon (PR 1013 L1)', () => {
      const r = cut({ users: [0], env: { RESTIC_REMOVES: '1' } });
      assert.equal(r.status, 1, r.out);
      assert.match(r.out, /the foundry container is gone after the copy/);
      assert.doesNotMatch(r.out, /Docker daemon did not answer after the copy/);
      assert.doesNotMatch(r.calls, /restic forget/);
    });

    test('an unreadable StartedAt before the copy does not force the torn branch (PR 1013 L2)', () => {
      const r = cut({ users: [0], env: { STARTEDAT_FAILS_BEFORE: '1' } });
      assert.equal(r.status, 0, r.out);
      assert.doesNotMatch(r.out, /started again while the worlds/);
    });

    test('an unreadable StartedAt before the copy and a start after the copy began: torn, the snapshot is dropped', () => {
      const r = cut({ users: [0], env: { STARTEDAT_FAILS_BEFORE: '1', STARTEDAT_AFTER: '1' } });
      assert.equal(r.status, 1, r.out);
      assert.match(r.out, /started again while the worlds/);
      assert.match(r.calls, /restic forget/);
    });

    test("restic's summary line reaches the journal (PR 1013 L5)", () => {
      const r = cut({ users: [0] });
      assert.match(r.out, /"message_type":"summary"/);
    });

    test('docker_off: daemon silent, docker disabled, no foundry.service: the backup goes on (nothing can be writing)', () => {
      const r = nightly({ docker: 'down', active: '', users: [0] });
      assert.equal(r.status, 0, r.out);
      assert.match(r.calls, /restic backup/);
      assert.doesNotMatch(r.calls, /docker stop/);
    });

    test('docker_off with a containerd-shim left (live-restore): an unknown state, nothing is copied', () => {
      const r = nightly({ docker: 'down', active: '', users: [0], env: { PGREP_RC: '0' } });
      assert.equal(r.status, 1, r.out);
      assert.match(r.out, /Docker daemon does not answer/);
      assert.doesNotMatch(r.calls, /restic/);
    });

    test('docker_off with a pgrep that cannot run (exit 127) is not "no container": nothing is copied', () => {
      const r = nightly({ docker: 'down', active: '', users: [0], env: { PGREP_RC: '127' } });
      assert.equal(r.status, 1, r.out);
      assert.doesNotMatch(r.calls, /restic/);
    });

    test('docker info answers but docker ps fails: an unknown state, nothing is stopped or copied', () => {
      const r = nightly({ docker: 'pserr', users: [0] });
      assert.equal(r.status, 1, r.out);
      assert.match(r.out, /docker ps failed/);
      assert.doesNotMatch(r.calls, /restic|systemctl stop|docker stop/);
    });

    test('a silent Docker daemon and no running foundry.service is an unknown state: nothing is stopped or copied', () => {
      // docker.service is active (systemd will bring the daemon back), foundry.service is not.
      const r = nightly({ docker: 'down', active: 'docker.service', users: [0] });
      assert.equal(r.status, 1, r.out);
      assert.match(r.out, /ERROR: backup failed: the Docker daemon does not answer/);
      assert.doesNotMatch(r.calls, /restic|systemctl stop|docker stop/);
    });

    test('a silent Docker daemon while foundry.service runs: the unit is backed up as before, with a warning', () => {
      const r = nightly({ docker: 'down', users: [0] });
      assert.equal(r.status, 0, r.out);
      assert.match(r.out, /Docker daemon does not answer, but foundry\.service runs/);
      assert.match(r.calls, /systemctl stop foundry\.service/);
    });

    test('a Pi with Docker installed and no container of the stack backs up the unit exactly as before', () => {
      const r = nightly({ docker: 'none', users: [0] });
      assert.equal(r.status, 0, r.out);
      assert.match(r.calls, /systemctl stop foundry\.service/);
      assert.doesNotMatch(r.calls, /docker stop|docker start/);
    });
  });

  test('a Foundry that is active but never answers (crashed on boot, Type=simple) fails the night', () => {
    const r = nightly({
      users: [0],
      env: { CRASH_AFTER_START: '1', FOUNDRY_BACKUP_ACTIVE_WAIT_TRIES: '3' },
    });
    assert.equal(r.status, 1, r.out);
    assert.match(
      r.out,
      /ERROR: the backup is done, but foundry\.service is not active, not answering, or not back on a world/
    );
    assert.equal(r.sleeps, 3);
    assert.doesNotMatch(r.calls, /restic forget/);
  });

  test('a Foundry that answers from the setup screen (its world did not open) fails the night', () => {
    const r = nightly({
      users: [0],
      env: { SETUP_AFTER_START: '1', FOUNDRY_BACKUP_ACTIVE_WAIT_TRIES: '3' },
    });
    assert.equal(r.status, 1, r.out);
    assert.match(
      r.out,
      /ERROR: the backup is done, but foundry\.service is not active, not answering, or not back on a world/
    );
    assert.equal(r.sleeps, 3);
    assert.doesNotMatch(r.calls, /restic forget/);
  });

  test('a world switched by hand during the day does not fail the night', () => {
    const r = nightly({
      users: [0],
      env: { SWITCHED_AFTER_START: '1', FOUNDRY_BACKUP_ACTIVE_WAIT_TRIES: '3' },
    });
    assert.equal(r.status, 0, r.out);
    assert.equal(r.sleeps, 0);
  });

  test('a backup after which Foundry is active again succeeds without waiting', () => {
    const r = nightly({ users: [0] });
    assert.equal(r.status, 0, r.out);
    assert.equal(r.sleeps, 0);
    assert.match(r.calls, /restic forget/);
  });

  test('a backup that finds nobody online also removes an old marker', () => {
    const r = nightly({ users: [0], marker: dayAgo(1) });
    assert.equal(r.status, 0, r.out);
    assert.ok(!r.marker);
  });

  test('FOUNDRY_BACKUP_ANYWAY=1 (the stage with FORCE=1) skips the waiting', () => {
    const r = nightly({ users: [4], env: { FOUNDRY_BACKUP_ANYWAY: '1' } });
    assert.equal(r.status, 0, r.out);
    assert.equal(r.sleeps, 0);
    assert.match(r.calls, /systemctl stop foundry\.service/);
  });

  test('an unreadable /api/status is looked at three times a minute apart, then does not hold the backup back (warns)', () => {
    const r = nightly({ curlFails: true });
    assert.equal(r.status, 0, r.out);
    assert.equal(r.sleeps, 2);
    assert.match(r.calls, /sleep 60/);
    assert.match(r.out, /could not read who is online in Foundry \(1 of 2 looks\)/);
    assert.match(r.out, /WARNING: could not read who is online in Foundry; backing up anyway/);
    assert.match(r.calls, /restic backup/);
  });

  test('Foundry not running: nobody to wait for, the backup runs as it is', () => {
    const r = nightly({ users: [5], active: '' });
    assert.equal(r.status, 0, r.out);
    assert.equal(r.sleeps, 0);
    assert.doesNotMatch(r.calls, /systemctl stop/);
    assert.match(r.calls, /restic backup/);
  });

  test('the Assistant GM and the Kit GM are not players once they have joined, and are before', () => {
    const joinedLine =
      '[assistant-gm] joined world w as Assistant GM (GM: true, module active: true)';
    const thisRun = { INVOCATION: 'run-2', JOURNAL_ID: 'run-2' };
    for (const unit of [
      'foundry-ai-tool-gm-browser.service',
      'foundry-ai-tool-kit-gm-browser.service',
    ]) {
      const active = `foundry.service ${unit}`;
      const joined = nightly({ users: [1], active, env: { ...thisRun, JOURNAL: joinedLine } });
      assert.equal(joined.status, 0, joined.out);
      assert.equal(joined.sleeps, 0, unit);
      const waiting = nightly({
        users: [1],
        active,
        env: {
          ...thisRun,
          JOURNAL: '[assistant-gm] no world is running',
          FOUNDRY_BACKUP_MAX_WAITS: '1',
        },
      });
      assert.notEqual(waiting.status, 0, waiting.out);
      assert.equal(waiting.sleeps, 1);
      // A join that belongs to an earlier run of the service (it left the game and was started again) does not count.
      const earlier = nightly({
        users: [1],
        active,
        env: {
          INVOCATION: 'run-2',
          JOURNAL_ID: 'run-1',
          JOURNAL: joinedLine,
          FOUNDRY_BACKUP_MAX_WAITS: '1',
        },
      });
      assert.notEqual(earlier.status, 0, earlier.out);
      // The invocation id the journal carries differs from systemd's (seen 2026-11-17): the main PID finds the join.
      const byPid = nightly({
        users: [1],
        active,
        env: {
          INVOCATION: 'run-2',
          JOURNAL_ID: 'other-id',
          MAIN_PID: '4242',
          JOURNAL_PID: '4242',
          JOURNAL: joinedLine,
        },
      });
      assert.equal(byPid.status, 0, byPid.out);
      assert.equal(byPid.sleeps, 0, unit);
    }
  });

  test('browser_joined is the same in lib.sh and the nightly backup script, and the PID lookup is scoped to this boot', () => {
    const body = rel => /browser_joined\(\) \{\n[\s\S]*?\n\}\n/.exec(read(rel))?.[0];
    assert.ok(body('scripts/pi/remote/lib.sh'));
    assert.equal(body('scripts/pi/remote/6-backup.sh'), body('scripts/pi/remote/lib.sh'));
    assert.match(
      body('scripts/pi/remote/lib.sh'),
      /journalctl -b "_PID=\$pid" "_SYSTEMD_UNIT=\$unit"/
    );
  });

  test('the service allows for the waiting, and the stage runs the first backup without it under FORCE=1', () => {
    assert.match(stage6, /TimeoutStartSec=5h/);
    assert.match(
      stage6,
      /if \[ "\$FORCE" = 1 \]; then[\s\S]*?FOUNDRY_BACKUP_ANYWAY=1 "\$backup_script"/
    );
  });
});

// set-tunnel-token.sh, set-dashboard-access.sh and set-discord-token.sh restart a service after writing a settings file:
// they refuse (before asking for anything) while players are online or a recording runs, and FORCE=1 goes on.
describe('the helper scripts the user runs check players and recordings first', () => {
  const scripts = {
    'set-tunnel-token.sh': { unit: 'foundry-ai-tool-cloudflared.service', reached: /is missing/ },
    'set-dashboard-access.sh': { unit: 'foundry-ai-tool-dashboard.service', reached: /is missing/ },
    'set-discord-token.sh': {
      unit: 'foundry-ai-tool-discord-bot.service',
      reached: /is missing: run stage 8/,
    },
  };

  // lib.sh is copied next to the script (as the user does with scp) with the Pi replaced at its end: no root, a fake
  // systemctl/curl/sleep, and every path the scripts use under one temp folder.
  function helper(name, { active = '', users = 0, recording = false, env = {} } = {}) {
    const d = tmp();
    mkdirSync(join(d, 'etc'));
    const rec = join(d, 'data', 'recordings', 'night', 'raw');
    if (recording) {
      mkdirSync(rec, { recursive: true });
      writeFileSync(join(rec, '1-gnu.rec'), 'x');
    }
    const nd = nodeDir();
    const real = read('scripts/pi/remote/lib.sh');
    writeFileSync(
      join(d, 'lib.sh'),
      `${real}
TOOL_ETC=${posix(d)}/etc; TOOL_DATA=${posix(d)}/data; NODE_DIR=${nd}
require_root() { :; }
have_systemd() { return 0; }
sleep() { :; }
journalctl() { :; }
cftunnel_mode() { CFTUNNEL_MODE=unit; }  # no Docker here: the unit path is what these checks exercise (set-tunnel-token-stack-scenarios.sh covers the container)
systemctl() {
  case "$1" in
    is-active) case " $ACTIVE " in *" \${@: -1} "*) return 0 ;; esac; return 1 ;;
    show) echo "" ;;
  esac
  return 0
}
curl() { echo '{"active":true,"users":'"$USERS"'}'; }
`
    );
    writeFileSync(join(d, 'lib-stack.sh'), read('scripts/pi/remote/lib-stack.sh'));
    let text = read(`scripts/pi/remote/${name}`);
    const args = [];
    if (name === 'set-discord-token.sh') {
      // The ps1 sends lib.sh, lib-stack.sh, the values and this file in one stream; here they are sourced the same way.
      text = `. "${posix(join(d, 'lib.sh'))}"\n. "${posix(join(d, 'lib-stack.sh'))}"\nTOKEN_IN=${'A'.repeat(60)}\nGUILD_IN=\n${text}`;
    }
    writeFileSync(join(d, name), text);
    const r = spawnSync('bash', [posix(join(d, name)), ...args], {
      encoding: 'utf8',
      input: '',
      env: { ...process.env, ACTIVE: active, USERS: String(users), ...env },
    });
    return { status: r.status, out: `${r.stdout}${r.stderr}` };
  }

  for (const [name, { unit, reached }] of Object.entries(scripts)) {
    describe(name, () => {
      const running = `foundry.service ${unit}`;

      test('players online: refuses before asking for anything', () => {
        const r = helper(name, { active: running, users: 2 });
        assert.notEqual(r.status, 0, r.out);
        assert.match(r.out, /2 player\(s\) are online/);
        assert.match(r.out, /FORCE=1/);
        assert.doesNotMatch(r.out, /Paste the token|Tunnel token|The settings|the settings file/);
      });

      test('a recording running refuses too', () => {
        const r = helper(name, { active: unit, recording: true });
        assert.notEqual(r.status, 0, r.out);
        assert.match(r.out, /recording is in progress/);
      });

      test('FORCE=1 goes on with a warning (it then stops at the first missing file of the test folder)', () => {
        const r = helper(name, { active: running, users: 2, env: { FORCE: '1' } });
        assert.match(r.out, /2 player\(s\) are online in Foundry: .*\(FORCE=1: going on\)/);
        assert.match(r.out, reached);
      });

      test('nobody online passes the check', () => {
        const r = helper(name, { active: running, users: 0 });
        assert.doesNotMatch(r.out, /player\(s\) are online/);
        assert.match(r.out, reached);
      });

      test('a service that is not running is just started later: no check, even with players online', () => {
        const r = helper(name, { active: 'foundry.service', users: 3 });
        assert.doesNotMatch(r.out, /player\(s\) are online/);
        assert.match(r.out, reached);
      });
    });
  }

  test('the two stand-alone scripts source lib.sh from beside them and say so when it is missing', () => {
    for (const name of ['set-tunnel-token.sh', 'set-dashboard-access.sh']) {
      const d = tmp();
      writeFileSync(join(d, name), read(`scripts/pi/remote/${name}`));
      const r = spawnSync('bash', [posix(join(d, name))], { encoding: 'utf8', input: '' });
      assert.notEqual(r.status, 0);
      assert.match(
        `${r.stdout}${r.stderr}`,
        /lib\.sh is missing: copy lib\.sh next to this script/
      );
    }
  });
});

// set-discord-token.ps1 -Force passes FORCE=1 to the Pi in front of bash (PowerShell 7; a fake ssh records its arguments).
const hasPwsh = (() => {
  const p = spawnSync('pwsh', ['-NoProfile', '-Command', '$PSVersionTable.PSVersion.Major'], {
    encoding: 'utf8',
  });
  return p.status === 0 && Number(String(p.stdout).trim()) >= 7;
})();
describe(
  'set-discord-token.ps1 passes FORCE through',
  { skip: !hasPwsh && 'PowerShell 7 is not available' },
  () => {
    const ps1 = join(repo, 'scripts', 'pi', 'set-discord-token.ps1');

    function runPs1(extra = '') {
      const d = tmp();
      const log = join(d, 'ssh.log');
      const stdinFile = join(d, 'stdin.txt');
      const fake = join(d, 'fake-ssh.ps1');
      // The fake ssh records its arguments and what arrived on stdin (the script text), then reports success.
      writeFileSync(
        fake,
        `Add-Content -Path $env:FAKE_SSH_LOG -Value ($args -join ' | ')\n$input | Out-String | Set-Content -Path $env:FAKE_SSH_STDIN\nexit 0\n`
      );
      const token = 'A'.repeat(60);
      // Read-Host would wait for a console: a function of the same name stands in (a command lookup finds functions first).
      const command = `function Read-Host { param([string]$Prompt, [switch]$AsSecureString) if ($AsSecureString) { ConvertTo-SecureString '${token}' -AsPlainText -Force } else { '' } }; & '${ps1}' -Ssh '${fake}' ${extra}; exit $LASTEXITCODE`;
      const r = spawnSync('pwsh', ['-NoProfile', '-Command', command], {
        encoding: 'utf8',
        env: { ...process.env, FAKE_SSH_LOG: log, FAKE_SSH_STDIN: stdinFile },
      });
      return {
        status: r.status,
        out: `${r.stdout}${r.stderr}`,
        calls: existsSync(log) ? readFileSync(log, 'utf8').trim() : '',
        stdin: existsSync(stdinFile) ? readFileSync(stdinFile, 'utf8') : '',
        token,
      };
    }

    test('-Force puts FORCE=1 in front of bash on the ssh line, and the token stays off it', () => {
      const r = runPs1('-Force');
      assert.equal(r.status, 0, r.out);
      assert.equal(r.calls, 'foundry-pi | FORCE=1 bash -s -- no-log');
      assert.ok(!r.calls.includes(r.token) && !r.out.includes(r.token));
      assert.ok(r.stdin.includes(`TOKEN_IN='${r.token}'`), 'the token travels on stdin');
    });

    test('without -Force the command is the plain one', () => {
      const r = runPs1();
      assert.equal(r.status, 0, r.out);
      assert.equal(r.calls, 'foundry-pi | bash -s -- no-log');
    });
  }
);
