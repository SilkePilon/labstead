import type { Draft, Item, job } from '@labstead/sdk';
import type { NasLab } from './options.ts';
import { type Session, use } from './session.ts';
import type { Cron, CronJob, Job, Pool, ScrubTask } from './shapes.ts';

type JobItem = Draft<typeof job>;

export const ruleOf = ({ minute, hour, dom, month, dow }: Cron) =>
  [minute.replace(/^0(\d)$/, '$1'), hour.replace(/^0(\d)$/, '$1'), dom, month, dow].join(' ');

const states: Record<Job['state'], JobItem['state']> = {
  RUNNING: 'running',
  WAITING: 'running',
  SUCCESS: 'succeeded',
  FAILED: 'failed',
  ABORTED: 'failed',
};

const between = (start: number | undefined, end: number | undefined) =>
  start === undefined || end === undefined ? undefined : Math.max(0, end - start);

function scrubItem(task: ScrubTask, pool: Pool | undefined): JobItem {
  const scan = pool?.scan?.function === 'SCRUB' ? pool.scan : undefined;
  const running = scan?.state === 'SCANNING';
  const failed = scan?.state === 'FINISHED' && Boolean(scan.errors);
  return {
    id: `scrub/${task.id}`,
    name: `Check disks of ${task.pool_name}`,
    machine: 'system',
    state: running ? 'running' : failed ? 'failed' : scan?.state === 'FINISHED' ? 'succeeded' : 'scheduled',
    enabled: task.enabled,
    schedule: ruleOf(task.schedule),
    lastAt: scan?.start_time?.$date,
    took: running ? undefined : between(scan?.start_time?.$date, scan?.end_time?.$date),
    problem: failed ? `${scan?.errors} errors found` : undefined,
    cannot: [running ? 'run' : 'stop', task.enabled ? 'enable' : 'disable'],
  };
}

function cronItem(task: CronJob, last: Job | undefined): JobItem {
  return {
    id: `cron/${task.id}`,
    name: task.description || task.command.slice(0, 60),
    machine: 'system',
    state: last ? states[last.state] : 'scheduled',
    enabled: task.enabled,
    schedule: ruleOf(task.schedule),
    lastAt: last?.time_started?.$date,
    took: between(last?.time_started?.$date, last?.time_finished?.$date),
    problem: last?.state === 'FAILED' ? last.error?.slice(0, 200) : undefined,
    cannot: ['stop', task.enabled ? 'enable' : 'disable'],
  };
}

export const collectJobs = (lab: NasLab) =>
  use(lab, async (session) => {
    const [scrubs, crons, pools, runs] = await Promise.all([
      session.call<ScrubTask[]>('pool.scrub.query'),
      session.call<CronJob[]>('cronjob.query'),
      session.call<Pool[]>('pool.query'),
      session.call<Job[]>('core.get_jobs', [['method', '=', 'cronjob.run']], { order_by: ['-id'], limit: 100 }),
    ]);
    return {
      job: [
        ...scrubs.map((task) =>
          scrubItem(
            task,
            pools.find(({ name }) => name === task.pool_name),
          ),
        ),
        ...crons.map((task) =>
          cronItem(
            task,
            runs.find((run) => run.arguments[0] === task.id),
          ),
        ),
      ],
    };
  });

const parts = ({ id }: Pick<Item<typeof job>, 'id'>) => {
  const [type, number] = id.split('/');
  return { type, number: Number(number) };
};

async function poolOf(session: Session, number: number): Promise<string> {
  const [task] = await session.call<ScrubTask[]>('pool.scrub.query', [['id', '=', number]]);
  if (!task) throw new Error('This schedule does not exist anymore');
  return task.pool_name;
}

export const scrub = (lab: NasLab, pool: string, action: 'START' | 'STOP') =>
  use(lab, async (session) => {
    await session.call<number>('pool.scrub.scrub', pool, action);
    lab.refresh('storage');
    lab.refresh('jobs');
  });

export const runJob = (lab: NasLab, item: Pick<Item<typeof job>, 'id'>, on: boolean) =>
  use(lab, async (session) => {
    const { type, number } = parts(item);
    if (type === 'scrub') await session.call('pool.scrub.scrub', await poolOf(session, number), on ? 'START' : 'STOP');
    else await session.call('cronjob.run', number);
    lab.refresh('jobs');
  });

export const switchJob = (lab: NasLab, item: Pick<Item<typeof job>, 'id'>, enabled: boolean) =>
  use(lab, async (session) => {
    const { type, number } = parts(item);
    await session.call(type === 'scrub' ? 'pool.scrub.update' : 'cronjob.update', number, { enabled });
    lab.refresh('jobs');
  });
