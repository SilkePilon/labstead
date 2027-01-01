import { type Draft, definePlugin, HostError, job, stat } from '@labstead/sdk';
import { type Any, pageAt, sumOf } from '../_media/api.ts';

interface Run {
  at: number;
  took: number;
  failed?: string;
}

const GB = 1e9;
const LAST = 'last';
const LINE = /^photoprism_([a-z_]+)\{([^}]*)\} (\S+)$/;
let startedAt: number | undefined;

async function readMetrics(lab: Any) {
  const text = await lab.get<string>('/api/v1/metrics', { headers: { Accept: 'text/plain' } });
  const found = new Map<string, number>();
  let version: string | undefined;
  for (const line of String(text).split('\n')) {
    const [, name, labels = '', value] = LINE.exec(line) ?? [];
    if (!name) continue;
    if (name === 'build_info') version = /version="(\d+)/.exec(labels)?.[1];
    else found.set(`${name}:${/(?:stat|state)="([^"]*)"/.exec(labels)?.[1]}`, Number(value));
  }
  if (!found.size) throw new Error('There is no PhotoPrism at this address');
  return { version, count: (name: string) => found.get(`statistics_media_count:${name}`) ?? 0, found };
}

async function collectCounts(lab: Any): Promise<Draft<typeof stat>[]> {
  const { count, found } = await readMetrics(lab);
  const link = pageAt(lab, '/library/browse');
  const used = found.get('usage_files_bytes:used') ?? 0;
  return [
    {
      id: 'photos',
      name: 'Photos',
      value: sumOf(['photos', 'live', 'animated'].map(count)),
      unit: 'photos',
      order: 1,
      link,
    },
    { id: 'videos', name: 'Videos', value: count('videos'), unit: 'videos', order: 2, link },
    { id: 'albums', name: 'Albums', value: count('albums'), unit: 'albums', order: 3, link },
    { id: 'people', name: 'People', value: count('people'), unit: 'people', order: 4, link },
    { id: 'review', name: 'To review', value: count('review'), unit: 'photos', order: 5, link },
    ...(used > 0
      ? [{ id: 'storage', name: 'Storage used', value: Math.round(used / GB), unit: 'GB', order: 6, link }]
      : []),
  ];
}

async function readJob(lab: Any): Promise<Draft<typeof job>> {
  const last = await lab.keep.get<Run>(LAST);
  return {
    id: 'index',
    name: 'Index of PhotoPrism',
    state: startedAt ? 'running' : last ? (last.failed ? 'failed' : 'succeeded') : 'scheduled',
    enabled: true,
    lastAt: startedAt ?? last?.at,
    took: last?.took,
    problem: startedAt ? undefined : last?.failed,
    cannot: [startedAt ? 'run' : 'stop'],
    link: pageAt(lab, '/library/index'),
  };
}

async function runIndex(lab: Any) {
  if (startedAt) throw new Error('The index is running already');
  const at = Date.now();
  startedAt = at;
  lab.refresh('jobs');
  let failed: string | undefined;
  try {
    await lab.post('/api/v1/index', { path: '/', rescan: false, cleanup: false }, { timeout: '6h' });
  } catch (error) {
    failed = error instanceof HostError && error.code === 'stopped' ? 'Stopped' : (error as Error).message;
    throw error;
  } finally {
    startedAt = undefined;
    await lab.keep.set(LAST, { at, took: Date.now() - at, failed });
    lab.refresh();
  }
}

export default definePlugin({
  id: 'photoprism',
  name: 'PhotoPrism',
  what: 'Photos, videos, albums and the index',
  about: 'Shows the number of photos, videos, albums and people, and indexes new photos. Never shows a photo.',
  group: 'Media',
  popular: 65,
  logo: 'photoprism',
  provides: { stat, job },
  finds: {
    images: ['photoprism/photoprism', 'photoprism/photoprism-plus'],
    charts: ['photoprism'],
    port: 2342,
    probe: { path: '/library/login', contains: 'PhotoPrism' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:2342' },
      token: { type: 'secret', label: 'Access token' },
    },
    headers: { Authorization: 'Bearer {token}' },
    guide: {
      get: 'Create access token',
      steps: [
        'Run the command, with the name of an admin account at the end',
        'Copy the token from the answer. It is only shown once',
        'To never index from here, leave out *photos* in the command',
      ],
      commands: [
        {
          label: 'In a container',
          text: 'docker exec photoprism photoprism auth add -n labstead -s "metrics photos" -e -1 admin',
        },
        { label: 'Without a container', text: 'photoprism auth add -n labstead -s "metrics photos" -e -1 admin' },
      ],
      access: 'Numbers, and photos for the index',
      why: 'PhotoPrism has no smaller right that can start the index',
      docs: 'https://docs.photoprism.app/developer-guide/api/auth/',
    },
    test: async (lab) => {
      const { version } = await readMetrics(lab);
      const mayIndex = await lab.get('/api/v1/photos', { query: { count: 1, offset: 1_000_000_000 } }).then(
        () => true,
        (error: unknown) => {
          if (error instanceof HostError && (error.code === 'denied' || error.code === 'login')) return false;
          throw error;
        },
      );
      return { version, cannot: mayIndex ? [] : ['run', 'stop'] };
    },
  },
  collect: {
    counts: { every: '10m', gives: ['stat'], run: async (lab) => ({ stat: await collectCounts(lab) }) },
    jobs: { every: '5m', gives: ['job'], run: async (lab) => ({ job: await readJob(lab) }) },
  },
  actions: {
    run: { on: 'job', timeout: '6h', run: runIndex },
    stop: {
      on: 'job',
      run: async (lab) => {
        await lab.delete('/api/v1/index');
        lab.refresh('jobs');
      },
    },
  },
});
