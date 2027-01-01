import { useState } from 'react';
import { Area } from '../dither/charts';
import { useFormat, useMinute } from '../format';
import { useItems } from '../live/hooks';
import { periods, useSeries } from '../live/series';
import { ActionAct, Chip, Task, Tasks } from '../ui/act';
import { Icon } from '../ui/icon';
import { useOffers } from '../widgets/machines/lib';
import { useOutages } from '../widgets/machines/use-outages';
import { Axis, usePeriod, valueAt } from './period';
import { Frame } from './Sheet';

export default function Internet() {
  const format = useFormat();
  useMinute();
  const { period, zoom, tabs } = usePeriod();
  const [hover, setHover] = useState<number | null>(null);
  const { items, state } = useItems('internet');
  const internet = items[0];
  const { values, from, to } = useSeries('internet', internet?.id, 'latency', period);
  const offers = useOffers(internet);
  const outages = useOutages();
  const test = offers.get('test');
  const reconnect = offers.get('reconnect');
  if (!internet)
    return (
      <Frame loading={state === 'loading'} lead={<Icon name="globe" size={18} />} title="Internet">
        <p className="none">{state === 'loading' ? 'Loading…' : 'No internet data'}</p>
      </Frame>
    );
  const online = internet.state === 'online';
  const shown = hover === null ? (online ? internet.latency : undefined) : valueAt(values, hover);
  const since = internet.since;
  const { testDownload: down, testUpload: up, testedAt } = internet;
  const speed = down !== undefined && up !== undefined ? `${format.speed(down)} down / ${format.speed(up)} up` : null;
  const facts = [internet.provider, internet.publicIp].filter(Boolean).join(', ');
  return (
    <Frame
      lead={<Icon name="globe" size={18} />}
      title="Internet"
      note={
        online ? (
          since === undefined ? (
            'Connected'
          ) : (
            `Connected for ${format.lasted(Date.now() - since)}`
          )
        ) : (
          <span className="bad">Offline{since === undefined ? '' : ` since ${format.since(since)}`}</span>
        )
      }
      actions={tabs}
    >
      <div className="figure">
        <p className="big tab">
          {shown === undefined || shown === null ? '–' : Math.round(shown)}
          <small>ms</small>
        </p>
        <p className="figure-line">
          {hover === null
            ? facts
              ? `Latency. ${facts}`
              : 'Latency'
            : format.at(from + (to - from) * hover, periods[period])}
        </p>
      </div>
      <Area values={values} hover={hover} onHover={setHover} onTurn={zoom} className="chart short" />
      <Axis period={period} from={from} to={to} />
      {(speed || test || reconnect) && (
        <Tasks open>
          {(speed || test) && (
            <Task
              key="test"
              lead={<Chip icon="speed" />}
              title={speed ?? 'Speed test'}
              note={testedAt === undefined ? 'Not tested yet' : `Tested ${format.past(testedAt)}`}
              act={test && <ActionAct action={test} on={internet} />}
            />
          )}
          {reconnect && (
            <Task
              key="reconnect"
              lead={<Chip icon="restart" />}
              title="Connection"
              note="Reconnecting takes the internet offline for a moment"
              act={<ActionAct action={reconnect} on={internet} />}
            />
          )}
        </Tasks>
      )}
      <h3 className="sub">Outages</h3>
      {outages.length ? (
        <Tasks open className="slim">
          {outages.map((outage) => (
            <Task
              key={outage.id}
              lead={<Chip icon={/power/i.test(outage.name) ? 'power' : 'globe'} size={30} />}
              title={outage.name}
              note={format.daysFrom(outage.at) === 0 ? 'Today' : format.longDate(outage.at)}
              side={outage.endedAt === undefined ? 'Ongoing' : format.lasted(outage.endedAt - outage.at)}
            />
          ))}
        </Tasks>
      ) : (
        <p className="none">No outages</p>
      )}
    </Frame>
  );
}
