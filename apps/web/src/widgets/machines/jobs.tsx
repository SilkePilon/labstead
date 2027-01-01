import { useFormat, useMinute } from '../../format';
import { useItems } from '../../live/hooks';
import { spanOf } from '../../state/boards';
import { ActionAct, opener, Tasks } from '../../ui/act';
import type { FaceProps } from '../kit';
import { Big, Empty, Face, Foot, FootAct, Under } from '../parts';
import { useSources } from '../source';
import { byUrgency, failedOf, JobRow } from './job-row';
import { useOffers } from './lib';
import { everyText } from './words';

const LONG = 8;
export default function Jobs({ id, size }: FaceProps) {
  const format = useFormat();
  useMinute();
  const { items, state } = useItems('job');
  const { of } = useSources(items);
  const [w, h] = spanOf(size);
  const at = opener(id);
  const jobs = [...items].sort(byUrgency);
  const failed = failedOf(items);
  const broken = failed[0];
  const retry = useOffers(broken).get('run');
  const empty = !items.length && state !== 'loading' && <Empty>No scheduled jobs</Empty>;
  if (w === 1) {
    if (broken)
      return (
        <Face icon="clock" title="Scheduled jobs">
          <Big value={failed.length} unit="failed" />
          <Under>{broken.name}</Under>
          {retry && (
            <FootAct>
              <ActionAct action={retry} on={broken} label="Retry" done="Succeeded" />
            </FootAct>
          )}
        </Face>
      );
    const next = jobs.find((job) => job.enabled && job.nextAt !== undefined);
    const due = next && format.due(next.nextAt!);
    return (
      <Face icon="clock" title={next ? 'Next job' : 'Scheduled jobs'}>
        {next ? (
          <>
            <Big value={due} size={due!.length > LONG ? 24 : 36} />
            <Under>{next.name}</Under>
            <Foot left={everyText(next.every, next.schedule)} />
          </>
        ) : items.length ? (
          <>
            <Big value={items.length} unit={items.length === 1 ? 'job' : 'jobs'} />
            <Under>No failures</Under>
          </>
        ) : (
          empty
        )}
      </Face>
    );
  }
  const count = h === 2 ? 5 : 3;
  return (
    <Face
      icon="clock"
      title="Scheduled jobs"
      aside={items.length ? (failed.length ? `${failed.length} failed` : 'No failures') : undefined}
    >
      <Tasks rows={count} flat={h === 1}>
        {jobs.slice(0, count).map((job) => (
          <JobRow
            key={job.id}
            job={job}
            app={of(job)}
            brief={h === 1}
            size={h === 1 ? 28 : 36}
            {...at(job.id, { name: 'jobs' })}
          />
        ))}
      </Tasks>
      {empty}
    </Face>
  );
}
