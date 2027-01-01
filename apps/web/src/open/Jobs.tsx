import { type Ref, useMemo, useState } from 'react';
import { Spans } from '../dither/spans';
import { useFormat, useMinute } from '../format';
import { useAction } from '../live/action';
import { useItems } from '../live/hooks';
import { ActionAct, Tasks } from '../ui/act';
import { Icon } from '../ui/icon';
import { Switch } from '../ui/light';
import { Find } from '../ui/tabs';
import { byUrgency, dueOf, failedOf, type Job, JobRow } from '../widgets/machines/job-row';
import { useOffers } from '../widgets/machines/lib';
import { type Source, useSources } from '../widgets/source';
import { Frame } from './Sheet';

const RUNS = 28;
const MANY = 12;
const Runs = ({ job }: { job: Job }) => {
  const runs = [...(job.runs ?? [])].sort((a, b) => a.at - b.at).slice(-RUNS);
  const first = RUNS - runs.length;
  return (
    <Spans
      rows={[
        {
          from: first / RUNS,
          marks: runs.flatMap(({ result }, i) =>
            result === 'failed' ? [{ at: (first + i + 0.5) / RUNS, bad: true }] : [],
          ),
        },
      ]}
      className="job-runs"
    />
  );
};
function Toggle({ job }: { job: Job }) {
  const offers = useOffers(job);
  const offer = offers.get(job.enabled ? 'disable' : 'enable');
  const work = useAction(offer?.id ?? 'enable', job);
  const busy = work.phase === 'asking' || work.phase === 'busy';
  if (!offer) return null;
  return (
    <>
      {work.phase === 'failed' && <span className="task-side bad">{work.fault ?? 'Failed'}</span>}
      <Switch
        checked={busy ? !job.enabled : job.enabled}
        disabled={busy}
        onCheckedChange={work.run}
        aria-label={job.name}
      />
    </>
  );
}
function JobLine({ job, app, ref }: { job: Job; app?: Source; ref?: Ref<HTMLLIElement> }) {
  const format = useFormat();
  const run = useOffers(job).get('run');
  if (job.state === 'failed') return <JobRow ref={ref} job={job} app={app} full />;
  const next = !job.enabled ? 'Disabled' : (dueOf(format, job.nextAt) ?? (job.waiting === undefined ? '–' : ''));
  return (
    <JobRow
      ref={ref}
      job={job}
      app={app}
      full
      side={
        <span className="going">
          {job.runs && job.runs.length > 0 && <Runs job={job} />}
          <span className="job-next">{next}</span>
        </span>
      }
      act={
        <>
          {run && <ActionAct action={run} on={job} />}
          <Toggle job={job} />
        </>
      }
    />
  );
}
export default function Jobs() {
  const format = useFormat();
  useMinute();
  const { items, state } = useItems('job');
  const { of } = useSources(items);
  const [find, setFind] = useState('');
  const words = find.trim().toLowerCase();
  const list = useMemo(
    () => items.filter((job) => `${job.name} ${of(job)?.name ?? ''}`.toLowerCase().includes(words)).sort(byUrgency),
    [items, of, words],
  );
  const failed = failedOf(items).length;
  const some = items.some((job) => job.runs?.length);
  return (
    <Frame
      loading={state === 'loading'}
      lead={<Icon name="clock" size={18} />}
      title="Scheduled jobs"
      note={failed ? <span className="bad">{failed} failed</span> : items.length ? 'No failures' : undefined}
      bar={items.length > MANY && <Find label="Search jobs" value={find} onValueChange={setFind} />}
    >
      <Tasks open>
        {list.map((job) => (
          <JobLine key={job.id} job={job} app={of(job)} />
        ))}
      </Tasks>
      {!list.length && state !== 'loading' && (
        <p className="none">{find ? `No results for “${find}”` : 'No scheduled jobs'}</p>
      )}
      {some && (
        <p className="note runs-note">
          <Icon name="clock" size={15} /> Last {format.plural(RUNS, 'run')}, latest on the right
        </p>
      )}
    </Frame>
  );
}
