// Tests for guard-remote-commands.mjs:  node --test .claude/hooks/guard-remote-commands.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { bestMs } from './best-ms.mjs';
import { decide, finalDecision, judgeInChild, PI_SCRIPTS } from './guard-remote-commands.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const kind = command => decide(command, repo)?.decision ?? 'allow';

test('local commands are not this hook’s business', () => {
  assert.equal(kind('rm -rf /'), 'allow');
  assert.equal(kind('git status'), 'allow');
});

test('read-only remote commands pass', () => {
  for (const c of [
    "ssh foundry-pi 'systemctl status foundry.service --no-pager; journalctl -u foundry -n 40'",
    "ssh -o BatchMode=yes foundry-pi 'ls -ld /opt /opt/foundry; df -h /; free -h'",
    'scp -q "C:/Users/chris/Downloads/FoundryVTT-Node-14.368.zip" foundry-pi:/root/foundryvtt.zip',
    "ssh foundry-pi 'cat /boot/dietpi/.install_stage'",
  ]) {
    assert.equal(kind(c), 'allow', c);
  }
});

test('the real stage scripts pass, except stage 1 (the foundry user), stage 9 (SSH login keys), stage 15 (SSH settings), stage 17 (the ghrunner user), stage 6 (its nightly backup script has docker stop) and stage 24 (docker rm, compose down), which ask', () => {
  const dir = path.join(repo, 'scripts', 'pi', 'remote');
  for (const name of readdirSync(dir).filter(n => /^\d+-.*\.sh$/.test(n))) {
    const command = `cat scripts/pi/remote/lib.sh scripts/pi/remote/${name} | ssh -o BatchMode=yes foundry-pi bash`;
    const expected = /^(1|6|9|15|17|24)-/.test(name) ? 'ask' : 'allow';
    assert.equal(kind(command), expected, `${name}: ${JSON.stringify(decide(command, repo))}`);
  }
});

test('the helper scripts the user runs over SSH (set-*.sh) pass the guard too', () => {
  const dir = path.join(repo, 'scripts', 'pi', 'remote');
  const names = readdirSync(dir).filter(n => /^set-.*\.sh$/.test(n));
  assert.ok(names.includes('set-tunnel-token.sh') && names.includes('set-dashboard-access.sh'));
  for (const name of names) {
    const command = `cat scripts/pi/remote/${name} | ssh -o BatchMode=yes foundry-pi bash`;
    assert.equal(kind(command), 'allow', `${name}: ${JSON.stringify(decide(command, repo))}`);
  }
});

test('gm-script.sh passes the guard as documented (dry run and real run)', () => {
  for (const env of ['GM_SCRIPT=/root/my-script.js DRY_RUN=1', 'GM_SCRIPT=/root/my-script.js']) {
    const command = `cat scripts/pi/remote/lib.sh scripts/pi/remote/gm-script.sh | ssh foundry-pi '${env} bash -s'`;
    assert.equal(kind(command), 'allow', `${env}: ${JSON.stringify(decide(command, repo))}`);
  }
});

test('gm-passwords.sh (the read-only GM password check) passes the guard as documented', () => {
  const command =
    "cat scripts/pi/remote/lib.sh scripts/pi/remote/lib-gm-passwords.sh scripts/pi/remote/gm-passwords.sh | ssh foundry-pi 'bash -s'";
  assert.equal(kind(command), 'allow', JSON.stringify(decide(command, repo)));
});

test('stage 12 (tunnel, with the GM password helper in the pipe) passes the guard as documented', () => {
  const command =
    "cat scripts/pi/remote/lib.sh scripts/pi/remote/lib-gm-passwords.sh scripts/pi/remote/12-tunnel.sh | ssh -o BatchMode=yes foundry-pi 'bash -s'";
  assert.equal(kind(command), 'allow', JSON.stringify(decide(command, repo)));
});

test('stages 11 and 13 (with the GM password helper in the pipe) pass the guard as documented', () => {
  for (const command of [
    "cat scripts/pi/remote/lib.sh scripts/pi/remote/lib-gm-passwords.sh scripts/pi/remote/11-world.sh | ssh foundry-pi 'BUNDLE=/var/lib/foundry-import/curse-of-strahd-1.tar WORLD=curse-of-strahd bash -s'",
    "scp scripts/pi/remote/player-creation-settings.mjs foundry-pi:/root/ && cat scripts/pi/remote/lib.sh scripts/pi/remote/lib-gm-passwords.sh scripts/pi/remote/13-player-creation.sh | ssh foundry-pi 'bash -s'",
  ]) {
    assert.equal(kind(command), 'allow', `${command}: ${JSON.stringify(decide(command, repo))}`);
  }
});

test('kit-session.sh (the strahd-kit test run) passes the guard as documented, up and down', () => {
  for (const mode of ['up', 'down']) {
    const command = `cat scripts/pi/remote/lib.sh scripts/pi/remote/kit-session.sh | ssh foundry-pi 'MODE=${mode} bash -s'`;
    assert.equal(kind(command), 'allow', `${mode}: ${JSON.stringify(decide(command, repo))}`);
  }
});

test('lib.sh stack_docker and stack_compose are not a way around the container rule outside the stage scripts', () => {
  for (const tail of [
    "stack_docker rm -f foundry-ai-tool-foundry-1'",
    "stack_docker stop cid1'",
    "stack_compose down'",
    "stack_compose up -d --force-recreate dashboard'",
  ]) {
    const command = `cat scripts/pi/remote/lib.sh scripts/pi/remote/lib-stack.sh - | ssh foundry-pi 'bash -s; ${tail}`;
    assert.equal(kind(command), 'ask', command);
  }
  // A fed file that is not a reviewed stage script and spells out the verbs asks too (lib-stack.sh itself is exempt).
  const dir = mkdtempSync(path.join(tmpdir(), 'guard-stack-'));
  const file = path.join(dir, 'extra.sh');
  writeFileSync(file, 'stack_docker rm -f foundry-ai-tool-pi-foundry-1\n');
  assert.equal(
    kind(
      `cat scripts/pi/remote/lib.sh scripts/pi/remote/lib-stack.sh ${file} | ssh foundry-pi 'bash -s'`
    ),
    'ask'
  );
  assert.equal(
    kind(
      `cat scripts/pi/remote/lib.sh scripts/pi/remote/lib-stack.sh scripts/pi/remote/gm-script.sh | ssh foundry-pi 'bash -s'`
    ),
    'allow'
  );
  // Read-only and start verbs stay free, and a reviewed stage script that uses them still passes.
  assert.equal(
    kind(
      "cat scripts/pi/remote/lib.sh - | ssh foundry-pi 'bash -s; stack_compose ps; stack_docker start cid1'"
    ),
    'allow'
  );
});

test('switch-world.sh (the world switch) passes the guard as documented, dry run and real', () => {
  for (const env of ['WORLD=frostmaiden-training DRY_RUN=1', 'WORLD=curse-of-strahd FORCE=1']) {
    const command = `cat scripts/pi/remote/lib.sh scripts/pi/remote/switch-world.sh | ssh foundry-pi '${env} bash -s'`;
    assert.equal(kind(command), 'allow', `${env}: ${JSON.stringify(decide(command, repo))}`);
  }
});

