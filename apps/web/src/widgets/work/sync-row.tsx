import { useMemo } from 'react';
import { Working } from '../../dither/busy';
import { useFormat } from '../../format';
import { useItems } from '../../live/hooks';
import type { ItemOf } from '../../live/kinds';
import { ActionAct, Task, type TaskProps } from '../../ui/act';
import { useOffers } from '../machines/lib';
import { type Source, SourceChip, useSources } from '../source';

export type SyncFolder = ItemOf<'syncFolder'>;
const order: Record<SyncFolder['state'], number> = { outOfSync: 0, syncing: 1, synced: 2, paused: 3 };
export function useSyncFolders() {
  const { items, state } = useItems('syncFolder');
  const sources = useSources(items);
  const list = useMemo(
    () => [...items].sort((a, b) => order[a.state] - order[b.state] || a.name.localeCompare(b.name)),
    [items],
  );
  return {
    list,
    broken: list.filter((folder) => folder.state === 'outOfSync'),
    busy: list.filter((folder) => folder.state === 'syncing'),
    left: list.reduce((sum, { left = 0 }) => sum + left, 0),
    state,
    sources,
  };
}
export function SyncRow({
  folder,
  source,
  from,
  size,
  full,
  act,
  ...rest
}: { folder: SyncFolder; source?: Source; from?: string; size?: number; full?: boolean } & Pick<
  TaskProps,
  'go' | 'ref' | 'act'
>) {
  const format = useFormat();
  const offers = useOffers(folder);
  const broken = folder.state === 'outOfSync';
  const busy = folder.state === 'syncing';
  const sync = broken && offers.get('sync');
  const facts = [
    folder.size !== undefined && format.bytes(folder.size),
    full && folder.items !== undefined && format.plural(folder.items, 'item'),
    folder.devices !== undefined && format.plural(folder.devices, 'device'),
  ].filter(Boolean);
  return (
    <Task
      {...rest}
      lead={
        <SourceChip icon="folder" source={source} from={from} size={size}>
          {busy && <Working />}
        </SourceChip>
      }
      title={folder.name}
      tone={broken ? 'warn' : folder.state === 'paused' ? 'off' : undefined}
      note={broken ? (folder.problem ?? 'Out of sync') : facts.join(', ')}
      side={
        busy
          ? folder.left === undefined
            ? 'Syncing…'
            : `${format.bytes(folder.left)} left`
          : broken
            ? undefined
            : folder.state === 'paused'
              ? 'Paused'
              : full && folder.syncedAt !== undefined
                ? format.ago(folder.syncedAt)
                : 'Synced'
      }
      act={
        <>
          {sync && <ActionAct action={sync} on={folder} />}
          {act}
        </>
      }
    />
  );
}
