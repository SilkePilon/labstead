import { reply, talk } from '@labstead/kit/test';

const SERVER = '0123456789abcdef';
const id = (own: string) => `${SERVER}:${own}`;
const KB = 1000;
const TB = 1000 ** 4;

export const slot = (type: string, idx: number, name: string, disk: string, more: object = {}) => ({
  id: id(disk),
  idx,
  name,
  device: `sd${'abcdefghijklmnopqrstuvwxyz'[idx % 26]}`,
  size: 7_814_026_532,
  status: 'DISK_OK',
  rotational: true,
  temp: 30 + (idx % 8),
  numErrors: 0,
  fsSize: type === 'DATA' ? (8 * TB) / KB : null,
  fsUsed: type === 'DATA' ? (5 * TB) / KB : null,
  fsFree: type === 'DATA' ? (3 * TB) / KB : null,
  fsType: type === 'DATA' ? 'xfs' : null,
  type,
  color: 'GREEN_ON',
  transport: 'ata',
  isSpinning: true,
  ...more,
});

export const array = (count = 3, more: object = {}, disks: Record<number, object> = {}) => ({
  state: 'STARTED',
  capacity: {
    kilobytes: {
      free: String((count * 3 * TB) / KB),
      used: String((count * 5 * TB) / KB),
      total: String((count * 8 * TB) / KB),
    },
  },
  parityCheckStatus: {
    status: 'COMPLETED',
    date: '2026-12-01T01:00:00.000Z',
    duration: 36_000,
    speed: '180',
    errors: null,
    progress: 0,
  },
  parities: [slot('PARITY', 0, 'parity', 'ACME_EXAMPLE-80_PARITY01')],
  disks: Array.from({ length: count }, (_, at) =>
    slot('DATA', at + 1, `disk${at + 1}`, `ACME_EXAMPLE-80_DATA${String(at + 1).padStart(2, '0')}`, disks[at + 1]),
  ),
  caches: [
    slot('CACHE', 30, 'cache', 'ACME_SSD_1TB_CACHE01', {
      rotational: false,
      transport: 'nvme',
      size: 976_762_584,
      fsSize: TB / KB,
      fsUsed: (0.4 * TB) / KB,
      fsFree: (0.6 * TB) / KB,
      fsType: 'btrfs',
    }),
    slot('CACHE', 31, 'cache2', 'ACME_SSD_1TB_CACHE02', { rotational: false, transport: 'nvme', size: 976_762_584 }),
  ],
  boot: slot('FLASH', 54, 'flash', 'ACME_Stick_FLASH01', { transport: 'usb', size: 15_000_000, temp: null }),
  ...more,
});

const container = (number: number, name: string, image: string, more: object = {}) => ({
  id: id(String(number).repeat(64)),
  names: [`/${name}`],
  image,
  imageId: `sha256:${String(number).repeat(64)}`,
  created: 1_798_685_338,
  ports: [],
  labels: {},
  state: 'RUNNING',
  status: 'Up 5 hours',
  hostConfig: { networkMode: 'bridge' },
  isUpdateAvailable: false,
  ...more,
});
export const containers = [
  container(1, 'jellyfin', 'jellyfin/jellyfin:latest', {
    ports: [{ ip: '0.0.0.0', privatePort: 8096, publicPort: 8096, type: 'TCP' }],
    labels: { 'net.unraid.docker.managed': 'dockerman', 'net.unraid.docker.webui': 'http://[IP]:[PORT:8096]' },
    isUpdateAvailable: true,
  }),
  container(2, 'nextcloud', 'nextcloud:31.0.2', { state: 'EXITED', status: 'Exited (0) 2 days ago' }),
];

const card = (name: string, mac: string, address: string, more: object = {}) => ({
  name,
  macAddress: mac,
  virtual: false,
  internal: false,
  ipAddress: address,
  ipv4Addresses: address ? [{ address }] : [],
  ipv6Addresses: [],
  ...more,
});

export const notice = (own: string, importance: string, title: string, subject: string, description = '') => ({
  id: id(own),
  title,
  subject,
  description,
  importance,
  timestamp: '2027-01-01T03:00:00.000Z',
});

