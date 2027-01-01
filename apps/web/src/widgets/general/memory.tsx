import { Meter } from '../../dither/charts';
import { useFormat } from '../../format';
import { useItems } from '../../live/hooks';
import { totalsOf } from '../../live/lab';
import type { FaceProps } from '../kit';
import { Big, Empty, Face, Foot } from '../parts';

export default function Memory({ size }: FaceProps) {
  const format = useFormat();
  const { items, state } = useItems('machine');
  const { memoryUsed: used, memorySize: total, memory: share } = totalsOf(items);
  const small = size === '1x1';
  if (!total)
    return (
      <Face icon="memory" title="Memory">
        {state !== 'loading' && <Empty>No readings yet</Empty>}
      </Face>
    );
  return (
    <Face icon="memory" title="Memory">
      <Big value={share === undefined ? '–' : Math.round(share)} unit="%" />
      {!small && <p className="amount tab">{format.memory(used)} used</p>}
      <Meter value={(share ?? 0) / 100} segments={small ? 8 : 16} className="bar" />
      <Foot left={`${format.memory(total - used)} free`} right={small ? undefined : `${format.memory(total)} total`} />
    </Face>
  );
}
