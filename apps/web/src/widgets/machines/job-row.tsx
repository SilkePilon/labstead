import { DAY, type Format, HOUR, MINUTE, useFormat } from '../../format';
import type { ItemOf } from '../../live/kinds';
import { serverNow } from '../../live/time';
import { ActionAct, Chip, Task, type TaskProps } from '../../ui/act';
import { AppMark } from '../../ui/logo';
import type { Source } from '../source';
import { useOffers } from './lib';
import { everyText } from './words';

export type Job = ItemOf<'job'>;
export const dueOf = (format: Format, time: number | undefined) =>
  time === undefined ? undefined : time < serverNow() - LATE ? 'Overdue' : format.due(time);
const LATE = 60_000;
const soonOf = (format: Format, time: number | undefined) => {
  const left = (time ?? 0) - serverNow();
  if (time === undefined || left < 0 || left > DAY) return dueOf(format, time);
  return left < HOUR ? `${Math.max(1, Math.round(left / MINUTE))} min` : format.clock(time);
};
const never = Number.MAX_SAFE_INTEGER;
const rank = (job: Job) => (job.state === 'failed' ? 0 : job.state === 'running' ? 1 : job.enabled ? 2 : 3);
export const byUrgency = (a: Job, b: Job) =>
  rank(a) - rank(b) || (a.nextAt ?? never) - (b.nextAt ?? never) || a.name.localeCompare(b.name);
export const failedOf = (jobs: readonly Job[]) => jobs.filter((job) => job.state === 'failed');

export const JobMark = ({ job, app, from, size }: { job: Job; app?: Source; from?: string; size?: number }) => {
  const logo = job.logo ?? app?.logo;
  return logo ? (
    <AppMark name={logo} label={job.name} from={from} size={size} />
  ) : (
    <Chip icon="clock" from={from} size={size} />
  );
};
export function JobRow({
  job,
  app,
  from,
  size,
  full,
  brief,
  side,
  act,
  ...rest
}: { job: Job; app?: Source; full?: boolean; brief?: boolean; from?: string; size?: number } & Pick<
  TaskProps,
  'go' | 'ref' | 'side' | 'act'
>) {
  const format = useFormat();
  const offers = useOffers(job);
  const bad = job.state === 'failed';
  const retry = bad && offers.get('run');
  const when = job.lastAt === undefined ? '' : format.since(job.lastAt);
  const every = everyText(job.every, job.schedule);
  const last = job.lastAt === undefined ? undefined : `${every ? 'last' : 'Last'} run ${format.past(job.lastAt)}`;
  const queue =
    job.waiting === undefined ? undefined : job.waiting ? `${format.count(job.waiting)} waiting` : 'Nothing waiting';
  const note = bad
    ? `${(full && job.problem) || 'Failed'}${when && ` at ${when}`}`
    : job.state === 'running'
      ? ['Running…', job.waiting ? queue : undefined].filter(Boolean).join(' ')
      : queue && !job.lastAt
        ? queue
        : full
          ? [every, last].filter(Boolean).join(', ') || 'Never run'
          : (every ?? last);
  return (
    <Task
      {...rest}
      lead={<JobMark job={job} app={app} from={from} size={size} />}
      title={job.name}
      tone={bad ? 'bad' : job.enabled ? undefined : 'off'}
      note={brief ? undefined : note}
      side={side ?? (retry ? undefined : !job.enabled ? 'Disabled' : (full ? dueOf : soonOf)(format, job.nextAt))}
      act={act ?? (retry ? <ActionAct action={retry} on={job} label="Retry" done="Succeeded" /> : undefined)}
    />
  );
}
