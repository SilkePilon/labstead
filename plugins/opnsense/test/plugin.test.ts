import { type Answers, openPlugin, reply, series } from '@labstead/kit/test';
import { expect, test } from 'vitest';
import { answers, gateway, rows, traffic } from './answers.ts';

const folder = new URL('..', import.meta.url);
const fields = { address: 'https://192.0.2.1', key: 'made-up', secret: 'made-up' };
const open = (more: Answers = {}) => openPlugin(folder, { answers: { ...answers, ...more }, fields });

test('connects and tells what the key may do', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toMatchObject({ name: 'OPNsense', version: '26.7', cannot: [] });
  await using reader = await open({
    'GET /api/core/system/reboot': reply(403),
    'GET /api/core/system/halt': reply(403),
    'GET /api/core/firmware/running': reply(403),
    'GET /api/core/firmware/status': reply(403),
  });
  expect(await reader.test()).toMatchObject({ cannot: ['reboot', 'shutdown', 'updates'] });
  expect((await reader.collect('updates')).update).toEqual([]);
});

test('shows the firewall as a machine', async () => {
  await using plugin = await open();
  const { machine } = await plugin.collect('system');
  expect(machine).toMatchObject([
    {
      ...{ name: 'firewall', shape: 'router', cpu: 27, load: 0.4, memoryUsed: 522_711_051, temperature: 51 },
      ...{ memorySize: 2_102_890_496, diskSize: Math.round(2.8 * 1024 ** 3), diskUsed: 2 * 1024 ** 3 },
      ...{ osVersion: '26.7', kernel: '15.1-RELEASE-p1', chip: 'Intel(R) N100', ips: ['192.0.2.1'] },
      macs: ['02:00:5e:00:53:a1', '02:00:5e:00:53:a2'],
    },
  ]);
  const days = (Date.now() - Number(machine![0]!.bootedAt)) / 86_400_000;
  expect(days).toBeCloseTo(5.085, 1);
});

test('shows the internet line with its speed', async () => {
  await using plugin = await open();
  const { internet, issue } = await plugin.collect('line');
  expect(internet).toMatchObject([{ state: 'online', latency: 9.4, publicIp: '203.0.113.5' }]);
  expect(issue).toEqual([]);
  plugin.answer('GET /api/diagnostics/traffic/interface', traffic(9_297_096, 394_558));
  const [line] = (await plugin.collect('line')).internet!;
  expect(Number(line!.download) / Number(line!.upload)).toBeCloseTo(100);
  plugin.answer('GET /api/routes/gateway/status', { items: [gateway('WAN_DHCP', 'down', '~', '100.0 %')] });
  const gone = await plugin.collect('line');
  expect(gone.internet).toMatchObject([{ state: 'offline' }]);
  expect(gone.issue).toEqual([]);
});

test('tells when one of two gateways is offline or loses packets', async () => {
  const items = [gateway('CABLE', 'down', '~', '100.0 %'), gateway('LTE', 'loss', '41.2 ms', '12.0 %')];
  await using plugin = await open({ 'GET /api/routes/gateway/status': { items } });
  const { internet, issue } = await plugin.collect('line');
  expect(internet).toMatchObject([{ state: 'online', latency: 41.2 }]);
  expect(issue).toMatchObject([
    { name: 'Gateway CABLE is offline' },
    { name: 'Gateway LTE is unstable', why: '12% packet loss' },
  ]);
  const again = await plugin.collect('line');
  expect(again.issue!.map(({ since }) => since)).toEqual(issue!.map(({ since }) => since));
});

test('joins neighbors and leases, and leaves the provider and itself out', async () => {
  await using plugin = await open();
  const { device = [], vpn } = await plugin.collect('devices');
  expect(device).toMatchObject([
    {
      ...{ id: '02:00:5e:00:53:01', name: 'alex-phone', state: 'online', type: 'phone', maker: 'Apple' },
      ips: ['192.0.2.154', '192.0.2.155'],
    },
    { name: 'living-room-tv', state: 'offline', ips: ['192.0.2.156'] },
    { name: 'alex-tablet', state: 'online', network: 'private', ips: ['10.99.0.2'], routes: ['192.0.2.128/25'] },
    { name: 'sam-laptop', owner: 'sam', network: 'private', through: 'Road' },
  ]);
  expect(vpn).toMatchObject([
    { name: 'Office', state: 'running', since: 1_798_700_000_000 },
    { name: 'Cabin', state: 'down' },
    { name: 'Parents', state: 'down', server: '203.0.113.20' },
  ]);
});

