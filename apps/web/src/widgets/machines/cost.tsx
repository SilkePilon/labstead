import { useState } from 'react';
import { Bars } from '../../dither/charts';
import { useFormat } from '../../format';
import { useSettings } from '../../live/hooks';
import type { FaceProps } from '../kit';
import { Big, Empty, Face, Under } from '../parts';
import { useMonths, usePower } from './use-power';

const nameOf = (key: string, month: 'long' | 'short') =>
  new Date(`${key}-15T12:00:00Z`).toLocaleDateString('en-GB', { month, timeZone: 'UTC' });
const WHOLE = 10;
export default function Cost({ size }: FaceProps) {
  const format = useFormat();
  const price = useSettings().units.energyPrice;
  const [hover, setHover] = useState<number | null>(null);
  const { sources, state } = usePower();
  const { months, forecast } = useMonths(sources);
  const small = size === '1x1';
  const shown = months[hover ?? months.length - 1]!;
  const digits = small && (shown.kwh ?? 0) * price >= WHOLE ? 0 : 2;
  if (!sources.length)
    return (
      <Face icon="power" title="Energy cost">
        {state !== 'loading' && <Empty>No power data</Empty>}
      </Face>
    );
  return (
    <Face
      icon="power"
      title="Energy cost"
      aside={small ? undefined : hover === null ? 'This month' : nameOf(shown.key, 'long')}
    >
      <Big value={shown.kwh === null ? '–' : format.cost(shown.kwh, digits)} />
      {small ? (
        <Under>{nameOf(shown.key, 'long')}</Under>
      ) : (
        forecast !== undefined && hover === null && <p className="amount tab">{format.cost(forecast)} forecast</p>
      )}
      <Bars
        className={small ? 'days short' : 'days'}
        stacks={months.map(({ key, kwh }) => ({ key, parts: [{ value: kwh ?? 0, tone: 'tint' }] }))}
        hover={hover}
        onHover={setHover}
      />
    </Face>
  );
}
