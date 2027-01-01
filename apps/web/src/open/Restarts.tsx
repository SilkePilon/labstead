import { useState } from 'react';
import { Bars } from '../dither/charts';
import { HOUR, useFormat, useMinute } from '../format';
import { useMay } from '../live/hooks';
import { can } from '../live/kinds';
import { pushView } from '../state/ui';
import { Go, Task, Tasks } from '../ui/act';
import { Icon } from '../ui/icon';
import { ItemMark } from '../ui/mark';
import { useParts } from '../widgets/machines/pods';
import { useRestarts } from '../widgets/machines/use-restarts';
import { Frame } from './Sheet';

const TICKS = 6;
export default function Restarts() {
  const format = useFormat();
  useMinute();
  const [hover, setHover] = useState<number | null>(null);
  const { hours, stacks, list, total, state } = useRestarts();
  const { running, down, word } = useParts();
  const logs = useMay('logs');
  const at = hover === null ? undefined : hours[hover];
  const counts = new Set(list.map(({ app }) => app.id));
  const quiet = down.filter((part) => !counts.has(part.app ?? ''));
  return (
    <Frame
      loading={state === 'loading'}
      lead={<Icon name="restart" size={18} />}
      title="Restarts"
      note={
        down.length ? (
          <span className="bad">{format.plural(down.length, word)} down</span>
        ) : running ? (
          `${format.plural(running, word)} running`
        ) : undefined
      }
    >
      <div className="figure">
        <p className="big tab">{at ? at.broken + at.other : total}</p>
        <p className="figure-line">
          {at ? `Between ${format.clock(at.time)} and ${format.clock(at.time + HOUR)}` : 'Last 24 hours'}
        </p>
      </div>
      <Bars
        className="chart short bars"
        stacks={stacks}
        top={Math.max(3, ...hours.map(({ broken, other }) => broken + other))}
        hover={hover}
        onHover={setHover}
      />
      <div className="axis tab" aria-hidden>
        {hours.map(
          ({ time }, i) =>
            i % (hours.length / TICKS) === 1 && (
              <span key={time} style={{ left: `${((i + 0.5) / hours.length) * 100}%` }}>
                {format.clock(time)}
              </span>
            ),
        )}
      </div>
      {list.length > 0 && <h3 className="sub">Cause</h3>}
      <Tasks open>
        {list.map(({ app, count, last, why }) => {
          const go = () => pushView({ name: 'app', id: app.id });
          return (
            <Task
              key={app.id}
              go={go}
              lead={<ItemMark item={app} />}
              title={app.name}
              tone={app.state === 'down' ? 'bad' : undefined}
              note={why ?? (app.state === 'down' ? 'Down' : 'Running again')}
              side={`${count}×, last at ${format.since(last)}`}
              act={
                logs &&
                can(app, 'logs') && <Go label="Logs" run={() => pushView({ name: 'app', id: app.id, tab: 'logs' })} />
              }
            />
          );
        })}
      </Tasks>
      {quiet.length > 0 && (
        <>
          <h3 className="sub">Down</h3>
          <Tasks open>
            {quiet.map((part) => (
              <Task
                key={part.id}
                go={() => pushView({ name: 'part', id: part.id })}
                lead={<ItemMark item={part} />}
                title={part.name}
                tone="bad"
                note={part.problem ?? 'Not running'}
                side={part.since === undefined ? undefined : `since ${format.since(part.since)}`}
              />
            ))}
          </Tasks>
        </>
      )}
      {!list.length && !quiet.length && state !== 'loading' && <p className="none">No restarts in the last 24 hours</p>}
    </Frame>
  );
}
