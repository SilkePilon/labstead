import { type Answers, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';
import { answers, gateway, ok } from './answers.ts';

const folder = new URL('..', import.meta.url);
const fields = { address: 'https://192.0.2.1', key: 'made-up' };
const open = (more: Answers = {}) => openPlugin(folder, { answers: { ...answers, ...more }, fields });

test('connects and shows the firewall as a machine', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toMatchObject({ name: 'pfSense', version: '2.8.1', about: 'firewall.home.example' });
  const { machine } = await plugin.collect('system');
  expect(machine).toMatchObject([
    {
      ...{ name: 'firewall', shape: 'router', cpu: 10, load: 0.4, threads: 4, temperature: 51, osVersion: '2.8.1' },
      ...{ model: 'Netgate 1100', ips: ['192.0.2.1'], macs: ['02:00:5e:00:53:a2', '02:00:5e:00:53:a1'] },
    },
  ]);
  expect((Date.now() - Number(machine![0]!.bootedAt)) / 86_400_000).toBeCloseTo(5.085, 1);
});

test('shows the internet line, and a gateway that loses packets', async () => {
  await using plugin = await open();
  const { internet, issue } = await plugin.collect('line');
  expect(internet).toMatchObject([{ state: 'online', latency: 9.4, publicIp: '203.0.113.5' }]);
  expect(issue).toEqual([]);
  const slow = gateway('LTE', { substatus: 'loss', loss: 12 });
  const gone = gateway('CABLE', { status: 'down', substatus: 'highloss', loss: 100 });
  plugin.answer('GET /api/v2/status/gateways', ok([gone, slow]));
  const second = await plugin.collect('line');
  expect(second.internet).toMatchObject([{ state: 'online' }]);
  expect(second.issue).toMatchObject([
    { name: 'Gateway CABLE is offline' },
    { name: 'Gateway LTE is unstable', why: '12% packet loss' },
  ]);
  plugin.answer('GET /api/v2/status/gateways', ok([gone]));
  expect(await plugin.collect('line')).toMatchObject({ internet: [{ state: 'offline' }], issue: [] });
});

test('joins neighbors, leases and VPN', async () => {
  await using plugin = await open();
  const { device, vpn } = await plugin.collect('devices');
  expect(device).toMatchObject([
    { id: '02:00:5e:00:53:01', name: 'Phone of Alex', state: 'online', hostnames: ['alex-phone'] },
    { name: 'living-room-tv', state: 'offline', ips: ['192.0.2.156'] },
    { name: 'alex-tablet', state: 'online', network: 'private', ips: ['10.99.0.2'] },
    { name: 'sam-laptop', owner: 'sam', network: 'private', ips: ['10.98.0.2'] },
  ]);
  expect(vpn).toMatchObject([
    { name: 'Office UDP4', state: 'running' },
    { name: 'Cabin UDP4', state: 'down' },
    { name: 'IPsec parents', state: 'running' },
  ]);
});

test('works with few rights and an empty network', async () => {
  const empty = Object.fromEntries(
    Object.keys(answers)
      .filter((key) => /status\/(?!system)|diagnostics\/arp|packages/.test(key) && key.startsWith('GET'))
      .map((key) => [key, /openvpn|wireguard|ipsec|leases|packages/.test(key) ? reply(403) : ok([])]),
  );
  await using plugin = await open(empty);
  const lists = await plugin.collect();
  expect(lists).toMatchObject({ device: [], vpn: [], internet: [], issue: [], update: [] });
  expect(lists.machine).toHaveLength(1);
});

test('shows old packages', async () => {
  await using plugin = await open();
  expect((await plugin.collect('updates')).update).toMatchObject([
    { name: 'Cron', installed: '0.3.8_4', available: '0.3.8_6', state: 'scheduled' },
  ]);
});

test('reboots and shuts down', async () => {
  await using plugin = await open();
  await plugin.collect('system');
  await plugin.act('reboot', 'firewall');
  await plugin.act('shutdown', 'firewall');
  expect(plugin.changes.map(({ path }) => path)).toEqual([
    '/api/v2/diagnostics/reboot',
    '/api/v2/diagnostics/halt_system',
  ]);
  plugin.answer('POST /api/v2/diagnostics/reboot', reply(403));
  await expect(plugin.act('reboot', 'firewall')).rejects.toThrow('The key has no right for this');
});

test('says what is wrong with the connection', async () => {
  await using plugin = await open({ 'GET /api/v2/system/version': reply(404) });
  await expect(plugin.test()).rejects.toThrow('pfSense has no REST API package, or version 1 of it');
  plugin.answer('GET /api/v2/system/version', '<html></html>');
  await expect(plugin.test()).rejects.toThrow('There is no pfSense with the REST API package at this address');
  plugin.break(reply(401));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
});
