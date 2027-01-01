import { useState } from 'react';
import { Bars } from '../../dither/charts';
import { useFormat } from '../../format';
import type { FaceProps } from '../kit';
import { Big, Empty, Face } from '../parts';
import { useEnergy, useMonths, usePower } from './use-power';

const DAYS = 30;
const FEW = 12;
export default function Power({ size }: FaceProps) {
  const format = useFormat();
  const [hover, setHover] = useState<number | null>(null);
  const { watts, sources, state } = usePower();
  const small = size === '1x1';
  const days = useEnergy(sources, DAYS).days.slice(small ? -FEW : -DAYS);
  const { soFar } = useMonths(small ? [] : sources);
  const day = hover === null ? undefined : days[hover];
  if (watts === undefined)
    return (
      <Face icon="power" title="Power">
        {state !== 'loading' && <Empty>No power data</Empty>}
      </Face>
    );
  const [now, unit] = format.parts.power(watts);
  const cost = day ? day.kwh : soFar;
  return (
    <Face icon="power" title="Power" aside={small ? undefined : day ? format.day(day.time) : 'Last 30 days'}>
      {day ? (
        <Big value={day.kwh === null ? '–' : day.kwh.toFixed(1)} unit="kWh" />
      ) : (
        <Big value={Number.isNaN(Number(now)) ? now : unit === 'W' ? Math.round(watts) : now} unit={unit} />
      )}
      {!small && cost !== null && (
        <p className="amount tab">
          {format.cost(cost)}
          {day ? '' : ' this month'}
        </p>
      )}
      <Bars
        className="days"
        stacks={days.map(({ time, kwh }) => ({ key: String(time), parts: [{ value: kwh ?? 0, tone: 'tint' }] }))}
        hover={hover}
        onHover={setHover}
      />
    </Face>
  );
}
