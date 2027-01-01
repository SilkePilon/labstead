import { type Draft, HostError, type job, type stat } from '@labstead/sdk';
import { type Any, pageAt, type Row } from '../_media/api.ts';
import { signIn } from './signin.ts';

const WAITING = 0;
const FAILED = 1;
const STARTED = 2;
const cannot = ['run', 'stop', 'enable', 'disable'];

export async function collectCounts(lab: Any): Promise<Draft<typeof stat>[]> {
  const { books, authors, series } = await lab.get<Row>('/opds/stats');
  const link = pageAt(lab, '/');
  return [
    { id: 'books', name: 'Books', value: books, unit: 'books', order: 1, link },
    { id: 'authors', name: 'Authors', value: authors, unit: 'authors', order: 2, link },
    { id: 'series', name: 'Series', value: series, unit: 'series', order: 3, link },
  ];
}

const askTasks = async (lab: Any): Promise<{ tasks: Row[]; isAutomated: boolean } | undefined> => {
  const answer = await lab.get<{ items: Row[] } | string>('/api/v1/tasks', { ok: [401, 404] });
  if (typeof answer === 'object' && Array.isArray(answer?.items)) return { tasks: answer.items, isAutomated: true };
  const tasks = await lab.get<Row[] | string>('/ajax/emailstat', { ok: [401, 404] });
  return Array.isArray(tasks) ? { tasks, isAutomated: false } : undefined;
};

async function readTasks(lab: Any) {
  const first = await askTasks(lab);
  if (first) return first;
  await signIn(lab);
  const second = await askTasks(lab);
  if (!second) throw new HostError('answer', 'Calibre-Web does not show its tasks');
  return second;
}

const importStates: Record<string, Draft<typeof job>['state']> = {
  idle: 'succeeded',
  completed: 'succeeded',
  queued: 'running',
  processing: 'running',
  error: 'failed',
  safety_timeout: 'failed',
};

async function collectImport(lab: Any): Promise<Draft<typeof job>[]> {
  const { ingest, services } = await lab.get<Row>('/api/v1/cwa/status', { ok: [403, 404] });
  const state = importStates[ingest?.state];
  if (!ingest || (!state && services?.ingest !== false)) return [];
  const isOff = services?.ingest === false;
  return [
    {
      id: 'import',
      name: 'Import of books',
      state: isOff ? 'failed' : state!,
      enabled: true,
      waiting: Number(ingest.retry_queue_size ?? 0),
      problem: isOff ? 'The import does not run' : state === 'failed' ? 'The last import failed' : undefined,
      link: pageAt(lab, '/'),
      cannot,
    },
  ];
}

export async function collectTasks(lab: Any): Promise<Draft<typeof job>[]> {
  const { tasks, isAutomated } = await readTasks(lab);
  const countOf = (stat: number) => tasks.filter((task) => task.stat === stat).length;
  const [waiting, active, failures] = [countOf(WAITING), countOf(STARTED), countOf(FAILED)];
  const last = tasks.at(-1);
  return [
    {
      id: 'tasks',
      name: 'Conversions and uploads',
      state: waiting || active ? 'running' : !last ? 'scheduled' : last.stat === FAILED ? 'failed' : 'succeeded',
      enabled: true,
      waiting,
      active,
      failures,
      problem: last?.stat === FAILED ? 'The last task failed' : undefined,
      link: pageAt(lab, '/tasks'),
      cannot,
    },
    ...(isAutomated ? await collectImport(lab) : []),
  ];
}

export async function readVersion(lab: Any): Promise<string | undefined> {
  const info = await lab.get<Row | string>('/api/v1/admin/info', { ok: [401, 403, 404] });
  const automated = typeof info === 'object' ? info?.packages?.calibre_web_automated : undefined;
  if (automated) return String(automated).replace(/^v/i, '');
  const page = String(await lab.get<string>('/stats'));
  return /<th>\s*Calibre[ -]Web\s*<\/th>\s*<td>\s*v?(\d+\.\d+\.\d+)/i.exec(page)?.[1];
}