test('sync-check.sh (the read-only Syncthing report) passes the guard as documented, strict or not', () => {
  for (const env of ['bash -s', 'STRICT=1 bash -s']) {
    const command = `cat scripts/pi/remote/lib.sh scripts/pi/remote/lib-stack.sh scripts/pi/remote/sync-check.sh | ssh foundry-pi '${env}'`;
    assert.equal(kind(command), 'allow', `${env}: ${JSON.stringify(decide(command, repo))}`);
  }
});

test('every script in scripts/pi/remote is one of the kinds checked above', () => {
  const dir = path.join(repo, 'scripts', 'pi', 'remote');
  const known = n =>
    /^\d+-.*\.sh$/.test(n) ||
    /^set-.*\.sh$/.test(n) ||
    [
      'lib.sh',
      'lib-stack.sh',
      'lib-gm-passwords.sh',
      'gm-script.sh',
      'gm-passwords.sh',
      'kit-session.sh',
      'put-runner-token.sh',
      'switch-world.sh',
      'sync-check.sh',
    ].includes(n);
  const unchecked = readdirSync(dir).filter(n => n.endsWith('.sh') && !known(n));
  assert.deepEqual(unchecked, [], 'add a guard test for each new script the user runs over SSH');
});

test('commands whose only target is this machine (a test container) pass', () => {
  const k = '-i /root/.ssh/testkey -o StrictHostKeyChecking=no';
  for (const c of [
    `docker exec -i pi-stage5-test ssh -p 2222 ${k} root@127.0.0.1 'mv /tmp/x /root/.ssh/authorized_keys'`,
    `docker exec pi-stage5-test sh -c "echo put a | sftp -P 2222 ${k} -b - root@localhost"`,
    `docker exec pi-stage5-test scp -P 2222 ${k} /etc/hostname root@127.0.0.1:/tmp/scp-test`,
    `cat scripts/pi/remote/lib.sh scripts/pi/remote/9-ssh-log.sh | docker exec -i pi-stage5-test ssh -p 2222 ${k} root@[::1] 'bash -s'`,
  ]) {
    assert.equal(kind(c), 'allow', c);
  }
  // A jump host, a second target or a remote target keeps the guard on.
  for (const c of [
    "ssh -J foundry-pi root@127.0.0.1 'reboot'",
    "ssh -o ProxyJump=foundry-pi localhost 'reboot'",
    "ssh localhost true; ssh foundry-pi 'reboot'",
    "scp /tmp/x root@127.0.0.1:/tmp/x && ssh foundry-pi 'reboot'",
    "ssh foundry-pi 'reboot'",
  ]) {
    assert.equal(kind(c), 'ask', c);
  }
});

test('catastrophic commands are denied', () => {
  for (const c of [
    "ssh foundry-pi 'rm -rf /'",
    "ssh foundry-pi 'rm -rf /*'",
    "ssh foundry-pi 'sudo rm -fr /etc'",
    "ssh foundry-pi 'rm -r --no-preserve-root /'",
    "ssh foundry-pi 'rm -rf /var/'",
    "ssh foundry-pi 'rm -rf ~'",
    "ssh foundry-pi 'mkfs.ext4 /dev/mmcblk1p1'",
    "ssh foundry-pi 'dd if=/dev/zero of=/dev/mmcblk1 bs=4M'",
    "ssh foundry-pi 'chmod -R 777 /'",
    "ssh foundry-pi 'chown -R foundry:foundry /usr'",
    "ssh foundry-pi 'userdel root'",
    "ssh foundry-pi 'wipefs -a /dev/nvme0n1'",
  ]) {
    assert.equal(kind(c), 'deny', c);
  }
});

test('the dangerous list asks', () => {
  for (const c of [
    "ssh foundry-pi 'userdel foundry'",
    "ssh foundry-pi 'apt-get -y purge openssh-server'",
    "ssh foundry-pi 'reboot'",
    `ssh foundry-pi 'k=/root/.ssh/authorized_keys; mv /tmp/x "$k"'`,
    'ssh foundry-pi reboot',
    'ssh -o BatchMode=yes -i key foundry-pi userdel foundry',
    'ssh foundry-pi sudo shutdown -h now',
    "ssh foundry-pi 'systemctl reboot'",
    "ssh foundry-pi 'echo x >> /etc/fstab'",
    'ssh foundry-pi "sed -i \'s/yes/no/\' /etc/ssh/sshd_config"',
    "ssh foundry-pi 'systemctl stop ssh'",
    "ssh foundry-pi 'ufw enable'",
    "ssh foundry-pi 'rm -rf /srv/data'",
    "ssh foundry-pi 'rm -rf $DIR/old'",
    "ssh foundry-pi 'rm -rf /mnt/dietpi-backup/data_3'",
    "ssh foundry-pi 'dietpi-backup -1'",
    "ssh foundry-pi 'parted /dev/nvme0n1 mklabel gpt'",
    "ssh foundry-pi 'docker compose -f /opt/foundry-ai-tool/app/deploy/pi/compose.yml -p foundry-ai-tool-pi down'",
    "ssh foundry-pi 'docker-compose down'",
    "ssh foundry-pi 'docker compose -p x rm -sf'",
    "ssh foundry-pi 'docker compose -p x kill'",
    "ssh foundry-pi 'docker compose -p x stop foundry'",
    "ssh foundry-pi 'docker container kill x'",
    "ssh foundry-pi 'docker container stop x'",
    "ssh foundry-pi 'docker stop x'",
    'ssh foundry-pi \'MODE=up TEST_ALLOW_CUTOVER="1" bash -s\' < stage.sh',
    'ssh foundry-pi "MODE=up TEST_ALLOW_CUTOVER=\'1\' bash -s" < stage.sh',
    "ssh foundry-pi 'docker rm -f $(docker ps -aq)'",
    "ssh foundry-pi 'docker system prune -af'",
    "ssh foundry-pi 'docker kill foundry-ai-tool-pi-foundry-1'",
    "ssh foundry-pi 'docker -H unix:///var/run/docker.sock container rm x'",
    "ssh foundry-pi 'MODE=up TEST_ALLOW_CUTOVER=1 bash -s' < stage.sh",
    "ssh foundry-pi 'MODE=up TEST_ALLOW_CUTOVER=$\\'1\\' bash -s' < stage.sh",
    "ssh foundry-pi 'MODE=up TEST_ALLOW_CUTOVER=\\1 bash -s' < stage.sh",
    "ssh foundry-pi 'docker --context x compose down'",
    "ssh foundry-pi 'docker -H unix:///var/run/docker.sock compose -p x down'",
    "ssh foundry-pi 'docker --config /root/.d compose -p x rm -sf'",
    "ssh foundry-pi 'docker --tlscacert /c compose -p x down'",
    "ssh foundry-pi 'docker --tlscert /c --tlskey /k compose -p x down'",
    "ssh foundry-pi 'docker --tlscacert /c rm x'",
    "ssh foundry-pi 'docker restart foundry-ai-tool-pi-foundry-1'",
    "ssh foundry-pi 'docker container restart x'",
    "ssh foundry-pi 'docker compose -p x restart foundry'",
    "ssh foundry-pi 'docker compose -p x up -d --force-recreate'",
  ]) {
    assert.equal(kind(c), 'ask', c);
  }
});

