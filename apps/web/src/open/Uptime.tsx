import { useState } from 'react';
import { Dither } from '../dither/charts';
import { hex, type Paint, ramp } from '../dither/engine';
import { glow } from '../dither/trouble';
import { DAY, useFormat } from '../format';
import { useItems } from '../live/hooks';
import type { AnyItem } from '../live/kinds';
import { serverNow } from '../live/time';
import { pushView } from '../state/ui';
import { Icon } from '../ui/icon';
import { Logo } from '../ui/logo';
import { type DayAt, Services, useUptime, viewOfCheck } from '../widgets/general/services';
import { Frame } from './Sheet';

const tones = { bad: ramp(hex('#e05a65')), look: ramp(hex('#e5a95e')) };
const paints = Object.fromEntries(
  Object.entries(tones).map(([tone, steps]): [string, Paint] => [
    tone,
    (frame) => glow(frame, steps, 0.74, (_, v) => 0.2 + 0.7 * v),
  ]),
) as Record<keyof typeof tones, Paint>;
const LONG = 60 * 60_000;

const PAST = 90 * DAY;
export default function Uptime() {
  const format = useFormat();
  const { rows, down, dayText, period, state } = useUptime();
  const [over, setOver] = useState<DayAt>(null);
  const { items: apps } = useItems('app');
  const outages = useItems('event')
    .items.filter((event) => event.type === 'outage' && serverNow() - event.at < PAST)
    .sort((a, b) => b.at - a.at);
  return (
    <Frame
      loading={state === 'loading'}
      lead={<Icon name="activity" size={18} />}
      title="Uptime"
      note={
        down ? (
          <span className="bad">{format.plural(down, 'service')} down</span>
        ) : rows.length ? (
          'All services up'
        ) : undefined
      }
      actions={<span className="quiet tab">{over && rows[over[0]] ? dayText(over) : period}</span>}
    >
      {rows.length > 0 && (
        <Services
          rows={rows}
          at={over}
          onAt={setOver}
          size={28}
          className="open"
          onPick={(row) => pushView(viewOfCheck(row.check))}
        />
      )}
      {!rows.length && state !== 'loading' && <p className="none">No services yet</p>}
      {outages.length > 0 && (
        <>
          <h3 className="sub">Incidents</h3>
          <ul className="wrong">
            {outages.map((event) => {
              const app = apps.find((one) => one.id === event.app) as AnyItem | undefined;
              const lasted = event.endedAt ? event.endedAt - event.at : undefined;
              return (
                <li key={event.id}>
                  <span className="app-card" style={{ width: 28 }}>
                    <Dither paint={paints[lasted === undefined || lasted > LONG ? 'bad' : 'look']} className="fill" />
                    {app ? (
                      <Logo name={app.logo} label={app.name} size={16} />
                    ) : (
                      <Icon name={event.machine ? 'server' : 'globe'} size={14} />
                    )}
                  </span>
                  <b className="cut">{event.name}</b>
                  <span>{lasted === undefined ? 'Ongoing' : format.lasted(lasted)}</span>
                  <span className="tab">{format.daysFrom(event.at) === 0 ? 'Today' : format.longDate(event.at)}</span>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </Frame>
  );
}
