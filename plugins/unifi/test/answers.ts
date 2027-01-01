import { type Answers, reply } from '@labstead/kit/test';

export const ok = (data: object[] = []) => ({ meta: { rc: 'ok' }, data });
const now = () => Math.round(Date.now() / 1000);
export const point = '00:15:6d:00:00:01';
export const switchMac = '00:27:22:00:00:01';
export const gateway = 'dc:9f:db:00:00:01';
export const phone = '10:68:3f:00:00:39';
export const laptop = 'c8:2a:14:00:00:01';
export const banned = '10:68:3f:00:00:41';

const gear = (mac: string, type: string, model: string, name: string, ip: string) => ({
  ...{ mac, type, model, name, ip, adopted: true, state: 1, upgradable: false, version: '4.0.21.9965' },
  ...{ displayable_version: '4.0.21', uptime: 84_930, startup_timestamp: now() - 84_930 },
  ...{ start_connected_millis: 1_798_806_184_427, start_disconnected_millis: 1_798_806_153_592 },
});
export const devices = (): Record<string, any>[] => [
  {
    ...gear(gateway, 'ugw', 'UGW3', 'USG 3P', '192.0.2.1'),
    'system-stats': { cpu: '14', mem: '30', uptime: '3191066' },
    sys_stats: { loadavg_1: '0.01', mem_total: 500_000_000, mem_used: 397_500_416 },
    temperatures: [
      { name: 'Local', type: 'board', value: 51 },
      { name: 'CPU', type: 'cpu', value: 62.5 },
    ],
  },
  {
    ...gear(switchMac, 'usw', 'US48P750', 'US 48 PoE 750W', '192.0.2.2'),
    'system-stats': {},
    sys_stats: {},
    general_temperature: 43,
    port_table: [{ port_idx: 1, port_poe: true }],
  },
  {
    ...gear(point, 'uap', 'U7HD', 'AC HD', '192.0.2.3'),
    ...{ general_temperature: -1, upgradable: true, upgrade_to_firmware: '6.6.55.15189' },
  },
  { ...gear('00:15:6d:00:00:02', 'uap', 'U6ENT', 'U6 Enterprise', '192.0.2.4'), state: 0 },
  { ...gear('00:15:6d:00:00:05', 'uap', 'UP6', 'Not adopted', '192.0.2.5'), adopted: false, state: 2 },
];
export const online = (): object[] => [
  {
    ...{ mac: phone, oui: 'LG Electronics (Mobile Communications)', hostname: 'alex-phone', ip: '192.0.2.84' },
    ...{ is_wired: false, signal: -60, ap_mac: point, first_seen: 1_798_700_000, last_seen: now() },
    ...{ 'tx_bytes-r': 3357.4, 'rx_bytes-r': 495 },
  },
  {
    ...{ mac: laptop, oui: 'Apple, Inc.', ip: '192.0.2.4', is_wired: true, sw_mac: switchMac, sw_port: 2 },
    ...{ 'wired-tx_bytes-r': 7950.7, 'wired-rx_bytes-r': 171.6, last_seen: now(), is_guest: true },
  },
];
export const all = (): object[] => [
  { mac: phone, name: 'Phone of Alex', hostname: 'alex-phone', first_seen: 1_798_700_000, last_seen: now() },
  { mac: laptop, oui: 'Apple, Inc.', last_seen: now() },
  { mac: '10:68:3f:00:00:40', hostname: 'printer', is_wired: true, last_ip: '192.0.2.90', last_seen: now() - 3600 },
  { mac: '10:68:3f:00:00:42', hostname: 'forgotten', last_seen: now() - 90 * 86_400 },
  { mac: banned, hostname: 'stranger', blocked: true, last_seen: now() - 90 * 86_400 },
];
export const health = (www: object = {}): object[] => [
  {
    ...{ subsystem: 'wan', num_gw: 1, num_adopted: 1, num_disconnected: 0, status: 'ok', wan_ip: '198.51.100.7' },
    ...{ isp_name: 'Example Internet', 'tx_bytes-r': 34_263, 'rx_bytes-r': 19_465 },
  },
  {
    ...{ subsystem: 'www', status: 'ok', latency: 9, uptime: 492_506, xput_up: 100, xput_down: 800 },
    ...{ speedtest_lastrun: 1_798_700_000, speedtest_ping: 10, ...www },
  },
];

export const network = (base = '', role = 'admin'): Answers => ({
  'GET /': reply(302, '', { location: '/manage' }),
  [`GET ${base}/api/self/sites`]: ok([
    { name: 'x1y2', desc: 'Garden', role: 'readonly' },
    { name: 'default', desc: 'Default', role },
  ]),
  [`GET ${base}/api/s/default/stat/sysinfo`]: ok([{ version: '10.6.111', anonymous_controller_id: 'made-up' }]),
  [`GET ${base}/api/s/default/stat/device`]: ok(devices()),
  [`GET ${base}/api/s/default/stat/sta`]: ok(online()),
  [`GET ${base}/api/s/default/list/user`]: ok(all()),
  [`GET ${base}/api/s/default/stat/health`]: ok(health()),
  [`POST ${base}/api/s/default/cmd/stamgr`]: ok(),
  [`POST ${base}/api/s/default/cmd/devmgr`]: ok(),
});