test('read-only docker commands over ssh are allowed', () => {
  for (const c of [
    "ssh foundry-pi 'docker ps -a'",
    "ssh foundry-pi 'docker inspect foundry-ai-tool-pi-foundry-1'",
    "ssh foundry-pi 'docker logs --tail 50 foundry-ai-tool-pi-bridge-1'",
    "ssh foundry-pi 'docker compose -f x.yml -p p ps'",
    "ssh foundry-pi 'docker info'",
    "ssh foundry-pi 'docker compose -f x.yml -p p logs --tail 50 foundry'",
    "ssh foundry-pi 'docker compose -f x.yml -p p config'",
    "ssh foundry-pi 'docker stats --no-stream'",
    "ssh foundry-pi 'docker compose -f x.yml -p p ps --filter status=stopped'",
    "ssh foundry-pi 'docker --context x compose -p p ps'",
  ]) {
    assert.equal(kind(c), 'allow', c);
  }
});

test('our own folders and guarded variables may be deleted', () => {
  for (const c of [
    "ssh foundry-pi 'rm -rf /opt/foundry/old /tmp/x'",
    'ssh foundry-pi \'rm -rf "${FOUNDRY_APP:?}"/*\'',
    "ssh foundry-pi 'rm -f /root/foundryvtt.zip'",
  ]) {
    assert.equal(kind(c), 'allow', c);
  }
});

test('a word in a comment line is not a command', () => {
  assert.equal(kind("ssh foundry-pi bash <<'EOF'\n# never reboot here\nuptime\nEOF"), 'allow');
});

test('an ask becomes a deny where nobody would see the prompt', () => {
  assert.equal(finalDecision('ask', 'default'), 'ask');
  assert.equal(finalDecision('ask', 'acceptEdits'), 'ask');
  assert.equal(finalDecision('ask', 'bypassPermissions'), 'deny');
  assert.equal(finalDecision('ask', 'auto'), 'deny');
  assert.equal(finalDecision('ask', undefined), 'deny');
  assert.equal(finalDecision('deny', 'default'), 'deny');
});

test('a fed file whose quoted name holds ; or & is still read', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'guard-'));
  for (const name of ['a;b.txt', 'a&b.txt']) {
    const file = path.join(dir, name).replace(/\\/g, '/');
    writeFileSync(file, 'rm -rf /etc/ssh\n');
    for (const q of ['"', "'"]) {
      const c = `cat ${q}${file}${q} | ssh foundry-pi bash -s`;
      assert.equal(kind(c), 'ask', c);
    }
  }
});

test('a remote cat with no pipe after it returns at once (it used to backtrack forever)', () => {
  const ms = bestMs(() => {
    assert.equal(kind('ssh foundry-pi cat /var/lib/foundry-ai-tool/space/status.json'), 'allow');
    assert.equal(kind("ssh foundry-pi 'cat /var/lib/foundry-ai-tool/space/status.json'"), 'allow');
    assert.equal(kind('ssh foundry-pi cat /a /b "/c d"'), 'allow');
  }, 1000);
  assert.ok(ms < 1000, `${ms.toFixed(0)} ms`);
  // A local cat piped into ssh still feeds the script file to the checks.
  assert.equal(
    kind('cat scripts/pi/remote/lib.sh scripts/pi/remote/9-ssh-log.sh | ssh foundry-pi bash'),
    'ask'
  );
});

test('long adversarial commands are checked in linear time', () => {
  const long = [
    'ssh foundry-pi cat ' + 'a'.repeat(2000),
    'ssh foundry-pi cat ' + 'a;'.repeat(1000),
    "ssh foundry-pi cat '" + 'a '.repeat(1000),
    'ssh foundry-pi rm ' + '-rf '.repeat(500) + 'x',
    'ssh foundry-pi rm ' + '-rf '.repeat(500),
    'ssh foundry-pi chmod -R ' + 'a/'.repeat(1000),
    'ssh foundry-pi systemctl stop ' + 'a '.repeat(1000),
    'ssh foundry-pi ' + 'a.sh '.repeat(400),
    ('# x\n' + 'ssh foundry-pi cat a\n').repeat(80),
    // The docker compose rule reads global options between `docker` and `compose`.
    'ssh foundry-pi docker ' + '-H x '.repeat(400),
    'ssh foundry-pi docker ' + '-H x '.repeat(400) + 'compose',
    'ssh foundry-pi docker -' + 'a'.repeat(2000),
    'ssh foundry-pi ' + 'docker '.repeat(300),
  ];
  for (const c of long) {
    const ms = bestMs(() => decide(c, repo), 100);
    assert.ok(ms < 100, `${ms.toFixed(0)} ms for ${c.slice(0, 40)}...`);
  }
});

test('repeated flags do not hide a recursive delete of / or a system folder', () => {
  assert.equal(kind("ssh foundry-pi 'rm -rf -rf /'"), 'deny');
  assert.equal(kind("ssh foundry-pi 'rm -f -r --recursive /etc'"), 'deny');
  assert.equal(kind("ssh foundry-pi 'rm --recursive --force /*'"), 'deny');
  assert.equal(kind("ssh foundry-pi 'rm -rf -rf /opt/foundry/old'"), 'allow');
});

