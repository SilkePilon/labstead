import type { Answers } from '@labstead/kit/test';

export const ok = (data: unknown) => ({ code: 200, status: 'ok', response_id: 'SUCCESS', message: '', data });
export const gateway = (name: string, more: object = {}) => ({
  ...{ id: 0, name, srcip: '203.0.113.5', monitorip: '9.9.9.9', delay: 9.4, stddev: 0.3, loss: 0 },
  ...{ status: 'online', substatus: 'none' },
  ...more,
});
export const cards = (inbytes: number, outbytes: number) => [
  {
    ...{ name: 'wan', descr: 'WAN', hwif: 'igb1', macaddr: '02:00:5e:00:53:a2', status: 'up', ipaddr: '203.0.113.5' },
    ...{ gateway: '203.0.113.1', gatewayv6: null, inbytes, outbytes },
  },
  {
    ...{ name: 'lan', descr: 'LAN', hwif: 'igb0', macaddr: '02:00:5e:00:53:a1', status: 'up', ipaddr: '192.0.2.1' },
    ...{ gateway: null, gatewayv6: null, inbytes: 5, outbytes: 5 },
  },
];
const arp = (mac: string, ip: string, hostname = '', more: object = {}) => ({
  ...{ mac_address: mac, ip_address: ip, hostname, interface: 'LAN', permanent: false, type: 'ethernet' },
  ...{ dnsresolve: 'Z_ ', expires: 'Expires in 1190 seconds' },
  ...more,
});
const lease = (mac: string, ip: string, hostname: string, descr = '') => ({
  ...{ mac, ip, hostname, descr, if: 'lan', active_status: 'active', online_status: 'active/online' },
});

export const answers: Answers = {
  'GET /api/v2/system/version': ok({ version: '2.8.1-RELEASE', base: '2.8.1', patch: '0', buildtime: '' }),
  'GET /api/v2/system/hostname': ok({ hostname: 'firewall', domain: 'home.example' }),
  'GET /api/v2/status/system': ok({
    ...{ platform: 'Netgate 1100', uptime: '5 Days 02 Hours 03 Minutes 04 Seconds', temp_c: 51, temp_f: 123.8 },
    ...{ cpu_model: 'Intel(R) N100', cpu_load_avg: [0.4, 0.35, 0.3], cpu_count: 4, cpu_usage: 10, mem_usage: 27 },
  }),
  'GET /api/v2/status/interfaces': ok(cards(8_297_096, 384_558)),
  'GET /api/v2/status/gateways': ok([gateway('WAN_DHCP')]),
  'GET /api/v2/diagnostics/arp_table': ok([
    arp('02:00:5e:00:53:a1', '192.0.2.1', 'firewall', { permanent: true }),
    arp('02:00:5e:00:53:01', '192.0.2.154', '?'),
    arp('02:00:5e:00:53:a9', '203.0.113.1', '', { interface: 'WAN' }),
  ]),
  'GET /api/v2/status/dhcp_server/leases': ok([
    lease('02:00:5e:00:53:01', '192.0.2.154', 'alex-phone', 'Phone of Alex'),
    lease('02:00:5e:00:53:02', '192.0.2.156', 'living-room-tv'),
  ]),
  'GET /api/v2/status/wireguard/peers': ok([
    {
      ...{ tunnel_device: 'tun_wg0', public_key: 'made-up-peer', descr: 'alex-tablet', endpoint: '(none)' },
      ...{ allowed_ips: '10.99.0.2/32', transfer_rx: 10, transfer_tx: 20 },
      latest_handshake: Math.round(Date.now() / 1000) - 30,
    },
  ]),
  'GET /api/v2/status/openvpn/server/connections': ok([
    { common_name: 'sam-laptop', user_name: 'sam', remote_host: '203.0.113.9:1194', virtual_addr: '10.98.0.2' },
  ]),
  'GET /api/v2/status/openvpn/clients': ok([
    { name: 'Office UDP4', vpnid: 1, status: 'Connected', state: 'CONNECTED', remote_host: '203.0.113.30' },
    { name: 'Cabin UDP4', vpnid: 2, status: 'down' },
  ]),
  'GET /api/v2/status/ipsec/sas': ok([
    { con_id: 'con1', state: 'ESTABLISHED', remote_host: '203.0.113.20', remote_id: 'parents' },
  ]),
  'GET /api/v2/system/packages': ok([
    {
      name: 'pfSense-pkg-Cron',
      shortname: 'Cron',
      installed_version: '0.3.8_4',
      latest_version: '0.3.8_6',
      update_available: true,
    },
    { name: 'pfSense-pkg-sudo', shortname: 'sudo', installed_version: '0.3_8', update_available: false },
  ]),
  'POST /api/v2/diagnostics/reboot': ok({}),
  'POST /api/v2/diagnostics/halt_system': ok({}),
};
