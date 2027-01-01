import { useFormat, useMinute } from '../../format';
import { spanOf } from '../../state/boards';
import { opener, Tasks } from '../../ui/act';
import type { FaceProps } from '../kit';
import { Big, Empty, Foot, Under } from '../parts';
import { fitOf } from '../short';
import { SourceFace } from '../source';
import { SyncRow, useSyncFolders } from './sync-row';

export default function Synced({ id, size }: FaceProps) {
  const format = useFormat();
  useMinute();
  const { list, broken, busy, left, state, sources } = useSyncFolders();
  const [w, h] = spanOf(size);
  const at = opener(id);
  const head = { icon: 'sync', title: 'Synced folders', only: sources.only } as const;
  if (!list.length) return <SourceFace {...head}>{state !== 'loading' && <Empty>No synced folders</Empty>}</SourceFace>;
  if (w === 1) {
    const [value, unit] = format.parts.bytes(left);
    return (
      <SourceFace {...head}>
        {broken.length ? (
          <Big value={broken.length} unit="behind" size={fitOf(broken.length, 'behind')} />
        ) : busy.length && left ? (
          <Big value={value} unit={unit} />
        ) : (
          <Big value="Synced" size={34} />
        )}
        <Under tone={broken.length ? 'warn' : undefined}>
          {broken[0]?.name ?? (busy.length ? 'left to sync' : format.plural(list.length, 'folder'))}
        </Under>
        {busy.length > 0 && <Foot left={busy[0]!.name} />}
      </SourceFace>
    );
  }
  const count = h === 2 ? 5 : 2;
  return (
    <SourceFace
      {...head}
      aside={broken.length ? `${broken.length} out of sync` : busy.length ? 'Syncing…' : 'All synced'}
    >
      <Tasks rows={count}>
        {list.slice(0, count).map((folder) => (
          <SyncRow
            key={folder.id}
            folder={folder}
            source={sources.many ? sources.of(folder) : undefined}
            {...at(folder.id, { name: 'synced' })}
          />
        ))}
      </Tasks>
    </SourceFace>
  );
}