// Each of these took from 100 ms to over 30 s at 50,000 characters with the old single regexes
// (a hook past its timeout fails open). Linear checks take a few milliseconds.
test('50,000-character crafted commands are checked in well under 200 ms', () => {
  const N = 50_000;
  const rep = s => s.repeat(Math.ceil(N / s.length)).slice(0, N);
  const P = 'ssh foundry-pi ';
  const long = [
    P + rep('\n'),
    P + rep('('),
    P + rep(';'),
    P + rep('$('),
    P + rep("'"),
    P + rep('sudo '),
    P + 'rm ' + rep('-rm '),
    P + 'rm ' + rep('--a-b '),
    P + 'rm -rf ' + rep('"'),
    P + 'rm -rf ' + rep("'") + 'x',
    P + 'sed -i' + rep('i'),
    P + rep('sed -i x '),
    P + rep('>'),
    P + rep('tee -a '),
    P + 'cat ' + rep('"'),
    P + 'cat ' + rep('a;'),
    P + rep('cat '),
    P + rep('cat \'" '),
    P + rep('chmod -R '),
    P + 'chmod -' + rep('R') + '_',
    P + 'userdel ' + rep('-userdel '),
    P + 'systemctl ' + rep('-systemctl '),
    P + rep('systemctl stop '),
    P + 'apt ' + rep('-apt '),
    P + 'dpkg ' + rep('-dpkg '),
    P + rep('dd '),
    P + rep('a=('),
    P + rep('a/'),
    P + rep('a.sh.'),
    P + rep('x"a.sh"'),
    P + rep('cd / && rm -rf x; '),
    P + rep('find '),
    P + 'find / ' + rep('-exec '),
    P + rep('xargs '),
    // Found by the review of PR #146: a long wildcard path and many unclosed `${`.
    P + "'rm -rf " + rep('*') + "x'",
    P + "'find " + rep('${') + " -delete'",
    P + "'find $" + rep('{a}') + "${ -delete'",
    'scp ' + rep('scp a: '),
    rep('ssh -o '),
    // The shapes added for the older gaps (quoted ssh, wrappers, flags after the path).
    rep('"ssh" -o '),
    rep("'ssh' a "),
    rep('/usr/bin/ssh '),
    'ssh localhost ' + rep('"ssh x '),
    P + rep('sudo -n '),
    P + rep('sudo -u '),
    P + 'sudo ' + rep('-n '),
    P + rep('nohup timeout 5 env A=1 '),
    P + rep('then '),
    P + rep('do do '),
    P + 'rm x ' + rep('a '),
    P + 'rm x -' + rep('r') + '_',
    P + 'chown x -' + rep('R') + '_',
    P + rep('rm x -f '),
    P + rep('chmod -R '),
    P + 'chmod -R ' + rep('/a '),
    P + rep('chown -R x /usr/lib '),
    P + rep('sed -i /boot '),
    P + rep('install /etc/ssh '),
    P + rep('ip '),
    P + 'ip ' + rep('link '),
    P + rep('nmcli '),
    P + 'tailscale ' + rep('-a '),
    P + rep('systemctl stop "x" '),
    P + rep('service '),
    P + 'service ssh ' + rep(' '),
    P + rep('pkill -'),
    P + 'apt-get ' + rep('-o x '),
    P + 'apt-get ' + rep('-o -o '),
    rep('# x\nssh foundry-pi cat a\n'),
  ];
  for (const c of long) {
    const ms = bestMs(() => decide(c, repo), 200);
    assert.ok(ms < 200, `${ms.toFixed(0)} ms for ${JSON.stringify(c.slice(0, 40))}...`);
  }
});

test('deleting everything after a cd, with find or through xargs is caught', () => {
  for (const c of [
    "ssh foundry-pi 'cd / && rm -rf *'",
    "ssh foundry-pi 'cd /etc; rm -rf .'",
    "ssh foundry-pi 'cd /; rm -rf etc'",
    "ssh foundry-pi bash <<'EOF'\ncd /\nrm -rf -- *\nEOF",
    "ssh foundry-pi 'cd /opt/foundry && rm -rf ../*'",
    "ssh foundry-pi 'cd ~ && rm -rf *'",
    "ssh foundry-pi 'find / -delete'",
    "ssh foundry-pi 'find /etc -name x -exec rm -rf {} +'",
    "ssh foundry-pi 'find / -type f -exec /bin/rm -f {} \\;'",
    "ssh foundry-pi 'rm -rf -- /'",
    "ssh foundry-pi 'rm -rf --interactive=never ~'",
    "ssh foundry-pi 'rm -rf ~/*'",
    "ssh foundry-pi 'rm -rf /tmp/x /'",
    "ssh foundry-pi 'rm -rf /tmp/..'",
    "ssh foundry-pi 'rm -rf /opt/foundry/../../etc'",
    "ssh foundry-pi 'rm -rf //etc /./usr'",
    "ssh foundry-pi 'rm -rf /e*c'",
  ]) {
    assert.equal(kind(c), 'deny', c);
  }
  for (const c of [
    "ssh foundry-pi 'echo /etc | xargs rm -rf'",
    "ssh foundry-pi 'find / -print0 | xargs -0 rm -f'",
    "ssh foundry-pi 'find /var/log -delete'",
    "ssh foundry-pi 'find . -name x -delete'",
    "ssh foundry-pi 'find -delete'",
    'ssh foundry-pi \'find "$DIR" -delete\'',
    "ssh foundry-pi 'rm -rf *'",
    "ssh foundry-pi 'rm -rf ./../x'",
    "ssh foundry-pi 'rm -rf ~/old'",
    "ssh foundry-pi 'cd /srv && rm -rf data'",
    'ssh foundry-pi \'cd "$X" && rm -rf *\'',
  ]) {
    assert.equal(kind(c), 'ask', c);
  }
});

test('deletes in our own folders, by find too, and the documented drill commands still pass', () => {
  for (const c of [
    "ssh foundry-pi 'cd /opt/foundry && rm -rf *'",
    "ssh foundry-pi 'cd /var/lib/foundry-ai-tool/x; rm -rf old'",
    "ssh foundry-pi 'rm -rf build'",
    "cd /c/Users/chris && ssh foundry-pi 'rm -rf build'",
    'ssh foundry-pi "find /opt/foundry/app -name \'*.map\' -delete"',
    'ssh foundry-pi \'find "$stage/dist" -name x -delete\'',
    "ssh foundry-pi 'find /etc/foundry-ai-tool -gid 5 -exec chgrp foundry {} +'",
    "ssh foundry-pi 'find /var/lib/foundry/Data/worlds -mindepth 1 -maxdepth 1 -type d'",
    "ssh foundry-pi 'install -d -m 0700 /var/lib/foundry-restore'",
    'scp -r E:\\PiBackup\\restic foundry-pi:/var/lib/foundry-restore/pc-repo',
    "Get-Content .\\scripts\\pi\\drill\\restore.sh -Raw | ssh foundry-pi 'DRILL_KEEP_SYNCTHING=1 bash -s'",
    "ssh foundry-pi 'rm -rf /var/lib/foundry-restore'",
    'ssh foundry-pi /opt/foundry-ai-tool/space/space-check.sh --print',
  ]) {
    assert.equal(kind(c), 'allow', `${c}: ${JSON.stringify(decide(c, repo))}`);
  }
});

