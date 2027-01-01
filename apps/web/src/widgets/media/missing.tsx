import { useFormat } from '../../format';
import { spanOf } from '../../state/boards';
import { ActionAct, opener, Tasks } from '../../ui/act';
import type { FaceProps } from '../kit';
import { Big, Empty, Face, FootAct, Under } from '../parts';
import { MissingRow, useMissing, useRemedy } from './missing-row';

export default function Missing({ id, size }: FaceProps) {
  const format = useFormat();
  const { list, out, state, sources } = useMissing();
  const [w, h] = spanOf(size);
  const at = opener(id);
  const first = out[0];
  const remedy = useRemedy(first);
  if (!list.length)
    return (
      <Face icon="search" title="Missing">
        {state !== 'loading' && <Empty>No missing items</Empty>}
      </Face>
    );
  if (w === 1)
    return (
      <Face icon="search" title="Missing">
        <Big value={out.length} unit={out.length === 1 ? 'item' : 'items'} />
        <Under>{first?.name ?? `${list.length} not released`}</Under>
        {first && remedy && (
          <FootAct>
            <ActionAct key={first.id} action={remedy} on={first} />
          </FootAct>
        )}
      </Face>
    );
  const count = h === 2 ? 5 : 2;
  return (
    <Face icon="search" title="Missing" aside={format.plural(list.length, 'item')}>
      <Tasks rows={count}>
        {list.slice(0, count).map((item) => (
          <MissingRow
            key={item.id}
            item={item}
            source={sources.many ? sources.of(item) : undefined}
            {...at(item.id, { name: 'missing' })}
          />
        ))}
      </Tasks>
    </Face>
  );
}
