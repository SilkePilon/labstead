import { useState } from 'react';
import { Bars, Meter } from '../dither/charts';
import { MINUTE, useFormat } from '../format';
import { useSettings } from '../live/hooks';
import { pushView } from '../state/ui';
import { Icon } from '../ui/icon';
import { useEnergy, useMonths, usePower } from '../widgets/machines/use-power';
import { Frame } from './Sheet';

const DAYS = 30;
const marks = [29, 22, 15, 8, 1];
export default function Power() {
  const format = useFormat();
  const [hover, setHover] = useState<number | null>(null);
  const { watts, parts, sources, ups, state } = usePower();
  const days = useEnergy(sources, DAYS).days.slice(-DAYS);
  const { soFar, last } = useMonths(sources);
  const price = useSettings().units.energyPrice;
  const day = hover === null ? undefined : days[hover];
  const [value, unit] = format.parts.power(watts ?? 0);
  const bills = [
    soFar !== null && `${format.cost(soFar)} this month`,
    last !== null && `${format.cost(last)} last month`,
  ].filter(Boolean);
  const peak = Math.max(1, ...parts.map(({ power }) => power));
  const facts = ups && [
    ups.runtime !== undefined && `UPS runtime: ${Math.round(ups.runtime / MINUTE)} minutes`,
    ups.load !== undefined && `${ups.runtime === undefined ? 'UPS: ' : 'at '}${Math.round(ups.load)}% load`,
  ];
  return (
    <Frame
      loading={state === 'loading'}
      lead={<Icon name="power" size={18} />}
      title="Power"
      actions={watts !== undefined && <span className="quiet tab">{format.price(price)} per kWh</span>}
    >
      {watts === undefined ? (
        <p className="none">{state === 'loading' ? 'Loading…' : 'No power data'}</p>
      ) : (
        <>
          <div className="figure">
            <p className="big tab">
              {day ? (day.kwh?.toFixed(1) ?? '–') : unit === 'W' ? Math.round(watts) : value}
              <small>{day ? 'kWh' : unit}</small>
            </p>
            <p className="figure-line">
              {day
                ? [format.day(day.time), day.kwh !== null && format.cost(day.kwh)].filter(Boolean).join(', ')
                : bills.join(', ')}
            </p>
          </div>
          <Bars
            className="chart bars"
            hover={hover}
            onHover={setHover}
            stacks={days.map(({ time, kwh }) => ({ key: String(time), parts: [{ value: kwh ?? 0, tone: 'tint' }] }))}
          />
          <div className="axis tab" aria-hidden>
            {marks.map((back) => {
              const at = days[days.length - 1 - back];
              return (
                at && (
                  <span key={back} style={{ left: `${((days.length - back - 0.5) / days.length) * 100}%` }}>
                    {format.day(at.time)}
                  </span>
                )
              );
            })}
          </div>
          {parts.length > 0 && <h3 className="sub">By device</h3>}
          <ul className="shares">
            {parts.map(({ kind, id, name, power }) => {
              const body = (
                <>
                  <span className="cut">{name}</span>
                  <Meter value={power / peak} rows={4} />
                  <b className="tab">{format.power(Math.round(power))}</b>
                </>
              );
              return (
                <li key={`${kind} ${id}`}>
                  {kind === 'rest' ? (
                    <div>{body}</div>
                  ) : (
                    <button type="button" onClick={() => pushView({ name: kind, id })}>
                      {body}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
      {ups && facts?.some(Boolean) && (
        <button type="button" className="note note-open" onClick={() => pushView({ name: 'ups', id: ups.id })}>
          <Icon name="battery" size={16} /> {facts.filter(Boolean).join(' ')}
        </button>
      )}
    </Frame>
  );
}
