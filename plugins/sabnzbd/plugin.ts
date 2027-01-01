import { HostError } from '@labstead/sdk';
import { type Row, spanOf } from '../_arr/api.ts';
import { type Any, type Client, defineClient, type Ids, type Job, sortOf } from '../_downloads/client.ts';

const MIB = 1024 ** 2;
const GIB = 1024 ** 3;
const LIMIT = 'limit';
const ask = async <T = Row>(lab: Any, query: Record<string, string | number>): Promise<T> => {
  const answer = await lab.get<Row | string>('/api', { query });
  if (!answer || typeof answer !== 'object') throw new Error('There is no SABnzbd at this address');
  if (answer.status === false && answer.error) throw new Error(`SABnzbd says: ${answer.error}`);
  return answer as T;
};
const readQueue = async (lab: Any) => (await ask<{ queue: Row }>(lab, { mode: 'queue', limit: 100 })).queue;
const readHistory = async (lab: Any) => (await ask<{ history: Row }>(lab, { mode: 'history', limit: 20 })).history;

const waiting: Record<string, Job['state']> = {
  Queued: 'scheduled',
  Propagating: 'scheduled',
  Grabbing: 'scheduled',
  Paused: 'stopped',
};
const categoryOf = (category: unknown) => (category && category !== '*' ? String(category) : undefined);
const queued = (row: Row, queue: Row, first: boolean): Job => {
  const size = Number(row.mb) * MIB;
  const left = Number(row.mbleft) * MIB;
  const state = queue.paused ? 'stopped' : (waiting[row.status] ?? 'running');
  const missing = Number(row.mbmissing) * MIB;
  return {
    id: String(row.nzo_id),
    name: String(row.filename),
    state,
    type: sortOf(categoryOf(row.cat)),
    note: categoryOf(row.cat),
    progress: size > 0 ? ((size - left) / size) * 100 : 0,
    size: size || undefined,
    speed: first ? Number(queue.kbpersec) * 1024 : 0,
    timeLeft: first ? spanOf(row.timeleft) || undefined : undefined,
    addedAt: row.time_added ? Number(row.time_added) * 1000 : undefined,
    problem: size > 0 && missing > size * 0.1 ? 'Parts are missing on the server' : undefined,
  };
};
const ended = (row: Row): Job => ({
  id: String(row.nzo_id),
  name: String(row.name),
  state: row.status === 'Failed' ? 'failed' : row.status === 'Completed' ? 'succeeded' : 'running',
  type: sortOf(categoryOf(row.category)),
  note: /^(Completed|Failed)$/.test(row.status) ? categoryOf(row.category) : String(row.status),
  progress: 100,
  size: Number(row.bytes) || undefined,
  addedAt: row.time_added ? Number(row.time_added) * 1000 : undefined,
  doneAt: Number(row.completed) * 1000 || undefined,
  problem:
    row.status === 'Failed' ? String(row.fail_message || 'Download failed').split(/\n| - https?:/, 1)[0] : undefined,
});

const each = async (lab: Any, ids: Ids, name: 'pause' | 'resume') => {
  if (ids === 'all') await ask(lab, { mode: name });
  else for (const value of ids) await ask(lab, { mode: 'queue', name, value });
};
const setLimit = (lab: Any, bytes: number | undefined) =>
  ask(lab, { mode: 'config', name: 'speedlimit', value: bytes ? `${Math.max(1, Math.round(bytes / 1024))}K` : '100' });
const limitOf = ({ speedlimit, speedlimit_abs }: Row) =>
  speedlimit === '100' && !Number(speedlimit_abs) ? 0 : Number(speedlimit_abs) || 0;

