import { useState } from 'react';
import { Bars } from '../../dither/charts';
import type { FaceProps } from '../kit';
import { Big, Empty, Face, Under } from '../parts';
import { useGrid } from './use-grid';

const FEW = 14;
export default function Grid({ size }: FaceProps) {
  const [hover, setHover] = useState<number | null>(null);
  const { grid, state, hours, stacks, best, ahead, hourText } = useGrid();
  const small = size === '1x1';
  if (!grid)
    return (
      <Face icon="leaf" title="Renewable energy">
        {state !== 'loading' && <Empty>No grid data</Empty>}
      </Face>
    );
  const first = small && !ahead ? Math.max(0, hours.length - FEW) : 0;
  const shown = small ? stacks.slice(first, first + FEW) : stacks;
  const at = hover === null ? null : hover + first;
  const share = at === null ? grid.renewable : hours[at]?.share;
  const peak = hours.length > 1 ? `Peak at ${hourText(best)}` : undefined;
  return (
    <Face
      icon="leaf"
      title={small ? 'Renewables' : 'Renewable energy'}
      aside={small ? undefined : at === null ? peak : hourText(at)}
    >
      <Big
        value={share === null || share === undefined ? '–' : `${Math.round(share)}%`}
        unit={small || at !== null ? undefined : 'now'}
      />
      {small && <Under>{at === null ? 'of the grid' : `at ${hourText(at)}`}</Under>}
      <Bars
        className={small ? 'days short' : 'hourly'}
        top={Math.max(60, ...hours.map((hour) => hour.share ?? 0)) * 1.04}
        stacks={shown}
        hover={hover}
        onHover={setHover}
      />
      {!small && (
        <ol className="hourly-names tab">
          {hours.map(
            ({ at: time }, i) =>
              i % 6 === 0 && (
                <li key={time} style={{ left: `${((i + 0.5) / hours.length) * 100}%` }}>
                  {hourText(i)}
                </li>
              ),
          )}
        </ol>
      )}
    </Face>
  );
}
