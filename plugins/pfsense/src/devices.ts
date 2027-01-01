import type { Draft, device, vpn } from '@labstead/sdk';
import type { Row } from '../../_arr/api.ts';
import { homeDevice, momentOf, numberOf } from '../../_lan/device.ts';
import { joinLeases } from '../../_lan/leases.ts';
import { peerDevice } from '../../_lan/peers.ts';
import { filled } from '../../_mesh/device.ts';
import { ratesOf } from '../../_mesh/traffic.ts';
import { cardsOf, isOutside, rowsOf, type SenseLab } from './api.ts';

type Device = Draft<typeof device>;
type Vpn = Draft<typeof vpn>;

const LEASE_AGE = 2 * 60_000;
let leases: { at: number; rows: Row[] } | undefined;
async function leasesOf(lab: SenseLab): Promise<Row[]> {
  if (!leases || Date.now() - leases.at > LEASE_AGE)
    leases = { at: Date.now(), rows: await rowsOf(lab, 'status/dhcp_server/leases') };
  return leases.rows;
}
async function homeDevices(lab: SenseLab): Promise<Device[]> {
  const [neighbors, known, cards] = await Promise.all([
    rowsOf(lab, 'diagnostics/arp_table'),
    leasesOf(lab),
    cardsOf(lab),
  ]);
  const nameOf = (text: unknown) => String(text).toLowerCase();
  const outside = new Set(cards.filter(isOutside).flatMap(({ name, descr, hwif }) => [name, descr, hwif].map(nameOf)));
  const near = neighbors
    .filter(({ permanent, interface: card }) => !permanent && !outside.has(nameOf(card)))
    .map(({ mac_address: mac, ip_address: ip, hostname: host }) => ({ mac, ip, host }));
  return joinLeases(
    near,
    known.map(({ mac, ip, hostname, descr }) => ({ mac, ip, host: hostname, given: descr || undefined })),
  );
}

const peerOf = (row: Row): Device =>
  peerDevice({
    key: String(row.public_key),
    name: row.descr,
    routes: String(row.allowed_ips ?? '').split(','),
    handshake: momentOf(row.latest_handshake),
    received: numberOf(row.transfer_rx),
    sent: numberOf(row.transfer_tx),
    through: row.tunnel_device,
  });
function personOf(row: Row): Device {
  const name = String(row.common_name || row.user_name || 'Client');
  const ips = filled([row.virtual_addr, row.virtual_addr6].filter(Boolean) as string[]);
  const id = `openvpn/${name}/${row.remote_host}`;
  return {
    ...homeDevice({ given: name, ips }),
    id,
    state: 'online',
    network: 'private',
    connection: 'direct',
    owner: row.user_name && row.user_name !== 'UNDEF' ? row.user_name : undefined,
    ...ratesOf(id, numberOf(row.bytes_recv) ?? 0, numberOf(row.bytes_sent) ?? 0),
    hostnames: [name],
    ips,
    lastSeenAt: Date.now(),
  };
}
const openvpnLine = (row: Row): Vpn => ({
  id: `openvpn/${row.vpnid ?? row.name}`,
  name: row.name || 'OpenVPN',
  state: /^(up|connected)$/i.test(row.status) ? 'running' : /wait|connect/i.test(row.status) ? 'starting' : 'down',
  provider: 'OpenVPN',
  server: row.remote_host || undefined,
  problem: row.state_detail || undefined,
});
const ipsecLine = (row: Row): Vpn => ({
  id: `ipsec/${row.con_id}`,
  name: `IPsec ${row.remote_id || row.remote_host || row.con_id}`,
  state: row.state === 'ESTABLISHED' ? 'running' : row.state === 'CONNECTING' ? 'starting' : 'down',
  provider: 'IPsec',
  server: row.remote_host || undefined,
});

export async function collectDevices(lab: SenseLab) {
  const [home, peers, people, clients, lines] = await Promise.all([
    homeDevices(lab),
    rowsOf(lab, 'status/wireguard/peers'),
    rowsOf(lab, 'status/openvpn/server/connections'),
    rowsOf(lab, 'status/openvpn/clients'),
    rowsOf(lab, 'status/ipsec/sas'),
  ]);
  return {
    device: [...home, ...peers.map(peerOf), ...people.map(personOf)],
    vpn: [...clients.map(openvpnLine), ...lines.map(ipsecLine)],
  };
}
