import { openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';
import { phone, Router } from './router.ts';

const folder = new URL('..', import.meta.url);
const fields = { address: 'https://192.0.2.1', user: 'labstead', password: 'made-up' };
const open = (router: Router) => openPlugin(folder, { answers: { 'POST /ubus': router.answer }, fields });

test('connects and shows the router and the internet line', async () => {
  const router = new Router();
  await using plugin = await open(router);
  expect(await plugin.test()).toMatchObject({ name: 'OpenWrt', version: '25.12.7', about: 'GL.iNet GL-MT3000' });
  const first = await plugin.collect('system');
  expect(first.machine).toMatchObject([
    {
      ...{ name: 'router', shape: 'router', load: 0.5, memoryUsed: 200_000_000, temperature: 51.25 },
      ...{ diskSize: 102_400_000, diskUsed: 25_600_000, ips: ['192.0.2.1'], osVersion: '25.12.7' },
      macs: ['02:00:5e:00:53:a1', '02:00:5e:00:53:a2'],
    },
  ]);
  expect(first.machine![0]!.cpu).toBeUndefined();
  expect(first.internet).toMatchObject([{ state: 'online', publicIp: '203.0.113.5' }]);
  router.results['file.read /proc/stat'] = { data: 'cpu  130 0 120 850 0 0 0 0 0 0\n' };
  router.results['network.device.status'] = { eth1: { statistics: { rx_bytes: 11_000, tx_bytes: 1100 } } };
  const second = await plugin.collect('system');
  expect(second.machine![0]!.cpu).toBeCloseTo(50);
  expect(Number(second.internet![0]!.download) / Number(second.internet![0]!.upload)).toBeCloseTo(10);
  expect(router.logins).toBe(1);
});

test('shows an access point without an internet line', async () => {
  const router = new Router();
  router.results['network.interface.dump'] = { interface: [{ interface: 'lan', up: true, l3_device: 'br-lan' }] };
  await using plugin = await open(router);
  expect(await plugin.collect('system')).toMatchObject({ machine: [{ shape: 'accessPoint' }], internet: [] });
});

test('shows who is there, on Wi-Fi and on cable', async () => {
  const router = new Router();
  await using plugin = await open(router);
  const { device } = await plugin.collect('devices');
  expect(device).toMatchObject([
    { id: phone, name: 'alex-phone', state: 'online', network: 'wifi', signal: 80, ips: ['192.0.2.154'] },
    { name: 'alex-laptop', state: 'online', network: 'cable', cannot: ['reconnect'] },
    { name: 'printer', state: 'offline', ips: ['192.0.2.156'] },
  ]);
  const requests = plugin.sent.length;
  await plugin.collect('devices');
  expect(plugin.sent.length - requests).toBe(1);
  await plugin.act('reconnect', phone);
  expect(router.calls.at(-1)).toEqual([
    'hostapd.phy0-ap0.del_client',
    { addr: phone, reason: 5, deauth: true, ban_time: 0 },
  ]);
});

test('works with a router that gives little', async () => {
  const router = new Router();
  for (const key of Object.keys(router.results)) if (!key.startsWith('system')) delete router.results[key];
  await using plugin = await open(router);
  expect(await plugin.collect()).toMatchObject({ machine: [{ name: 'router' }], internet: [], device: [] });
});

test('reboots, and tells when the list does not allow it', async () => {
  const router = new Router();
  await using plugin = await open(router);
  await plugin.collect('system');
  await plugin.act('reboot', 'router');
  expect(router.calls.at(-1)![0]).toBe('system.reboot');
  delete router.results['system.reboot'];
  await expect(plugin.act('reboot', 'router')).rejects.toMatchObject({ code: 'denied' });
});

test('signs in again when the session has ended', async () => {
  const router = new Router();
  await using plugin = await open(router);
  await plugin.collect('system');
  router.stale = 1;
  await plugin.collect('system');
  expect(router.logins).toBe(2);
});

test('says what is wrong with the connection', async () => {
  const router = new Router();
  router.isRefusing = true;
  await using plugin = await open(router);
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.answer('POST /ubus', reply(404));
  await expect(plugin.test()).rejects.toThrow('uhttpd-mod-ubus is not installed');
  plugin.answer('POST /ubus', '<html></html>');
  await expect(plugin.test()).rejects.toThrow('There is no OpenWrt at this address');
  const poor = new Router();
  delete poor.results['system.board'];
  await using other = await open(poor);
  await expect(other.test()).rejects.toThrow('Check the access list on the router');
});
