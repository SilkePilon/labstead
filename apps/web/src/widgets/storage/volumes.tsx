import { spanOf } from '../../state/boards';
import { opener, Tasks } from '../../ui/act';
import type { FaceProps } from '../kit';
import { useById } from '../machines/lib';
import { Empty, Face } from '../parts';
import { useVolumes } from './use-volumes';
import { VolumeRow } from './volume-row';

export default function Volumes({ id, size }: FaceProps) {
  const { list, state } = useVolumes();
  const apps = useById('app');
  const [, h] = spanOf(size);
  const count = h === 2 ? 5 : 2;
  const at = opener(id);
  return (
    <Face icon="database" title="Volume forecast" aside={h === 2 && list.length ? 'Free space' : undefined}>
      <Tasks rows={count}>
        {list.slice(0, count).map((one) => (
          <VolumeRow
            key={one.volume.id}
            one={one}
            apps={apps}
            brief
            {...at(one.volume.id, { name: 'volumes', id: one.volume.id })}
          />
        ))}
      </Tasks>
      {!list.length && state !== 'loading' && <Empty>No volumes with a size</Empty>}
    </Face>
  );
}
