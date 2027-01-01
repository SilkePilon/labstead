import { useState } from 'react';
import { Bars } from '../../dither/charts';
import { useFormat } from '../../format';
import { useItems } from '../../live/hooks';
import { byAge } from '../../live/lab';
import type { FaceProps } from '../kit';
import { Big, Empty, Face } from '../parts';

const MOST = 40;
const FEW = 12;
const COOL = 70;
export default function Temperature({ size }: FaceProps) {
  const format = useFormat();
  const [hover, setHover] = useState<number | null>(null);
  const { items, state } = useItems('machine');
  const small = size === '1x1';
  const warm = items.filter((one) => one.state === 'online' && one.temperature !== undefined);
  const hot = [...warm].sort((a, b) => b.temperature! - a.temperature!);
  const shown = hot.slice(0, small ? FEW : MOST).sort(byAge);
  const over = hover === null ? undefined : shown[hover];
  const fans = warm.filter((one) => one.fan !== undefined && one.fan > 0).length;
  const named = over && (over.fan === undefined ? over.name : `${over.name}, fan ${Math.round(over.fan)} rpm`);
  const first = over ?? hot[0];
  if (!first)
    return (
      <Face icon="temp" title="Temperature">
        {state !== 'loading' && <Empty>No temperature sensors</Empty>}
      </Face>
    );
  return (
    <Face
      icon="temp"
      title="Temperature"
      aside={small ? undefined : (named ?? (fans ? `${format.plural(fans, 'fan')} running` : hot[0]!.name))}
    >
      <Big value={format.degrees(first.temperature!)} unit={format.degree} />
      <Bars
        className={`heat${small ? ' small' : ''}`}
        top={Math.max(COOL, hot[0]!.temperature!)}
        hover={hover}
        onHover={setHover}
        stacks={shown.map(({ id, temperature }) => ({ key: id, parts: [{ value: temperature!, tone: 'tint' }] }))}
      />
    </Face>
  );
}
