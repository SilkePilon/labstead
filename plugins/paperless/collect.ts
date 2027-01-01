import { type Draft, HttpError, type issue, type job } from '@labstead/sdk';
import { type Any, pageAt, type Row, secondsOf, timeOf } from '../_media/api.ts';

const GB = 1e9;
const DAYS = 7;
const SINCE = 'since';

const jobNames: Record<string, string> = {
  consume_file: 'Paperless import',
  mail_fetch: 'Paperless mail import',
  train_classifier: 'Training of Paperless',
  sanity_check: 'File check of Paperless',
  index_optimize: 'Search index',
  llm_index: 'AI index',
  empty_trash: 'Empty trash',
  check_workflows: 'Workflows',
};
const runnable = new Set(['train_classifier', 'sanity_check', 'llm_index']);

export const hasRun = (type: string) => runnable.has(type);

export async function collectCounts(lab: Any) {
  const counts = await lab.get<Row>('/api/statistics/');
  const link = pageAt(lab, '/documents');
  return [
    ...(typeof counts.documents_inbox === 'number'
      ? [{ id: 'inbox', name: 'Inbox', value: counts.documents_inbox, unit: 'documents', order: 1, link }]
      : []),
    { id: 'documents', name: 'Documents', value: counts.documents_total, unit: 'documents', order: 2, link },
  ];
}

export async function collectJobs(lab: Any): Promise<Draft<typeof job>[]> {
  const rows = await lab.get<Row[]>('/api/tasks/summary/', { query: { days: DAYS } }).catch((error: unknown) => {
    if (error instanceof HttpError && error.status === 404) return [];
    throw error;
  });
  return rows.flatMap((row) => {
    const name = jobNames[row.task_type];
    if (!name) return [];
    const [succeededAt = 0, failedAt = 0] = [timeOf(row.last_success), timeOf(row.last_failure)];
    const hasFailed = failedAt > succeededAt;
    return {
      id: row.task_type,
      name,
      state: row.pending_count > 0 ? 'running' : hasFailed ? 'failed' : succeededAt ? 'succeeded' : 'scheduled',
      enabled: true,
      lastAt: timeOf(row.last_run),
      took: secondsOf(row.avg_duration_seconds),
      waiting: row.task_type === 'consume_file' ? row.pending_count : undefined,
      failures: row.failure_count,
      problem: hasFailed ? `${row.failure_count} failed in Paperless` : undefined,
      cannot: hasRun(row.task_type) ? [] : ['run'],
      link: pageAt(lab, '/tasks'),
    };
  });
}

const parts = [
  { id: 'database', name: 'The database of Paperless does not answer', level: 'bad' },
  { id: 'redis', name: 'Redis of Paperless does not answer', level: 'bad' },
  { id: 'celery', name: 'The task worker of Paperless does not answer', level: 'bad' },
  { id: 'index', name: 'The search index of Paperless has a problem', level: 'look' },
  { id: 'sanity_check', name: 'Paperless found a problem with its files', level: 'look' },
] as const;

const whys: Record<string, string> = {
  redis: 'New documents are not imported',
  celery: 'New documents are not imported',
  index: 'Search may miss documents',
  sanity_check: 'The last check of files failed',
};

export async function collectHealth(lab: Any) {
  const { tasks, database, storage } = await lab.get<Row>('/api/status/', { timeout: '30s' });
  const open = parts.filter(({ id }) => {
    const status = id === 'database' ? database.status : tasks[`${id}_status`];
    return status === 'ERROR' || (status === 'WARNING' && (id === 'celery' || id === 'index'));
  });
  const before = (await lab.keep.get<Record<string, number>>(SINCE)) ?? {};
  const since = Object.fromEntries(open.map(({ id }) => [id, before[id] ?? Date.now()]));
  if (Object.keys(since).join() !== Object.keys(before).join()) await lab.keep.set(SINCE, since);
  const link = pageAt(lab, '/dashboard');
  const issues: Draft<typeof issue>[] = open.map((part) => ({
    ...part,
    why: whys[part.id],
    since: since[part.id]!,
    link,
  }));
  return {
    issue: issues,
    stat: { id: 'free', name: 'Free space', value: Math.round(storage.available / GB), unit: 'GB', order: 3, link },
  };
}
