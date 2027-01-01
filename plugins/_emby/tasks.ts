import type { Draft, job } from '@labstead/sdk';
import { type Any, cap, DAY, listOf, pageAt, type Row, timeOf } from '../_media/api.ts';
import type { Product } from './product.ts';

const TICKS = 10_000;
const LIBRARY = 'RefreshLibrary';
const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const clockOf = (ticks: unknown) => {
  const minutes = Math.round(Number(ticks) / TICKS / 60_000);
  return `${minutes % 60} ${Math.floor(minutes / 60) % 24}`;
};
const planOf = (
  triggers: Row[],
  endedAt: number | undefined,
): Pick<Draft<typeof job>, 'every' | 'schedule' | 'nextAt'> => {
  const interval = triggers.find(({ Type }) => Type === 'IntervalTrigger');
  const every = Number(interval?.IntervalTicks) / TICKS;
  if (every > 0) return { every, nextAt: endedAt ? Math.max(Date.now(), endedAt + every) : undefined };
  const daily = triggers.find(({ Type }) => Type === 'DailyTrigger');
  if (daily) return { every: DAY, schedule: `${clockOf(daily.TimeOfDayTicks)} * * *` };
  const weekly = triggers.find(({ Type }) => Type === 'WeeklyTrigger');
  if (!weekly) return {};
  return { every: 7 * DAY, schedule: `${clockOf(weekly.TimeOfDayTicks)} * * ${days.indexOf(weekly.DayOfWeek)}` };
};

export async function collectTasks(lab: Any, { quiet, pages }: Product): Promise<Draft<typeof job>[]> {
  const tasks = await lab.get<Row[]>('/ScheduledTasks', { query: { isHidden: false } });
  return tasks
    .filter(({ Key, Name, State, LastExecutionResult: last }) => {
      return !quiet.test(Key || Name) || State !== 'Idle' || last?.Status === 'Failed';
    })
    .map(({ Id, Name, State, Triggers, LastExecutionResult: last }) => {
      const [startedAt, endedAt] = [timeOf(last?.StartTimeUtc), timeOf(last?.EndTimeUtc)];
      const triggers = listOf<Row>(Triggers);
      return {
        id: Id,
        name: cap(Name),
        link: pageAt(lab, pages.tasks),
        state: State !== 'Idle' ? 'running' : !last ? 'scheduled' : last.Status === 'Failed' ? 'failed' : 'succeeded',
        enabled: triggers.length > 0,
        ...planOf(triggers, endedAt),
        lastAt: startedAt,
        took: startedAt && endedAt ? endedAt - startedAt : undefined,
        problem: State === 'Idle' && last?.Status === 'Failed' ? problemOf(last) : undefined,
        cannot: State === 'Idle' ? ['stop'] : ['run'],
      };
    });
}
const problemOf = ({ ErrorMessage }: Row) =>
  String(ErrorMessage || 'Failed')
    .split('\n', 1)[0]!
    .slice(0, 160);

export async function runTask(lab: Any, id: string): Promise<void> {
  await lab.post(`/ScheduledTasks/Running/${encodeURIComponent(id)}`);
  lab.refresh('jobs');
  for (let round = 0; ; round++) {
    await lab.sleep(round < 10 ? '1s' : '5s');
    const {
      State,
      CurrentProgressPercentage,
      LastExecutionResult: last,
    } = await lab.get<Row>(`/ScheduledTasks/${encodeURIComponent(id)}`);
    if (State !== 'Idle') {
      lab.step('Running…', Number(CurrentProgressPercentage) || 0);
      continue;
    }
    if (last?.Status === 'Failed') throw new Error(problemOf(last));
    if (/^(Cancelled|Aborted)$/.test(last?.Status)) throw new Error('The job was stopped');
    return;
  }
}

export const stopTask = (lab: Any, id: string) => lab.delete(`/ScheduledTasks/Running/${encodeURIComponent(id)}`);

export async function scanLibraries(lab: Any): Promise<void> {
  const tasks = await lab.get<Row[]>('/ScheduledTasks');
  const task = tasks.find(({ Key }) => Key === LIBRARY);
  if (!task) throw new Error('There is no job that scans the libraries');
  await runTask(lab, task.Id);
}
