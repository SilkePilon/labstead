import { openPlugin, type PluginOptions } from '@labstead/kit/test';
import { describe, expect, test } from 'vitest';
import { readNames, readPeers } from '../src/read.ts';

const folder = new URL('..', import.meta.url);
const now = Math.floor(Date.now() / 1000);
const line = (...parts: (string | number)[]) => parts.join('\t');
const answer = `${[
  line('wg0', 'phone-key=', '192.0.2.7/32,2001:db8::7/128', now - 30, 1000, 2000),
  line('wg0', 'office-key=', '192.0.2.8/32,198.51.100.0/24', now - 4000, 10, 20),
  line('wg1', 'exit-key=', '0.0.0.0/0,::/0', now - 10, 10, 20),
  line('wg1', 'new-key=', '(none)', 0, 0, 0),
  line('wt0', 'other-key=', '192.0.2.9/32', now, 1, 1),
].join('\n')}
--names--
# Server
[Interface]
# Sams phone
[Peer]
PublicKey = phone-key=
[Peer]
# Name = Office
PublicKey = office-key=
`;
const machine = (id: string) => ({ kind: 'machine', id, name: id, state: 'online', type: 'physical', from: [] });
const seen = { machine: [machine('mini'), machine('nas')], part: [] };
const open = (options: PluginOptions = {}) =>
  openPlugin(folder, {
    seen,
    run: (target) => (target === 'nas' ? { code: 0, out: answer, err: '' } : { code: 127, out: '', err: '' }),
    ...options,
  });

test('finds WireGuard by itself and shows its devices', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toMatchObject({ about: '4 devices' });
  const { device } = await plugin.collect();
  expect(device).toMatchObject([
    { name: 'Sams phone', state: 'online', type: 'phone', ips: ['192.0.2.7', '2001:db8::7'], connection: 'direct' },
    { name: 'Office', state: 'offline', routes: ['198.51.100.0/24'] },
    { name: 'Server of wg1', state: 'online', exitNode: true, type: 'server' },
    { name: 'new-key=', state: 'offline' },
  ]);
  expect(device![3].lastSeenAt).toBeUndefined();
});

test('never sends a command that prints a private key', async () => {
  const sent: string[] = [];
  await using plugin = await open({
    run: (_target, command, { input }) => {
      sent.push(`${command} ${input}`);
      return { code: 0, out: answer, err: '' };
    },
  });
  await plugin.collect();
  expect(sent[0]).toContain('NF == 9 { print $1 "\\t" $2 "\\t" $5');
  expect(sent[0]).not.toMatch(/\$3|showconf|cat \/etc/);
});

test('asks only where WireGuard was found, and tries without root', async () => {
  const asked: string[] = [];
  await using plugin = await open({
    run: (target, _command, { root }) => {
      asked.push(`${target} ${root}`);
      if (target !== 'nas') return { code: 127, out: '', err: '' };
      if (root) throw new Error('No root rights');
      return { code: 0, out: answer, err: '' };
    },
  });
  await plugin.test();
  asked.length = 0;
  await plugin.collect();
  expect(asked).toEqual(['nas true', 'nas false']);
});

test('says when there is no WireGuard', async () => {
  await using plugin = await open({ run: () => ({ code: 127, out: '', err: '' }) });
  await expect(plugin.test()).rejects.toThrow('No connected machine or container has WireGuard');
  await using other = await open({ fields: { place: 'attic' } });
  await expect(other.test()).rejects.toThrow('called attic');
});

describe('names of devices', () => {
  const key = 'PublicKey = k=';
  test.each([
    ['a comment above', `# Laptop\n[Peer]\n${key}`, 'Laptop'],
    ['a comment inside', `[Peer]\n# Laptop\n${key}`, 'Laptop'],
    ['wg-easy', `# Client: laptop (3)\n[Peer]\n${key}`, 'laptop'],
    ['PiVPN', `### begin laptop ###\n[Peer]\n${key}\n### end laptop ###`, 'laptop'],
    ['the installer of Nyr', `# BEGIN_PEER laptop\n[Peer]\n${key}\n# END_PEER laptop`, 'laptop'],
    ['the installer of angristan', `### Client laptop\n[Peer]\n${key}`, 'laptop'],
    ['linuxserver', `[Peer]\n# laptop\n${key}`, 'laptop'],
    ['a setting that is switched off', `[Peer]\n# AllowedIPs = 192.0.2.1\n${key}`, undefined],
    ['the peer before', `# First\n[Peer]\nPublicKey = a=\n\n[Peer]\n${key}`, undefined],
  ])('from %s', (_what, text, name) => {
    expect(readNames(text).get('k=')).toBe(name);
  });
  test('without any configuration', () => {
    expect(readPeers('')).toEqual([]);
    expect(readPeers(line('wg0', 'k=', '192.0.2.1/32', 0, 0, 0))[0]!.name).toBeUndefined();
  });
});
