import type { Draft, device } from '@labstead/sdk';
import { homeDevice, momentOf, numberOf, signalOf } from '../../_lan/device.ts';
import { command, type Row, read, type UnifiLab } from './api.ts';
import { gearName } from './gear.ts';

type Device = Draft<typeof device>;
const DAY = 86_400_000;
const KNOWN_AGE = 10 * 60_000;
let known: { at: number; rows: Map<string, Row> } | undefined;

async function knownOf(lab: UnifiLab): Promise<Map<string, Row>> {
  if (!known || Date.now() - known.at > KNOWN_AGE) {
    const rows = await read(lab, 'list/user');
    known = { at: Date.now(), rows: new Map(rows.map((row) => [String(row.mac), row])) };
  }
  return known.rows;
}

const baseOf = (row: Row) =>
  homeDevice({
    mac: row.mac,
    given: row.name,
    host: row.hostname,
    ips: [row.ip ?? row.last_ip ?? row.fixed_ip],
    maker: row.oui,
  });
const throughOf = (row: Row) => {
  const name = gearName(row.is_wired ? row.sw_mac : row.ap_mac) ?? row.last_uplink_name;
  return name && row.is_wired && row.sw_port > 0 ? `${name}, port ${row.sw_port}` : name || undefined;
};

export function onlineDevice(row: Row, before: Row = {}): Device {
  const rate = (way: 'tx' | 'rx') => {
    const bytes = numberOf(row[`${row.is_wired ? 'wired-' : ''}${way}_bytes-r`]);
    return bytes === undefined ? undefined : Math.round(bytes);
  };
  return {
    ...baseOf({ ...row, name: row.name || before.name, hostname: row.hostname || before.hostname }),
    state: before.blocked ? 'blocked' : 'online',
    network: row.is_wired ? 'cable' : 'wifi',
    through: throughOf(row),
    signal: row.is_wired ? undefined : signalOf(numberOf(row.signal)),
    download: rate('tx'),
    upload: rate('rx'),
    lastSeenAt: momentOf(row.last_seen),
    addedAt: momentOf(row.first_seen ?? before.first_seen),
    tags: row.is_guest ? ['Guest'] : undefined,
    cannot: row.is_wired ? ['reconnect'] : [],
  };
}
export const awayDevice = (row: Row): Device => ({
  ...baseOf(row),
  state: row.blocked ? 'blocked' : 'offline',
  network: row.is_wired === undefined ? undefined : row.is_wired ? 'cable' : 'wifi',
  lastSeenAt: momentOf(row.last_seen),
  addedAt: momentOf(row.first_seen),
  tags: row.is_guest ? ['Guest'] : undefined,
  cannot: ['reconnect'],
});

export async function collectClients(lab: UnifiLab) {
  const [active, all] = await Promise.all([read(lab, 'stat/sta'), knownOf(lab)]);
  const present = new Set(active.map(({ mac }) => String(mac)));
  const oldest = Date.now() - lab.settings.days * DAY;
  const away = [...all.values()].filter(
    (row) => !present.has(String(row.mac)) && (row.blocked || (momentOf(row.last_seen) ?? 0) > oldest),
  );
  return { device: [...active.map((row) => onlineDevice(row, all.get(String(row.mac)))), ...away.map(awayDevice)] };
}

export async function change(lab: UnifiLab, cmd: 'block-sta' | 'unblock-sta' | 'kick-sta', mac: string) {
  await command(lab, 'stamgr', { cmd, mac });
  known = undefined;
  lab.refresh('clients');
}
