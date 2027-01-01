import { type Answers, chunks } from '@labstead/kit/test';

export const rows = (list: object[]) => ({ total: list.length, rowCount: list.length, current: 1, rows: list });
const arp = (mac: string, ip: string, more: object = {}) => ({
  ...{ mac, ip, intf: 'igb0', expired: false, expires: 1198, permanent: false, type: 'ethernet' },
  ...{ manufacturer: '', hostname: '', intf_description: 'LAN' },
  ...more,
});
const lease = (hwaddr: string, address: string, hostname: string) => ({
  ...{ hwaddr, address, hostname, expire: 1_798_893_341, if: 'igb0', if_descr: 'LAN', mac_info: '' },
});
const card = (identifier: string, device: string, macaddr: string, ipaddr: string, gateways: string[] = []) => ({
  ...{ identifier, device, macaddr, description: identifier.toUpperCase(), status: 'up', gateways },
  ...{ ipv4: [{ ipaddr }], ipv6: [] },
});
export const gateway = (name: string, status: string, delay = '9.4 ms', loss = '0.0 %') => ({
  ...{ name, status, delay, loss, address: '198.51.100.1', stddev: '0.3 ms', monitor: '9.9.9.9' },
});
export const traffic = (received: number, transmitted: number) => ({
  interfaces: {
    lan: { device: 'igb0', name: 'LAN', 'bytes received': '5', 'bytes transmitted': '5' },
    wan: { device: 'igb1', name: 'WAN', 'bytes received': `${received}`, 'bytes transmitted': `${transmitted}` },
  },
});
const sample = (total: number) => ({ event: 'message', data: JSON.stringify({ total, idle: 100 - total }) });
const pending = {
  status: 'update',
  last_check: new Date().toUTCString(),
  needs_reboot: '1',
  download_size: '255M,1.5K',
  product: { product_version: '26.7' },
  all_packages: {
    base: { name: 'base', reason: 'upgrade', old: '26.7', new: '26.7.11' },
    cpdup: { name: 'cpdup', reason: 'reinstall', old: '1.22_1', new: '1.22_1' },
    opnsense: { name: 'opnsense', reason: 'upgrade', old: '26.7', new: '26.7.11_3' },
    php: { name: 'php', reason: 'new', old: 'N/A', new: '8.4.2' },
  },
};

export const answers: Answers = {
  'GET /api/diagnostics/system/system_information': {
    name: 'firewall.home.example',
    versions: ['OPNsense 26.7-amd64', 'FreeBSD 15.1-RELEASE-p1', 'OpenSSL 3.0.16'],
  },
  'GET /api/diagnostics/cpu_usage/get_c_p_u_type': ['Intel(R) N100 (4 cores, 4 threads)'],
  'GET /api/diagnostics/system/system_disk': {
    devices: [
      { device: 'tmpfs', blocks: '1.0G', used: '2.6M', mountpoint: '/tmp' },
      { device: '/dev/gpt/rootfs', blocks: '2.8G', used: '2.0G', used_pct: 80, mountpoint: '/' },
    ],
  },
  'GET /api/diagnostics/system/system_time': { uptime: '5 days, 02:03:04', loadavg: '0.40, 0.35, 0.30' },
  'GET /api/diagnostics/system/system_resources': {
    memory: { total: '2102890496', used: 722_711_051, arc: '200000000' },
  },
  'GET /api/diagnostics/system/system_temperature': [
    { device: 'hw.acpi.thermal.tz0.temperature', type: 'zone', temperature: '27.9' },
    { device: 'dev.cpu.0.temperature', type: 'cpu', temperature: '48.0' },
    { device: 'dev.cpu.1.temperature', type: 'cpu', temperature: '51.0' },
  ],
  'GET /api/diagnostics/cpu_usage/stream': chunks(sample(3), sample(27), sample(50)),
  'GET /api/interfaces/overview/interfaces_info': rows([
    card('lan', 'igb0', '02:00:5e:00:53:a1', '192.0.2.1/24'),
    card('wan', 'igb1', '02:00:5e:00:53:a2', '203.0.113.5/24', ['198.51.100.1']),
    card('lo0', 'lo0', '', '127.0.0.1/8'),
    { identifier: '', device: 'pflog0', description: 'Unassigned Interface', gateways: [] },
  ]),
  'GET /api/routes/gateway/status': { status: 'ok', items: [gateway('WAN_DHCP', 'none')] },
  'GET /api/diagnostics/traffic/interface': traffic(8_297_096, 384_558),
  'GET /api/diagnostics/interface/search_arp': rows([
    arp('02:00:5e:00:53:a1', '192.0.2.1', { permanent: true }),
    arp('02:00:5e:00:53:01', '192.0.2.154', { manufacturer: 'Apple, Inc.' }),
    arp('02:00:5e:00:53:01', '192.0.2.155'),
    arp('02:00:5e:00:53:02', '192.0.2.156', { expired: true }),
    arp('02:00:5e:00:53:a9', '198.51.100.1', { intf: 'igb1', intf_description: 'WAN' }),
  ]),
  'GET /api/dnsmasq/leases/search': rows([
    lease('02:00:5e:00:53:01', '192.0.2.154', 'alex-phone'),
    lease('02:00:5e:00:53:02', '192.0.2.156', 'living-room-tv'),
  ]),
  'GET /api/kea/leases4/search': rows([]),
  'GET /api/dhcpv4/leases/search_lease': rows([]),
  'GET /api/wireguard/service/show': rows([
    { type: 'interface', if: 'wg0', name: 'Home', 'public-key': 'made-up-server' },
    {
      ...{ type: 'peer', if: 'wg0', ifname: 'Home', name: 'alex-tablet', 'public-key': 'made-up-peer' },
      ...{ 'allowed-ips': '10.99.0.2/32,192.0.2.128/25', 'transfer-rx': 10, 'transfer-tx': 20 },
      'latest-handshake': Math.round(Date.now() / 1000) - 30,
    },
  ]),
  'GET /api/openvpn/service/search_sessions': rows([
    {
      ...{ id: '1_203.0.113.9:1194', type: 'server', description: 'Road', is_client: true, common_name: 'sam-laptop' },
      ...{ username: 'sam', real_address: '203.0.113.9:1194', virtual_address: '10.98.0.2', bytes_received: '5' },
      bytes_sent: '9',
    },
    { id: 'u-1', type: 'client', description: 'Office', status: 'connected', timestamp: 1_798_700_000 },
    { id: 'u-2', type: 'client', description: 'Cabin' },
  ]),
  'GET /api/ipsec/sessions/search_phase1': rows([
    { ikeid: '1', name: 'con1', phase1desc: 'Parents', connected: false, 'remote-addrs': '203.0.113.20' },
  ]),
  'GET /api/core/firmware/status': pending,
  'GET /api/core/firmware/running': { status: 'ready' },
  'GET /api/core/system/reboot': { status: 'failed' },
  'GET /api/core/system/halt': { status: 'failed' },
};
