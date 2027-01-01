import type { Issue } from '@labstead/protocol';
import { useFormat } from '../format';
import { useCall } from '../live/hooks';
import { Tasks } from '../ui/act';
import { Icon } from '../ui/icon';
import { Ended } from './Needs';
import { Frame } from './Sheet';

const DAYS = 30;
export default function Alerts() {
  const format = useFormat();
  const { data, state, fault } = useCall('issues.past', { days: DAYS, limit: 300 }, { fresh: 0 });
  const days = new Map<string, Issue[]>();
  for (const issue of data ?? []) {
    const day = format.dayKey(issue.ended!);
    days.set(day, [...(days.get(day) ?? []), issue]);
  }
  return (
    <Frame
      lead={<Icon name="history" size={18} />}
      title="Ended alerts"
      note={`Last ${DAYS} days`}
      loading={state === 'loading'}
    >
      {[...days].map(([day, list]) => (
        <section key={day}>
          <h3 className="sub">{format.day(list[0]!.ended!)}</h3>
          <Tasks open>
            {list.map((issue) => (
              <Ended key={issue.id + issue.ended} issue={issue} format={format} />
            ))}
          </Tasks>
        </section>
      ))}
      {state !== 'loading' && !days.size && <p className="none">{fault ?? 'No ended alerts'}</p>}
    </Frame>
  );
}
