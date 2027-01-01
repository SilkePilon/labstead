import { HttpError } from '@labstead/sdk';
import { type Any, timeOf } from '../../_media/api.ts';

export interface Execution {
  id: string | number;
  workflowId: string;
  mode?: string;
  status?: string;
  finished?: boolean;
  startedAt?: string | null;
  stoppedAt?: string | null;
  retrySuccessId?: string | null;
}
export interface Run {
  id: string;
  at: number;
  result: 'succeeded' | 'failed';
  took?: number;
  crashed: boolean;
}

const FIRST = 250;
const NEXT = 100;
const KEPT = 10;
const SEARCHED = 20;
const AT_ONCE = 4;
const byHand = new Set(['manual', 'evaluation']);
const results: Record<string, Run['result']> = { success: 'succeeded', error: 'failed', crashed: 'failed' };

const past = new Map<string, Run[]>();
const searched = new Set<string>();

const readExecutions = async (lab: Any, query: Record<string, string | number>): Promise<Execution[]> =>
  (await lab.get<{ data: Execution[] }>('/api/v1/executions', { query })).data;

const readUnfinished = (lab: Any, status: string) =>
  readExecutions(lab, { status, limit: NEXT }).catch((error: unknown) => {
    if (error instanceof HttpError && error.status === 400) return [];
    throw error;
  });

export function runOf({ id, status, finished, startedAt, stoppedAt, retrySuccessId }: Execution): Run | undefined {
  const at = timeOf(startedAt);
  const told = status ? results[status] : finished ? 'succeeded' : stoppedAt ? 'failed' : undefined;
  if (at === undefined || told === undefined) return undefined;
  const end = timeOf(stoppedAt);
  return {
    id: String(id),
    at,
    result: retrySuccessId ? 'succeeded' : told,
    ...(end !== undefined && end >= at && { took: end - at }),
    crashed: status === 'crashed',
  };
}

function remember(list: Execution[]) {
  for (const execution of list) {
    const run = byHand.has(execution.mode ?? '') ? undefined : runOf(execution);
    if (!run) continue;
    const others = (past.get(execution.workflowId) ?? []).filter(({ id }) => id !== run.id);
    past.set(execution.workflowId, [...others, run].sort((a, b) => b.at - a.at).slice(0, KEPT));
  }
}

export async function readRuns(lab: Any, active: string[]) {
  const isFirst = past.size === 0;
  const [ended, running, waiting] = await Promise.all([
    readExecutions(lab, { limit: isFirst ? FIRST : NEXT }),
    readUnfinished(lab, 'running'),
    readUnfinished(lab, 'waiting'),
  ]);
  remember(ended);
  const unknown = active.filter((id) => !past.has(id) && !searched.has(id)).slice(0, SEARCHED);
  for (let start = 0; start < unknown.length; start += AT_ONCE)
    await Promise.all(
      unknown.slice(start, start + AT_ONCE).map(async (workflowId) => {
        remember(await readExecutions(lab, { workflowId, limit: KEPT }));
        searched.add(workflowId);
      }),
    );
  const busy = new Map<string, string[]>();
  for (const { id, workflowId, mode } of [...running, ...waiting])
    if (!byHand.has(mode ?? '')) busy.set(workflowId, [...(busy.get(workflowId) ?? []), String(id)]);
  return { busy, runsOf: (workflow: string) => past.get(workflow) ?? [] };
}

export async function lastFailed(lab: Any, workflowId: string): Promise<string | undefined> {
  const runs = (await readExecutions(lab, { workflowId, limit: KEPT })).flatMap((one) => runOf(one) ?? []);
  return runs.sort((a, b) => b.at - a.at).find(({ result }) => result === 'failed')?.id;
}