test('works without the rights for leases and VPN, and does not keep asking', async () => {
  const paths = [
    ...['dnsmasq/leases/search', 'kea/leases4/search', 'wireguard/service/show'],
    ...['openvpn/service/search_sessions', 'ipsec/sessions/search_phase1'],
  ];
  await using plugin = await open({
    ...Object.fromEntries(paths.map((path) => [`GET /api/${path}`, reply(403)])),
    'GET /api/dhcpv4/leases/search_lease': reply(404),
  });
  expect((await plugin.collect('devices')).device).toMatchObject([{ name: '192.0.2.154', state: 'online' }]);
  await plugin.collect('devices');
  expect(plugin.sent.filter(({ path }) => path?.includes('wireguard'))).toHaveLength(1);
});

test('works with an empty network', async () => {
  await using plugin = await open({
    'GET /api/diagnostics/interface/search_arp': rows([]),
    'GET /api/dnsmasq/leases/search': rows([]),
    'GET /api/wireguard/service/show': rows([]),
    'GET /api/openvpn/service/search_sessions': rows([]),
    'GET /api/ipsec/sessions/search_phase1': rows([]),
    'GET /api/routes/gateway/status': { status: 'failed', items: [] },
  });
  expect(await plugin.collect('devices', 'line')).toMatchObject({ device: [], vpn: [], internet: [], issue: [] });
});

test('shows an update with the packages that change', async () => {
  await using plugin = await open();
  expect((await plugin.collect('updates')).update).toMatchObject([
    {
      ...{ id: 'update', type: 'appliance', installed: '26.7', size: 'minor', needs: ['reboot', 'outage'] },
      download: 255 * 1024 ** 2 + 1536,
      packages: [{ name: 'base' }, { name: 'opnsense', available: '26.7.11_3' }, { name: 'php', available: '8.4.2' }],
    },
  ]);
  expect(plugin.changes).toEqual([]);
});

test('asks for a new check once a day, and shows a new major version', async () => {
  const major = {
    ...{ status: 'upgrade', upgrade_major_version: '27.1', upgrade_needs_reboot: '1', all_packages: {} },
    ...{ product: { product_version: '26.7.11_3' }, last_check: '' },
  };
  await using plugin = await open({
    'GET /api/core/firmware/status': { status: 'none', product: { product_version: '26.7' } },
    'POST /api/core/firmware/status': major,
  });
  expect((await plugin.collect('updates')).update).toMatchObject([
    { id: 'upgrade', available: '27.1', size: 'major', type: 'appliance' },
  ]);
  await plugin.collect('updates');
  expect(plugin.changes).toHaveLength(1);
});

test('installs an update, prints its log and waits for the reboot', async () => {
  await using plugin = await open({
    'POST /api/core/firmware/update': { status: 'ok', msg_uuid: 'made-up' },
    'GET /api/core/firmware/upgradestatus': { status: 'reboot', log: 'Fetching base\n***REBOOT***' },
  });
  await plugin.collect('updates', 'system');
  const about = 'GET /api/diagnostics/system/system_information';
  plugin.answer(about, { name: 'firewall.home.example', versions: ['OPNsense 26.7.11_3-amd64'] });
  plugin.answer('GET /api/core/firmware/running', series(reply(502), { status: 'ready' }));
  await plugin.call('updates.install', { update: { id: 'update', kind: 'update' } });
  expect(plugin.changes.map(({ path }) => path)).toEqual(['/api/core/firmware/update']);
  expect((await plugin.collect('system')).machine).toMatchObject([{ osVersion: '26.7.11_3' }]);
}, 20_000);

test('reboots and shuts down', async () => {
  const ok = { status: 'ok' };
  await using plugin = await open({ 'POST /api/core/system/reboot': ok, 'POST /api/core/system/halt': ok });
  await plugin.collect('system');
  await plugin.act('reboot', 'firewall');
  await plugin.act('shutdown', 'firewall');
  expect(plugin.changes.map(({ path }) => path)).toEqual(['/api/core/system/reboot', '/api/core/system/halt']);
});

test('says what is wrong with the connection', async () => {
  const about = 'GET /api/diagnostics/system/system_information';
  await using plugin = await open({ [about]: '<html></html>' });
  await expect(plugin.test()).rejects.toThrow('There is no OPNsense at this address');
  plugin.answer(about, { name: 'old' });
  await expect(plugin.test()).rejects.toThrow('This version is too old, 24.7 or newer is needed');
  plugin.break(reply(401));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
});
