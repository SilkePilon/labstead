import { HostError } from '@labstead/sdk';
import type { Row } from '../_arr/api.ts';
import { type Any, type Client, defineClient, type Job } from '../_downloads/client.ts';

const states: Record<string, Job['state']> = {
  pending: 'stopped',
  queued: 'scheduled',
  scheduled: 'scheduled',
  finished: 'succeeded',
  error: 'failed',
};
const WAITING = 'pending';

const jobOf = (row: Row): Job => {
  const state = states[row.status] ?? 'running';
  const audio = row.download_type === 'audio' || /^(mp3|m4a|opus|wav|flac)$/.test(String(row.format));
  return {
    id: String(row.url),
    name: String(row.title || row.url),
    state,
    type: audio ? 'music' : 'other',
    note: row.status === 'postprocessing' ? 'Processing' : row.folder || undefined,
    progress: state === 'succeeded' ? 100 : Number(row.percent ?? 0),
    size: Number(row.size) || undefined,
    speed: Number(row.speed) || undefined,
    timeLeft: row.eta > 0 ? row.eta * 1000 : undefined,
    addedAt: row.timestamp ? Math.round(Number(row.timestamp) / 1e6) : undefined,
    doneAt: state === 'succeeded' ? Math.round(Number(row.timestamp) / 1e6) : undefined,
    problem:
      state === 'failed'
        ? String(row.msg || row.error || 'Download failed')
            .split('\n', 1)[0]!
            .replace(/^ERROR:\s*/, '')
            .replace(/^\[[^\]]+\]\s*[^:]*:\s*/, '')
            .replace(/\s*\(caused by.*$/, '')
            .slice(0, 200)
        : undefined,
  };
};

interface Lists {
  done: Row[];
  queue: Row[];
  pending: Row[];
}
const read = async (lab: Any): Promise<Lists> => {
  const answer = await lab.get<Partial<Lists> | string>('/history');
  if (!answer || typeof answer !== 'object' || !Array.isArray(answer.queue))
    throw new Error('There is no MeTube at this address');
  return { done: answer.done ?? [], queue: answer.queue, pending: answer.pending ?? [] };
};
const check = async (lab: Any, path: string, body: Row) => {
  const answer = await lab.post<Row | string>(path, body);
  const found: Row = typeof answer === 'string' ? (JSON.parse(answer || '{}') as Row) : (answer ?? {});
  if (found.status === 'error') throw new Error(String(found.msg || 'MeTube refused this'));
};

const client: Client = {
  list: async (lab) => {
    const { done, queue, pending } = await read(lab);
    return [...queue, ...pending.map((row) => ({ ...row, status: row.status ?? WAITING })), ...done].map(jobOf);
  },
  resume: async (lab, ids) => {
    const urls = ids === 'all' ? (await read(lab)).pending.map(({ url }) => url as string) : ids;
    if (urls.length) await check(lab, '/start', { ids: urls });
  },
  retry: async (lab, id) =>
    check(lab, '/retry', { id }).catch((error: unknown) => {
      if (error instanceof HostError && (error.code === 'missing' || /405/.test(error.message)))
        throw new Error('This version of MeTube cannot retry. Add the link again');
      throw error;
    }),
  remove: async (lab, ids, files) => {
    const { done } = await read(lab);
    const ended = new Set(done.map(({ url }) => url));
    for (const id of ids)
      await check(lab, '/delete', { ids: [id], where: ended.has(id) ? 'done' : 'queue', delete_files: files });
  },
};

export default defineClient({
  id: 'metube',
  name: 'MeTube',
  what: 'Video downloads and their progress',
  popular: 60,
  about: 'Shows downloads of videos and music with their progress and errors, and starts, retries and removes them.',
  finds: {
    images: ['ghcr.io/alexta69/metube', 'alexta69/metube'],
    charts: ['metube'],
    port: 8081,
    probe: { path: '/', contains: '<title>MeTube' },
  },
  connect: {
    fields: { address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:8081' } },
    test: async (lab: Any) => {
      await read(lab);
      const found = await lab.get<Row | string>('/version').catch(() => undefined);
      const version = found && typeof found === 'object' ? found.version : undefined;
      return { name: 'MeTube', version: version ? String(version) : undefined };
    },
  },
  client,
});
