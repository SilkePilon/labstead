import { type Draft, definePlugin, HostError, HttpError, job, stat } from '@labstead/sdk';
import { type Any, pageAt, type Row, timeOf } from '../_media/api.ts';

interface Task {
  name: string;
  title: string;
  enabled: boolean;
  manual_run: boolean;
  destructive: boolean;
  cron_string: string;
}
interface Run {
  task_key: string | null;
  task_type: string;
  status: string;
  created_at: string | null;
  started_at: string | null;
  ended_at: string | null;
}

const GB = 1e9;
const SCAN = 'scan';
const waitingStates = new Set(['queued', 'deferred', 'scheduled']);
const housekeeping = /^(cleanup|reap|prune|recompute|build)_/;

async function collectCounts(lab: Any): Promise<Draft<typeof stat>[]> {
  const all = await lab.get<Record<string, number>>('/api/stats');
  const link = pageAt(lab, '/');
  return [
    { id: 'games', name: 'Games', value: all.ROMS!, unit: 'games', order: 1, link },
    { id: 'platforms', name: 'Platforms', value: all.PLATFORMS!, unit: 'platforms', order: 2, link },
    { id: 'saves', name: 'Saves', value: all.SAVES!, unit: 'saves', order: 3, link },
    {
      id: 'storage',
      name: 'Storage used',
      value: Math.round((all.TOTAL_FILESIZE_BYTES! / GB) * 10) / 10,
      unit: 'GB',
      order: 4,
      link,
    },
  ];
}

const jobOf = (id: string, name: string, runs: Run[], task: Task | undefined, page: string): Draft<typeof job> => {
  const active = runs.find(({ status }) => status === 'started');
  const waiting = runs.filter(({ status }) => waitingStates.has(status)).length;
  const ended = runs.filter(({ ended_at }) => ended_at);
  const last = ended[0];
  const startedAt = timeOf(active?.started_at ?? last?.started_at);
  const isBusy = active !== undefined || waiting > 0;
  const hasFailed = last?.status === 'failed';
  return {
    id,
    name,
    state: isBusy ? 'running' : hasFailed ? 'failed' : last ? 'succeeded' : 'scheduled',
    enabled: task?.enabled ?? true,
    schedule: task?.enabled ? task.cron_string || undefined : undefined,
    lastAt: startedAt,
    took: last?.started_at ? timeOf(last.ended_at)! - timeOf(last.started_at)! : undefined,
    problem: hasFailed && !isBusy ? 'The last run failed' : undefined,
    cannot: [...(isBusy || (task && !task.manual_run) ? ['run'] : [])],
    link: page,
  };
};

async function collectJobs(lab: Any) {
  const [groups, runs] = await Promise.all([
    lab.get<{ scheduled: Task[] }>('/api/tasks'),
    lab.get<Run[]>('/api/tasks/status'),
  ]);
  const page = pageAt(lab, '/scan');
  const scan = groups.scheduled.find(({ name }) => name === 'scan_library');
  const scans = runs.filter(({ task_type }) => task_type === SCAN);
  return [
    jobOf(
      SCAN,
      'RomM scan',
      scans,
      scan && { ...scan, enabled: true, manual_run: true, cron_string: scan.enabled ? scan.cron_string : '' },
      page,
    ),
    ...groups.scheduled
      .filter(
        ({ name, enabled, destructive }) =>
          enabled && !destructive && name !== 'scan_library' && !housekeeping.test(name),
      )
      .map((task) => {
        const own = runs.filter(({ task_key }) => task_key === task.name);
        return jobOf(task.name, task.title.replace(/^Scheduled /, ''), own, task, page);
      }),
  ];
}

const isDenied = (error: unknown) => error instanceof HostError && error.code === 'denied';

export default definePlugin({
  id: 'romm',
  name: 'RomM',
  what: 'Games, platforms and scans',
  about:
    'Shows the number of games and platforms and the storage they use, and scans for new games. Never shows a cover.',
  group: 'Media',
  popular: 64,
  logo: 'romm',
  provides: { stat, job },
  finds: {
    images: ['ghcr.io/rommapp/romm', 'rommapp/romm'],
    charts: ['romm'],
    port: 8080,
    probe: { path: '/api/heartbeat', contains: '"METADATA_SOURCES"' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:8080' },
      token: { type: 'secret', label: 'API token' },
    },
    headers: { Authorization: 'Bearer {token}' },
    guide: {
      get: 'Create API token',
      steps: [
        'Sign in as admin and open *Client API Tokens*',
        'Select *Create new API token* and enter a *Token name*',
        'Choose *roms.read*, and *tasks.run* to see and start scans',
        'Set *Expiration* to *Never*, then create and copy the token',
      ],
      access: 'Counts of games, and scans',
      open: { label: 'Open API tokens', path: '/client-api-tokens' },
      docs: 'https://docs.romm.app/latest/developers/api-reference/',
    },
    test: async (lab) => {
      const { SYSTEM } = await lab.get<Row>('/api/heartbeat');
      if (!SYSTEM) throw new Error('There is no RomM at this address');
      await lab.get('/api/stats');
      return { version: SYSTEM.VERSION };
    },
  },
  collect: {
    counts: { every: '15m', gives: ['stat'], run: async (lab) => ({ stat: await collectCounts(lab) }) },
    jobs: {
      every: '1m',
      gives: ['job'],
      run: async (lab) => ({
        job: await collectJobs(lab).catch((error: unknown) => {
          if (isDenied(error)) return [];
          throw error;
        }),
      }),
    },
  },
  actions: {
    run: {
      on: 'job',
      run: async (lab, { item }) => {
        await (item.id === SCAN
          ? lab.post('/api/tasks/scan', {})
          : lab.post(`/api/tasks/run/${encodeURIComponent(item.id)}`)
        ).catch((error: unknown) => {
          if (error instanceof HttpError && error.status === 409) throw new Error('This job is running already');
          if (error instanceof HttpError && error.status === 503) throw new Error('RomM has no worker for this job');
          throw error;
        });
        for (const collector of ['jobs', 'counts']) lab.refresh(collector);
      },
    },
  },
});
