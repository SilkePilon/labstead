import { createHash } from 'node:crypto';
import type {
  AppChange,
  AppFile,
  AppPlan,
  CallInput,
  PendingChange,
  SaveWay,
  SetupChange,
  SetupView,
  Task,
} from '@labstead/protocol';
import { type Change, recommendedMemory, type Setup } from '@labstead/sdk';

const MIB = 1024 ** 2;
const MINUTE = 60_000;
const DAY = 86_400_000;
const GB = 1e9;
const HIDDEN = '••••••••';
type Entry = { id: string } & Record<string, unknown>;
type Work = (
  what: string,
  action: string,
  on: Entry,
  steps: string[],
  end: () => void,
  kind?: Task['kind'],
  result?: () => unknown,
) => Task;
interface Tools {
  platform: 'docker' | 'kubernetes';
  app: (id: string) => Entry;
  machines: () => Entry[];
  work: Work;
  way: () => SaveWay;
  peak: (id: string) => number;
}

const hash = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 24);
const memoryText = (value: number) => (value % (1024 * MIB) ? `${value / MIB}m` : `${value / (1024 * MIB)}g`);
const restarts = { always: 'unless-stopped', failure: 'on-failure', never: '"no"' } as const;

export function createApps(tools: Tools) {
  const setups = new Map<string, Setup>();
  const texts = new Map<string, string>();
  const pendings = new Map<string, PendingChange>();
  const undone = new Set<string>();
  const added = new Map<string, AppChange[]>();
  const cluster = tools.platform === 'kubernetes';
  let count = 0;

  const setupOf = (id: string): Setup => {
    const known = setups.get(id);
    if (known) return known;
    const app = tools.app(id);
    const limited = ['immich', 'paperless', 'homeassistant'].includes(id);
    const setup: Setup = {
      image: `ghcr.io/example/${id}:${String(app.version)}`,
      memory: cluster
        ? Math.ceil((Number(app.memory) * 2.2) / (64 * MIB)) * 64 * MIB || 512 * MIB
        : id === 'immich'
          ? 2304 * MIB
          : limited
            ? 1536 * MIB
            : null,
      reserved: cluster ? Math.ceil(Number(app.memory) / (64 * MIB)) * 64 * MIB || 128 * MIB : null,
      cpu: cluster ? 2 : id === 'jellyfin' ? 4 : null,
      wait: limited || cluster ? 3 * MINUTE : null,
      replicas: 1,
      restart: 'always',
      reach: String(app.link ?? '').includes('example.com') ? 'public' : app.link ? 'private' : 'local',
      ...(cluster && { machines: tools.machines().map((machine) => machine.id) }),
      storage: [
        {
          id: cluster ? `${id}-data` : 'photos',
          name: 'data',
          path: '/data',
          size: (cluster ? 20 : 1000) * GB,
          grows: cluster,
        },
      ],
      variables: [
        { name: 'TZ', value: 'Europe/Berlin' },
        { name: 'APP_URL', value: `https://${id}.example.com` },
        { name: 'DB_PASSWORD', secret: cluster ? 'Secret' : '.env file' },
        { name: 'LOG_LEVEL', value: 'info' },
      ],
    };
    setups.set(id, setup);
    return setup;
  };
  const path = (id: string) => (cluster ? `apps/${id}/deployment.yaml` : `/srv/stacks/${id}/compose.yaml`);
  const yamlOf = (id: string, setup: Setup) => {
    const own = [
      `    image: ${setup.image}`,
      `    restart: ${restarts[setup.restart ?? 'always']}`,
      ...(setup.memory ? [`    mem_limit: ${memoryText(setup.memory)}`] : []),
      ...(setup.reserved ? [`    mem_reservation: ${memoryText(setup.reserved)}`] : []),
      ...(setup.cpu ? [`    cpus: ${setup.cpu}`] : []),
      ...((setup.replicas ?? 1) > 1 ? ['    deploy:', `      replicas: ${setup.replicas}`] : []),
      ...(setup.wait
        ? ['    healthcheck:', '      interval: 30s', `      retries: ${Math.round(setup.wait / 30_000)}`]
        : []),
      '    environment:',
      ...(setup.variables ?? []).map(
        ({ name, value }) => `      ${name}: ${value === undefined ? `\${${name}}` : JSON.stringify(value)}`,
      ),
      '    volumes:',
      '      - ./data:/data # everything the app stores',
      ...(setup.reach === 'local' ? [] : ['    labels:', `      caddy.import: ${setup.reach}`]),
    ];
    return `# ${id}, changed by hand and by the site\nservices:\n  ${id}:\n${own.join('\n')}\n`;
  };
  const textOf = (id: string) => texts.get(id) ?? yamlOf(id, setupOf(id));
  const envOf = (id: string) =>
    texts.get(`${id}.env`) ?? `# values for ${id}\nTZ=Europe/Berlin\nDB_PASSWORD=${HIDDEN}\nUPLOAD_LIMIT=2048\n`;
  const merged = (id: string, { storage, ...change }: SetupChange): Setup => {
    const base = setupOf(id);
    return {
      ...base,
      ...change,
      storage: base.storage?.map((one) => ({
        ...one,
        size: storage?.find((next) => next.id === one.id)?.size ?? one.size,
      })),
    };
  };
  const files = (id: string): AppFile[] => [
    {
      path: path(id),
      text: textOf(id),
      version: hash(textOf(id)),
      writes: true,
      hidden: [],
      ...(cluster && { repo: 'https://git.example.com/alex/homelab' }),
    },
    ...(cluster
      ? []
      : [
          {
            path: `/srv/stacks/${id}/.env`,
            text: envOf(id),
            version: hash(envOf(id)),
            writes: true,
            hidden: ['DB_PASSWORD'],
          },
        ]),
  ];
  const faultsOf = (list: Change[]) =>
    list.flatMap(({ path: one, after }) =>
      after
        .split('\n')
        .flatMap((line, i) =>
          /\t/.test(line)
            ? [{ path: one, line: i + 1, text: 'Use spaces, not tabs' }]
            : /^\s+\w+:\S/.test(line) && !one.endsWith('.env')
              ? [{ path: one, line: i + 1, text: 'A space is missing after the colon' }]
              : [],
        ),
    );
  const plan = ({ id, change, files: edits }: CallInput<'apps.plan'>): AppPlan => {
    const list = change
      ? [{ path: path(id), before: textOf(id), after: yamlOf(id, merged(id, change)) }]
      : edits!.map((edit) => ({
          path: edit.path,
          before: files(id).find((file) => file.path === edit.path)!.text,
          after: edit.text,
        }));
    const keys = Object.keys(change ?? { image: 1 });
    const restart = keys.some((key) => !['replicas', 'reach', 'storage'].includes(key));
    return {
      way: cluster && tools.way() === 'direct' ? 'commit' : tools.way(),
      files: list,
      faults: faultsOf(list),
      restarts: restart,
      down: restart ? 30_000 : 0,
    };
  };
  const record = (id: string, title: string) => {
    added.set(id, [
      { id: `own-${++count}`, time: Date.now(), who: 'Alex', icon: 'sliders', what: 'Settings', to: title, undo: true },
      ...(added.get(id) ?? []),
    ]);
  };
  const finish = ({ id, change, files: edits }: CallInput<'apps.apply'>, title: string) => {
    if (change) {
      setups.set(id, merged(id, change));
      texts.delete(id);
    }
    for (const edit of edits ?? []) texts.set(edit.path.endsWith('.env') ? `${id}.env` : id, edit.text);
    record(id, title);
    pendings.delete(id);
  };
  const roll = (input: CallInput<'apps.apply'>, title: string, first: string) => {
    const on = tools.app(input.id);
    const change = pendings.get(input.id);
    if (change) change.state = 'merging';
    const stage = (state: PendingChange['state']) => {
      const now = pendings.get(input.id);
      if (now) now.state = state;
    };
    setTimeout(() => stage(cluster ? 'syncing' : 'starting'), 1300);
    setTimeout(() => stage('starting'), 2600);
    return tools.work(
      title,
      'change',
      on,
      [first, ...(cluster ? ['Rolling out…'] : []), 'Starting…'],
      () => finish(input, title),
      'change',
    );
  };
  const waiting = new Map<string, CallInput<'apps.apply'>>();
  const history = (id: string): AppChange[] => {
    const now = Date.now();
    const version = String(tools.app(id).version);
    return [
      ...(added.get(id) ?? []),
      {
        id: `${id}-1`,
        time: now - 2 * DAY,
        who: 'Updates',
        icon: 'update',
        what: String(tools.app(id).name),
        from: '1.9.3',
        to: version,
        undo: true,
        link: 'https://git.example.com/alex/homelab/commit/1',
      },
      {
        id: `${id}-commit`,
        time: now - 5 * DAY,
        who: 'renovate[bot]',
        icon: 'update',
        what: 'postgres',
        from: '17.6',
        to: '17.7',
        undo: false,
        link: 'https://git.example.com/alex/homelab/commit/2',
      },
      {
        id: `${id}-2`,
        time: now - 9 * DAY,
        who: 'Alex',
        icon: 'memory',
        what: 'Memory',
        from: '1 GiB',
        to: '1.5 GiB',
        undo: true,
      },
      {
        id: `${id}-3`,
        time: now - 17 * DAY,
        who: 'Updates',
        icon: 'update',
        what: String(tools.app(id).name),
        from: '1.9.2',
        to: '1.9.3',
        undo: false,
      },
      {
        id: `${id}-4`,
        time: now - 26 * DAY,
        who: 'Alex',
        icon: 'plus',
        what: 'Installation',
        to: String(tools.app(id).name),
        undo: false,
      },
    ].map((row) => (undone.has(row.id) ? { ...row, undo: false } : row));
  };

  return {
    'apps.setup': ({ id }: { id: string }): SetupView => {
      const setup = setupOf(id);
      const peak = tools.peak(id);
      return {
        setup,
        locks: cluster
          ? {
              restart: 'The cluster always starts it again',
              ...(['immich', 'nextcloud'].includes(id) && { replicas: 'Its volume allows one writer' }),
            }
          : {
              replicas: 'A container with a fixed name or port runs once',
              machines: 'Docker runs apps on one machine',
              storage: 'Docker volumes have no size limit',
            },
        machineLocks:
          cluster && id === 'immich'
            ? Object.fromEntries(
                tools
                  .machines()
                  .flatMap((machine) => (machine.arch === 'arm64' ? [[machine.id, 'No arm64 image']] : [])),
              )
            : cluster
              ? { fern: 'Not enough memory' }
              : {},
        restarts: ['image', 'memory', 'reserved', 'cpu', 'wait', 'restart', 'machines', 'variables'],
        way: cluster && tools.way() === 'direct' ? 'commit' : tools.way(),
        ...(pendings.has(id) && { pending: pendings.get(id)! }),
        file: { path: path(id) },
        use: {
          memory: { peak, now: Number(tools.app(id).memory), advice: recommendedMemory(peak) },
          cpu: { peak: Number(tools.app(id).cpu) * 3.4, now: Number(tools.app(id).cpu) },
        },
      };
    },
    'apps.files': ({ id }: { id: string }) => files(id),
    'apps.plan': plan,
    'apps.apply'(input: CallInput<'apps.apply'>) {
      const made = plan(input);
      const title = input.change ? `Change ${Object.keys(input.change).join(', ')}` : 'Change files';
      const own: PendingChange = {
        id: `change-${++count}`,
        title,
        change: input.change ?? {},
        files: made.files,
        state: 'opening',
        since: Date.now(),
      };
      pendings.set(input.id, own);
      if (made.way !== 'pull') return roll(input, title, made.way === 'direct' ? 'Saving…' : 'Committing…');
      own.pull = { id: String(300 + count), link: 'https://git.example.com/alex/homelab/pulls/311' };
      waiting.set(own.id, input);
      return tools.work(
        title,
        'change',
        tools.app(input.id),
        ['Opening pull request…'],
        () => void (own.state = 'open'),
        'change',
        () => ({ change: own.id, state: 'open' }),
      );
    },
    'apps.merge': ({ change }: { change: string }) => roll(waiting.get(change)!, 'Merge', 'Merging…'),
    'apps.close': ({ id }: { id: string }) => void pendings.delete(id),
    'apps.changes': ({ id }: { id: string }) => history(id),
    'apps.undo': ({ id, change }: { id: string; change: string }) =>
      tools.work('Roll back', 'undo', tools.app(id), ['Rolling back…'], () => void undone.add(change), 'change'),
    'apps.reveal': () => ({ value: 'correct-horse-battery' }),
  };
}
