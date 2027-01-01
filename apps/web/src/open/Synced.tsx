import { useFormat, useMinute } from '../format';
import { Tasks } from '../ui/act';
import { Icon } from '../ui/icon';
import { Logo } from '../ui/logo';
import { SyncRow, useSyncFolders } from '../widgets/work/sync-row';
import { useMany } from './many';
import { RowMenu } from './row-menu';
import { Frame } from './Sheet';

export default function Synced() {
  const format = useFormat();
  useMinute();
  const { list, broken, busy, left, state, sources } = useSyncFolders();
  const many = useMany(list, 'folders', ({ name }) => name);
  const { only } = sources;
  return (
    <Frame
      loading={state === 'loading'}
      lead={only?.logo ? <Logo name={only.logo} label={only.name} size={22} /> : <Icon name="sync" size={18} />}
      title="Synced folders"
      note={
        list.length
          ? broken.length
            ? `${broken.length} out of sync`
            : busy.length
              ? `${format.bytes(left)} left to sync`
              : 'All synced'
          : undefined
      }
      bar={many.bar}
    >
      <Tasks open>
        {many.list.map((folder) => (
          <SyncRow
            key={folder.id}
            folder={folder}
            source={sources.many ? sources.of(folder) : undefined}
            full
            act={
              <RowMenu
                item={folder}
                actions={folder.state === 'outOfSync' ? ['pause', 'resume'] : ['sync', 'pause', 'resume']}
              />
            }
          />
        ))}
      </Tasks>
      {!list.length && state !== 'loading' && <p className="none">No synced folders</p>}
      {many.end}
    </Frame>
  );
}
