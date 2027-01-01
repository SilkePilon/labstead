import type {
  OtherUpdater,
  Past,
  Task,
  Tracked,
  UpdateCheck,
  UpdateFile,
  UpdateNeed,
  UpdatePolicy,
  UpdateRules,
  UpdateStep,
  Waiting,
} from '@labstead/protocol';
import { sayingOf } from '../../../plugins/demo/src/said.ts';
import { noise, seedOf } from './noise.ts';
import type { Lines } from './task-log.ts';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const MB = 1e6;
type Entry = { id: string } & Record<string, unknown>;
type Tile = [icon: string, name: string, value: string, note?: string, result?: 'look' | 'stop'];

const both: Tile = ['cpu', 'Compatibility', 'Supported', 'amd64 and arm64'];
const back = (note = 'About 1 minute'): Tile => ['undo', 'Rollback', 'Supported', note];
const noBack = (note: string): Tile => ['undo', 'Rollback', 'Not supported', note, 'look'];
const same = (count: number): Tile => ['sliders', 'Configuration', 'No changes', `${count} options checked`];
const known = (open: string, note?: string): Tile => ['bug', 'Known issues', open, note];
const size = (text: string, note?: string): Tile => ['download', 'Download size', text, note];

interface Spec {
  id: string;
  name?: string;
  on?: Waiting['target']['kind'];
  type?: Waiting['type'];
  size: NonNullable<Waiting['size']>;
  from: string;
  to: string;
  days: number | null;
  state: Waiting['state'];
  grade?: Waiting['grade'];
  needs: UpdateNeed[];
  verdict?: string;
  notes: string[];
  tiles: Tile[];
  affects?: string[];
  down?: number[];
  packages?: number;
  machines?: string[];
  after?: string;
  move?: Waiting['move'];
  image?: string;
  file?: UpdateFile;
  takes?: number;
  undo?: boolean;
  fails?: string;
}
const fedora = ['atlas', 'boreas', 'castor'];
const pis = ['delta', 'echo', 'fern', 'gale'];
const shared: Spec[] = [
  {
    id: 'immich',
    size: 'major',
    from: '2.10.1',
    to: '3.0.0',
    days: 9,
    state: 'review',
    needs: ['oneway', 'files', 'restart'],
    verdict: 'File changes required',
    notes: [
      'Breaking: MACHINE_LEARNING_PRELOAD__CLIP removed, replaced by __TEXTUAL and __VISUAL',
      'Breaking: pgvecto.rs support removed, VectorChord required',
      'Breaking: old timeline removed from the mobile app',
    ],
    tiles: [
      ['alert', 'Breaking changes', '3 changes', '1 setting to replace', 'look'],
      noBack('Changes the database'),
      ['database', 'Database', 'Supported', 'VectorChord installed'],
      both,
      known('6 open', '4 in the previous release'),
      size('1.2 GB'),
    ],
    down: [60, 2880, 60, 45, 60],
    image: 'ghcr.io/immich-app/immich-server',
    takes: 15,
    undo: false,
  },
  {
    id: 'nextcloud',
    size: 'major',
    from: '33.0.2',
    to: '34.0.0',
    days: 21,
    state: 'review',
    needs: ['oneway', 'config', 'restart'],
    verdict: 'No rollback',
    notes: [
      'PHP 8.5 is required, included in the image',
      'Deck and Tables are disabled until they support 34',
      'Faster file listing in large folders',
    ],
    tiles: [
      ['sliders', 'Extensions', '2 of 11 disabled', 'Deck and Tables', 'look'],
      noBack('Changes the database'),
      ['database', 'Database', 'Supported', 'MariaDB 11.8'],
      both,
      known('11 open', '7 in the previous release'),
      size('540 MB'),
    ],
    down: [120, 360, 120, 180, 120],
    image: 'docker.io/library/nextcloud',
    takes: 8,
    undo: false,
  },
  {
    id: 'vaultwarden',
    size: 'patch',
    from: '1.36.0',
    to: '1.36.1',
    days: 1,
    state: 'scheduled',
    needs: ['security', 'restart'],
    notes: ['Security: collection names were visible to all organization members', 'Updated web vault'],
    tiles: [
      ['shield', 'Security', '1 fix', 'Moderate severity'],
      known('None reported'),
      both,
      same(9),
      back('About 20 seconds'),
      size('72 MB'),
    ],
    down: [10, 10, 12, 10, 10],
    image: 'docker.io/vaultwarden/server',
    takes: 1,
  },
  {
    id: 'paperless',
    size: 'patch',
    from: '2.20.4',
    to: '2.20.5',
    days: 2,
    state: 'scheduled',
    needs: ['restart'],
    notes: [],
    tiles: [
      ['alert', 'Breaking changes', 'Unknown', 'No release notes'],
      both,
      same(14),
      known('1 open'),
      back(),
      size('620 MB'),
    ],
    down: [40, 40, 45, 40, 40],
    image: 'ghcr.io/paperless-ngx/paperless-ngx',
    takes: 2,
    fails: 'Paperless is down: the database connection was refused',
  },
];
const docker: Spec[] = [
  ...shared,
  {
    id: 'debian',
    name: 'Debian packages',
    on: 'machine',
    type: 'packages',
    size: 'packages',
    from: '13.3',
    to: '13.4',
    days: 5,
    state: 'review',
    needs: ['reboot', 'security'],
    verdict: 'Reboot required',
    notes: [],
    tiles: [
      ['reboot', 'Reboot', 'Required', 'New kernel', 'look'],
      ['shield', 'Security', '4 fixes', 'OpenSSL and curl'],
      ['server', 'Affected', '17 apps', 'All apps on this machine', 'look'],
      back('Previous kernel is kept'),
      size('184 MB'),
    ],
    machines: ['mini'],
    affects: ['jellyfin', 'immich', 'homeassistant', 'nextcloud', 'caddy', 'adguard', 'sonarr'],
    packages: 31,
    down: [120, 115, 130, 120, 125],
    takes: 5,
  },
  {
    id: 'jellyfin',
    size: 'patch',
    from: '10.12.3',
    to: '10.12.4',
    days: 3,
    state: 'scheduled',
    needs: ['sessions', 'restart'],
    notes: ['Fix subtitle timing on Android TV', 'Fix library scan on network folders'],
    tiles: [
      ['play', 'Active streams', '2 streams', 'Installs on idle'],
      same(21),
      both,
      known('2 open'),
      back(),
      size('410 MB'),
    ],
    down: [30, 30, 25, 30, 30],
    image: 'docker.io/jellyfin/jellyfin',
    takes: 2,
  },
  {
    id: 'caddy',
    size: 'patch',
    from: '2.11.2',
    to: '2.11.3',
    days: 6,
    state: 'scheduled',
    needs: ['restart'],
    notes: ['Fix HTTP/3 connection migration', 'Updated Go to 1.26.1'],
    tiles: [both, same(17), known('None reported'), back('About 10 seconds'), size('24 MB')],
    down: [2, 2, 3, 2, 2],
    image: 'docker.io/library/caddy',
    takes: 1,
  },
  {
    id: 'nextcloud/mariadb',
    name: 'MariaDB for Nextcloud',
    size: 'major',
    from: '11.8',
    to: '12.2',
    days: 34,
    state: 'blocked',
    needs: ['build'],
    verdict: 'Requires Nextcloud 34',
    notes: ['New release model with yearly LTS versions', 'Removes old authentication plugins'],
    tiles: [
      ['cpu', 'Compatibility', 'Not supported', 'Requires Nextcloud 34', 'stop'],
      noBack('After the first start'),
      known('2 open', '5 in the previous release'),
    ],
    after: 'nextcloud',
    image: 'docker.io/library/mariadb',
    undo: false,
  },
];
const cluster: Spec[] = [
  {
    id: 'longhorn',
    type: 'chart',
    size: 'minor',
    from: '1.12.0',
    to: '1.13.1',
    days: 15,
    state: 'review',
    needs: ['oneway', 'restart'],
    verdict: 'No rollback',
    notes: [
      'All clusters must run Kubernetes v1.34 or later',
      'Controllers moved to longhorn-global-manager, uses less memory',
      'Fixes a node that could not be removed',
      'V1 iSCSI rule removed from the default network policy',
    ],
    tiles: [
      noBack('After the engine upgrade'),
      ['database', 'Volumes', '30 healthy', 'All replicas online'],
      both,
      same(14),
      known('4 open', '6 in the previous release'),
      size('212 MB', 'Per machine'),
    ],
    down: [0, 0, 15, 0, 0],
    takes: 20,
    undo: false,
  },
  {
    id: 'k3s',
    name: 'k3s',
    on: 'platform',
    type: 'platform',
    size: 'minor',
    from: '1.35.5',
    to: '1.36.4',
    days: 21,
    state: 'review',
    needs: ['breaking', 'restart'],
    verdict: 'Breaking changes',
    notes: [
      'Kubernetes 1.36.4',
      'Endpoints v1 is deprecated, use EndpointSlice',
      'Servers first, then agents',
      'Newer containerd and CoreDNS',
    ],
    tiles: [
      ['alert', 'Breaking changes', '1 deprecated API', 'Endpoints v1', 'look'],
      ['server', 'Failover capacity', 'Sufficient', 'Tolerates 1 machine'],
      both,
      known('12 open', '15 in the previous release'),
      back('Per machine'),
      size('78 MB', 'Per machine'),
    ],
    machines: [...fedora, ...pis],
    affects: ['qbittorrent', 'n8n', 'shop'],
    down: [60],
    takes: 40,
  },
  {
    id: 'fedora',
    name: 'Fedora packages',
    on: 'platform',
    type: 'packages',
    size: 'packages',
    from: '12 Dec',
    to: '30 Dec',
    days: 9,
    state: 'review',
    needs: ['reboot', 'security'],
    verdict: 'Reboot required',
    notes: ['kernel 7.3.9 to 7.3.11', 'openssl 3.5.6 to 3.5.7, fixes 1 vulnerability, high'],
    tiles: [
      ['reboot', 'Reboot', 'Required', '3 machines', 'look'],
      ['shield', 'Security', '4 fixes', 'High severity'],
      ['server', 'Failover capacity', 'Sufficient', 'Tolerates 1 machine'],
      ['package', 'Kernel', '7.3.11', '7.3.9 installed'],
      back('Previous kernel'),
      size('640 MB', 'Per machine'),
    ],
    machines: fedora,
    affects: ['forgejo', 'n8n'],
    packages: 214,
    takes: 30,
  },
  ...shared,
  {
    id: 'grafana',
    size: 'patch',
    from: '13.1.0',
    to: '13.1.1',
    days: 2,
    state: 'scheduled',
    needs: ['security', 'restart'],
    notes: [
      'Security: fixes 1 vulnerability, medium',
      'Dashboards: fixes slow loading with many panels',
      'Alerting: keeps silences after a restart',
    ],
    tiles: [
      ['shield', 'Security', '1 fix', 'Medium severity'],
      both,
      same(31),
      known('2 open', '8 in the previous release'),
      back(),
      size('517 MB'),
    ],
    down: [60, 60, 75, 60, 60],
    image: 'docker.io/grafana/grafana',
    takes: 3,
  },
  {
    id: 'forgejo',
    size: 'minor',
    from: '15.0.2',
    to: '15.1.0',
    days: 3,
    state: 'blocked',
    needs: ['build', 'oneway'],
    verdict: 'No compatible build',
    notes: ['New calendar view', 'Database migration on first start'],
    tiles: [
      ['cpu', 'Compatibility', 'No arm64 image', 'Runs on Delta', 'stop'],
      noBack('Database migration'),
      same(22),
      known('1 open', '2 in the previous release'),
      size('263 MB'),
    ],
    move: { machine: 'atlas', name: 'Atlas' },
    image: 'codeberg.org/forgejo/forgejo',
    down: [120, 120, 135],
    undo: false,
  },
  {
    id: 'authentik',
    size: 'minor',
    from: '2026.12.0',
    to: '2026.12.2',
    days: 12,
    state: 'blocked',
    needs: ['retired', 'files'],
    verdict: 'Image no longer maintained',
    notes: [
      'This image gets no new versions. Replaced by a server image and a worker image',
      'Upgrade one minor version at a time',
    ],
    tiles: [
      ['retired', 'Image', 'Deprecated', 'Last update on 12 June', 'stop'],
      ['fileedit', 'Files', '2 to change', 'apps/authentik', 'look'],
      both,
      back(),
      size('126 MB'),
    ],
    down: [60],
    image: 'ghcr.io/goauthentik/server',
    takes: 3,
  },
];
const history: [id: string, from: string, to: string, back: number, down: number, memory: [number, number]][] = [
  ['homeassistant', '2026.12.3', '2026.12.4', 2, 45, [661, 638]],
  ['stirling', '2.4.0', '2.4.1', 4, 30, [612, 604]],
  ['sonarr', '4.0.17', '4.0.18', 4, 15, [224, 221]],
  ['radarr', '6.1.0', '6.1.1', 4, 15, [236, 239]],
  ['immich', '2.10.0', '2.10.1', 8, 20, [1242, 1136]],
  ['jellyfin', '10.12.2', '10.12.3', 10, 0, [797, 796]],
  ['qbittorrent', '5.2.2', '5.2.3', 12, 20, [242, 244]],
];