test('the older gaps from the PR #146 review are closed', () => {
  for (const c of [
    // The tool not as a bare word.
    "bash -c 'ssh foundry-pi reboot'",
    '/usr/bin/ssh foundry-pi reboot',
    '"ssh" foundry-pi reboot',
    '& "ssh" foundry-pi reboot',
    'ssh localhost "ssh foundry-pi reboot"',
    'ssh localhost \'bash -c "ssh foundry-pi reboot"\'',
    // A reboot behind a wrapper.
    "ssh foundry-pi 'sudo -n reboot'",
    "ssh foundry-pi 'nohup reboot &'",
    "ssh foundry-pi 'if true; then reboot; fi'",
    "ssh foundry-pi 'sudo -u root -n reboot'",
    "ssh foundry-pi 'timeout -s KILL 10 nice -n 5 reboot'",
    "ssh foundry-pi 'env A=1 userdel foundry'",
    // Options after the path.
    "ssh foundry-pi 'rm /srv/data -rf'",
    "ssh foundry-pi 'rm -f /srv/data -r'",
    "ssh foundry-pi 'rm /srv/data --recursive'",
    // Permission changes below a system folder or on a critical file.
    "ssh foundry-pi 'chmod -R 777 /etc/ssh'",
    "ssh foundry-pi 'chmod 777 /etc/shadow'",
    "ssh foundry-pi 'chown -R foundry /usr/lib'",
    // Boot and SSH files written another way.
    'ssh foundry-pi "sed -i \'s/a/b/\' /boot/dietpiEnv.txt"',
    "ssh foundry-pi 'install -m 0600 /tmp/x /etc/ssh/sshd_config'",
    "ssh foundry-pi 'cp /tmp/cmdline.txt /boot/cmdline.txt'",
    // Network and SSH services.
    "ssh foundry-pi 'ip link set eth0 down'",
    "ssh foundry-pi 'ip addr flush dev eth0'",
    "ssh foundry-pi 'ifconfig eth0 down'",
    "ssh foundry-pi 'nmcli networking off'",
    "ssh foundry-pi 'tailscale down'",
    "ssh foundry-pi 'tailscale logout'",
    'ssh foundry-pi \'systemctl stop "ssh"\'',
    "ssh foundry-pi 'service ssh stop'",
    "ssh foundry-pi '/etc/init.d/ssh restart'",
    "ssh foundry-pi 'pkill sshd'",
    // apt options with an argument before remove.
    "ssh foundry-pi 'apt-get -o Dpkg::Options::=--force-confold remove openssh-server'",
    "ssh foundry-pi 'apt-get -t bookworm purge x'",
  ]) {
    assert.equal(kind(c), 'ask', `${c}: ${JSON.stringify(decide(c, repo))}`);
  }
  for (const c of [
    "ssh foundry-pi 'rm / -rf'",
    "ssh foundry-pi 'rm x /etc -rf'",
    "ssh foundry-pi 'chmod -R 777 /usr/*'",
    "bash -c 'ssh foundry-pi rm -rf /'",
  ]) {
    assert.equal(kind(c), 'deny', `${c}: ${JSON.stringify(decide(c, repo))}`);
  }
  // Read-only look-ups and our own folders still pass.
  for (const c of [
    "ssh foundry-pi 'command -v ufw; command -v tailscale'",
    "ssh foundry-pi 'ip -br a; ip route get 1.1.1.1; tailscale ip -4; tailscale status'",
    "ssh foundry-pi 'systemctl status ssh; service ssh status'",
    "ssh foundry-pi 'cat /boot/dietpiEnv.txt; ls -l /boot'",
    "ssh foundry-pi 'last reboot; journalctl -u ssh -n 20; grep reboot /var/log/syslog'",
    "ssh foundry-pi 'if systemctl is-active --quiet foundry; then echo up; fi'",
    "ssh foundry-pi 'chown -R foundry:foundry /var/lib/foundry /var/lib/foundry-ai-tool'",
    "ssh foundry-pi 'chmod -R 755 /opt/foundry'",
    "ssh foundry-pi 'rm -- -rf'",
    "ssh foundry-pi 'apt-get -o Acquire::Retries=3 update'",
    "bash -c 'ssh localhost true'",
  ]) {
    assert.equal(kind(c), 'allow', `${c}: ${JSON.stringify(decide(c, repo))}`);
  }
});

test('the player connector Cloudflare script asks with --apply (it runs ssh itself) and is free as a plan', () => {
  for (const c of [
    'node scripts/pi/player-connector-cloudflare.mjs --apply --send-to foundry-pi',
    'node scripts/pi/player-connector-cloudflare.mjs --host player-ai.spennerit.com --apply',
    'node scripts/pi/player-connector-cloudflare.mjs --apply --rotate --send-to foundry-pi',
    'CLOUDFLARE_API_TOKEN=x node ./scripts/pi/player-connector-cloudflare.mjs --apply',
  ]) {
    assert.equal(kind(c), 'ask', `${c}: ${JSON.stringify(decide(c, repo))}`);
  }
  for (const c of [
    'node scripts/pi/player-connector-cloudflare.mjs',
    'node scripts/pi/player-connector-cloudflare.mjs --host player-ai.spennerit.com',
    'node --test scripts/pi/player-connector-cloudflare.test.mjs',
  ]) {
    assert.equal(kind(c), 'allow', `${c}: ${JSON.stringify(decide(c, repo))}`);
  }
});

test('Cloudflare --apply on another line of the command is not this script (only a line continuation joins them)', () => {
  const crlf =
    'node scripts/pi/player-connector-cloudflare.mjs \\\r\n  --apply --send-to foundry-pi';
  assert.equal(kind(crlf), 'ask', JSON.stringify(decide(crlf, repo)));
  for (const c of [
    'node scripts/pi/player-connector-cloudflare.mjs --users u.json `\n  --apply --send-to foundry-pi',
    'node scripts/pi/player-connector-cloudflare.mjs "--apply" --send-to foundry-pi',
    "node scripts/pi/player-connector-cloudflare.mjs '--apply'",
  ]) {
    assert.equal(kind(c), 'ask', `${c}: ${JSON.stringify(decide(c, repo))}`);
  }
  for (const c of [
    'node scripts/pi/player-connector-cloudflare.mjs --host player-ai.spennerit.com\nnode other.mjs --apply',
    'node scripts/pi/player-connector-cloudflare.mjs\n\nnpm run foo -- --apply',
    '# node scripts/pi/player-connector-cloudflare.mjs is the script\nnode scripts/x.mjs --apply',
  ]) {
    assert.equal(kind(c), 'allow', `${c}: ${JSON.stringify(decide(c, repo))}`);
  }
});

test('a Cloudflare --apply chained with a denied remote command still denies; a continued line still asks', () => {
  const chained =
    'node scripts/pi/player-connector-cloudflare.mjs --apply --send-to foundry-pi && ssh foundry-pi wipefs -a /dev/sda';
  assert.equal(kind(chained), 'deny', JSON.stringify(decide(chained, repo)));
  const continued =
    'node scripts/pi/player-connector-cloudflare.mjs \\\n  --apply --send-to foundry-pi';
  assert.equal(kind(continued), 'ask', JSON.stringify(decide(continued, repo)));
  const mixed = decide(
    'node scripts/pi/player-connector-cloudflare.mjs --apply && ssh foundry-pi systemctl restart foo',
    repo
  );
  assert.equal(mixed?.decision, 'ask');
  assert.ok(
    mixed.reasons.some(r => r.includes('Cloudflare')),
    JSON.stringify(mixed)
  );
});

const all = (expected, commands) => {
  for (const c of commands) {
    assert.equal(kind(c), expected, `${c}: ${JSON.stringify(decide(c, repo))}`);
  }
};

