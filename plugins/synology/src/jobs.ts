import type { Draft, job } from '@labstead/sdk';
import { each } from '../../docker/src/engine/pool.ts';
import { timeOf } from './clock.ts';
import { dsm, maybe } from './dsm.ts';
import type { NasLab } from './options.ts';
import type { Plan, Ran, Smart, Task } from './shapes.ts';
import { isScrubbing, poolName, readStorage } from './storage.ts';

type JobItem = Draft<typeof job>;

const TASKS = 'SYNO.Core.TaskScheduler';
const SYSTEM = 'system';
const MOST_RUNS = 20;
const leftOut = /backup|snapshot|replic|smart/i;
const ranAlone = ['script', 'event_script'];
const plain = (text: string) => text.replace(/#[^#]*#/g, '').trim();

const readTasks = async (lab: NasLab) =>
  (
    await dsm<{ tasks: Task[] }>(lab, TASKS, 'list', {
      sort_by: 'next_trigger_time',
      sort_direction: 'ASC',
      offset: 0,
      limit: 200,
    })
  ).tasks.filter(({ type, action }) => !leftOut.test(`${type} ${type === 'script' ? '' : action}`));

function taskItem(task: Task, runs: Ran[]): JobItem {
  const last = runs[0];
  const [from, to] = [timeOf(last?.start_time), timeOf(last?.stop_time)];
  const failed = last && last.exit_code !== 0;
  return {
    id: `task/${task.id}`,
    name: plain(task.name) || plain(task.action) || 'Task',
    machine: SYSTEM,
    state: last ? (failed ? 'failed' : 'succeeded') : 'scheduled',
    enabled: task.enable,
    nextAt: task.enable ? timeOf(task.next_trigger_time) : undefined,
    lastAt: from,
    took: from !== undefined && to !== undefined ? Math.max(0, to - from) : undefined,
    problem: failed ? `Exit code ${last.exit_code}` : undefined,
    cannot: ['stop', task.enable ? 'enable' : 'disable', ...(task.can_run ? [] : ['run'])],
  };
}

export async function collectJobs(lab: NasLab) {
  const [plan, smart, tasks, storage] = await Promise.all([
    maybe(dsm<Plan>(lab, 'SYNO.Storage.CGI.Storage', 'get_sche_task_list')),
    maybe(dsm<Smart>(lab, 'SYNO.Storage.CGI.Smart.Scheduler', 'list')),
    maybe(readTasks(lab)),
    readStorage(lab),
  ]);
  const runs = new Map(
    await each(
      (tasks ?? []).filter(({ type }) => ranAlone.includes(type)).slice(0, MOST_RUNS),
      async ({ id }) => [id, (await maybe(dsm<Ran[]>(lab, TASKS, 'get_history_status_list', { id }))) ?? []] as const,
    ),
  );
  const pools = new Map(storage.storagePools.map((one) => [one.id, one]));
  return {
    job: [
      ...(plan?.data_scrubbing?.tasks ?? []).flatMap(({ next_run_time: next, target }): JobItem[] =>
        target.flatMap((id) => {
          const one = pools.get(id);
          if (!one) return [];
          const busy = isScrubbing(one);
          return [
            {
              id: `scrub/${id}`,
              name: `Check disks of ${poolName(one).toLowerCase()}`,
              machine: SYSTEM,
              state: busy ? 'running' : one.last_done_time ? 'succeeded' : 'scheduled',
              enabled: true,
              nextAt: next ? next * 1000 : undefined,
              lastAt: one.last_done_time ? one.last_done_time * 1000 : undefined,
              cannot: [busy ? 'run' : 'stop', 'enable', 'disable'],
            },
          ];
        }),
      ),
      ...(smart?.items ?? []).map(
        ({ id, task_name: name, enabled, next_trigger_time: next }): JobItem => ({
          id: `smart/${id}`,
          name: plain(name) || 'Disk test',
          machine: SYSTEM,
          state: storage.disks.some((one) => one.smart_testing) ? 'running' : 'scheduled',
          enabled,
          nextAt: enabled ? timeOf(next) : undefined,
          cannot: ['run', 'stop', 'enable', 'disable'],
        }),
      ),
      ...(tasks ?? []).map((task) => taskItem(task, runs.get(task.id) ?? [])),
    ],
  };
}

async function taskOf(lab: NasLab, id: string): Promise<Task> {
  const task = (await readTasks(lab)).find((one) => `task/${one.id}` === id);
  if (!task) throw new Error('This task no longer exists');
  return task;
}

export async function runTask(lab: NasLab, item: string) {
  const { id, real_owner } = await taskOf(lab, item);
  await dsm(lab, TASKS, 'run', { tasks: [{ id, real_owner }] });
  lab.refresh('jobs');
}

export async function switchTask(lab: NasLab, item: string, enable: boolean) {
  const { id, real_owner } = await taskOf(lab, item);
  await dsm(lab, TASKS, 'set_enable', { status: [{ id, real_owner, enable }] });
  lab.refresh('jobs');
}
