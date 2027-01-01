import type { PluginEntry } from '@labstead/protocol';

const plain = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '');
const others: Record<string, string[]> = {
  adguard: ['adguardhome'],
  adguardhome: ['adguard'],
  diskstation: ['synology'],
  npm: ['nginxproxymanager'],
  jellyseerr: ['seerr'],
  overseerr: ['seerr'],
  speedtest: ['speedtesttracker'],
  unificontroller: ['unifi'],
  whatsupdocker: ['wud'],
  technitiumdns: ['technitium'],
  proxmoxbackupserver: ['pbs', 'proxmoxbackup'],
  pbs: ['proxmoxbackupserver'],
  mail: ['smtp', 'email'],
};

export function findPlugin(catalog: PluginEntry[], product: string): PluginEntry | undefined {
  const names = [plain(product), ...(others[plain(product)] ?? [])];
  for (const name of names) {
    const found =
      catalog.find((entry) => plain(entry.id) === name) ?? catalog.find((entry) => plain(entry.name) === name);
    if (found) return found;
  }
  return undefined;
}