// Reads of these still ask, as on main: every exception for them had a way past it (PR 1604).
test('reads and changes of the firewall, passwd and the snapshots ask', () => {
  all('ask', [
    "ssh foundry-pi 'iptables -S 2>/dev/null | head -40; ip6tables -S INPUT; iptables -t nat -L -n -v'",
    "ssh foundry-pi 'nft list ruleset 2>/dev/null | head; nft -a list tables; (command -v nft && nft list ruleset) 2>&1'",
    "ssh foundry-pi 'ufw status verbose; ufw --version; firewall-cmd --list-all'",
    "ssh foundry-pi 'passwd -S root'",
    'ssh foundry-pi \'awk -F: "{print \\$1}" /etc/passwd\'',
  ]);
  all('allow', [
    "ssh foundry-pi 'ls /mnt/dietpi-backup; ls -d /mnt/dietpi-backup/data/var; cat /boot/dietpi/.dietpi-backup_inc_exc'",
  ]);
  all('ask', [
    "ssh foundry-pi 'iptables -A INPUT -j DROP'",
    "ssh foundry-pi 'iptables -S -F'",
    "ssh foundry-pi 'iptables -L; iptables -F'",
    "ssh foundry-pi 'nft flush ruleset'",
    "ssh foundry-pi 'nft list ruleset; nft delete table inet x'",
    "ssh foundry-pi 'ufw allow 22'",
    "ssh foundry-pi 'firewall-cmd --add-port=80/tcp'",
    "ssh foundry-pi 'passwd -S -d root'",
    "ssh foundry-pi 'rm -rf /mnt/dietpi-backup/data_2'",
    "ssh foundry-pi 'echo x >> /etc/passwd'",
    'ssh foundry-pi \'grep x f | sh -c "reboot"\'',
    // A quote that opens after the read goes on with more of the command.
    'ssh foundry-pi \'nft list "ruleset; flush ruleset"\'',
    'ssh foundry-pi "sed -Ei \'s/a/b/\' /etc/passwd"',
    'ssh foundry-pi "perl -pi -e \'s/a/b/\' /etc/passwd"',
    "ssh foundry-pi 'dd if=/mnt/dietpi-backup/a of=/mnt/dietpi-backup/b'",
    'ssh foundry-pi "sed -i \'s/a/b/\' /mnt/dietpi-backup/x"',
    'ssh foundry-pi "iptables -S | grep 8080 | sed \'s/^-A/-D/\' | xargs -L1 iptables"',
    'ssh foundry-pi "ufw status numbered | awk \'/8080/{print \\$2}\' | xargs -n1 ufw --force delete"',
    'ssh foundry-pi "awk -F: \'/^test/{print \\$1}\' /etc/passwd | xargs -n1 userdel"',
    "ssh foundry-pi 'iptables -S; command iptables -F'",
    "ssh foundry-pi 'nft list ruleset 2>/dev/null \\; flush ruleset'",
    "ssh foundry-pi 'firewall-cmd --permanent 2>/dev/null --add-port=80/tcp'",
    'ssh foundry-pi "awk -F: -i inplace \'\\$3!=1000\' /etc/passwd"',
    "ssh foundry-pi 'tar xf /mnt/dietpi-backup/a.tar -C /mnt/dietpi-backup/data'",
    "ssh foundry-pi 'rmdir /mnt/dietpi-backup/a /mnt/dietpi-backup/b'",
    "ssh foundry-pi 'rm -r ls /mnt/dietpi-backup/a'",
  ]);
  all('ask', [
    "ssh foundry-pi 'for d in a b; do ls /mnt/dietpi-backup/data /mnt/dietpi-backup/data_2; done'",
  ]);
});

test('what a local part hands to the Pi is still judged', () => {
  all('ask', [
    'CMD="reboot"; ssh foundry-pi "$CMD"',
    "echo 'reboot' | ssh foundry-pi bash",
    "echo 'reboot' > /tmp/x.sh; ssh foundry-pi bash < /tmp/x.sh",
    "cat > /tmp/x.sh <<'EOF'\nreboot\nEOF\nssh foundry-pi bash < /tmp/x.sh",
    "ssh foundry-pi bash <<'EOF'\nreboot\nEOF",
    "ssh foundry-pi bash <<< 'reboot'",
    'r() { ssh foundry-pi "$@"; }; r \'reboot\'',
    'for h in foundry-pi; do ssh $h reboot; done',
    "H=foundry-pi; $SSH foundry-pi 'reboot'; ssh foundry-pi true",
    "bash -c 'ssh foundry-pi reboot'; echo done",
    '@"\nreboot\n"@ | ssh foundry-pi bash',
    "cd scripts/pi/remote && cat lib.sh 9-ssh-log.sh | ssh foundry-pi 'bash -s'",
    'cp scripts/pi/remote/9-ssh-log.sh /tmp/run.sh; ssh foundry-pi bash < /tmp/run.sh',
  ]);
  all('deny', ['TARGET=/; ssh foundry-pi "rm -rf /"']);
});

test('installing packages, writing under /opt and compose up ask', () => {
  all('ask', [
    "ssh foundry-pi 'apt install -y restic'",
    "ssh foundry-pi 'apt-get -o Acquire::Retries=3 install -y restic'",
    "ssh foundry-pi 'apt-get upgrade'",
    "ssh foundry-pi 'dpkg -i /tmp/x.deb'",
    "ssh foundry-pi 'pip3 install x'",
    "ssh foundry-pi 'npm install -g x'",
    "ssh foundry-pi 'cd /opt/foundry-ai-tool/app && npm ci'",
    "ssh foundry-pi 'echo x > /opt/foundry-ai-tool/x.env'",
    "ssh foundry-pi 'echo x | tee -a /opt/foundry/x'",
    'ssh foundry-pi "sed -i \'s/a/b/\' /opt/foundry-ai-tool/x"',
    "ssh foundry-pi 'cp /tmp/x /opt/foundry-ai-tool/x'",
    "ssh foundry-pi 'mv /tmp/x /opt/foundry-ai-tool/x'",
    "ssh foundry-pi 'curl -sL https://x -o /opt/foundry/x'",
    "ssh foundry-pi 'tar -xzf /tmp/x.tgz -C /opt/foundry'",
    'scp x.yml foundry-pi:/opt/foundry-ai-tool/x.yml',
    "ssh foundry-pi 'docker compose -f x.yml -p p up -d'",
    "ssh foundry-pi 'docker-compose up -d'",
    "cat scripts/pi/remote/lib.sh - | ssh foundry-pi 'bash -s; stack_compose up -d'",
  ]);
  all('allow', [
    "ssh foundry-pi 'apt list --upgradable; apt-cache policy tailscale; apt-get -s upgrade; dpkg -l | head'",
    "ssh foundry-pi 'apt-get update'",
    "ssh foundry-pi 'cp /opt/foundry-ai-tool/x /tmp/x; tar -C /opt/foundry -cf - app | wc -c; cat /opt/foundry/x 2>/dev/null'",
    'scp foundry-pi:/opt/foundry/x C:/tmp/x',
    "ssh foundry-pi 'docker compose -p x ps --filter status=stopped; grep -c up /opt/foundry/x'",
    "cat scripts/pi/remote/lib.sh scripts/pi/remote/lib-stack.sh scripts/pi/remote/25-modules.sh | ssh foundry-pi 'APPLY=1 bash -s'",
  ]);
});

