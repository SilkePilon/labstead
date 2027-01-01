import type { Board, Issue, Placed, SpaceNode, SpaceRoot, SpaceUnused, Task } from '@labstead/protocol';
import type { Draft, StandardKinds } from '@labstead/sdk';
import type { Home } from './homes.ts';
import { fillHouse, houseEffect, houseSum, houseTrend } from './house.ts';
import { noise, seedOf } from './noise.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const MIB = 1024 ** 2;
const GIB = 1024 ** 3;
const GB = 1e9;
type Items = { [K in keyof StandardKinds]?: Draft<StandardKinds[K]>[] };
type Machine = Draft<StandardKinds['machine']>;
type Entry = { id: string } & Record<string, unknown>;

const growing = new Map<string, number>();
export const trendAt = (kind: string, id: string, field: string, base: number, time: number): number | undefined => {
  const perDay = growing.get(`${kind} ${id} ${field}`);
  if (perDay === undefined) return houseTrend(kind, id, field, base, time);
  const days = (Date.now() - time) / DAY;
  const sway = (noise(days * 0.8 + 40, seedOf(id)) - 0.5) * Math.abs(perDay) * 2.4;
  return Math.max(0, base - days * perDay + Math.min(1, days) * sway);
};

const pageOf = (id: string, name: string, icon: string, kinds: string): Board => ({
  id,
  name,
  icon,
  auto: false,
  widgets: kinds
    .split(/\s+/)
    .filter(Boolean)
    .map((word, i): Placed => {
      const [, kind, mark, source, style] = /^([a-z]+)([-+]?)(?:@([\w-]+))?(?:#(\w+))?$/.exec(word)!;
      return {
        id: `${id}-${kind}-${i}`,
        kind: kind!,
        size: mark === '-' ? '1x1' : mark === '+' ? '2x2' : '2x1',
        ...(source && { source }),
        ...(style && { style }),
      };
    }),
});
const pages = (machine: string, volume: string, disk: string, nas: string) => [
  pageOf(
    'lab',
    'Lab',
    'server',
    `machine@${machine} machine-@${machine} internet- internet internet#traffic internet-#traffic jobs- reboot- restarts- pods- temperature- ups- power- cost- grid- jobs reboot restarts pods temperature ups power cost grid top top#cpu failover`,
  ),
  pageOf('large', 'Large', 'layers', 'machines+ load+ failover+ top+ energy+ jobs+ top+#cpu'),
  pageOf(
    'disks',
    'Disks',
    'database',
    `storage- nas-${nas && `@${nas}`} volume-@${volume} replicas- ssd-@${disk} space- cleanup- nas growth volume@${volume} volumes replicas disks space cleanup space+ cleanup+ volumes+ disks+`,
  ),
];

const runsOf = (now: number, every: number, bad: number[], count = 28) =>
  Array.from({ length: count }, (_, i) => ({
    at: now - (i + 1) * every,
    result: bad.includes(i) ? ('failed' as const) : ('succeeded' as const),
    took: 40_000 + i * 900,
  }));
function shared(items: Items, now: number, owner: string, disk: string) {
  items.internet = [
    {
      id: 'internet',
      name: 'Internet',
      state: 'online',
      since: now - 30 * DAY,
      latency: 9.4,
      download: 2.6e6,
      upload: 9e5,
      publicIp: '203.0.113.20',
      provider: 'Example Fiber',
      testedAt: now - 3 * HOUR,
      testDownload: 942e6 / 8,
      testUpload: 938e6 / 8,
    },
  ];
  items.grid = [
    {
      id: 'grid',
      name: 'Power grid',
      renewable: 58,
      carbon: 214,
      region: 'the Netherlands',
      mix: [
        { source: 'wind', share: 49 },
        { source: 'gas', share: 31 },
        { source: 'biomass', share: 9 },
        { source: 'coal', share: 7 },
        { source: 'nuclear', share: 4 },
      ],
      forecast: Array.from({ length: 24 }, (_, i) => ({
        at: Math.floor(now / HOUR) * HOUR + i * HOUR,
        renewable: Math.round(56 + 22 * Math.sin((i + 1) / 4) + noise(i, 3) * 8),
      })),
    },
  ];
  items.job = [
    ...(items.job ?? []).map((job, i) => ({ ...job, runs: runsOf(now, job.every ?? DAY, i ? [3] : [0, 17]) })),
    {
      id: 'prune',
      name: 'Prune unused images',
      state: 'succeeded',
      enabled: true,
      every: 6 * HOUR,
      nextAt: now + 3 * HOUR,
      lastAt: now - 3 * HOUR,
      runs: runsOf(now, 6 * HOUR, [9]),
    },
    {
      id: 'health',
      name: 'Health check',
      state: 'succeeded',
      enabled: true,
      every: DAY,
      nextAt: now + 11 * HOUR,
      lastAt: now - 13 * HOUR,
      runs: runsOf(now, DAY, []),
    },
    {
      id: 'trim',
      name: 'Trim disks',
      state: 'succeeded',
      enabled: false,
      every: 7 * DAY,
      lastAt: now - 4 * DAY,
      runs: runsOf(now, 7 * DAY, [3], 14),
    },
    { id: 'certificates', name: 'Renew certificates', state: 'scheduled', enabled: true, schedule: '0 4 * * 0' },
  ];
  items.unused = [
    {
      id: 'films',
      name: 'Movies nobody watched',
      type: 'media',
      size: 212 * GB,
      items: 22,
      reason: 'Not played for 14 months',
      returns: true,
    },
    {
      id: 'seeds',
      name: 'Finished downloads',
      type: 'downloads',
      size: 61 * GB,
      items: 9,
      reason: 'The same file is in the library',
      machine: owner,
    },
    {
      id: 'images',
      name: 'Unused images',
      type: 'images',
      size: 33 * GB,
      items: 41,
      reason: 'Not used by any container',
      returns: true,
    },
    { id: 'logs', name: 'Old logs', type: 'logs', size: 18 * GB, items: 130, reason: 'Rotated more than 30 days ago' },
  ];
  items.ups = [
    {
      id: 'ups',
      name: 'UPS',
      state: 'online',
      onBattery: false,
      runtime: 52 * MINUTE,
      charge: 100,
      load: 16,
      power: 82,
      input: 233,
      model: 'Back-UPS 700',
    },
  ];
  growing.set(`disk ${disk} lifeLeft`, -0.018);
}
const volumeOf = (id: string, name: string, used: number, size: number, perDay: number, more: object = {}) => {
  growing.set(`volume ${id} used`, perDay * GB);
  return { id, name, state: 'healthy' as const, used: used * GB, size: size * GB, type: 'volume' as const, ...more };
};
const guest = (id: string, name: string, host: string, more: Partial<Machine> = {}): Machine => ({
  id,
  name,
  host,
  state: 'online',
  type: 'virtual',
  cpu: 6,
  threads: 4,
  memoryUsed: 2.1 * GIB,
  memorySize: 4 * GIB,
  diskUsed: 21 * GB,
  diskSize: 64 * GB,
  os: 'Debian',
  osVersion: '13',
  ips: ['10.0.0.60'],
  bootedAt: Date.now() - 12 * DAY,
  ...more,
});

function dockerCare(home: Home, now: number) {
  const { items } = home;
  items.machine!.push({
    id: 'nas',
    name: 'NAS',
    state: 'online',
    type: 'physical',
    shape: 'nas',
    cpu: 8.5,
    threads: 4,
    memoryUsed: 2.1 * GIB,
    memorySize: 8 * GIB,
    diskUsed: 7800 * GB,
    diskSize: 14_500 * GB,
    temperature: 37,
    fan: 920,
    power: 26.2,
    bootedAt: now - 4 * DAY,
    model: 'DS923+',
    arch: 'amd64',
    os: 'Synology DSM',
    osVersion: '7.3.2',
    ips: ['10.0.0.12'],
  });
  items.pool = [
    {
      id: 'tank',
      name: 'Volume 1',
      machine: 'nas',
      state: 'healthy',
      used: 7800 * GB,
      size: 14_500 * GB,
      layout: 'RAID 5',
      disks: ['bay-1', 'bay-2', 'bay-3', 'bay-4'],
    },
  ];
  growing.set('pool tank used', 26 * GB);
  growing.set('machine mini diskUsed', 0.4 * GB);
  growing.set('machine pi diskUsed', 0.02 * GB);
  items.disk = [
    {
      id: 'mini-disk',
      name: 'nvme0n1',
      machine: 'mini',
      state: 'healthy',
      type: 'ssd',
      size: 1000 * GB,
      lifeLeft: 93,
      written: 31e12,
      temperature: 44,
      runtime: 560 * DAY,
      model: 'Samsung 980 1 TB',
    },
    {
      id: 'pi-disk',
      name: 'mmcblk0',
      machine: 'pi',
      state: 'healthy',
      type: 'card',
      size: 128 * GB,
      lifeLeft: 62,
      written: 9e12,
      temperature: 39,
      runtime: 700 * DAY,
    },
    ...[1, 2, 3, 4].map((bay) => ({
      id: `bay-${bay}`,
      name: `Bay ${bay}`,
      machine: 'nas',
      state: 'healthy' as const,
      type: 'hdd' as const,
      size: 6000 * GB,
      temperature: 35 + (bay % 3),
      runtime: 900 * DAY,
      model: 'WD Red Plus 6 TB',
    })),
  ];
  items.volume = [
    volumeOf('media', 'Media', 6120, 14_500, 24, { type: 'share', apps: ['jellyfin', 'sonarr', 'radarr'] }),
    volumeOf('photos', 'Photos', 412, 500, 2.2, { apps: ['immich'], app: 'immich', grows: true }),
    volumeOf('nextcloud', 'Nextcloud data', 186, 1000, 0.6, { app: 'nextcloud', grows: true }),
    volumeOf('paperless', 'Paperless', 12, 60, 0.02, { app: 'paperless' }),
    volumeOf('database', 'Immich database', 9.4, 20, 0, { app: 'immich', grows: true }),
    { id: 'plain', name: 'Jellyfin config', state: 'healthy', used: 3.2 * GB, type: 'folder', app: 'jellyfin' },
  ];
  shared(items, now, 'nas', 'mini-disk');
  items.powerMeter = [
    { id: 'total', name: 'Lab', power: 62, energy: 1400, measures: 'total' },
    { id: 'plug-nas', name: 'NAS plug', power: 26.2, measures: 'storage', machine: 'nas', within: 'total' },
    { id: 'network', name: 'Switch and router', power: 13.8, measures: 'network', within: 'total' },
  ];
  items.update = [
    ...(items.update ?? []),
    {
      id: 'mini-packages',
      name: 'Debian packages',
      machine: 'mini',
      state: 'scheduled',
      type: 'packages',
      installed: '13.2',
      available: '13.3',
      packages: Array.from({ length: 14 }, (_, i) => ({ name: `package-${i}`, installed: '1.0', available: '1.1' })),
      fixes: 3,
      needs: ['reboot', 'security'],
    },
  ];
  home.boards.push(...pages('mini', 'photos', 'pi-disk', 'nas'));
}
function clusterCare(home: Home, now: number) {
  const { items } = home;
  const names = items.machine!.map(({ id }) => id);
  items.disk = items.machine!.map(({ id, diskSize }, i) => ({
    id: `${id}-disk`,
    name: 'nvme0n1',
    machine: id,
    state: 'healthy' as const,
    type: 'ssd' as const,
    size: diskSize,
    lifeLeft: [61, 84, 88, 95, 96, 97, 97][i]!,
    written: [184, 71, 96, 9, 8, 6, 6][i]! * 1e12,
    temperature: 38 + ((i * 7) % 21),
    runtime: 1000 * DAY,
    ...(i === 3 && { problem: 'Reduced link speed' }),
  }));
  const owners = [
    'immich',
    'forgejo',
    'grafana',
    'nextcloud',
    'paperless',
    'jellyfin',
    'n8n',
    'prometheus',
    'loki',
    'bookstack',
  ];
  items.volume = Array.from({ length: 30 }, (_, i) => {
    const app = owners[i % owners.length]!;
    const size = [60, 20, 10, 100, 40, 20, 5, 50, 30, 10][i % 10]!;
    return volumeOf(
      `v${i}`,
      `${app}${i > 9 ? `-${Math.floor(i / 10)}` : ''}`,
      size * (0.2 + ((i * 7) % 10) / 14),
      size,
      i % 4 ? 0 : size / 320,
      {
        app,
        grows: true,
        copies: i < 18 ? 3 : 2,
        wantedCopies: i < 18 ? 3 : 2,
      },
    );
  });
  Object.assign(items.volume[7]!, { state: 'degraded', copies: 1, problem: 'One copy is offline' });
  shared(items, now, 'atlas', 'atlas-disk');
  items.machine![3]!.takesApps = false;
  for (const one of items.machine!) one.takesApps ??= true;
  Object.assign(items.machine![6]!, { rebootNeeded: true, rebootReason: 'Kernel update' });
  for (const part of items.part!)
    Object.assign(part, { memoryReserved: Math.max(128 * MIB, (part.memory ?? 0) * 0.95), image: part.app });
  const jellyfin = items.part!.find((part) => part.app === 'traefik')!;
  items.part!.push({ ...jellyfin, id: `${jellyfin.id}-b`, name: `${jellyfin.name}-b`, machine: names[4] });
  home.boards.push(...pages('castor', 'v0', 'atlas-disk', ''));
}
const words = [
  'atlas',
  'boreas',
  'castor',
  'delta',
  'echo',
  'fern',
  'gale',
  'hazel',
  'iris',
  'juno',
  'kestrel',
  'lynx',
];
function bigCare(home: Home, now: number) {
  clusterCare(home, now);
  const { items } = home;
  const first = items.machine![0]!;
  for (let i = 7; i < 20; i++)
    items.machine!.push({
      ...first,
      id: `node-${i}`,
      name: i === 9 ? 'Storage server in the basement behind the washing machine' : `${words[i % 12]} ${i}`,
      role: 'Worker',
      cpu: 5 + ((i * 13) % 70),
      memoryUsed: (3 + ((i * 5) % 12)) * GIB,
      temperature: 40 + ((i * 11) % 45),
      ...(i === 12 && {
        state: 'offline' as const,
        since: now - 3 * HOUR,
        cpu: undefined,
        memoryUsed: undefined,
        temperature: undefined,
      }),
      ...(i === 13 && {
        cpu: undefined,
        threads: undefined,
        memorySize: undefined,
        memoryUsed: undefined,
        diskUsed: undefined,
        diskSize: undefined,
        temperature: undefined,
        power: undefined,
        chip: undefined,
        arch: undefined,
        os: undefined,
      }),
    });
  for (let i = 0; i < 40; i++)
    items.machine!.push(
      guest(`guest-${i}`, `${words[i % 12]}-vm-${i}`, `node-${7 + (i % 5)}`, {
        type: i % 3 ? 'virtual' : 'container',
        state: i % 11 === 4 ? 'stopped' : 'online',
        cpu: (i * 7) % 60,
      }),
    );
  const [app, part] = [items.app!, items.part!];
  const own = app.length;
  for (let i = own; i < 300; i++) {
    const from = app[(i * 7) % own]!;
    const id = `${from.id}-${i}`;
    app.push({
      ...from,
      id,
      name: `${from.name} ${i}`,
      machines: [`node-${7 + (i % 12)}`],
      state: 'running',
      memory: (40 + ((i * 97) % 1900)) * MIB,
      problem: undefined,
    });
    part.push({
      id: `${id}-pod`,
      name: `${id}-pod`,
      app: id,
      machine: `node-${7 + (i % 12)}`,
      state: i % 97 === 5 ? 'down' : 'running',
      type: 'pod',
      cpu: 0.02,
      memory: (40 + ((i * 97) % 1900)) * MIB,
      memoryReserved: 300 * MIB,
      image: from.id,
    });
  }
  for (let i = 30; i < 200; i++)
    items.volume!.push(
      volumeOf(`v${i}`, `volume-with-a-rather-long-generated-name-${i}`, 4 + (i % 50), 60, i % 9 ? 0 : 0.3, {
        grows: i % 2 === 0,
      }),
    );
  for (let i = 0; i < 30; i++)
    items.job!.push({
      id: `job-${i}`,
      name: `Nightly job ${i}`,
      state: i % 13 === 2 ? 'failed' : 'succeeded',
      enabled: true,
      every: DAY,
      nextAt: now + i * HOUR,
      lastAt: now - i * HOUR,
      problem: i % 13 === 2 ? 'Exit code 1' : undefined,
    });
}
function tinyCare(home: Home, now: number) {
  const { items } = home;
  const keep = new Set(['caddy', 'jellyfin', 'vaultwarden']);
  items.machine = [
    {
      id: 'mini',
      name: 'homeserver',
      state: 'online',
      type: 'physical',
      cpu: 3,
      memorySize: 8 * GIB,
      memoryUsed: 1.2 * GIB,
    },
  ];
  items.app = items
    .app!.filter(({ id }) => keep.has(id))
    .map((one) => ({ ...one, machines: ['mini'], memoryLimit: undefined }));
  items.part = items.part!.filter(({ app }) => keep.has(app ?? ''));
  for (const kind of Object.keys(items))
    if (!['machine', 'app', 'part', 'platform'].includes(kind)) delete items[kind as 'app'];
  home.issues = [];
  home.boards = [
    pageOf('home', 'Home', 'home', 'cpu memory apps machines+ load+'),
    ...pages('mini', 'none', 'none', '').slice(0, now ? 3 : 0),
  ];
}
export function furnish(home: Home, name: string, now: number) {
  (({ cluster: clusterCare, big: bigCare, tiny: tinyCare }) as Record<string, typeof dockerCare>)[name]?.(home, now);
  if (!['cluster', 'big', 'tiny'].includes(name)) dockerCare(home, now);
  fillHouse(home, name, now);
}

const titles = [
  'Low Tide',
  'Caminandes',
  'Cosmos Laundromat',
  'Quiet Harbor',
  'Northern Signal',
  'Paper Orchard',
  'Second Lantern',
  'Amber Meridian',
  'Distant Station',
  'Silver Garden',
  'Winter Letters',
  'Salt Frontier',
  'Slow Echo',
  'Golden Bridge',
  'Hidden Valley',
];
const film = [
  'Sintel',
  'Tears of Steel',
  'Spring',
  'Agent 327',
  'Big Buck Bunny',
  'Elephants Dream',
  'Coffee Run',
  'Hero',
];
const spreadOf = (total: number, count: number, slope: number, salt: number) => {
  const raw = Array.from({ length: count }, (_, i) => (0.75 + noise(i * 1.7, salt) * 0.5) / (i + 2.4) ** slope);
  const sum = raw.reduce((n, v) => n + v, 0);
  return raw.map((v) => (v / sum) * total);
};
function library(
  id: string,
  total: number,
  count: number,
  named: number,
  names: string[],
  now: number,
  inner: number,
): SpaceNode[] {
  const own = spreadOf(total * 0.6, named, 0.5, named).map((bytes, i): SpaceNode => {
    const idle = [2, 20, 120, 260, 5][i % 5]!;
    return {
      id: `${id}-${i}`,
      name: names[i] ?? `${names[i % names.length]} ${Math.floor(i / names.length) + 1}`,
      bytes: bytes * GB,
      used: now - idle * DAY,
      ...(i === 2 && { live: true }),
      ...(inner && {
        kids: spreadOf(bytes, inner, 0.15, i).map((part, k) => ({
          id: `${id}-${i}-${k}`,
          name: `Season ${k + 1}`,
          bytes: part * GB,
          used: now - (idle + k * 30) * DAY,
        })),
      }),
    };
  });
  return [
    ...own,
    { id: `${id}~`, name: 'Smaller items', bytes: total * 0.4 * GB, used: null, count: count - named, more: true },
  ];
}
function treeOf(now: number, gone: ReadonlySet<string>): SpaceNode[] {
  const plain = (id: string, list: [string, number, number, string?][]): SpaceNode[] =>
    list
      .filter(([, , , waste]) => !waste || !gone.has(waste))
      .map(([name, size, idle, waste], i) => ({
        id: `${id}-${i}`,
        name,
        bytes: size * GB,
        used: null,
        changed: now - idle * DAY,
        ...(waste && { unused: true, note: 'Not used any more' }),
      }));
  const years: [string, number, number][] = [0.24, 0.21, 0.18, 0.13, 0.1, 0.14].map((part, i) => [
    i === 5 ? 'Before 2022' : String(2026 - i),
    part * 412,
    [1, 14, 120, 120, 280, 280][i]!,
  ]);
  const films = library('movies', gone.has('films') ? 2368 : 2368, 1284, 26, film, now, 0);
  if (!gone.has('films'))
    films.push({
      id: 'movies-old',
      name: 'Movies nobody watched',
      bytes: 212 * GB,
      used: null,
      unused: true,
      note: 'Not played for 14 months',
    });
  const list: SpaceNode[] = [
    {
      id: 'series',
      name: 'Series',
      type: 'series',
      icon: 'tv',
      logo: 'sonarr',
      bytes: 3540 * GB,
      used: null,
      count: 212,
      added: 412 * GB,
      kids: library('series', 3540, 212, 30, titles, now, 5),
    },
    {
      id: 'movies',
      name: 'Movies',
      type: 'movies',
      icon: 'film',
      logo: 'radarr',
      bytes: 0,
      used: null,
      count: 1284,
      added: 236 * GB,
      kids: films,
    },
    {
      id: 'photos',
      name: 'Photos',
      type: 'photos',
      icon: 'picture',
      logo: 'immich',
      bytes: 0,
      used: null,
      count: 41_200,
      added: 11 * GB,
      kids: plain('photos', years),
    },
    {
      id: 'files',
      name: 'Files',
      type: 'files',
      icon: 'folder',
      logo: 'nextcloud',
      bytes: 0,
      used: null,
      count: 18_240,
      added: 6 * GB,
      kids: plain('files', [
        ['Alex', 84, 1],
        ['Sam', 62, 2],
        ['Shared', 40, 20],
      ]),
    },
    {
      id: 'downloads',
      name: 'Downloads',
      type: 'downloads',
      icon: 'download',
      logo: 'qbittorrent',
      bytes: 0,
      used: null,
      count: 31,
      added: 52 * GB,
      kids: plain('downloads', [
        ['Finished downloads', 61, 34, 'seeds'],
        ['Seeding', 44, 1],
        ['Incomplete', 43, 0],
      ]),
    },
    {
      id: 'containers',
      name: 'Containers',
      type: 'containers',
      icon: 'package',
      bytes: 0,
      used: null,
      kids: plain('containers', [
        ['Images and containers', 31, 1],
        ['Unused images', 33, 90, 'images'],
        ['Volumes', 18, 1],
      ]),
    },
    {
      id: 'apps',
      name: 'App data',
      type: 'apps',
      icon: 'apps',
      bytes: 0,
      used: null,
      count: 9200,
      kids: plain('apps', [
        ['Jellyfin', 21, 1],
        ['Immich', 9, 1],
        ['Paperless', 3, 2],
      ]),
    },
    {
      id: 'other',
      name: 'Other',
      type: 'other',
      icon: 'drive',
      bytes: 0,
      used: null,
      kids: plain('other', [
        ['Old logs', 18, 60, 'logs'],
        ['System', 21, 1],
      ]),
    },
  ];
  for (const one of list) one.bytes = one.kids!.reduce((sum, kid) => sum + kid.bytes, 0);
  return list;
}

interface Deps {
  name: string;
  now: number;
  list: (topic: string) => Map<string, Entry>;
  put: (topic: string, entries: Entry[], gone?: string[]) => void;
  tell: (topic: string) => void;
  work: (what: string, action: string, on: Entry | undefined, steps: string[], end: () => void) => Task;
  before: Record<string, (input: any, who: any) => unknown>;
}
export function createCare({ name, now, list, put, tell, work, before }: Deps) {
  const gone = new Set<string>();
  let version = 1;
  let scanned = now - 2 * HOUR;
  let busy = false;
  const has = () => list('items:unused').size > 0 || gone.size > 0;
  const roots = (): SpaceRoot[] => {
    if (!has()) return [];
    const kids = treeOf(now, gone);
    const used = kids.reduce((sum, { bytes }) => sum + bytes, 0);
    const root = {
      id: 'nas:/volume1',
      name: 'Volume 1',
      machine: 'nas',
      total: 14_500 * GB,
      free: 14_500 * GB - used,
      scanned,
      since: now - 30 * DAY,
      state: busy ? ('busy' as const) : ('ready' as const),
    };
    const system: SpaceNode[] = [
      {
        id: 'sys-apps',
        name: 'App data',
        type: 'apps',
        icon: 'apps',
        bytes: 120 * GB,
        used: null,
        count: 3000,
        kids: [{ id: 'sys-db', name: 'Databases', bytes: 120 * GB, used: null, changed: now - DAY }],
      },
      {
        id: 'sys-other',
        name: 'Other',
        type: 'other',
        icon: 'drive',
        bytes: 64 * GB,
        used: null,
        kids: [{ id: 'sys', name: 'System', bytes: 64 * GB, used: null }],
      },
    ];
    return [
      { ...root, tree: { id: root.id, name: root.name, bytes: used, used: null, kids } },
      ...(name === 'docker'
        ? [
            {
              id: 'mini:/',
              name: 'System disk',
              machine: 'mini',
              total: 1000 * GB,
              free: 816 * GB,
              scanned,
              since: now - 30 * DAY,
              state: 'ready' as const,
              tree: { id: 'mini:/', name: 'System disk', bytes: 184 * GB, used: null, kids: system },
            },
          ]
        : []),
    ];
  };
  const waste = (): SpaceUnused[] =>
    [...list('items:unused').values()].map((one) => ({
      id: one.id,
      name: String(one.name),
      reason: one.reason as string,
      type: String(one.type),
      bytes: Number(one.size),
      count: one.items as number,
      returns: Boolean(one.returns),
      from: one.id === 'logs' || one.id === 'seeds' ? 'scan' : 'plugin',
    }));
  const moved = () => {
    version++;
    tell('space');
  };
  const sums = ({ of, from, by }: { of: { kind: string; id: string; field: string }[]; from: number; by: string }) => {
    const size = by === 'day' ? DAY : HOUR;
    const count = Math.ceil((Date.now() - from) / size);
    return of.map((target) => {
      const item = list(`items:${target.kind}`).get(target.id);
      const seed = seedOf(target.id);
      return {
        ...target,
        list: Array.from({ length: count }, (_, i) => {
          const time = from + i * size;
          const back = count - 1 - i;
          const part = back === 0 && by === 'day' ? 0.9 : 1;
          const sum =
            target.field === 'power'
              ? time < now - 300 * DAY
                ? null
                : Number(item?.power ?? 0) * 24 * part * (0.8 + noise(i * 0.8, seed) * 0.45)
              : target.field === 'restarts'
                ? item?.state === 'down'
                  ? back < 7
                    ? 9 + ((i * 5) % 12)
                    : 0
                  : noise(i * 3.1, seed) > 0.9
                    ? 1
                    : 0
                : (houseSum(target.field, item, time, by) ?? 0);
          return { time, sum, mean: null, low: null, high: null };
        }),
      };
    });
  };
  const change = (kind: string, id: string, next: object) => {
    const item = list(`items:${kind}`).get(id);
    if (item) put(`items:${kind}`, [{ ...item, ...next }]);
  };
  const effects: Record<string, (kind: string, id: string, input: any) => void> = {
    expand: (kind, id, { size }) => change(kind, id, { size }),
    enable: (kind, id) => change(kind, id, { enabled: true }),
    disable: (kind, id) => change(kind, id, { enabled: false }),
    pauseApps: (kind, id) => change(kind, id, { takesApps: false }),
    allowApps: (kind, id) => change(kind, id, { takesApps: true }),
    test: (kind, id) => change(kind, id, { testedAt: Date.now(), testDownload: 944e6 / 8, testUpload: 939e6 / 8 }),
    reboot: (kind, id) =>
      change(kind, id, { state: 'online', bootedAt: Date.now(), rebootNeeded: false, rebootAt: undefined }),
    shutdown: (kind, id) => change(kind, id, { state: 'stopped', since: Date.now() }),
  };
  const calls: Record<string, (input: any, who: any) => unknown> = {
    'series.sums': sums,
    'space.roots': roots,
    'space.open': ({ root, id }: { root: string; id: string }) =>
      roots()
        .find((one) => one.id === root)
        ?.tree.kids?.find((one) => one.id === id),
    'space.unused': waste,
    'space.paths': () =>
      Array.from({ length: 9 }, (_, i) => ({
        path: `/volume1/downloads/complete/Quiet.Harbor.S01E0${i + 1}.2160p.mkv`,
        bytes: (9 - i) * 1.3 * GB,
      })),
    'space.scan': () => {
      busy = true;
      moved();
      return work('Measure disk usage', 'space.scan', undefined, ['Looking for disks', 'Measuring Volume 1'], () => {
        busy = false;
        scanned = Date.now();
        moved();
      });
    },
    'space.clean': ({ ids }: { ids: string[] }) =>
      ids.map((id) => {
        const item = list('items:unused').get(id);
        return work(`Delete ${item?.name}`, 'space.clean', item, ['Deleting…'], () => {
          gone.add(id);
          put('items:unused', [], [id]);
          moved();
        });
      }),
    'issues.past': (): Partial<Issue>[] => [
      {
        id: 'past-1',
        rule: 'internet.offline',
        tone: 'bad',
        title: 'Internet is offline',
        since: now - 41 * DAY,
        ended: now - 41 * DAY + 31 * MINUTE,
      },
    ],
    'alerts.mute': ({ id, until }: { id: string | null; until: number | null }) => {
      if (id) put('mutes', until === null ? [] : [{ id, until }], until === null ? [id] : []);
    },
    'actions.run': (input, who) => {
      const effect = effects[input.action];
      const item = list(`items:${input.kind}`).get(input.id);
      const mine =
        item &&
        houseEffect(input.kind, input.action, item, input.input, (next) =>
          next ? change(input.kind, input.id, next) : put(`items:${input.kind}`, [], [input.id]),
        );
      if (mine) return work(`${input.action} ${item.name}`, input.action, item, ['Working…'], mine);
      if (!effect || !item) return before['actions.run']!(input, who);
      if (input.action === 'reboot') change(input.kind, input.id, { state: 'starting' });
      return work(`${input.action} ${item.name}`, input.action, item, ['Working…'], () =>
        effect(input.kind, input.id, input.input),
      );
    },
  };
  return {
    calls,
    docs: {
      space: () => ({
        busy,
        version,
        next: now + 9 * HOUR,
        unused: waste().reduce((sum, { bytes }) => sum + bytes, 0),
        roots: roots().map(({ tree: _tree, ...head }) => head),
      }),
    },
  };
}
