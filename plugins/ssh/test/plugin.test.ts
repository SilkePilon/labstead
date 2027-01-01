import { readFile } from 'node:fs/promises';
import { fault, openPlugin, type PluginOptions } from '@labstead/kit/test';
import { expect, test } from 'vitest';
import { drivers } from '../../system/src/drivers/index.ts';
import { readJournal, readSyslog } from '../src/logs.ts';
import { magicPacket } from '../src/wake.ts';

const folder = new URL('..', import.meta.url);
const described = `system Linux
host mini
kernel 6.12.48
arch aarch64
user labstead
threads 4
NAME "Debian GNU/Linux"
VERSION_ID "13"
root some
machineid 0123456789abcdef0123456789abcdef
mac d8:3a:dd:00:00:01
ip eth0 192.0.2.10
ip docker0 172.17.0.1
uptime 1000.00 3900.00
`;
const ok = (out = '') => ({ code: 0, out, err: '' });
const fields = { address: '192.0.2.10', user: 'labstead' };
const open = (answers: PluginOptions['answers'], more: PluginOptions = {}) =>
  openPlugin(folder, {
    fields,
    answers: { 'ssh.run sh': ok(described), 'ssh.run true': fault('denied'), ...answers },
    ...more,
  });

test('tells what the user may do', async () => {
  await using plugin = await open({});
  expect(await plugin.test()).toEqual({
    name: 'mini',
    version: 'Debian 13',
    about: 'With rights for updates',
    cannot: [],
  });
});

test('gives the machine with its identity', async () => {
  await using plugin = await open({});
  const [machine] = (await plugin.collect()).machine!;
  expect(machine).toMatchObject({
    name: 'mini',
    state: 'online',
    type: 'physical',
    arch: 'arm64',
    os: 'Debian',
    macs: ['d8:3a:dd:00:00:01'],
    ips: ['192.0.2.10'],
  });
  expect(machine.cannot).toBeUndefined();
});

test('keeps the identity while the machine is away', async () => {
  const keep = {
    machine: {
      described: { root: 'some', power: true, name: 'mini', facts: { type: 'physical', macs: ['d8:3a:dd:00:00:01'] } },
      since: 5,
      state: 'online',
    },
  };
  const gone = { 'ssh.run sh': fault('timeout'), 'ssh.run true': fault('timeout') };
  await using always = await open(gone, { keep });
  expect((await always.collect()).machine![0]).toMatchObject({
    name: 'mini',
    state: 'offline',
    cannot: ['run', 'terminal', 'files', 'logs'],
  });
  await using sometimes = await open(gone, { keep, fields: { ...fields, runs: 'sometimes' } });
  expect((await sometimes.collect()).machine![0]).toMatchObject({ state: 'stopped' });
});

test('does not call a wrong key offline', async () => {
  await using plugin = await open({ 'ssh.run sh': fault('login') });
  await expect(plugin.collect()).rejects.toMatchObject({ code: 'login' });
});

test('reads the journal', () => {
  expect(
    readJournal(
      '{"__REALTIME_TIMESTAMP":"1798761600000000","PRIORITY":"3","SYSLOG_IDENTIFIER":"sshd","MESSAGE":"bad thing"}',
    ),
  ).toEqual({ time: 1798761600000, text: 'bad thing', level: 'error', from: 'sshd' });
  expect(readJournal('{"PRIORITY":"6","__REALTIME_TIMESTAMP":"1","MESSAGE":[104,105]}')).toMatchObject({ text: 'hi' });
  expect(readJournal('-- Boot --')).toBeUndefined();
});

test('reads the system log of other systems', () => {
  const now = Date.UTC(2027, 0, 1, 12);
  expect(readSyslog('Dec 31 23:10:01 mini cron[9]: (root) CMD (true)', now, 60)).toEqual({
    time: Date.UTC(2026, 11, 31, 22, 10, 1),
    text: '(root) CMD (true)',
    level: 'info',
    from: 'cron',
  });
  expect(readSyslog('Fri Jan  1 03:10:01 2027 daemon.err dnsmasq[1]: failed to start', now, 0)).toMatchObject({
    time: Date.UTC(2027, 0, 1, 3, 10, 1),
    level: 'error',
    from: 'dnsmasq',
  });
  expect(readSyslog('2026-12-31T23:10:01+01:00 mini app: warning: slow', now, 0)).toMatchObject({
    time: Date.UTC(2026, 11, 31, 22, 10, 1),
    level: 'warn',
  });
});

test('makes a wake-up packet', () => {
  const packet = magicPacket('d8:3a:dd:00:00:01');
  expect(packet).toHaveLength(102);
  expect([...packet.slice(0, 12)]).toEqual([255, 255, 255, 255, 255, 255, 0xd8, 0x3a, 0xdd, 0, 0, 1]);
  expect([...packet.slice(96)]).toEqual([0xd8, 0x3a, 0xdd, 0, 0, 1]);
  expect(() => magicPacket('nonsense')).toThrow('not a MAC address');
});

test('allows exactly what the updates of the limited user run', async () => {
  const script = await readFile(new URL('../src/join.sh', import.meta.url), 'utf8');
  const variable = (name: string) => new RegExp(`^${name}='(.*)'$`, 'm').exec(script)![1]!;
  const allowed = [...script.matchAll(/^\s*allow (.*)$/gm)].map(([, line]) =>
    line!
      .replace('$apt', variable('apt'))
      .replace('$options', variable('options'))
      .replace(/; done$/, ''),
  );
  const needed = (['apt', 'dnf', 'zypper', 'pacman', 'apk', 'snap'] as const).flatMap((id) => {
    const command = drivers.find((driver) => driver.id === id)!.command!;
    return command.replace('$goal', 'upgrade --with-new-pkgs').replace('$verb', 'update');
  });
  for (const command of needed) expect(allowed).toContain(command);
});
