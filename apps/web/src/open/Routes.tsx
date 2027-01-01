import { useFormat } from '../format';
import { pushView } from '../state/ui';
import { Tasks } from '../ui/act';
import { Icon } from '../ui/icon';
import { RouteRow, useRoutes } from '../widgets/sites/route-row';
import { useMany } from './many';
import { Frame } from './Sheet';

export default function Routes() {
  const format = useFormat();
  const { list, down, state } = useRoutes();
  const many = useMany(list, 'addresses', ({ name, target }) => `${name} ${target ?? ''}`);
  const count = list.length === 1 ? '1 address' : `${format.count(list.length)} addresses`;
  return (
    <Frame
      loading={state === 'loading'}
      lead={<Icon name="globe" size={18} />}
      title="Addresses"
      note={list.length ? (down ? `${count}, ${down} down` : count) : undefined}
      bar={many.bar}
    >
      <Tasks open>
        {many.list.map((route) => (
          <RouteRow key={route.id} route={route} full go={() => pushView({ name: 'route', id: route.id })} />
        ))}
      </Tasks>
      {!list.length && state !== 'loading' && <p className="none">No addresses</p>}
      {many.end}
    </Frame>
  );
}
