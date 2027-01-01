import { useMemo } from 'react';
import { useFormat } from '../../format';
import { useItems } from '../../live/hooks';
import type { ItemOf } from '../../live/kinds';
import { serverNow } from '../../live/time';
import { ActionAct, Task, type TaskProps } from '../../ui/act';
import { useOffers } from '../machines/lib';
import { type Source, SourceChip, useSources } from '../source';
import { sortIcon } from './sorts';

export type Wanted = ItemOf<'missing'>;
export const isOut = ({ releasedAt }: Wanted) => releasedAt === undefined || releasedAt <= serverNow();
export function useMissing() {
  const { items, state } = useItems('missing');
  const sources = useSources(items);
  const list = useMemo(
    () =>
      [...items].sort(
        (a, b) =>
          Number(isOut(b)) - Number(isOut(a)) ||
          (isOut(a) ? a.name.localeCompare(b.name) : (a.releasedAt ?? 0) - (b.releasedAt ?? 0)),
      ),
    [items],
  );
  return { list, out: list.filter(isOut), state, sources };
}
export function useRemedy(item: Wanted | undefined) {
  const offers = useOffers(item);
  return item && isOut(item) ? (offers.get('accept') ?? offers.get('search')) : undefined;
}
export function MissingRow({
  item,
  source,
  from,
  size,
  act,
  full,
  ...rest
}: { item: Wanted; source?: Source; from?: string; size?: number; full?: boolean } & Pick<
  TaskProps,
  'go' | 'ref' | 'act'
>) {
  const format = useFormat();
  const remedy = useRemedy(item);
  const out = isOut(item);
  return (
    <Task
      {...rest}
      lead={<SourceChip icon={sortIcon(item.type, 'search')} source={source} from={from} size={size} />}
      title={item.name}
      note={[item.reason ?? (out ? 'Not found' : 'Not released'), full && item.note].filter(Boolean).join(', ')}
      side={out ? undefined : format.due(item.releasedAt!)}
      act={
        <>
          {remedy && <ActionAct action={remedy} on={item} />}
          {act}
        </>
      }
    />
  );
}
