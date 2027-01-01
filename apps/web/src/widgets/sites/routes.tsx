import { useFormat } from '../../format';
import { spanOf } from '../../state/boards';
import { opener, Tasks } from '../../ui/act';
import type { FaceProps } from '../kit';
import { Big, Empty, Face, Under } from '../parts';
import { RouteRow, useRoutes } from './route-row';

export default function Routes({ id, size }: FaceProps) {
  const format = useFormat();
  const { list, down, state } = useRoutes();
  const [w, h] = spanOf(size);
  const at = opener(id);
  const head = { icon: 'globe', title: 'Addresses' } as const;
  if (!list.length) return <Face {...head}>{state !== 'loading' && <Empty>No addresses</Empty>}</Face>;
  if (w === 1)
    return (
      <Face {...head}>
        <Big value={list.length} />
        <Under>{down ? <span className="bad">{down} down</span> : 'All running'}</Under>
      </Face>
    );
  const rows = h === 2 ? 5 : 2;
  return (
    <Face {...head} aside={down ? <span className="bad">{down} down</span> : format.count(list.length)}>
      <Tasks rows={rows}>
        {list.slice(0, rows).map((route) => (
          <RouteRow key={route.id} route={route} {...at(route.id, { name: 'route', id: route.id })} />
        ))}
      </Tasks>
    </Face>
  );
}