const client: Client = {
  list: async (lab) => {
    const [queue, history] = await Promise.all([readQueue(lab), readHistory(lab)]);
    const rows = queue.slots as Row[];
    const active = rows.find(({ status }) => waiting[status] === undefined);
    return [...rows.map((row) => queued(row, queue, row === active)), ...(history.slots as Row[]).map(ended)];
  },
  space: async (lab) => {
    const [queue, { status }] = await Promise.all([
      readQueue(lab),
      ask<{ status: Row }>(lab, { mode: 'fullstatus', skip_dashboard: 1 }),
    ]);
    const size = Number(queue.diskspacetotal2) * GIB;
    return {
      path: status.completedir ? String(status.completedir) : undefined,
      free: size > 0 ? Number(queue.diskspace2) * GIB : undefined,
      size: size || undefined,
      stored: Math.max(0, (Number(queue.mb) - Number(queue.mbleft)) * MIB),
      limit: limitOf(queue),
    };
  },
  pause: (lab, ids) => each(lab, ids, 'pause'),
  resume: (lab, ids) => each(lab, ids, 'resume'),
  retry: (lab, value) => ask(lab, { mode: 'retry', value }),
  remove: async (lab, ids, files) => {
    for (const value of ids) {
      const query = { name: 'delete', value, del_files: files ? 1 : 0 };
      const { nzo_ids = [] } = await ask(lab, { mode: 'queue', ...query });
      if (!nzo_ids.length) await ask(lab, { mode: 'history', ...query });
    }
  },
  limit: (lab, { download }) => setLimit(lab, download),
  slow: async (lab, on) => {
    const before = await lab.keep.get<number>(LIMIT);
    if (on === (before !== undefined)) return;
    if (on) await lab.keep.set(LIMIT, limitOf(await readQueue(lab)));
    await setLimit(lab, on ? lab.settings.slowSpeed : before);
    if (!on) await lab.keep.delete(LIMIT);
  },
};

export default defineClient({
  id: 'sabnzbd',
  name: 'SABnzbd',
  what: 'Downloads, speed and free space',
  popular: 70,
  about: 'Shows the queue and failed downloads, pauses, retries and removes them, and slows them down.',
  slowSpeed: true,
  uploads: false,
  finds: {
    images: [
      'lscr.io/linuxserver/sabnzbd',
      'linuxserver/sabnzbd',
      'ghcr.io/linuxserver/sabnzbd',
      'sabnzbd/sabnzbd',
      'ghcr.io/home-operations/sabnzbd',
      'ghcr.io/hotio/sabnzbd',
      'ghcr.io/binhex/arch-sabnzbd',
      'binhex/arch-sabnzbd',
    ],
    charts: ['sabnzbd'],
    port: 8080,
    probe: { path: '/api?mode=version&output=json', contains: '"version"' },
    unlock: [{ field: 'key', file: '/config/sabnzbd.ini', pattern: '^api_key\\s*=\\s*(\\w+)' }],
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:8080' },
      key: { type: 'secret', label: 'API key' },
    },
    query: { apikey: '{key}', output: 'json' },
    guide: {
      get: 'Get API key',
      steps: ['Open *Config*, then *General*', 'Copy the text next to *API Key* under *Security*'],
      access: 'Everything in SABnzbd',
      why: 'The NZB key of SABnzbd can only add downloads',
      wide: true,
      open: { label: 'Open settings', path: '/config/general/' },
      docs: 'https://sabnzbd.org/wiki/configuration/5.0/api',
    },
    test: async (lab: Any) => {
      const refused = (error: unknown): never => {
        const text = error instanceof HostError ? String(error.details?.text ?? '') : '';
        if (/hostname/i.test(text)) throw new Error('SABnzbd refuses this name. Add it to host_whitelist');
        if (/api key/i.test(text)) throw new HostError('login');
        throw error;
      };
      const { version } = await ask(lab, { mode: 'version' }).catch(refused);
      if (!version) throw new Error('There is no SABnzbd at this address');
      await readQueue(lab).catch(refused);
      return { name: 'SABnzbd', version: String(version) };
    },
  },
  client,
});