const stepsOf = (git: boolean, plugin: boolean): UpdateStep[] => {
  const rows: [UpdateStep['id'], string, string][] = plugin
    ? [
        ['install', 'download', 'Installed'],
        ['start', 'restart', 'Started'],
        ['verify', 'eye', 'Verified'],
      ]
    : git
      ? [
          ['write', 'commit', 'Committed'],
          ['sync', 'sync', 'Synced'],
          ['start', 'restart', 'Started'],
          ['verify', 'eye', 'Verified'],
        ]
      : [
          ['write', 'fileedit', 'File changed'],
          ['install', 'download', 'Downloaded'],
          ['start', 'restart', 'Started'],
          ['verify', 'eye', 'Verified'],
        ];
  return rows.map(([id, icon, name]) => ({ id, icon, name, state: 'waiting' }));
};
const fixed: UpdateFile[] = [
  {
    path: '/srv/stacks/immich/compose.yaml',
    before:
      'services:\n  immich:\n    image: ghcr.io/immich-app/immich-server:v2.10.1\n    environment:\n      TZ: Europe/Amsterdam\n      MACHINE_LEARNING_PRELOAD__CLIP: ViT-B-32__openai\n',
    after:
      'services:\n  immich:\n    image: ghcr.io/immich-app/immich-server:v3.0.0\n    environment:\n      TZ: Europe/Amsterdam\n      MACHINE_LEARNING_PRELOAD__CLIP__TEXTUAL: ViT-B-32__openai\n      MACHINE_LEARNING_PRELOAD__CLIP__VISUAL: ViT-B-32__openai\n',
  },
];