const MIB = 1024 ** 2;
export const usual: Record<string, unknown> = {
  info: {
    machineId: id('machine-1'),
    os: {
      hostname: 'tower',
      kernel: '6.12.54-Unraid',
      uptime: '2026-12-20T08:00:00.000Z',
      arch: 'x64',
    },
    cpu: { manufacturer: 'Intel', brand: 'Core i5-13500', threads: 20, packages: { temp: [47], totalPower: 21 } },
    system: {
      manufacturer: 'System manufacturer',
      model: 'System Product Name',
      uuid: '00000000-0000-4000-8000-000000000001',
      virtual: false,
    },
    baseboard: { manufacturer: 'ACME', model: 'Board 1' },
    versions: { core: { unraid: '7.2.3', api: '4.37.19' } },
    networkInterfaces: [
      card('eth0', '02:00:00:00:00:10', ''),
      card('br0', '02:00:00:00:00:10', '192.0.2.10', { virtual: true }),
      card('docker0', '02:42:00:00:00:01', '172.17.0.1', { virtual: true }),
    ],
    devices: { network: [{ iface: 'eth0', mac: '02:00:00:00:00:10', virtual: false }] },
  },
  metrics: {
    cpu: { percentTotal: 14.5, cpus: [{ percentTotal: 20 }, { percentTotal: 9 }] },
    memory: { total: 32_768 * MIB, available: String(20_000 * MIB), swapTotal: 0, swapUsed: 0 },
    network: [
      { name: 'eth0', rxSec: 125_000, txSec: 64_000 },
      { name: 'br0', rxSec: 125_000, txSec: 64_000 },
    ],
  },
  upsDevices: [],
  vms: {
    domains: [
      { id: id('00000000-0000-4000-8000-0000000000aa'), name: 'Desktop', state: 'RUNNING' },
      { id: id('00000000-0000-4000-8000-0000000000bb'), name: 'Test', state: 'SHUTOFF' },
    ],
  },
  array: array(),
  shares: [
    { id: id('media'), name: 'media', free: (9 * TB) / KB, used: (12 * TB) / KB, color: 'green-on' },
    { id: id('appdata'), name: 'appdata', free: (0.6 * TB) / KB, used: (0.2 * TB) / KB, color: 'yellow-on' },
  ],
  parityHistory: [
    { status: 'COMPLETED', date: '2026-12-01T01:00:00.000Z', duration: 36_000, speed: '180', errors: 0 },
    { status: 'COMPLETED', date: '2026-11-01T01:00:00.000Z', duration: 36_500, speed: '178', errors: 2 },
  ],
  docker: {
    containers,
    logs: {
      lines: [
        { timestamp: '2026-12-31T02:49:01.000Z', message: 'starting' },
        { timestamp: '2026-12-31T02:49:02.000Z', message: 'ready' },
      ],
    },
  },
  notifications: {
    list: [
      notice('notice-1', 'ALERT', 'Unraid Disk 2 error', 'Alert [TOWER] - Disk 2 in error state', 'ACME (sdc)'),
      notice('notice-2', 'WARNING', 'Docker', 'Notice [TOWER] - Version update 1.2', ''),
      notice('notice-3', 'INFO', 'Parity', 'Notice [TOWER] - Parity check finished', ''),
    ],
  },
};

interface Options {
  missing?: string[];
  errors?: { message: string; path?: string[]; extensions?: { code: string } }[];
}

const nameOf = (line: string) => /^\s*(\w+)/.exec(line)?.[1];

export function nas(more: Record<string, unknown> = {}, { missing = [], errors }: Options = {}) {
  const found = { ...usual, ...more };
  const queries: string[] = [];
  const changes: { query: string; variables?: Record<string, unknown> }[] = [];
  const answer = ({ query, variables }: { query: string; variables?: Record<string, unknown> }) => {
    if (errors) return { data: null, errors };
    const unknown = query.split('\n').flatMap((line, at) => {
      const name = nameOf(line);
      return name && missing.includes(name)
        ? [{ message: `Cannot query field "${name}" on type "Any".`, locations: [{ line: at + 1, column: 1 }] }]
        : [];
    });
    if (unknown.length > 0) return reply(400, { errors: unknown });
    if (query.startsWith('mutation')) {
      changes.push({ query, ...(variables ? { variables } : {}) });
      return { data: {} };
    }
    queries.push(query);
    const roots = query.split('\n').flatMap((line) => /^ {2}(\w+)/.exec(line)?.[1] ?? []);
    return { data: Object.fromEntries(roots.map((root) => [root, found[root] ?? null])) };
  };
  const live = talk((text) => {
    const { type } = JSON.parse(text) as { type: string };
    if (type === 'connection_init') return [JSON.stringify({ type: 'connection_ack' })];
    if (type !== 'subscribe') return [];
    const dockerContainerStats = { id: containers[0]!.id, cpuPercent: 35, memUsage: '512MiB / 31.2GiB' };
    return [JSON.stringify({ id: '1', type: 'next', payload: { data: { dockerContainerStats } } })];
  });
  return {
    answers: {
      'POST /graphql': ({ body }: { body?: unknown }) => answer(body as Parameters<typeof answer>[0]),
      'GET /graphql': live,
    } as Record<string, unknown>,
    queries,
    changes,
    answer,
  };
}
