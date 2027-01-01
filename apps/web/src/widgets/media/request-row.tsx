import { useMemo } from 'react';
import { useFormat } from '../../format';
import { useItems } from '../../live/hooks';
import type { ItemOf } from '../../live/kinds';
import { ActionAct, Task, type TaskProps } from '../../ui/act';
import { useOffers } from '../machines/lib';
import { type Source, SourceChip, useSources } from '../source';
import { sortIcon } from './sorts';

export type Wish = ItemOf<'request'>;
export function useRequests() {
  const { items, state } = useItems('request');
  const sources = useSources(items);
  const { open, past } = useMemo(() => {
    const at = ({ requestedAt = 0 }: Wish) => requestedAt;
    return {
      open: items.filter((one) => one.state === 'pending').sort((a, b) => at(a) - at(b)),
      past: items.filter((one) => one.state !== 'pending').sort((a, b) => at(b) - at(a)),
    };
  }, [items]);
  return { open, past, state, sources };
}
export function RequestRow({
  wish,
  source,
  from,
  size,
  full,
  ...rest
}: { wish: Wish; source?: Source; from?: string; size?: number; full?: boolean } & Pick<TaskProps, 'go' | 'ref'>) {
  const format = useFormat();
  const offers = useOffers(wish);
  const open = wish.state === 'pending';
  const approve = open && offers.get('approve');
  const decline = open && full && offers.get('decline');
  const who = wish.user ? `Requested by ${wish.user}` : wish.note;
  const more = full
    ? [wish.user && wish.note, wish.size && format.bytes(wish.size), wish.requestedAt && format.ago(wish.requestedAt)]
    : [];
  return (
    <Task
      {...rest}
      lead={<SourceChip icon={sortIcon(wish.type, 'people')} source={source} from={from} size={size} />}
      title={wish.name}
      note={[who, ...more].filter(Boolean).join(', ')}
      tone={open ? undefined : 'off'}
      side={open ? undefined : wish.state === 'approved' ? 'Approved' : 'Declined'}
      act={
        <>
          {decline && <ActionAct action={decline} on={wish} />}
          {approve && <ActionAct action={approve} on={wish} />}
        </>
      }
    />
  );
}
