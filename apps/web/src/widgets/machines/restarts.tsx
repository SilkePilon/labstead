import { useState } from 'react';
import { Bars } from '../../dither/charts';
import { useFormat } from '../../format';
import type { FaceProps } from '../kit';
import { Big, Face, Pair, Under } from '../parts';
import { useRestarts } from './use-restarts';

const FEW = 12;
export default function Restarts({ size }: FaceProps) {
  const format = useFormat();
  const [hover, setHover] = useState<number | null>(null);
  const { hours, stacks, list, total } = useRestarts();
  const small = size === '1x1';
  const first = small ? hours.length - FEW : 0;
  const at = hover === null ? undefined : hours[hover + first];
  const most = list[0]?.app.name;
  return (
    <Face
      icon="restart"
      title="Restarts"
      aside={small ? undefined : at ? `From ${format.clock(at.time)}` : 'Last 24 hours'}
    >
      <Big value={at ? at.broken + at.other : total} />
      {small ? (
        <Under>{at ? `from ${format.clock(at.time)}` : (most ?? 'Last 24 hours')}</Under>
      ) : (
        most && (
          <div className="pairs">
            <Pair label="Highest" value={most} />
          </div>
        )
      )}
      <Bars
        className={small ? 'days short' : 'days'}
        stacks={stacks.slice(first)}
        top={Math.max(3, ...stacks.slice(first).map(({ parts }) => parts[0]!.value + parts[1]!.value))}
        hover={hover}
        onHover={setHover}
      />
    </Face>
  );
}
