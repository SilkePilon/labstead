import { Meter } from '../../dither/charts';
import { MINUTE, useFormat } from '../../format';
import { useItems } from '../../live/hooks';
import type { FaceProps } from '../kit';
import { Big, Empty, Face } from '../parts';
import { AMBER } from './lib';

export default function Ups({ size }: FaceProps) {
  const format = useFormat();
  const { items, state } = useItems('ups');
  const small = size === '1x1';
  const weight = (one: (typeof items)[number]) => (one.onBattery ? 2 : one.state === 'offline' ? 1 : 0);
  const ups = [...items].sort((a, b) => weight(b) - weight(a))[0];
  if (!ups)
    return (
      <Face icon="battery" title="UPS">
        {state !== 'loading' && <Empty>No UPS found</Empty>}
      </Face>
    );
  const title = items.length > 1 ? ups.name : 'UPS';
  if (ups.state === 'offline')
    return (
      <Face icon="battery" title={title}>
        <Big value="Offline" size={small ? 30 : undefined} tone="bad" />
      </Face>
    );
  const charge = `${Math.round(ups.charge)}% charged`;
  const aside = ups.onBattery ? (
    <span className="bad">On battery</span>
  ) : ups.input === undefined ? undefined : (
    `Input ${Math.round(ups.input)} V`
  );
  return (
    <Face icon="battery" title={title} aside={small ? undefined : aside}>
      {ups.runtime === undefined ? (
        <Big value={Math.round(ups.charge)} unit="%" tone={ups.onBattery ? 'bad' : undefined} />
      ) : (
        <Big value={Math.round(ups.runtime / MINUTE)} unit="min" tone={ups.onBattery ? 'bad' : undefined} />
      )}
      {!small && ups.load !== undefined && <p className="amount tab">{format.percent(ups.load)} load</p>}
      <Meter
        value={ups.charge / 100}
        segments={small ? 8 : 16}
        tone={ups.onBattery || ups.charge < 50 ? AMBER : undefined}
        className="bar"
      />
      <p className="foot tab">
        <span>{small && ups.onBattery ? <span className="bad">On battery</span> : charge}</span>
      </p>
    </Face>
  );
}