interface Tools {
  taskLog: Lines;
  long: number;
  home: string;
  count: string;
  now: number;
  pace: number;
  list: (topic: string) => Map<string, Entry>;
  put: (topic: string, entries: Entry[], gone?: string[]) => void;
  tell: (topic: string) => void;
  work: (
    what: string,
    action: string,
    on: Entry | undefined,
    steps: string[],
    end: () => void,
    kind?: Task['kind'],
  ) => Task;
  refuse: (status: number, text: string) => Error;
  before: Record<string, (input: any, who: any) => unknown>;
}

export function createUpdates({ taskLog, long, home, count, now, pace, list, put, tell, work, refuse, before }: Tools) {
  const git = home !== 'docker';
  const specs = git ? cluster : docker;
  const app = (id: string) => list('items:app').get(id);
  const fileOf = ({ id, type, image, from, to }: Spec): UpdateFile[] => {
    const name = id.split('/')[0]!;
    if (type === 'chart')
      return [
        {
          path: `bootstrap/applications/${name}.yaml`,
          before: `spec:\n  source:\n    chart: ${name}\n    targetRevision: ${from}\n`,
          after: `spec:\n  source:\n    chart: ${name}\n    targetRevision: ${to}\n`,
        },
      ];
    if (!image) return [];
    return [
      {
        path: git ? `apps/${name}/deployment.yaml` : `/srv/stacks/${name}/compose.yaml`,
        before: `services:\n  ${name}:\n    image: ${image}:${from}\n    restart: unless-stopped\n`,
        after: `services:\n  ${name}:\n    image: ${image}:${to}\n    restart: unless-stopped\n`,
      },
    ];
  };
  let rules: UpdateRules = {
    small: 'auto',
    major: 'manual',
    security: true,
    age: 0,
    window: { from: '03:00', to: '05:00' },
    parallel: 1,
    group: true,
    failure: 'tell',
  };
  const policies: Record<string, UpdatePolicy> = { nextcloud: { how: 'manual' } };
  const service = git ? 'renovate' : 'watchtower';
  let manager = { other: service, first: 'unknown' }[count] ?? 'site';
  let takenAt: number | undefined;
  let checked = now - 4 * MINUTE;
  let checking = false;

  const night = () => {
    const at = new Date();
    at.setHours(3, 0, 0, 0);
    return at.getTime() > Date.now() ? at.getTime() : at.getTime() + DAY;
  };
  const cardOf = (spec: Spec): Waiting => {
    const own = app(spec.id.split('/')[0]!);
    const grade = spec.grade ?? (spec.state === 'review' ? 'look' : spec.state === 'blocked' ? 'stop' : 'ok');
    const logo = spec.on === 'platform' && spec.type === 'platform' ? 'kubernetes' : spec.on ? undefined : own?.logo;
    const plugin = Boolean(spec.on);
    return {
      id: spec.id,
      tracked: spec.id,
      target: {
        kind: spec.on ?? 'app',
        id: spec.on === 'machine' ? spec.machines![0]! : (own?.id ?? spec.id),
        name: spec.name ?? String(own?.name ?? spec.id),
        ...(logo ? { logo: String(logo) } : {}),
      },
      type: spec.type ?? 'app',
      size: spec.size,
      installed: spec.from,
      available: spec.to,
      releasedAt: spec.days === null ? null : now - spec.days * DAY,
      state: spec.state,
      grade,
      needs: spec.needs,
      verdict: spec.verdict ?? 'All checks passed',
      checks: spec.tiles.map(
        ([icon, name, value, note, result], i): UpdateCheck => ({
          id: `${name}-${i}`,
          icon,
          name,
          value,
          ...(note && { note }),
          result: result ?? 'ok',
        }),
      ),
      notes: spec.notes.length ? { text: spec.notes, link: 'https://example.com/releases' } : null,
      ...(spec.packages && {
        packages: Array.from({ length: spec.packages }, (_, i) => ({
          name:
            ['linux-image-amd64', 'openssl', 'curl', 'libssl3t64', 'tzdata', 'ca-certificates'][i] ?? `package-${i}`,
          installed: `1.${i}.0`,
          available: `1.${i}.1`,
          security: i > 0 && i < 4,
        })),
      }),
      download: 200 * MB,
      machines: spec.machines ?? ['mini'],
      affects: spec.affects ?? (own ? [own.id] : []),
      downtime: {
        expected: spec.down ? [...spec.down].sort((a, b) => a - b)[Math.floor(spec.down.length / 2)]! * SECOND : null,
        last: (spec.down ?? []).map((seconds) => seconds * SECOND),
      },
      files: plugin ? [] : fileOf(spec),
      takes: spec.takes ? spec.takes * MINUTE : null,
      plannedAt: spec.state === 'scheduled' ? night() : null,
      ...(spec.state === 'scheduled' && { planned: spec.needs.includes('sessions') ? 'idle' : 'rule' }),
      steps: [],
      undo: spec.undo ?? true,
      ...(spec.after && { after: spec.after }),
      ...(spec.move && { move: spec.move }),
    };
  };
  const cards = new Map<string, Waiting>();
  const firsts =
    count === 'none'
      ? []
      : count === 'one'
        ? specs.filter(({ id }) => id === 'vaultwarden')
        : count === 'other' || count === 'first'
          ? []
          : specs;
  for (const spec of firsts) cards.set(spec.id, cardOf(spec));
  if (count === 'many')
    for (let i = 0; i < 80 - firsts.length; i++) {
      const from = specs[i % specs.length]!;
      const own = [...list('items:app').values()][i % list('items:app').size]!;
      const card = cardOf({ ...from, id: `${own.id}-${i}`, name: `${own.name} ${i + 2}`, after: undefined });
      cards.set(card.id, {
        ...card,
        target: {
          ...card.target,
          logo: String(own.logo ?? ''),
          name:
            i === 3 ? 'A very long name of an app that somebody gave to a container by hand' : `${own.name} ${i + 2}`,
        },
        ...(i === 3 && {
          available: '2027.01.01-nightly-build.20270101.4f9e2c1a7b',
          verdict: 'Requires a newer version of the database that is not installed yet',
        }),
      });
    }
  const publish = (...changed: Waiting[]) => put('waiting', changed as unknown as Entry[]);
  for (const card of cards.values()) list('waiting').set(card.id, card as unknown as Entry);
  const save = (id: string, next: Partial<Waiting>) => {
    const card = { ...(list('waiting').get(id) as unknown as Waiting), ...next };
    publish(card);
    return card;
  };
  const get = (id: string) => {
    const card = list('waiting').get(id) as unknown as Waiting | undefined;
    if (!card) throw refuse(404, 'This update is not offered anymore');
    return card;
  };

  const past: Past[] =
    count === 'none'
      ? []
      : history.flatMap(([id, from, to, days, down, memory], i) => {
          const own = app(id);
          if (!own) return [];
          const at = now - days * DAY - (i % 3) * 11 * MINUTE;
          return [
            {
              id: `past-${id}`,
              target: { kind: 'app', id, name: String(own.name), logo: String(own.logo) },
              type: 'app',
              size: 'patch',
              installed: from,
              available: to,
              startedAt: at - 3 * MINUTE,
              endedAt: at + 30 * MINUTE,
              automatic: i % 3 !== 1,
              state: i === 5 ? 'rolledBack' : 'installed',
              downtime: down * SECOND,
              steps: stepsOf(git, false).map((step, n) => ({
                ...step,
                state: 'done',
                at: at + (n - 2) * MINUTE,
                ...(step.id === 'verify' && { text: 'No new errors' }),
              })),
              files: fileOf({ ...shared[0]!, id, image: `docker.io/example/${id}`, from, to }),
              effect: {
                memory: [memory[0] * 1024 ** 2, memory[1] * 1024 ** 2],
                errors: [i === 4 ? 3 : 0, 0],
                response: [49 + i * 7, 47 + i * 7],
              },
              ...(i === 5 && { problem: '3 restarts' }),
              undo: i !== 5,
            } satisfies Past,
          ];
        });
  if (count !== 'none')
    for (let i = 0; i < 34; i++) {
      const own = [...list('items:app').values()][(i * 7) % list('items:app').size]!;
      const at = now - (9 + i * 0.62) * DAY;
      const bad = i === 11;
      past.push({
        ...past[i % Math.max(1, past.length)]!,
        id: `old-${i}`,
        target: { kind: 'app', id: own.id, name: String(own.name), logo: String(own.logo) },
        installed: `1.${i}.0`,
        available: `1.${i}.1`,
        startedAt: at - 3 * MINUTE,
        endedAt: at,
        state: bad ? 'failed' : 'installed',
        undo: true,
        ...(bad
          ? {
              problem: `${own.name} is down: the health check timed out after 12 seconds`,
              effect: { errors: [0, 412] as [number, number] },
              steps: stepsOf(git, false).map((step, n) => ({
                ...step,
                state: n < 2 ? ('done' as const) : n === 2 ? ('failed' as const) : ('waiting' as const),
                at: at - (3 - n) * MINUTE,
              })),
            }
          : { problem: undefined }),
      });
    }

  const broken = [...list('issues').values()].find(({ tone, app: on }) => tone === 'bad' && on);
  const model = past.find(({ target }) => target.id === broken?.app);
  if (broken && model) {
    const since = Number(broken.since);
    past.push({
      ...model,
      id: 'past-broken',
      startedAt: since - 7 * MINUTE,
      endedAt: since - MINUTE,
      automatic: true,
      steps: model.steps.map((one, n) => ({ ...one, at: since - (6 - n) * MINUTE })),
    });
    past.splice(past.indexOf(model), 1);
  }

  const step = 1500 * pace;
  const saidFor = (
    card: Waiting,
    spec: Spec | undefined,
    fails: string | undefined,
  ): Partial<Record<string, string[]>> => {
    const packages = Array.from(
      { length: Math.max(card.packages?.length ?? 6, Math.ceil(long / 4)) },
      (_, i) => [card.packages?.[i]?.name ?? `library-${i + 1}`, '1.4.2', '1.4.3'] as const,
    );
    const said = sayingOf({
      type: card.type,
      name: card.target.name,
      image: spec?.image ?? `docker.io/example/${card.target.id}`,
      from: card.installed,
      to: card.available,
      machines: card.machines.map((id) => String(list('items:machine').get(id)?.name ?? id)),
      packages,
      ...(fails && { fails }),
    });
    return {
      write: [
        git ? 'Committed 3f1c9a72 to alex/homelab, branch main' : `Changed /srv/stacks/${card.target.id}/compose.yaml`,
      ],
      sync: [`${card.target.id} synced 3f1c9a72`],
      install: [...said.download, ...said.install],
      start: fails ? [...said.start, `ERROR: ${fails}`] : said.start,
      verify: ['No new errors within 30 min'],
    };
  };
  const pastLog = (one: Past): Past => {
    const id = `log-${one.id}`;
    if (!taskLog.about(id)) {
      const card = { ...one, target: one.target, machines: [], packages: undefined } as unknown as Waiting;
      const said = saidFor(card, undefined, one.state === 'installed' ? undefined : one.problem);
      for (const { id: stage, name, at, state } of one.steps)
        if (state !== 'waiting') taskLog.add(id, name, said[stage] ?? [], at);
    }
    return { ...one, log: one.log ?? taskLog.about(id)! };
  };
  function start(id: string, undoing: boolean) {
    const first = get(id);
    const spec = specs.find((one) => one.id === id);
    const fails = undoing || first.fix ? undefined : spec?.fails;
    const steps = stepsOf(git, first.target.kind !== 'app');
    const was = { memory: 640 * 1024 ** 2, response: 58 };
    const startedAt = Date.now();
    const own = app(first.target.id);
    const moving = first.target.kind !== 'app' && first.machines.length > 1;
    const stages = steps.flatMap((one, n) =>
      one.id === 'install' && moving
        ? first.machines.map((machine) => ({ n, text: `Updating ${list('items:machine').get(machine)?.name}…` }))
        : [{ n, text: '' }],
    );
    const doing = ['Committing…', 'Syncing…', 'Starting…', 'Verifying…'];
    const task = work(
      `Update ${first.target.name} to ${first.available}`,
      'update',
      own,
      stages.map(
        ({ n, text }) => text || (git ? doing[n]! : ['Editing file…', 'Downloading…', 'Starting…', 'Verifying…'][n]!),
      ),
      () => {},
      'update',
    );
    save(id, { state: undoing ? 'rollingBack' : 'installing', plannedAt: null, steps, task: task.id, undo: false });
    const said = saidFor(first, spec, fails);
    const print = (n: number, i: number) => {
      const { id: stage, name } = steps[n]!;
      const lines = said[stage] ?? [];
      const parts = stages.filter((one) => one.n === n).length * 5;
      const at = (stages.slice(0, i).filter((one) => one.n === n).length * 5) as number;
      for (let beat = 0; beat < 5; beat++)
        setTimeout(
          () => {
            const from = Math.floor(((at + beat) * lines.length) / parts);
            const to = Math.floor(((at + beat + 1) * lines.length) / parts);
            taskLog.add(task.id, name, lines.slice(from, to));
            const now = list('tasks').get(task.id);
            const log = taskLog.about(task.id);
            if (now && log) put('tasks', [{ ...now, log } as unknown as Entry]);
          },
          (beat * step) / 5.5,
        );
    };
    for (const [i, { n }] of stages.entries())
      setTimeout(() => {
        if (!['installing', 'rollingBack'].includes(get(id).state)) return;
        print(n, i);
        save(id, {
          steps: steps.map((one, k) => ({
            ...one,
            state: k < n ? 'done' : k === n ? 'busy' : 'waiting',
            ...(k <= n && { at: Date.now() - (n - k) * step }),
          })),
        });
      }, i * step);
    const at = (fails ? 2.6 : stages.length) * step;
    setTimeout(() => {
      const done = steps.map((one, k) => ({
        ...one,
        state: fails && k === 2 ? ('failed' as const) : fails && k > 2 ? ('waiting' as const) : ('done' as const),
        at: startedAt + k * step,
        ...(one.id === 'verify' && { text: 'No new errors' }),
      }));
      const effect = fails
        ? { errors: [0, 412] as [number, number] }
        : {
            memory: [was.memory, was.memory * 0.97] as [number, number],
            errors: [0, 0] as [number, number],
            response: [was.response, was.response * 0.96] as [number, number],
          };
      const card = save(id, {
        state: undoing ? 'rolledBack' : fails ? 'failed' : 'installed',
        steps: done,
        effect,
        undo: !undoing && (spec?.undo ?? true),
        installedAt: fails || undoing ? undefined : Date.now(),
        problem: fails,
        log: taskLog.about(task.id),
        fix: undefined,
        ...(!fails && { downtime: { ...first.downtime, expected: first.downtime.expected ?? 0, measured: true } }),
      });
      const old = past.findIndex((one) => one.id === `run-${id}`);
      if (old >= 0) past.splice(old, 1);
      past.unshift({
        id: `run-${id}`,
        target: card.target,
        type: card.type,
        size: card.size,
        installed: card.installed,
        available: card.available,
        startedAt,
        endedAt: Date.now(),
        automatic: false,
        state: undoing ? 'rolledBack' : fails ? 'failed' : 'installed',
        downtime: fails ? null : card.downtime.expected,
        steps: done,
        files: card.files,
        effect,
        ...(fails && { problem: fails }),
        log: taskLog.about(task.id),
        undo: card.undo,
      });
      if (fails)
        put('issues', [
          {
            id: `updates.failed.${id}`,
            rule: 'updates.failed',
            tone: 'bad',
            title: `Update of ${card.target.name} failed`,
            why: fails,
            kind: 'app',
            on: card.target.id,
            app: card.target.id,
            since: Date.now(),
            ended: null,
            muted: false,
            opens: `updates/${id}`,
          },
        ]);
      else put('issues', [], [`updates.failed.${id}`]);
      const freed = [...list('waiting').values()].filter((one) => one.after === id) as unknown as Waiting[];
      if (!undoing && !fails)
        for (const one of freed)
          publish({
            ...one,
            after: undefined,
            state: 'review',
            grade: 'look',
            needs: ['oneway', 'restart'],
            verdict: 'No rollback',
            checks: one.checks.map((tile) =>
              tile.result === 'stop' ? { ...tile, value: 'Supported', result: 'ok' as const } : tile,
            ),
          });
    }, at);
  }

  const others = (): OtherUpdater[] => {
    const rows: [string, string, OtherUpdater['facts'], string[]][] = [
      [
        'watchtower',
        'Watchtower',
        [
          { icon: 'clock', text: 'Every day at 04:00' },
          { icon: 'close', text: 'No checks and no rollback' },
        ],
        ['Import 2 rules', 'Stop Watchtower', 'Track 19 versions'],
      ],
      [
        'renovate',
        'Renovate',
        [
          { icon: 'file', text: '.github/renovate.json5' },
          { icon: 'pull', text: '1 open pull request' },
          { icon: 'close', text: 'No checks and no rollback' },
        ],
        ['Import 8 rules', 'Disable Renovate in .github/renovate.json5', 'Track 98 versions'],
      ],
      ...(['Dependabot', 'Keel', 'What’s Up Docker', 'Komodo', 'Portainer', 'Unattended Upgrades', 'DNF Automatic'].map(
        (name) => [name.toLowerCase().replaceAll(' ', '-'), name, [], []],
      ) as [string, string, [], []][]),
    ];
    return rows.map(([id, name, facts, steps]) => ({
      id,
      name,
      facts: manager === id ? facts : [],
      active: manager === id,
      ...(takenAt && id === (git ? 'renovate' : 'watchtower') && { takenAt }),
      steps: manager === id ? steps : [],
    }));
  };
  if (count !== 'other' && count !== 'none') takenAt = now - 2 * DAY;
  const tracked = (): Tracked[] => {
    const waiting = [...list('waiting').values()] as unknown as Waiting[];
    const of = (id: string) =>
      waiting.find((one) => one.tracked === id && one.state !== 'installed' && policies[id]?.how !== 'off');
    const apps = [...list('items:app').values()].map((own, i): Tracked => {
      const next = of(own.id);
      const plain = ['blog', 'qbittorrent'].includes(own.id);
      const busy = own.id === 'freshrss';
      return {
        id: own.id,
        target: { kind: 'app', id: own.id, name: String(own.name), ...(own.logo ? { logo: String(own.logo) } : {}) },
        type: ['longhorn', 'tailscale'].includes(own.id) ? 'chart' : 'app',
        installed: plain ? 'b41c7e0' : String(next?.installed ?? own.version),
        available: busy ? null : (next?.available ?? (plain ? 'b41c7e0' : String(own.version))),
        source: `ghcr.io/example/${own.id}`,
        tracking: plain ? 'digest' : 'version',
        place: { label: 'File', text: git ? `apps/${own.id}/deployment.yaml` : `/srv/stacks/${own.id}/compose.yaml` },
        checkedAt: busy ? null : checked,
        installedAt: now - (3 + i) * DAY,
        locks: plain ? { pin: 'No version numbers', pre: 'No version numbers' } : {},
        ...(busy && { held: 'The registry accepts no requests at the moment' }),
        policy: policies[own.id] ?? {},
        ...(next && { update: next.id }),
      };
    });
    const system = specs
      .filter(({ on }) => on)
      .map((spec): Tracked => {
        const card = cards.get(spec.id) ?? cardOf(spec);
        return {
          id: spec.id,
          target: card.target,
          type: card.type,
          installed: spec.from,
          available: spec.to,
          source: spec.type === 'platform' ? 'k3s stable channel' : 'Updates repository',
          tracking: 'channel',
          place: { label: 'Scope', text: card.machines.length === 1 ? 'Mini PC' : `${card.machines.length} machines` },
          checkedAt: checked,
          installedAt: null,
          locks: {
            pin: spec.type === 'packages' ? 'Packages stay on the installed release' : 'Chosen by the system',
            pre: 'Chosen by the system',
          },
          policy: policies[spec.id] ?? {},
          ...(of(spec.id) && { update: spec.id }),
        };
      });
    return [...apps, ...system];
  };

  const routes = new Set([...list('items:route').keys()]);
  const perHour = (id: string, time: number) => {
    const seed = seedOf(id);
    const hour = (new Date(time).getHours() + new Date(time).getMinutes() / 60) % 24;
    const far = (to: number) => Math.min(Math.abs(hour - to), 24 - Math.abs(hour - to));
    const busy = 0.1 + 0.5 * Math.exp(-((far(8.5) / 1.8) ** 2)) + Math.exp(-((far(20.5) / 2.6) ** 2));
    return Math.round((40 + (seed % 110)) * busy * (0.85 + 0.3 * noise(time / HOUR, seed)));
  };

  const errorsAt = (id: string, time: number) => {
    const bad = past.find((one) => one.state === 'failed' && `${one.target.id}-errors` === id);
    return bad && time + HOUR > bad.startedAt ? 412 : Math.round(noise(time / HOUR, seedOf(id)) * 2);
  };
  if (count === 'first')
    setTimeout(() => {
      manager = service;
      tell('updates');
    }, 5000).unref();
  const docs = {
    updates: () => ({ rules, policies, manager, checked, left: 0, busy: checking }),
  };
  const calls: Record<string, (input: any, who: any) => unknown> = {
    'updates.check': async ({ id }) => {
      if (id === 'freshrss') throw refuse(503, 'The registry accepts no requests at the moment');
      checking = true;
      tell('updates');
      await new Promise((done) => setTimeout(done, 900));
      checking = false;
      checked = Date.now();
      tell('updates');
    },
    'updates.install': ({
      ids,
      when,
      anyway,
    }: {
      ids: string[];
      when: 'now' | 'window' | 'idle' | number;
      anyway?: boolean;
    }) => {
      for (const id of ids) {
        const one = get(id);
        if (one.grade === 'stop' && !anyway) throw refuse(409, `${one.target.name}: ${one.verdict}`);
      }
      ids.forEach((id, i) => {
        if (when === 'now') {
          save(id, { state: 'installing', plannedAt: null, steps: stepsOf(git, get(id).target.kind !== 'app') });
          setTimeout(() => start(id, false), i * step * 1.2);
        } else
          save(id, {
            state: 'scheduled',
            planned: when === 'idle' ? 'idle' : 'time',
            plannedAt: when === 'idle' ? null : when === 'window' ? night() : when,
          });
      });
    },
    'updates.cancel': ({ id }) =>
      void publish({
        ...cards.get(id)!,
        state: cards.get(id)!.state === 'review' ? 'review' : 'ready',
        plannedAt: null,
        planned: undefined,
      }),
    'updates.skip': ({ id, skip }) =>
      void (skip ? save(id, { state: 'skipped', plannedAt: null }) : publish(cards.get(id)!)),
    'updates.undo': ({ id }: { id: string }) => {
      const own = id.replace(/^run-/, '');
      if (list('waiting').has(own) && (id.startsWith('run-') || get(own).state !== 'scheduled'))
        return start(own, true);
      const one = past.find((old) => old.id === id)!;
      const card: Waiting = {
        ...cardOf({
          ...specs.find(({ state }) => state === 'scheduled')!,
          id: one.target.id,
          from: one.installed,
          to: one.available,
        }),
        target: one.target,
      };
      past.splice(past.indexOf(one), 1);
      publish(card);
      start(card.id, true);
    },
    'updates.past': ({ before: until = Number.POSITIVE_INFINITY, limit = 60 }) =>
      [...past]
        .sort((a, b) => b.endedAt - a.endedAt)
        .filter(({ endedAt }) => endedAt < until)
        .slice(0, limit)
        .map(pastLog),
    'updates.tracked': tracked,
    'updates.policy': ({ id, policy }) => {
      if (Object.keys(policy).length) policies[id] = policy;
      else delete policies[id];
      tell('updates');
      const card = cards.get(id);
      if (policy.how === 'off') put('waiting', [], [id]);
      else if (card && !list('waiting').has(id)) publish(card);
    },
    'updates.rules': (next) => {
      rules = { ...rules, ...next };
      tell('updates');
    },
    'updates.preview': (next: UpdateRules) => {
      const days = Array.from({ length: 30 }, (_, i) => {
        const all = Math.round(noise(i * 1.7, 12) ** 2 * 7);
        const big = [3, 11, 19, 24].includes(i) ? 1 : 0;
        const automatic = (next.small === 'auto' ? all : 0) + (next.major === 'auto' ? big : 0);
        return {
          automatic,
          manual: all + big - automatic,
          failed: i === 21 && next.small === 'auto' && next.age < 3 ? 1 : 0,
        };
      });
      const sum = (key: 'automatic' | 'manual') => days.reduce((total, day) => total + day[key], 0);
      return {
        automatic: sum('automatic'),
        manual: sum('manual'),
        prevented: next.small === 'manual' || next.age >= 3 ? 1 : 0,
        days,
      };
    },
    'updates.others': others,
    'updates.take': () =>
      work(
        'Switch to built-in updates',
        'updates.take',
        undefined,
        ['Importing 2 rules…', 'Stopping Watchtower…', 'Scanning 19 versions…'],
        () => {
          manager = 'site';
          takenAt = Date.now();
          for (const spec of specs) cards.set(spec.id, cardOf(spec));
          publish(...cards.values());
          tell('updates');
        },
        'change',
      ),
    'updates.back': ({ to }) =>
      work(
        `Switch back to ${to}`,
        'updates.back',
        undefined,
        ['Enabling Watchtower…'],
        () => {
          manager = to;
          takenAt = undefined;
          put('waiting', [], [...list('waiting').keys()]);
          tell('updates');
        },
        'change',
      ),
    'updates.prompt': ({ id }) => {
      const one = get(id);
      return {
        text: `Update ${one.target.name} from ${one.installed} to ${one.available}.\n\n${one.notes?.text.join('\n') ?? ''}`,
      };
    },
    'updates.mend': ({ id }) => {
      const words = ['Reading release notes…', 'Editing 1 file…', 'Checking the result…'];
      for (const [i, text] of words.entries())
        setTimeout(() => save(id, { fix: { state: 'busy', step: text } }), i * step);
      setTimeout(
        () =>
          save(id, {
            state: 'review',
            grade: 'look',
            verdict: 'Fix ready for review',
            files: fixed,
            fix: {
              state: 'ready',
              step: 'Fix ready',
              note: 'The setting was split in two, both keep the old model.\nNot tested: the search after the new model is loaded.',
            },
          }),
        words.length * step,
      );
    },
    'series.sums': (
      input: { of: { kind: string; id: string; field: string }[]; from: number; to?: number; by: string },
      who,
    ) => {
      if (!input.of.every(({ kind }) => kind === 'route' || kind === 'logError'))
        return before['series.sums']!(input, who);
      const hours = Math.ceil(((input.to ?? Date.now()) - input.from) / HOUR);
      return input.of.map((target) => ({
        ...target,
        list: Array.from({ length: target.kind === 'logError' || routes.has(target.id) ? hours : 0 }, (_, i) => {
          const time = input.from + i * HOUR;
          return {
            time,
            sum: target.kind === 'route' ? perHour(target.id, time) : errorsAt(target.id, time),
            mean: null,
            low: null,
            high: null,
          };
        }),
      }));
    },
  };
  return { calls, docs };
}
