import type { Draft, device, vpn } from '@labstead/sdk';
import type { Row } from '../../_arr/api.ts';
import { homeDevice, momentOf, numberOf } from '../../_lan/device.ts';
import { joinLeases, type Lease } from '../../_lan/leases.ts';
import { peerDevice } from '../../_lan/peers.ts';
import { filled } from '../../_mesh/device.ts';
import { ratesOf } from '../../_mesh/traffic.ts';
import { cardsOf, rowsOf, type SenseLab } from './api.ts';

type Device = Draft<typeof device>;
type Vpn = Draft<typeof vpn>;
const LEASE_AGE = 2 * 60_000;
const places = ['dnsmasq/leases/search', 'kea/leases4/search', 'dhcpv4/leases/search_lease'];
let leases: { at: number; list: Lease[] } | undefined;
async function leasesOf(lab: SenseLab): Promise<Lease[]> {
  if (leases && Date.now() - leases.at < LEASE_AGE) return leases.list;
  const rows = (await Promise.all(places.map((path) => rowsOf(lab, path)))).flat();
  const list = rows.map((row) => ({
    mac: row.hwaddr ?? row.mac,
    ip: String(row.address),
    host: row.hostname || undefined,
    maker: row.mac_info || row.man || undefined,
  }));
  leases = { at: Date.now(), list };
  return list;
}

export async function homeDevices(lab: SenseLab): Promise<Device[]> {
  const [neighbors, known, cards] = await Promise.all([
    rowsOf(lab, 'diagnostics/interface/search_arp'),
    leasesOf(lab),
    cardsOf(lab),
  ]);
  const outside = new Set(cards.filter(({ isOutside }) => isOutside).map(({ device: card }) => card));
  const inside = cards.filter(({ isOutside }) => !isOutside);
  const names = new Map(inside.length > 1 ? inside.map((card) => [card.device, card.name]) : []);
  const near = neighbors
    .filter((row) => !row.permanent && !row.expired && !outside.has(row.intf))
    .map(({ mac, ip, hostname, manufacturer, intf }) => ({
      ...{ mac, ip, host: hostname, maker: manufacturer, through: names.get(intf) },
    }));
  return joinLeases(near, known);
}

const wireguardDevice = (row: Row): Device =>
  peerDevice({
    key: String(row['public-key']),
    name: row.name,
    routes: String(row['allowed-ips'] ?? '').split(','),
    handshake: momentOf(row['latest-handshake']),
    received: numberOf(row['transfer-rx']),
    sent: numberOf(row['transfer-tx']),
    through: row.ifname,
  });
const openvpnDevice = (row: Row): Device => {
  const name = String(row.common_name && row.common_name !== 'UNDEF' ? row.common_name : row.username || 'Client');
  const ips = [row.virtual_address, row.virtual_ipv6_address].filter(Boolean) as string[];
  const key = `openvpn/${name}/${row.real_address}`;
  return {
    ...homeDevice({ given: name, ips }),
    id: key,
    state: 'online',
    network: 'private',
    connection: 'direct',
    through: row.description || undefined,
    owner: row.username && row.username !== 'UNDEF' ? row.username : undefined,
    ...ratesOf(key, numberOf(row.bytes_received) ?? 0, numberOf(row.bytes_sent) ?? 0),
    hostnames: [name],
    ips: filled(ips),
    lastSeenAt: Date.now(),
  };
};

const openvpnLine = (row: Row): Vpn => ({
  id: `openvpn/${row.id}`,
  name: row.description || `OpenVPN ${row.id}`,
  state: row.status === 'connected' ? 'running' : row.status && row.status !== 'failed' ? 'starting' : 'down',
  provider: 'OpenVPN',
  since: momentOf(row.timestamp),
  server: row.real_address || undefined,
});
const ipsecLine = (row: Row): Vpn => ({
  id: `ipsec/${row.ikeid ?? row.name}`,
  name: row.phase1desc || row.name,
  state: row.connected ? 'running' : 'down',
  provider: 'IPsec',
  server: String(row['remote-addrs'] ?? '').replace(/^%any$/, '') || undefined,
});

export async function collectDevices(lab: SenseLab) {
  const [home, peers, sessions, lines] = await Promise.all([
    homeDevices(lab),
    rowsOf(lab, 'wireguard/service/show'),
    rowsOf(lab, 'openvpn/service/search_sessions'),
    rowsOf(lab, 'ipsec/sessions/search_phase1'),
  ]);
  return {
    device: [
      ...home,
      ...peers.filter(({ type }) => type === 'peer').map(wireguardDevice),
      ...sessions.filter((row) => row.is_client).map(openvpnDevice),
    ],
    vpn: [...sessions.filter(({ type }) => type === 'client').map(openvpnLine), ...lines.map(ipsecLine)],
  };
}