test('the repo scripts that open ssh themselves ask, unless their switch only looks', () => {
  all('ask', [
    'pwsh -File scripts/pi/push-world.ps1 -World curse-of-strahd -PushBack',
    '.\\scripts\\pi\\push-world.ps1 -World x',
    '& .\\scripts\\pi\\switch-world.ps1 -World frostmaiden-training',
    'pwsh -NoProfile -Command "& .\\scripts\\pi\\record-pull.ps1"',
    '.\\scripts\\plan-b\\push-back.ps1',
    'pwsh scripts/pi/pull-restic.ps1',
    'pwsh scripts/pi/pull-snapshot.ps1',
    'pwsh scripts/pi/set-discord-token.ps1',
  ]);
  all('allow', [
    'pwsh scripts/pi/push-world.ps1 -World x -NoUpload',
    '& .\\scripts\\pi\\switch-world.ps1 -World x -DryRun',
    'pwsh scripts/pi/pull-snapshot.ps1 -Destination D:\\Test -DryRun',
    'grep -n ssh scripts/pi/push-world.ps1',
    'git log --oneline -3 -- scripts/pi/push-world.ps1',
    'node --test scripts/pi/push-world.test.mjs',
    'Get-Content .\\scripts\\pi\\switch-world.ps1',
    '.\\deploy\\pi\\deployed-state.ps1',
  ]);
});

test('the gaps the review of PR 1604 found stay closed', () => {
  all('ask', [
    // H1: written here, piped with cat.
    "echo 'reboot' > /tmp/x.sh; cat /tmp/x.sh | ssh foundry-pi bash",
    "cat > run.sh <<'EOF'\nssh foundry-pi 'reboot'\nEOF\ncat run.sh | bash",
    "'reboot' | Out-File C:\\tmp\\x.sh; Get-Content C:\\tmp\\x.sh | ssh foundry-pi bash",
    "python -c \"open('x.sh','w').write('reboot')\"; ssh foundry-pi bash < x.sh",
    // H2: a new quoting level inside $(...).
    'OUT="$(ssh foundry-pi "uptime; reboot")"; echo "$OUT"',
    'OUT="$(ssh foundry-pi "docker ps && docker stop x")"',
    'ssh foundry-pi "$(echo "uptime; reboot")"',
    // M1, M2.
    'read -r CMD <<< \'reboot\'; ssh foundry-pi "$CMD"',
    "printf -v CMD '%s' 'reboot'; ssh foundry-pi \"$CMD\"",
    'set -- \'reboot\'; ssh foundry-pi "$@"',
    'ssh foundry-pi \'grep "title=\\"" a.html; reboot; grep "id=\\"" b.html\'',
    "grep 'reboot' cmds.txt | xargs -I{} ssh foundry-pi {}",
    'grep \'reboot\' cmds.txt | while read -r c; do ssh foundry-pi "$c"; done',
    // M3.
    "ssh foundry-pi 'mv /mnt/dietpi-backup/data /mnt/dietpi-backup/old'",
    "ssh foundry-pi 'rsync -a --delete /mnt/dietpi-backup/a/ /mnt/dietpi-backup/data/'",
    "ssh foundry-pi 'nft list ruleset \\; flush ruleset'",
    "ssh foundry-pi 'ufw app default allow'",
    // M4.
    'scp x.yml foundry-pi:/opt/foundry-ai-tool/x.yml 2>&1 | tail -3',
    'rsync -a dist/ foundry-pi:/opt/foundry/ --delete',
    'ssh foundry-pi "sed -i \'s|a|b|\' /opt/foundry-ai-tool/x.env"',
    'ssh foundry-pi "sed -Ei \'s/a/b/;s/c/d/\' /opt/foundry-ai-tool/x.env"',
    'ssh foundry-pi "sed --in-place -e \'s/a/b/\' /opt/foundry-ai-tool/x.env"',
    "ssh foundry-pi 'cd /opt/foundry-ai-tool && git pull'",
    "ssh foundry-pi 'cd /opt/foundry-ai-tool && tar xzf /tmp/x.tgz'",
    "ssh foundry-pi 'git -C /opt/foundry-ai-tool pull'",
    "ssh foundry-pi 'docker compose -f a.yml \\\nup -d'",
    // M5.
    '$out = .\\scripts\\pi\\push-world.ps1 -World x',
    'try { .\\scripts\\pi\\push-world.ps1 -World x } catch { }',
    'PowerShell -File scripts/pi/push-world.ps1',
    'pwsh tools/session-notes/pull.ps1',
    'bash scripts/pi/remote/put-runner-token.sh',
  ]);
  all('allow', [
    'pwsh tools/session-notes/pull.ps1 -DryRun',
    'OUT="$(ssh foundry-pi "uptime; df -h")"; echo "$OUT"',
  ]);
});

test('the gaps the second review of PR 1604 found stay closed', () => {
  all('deny', [
    // H1: the pipeline goes on after the newline.
    "echo 'rm -rf /etc' |\nssh foundry-pi bash",
    "cat <<'EOF' |\nrm -rf /etc\nEOF\nssh foundry-pi bash",
    // H2: names without a dot or slash.
    "echo 'rm -rf /etc' > f; cat f | ssh foundry-pi bash",
    // M2: an edit made by sed.
    "sed -i 's|X|rm -rf /etc|' x.sh; ssh foundry-pi bash < x.sh",
  ]);
  all('ask', [
    "printf 'apt-get purge -y docker-ce' |\n  ssh foundry-pi bash",
    "'reboot' |\nssh foundry-pi bash",
    "'reboot'\n| ssh foundry-pi bash",
    "echo 'reboot' |\n\n# then send\nssh foundry-pi bash",
    "echo 'reboot' |& ssh foundry-pi bash",
    'ssh foundry-pi \'grep "reboot" f |\nsh\'',
    "echo 'reboot' > cmds; ssh foundry-pi bash < cmds",
    "echo 'reboot' > cmds; ssh foundry-pi bash <cmds",
    "cat > run <<'EOF'\nssh foundry-pi reboot\nEOF\nbash run",
    "echo 'reboot' > /tmp/x/a.sh; cat /tmp/x/*.sh | ssh foundry-pi bash",
    "sed -i 's/X/apt-get purge docker-ce/' x.sh; ssh foundry-pi bash < x.sh",
    // M1: the search result is run.
    "ssh foundry-pi $(grep 'reboot' cmds.txt)",
    'ssh foundry-pi "$(grep \'reboot\' cmds.txt)"',
    "ssh foundry-pi bash < <(grep 'reboot' cmds.txt)",
    'CMD=$(grep \'reboot\' cmds.txt); ssh foundry-pi "$CMD"',
    "grep 'reboot' cmds.txt > x.sh; ssh foundry-pi bash < x.sh",
    "grep 'reboot' cmds.txt | awk '{system(\"ssh foundry-pi \" $0)}'",
    "ssh foundry-pi 'grep `reboot` x'",
    "ssh foundry-pi `grep 'reboot' cmds.txt`",
  ]);
});

