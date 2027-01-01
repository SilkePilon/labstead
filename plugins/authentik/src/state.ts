import { HostError } from '@labstead/sdk';
import type { Any, Row } from '../../_media/api.ts';
import { many } from '../../_media/api.ts';
import { api, readAll } from './api.ts';

const MOST_OUTPOSTS = 20;

interface Outpost extends Row {
  pk: string;
  name: string;
  providers: number[];
}
interface Health {
  version: string;
  version_outdated: boolean;
}
interface Worker {
  version: string;
  version_matching: boolean;
}
export interface Part {
  name: string;
  running: boolean;
  version?: string;
  problem?: string;
}

async function readWorkers(lab: Any): Promise<Part[]> {
  const workers = await lab.get<Worker[]>(api('tasks/workers/'));
  const old = workers.filter(({ version_matching }) => !version_matching).length;
  const problem = workers.length
    ? old > 0
      ? `${many(old, 'worker')} with another version`
      : undefined
    : 'No worker is running';
  return [{ name: 'Worker', running: workers.length > 0, version: workers[0]?.version, problem }];
}

async function readOutposts(lab: Any): Promise<Part[]> {
  const outposts = (await readAll<Outpost>(lab, 'outposts/instances/'))
    .filter(({ providers }) => providers.length > 0)
    .slice(0, MOST_OUTPOSTS);
  return Promise.all(
    outposts.map(async ({ pk, name }) => {
      const running = await lab.get<Health[]>(api(`outposts/instances/${pk}/health/`));
      const isOld = running.some(({ version_outdated }) => version_outdated);
      return {
        name,
        running: running.length > 0,
        version: running[0]?.version,
        problem: running.length ? (isOld ? `${name} has another version` : undefined) : `${name} is offline`,
      };
    }),
  );
}

const unlessDenied = (read: Promise<Part[]>) =>
  read.catch((error: unknown) => {
    if (error instanceof HostError && error.code === 'denied') return [];
    throw error;
  });

export async function readState(lab: Any) {
  const [version, ...found] = await Promise.all([
    lab.get<{ version_current: string }>(api('admin/version/')),
    unlessDenied(readWorkers(lab)),
    unlessDenied(readOutposts(lab)),
  ]);
  const parts = found.flat();
  const problem = parts.find((part) => part.problem)?.problem;
  return {
    state: problem ? ('degraded' as const) : ('running' as const),
    problem,
    version: version.version_current,
    parts: parts.map(({ name, running, version: own }) => ({ name, running, version: own })),
  };
}
