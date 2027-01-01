import { Meter } from '../../dither/charts';
import { useFormat } from '../../format';
import { useItems } from '../../live/hooks';
import { totalsOf } from '../../live/lab';
import type { FaceProps } from '../kit';
import { Big, Empty, Face, Foot } from '../parts';

export default function Storage({ size }: FaceProps) {
  const format = useFormat();
  const { items, state } = useItems('machine');
  const { diskUsed: used, diskSize: total, disk: share } = totalsOf(items);
  const small = size === '1x1';
  if (!total)
    return (
      <Face icon="drive" title="Storage">
        {state !== 'loading' && <Empty>No disks found</Empty>}
      </Face>
    );
  return (
    <Face icon="drive" title="Storage">
      <Big value={Math.round(share ?? 0)} unit="%" />
      {!small && <p className="amount tab">{format.bytes(used)} used</p>}
      <Meter value={(share ?? 0) / 100} className="bar" />
      <Foot left={`${format.bytes(total - used)} free`} right={small ? undefined : `${format.bytes(total)} total`} />
    </Face>
  );
}
