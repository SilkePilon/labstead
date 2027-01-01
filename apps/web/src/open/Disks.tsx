import { useState } from 'react';
import { useFormat } from '../format';
import { pushView } from '../state/ui';
import { Tasks } from '../ui/act';
import { Icon } from '../ui/icon';
import { Find } from '../ui/tabs';
import { DiskRow } from '../widgets/storage/disk-row';
import { useDisks } from '../widgets/storage/use-disks';
import { Frame } from './Sheet';

const MANY = 12;
export default function Disks() {
  const format = useFormat();
  const { all, state } = useDisks();
  const [find, setFind] = useState('');
  const words = find.trim().toLowerCase();
  const list = all.filter(({ name, detail, disk }) =>
    `${name} ${detail ?? ''} ${disk.model ?? ''}`.toLowerCase().includes(words),
  );
  const ill = all.filter(({ bad }) => bad).length;
  return (
    <Frame
      loading={state === 'loading'}
      lead={<Icon name="drive" size={18} />}
      title="Disk health"
      note={
        ill ? (
          <span className="bad">
            {format.plural(ill, 'disk')} {ill === 1 ? 'needs' : 'need'} attention
          </span>
        ) : all.length ? (
          format.plural(all.length, 'disk')
        ) : undefined
      }
      bar={all.length > MANY && <Find label="Search disks" value={find} onValueChange={setFind} />}
    >
      <Tasks open>
        {list.map((one) => (
          <DiskRow key={one.disk.id} one={one} full go={() => pushView({ name: 'disk', id: one.disk.id })} />
        ))}
      </Tasks>
      {!list.length && state !== 'loading' && (
        <p className="none">{find ? `No results for “${find}”` : 'No disks found'}</p>
      )}
    </Frame>
  );
}
