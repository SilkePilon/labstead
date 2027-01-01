import type { Draft, device } from '@labstead/sdk';
import { type Row, seconds } from './api.ts';

const AWAY = 30 * 60_000;
const isReal = (mac: string) => /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(mac);

export function devicesOf(rows: Row[], now = Date.now()): Draft<typeof device>[] {
  return rows
    .filter(({ numQueries, hwaddr, interface: card }) => numQueries > 0 && card !== 'lo' && !/^[0:]+$/.test(hwaddr))
    .map((row) => {
      const mac = String(row.hwaddr);
      const places = [...(row.ips as Row[])].sort((a, b) => b.lastSeen - a.lastSeen);
      const names = [...new Set(places.flatMap(({ name }) => (name ? [String(name)] : [])))];
      const ips = [...new Set(places.map(({ ip }) => String(ip)))];
      const seen = Math.max(seconds(row.lastQuery) ?? 0, isReal(mac) ? (seconds(places[0]?.lastSeen) ?? 0) : 0);
      return {
        id: mac,
        name: names[0]?.split('.')[0] || ips[0] || mac,
        state: now - seen < AWAY ? 'online' : 'offline',
        lastSeenAt: seen || undefined,
        addedAt: seconds(row.firstSeen),
        queries: row.numQueries,
        macs: isReal(mac) ? [mac] : undefined,
        hostnames: names.length ? names : undefined,
        ips: ips.length ? ips : undefined,
      };
    });
}