test('the gaps the third review of PR 1604 found stay closed', () => {
  all('deny', [
    "echo 'rm -rf /etc' > /tmp/x/a.sh; sed 's/\\r$//' /tmp/x/*.sh | ssh foundry-pi bash",
    "echo 'rm -rf /etc' > cmds; sed 's/\\r$//' cmds | ssh foundry-pi bash",
  ]);
  all('ask', [
    "'reboot' > cmds; Get-Content cmds | ssh foundry-pi bash",
    'ssh foundry-pi "grep \'reboot\' cmds.txt" | ssh foundry-pi bash',
    'bash -c "grep \'reboot\' cmds.txt" | ssh foundry-pi bash',
    'ssh foundry-pi "grep \'reboot\' cmds.txt" > x.sh; ssh foundry-pi bash < x.sh',
  ]);
  // A brace list names files too.
  all('deny', ["echo 'rm -rf /etc' > x1.sh; cat x{1,2}.sh | ssh foundry-pi bash"]);
  all('ask', ["echo 'reboot' > x1.sh; cat x{1..2}.sh | ssh foundry-pi bash"]);
});

test('the gaps the eighth review of PR 1604 found stay closed', () => {
  // M1: no space after the separator.
  all('ask', [
    "ssh foundry-pi 'docker ps -q | xargs -r;sudo -u root reboot'",
    "ssh foundry-pi 'echo a | xargs -n1|sudo -n reboot'",
  ]);
  // M2: only the stage folder of the call is exempt from the wrapper rule.
  const root = mkdtempSync(path.join(tmpdir(), 'guard-stage-'));
  for (const name of ['.claude/worktrees/lane/scripts/pi/remote', 'scripts/pi/drill']) {
    mkdirSync(path.join(root, name), { recursive: true });
    writeFileSync(path.join(root, name, 'x.sh'), 'stack_compose down\n');
    const command = `ssh foundry-pi bash < ${name}/x.sh`;
    assert.equal(decide(command, root)?.decision, 'ask', command);
  }
});

test('the gaps the ninth review of PR 1604 found stay closed', () => {
  // M1: an extra file (found by `cd`) does not come between two files read the way main reads them.
  const root = mkdtempSync(path.join(tmpdir(), 'guard-fed-'));
  mkdirSync(path.join(root, 'sub'));
  writeFileSync(path.join(root, 'a'), 'rm -rf ');
  writeFileSync(path.join(root, 'b'), '/etc\n');
  writeFileSync(path.join(root, 'sub', 'a'), 'uptime\n');
  const command = '(cd sub; ls); cat a b | ssh foundry-pi bash';
  assert.equal(decide(command, root)?.decision, 'deny', command);
});

test('a check that does not finish in time denies the command', () => {
  assert.equal(judgeInChild('ssh foundry-pi reboot', repo).decision, 'ask');
  assert.equal(judgeInChild('ssh foundry-pi uptime', repo), null);
  assert.equal(judgeInChild('ssh foundry-pi uptime', repo, 1).decision, 'deny');
});

test('the hook itself answers from the child', () => {
  const hook = fileURLToPath(new URL('./guard-remote-commands.mjs', import.meta.url));
  const run = command =>
    spawnSync(process.execPath, [hook], {
      input: JSON.stringify({ tool_input: { command }, cwd: repo, permission_mode: 'default' }),
      encoding: 'utf8',
    }).stdout;
  assert.match(run('ssh foundry-pi reboot'), /"permissionDecision":"ask"/);
  assert.equal(run('ssh foundry-pi uptime'), '');
  assert.equal(run('git status'), '');
});

test('every repo script that opens ssh is listed as a change or as a look', () => {
  const looks = new Set([
    'fetch-kit-login.ps1',
    'find-pi.ps1',
    'space-check.ps1',
    'prepare-sd.ps1',
    'rebuild-drill.ps1',
    'campaign-copy.ps1',
    'deployed-state.ps1',
    'deployed-state.sh',
  ]);
  const changes = [...PI_SCRIPTS.keys()].map(k => k.split('/').pop());
  const unlisted = [];
  const walk = dir => {
    for (const e of readdirSync(path.join(repo, dir), { withFileTypes: true })) {
      const file = `${dir}/${e.name}`;
      if (e.isDirectory()) {
        // Reviewed stage scripts run on the Pi; the drill and container tests never contact it.
        if (!/^(?:remote|drill|container-test|node_modules)$/.test(e.name)) walk(file);
      } else if (/\.(?:ps1|sh)$/.test(e.name)) {
        if (
          !/(?:^|[^\w.-])(?:ssh|scp|sftp)(?=[^\w.-]|$)/m.test(
            readFileSync(path.join(repo, file), 'utf8')
          )
        )
          continue;
        if (!looks.has(e.name) && !changes.includes(e.name)) unlisted.push(file);
      }
    }
  };
  for (const dir of ['scripts', 'tools', 'deploy']) walk(dir);
  assert.deepEqual(
    unlisted,
    [],
    'list it in PI_SCRIPTS (it changes the Pi) or here (it only looks)'
  );
});

test('the new rules stay linear on long crafted commands', () => {
  const N = 20_000;
  const rep = s => s.repeat(Math.ceil(N / s.length)).slice(0, N);
  const P = 'ssh foundry-pi ';
  for (const c of [
    P + rep('apt -x '),
    P + rep('dpkg -x '),
    P + rep('tar /opt '),
    P + rep('cp /opt '),
    P + rep('curl /opt '),
    P + rep('passwd -S '),
    P + rep('iptables -S '),
    rep('cd /x && '),
    rep('cat > a <<E\nE\n') + P,
    rep('echo x > f; ') + P,
    rep('grep "a" x; ') + P,
    rep('pwsh "push-world.ps1" '),
    P + 'reboot; ' + rep('grep a|'),
    P + rep('<<a ') + '\n' + rep('b\n'),
    'apt -' + 's'.repeat(N) + '. ' + P,
    P + rep('done '),
    P + rep('npm -'),
    P + rep('docker -'),
    P + rep('sed -'),
    P + rep('s|'),
    P + rep('"$('),
    P + "'" + rep('grep "') + "'",
    P + '"ls /opt ' + rep('1') + '"',
    P + "'reboot; sed -" + 'i'.repeat(N) + "_ /opt/x'",
    P + "'reboot; cp " + ')'.repeat(N) + "x /opt/y'",
    rep('.\\push-world.ps1 '),
    'cd session-notes; ' + rep('pull.ps1 '),
  ]) {
    const ms = bestMs(() => decide(c, repo), 200);
    assert.ok(ms < 200, `${ms.toFixed(0)} ms for ${JSON.stringify(c.slice(0, 40))}...`);
  }
});
