import { type Draft, HostError, HttpError, type Lab, type machine, type platform, type volume } from '@labstead/sdk';

type BackupLab = Lab<{ address: string }, 'token', object>;

interface Status {
  cpu: number;
  cpuinfo: { cpus: number; model: string };
  memory: { total: number; used: number };
  root: { total: number; used: number };
  uptime: number;
  'current-kernel'?: { release: string; machine: string };
}
interface Datastore {
  store: string;
  total?: number;
  used?: number;
  error?: string;
}

const NODE = 'node';
const PLATFORM = 'platform';
const archs: Record<string, 'amd64' | 'arm64'> = { x86_64: 'amd64', aarch64: 'arm64' };

let booted = 0;
const bootOf = (uptime: number) => {
  const found = Date.now() - uptime * 1000;
  if (Math.abs(found - booted) > 60_000) booted = found;
  return booted;
};

export async function read<T>(lab: BackupLab, path: string, query = {}): Promise<T> {
  try {
    return (await lab.get<{ data: T }>(`/api2/json${path}`, { query, timeout: '20s' })).data;
  } catch (error) {
    if (error instanceof HttpError && error.status === 403)
      throw new HostError('denied', 'The API token needs the role Audit on /');
    throw error;
  }
}

export async function testConnection(lab: BackupLab) {
  const { version, release } = await read<{ version: string; release: string }>(lab, '/version');
  await read<Status>(lab, '/nodes/localhost/status');
  return { name: 'Proxmox Backup Server', version: `${version}.${release}`, about: 'Read only' };
}

export async function collect(lab: BackupLab) {
  const [{ version, release }, status, stores] = await Promise.all([
    read<{ version: string; release: string }>(lab, '/version'),
    read<Status>(lab, '/nodes/localhost/status'),
    read<Datastore[]>(lab, '/status/datastore-usage'),
  ]);
  const kernel = status['current-kernel'];
  const host = new URL(lab.config.address).hostname;
  const server: Draft<typeof machine> = {
    id: NODE,
    name: 'Backup server',
    link: lab.config.address,
    state: 'online',
    type: 'physical',
    platform: PLATFORM,
    cpu: status.cpu * 100,
    threads: status.cpuinfo.cpus,
    chip: status.cpuinfo.model,
    memoryUsed: status.memory.used,
    memorySize: status.memory.total,
    diskUsed: status.root.used,
    diskSize: status.root.total,
    bootedAt: bootOf(status.uptime),
    os: 'Proxmox Backup Server',
    osVersion: `${version}.${release}`,
    ...(kernel ? { kernel: kernel.release, arch: archs[kernel.machine] ?? 'other' } : {}),
    ...(/^[\d.]+$|:/.test(host) ? { ips: [host] } : { hostnames: [host] }),
  };
  const service: Draft<typeof platform> = {
    id: PLATFORM,
    name: 'Proxmox Backup Server',
    logo: 'proxmox',
    link: lab.config.address,
    state: 'online',
    type: 'storage',
    version: `${version}.${release}`,
    machines: [NODE],
  };
  const volumes = stores.map(
    ({ store, total, used, error }): Draft<typeof volume> => ({
      id: store,
      name: store,
      machine: NODE,
      state: error ? 'failed' : 'healthy',
      type: 'folder',
      ...(total ? { size: total, used: used ?? 0 } : {}),
      ...(error ? { problem: error } : {}),
    }),
  );
  return { platform: service, machine: server, volume: volumes };
}

type Row = { time: number } & Record<string, number | undefined>;
const frames: [name: string, hours: number][] = [
  ['hour', 1],
  ['day', 24],
  ['week', 168],
  ['month', 720],
  ['year', 8640],
];
const fields: Record<string, (row: Row) => number | undefined> = {
  cpu: ({ cpu }) => (cpu === undefined ? undefined : cpu * 100),
  memoryUsed: (row) => row.memused,
  diskUsed: (row) => row.used,
  download: (row) => row.netin,
  upload: (row) => row.netout,
  used: (row) => row.used,
};

export async function readHistory(
  lab: BackupLab,
  {
    item,
    field,
    from,
    to,
  }: { item: { id: string; kind: string; name: string }; field: string; from: number; to: number },
): Promise<[time: number, value: number][]> {
  const pick = fields[field];
  if (!pick) return [];
  const hours = (Date.now() - from) / 3_600_000;
  const timeframe = frames.find(([, covers]) => hours <= covers)?.[0] ?? 'decade';
  const path = item.kind === 'volume' ? `/admin/datastore/${item.name}/rrd` : '/nodes/localhost/rrd';
  const rows = await read<Row[]>(lab, path, { timeframe, cf: 'AVERAGE' });
  return rows.flatMap((row): [number, number][] => {
    const value = pick(row);
    const time = row.time * 1000;
    return value === undefined || value === null || time < from || time > to ? [] : [[time, value]];
  });
}
