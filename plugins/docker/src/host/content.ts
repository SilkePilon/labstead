import type { AnyLab } from '../engine/types.ts';
import { withImage } from './files.ts';
import { anyImage } from './images.ts';

const marks: [string, string][] = [
  ['PG_VERSION', 'a PostgreSQL database'],
  ['data/PG_VERSION', 'a PostgreSQL database'],
  ['ibdata1', 'a MySQL or MariaDB database'],
  ['WiredTiger', 'a MongoDB database'],
  ['dump.rdb', 'Redis data'],
  ['appendonlydir', 'Redis data'],
  ['grafana.db', 'Grafana dashboards'],
  ['chunks_head', 'Prometheus measurements'],
  ['portainer.db', 'the settings of Portainer'],
  ['influxd.bolt', 'an InfluxDB database'],
  ['config/config.php', 'a Nextcloud installation'],
  ['wp-config.php', 'a WordPress site'],
  ['db.sqlite3', 'a SQLite database'],
  ['config.json', 'settings'],
];

const known = new Map<string, string | undefined>();

export async function readContent(lab: AnyLab, volume: string): Promise<string | undefined> {
  if (known.has(volume)) return known.get(volume);
  const host = { Mounts: [{ Type: 'volume', Source: volume, Target: '/volume', ReadOnly: true }] };
  const found = await withImage(lab, await anyImage(lab), host, async (archive) => {
    for (const [path, what] of marks) if (await archive.stat(`/volume/${path}`)) return what;
    return undefined;
  }).catch(() => undefined);
  known.set(volume, found);
  return found;
}
