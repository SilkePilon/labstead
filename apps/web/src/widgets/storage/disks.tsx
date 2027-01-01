import { useState } from 'react';
import { Bars } from '../../dither/charts';
import { spanOf } from '../../state/boards';
import { opener, Tasks } from '../../ui/act';
import type { FaceProps } from '../kit';
import { AMBER } from '../machines/lib';
import { Big, Empty, Face, Pair } from '../parts';
import { DiskRow } from './disk-row';
import { useDisks } from './use-disks';

const ROWS = 7;
const FEWEST = 4;
const MOST = 30;
export default function Disks({ id, size }: FaceProps) {
  const [, h] = spanOf(size);
  const [hover, setHover] = useState<number | null>(null);
  const { all, wearing, state } = useDisks();
  const at = opener(id);
  const list = wearing.slice(0, MOST);
  const shown = list[hover ?? 0];
  if (!shown) {
    const ill = all.filter(({ bad }) => bad).length;
    return (
      <Face icon="drive" title="Disk health" aside={h === 2 && all.length ? `${all.length} disks` : undefined}>
        {!all.length ? (
          state !== 'loading' && <Empty>No disks found</Empty>
        ) : h === 1 ? (
          <Big
            value={ill || all.length}
            unit={ill ? 'need attention' : all.length === 1 ? 'disk healthy' : 'disks healthy'}
            tone={ill ? 'bad' : undefined}
          />
        ) : (
          <Tasks rows={Math.max(FEWEST, Math.min(ROWS, all.length))} flat>
            {all.slice(0, ROWS).map((one) => (
              <DiskRow key={one.disk.id} one={one} size={30} {...at(one.disk.id, { name: 'disks' })} />
            ))}
          </Tasks>
        )}
      </Face>
    );
  }
  if (h === 1)
    return (
      <Face icon="drive" title="SSD health" aside={shown.name}>
        <Big value={Math.round(shown.life!)} unit="% remaining" />
        {shown.end && (
          <div className="pairs">
            <Pair label="Estimated end of life" value={shown.end} />
          </div>
        )}
        <Bars
          className="days"
          top={100}
          stacks={list.map(({ disk, life, worn }) => ({
            key: disk.id,
            parts: [{ value: life!, tone: worn ? AMBER : 'tint' }],
          }))}
          hover={hover}
          onHover={setHover}
        />
      </Face>
    );
  return (
    <Face icon="drive" title="SSD health" aside="Remaining life">
      <Tasks rows={Math.max(FEWEST, Math.min(ROWS, wearing.length))} flat>
        {wearing.slice(0, ROWS).map((one) => (
          <DiskRow key={one.disk.id} one={one} size={30} {...at(one.disk.id, { name: 'disks' })} />
        ))}
      </Tasks>
    </Face>
  );
}
