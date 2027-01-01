import { type Draft, HttpError, type stat, type workflow } from '@labstead/sdk';
import { type Any, MINUTE, pageAt } from '../../_media/api.ts';
import { lastFailed, readRuns } from './runs.ts';

interface Workflow {
  id: string;
  name: string;
  active: boolean;
  isArchived?: boolean;
  description?: string | null;
}
type Known = Pick<Workflow, 'id' | 'name' | 'active'> & { about?: string };

const PAGE = 50;
const MOST_PAGES = 20;
const LIST_AGE = 10 * MINUTE;
const LONGEST = 80;

let list: { at: number; workflows: Known[] } | undefined;
export const forgetList = () => {
  list = undefined;
};

export async function readPage(lab: Any, limit: number, cursor?: string) {
  const answer = await lab.get<{ data?: Workflow[]; nextCursor?: string | null }>('/api/v1/workflows', {
    query: { limit, excludePinnedData: true, cursor },
  });
  if (!Array.isArray(answer?.data)) throw new Error('There is no n8n at this address');
  return { data: answer.data, next: answer.nextCursor ?? undefined };
}

async function readList(lab: Any): Promise<Known[]> {
  if (list && Date.now() - list.at < LIST_AGE) return list.workflows;
  const workflows: Known[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MOST_PAGES; page++) {
    const { data, next } = await readPage(lab, PAGE, cursor);
    for (const { id, name, active, isArchived, description } of data)
      if (!isArchived)
        workflows.push({ id, name, active, ...(description && { about: description.slice(0, LONGEST) }) });
    if (!next) break;
    cursor = next;
  }
  list = { at: Date.now(), workflows };
  return workflows;
}

export async function collectWorkflows(lab: Any): Promise<{ workflow: Draft<typeof workflow>[] }> {
  const workflows = await readList(lab);
  const active = workflows.filter((one) => one.active).map(({ id }) => id);
  const { busy, runsOf } = await readRuns(lab, active);
  return {
    workflow: workflows.map(({ id, name, active: enabled, about }) => {
      const runs = runsOf(id);
      const [last] = runs;
      const isBusy = busy.has(id);
      return {
        id,
        name,
        about,
        app: 'n8n',
        link: pageAt(lab, `/workflow/${encodeURIComponent(id)}`),
        enabled,
        state: isBusy ? 'running' : (last?.result ?? 'scheduled'),
        lastAt: last?.at,
        problem: !isBusy && last?.crashed ? 'The run crashed' : undefined,
        runs: runs.length > 0 ? runs.map(({ at, result, took }) => ({ at, result, took })) : undefined,
        cannot: [
          enabled ? 'enable' : 'disable',
          ...(isBusy ? [] : ['stop']),
          ...(!isBusy && last?.result === 'failed' ? [] : ['retry']),
        ],
      };
    }),
  };
}

export async function retryLast(lab: Any, workflow: string) {
  const id = await lastFailed(lab, workflow);
  if (!id) throw new Error('There is no failed run');
  await lab.post(`/api/v1/executions/${encodeURIComponent(id)}/retry`, { loadWorkflow: true });
}

export async function stopRuns(lab: Any, workflow: string) {
  const ids = (await readRuns(lab, [])).busy.get(workflow) ?? [];
  if (ids.length === 0) throw new Error('Nothing is running');
  for (const id of ids) await lab.post(`/api/v1/executions/${encodeURIComponent(id)}/stop`);
}

interface Summary {
  total: { value: number };
  failed: { value: number };
}
export async function collectWeek(lab: Any): Promise<{ stat: Draft<typeof stat>[] }> {
  const summary = await lab.get<Summary>('/api/v1/insights/summary').catch((error: unknown) => {
    if (error instanceof HttpError && [403, 404].includes(error.status)) return undefined;
    throw error;
  });
  if (!summary) return { stat: [] };
  const link = pageAt(lab, '/home/workflows');
  return {
    stat: [
      { id: 'runs', name: 'Runs in 7 days', value: summary.total.value, unit: 'runs', order: 1, app: 'n8n', link },
      { id: 'failed', name: 'Failed in 7 days', value: summary.failed.value, unit: 'runs', order: 2, app: 'n8n', link },
    ],
  };
}
