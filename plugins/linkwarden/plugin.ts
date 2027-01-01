import { type Draft, definePlugin, HostError, job, stat } from '@labstead/sdk';
import { type Any, HOUR, pageAt, type Row, sumOf } from '../_media/api.ts';

const API = '/api/v1';
const MOVED = 'moved';
const STUCK = HOUR;

interface Queue {
  pending: number;
  done: number;
  failed: number;
}

const readCollections = async (lab: Any) => (await lab.get<{ response: Row[] }>(`${API}/collections`)).response;

const readQueue = (lab: Any): Promise<Queue | undefined> =>
  lab.get<{ data: { link: Queue } }>(`${API}/worker`).then(
    ({ data }) => data.link,
    (error: unknown) => {
      if (error instanceof HostError && (error.code === 'denied' || error.code === 'missing')) return undefined;
      throw error;
    },
  );

async function collectCounts(lab: Any): Promise<Draft<typeof stat>[]> {
  const collections = await readCollections(lab);
  const links = sumOf(collections.map(({ _count: count }) => Number(count?.links ?? 0)));
  return [
    { id: 'links', name: 'Links', value: links, unit: 'links', order: 1, link: pageAt(lab, '/links') },
    {
      id: 'collections',
      name: 'Collections',
      value: collections.length,
      unit: 'collections',
      order: 2,
      link: pageAt(lab, '/collections'),
    },
  ];
}

async function isStuck(lab: Any, { pending, done, failed }: Queue) {
  const handled = done + failed;
  const before = await lab.keep.get<{ handled: number; at: number }>(MOVED);
  if (!pending || before?.handled !== handled) {
    await lab.keep.set(MOVED, { handled, at: Date.now() });
    return false;
  }
  return Date.now() - before.at > STUCK;
}

async function collectQueue(lab: Any): Promise<Draft<typeof job>[]> {
  const queue = await readQueue(lab);
  if (!queue) return [];
  const { pending, done, failed } = queue;
  const stuck = await isStuck(lab, queue);
  return [
    {
      id: 'preserve',
      name: 'Saving of pages',
      state: stuck ? 'failed' : pending ? 'running' : done ? 'succeeded' : 'scheduled',
      enabled: true,
      waiting: pending,
      failures: failed,
      problem: stuck ? 'No page was saved for 1 hour' : undefined,
      link: pageAt(lab, '/admin/background-jobs'),
      cannot: ['run', 'stop', 'enable', 'disable'],
    },
  ];
}

export default definePlugin({
  id: 'linkwarden',
  name: 'Linkwarden',
  what: 'Saved links and pages that wait to be saved',
  about: 'Shows how many links and collections there are, and if pages are still being saved. Never shows titles.',
  group: 'Other',
  popular: 58,
  logo: 'linkwarden',
  provides: { stat, job },
  finds: {
    images: ['ghcr.io/linkwarden/linkwarden'],
    charts: ['linkwarden'],
    port: 3000,
    probe: { path: '/api/v1/config', contains: '"RSS_POLLING_INTERVAL_MINUTES"' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:3000' },
      token: { type: 'secret', label: 'Access token' },
    },
    headers: { Authorization: 'Bearer {token}' },
    guide: {
      get: 'Create access token',
      steps: [
        'Open *Settings*, then *Access Tokens*',
        'Select *New Access Token*, enter a name and choose when it expires',
        'Select *Create Access Token* and copy it',
      ],
      access: 'Everything of this account',
      wide: true,
      why: 'Linkwarden has no tokens that only read',
      open: { label: 'Open tokens', path: '/settings/access-tokens' },
      docs: 'https://docs.linkwarden.app/api/api-introduction',
    },
    test: async (lab) => {
      const [{ response }] = await Promise.all([lab.get<{ response: Row }>(`${API}/config`), readCollections(lab)]);
      if (!response) throw new Error('There is no Linkwarden at this address');
      return { version: String(response.INSTANCE_VERSION ?? '').replace(/^v/, '') || undefined };
    },
  },
  collect: {
    counts: { every: '10m', gives: ['stat'], run: async (lab) => ({ stat: await collectCounts(lab) }) },
    queue: { every: '5m', gives: ['job'], run: async (lab) => ({ job: await collectQueue(lab) }) },
  },
});
